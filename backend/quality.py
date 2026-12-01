"""WAV kalite analizi: süre, peak/RMS dBFS, LUFS, clipping, baş/soňky ümsümlik, fon sesi.

Netije: OK / Duýduryş (warn) / Ret edildi (bad) + sebäp sanawy (tasarymdaky rozet tekstleri).
Düzgünleriň çäkleri Ayarlardan gelýär (min/max klip uzynlygy).
"""
from __future__ import annotations

from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

import numpy as np
import soundfile as sf

CLIP_DB = -0.5          # >= -0,5 dBFS clipping sanalýar (mikrofon ölçeji bilen birmeňzeş)
SILENCE_DB = -50.0      # kadr RMS-i şondan pes bolsa ümsümlik
FRAME_S = 0.010


def _db(x: float) -> float:
    return float(20 * np.log10(x)) if x > 1e-9 else -120.0


def fmt_num(v: float, d: int = 1) -> str:
    """Türkmen/tasarym görnüşi: otuz müň ýaly nokat däl, otur bilen; minus alamaty U+2212."""
    return f"{v:.{d}f}".replace(".", ",").replace("-", "−")


@dataclass
class Reason:
    sev: str   # warn | bad
    text: str
    code: str


@dataclass
class QualityResult:
    duration: float
    sample_rate: int
    channels: int
    peak_db: float
    rms_db: float
    lufs: Optional[float]
    clip_samples: int
    clip_events: int
    lead_silence: float
    tail_silence: float
    noise_db: float
    quality: str = "ok"
    reasons: list[Reason] = field(default_factory=list)

    def reasons_json(self) -> list[dict]:
        return [{"sev": r.sev, "text": r.text, "code": r.code} for r in self.reasons]


def read_mono(path: Path) -> tuple[np.ndarray, np.ndarray, int]:
    data, sr = sf.read(str(path), dtype="float32", always_2d=True)
    return data, data.mean(axis=1), sr


def _clip_runs(x: np.ndarray, thr: float) -> tuple[int, int]:
    hot = np.abs(x) >= thr
    n = int(hot.sum())
    if n == 0:
        return 0, 0
    edges = np.diff(hot.astype(np.int8))
    events = int((edges == 1).sum() + (1 if hot[0] else 0))
    return n, events


def frame_noise_db(mono: np.ndarray, sr: int) -> float:
    """Fon sesi: kadr RMS-leriniň 10-njy göterimi (dBFS)."""
    fl = max(1, int(sr * FRAME_S))
    nf = len(mono) // fl
    if nf < 1:
        return -120.0
    fr = np.sqrt((mono[: nf * fl].reshape(nf, fl).astype(np.float64) ** 2).mean(axis=1))
    return float(np.percentile(np.where(fr > 1e-9, 20 * np.log10(np.maximum(fr, 1e-9)), -120.0), 10))


def analyze_file(path: Path, min_s: float = 1.0, max_s: float = 15.0, noise_ref: "tuple[np.ndarray, int] | Path | None" = None) -> QualityResult:
    """noise_ref: kesilen klipiň fon sesini asyl (kesilmedik) ýazgydan ölçemek üçin (mono, sr) ýa-da faýl ýoly."""
    data, mono, sr = read_mono(Path(path))
    n = len(mono)
    duration = n / sr if sr else 0.0
    if n == 0:
        return QualityResult(0, sr, data.shape[1], -120, -120, None, 0, 0, 0, 0, -120, "bad",
                             [Reason("bad", "Faýl boş", "empty")])
    peak = float(np.abs(data).max())
    rms = float(np.sqrt(np.mean(mono.astype(np.float64) ** 2)))

    thr = 10 ** (CLIP_DB / 20)
    clip_samples, clip_events = _clip_runs(np.abs(data).max(axis=1), thr)

    # LUFS (pyloudnorm iň az 0,4 s sesi talap edýär)
    lufs: Optional[float] = None
    if duration >= 0.4:
        try:
            import pyloudnorm as pyln
            v = pyln.Meter(sr).integrated_loudness(data if data.shape[1] > 1 else mono)
            lufs = float(v) if np.isfinite(v) else None
        except Exception:
            lufs = None

    # kadr RMS: ümsümlik we fon sesi
    fl = max(1, int(sr * FRAME_S))
    nf = n // fl
    if nf >= 1:
        frames = mono[: nf * fl].reshape(nf, fl).astype(np.float64)
        fr = np.sqrt((frames ** 2).mean(axis=1))
        fdb = np.where(fr > 1e-9, 20 * np.log10(np.maximum(fr, 1e-9)), -120.0)
        loud = np.nonzero(fdb > SILENCE_DB)[0]
        if len(loud):
            lead = loud[0] * FRAME_S
            tail = (nf - 1 - loud[-1]) * FRAME_S + (n - nf * fl) / sr
        else:
            lead = tail = duration
        noise = float(np.percentile(fdb, 10))
        if noise_ref is not None:
            rm, rsr = noise_ref if isinstance(noise_ref, tuple) else read_mono(Path(noise_ref))[1:]
            noise = min(noise, frame_noise_db(rm, rsr))   # kesilen/arassalanan klipde hem özi hem asyl nusga hasaba alynýar
    else:
        lead = tail = duration
        noise = _db(rms)

    r: list[Reason] = []
    if duration < 0.3:
        r.append(Reason("bad", f"Gaty gysga · {fmt_num(duration, 2)} sek", "too_short"))
    elif duration < min_s:
        r.append(Reason("warn", f"Gysga klip · {fmt_num(duration, 1)} sek", "short"))
    elif duration > max_s:
        r.append(Reason("warn", f"Uzyn klip · {fmt_num(duration, 1)} sek", "long"))
    if clip_events:
        r.append(Reason("bad", f"Klipping · {clip_events} nokatda", "clipping"))
    rms_db = _db(rms)
    if rms_db < -40:
        r.append(Reason("bad", f"Ses derejesi gaty pes · {fmt_num(rms_db, 0)} dB", "level_very_low"))
    elif rms_db < -24:
        r.append(Reason("warn", f"Ses derejesi pes · {fmt_num(rms_db, 0)} dB", "level_low"))
    elif rms_db > -8 and not clip_events:
        r.append(Reason("warn", f"Ses derejesi ýokary · {fmt_num(rms_db, 0)} dB", "level_high"))
    if duration >= 0.3:
        if lead < 0.1:
            r.append(Reason("warn", f"Başdaky ümsümlik gysga · {fmt_num(lead, 2)} sek", "lead_short"))
        if tail < 0.1:
            r.append(Reason("warn", f"Soňky ümsümlik gysga · {fmt_num(tail, 2)} sek", "tail_short"))
    if noise > -45 and duration >= 0.3:
        r.append(Reason("warn", f"Fon sesi ýokary · {fmt_num(noise, 0)} dB", "noise_high"))

    quality = "bad" if any(x.sev == "bad" for x in r) else "warn" if r else "ok"
    return QualityResult(
        duration=round(duration, 3), sample_rate=sr, channels=data.shape[1],
        peak_db=round(_db(peak), 2), rms_db=round(rms_db, 2),
        lufs=None if lufs is None else round(lufs, 2),
        clip_samples=clip_samples, clip_events=clip_events,
        lead_silence=round(float(lead), 3), tail_silence=round(float(tail), 3),
        noise_db=round(noise, 2), quality=quality, reasons=r,
    )


def compute_peaks(path: Path, bins: int = 800) -> list[float]:
    """Dalga formy üçin bins sany iň ýokary |amplituda| (0..1)."""
    _, mono, _ = read_mono(Path(path))
    n = len(mono)
    if n == 0:
        return [0.0] * bins
    edges = np.linspace(0, n, bins + 1).astype(int)
    a = np.abs(mono)
    out = [float(a[edges[i]:max(edges[i] + 1, edges[i + 1])].max()) if edges[i] < n else 0.0 for i in range(bins)]
    return [round(v, 4) for v in out]


def trim_bounds(mono: np.ndarray, sr: int, margin: float = 0.15) -> tuple[int, int, bool]:
    """Baş/soňky ümsümligi ~margin sek pay galdyryp kesmek üçin [start, end) indeksleri.

    Çäk: -50 dBFS, ýöne otag sesi ýokary bolsa fon sesi + 10 dB (iň köp -35). Ses tapylmasa kesmeýär."""
    n = len(mono)
    fl = max(1, int(sr * FRAME_S))
    nf = n // fl
    if nf < 2:
        return 0, n, False
    fr = np.sqrt((mono[: nf * fl].reshape(nf, fl).astype(np.float64) ** 2).mean(axis=1))
    fdb = np.where(fr > 1e-9, 20 * np.log10(np.maximum(fr, 1e-9)), -120.0)
    thr = max(SILENCE_DB, min(-35.0, float(np.percentile(fdb, 10)) + 10.0))
    loud = np.nonzero(fdb > thr)[0]
    if not len(loud):
        return 0, n, False
    pad = int(margin * sr)
    return max(0, int(loud[0] * fl) - pad), min(n, int((loud[-1] + 1) * fl) + pad), True
