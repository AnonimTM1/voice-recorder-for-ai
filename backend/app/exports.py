"""Eksport: Piper (TTS), STT (wav2vec2) we statistika hasabaty. Ilerleme WebSocket bilen (export.progress / export.done)."""
from __future__ import annotations

import csv
import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlmodel import select

import audioops as A

from . import clips as C
from .db import manager
from .models import Clip, LongRecording, Segment

router = APIRouter()
jobs: dict[str, dict] = {}

TK = list("abçdeäfghijžklmnňoöprsştuüwyýz")   # Türkmen elipbiýi (30 harp)
TK_SPECIAL = list("äçžňöşüý")


class ExportBody(BaseModel):
    kind: str                    # piper | stt | stats
    include_warn: bool = False   # Duýduryşly klipleri hem goş
    val_percent: int = 10        # STT: val bölegi (%)
    denoise: Optional[str] = None  # None | light | medium (eksport nusgasynda gürültü azaltmak)


def _selected(include_warn: bool) -> list[Clip]:
    ok = {"ok", "warn"} if include_warn else {"ok"}
    with manager.session() as s:
        rows = s.exec(select(Clip).where(Clip.deleted == False)).all()  # noqa: E712
    return sorted([c for c in rows if c.status in ok and (c.text or "").strip()], key=lambda c: c.filename)


def _line(t: str) -> str:
    """Bir setirlik tekst; Piper CSV delimiter '|' bolany üçin içinden aýrylýar."""
    return re.sub(r"\s+", " ", (t or "").replace("|", ",")).strip()


def _emit(job: dict, **kw) -> None:
    job.update(kw)
    C.service.emit("export.progress", {k: job[k] for k in ("id", "kind", "stage", "pct", "done", "total", "status")})


def _csv_write(path: Path, rows: list[list], delimiter: str, header: Optional[list] = None) -> None:
    with path.open("w", encoding="utf-8", newline="") as f:
        w = csv.writer(f, delimiter=delimiter, lineterminator="\n", quoting=csv.QUOTE_MINIMAL if delimiter == "," else csv.QUOTE_NONE, escapechar="\\" if delimiter == "|" else None)
        if header:
            w.writerow(header)
        w.writerows(rows)


def _unique_dir(parent: Path, base: str) -> Path:
    """Şol bir sekuntda iki eksport bolsa at çaknyşmasyn: base, base-2, base-3 ..."""
    d, k = parent / base, 1
    while d.exists():
        k += 1
        d = parent / f"{base}-{k}"
    return d


def _run(job: dict, body: ExportBody) -> None:
    proj = manager.path
    assert proj
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    try:
        if body.kind == "stats":
            out = _unique_dir(proj / "exports", f"stats_{stamp}")
            out.mkdir(parents=True)
            res = _stats(job, out)
        else:
            clips = _selected(body.include_warn)
            if not clips:
                raise ValueError("Eksport üçin klip ýok (diňe tekstli OK klipler alynýar)")
            sr = 22050 if body.kind == "piper" else 16000
            out = _unique_dir(proj / "exports", f"{body.kind}_{stamp}")
            wavs = out / "wavs"
            wavs.mkdir(parents=True)
            job.update(total=len(clips), done=0)
            _emit(job, stage="Sesler öwrülýär", pct=0, status="running")
            peaks = []
            for i, c in enumerate(clips, 1):
                peaks.append(A.export_wav(proj / "clips" / c.filename, wavs / c.filename, sr, denoise_level=body.denoise))
                job["done"] = i
                _emit(job, pct=round(i / len(clips) * 92, 1))
            _emit(job, stage="Metadata ýazylýar")
            if body.kind == "piper":
                # Piper: <ad>.wav|<tekst>, başlyksyz, '|' delimiter (piper1-gpl docs/TRAINING.md)
                _csv_write(out / "metadata.csv", [[c.filename, _line(c.text or "")] for c in clips], "|")
                extra = {"sample_rate": 22050, "metadata": "metadata.csv"}
            else:
                val_n = max(0, min(50, body.val_percent))
                val = {c.filename for c in clips if int(hashlib.sha1(c.filename.encode()).hexdigest(), 16) % 100 < val_n}
                if len(clips) >= 10 and not val:
                    val = {clips[len(clips) // 2].filename}
                rows_t = [[f"wavs/{c.filename}", _line(c.text or "")] for c in clips if c.filename not in val]
                rows_v = [[f"wavs/{c.filename}", _line(c.text or "")] for c in clips if c.filename in val]
                _csv_write(out / "train.csv", rows_t, ",", ["path", "text"])
                _csv_write(out / "val.csv", rows_v, ",", ["path", "text"])
                # kitapdan gelen klipler üçin segment_id → bap ady = «source» (wav2vec2 betigi wideo boýunça bölýär)
                with manager.session() as s:
                    seg2rec = {g.id: g.recording_id for g in s.exec(select(Segment)).all()}
                    rec_name = {r.id: r.name for r in s.exec(select(LongRecording)).all()}
                rows_f = [[f"studio/{c.filename}", _line(c.text or "").lower(), round(c.duration, 3),
                           f"studio:{rec_name.get(seg2rec.get(c.segment_id), 'sozlem')}"] for c in clips]
                # train_colab.py (--csv) formaty: audio,text,duration,source. Sesler wavs/ -> <work-dir>/audio/data/studio/
                _csv_write(out / "final_part.csv", rows_f, ",", ["audio", "text", "duration", "source"])
                extra = {"sample_rate": 16000, "train": len(rows_t), "val": len(rows_v)}
            res = {"denoise": body.denoise, "count": len(clips), "duration": round(sum(c.duration for c in clips), 2), "max_peak_db": round(max(peaks), 2), **extra}
        res.update(kind=body.kind, dir=str(out), name=out.name)
        job.update(result=res)
        _emit(job, stage="Tamam", pct=100, status="done")
        C.service.emit("export.done", {"id": job["id"], **res})
    except Exception as e:
        job["error"] = str(e)
        _emit(job, stage="Ýalňyşlyk", status="error")
        C.service.emit("export.error", {"id": job["id"], "error": str(e)})


def _stats(job: dict, out: Path) -> dict:
    with manager.session() as s:
        rows = [c for c in s.exec(select(Clip).where(Clip.deleted == False)).all()]  # noqa: E712
    _emit(job, stage="Statistika hasaplanýar", pct=10, status="running", total=len(rows), done=0)
    total = sum(c.duration for c in rows)
    by_status = {k: sum(1 for c in rows if c.status == k) for k in ("ok", "warn", "bad", "none")}
    hist: dict[str, int] = {}
    for c in rows:
        b = "15+" if c.duration >= 15 else str(int(c.duration))
        hist[b] = hist.get(b, 0) + 1
    hist = {k: hist.get(k, 0) for k in [str(i) for i in range(15)] + ["15+"]}
    chars: dict[str, int] = {ch: 0 for ch in TK}
    other: dict[str, int] = {}
    for c in rows:
        for ch in (c.text or "").lower():
            if ch in chars:
                chars[ch] += 1
            elif ch.isalpha():
                other[ch] = other.get(ch, 0) + 1
    durs = sorted(c.duration for c in rows)
    stats = {
        "clips": len(rows), "total_seconds": round(total, 2), "total_hours": round(total / 3600, 3),
        "by_status": by_status, "mean_seconds": round(total / len(rows), 3) if rows else 0,
        "median_seconds": round(durs[len(durs) // 2], 3) if durs else 0,
        "ideal_range_1_15s": sum(1 for d in durs if 1 <= d <= 15),
        "duration_histogram": hist, "char_coverage": chars, "missing_letters": [k for k, v in chars.items() if v == 0],
        "special_letters": {k: chars[k] for k in TK_SPECIAL}, "other_letters": other,
        "generated": datetime.now().isoformat(timespec="seconds"),
    }
    (out / "stats.json").write_text(json.dumps(stats, ensure_ascii=False, indent=2), encoding="utf-8")
    _csv_write(out / "clips.csv", [[c.filename, round(c.duration, 3), c.rms_db, c.peak_db, c.lufs, c.status, c.clip_events, _line(c.text or "")] for c in sorted(rows, key=lambda c: c.filename)], ",",
               ["file", "duration_s", "rms_db", "peak_db", "lufs", "status", "clip_events", "text"])
    _csv_write(out / "char_coverage.csv", [[k, v] for k, v in chars.items()], ",", ["letter", "count"])
    return {"count": len(rows), "duration": round(total, 2), "by_status": by_status, "histogram": hist, "char_coverage": chars, "missing_letters": stats["missing_letters"]}


@router.post("/api/export")
def start_export(body: ExportBody):
    if not manager.path:
        raise HTTPException(409, "Taslama açylmady")
    if body.kind not in ("piper", "stt", "stats"):
        raise HTTPException(400, "Näbelli format")
    if any(j["status"] == "running" for j in jobs.values()):
        raise HTTPException(409, "Başga eksport işleýär")
    job = {"id": uuid.uuid4().hex[:8], "kind": body.kind, "stage": "Başlaýar", "pct": 0, "done": 0, "total": 0, "status": "running"}
    jobs[job["id"]] = job
    threading.Thread(target=_run, args=(job, body), daemon=True).start()
    return job


@router.get("/api/export/{jid}")
def get_job(jid: str):
    if jid not in jobs:
        raise HTTPException(404, "Iş tapylmady")
    return jobs[jid]


@router.get("/api/export-preview")
def preview(include_warn: bool = False):
    """Eksporta girjek klipleriň sany/dowamlylygy (dialog üçin)."""
    if not manager.path:
        raise HTTPException(409, "Taslama açylmady")
    sel = _selected(include_warn)
    with manager.session() as s:
        total = len(s.exec(select(Clip).where(Clip.deleted == False)).all())  # noqa: E712
    return {"selected": len(sel), "duration": round(sum(c.duration for c in sel), 2), "total": total}


class OpenBody(BaseModel):
    path: str


@router.post("/api/open-folder")
def open_folder(body: OpenBody):
    """Eksport papkasyny OS faýl dolandyryjysynda açýar (diňe taslamanyň içindäki ýol)."""
    if not manager.path:
        raise HTTPException(409, "Taslama açylmady")
    p = Path(body.path).resolve()
    if manager.path.resolve() not in p.parents and p != manager.path.resolve():
        raise HTTPException(400, "Diňe taslama papkasynyň içi")
    if not p.exists():
        raise HTTPException(404, "Papka ýok")
    if sys.platform.startswith("win"):
        os.startfile(str(p))  # type: ignore[attr-defined]
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(p)])
    else:
        subprocess.Popen(["xdg-open", str(p)])
    return {"ok": True}
