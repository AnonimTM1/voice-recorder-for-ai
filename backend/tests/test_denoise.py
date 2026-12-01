"""Gürültü azaltmak (audioops.denoise) barlagy; serwer gerekmez. Ulanyş (backend/ içinden): python tests/test_denoise.py"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.stdout.reconfigure(encoding="utf-8")
import audioops as A
import quality as Q

SR = 44100
ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


def speechlike(dur, seed=1):
    """Sözleýşe meňzeş: formantly, 4 Hz modulirlenen, ortasynda dem alyş aralyklary."""
    rng = np.random.default_rng(seed)
    n = int(SR * dur)
    t = np.arange(n) / SR
    f0 = 120 + 20 * np.sin(2 * np.pi * 0.7 * t)
    phase = 2 * np.pi * np.cumsum(f0) / SR
    x = sum(np.sin(k * phase) / k for k in range(1, 25))
    # formant ýaly süzgüç
    from scipy import signal
    b, a = signal.butter(2, [300, 3400], "bandpass", fs=SR)
    x = signal.lfilter(b, a, x)
    env = np.clip(np.sin(2 * np.pi * 2.5 * t), 0, None) ** 0.7
    x = x * env
    x[: int(0.5 * SR)] = 0
    x[-int(0.5 * SR):] = 0
    x = 0.3 * x / np.abs(x).max()
    return x.astype(np.float32)


def snr_db(clean, test):
    """Bilinýän arassa sese görä SNR: arassa signalyň güýji / (test - arassa) güýji."""
    n = test - clean
    return 10 * np.log10((clean ** 2).sum() / max((n ** 2).sum(), 1e-12))


clean = speechlike(6.0)
rng = np.random.default_rng(7)
t = np.arange(len(clean)) / SR
hiss = 0.006 * rng.standard_normal(len(clean))                       # fon cızyrtysy (−44 dB töweregi)
hum = 0.006 * np.sin(2 * np.pi * 50 * t) + 0.003 * np.sin(2 * np.pi * 100 * t)   # 50 Hz uğultu
rumble = 0.01 * np.sin(2 * np.pi * 30 * t)                          # pes yrgyldy
noisy = (clean + hiss + hum + rumble).astype(np.float32)[:, None]
base_snr = snr_db(clean, noisy[:, 0])
base_noise = Q.frame_noise_db(noisy[:, 0], SR)
print(f"Başlangyç: SNR {base_snr:.1f} dB, fon sesi {base_noise:.1f} dBFS")

for level in ("light", "medium"):
    print(f"Güýç: {level}")
    out = A.denoise(noisy, SR, level, highpass=True, hum_hz=50)
    y = out[:, 0]
    s = snr_db(clean, y)
    nz = Q.frame_noise_db(y, SR)
    check(len(y) == len(clean) and out.dtype == np.float32, "uzynlyk we dtype saklandy")
    check(s > base_snr + 3, f"SNR {base_snr:.1f} → {s:.1f} dB (≥ +3 dB gowulaşdy)")
    check(nz < base_noise - 6, f"fon sesi {base_noise:.1f} → {nz:.1f} dBFS (≥ 6 dB azaldy)")
    # konuşmanyň güýji (işjeň böleklerde) saklandy
    act = np.abs(clean) > 0.02
    r0 = 20 * np.log10(np.sqrt((noisy[act, 0] ** 2).mean()))
    r1 = 20 * np.log10(np.sqrt((y[act] ** 2).mean()))
    check(abs(r1 - r0) < 2.0, f"konuşma güýji {r0:.1f} → {r1:.1f} dB (±2 dB içinde)")
    check(np.abs(y).max() <= 0.991, f"peak {20*np.log10(np.abs(y).max()):.1f} dBFS (klipping ýok)")
    # pes ýygylyk we 50 Hz uğultu azaldy
    sp0 = np.abs(np.fft.rfft(noisy[:, 0] * np.hanning(len(y))))
    sp1 = np.abs(np.fft.rfft(y * np.hanning(len(y))))
    fr = np.fft.rfftfreq(len(y), 1 / SR)
    band = lambda sp, a, b: 20 * np.log10(sp[(fr > a) & (fr < b)].max() + 1e-12)  # noqa: E731
    check(band(sp1, 25, 35) < band(sp0, 25, 35) - 20, f"30 Hz yrgyldy: {band(sp0,25,35):.0f} → {band(sp1,25,35):.0f} dB")
    check(band(sp1, 48, 52) < band(sp0, 48, 52) - 15, f"50 Hz uğultu: {band(sp0,48,52):.0f} → {band(sp1,48,52):.0f} dB")
    # sözleýşiň başy kesilmedi: konuşmanyň ilkinji 80 ms güýji arassa bilen deň derejede
    st = np.nonzero(np.abs(clean) > 0.02)[0][0]
    seg = slice(st, st + int(0.08 * SR))
    e_c, e_y = (clean[seg] ** 2).sum(), (y[seg] ** 2).sum()
    check(e_y > 0.5 * e_c, f"sözleýşiň başy ýitmedi (energiýa {100*e_y/e_c:.0f}%)")

print("Taýdan zarar: arassa ses (gürültüsiz) hafif güýçde az üýtgeýär")
cl = clean[:, None]
out = A.denoise(cl, SR, "light", highpass=True)
check(snr_db(clean, out[:, 0]) > 20, f"arassa sese hafif işlenende SNR {snr_db(clean, out[:, 0]):.1f} dB (> 20)")
print("Stereo / näbelli parametr")
st2 = np.concatenate([noisy, noisy], axis=1)
o2 = A.denoise(st2, SR, "light")
check(o2.shape == st2.shape, "stereo şekil saklandy")
try:
    A.denoise(noisy, SR, "hard")
    check(False, "näbelli güýç ValueError bermeli")
except ValueError:
    check(True, "näbelli güýç → ValueError")

print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
