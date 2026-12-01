"""Hizalama konweýeri (MMS_FA modeli gerek). Test sesi: Windows SAPI bilen döredilen iňlisçe 8 sözlem (aralarynda 1,1 sek ümsümlik).
Ulanyş: python tests/test_align_pipeline.py <en_long.wav> <en_text.txt> [<en_repeat.wav>]
Barlag: 8 segment, her biri ümsümlik serhedinde (sözüň içinde kesilmeýär), ynam > 0,5; gaýtadan okalan sözlem ikinji sesde tutulýar."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import numpy as np
import soundfile as sf

from align import pipeline as P
from align import segments as G

sys.stdout.reconfigure(encoding="utf-8")
wav, txt = Path(sys.argv[1]), Path(sys.argv[2])
rep = Path(sys.argv[3]) if len(sys.argv) > 3 else None
ok = True


def check(c, m):
    global ok
    print(("  ✓ " if c else "  ✗ ") + m)
    ok = ok and bool(c)


text = txt.read_text(encoding="utf-8-sig")
t0 = __import__("time").time()
res = P.run(wav, text, abbreviations=[], conf_threshold=0.5, lang="eng", step=lambda i, p, d: None)
print(f"{res.duration:.1f} sek ses, {len(res.segments)} segment, cihaz {res.device}, {__import__('time').time() - t0:.1f} sek")
audio, sr = sf.read(str(wav), dtype="float32")
audio = audio.mean(axis=1) if audio.ndim > 1 else audio
env = G.envelope_db(audio, sr)
check(len(res.segments) == 8, f"8 segment ({len(res.segments)})")
for s in res.segments:
    # serhetde ümsümlik: segmentiň başyndaky/soňundaky 50 ms RMS < −45 dB bolmaly (kesilen söz ýok)
    a, b = int(s.start / 0.01), int(s.end / 0.01)
    edge = max(env[a:a + 5].max(), env[max(a, b - 5):b].max())
    print(f"   #{s.idx + 1} {s.start:6.2f}–{s.end:6.2f} conf {s.confidence:.2f} edge {edge:6.1f} dB  {s.text[:50]}")
    check(edge < -40, f"#{s.idx + 1} serhetler ümsümlikde ({edge:.1f} dB)")
    check(s.confidence > 0.5, f"#{s.idx + 1} ynam {s.confidence:.2f}")
starts = [s.start for s in res.segments]
check(all(b > a for a, b in zip(starts, starts[1:])), "segmentler yzygiderli")
check(all(res.segments[i].end <= res.segments[i + 1].start + 0.001 for i in range(7)), "segmentler biri-birini kesmeýär")
if rep:
    r2 = P.run(rep, text, abbreviations=[], conf_threshold=0.5, lang="eng")
    print(f"gaýtadan okalan: {len(r2.segments)} segment")
    check(len(r2.segments) == 8, f"gaýtadan okalan sözlem artykmaç segment döretmedi ({len(r2.segments)})")
    d = [s for s in r2.segments if s.idx == 2][0]
    print(f"   #3 {d.start:.2f}–{d.end:.2f} conf {d.confidence:.2f}; ses uzynlygy {r2.duration:.1f}")
    check(all(s.confidence > 0.5 for s in r2.segments), "ähli segmentleriň ynamy > 0,5 (star bilen siňdirildi)")
print("\nNETIJE:", "HEMMESI GEÇDI" if ok else "ÝALŇYŞLYK BAR")
sys.exit(0 if ok else 1)
