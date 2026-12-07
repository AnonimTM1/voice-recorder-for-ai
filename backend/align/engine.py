"""MMS_FA (torchaudio) bilen mejbury deňleşdirme.

- Model `with_star=True` bilen ýüklenýär; sözleriň arasyna <star> goýulýar (gaýtadan okalan / tekstde ýok gepleşik siňdirilýär).
- Uzyn ses: emission-lar ~30 sek-lyk (1 sek konteksli) penjirelerde hasaplanýar we birleşdirilýär (ýat dolmaz).
- Uzyn tekst: forced_align-yň T×L ýadyny bütin bap boýunça ulanmajak diýip, penjire-penjire (~45 sek) deňleşdirilýär;
  penjiräniň ahyryndaky ygtybarsyz sözlemler indiki penjirä geçýär (sözlem serhedinde «ýapyşdyrma»).
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Callable, Optional

import numpy as np
import torch
import torchaudio
import torchaudio.functional as AF

from .textprep import Sent

SR = 16000
STRIDE = 320                 # wav2vec2: 320 nusga = 20 ms
FRAME_S = STRIDE / SR
WIN_S = 30.0                 # emission penjiresi
CTX_S = 1.0                  # emission kontekst
ALIGN_WIN_S = 45.0           # deňleşdirme penjiresi
COMMIT_MARGIN_S = 6.0        # penjiräniň soňky 6 sek-ynda tamamlanmadyk sözlemler indiki penjirä
MAX_CHARS_PER_FRAME = 0.32   # penjirä girýän tekstiň çägi (~16 harp/sek); ondan köp tekst sese sygmaýar we «gysylýar»
MAX_CPS = 28.0               # sözlemiň hasaplanan okalyş tizligi (harp/sek); ondan ýokary bolsa gysylan hasaplanýar we kabul edilmeýär


class Cancelled(Exception):
    pass


Progress = Callable[[float], None]


@dataclass
class WordTime:
    orig: str
    norm: str
    start: Optional[float] = None
    end: Optional[float] = None
    score: Optional[float] = None
    heard: str = ""


@dataclass
class SentResult:
    sent: Sent
    words: list[WordTime]
    start: Optional[float] = None
    end: Optional[float] = None
    score: float = 0.0
    aligned: bool = False


_BUNDLE = None
_MODEL = None
_DEV = None


def device() -> torch.device:
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def load_model(dev: Optional[torch.device] = None):
    global _BUNDLE, _MODEL, _DEV
    dev = dev or device()
    if _MODEL is not None and _DEV == dev:
        return _BUNDLE, _MODEL
    from torchaudio.pipelines import MMS_FA as bundle
    model = bundle.get_model(with_star=True).to(dev)
    model.eval()
    _BUNDLE, _MODEL, _DEV = bundle, model, dev
    return bundle, model


def model_cached() -> bool:
    """MMS_FA agramlary (≈1,2 GB) eýýäm ýüklenenmi?"""
    from pathlib import Path
    try:
        d = Path(torch.hub.get_dir()) / "checkpoints"
        return (d / "model.pt").exists()
    except Exception:
        return False


# ---------------------------------------------------------------- emission
@torch.inference_mode()
def emissions(wave: torch.Tensor, progress: Optional[Progress] = None, cancel: Optional[Callable[[], bool]] = None) -> torch.Tensor:
    """wave: [1, N] 16 kHz mono → [T, C] log-ähtimallyk (C = 28 + star). Penjire-penjire."""
    _, model = load_model()
    dev = _DEV
    n = wave.shape[1]
    win, ctx = int(WIN_S * SR), int(CTX_S * SR)
    assert win % STRIDE == 0 and ctx % STRIDE == 0
    parts = []
    s = 0
    total = max(1, math.ceil(n / win))
    k = 0
    while s < n:
        if cancel and cancel():
            raise Cancelled()
        a = max(0, s - ctx)
        b = min(n, s + win + ctx)
        chunk = wave[:, a:b].to(dev)
        em, _ = model(chunk)
        em = em[0].float().cpu()                     # [frames, C] log-softmax
        lead = (s - a) // STRIDE
        take = win // STRIDE
        parts.append(em[lead: lead + take] if b < n else em[lead:])
        s += win
        k += 1
        if progress:
            progress(k / total)
    return torch.cat(parts, dim=0)


# ---------------------------------------------------------------- deňleşdirme
def _targets(sents: list[Sent], dictionary: dict[str, int], star: int):
    """Tekst → token indeksleri (söz arasy <star>), her sözüň token aralygy [(sent_idx, word_idx, a, b)]."""
    toks: list[int] = [star]
    spans: list[tuple[int, int, int, int]] = []
    for si, s in enumerate(sents):
        for wi, w in enumerate(s.words):
            if not w.norm:
                continue
            ids = [dictionary[c] for c in w.norm if c in dictionary]
            if not ids:
                continue
            a = len(toks)
            toks.extend(ids)
            spans.append((si, wi, a, len(toks)))
            toks.append(star)
    return toks, spans


def _align_window(em: torch.Tensor, toks: list[int], spans: list[tuple[int, int, int, int]]):
    """em: [T, C]; toks tokens → her söz üçin (başlangyç kadr, soňky kadr, ynam) (penjire boýunça)."""
    T = em.shape[0]
    targets = torch.tensor([toks], dtype=torch.int32)
    ali, scores = AF.forced_align(em.unsqueeze(0), targets, blank=0)
    ali, scores = ali[0], scores[0].exp()
    ts = AF.merge_tokens(ali, scores, blank=0)
    if len(ts) != len(toks):
        raise RuntimeError(f"merge_tokens {len(ts)} != {len(toks)}")
    out = []
    for si, wi, a, b in spans:
        sp = ts[a:b]
        n = sum(x.end - x.start for x in sp) or 1
        sc = float(sum(x.score * (x.end - x.start) for x in sp) / n)
        out.append((si, wi, sp[0].start, sp[-1].end, sc))
    return out


def align_sentences(em: torch.Tensor, sents: list[Sent], dictionary: dict[str, int], star: int,
                    progress: Optional[Progress] = None, cancel: Optional[Callable[[], bool]] = None) -> list[SentResult]:
    T = em.shape[0]
    results = [SentResult(s, [WordTime(w.orig, w.norm) for w in s.words]) for s in sents]
    win_fr = int(ALIGN_WIN_S / FRAME_S)
    margin_fr = int(COMMIT_MARGIN_S / FRAME_S)
    p = 0
    f0 = 0
    guard = 0
    while p < len(sents) and f0 < T - 5:
        guard += 1
        if cancel and cancel():
            raise Cancelled()
        f1 = min(T, f0 + win_fr)
        final = f1 >= T
        frames = f1 - f0
        # bu penjirä girýän sözlemler: harp sany ≤ 0,45 × kadr sany (CTC-niň peýdalanyp biljek çägi), iň az 1 sözlem
        take, chars = [], 0
        for si in range(p, len(sents)):
            c = sum(len(w.norm) for w in sents[si].words)
            if take and chars + c > MAX_CHARS_PER_FRAME * frames:
                break
            take.append(si)
            chars += c
        sub = [sents[i] for i in take]
        toks, spans = _targets(sub, dictionary, star)
        if len(toks) <= 1:               # hizalanjak harp ýok sözlemler: geç
            p = take[-1] + 1
            continue
        if len(toks) * 1.0 >= frames:    # ses gysga: soňuna çenli siňdirilmeýär
            take, sub = take[:1], sents[p:p + 1]
            toks, spans = _targets(sub, dictionary, star)
            if len(toks) >= frames:
                break
        win_em = em[f0:f1]
        res = _align_window(win_em, toks, spans)
        per: dict[int, list[tuple[int, int, int, float]]] = {}
        for si, wi, a, b, sc in res:
            per.setdefault(take[si], []).append((wi, a, b, sc))
        # nähili sözlemler kabul edilýär
        committed = 0
        last_end = f0
        for si in take:
            ws = per.get(si, [])
            if not ws:
                committed += 1
                continue
            end_fr = max(b for _, _, b, _ in ws)
            if not final and end_fr > frames - margin_fr and committed > 0:
                break
            # gysylan sözlem: sese sygmaýan tekst penjirä dykylsa, sözlem mümkin däl tizlikde «okalýar» → kabul etme, indiki penjirä goý
            span_s = (end_fr - min(a for _, a, _, _ in ws)) * FRAME_S
            n_chars = sum(len(w.norm) for w in sents[si].words)
            if committed > 0 and n_chars / max(span_s, 0.2) > MAX_CPS:
                break
            for wi, a, b, sc in ws:
                wt = results[si].words[wi]
                wt.start, wt.end, wt.score = (f0 + a) * FRAME_S, (f0 + b) * FRAME_S, sc
            results[si].aligned = True
            last_end = f0 + end_fr
            committed += 1
            if not final and end_fr > frames - margin_fr:
                break
        p = take[0] + committed if committed else p + 1
        f0 = max(f0 + 1, last_end - 2)
        if progress:
            progress(min(1.0, p / len(sents)))
        if guard > 100000:
            break
    # sözlem derejesi
    for r in results:
        sc = [w.score for w in r.words if w.score is not None]
        tm = [w for w in r.words if w.start is not None]
        if tm:
            r.start, r.end = tm[0].start, max(w.end for w in tm)  # type: ignore[type-var]
            r.score = float(np.mean(sc)) if sc else 0.0
    if progress:
        progress(1.0)
    return results


def greedy_words(em: torch.Tensor, results: list[SentResult], labels: tuple[str, ...]) -> None:
    """Her sözüň kadr aralygynda erkin (tekstsiz) CTC çözgüdi: eşidilen harplar. Sözler boýunça deňeşdirmek üçin."""
    best = em[:, :-1].argmax(dim=-1)   # star-yz
    T = em.shape[0]
    for r in results:
        for w in r.words:
            if w.start is None or w.end is None:
                continue
            a = max(0, int(w.start / FRAME_S) - 1)
            b = min(T, int(math.ceil(w.end / FRAME_S)) + 1)
            prev, s = -1, []
            for t in best[a:b].tolist():
                if t != prev and t != 0:
                    s.append(labels[t])
                prev = t
            w.heard = "".join(s)
