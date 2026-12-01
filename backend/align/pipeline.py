"""Tam hizalama konweýeri: ses + tekst → segmentler. Programmadan we CLI-dan ulanylýar."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Optional

import numpy as np
import soundfile as sf
import soxr
import torch

from . import engine as E
from . import segments as G
from . import textprep as T

# progress(step 0..4, sub 0..1, detail)
StepCb = Callable[[int, float, str], None]
STEPS = [
    "Ses ýüklendi we normalizasiýa edildi",
    "Tekst sözlemlere bölündi",
    "Mejbury deňleşdirme (forced alignment)",
    "Ynam bahalaryny hasaplamak",
    "Segmentleri kesmek we barlamak",
]


@dataclass
class Result:
    segments: list[G.Segment]
    sentences: int
    words: int
    unaligned: int
    duration: float
    device: str


def load_audio16k(path: Path) -> tuple[np.ndarray, float]:
    """WAV → 16 kHz mono float32 (diňe model üçin; asyl faýl üýtgemeýär) + asyl süre."""
    data, sr = sf.read(str(path), dtype="float32", always_2d=True)
    mono = data.mean(axis=1)
    if sr != E.SR:
        mono = soxr.resample(mono, sr, E.SR, quality="HQ").astype(np.float32)
    return mono, len(data) / sr


def run(wav: Path, text: str, *, abbreviations: Optional[list[str]] = None, conf_threshold: float = 0.7, markers: Optional[list[dict]] = None,
        lang: str = "tuk", step: Optional[StepCb] = None, cancel: Optional[Callable[[], bool]] = None) -> Result:
    cb = step or (lambda s, p, d: None)
    cb(0, 0.0, "")
    audio, dur = load_audio16k(wav)
    peak = float(np.abs(audio).max()) or 1.0
    model_in = audio * (0.7 / peak) if peak < 0.7 else audio      # diňe model girişi: peak ≥ −3 dBFS
    cb(0, 1.0, f"{wav.name} · {int(dur // 60):02d}:{int(dur % 60):02d}")

    cb(1, 0.0, "")
    sents = T.prepare(text, abbreviations, lang)
    if not sents:
        raise ValueError("Tekstde sözlem tapylmady")
    nw = sum(len(s.words) for s in sents)
    cb(1, 1.0, f"{len(sents)} sözlem · {nw} söz")

    dev = E.device()
    bundle, _ = E.load_model(dev)
    wave = torch.from_numpy(np.ascontiguousarray(model_in)).unsqueeze(0)
    dictionary = bundle.get_dict(star="*")
    labels = tuple(bundle.get_labels(star="*"))
    star = dictionary["*"]
    cb(2, 0.0, "Emission hasaplanýar")
    em = E.emissions(wave, progress=lambda p: cb(2, 0.5 * p, "Emission hasaplanýar"), cancel=cancel)
    cb(2, 0.5, "Sözler hizalanýar")
    results = E.align_sentences(em, sents, dictionary, star, progress=lambda p: cb(2, 0.5 + 0.5 * p, f"{int(p * len(sents))} / {len(sents)} sözlem"), cancel=cancel)

    cb(3, 0.0, "ASR bilen deňeşdirme")
    E.greedy_words(em, results, labels)
    cb(3, 1.0, "ASR bilen deňeşdirme")

    cb(4, 0.0, "")
    segs = G.build(results, audio, E.SR, conf_threshold, markers or [])
    unaligned = sum(1 for r in results if not r.aligned)
    cb(4, 1.0, f"{len(segs)} segment")
    return Result(segs, len(sents), nw, unaligned, dur, str(dev))
