"""Hizalanan sözlemlerden segmentler: serhetleri iň ýakyn ümsümlige süýşürmek, 100–150 ms goşmak, ynam we bellikler."""
from __future__ import annotations

import difflib
from dataclasses import dataclass, field
from typing import Optional

import numpy as np

from .engine import SentResult

PAD_S = 0.12            # sözlemiň iki tarapyna goşulýan pay (100–150 ms)
SNAP_S = 0.25           # serhedi ümsümlige süýşürmek üçin gözleg aralygy
HOP_S = 0.01


def envelope_db(x: np.ndarray, sr: int) -> np.ndarray:
    """10 ms-lyk RMS (dBFS) zolagy."""
    h = int(sr * HOP_S)
    n = len(x) // h
    if n == 0:
        return np.zeros(0)
    fr = x[: n * h].reshape(n, h)
    rms = np.sqrt((fr ** 2).mean(axis=1) + 1e-12)
    return 20 * np.log10(rms + 1e-9)


def _quiet_point(env: np.ndarray, a: float, b: float) -> Optional[float]:
    """[a,b] aralykda iň ümsüm 10 ms-yň (diňe ümsüm zolagyň ortasyna ýakyn) wagty."""
    ia, ib = max(0, int(a / HOP_S)), min(len(env), int(b / HOP_S))
    if ib - ia < 2:
        return None
    seg = env[ia:ib]
    lo = seg.min()
    cand = np.where(seg <= lo + 3.0)[0]      # iň pesden 3 dB içindäkiler
    return (ia + float(cand[len(cand) // 2])) * HOP_S


@dataclass
class Segment:
    idx: int
    start: float
    end: float
    text: str
    confidence: float
    flagged: bool = False
    flag_reason: str = ""
    words: list = field(default_factory=list)   # [söz, başlangyç, soňy, ynam, eşidilen, meňzeşlik]
    heard: str = ""


def _similar(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, a, b).ratio() if a or b else 1.0


def build(results: list[SentResult], audio16k: np.ndarray, sr: int, conf_threshold: float, markers: list[dict]) -> list[Segment]:
    env = envelope_db(audio16k, sr)
    dur = len(audio16k) / sr
    ok = [r for r in results if r.aligned and r.start is not None]
    segs: list[Segment] = []
    for i, r in enumerate(ok):
        s0, e0 = float(r.start), float(r.end)   # type: ignore[arg-type]
        # başlangyç: iň köp SNAP_S ozala (söz kesilmez), soňy: iň köp SNAP_S soňa
        qs = _quiet_point(env, s0 - SNAP_S, s0)
        qe = _quiet_point(env, e0, e0 + SNAP_S)
        s = min(s0, qs) if qs is not None else s0
        e = max(e0, qe) if qe is not None else e0
        s, e = s - PAD_S, e + PAD_S
        prev_end = segs[-1].end if segs else 0.0
        segs.append(Segment(len(segs), max(0.0, s), min(dur, e), r.sent.text, round(r.score, 4)))
        # goňşy bilen kesişmesin: araçäk iki söz arasynyň ortasy
        if len(segs) > 1:
            a, b = segs[-2], segs[-1]
            if b.start < a.end:
                mid = ((ok[i - 1].end or a.end) + s0) / 2
                a.end = min(a.end, max(mid, (ok[i - 1].end or 0)))
                b.start = max(b.start, a.end)
        # söz maglumatlary + eşidilen
        heard_words, mism = [], 0
        words = []
        for w in r.words:
            sim = round(_similar(w.norm, w.heard), 2) if (w.norm and w.score is not None) else None
            words.append([w.orig, None if w.start is None else round(w.start, 3), None if w.end is None else round(w.end, 3), None if w.score is None else round(w.score, 3), w.heard, sim])
            if w.norm:
                heard_words.append(w.heard)
                if sim is not None and sim < 0.6:
                    mism += 1
        segs[-1].words = words
        segs[-1].heard = " ".join(heard_words)
        reasons = []
        if r.score < conf_threshold:
            reasons.append(f"Pes ynam {r.score:.2f}")
        if r.sent.warn:
            reasons.append(r.sent.warn[0])
        if mism and mism >= max(1, len(heard_words) // 4):
            reasons.append(f"{mism} söz eşidilenden tapawutly")
        segs[-1].flag_reason = "; ".join(reasons)
        segs[-1].flagged = bool(reasons)
    # «täzeden okadym» belgisine ýakyn segmentler
    for m in markers:
        if m.get("kind") != "again":
            continue
        t = float(m.get("t", 0))
        for sg in segs:
            if sg.start - 3 <= t <= sg.end + 8 or abs(t - sg.end) <= 8:
                if "Täzeden" not in sg.flag_reason:
                    sg.flag_reason = (sg.flag_reason + "; " if sg.flag_reason else "") + "Täzeden okalan ýere ýakyn"
                sg.flagged = True
    return segs
