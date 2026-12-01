"""CLI: python -m align <ses.wav> <tekst.txt> <çykyş_papka> [--conf 0.7] [--lang tuk] [--markers markers.json]

Çykyş papka:
  <ad>_0001.wav, <ad>_0001.txt ...   her sözlem üçin kesilen WAV + tekst (asyl formatda, üýtgedilmän)
  segments.csv                       idx|file|start|end|confidence|flag|text
  segments.json                      doly maglumat (söz wagtlary bilen)
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

import soundfile as sf

from . import pipeline as P


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(prog="python -m align", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("audio", type=Path)
    ap.add_argument("text", type=Path)
    ap.add_argument("out", type=Path)
    ap.add_argument("--conf", type=float, default=0.7, help="ynam çäkden pes bolsa bellenýär (0.7)")
    ap.add_argument("--lang", default="tuk", help="uroman dil kody (tuk)")
    ap.add_argument("--markers", type=Path, help="[{'t': sek, 'kind': 'again'}] JSON (täzeden okalan ýerler)")
    ap.add_argument("--abbr", type=Path, help="gysgaltmalar sanawy (her setirde bir)")
    a = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")  # type: ignore[attr-defined]

    text = a.text.read_text(encoding="utf-8-sig")
    abbr = [x.strip() for x in a.abbr.read_text(encoding="utf-8").splitlines() if x.strip()] if a.abbr else None
    markers = json.loads(a.markers.read_text(encoding="utf-8")) if a.markers else []
    if abbr is None:
        from app.db import DEFAULT_SETTINGS
        abbr = DEFAULT_SETTINGS["abbreviations"]

    def step(i: int, p: float, d: str) -> None:
        print(f"\r[{i + 1}/5] {P.STEPS[i]} {int(p * 100):3d}% {d}".ljust(100), end="", flush=True)

    res = P.run(a.audio, text, abbreviations=abbr, conf_threshold=a.conf, markers=markers, lang=a.lang, step=step)
    print()
    a.out.mkdir(parents=True, exist_ok=True)
    info = sf.info(str(a.audio))
    data, sr = sf.read(str(a.audio), dtype="float32", always_2d=True)
    stem = a.audio.stem
    rows = []
    for s in res.segments:
        name = f"{stem}_{s.idx + 1:04d}"
        a0, b0 = int(s.start * sr), int(s.end * sr)
        sf.write(str(a.out / f"{name}.wav"), data[a0:b0], sr, subtype=info.subtype)
        (a.out / f"{name}.txt").write_text(s.text + "\n", encoding="utf-8")
        rows.append([s.idx + 1, f"{name}.wav", f"{s.start:.3f}", f"{s.end:.3f}", f"{s.confidence:.3f}", s.flag_reason if s.flagged else "", s.text])
    with (a.out / "segments.csv").open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter="|")
        w.writerow(["idx", "file", "start", "end", "confidence", "flag", "text"])
        w.writerows(rows)
    (a.out / "segments.json").write_text(json.dumps([s.__dict__ for s in res.segments], ensure_ascii=False, indent=1), encoding="utf-8")
    low = sum(1 for s in res.segments if s.flagged)
    print(f"{len(res.segments)} segment ({low} bellenen), {res.unaligned} sözlem hizalanmady · {res.duration:.1f} sek · {res.device} → {a.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
