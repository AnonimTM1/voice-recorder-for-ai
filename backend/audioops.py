"""Ses amallary: loudness normalizasiýa, resample, kesmek. Asyl faýl hemişe .orig/ içinde saklanýar."""
from __future__ import annotations

import shutil
from datetime import datetime
from pathlib import Path
from typing import Optional

import numpy as np
import soundfile as sf

TARGET_LUFS = -20.0     # klipleriň hedef güýji
PEAK_CEIL_DB = -1.0     # gazanç şondan ýokary peak döretmeli däl


def _peak_db(x: np.ndarray) -> float:
    p = float(np.abs(x).max()) if x.size else 0.0
    return 20 * np.log10(p) if p > 1e-9 else -120.0


def measure_lufs(x: np.ndarray, sr: int) -> Optional[float]:
    if len(x) < int(0.4 * sr):
        return None
    try:
        import pyloudnorm as pyln
        v = pyln.Meter(sr).integrated_loudness(x)
        return float(v) if np.isfinite(v) else None
    except Exception:
        return None


def normalize_gain_db(x: np.ndarray, sr: int, target: float = TARGET_LUFS, peak_ceil: float = PEAK_CEIL_DB) -> float:
    """LUFS maksadyna gazanç (dB); peak_ceil-dan geçmez. LUFS ölçülmese diňe peak boýunça."""
    lufs = measure_lufs(x.mean(axis=1) if x.ndim > 1 else x, sr)
    peak = _peak_db(x)
    g = (target - lufs) if lufs is not None else (peak_ceil - peak)
    return float(min(g, peak_ceil - peak))


def backup_original(wav: Path, tag: str) -> Path:
    """wav-yň şu wagtky nusgasyny .orig/ içine goýýar (iň ilkinji nusga adyna <ad>.wav, galanlary tag bilen)."""
    od = wav.parent / ".orig"
    od.mkdir(exist_ok=True)
    first = od / wav.name
    if not first.exists():
        shutil.copy2(wav, first)
    dest = od / f"{wav.stem}__{tag}_{datetime.now():%Y%m%d_%H%M%S_%f}.wav"
    shutil.copy2(wav, dest)
    return dest


def write_like(path: Path, data: np.ndarray, sr: int, subtype: str) -> None:
    if subtype.startswith("PCM"):
        data = np.clip(data, -1.0, 1.0)
    sf.write(str(path), data, sr, subtype=subtype)


def normalize_file(wav: Path, target: float = TARGET_LUFS) -> float:
    """Klipi ýerinde normalizasiýa edýär (asyl .orig/ içinde). Ulanylan gazanç dB-de."""
    info = sf.info(str(wav))
    data, sr = sf.read(str(wav), dtype="float32", always_2d=True)
    g = normalize_gain_db(data, sr, target)
    if abs(g) < 0.1:
        return 0.0
    backup_original(wav, "pre-norm")
    write_like(wav, data * (10 ** (g / 20)), sr, info.subtype)
    return g


def trim_file(wav: Path, start_s: float, end_s: float) -> tuple[float, float]:
    info = sf.info(str(wav))
    data, sr = sf.read(str(wav), dtype="float32", always_2d=True)
    a = max(0, int(round(start_s * sr)))
    b = min(len(data), int(round(end_s * sr)))
    if b - a < int(0.2 * sr):
        raise ValueError("Kesilen bölek 0,2 sek-dan gysga bolmaly däl")
    backup_original(wav, "pre-trim")
    write_like(wav, data[a:b], sr, info.subtype)
    return a / sr, (len(data) - b) / sr


def export_wav(src: Path, dst: Path, out_sr: int, target: float = TARGET_LUFS, denoise_level: Optional[str] = None) -> float:
    """Eksport üçin: mono -> resample (soxr VHQ) -> loudness normalize -> 16-bit PCM. Peak (dBFS) gaýtarýar."""
    import soxr
    data, sr = sf.read(str(src), dtype="float32", always_2d=True)
    if denoise_level:
        data = denoise(data, sr, denoise_level)
    mono = data.mean(axis=1)
    if sr != out_sr:
        mono = soxr.resample(mono, sr, out_sr, quality="VHQ").astype(np.float32)
    g = normalize_gain_db(mono, out_sr, target)
    mono = np.clip(mono * (10 ** (g / 20)), -1.0, 1.0)
    sf.write(str(dst), mono, out_sr, subtype="PCM_16")
    return _peak_db(mono)


# ---------------------------------------------------------------- gürültü azaltmak (islege bagly, asyl .orig/-de saklanýar)
DENOISE_LEVELS = {
    # prop_decrease: gürültüniň näçe bölegi aýrylýar; n_std: çäk (köp bolsa gaty). Hafif = az artefakt, TTS üçin amatly.
    "light": {"prop_decrease": 0.6, "n_std_thresh_stationary": 1.5},
    "medium": {"prop_decrease": 0.85, "n_std_thresh_stationary": 2.0},
}


def _noise_profile(x: np.ndarray, sr: int) -> Optional[np.ndarray]:
    """Iň ümsüm ~20% bloklary (gürültü nusgasy). Ýeterlik bolmasa None -> kitaphana özi bahalaýar."""
    blk = 512
    nb = len(x) // blk
    if nb < 8:
        return None
    seg = x[: nb * blk].reshape(nb, blk)
    e = (seg ** 2).mean(axis=1)
    pick = np.argsort(e)[: max(1, int(nb * 0.2))]
    out = seg[np.sort(pick)].reshape(-1)
    return out if len(out) >= int(0.15 * sr) else None


def denoise(data: np.ndarray, sr: int, strength: str = "light", highpass: bool = True, hum_hz: int = 0) -> np.ndarray:
    """Hafif arassalamak: (1) 75 Hz ýokary geçiriji (uğultu/fan), (2) islege görä 50/60 Hz çentik, (3) stasionar spektral gate.
    Güýç (RMS) saklanýar, peak 0,99-dan geçmez. data: (n, ch) float32."""
    import noisereduce as nr
    from scipy import signal

    if strength not in DENOISE_LEVELS:
        raise ValueError("Näbelli güýç: light | medium")
    out = np.empty_like(data, dtype=np.float32)
    for ch in range(data.shape[1]):
        x = data[:, ch].astype(np.float64)
        y = x.copy()
        if highpass:
            y = signal.sosfiltfilt(signal.butter(4, 75, "highpass", fs=sr, output="sos"), y)
        if hum_hz in (50, 60):
            for k in (1, 2, 3):
                f0 = hum_hz * k
                if f0 < sr / 2 - 50:
                    b, a = signal.iirnotch(f0, 30.0, fs=sr)
                    y = signal.filtfilt(b, a, y)
        prof = _noise_profile(y, sr)
        y = nr.reduce_noise(y=y.astype(np.float32), sr=sr, stationary=True, y_noise=prof, **DENOISE_LEVELS[strength]).astype(np.float64)
        # gürlemegiň güýji (işjeň kadrlaryň RMS-i) öňküsi ýaly galsyn
        blk = 1024
        nb = len(x) // blk
        if nb >= 4:
            ex = (x[: nb * blk].reshape(nb, blk) ** 2).mean(axis=1)
            ey = (y[: nb * blk].reshape(nb, blk) ** 2).mean(axis=1)
            act = ex >= np.median(ex)
            if act.any() and ey[act].mean() > 1e-12:
                g = float(np.sqrt(ex[act].mean() / ey[act].mean()))
                y *= min(1.3, max(0.9, g))
        pk = float(np.abs(y).max())
        if pk > 0.99:
            y *= 0.99 / pk
        out[:, ch] = y.astype(np.float32)
    return out


def denoise_file(wav: Path, strength: str = "light", highpass: bool = True, hum_hz: int = 0) -> None:
    """Klipi ýerinde arassalaýar; öňki nusga .orig/ içinde (pre-denoise)."""
    info = sf.info(str(wav))
    data, sr = sf.read(str(wav), dtype="float32", always_2d=True)
    res = denoise(data, sr, strength, highpass, hum_hz)
    backup_original(wav, "pre-denoise")
    write_like(wav, res, sr, info.subtype)
