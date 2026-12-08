"""Kitap import: taýýar ses (mp3/wav/flac/ogg/m4a…) + tekst → «bap» (LongRecording); sesiň başyny/soňuny kesmek.

Ses long/<bap>.wav (mono, 16 bit, asyl ýygylyk) edilip saklanýar; asyl yüklenen faýl sources/audio/ içinde galýar.
Kesmezden öň long/.orig/ içine nusga goýulýar. Soňra «Deňleşdirmä iber» (MMS_FA) we klipleri maglumat toplumyna goşmak adaty akyşdan.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import time
import unicodedata
from datetime import datetime
from pathlib import Path
from typing import Optional

import numpy as np
import soundfile as sf
from fastapi import APIRouter, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlmodel import select

import longtext as LT

from . import clips as C
from . import longform as L
from .db import manager, slugify
from .models import LongRecording, Segment, Source

router = APIRouter()
MAX_AUDIO = 3 * 1024 * 1024 * 1024
AUDIO_EXT = {".mp3", ".wav", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".aac", ".wma", ".mp4", ".webm"}
BLOCK = 1 << 20


def _replace(tmp: Path, dest: Path, tries: int = 10) -> None:
    """os.replace; Windows-da faýl gysga wagtlyk gulply bolsa (okaýan, antivirus) gaýtadan synanyşýar."""
    for i in range(tries):
        try:
            os.replace(tmp, dest)
            return
        except PermissionError:
            if i == tries - 1:
                raise HTTPException(409, f"{dest.name} başga programmada açyk. Pleýeri ýa-da ony ulanýan programmany ýapyp, täzeden synanyşyň.")
            time.sleep(0.3)


# ---------------------------------------------------------------- ses → mono 16-bit WAV
def _ffmpeg() -> Optional[str]:
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _sf_to_wav(src: Path, dest: Path) -> tuple[int, float]:
    with sf.SoundFile(str(src)) as r:
        sr = r.samplerate
        with sf.SoundFile(str(dest), "w", samplerate=sr, channels=1, subtype="PCM_16", format="WAV") as w:
            while True:
                x = r.read(BLOCK, dtype="float32", always_2d=True)
                if len(x) == 0:
                    break
                w.write(np.clip(x.mean(axis=1), -1.0, 1.0))
    return sr, sf.info(str(dest)).duration


def to_wav(src: Path, dest: Path) -> tuple[int, float]:
    """(sample_rate, duration_s). Ilki soundfile, bolmasa ffmpeg (imageio-ffmpeg) arkaly."""
    tmp = dest.with_suffix(".part.wav")
    try:
        try:
            out = _sf_to_wav(src, tmp)
        except Exception as e1:
            exe = _ffmpeg()
            if not exe:
                raise ValueError(f"Ses okalmady ({e1}); ffmpeg tapylmady") from e1
            tmp.unlink(missing_ok=True)
            p = subprocess.run([exe, "-y", "-v", "error", "-i", str(src), "-vn", "-ac", "1", "-c:a", "pcm_s16le", str(tmp)],
                               capture_output=True, text=True)
            if p.returncode != 0 or not tmp.exists():
                raise ValueError(f"Ses okalmady: {p.stderr.strip()[:200] or e1}") from e1
            out = (sf.info(str(tmp)).samplerate, sf.info(str(tmp)).duration)
        _replace(tmp, dest)
        return out
    finally:
        tmp.unlink(missing_ok=True)


# ---------------------------------------------------------------- tekst
def _read_text_file(path: Path, title: str) -> str:
    if path.suffix.lower() == ".pdf":
        parsed = LT.parse(path)
        ch = LT.whole(parsed, title or path.stem)
        return "\n\n".join(LT.chapter_text(c)[0] for c in ch)
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "utf-16", "cp1254", "cp1251"):
        try:
            return raw.decode(enc)
        except UnicodeError:
            continue
    return raw.decode("utf-8", "replace")


def clean_text(t: str) -> str:
    t = unicodedata.normalize("NFC", t).replace("\r\n", "\n").replace("\r", "\n").replace("­", "").replace(" ", " ")
    t = re.sub(r"[ \t]+", " ", t).strip()
    if not re.search(r"\n\s*\n", t):          # boş setir ýok: her setir bir paragraf
        t = re.sub(r"\n+", "\n\n", t)
    t = re.sub(r"\n{3,}", "\n\n", t)
    return t


async def _save(file: UploadFile, folder: Path, exts: set[str], limit: int, what: str) -> Path:
    name = file.filename or "file"
    ext = Path(name).suffix.lower()
    if ext not in exts:
        raise HTTPException(400, f"{what}: goldanmaýan görnüş ({ext or 'ýok'})")
    folder.mkdir(parents=True, exist_ok=True)
    stem = slugify(Path(name).stem) or "kitap"
    dest = folder / f"{stem}{ext}"
    k = 1
    while dest.exists():
        k += 1
        dest = folder / f"{stem}-{k}{ext}"
    size = 0
    with dest.open("wb") as f:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > limit:
                f.close(); dest.unlink(missing_ok=True)
                raise HTTPException(413, f"{what} gaty uly")
            f.write(chunk)
    return dest


# ---------------------------------------------------------------- import
@router.post("/api/long/import")
async def import_book(audio: UploadFile, text_file: Optional[UploadFile] = None, text: str = Form(""), title: str = Form("")):
    import anyio
    proj = L._proj()
    a_src = await _save(audio, proj / "sources" / "audio", AUDIO_EXT, MAX_AUDIO, "Ses")
    body = text or ""
    t_src: Optional[Path] = None
    if text_file is not None and (text_file.filename or ""):
        t_src = await _save(text_file, proj / "sources", {".txt", ".pdf"}, L.MAX_UPLOAD, "Tekst")
        try:
            body = await anyio.to_thread.run_sync(_read_text_file, t_src, title)
        except Exception as e:
            t_src.unlink(missing_ok=True)
            raise HTTPException(400, f"Tekst okalmady: {e}")
    body = clean_text(body)
    if len(body) < 20:
        raise HTTPException(400, "Tekst gaty gysga ýa-da ýok (iň az 20 nyşan)")
    title = (title or Path(audio.filename or "kitap").stem).strip()

    with manager.session() as s:
        have = s.exec(select(LongRecording)).all()
        n = max([r.idx for r in have], default=0) + 1
        used = {r.name for r in have}
    name = f"bap-{n:02d}"
    while name in used:
        n += 1
        name = f"bap-{n:02d}"
    dest = proj / "long" / f"{name}.wav"
    dest.parent.mkdir(exist_ok=True)
    try:
        sr, dur = await anyio.to_thread.run_sync(to_wav, a_src, dest)
    except ValueError as e:
        raise HTTPException(400, str(e))
    if dur < 1:
        dest.unlink(missing_ok=True)
        raise HTTPException(400, "Ses 1 sekuntdan gysga")

    paras = [p for p in re.split(r"\n\s*\n", body) if p.strip()]
    with manager.session() as s:
        src = Source(filename=(t_src.name if t_src else f"{slugify(title)}.txt"), kind="text", role="book", pages=1)
        s.add(src); s.commit(); s.refresh(src)
        rec = LongRecording(source_id=src.id, idx=n, name=name, title=title, text=body, paragraph_pages=json.dumps([1] * len(paras)),
                            page_from=1, page_to=1, filename=dest.name, duration=round(dur, 3), sample_rate=sr, channels=1,
                            bit_depth="16", status="recorded", origin="import")
        s.add(rec); s.commit(); s.refresh(rec)
        out = L.rec_dict(rec, full=True)
    L._emit(out["id"])
    return {**out, "imported_from": a_src.name}


# ---------------------------------------------------------------- baş/soň kesmek
class TrimBody(BaseModel):
    start: float = 0.0   # saklanjak aralygyň başy (sek)
    end: float = 0.0     # saklanjak aralygyň soňy (sek); 0 = ahyryna çenli


@router.post("/api/long/{rid}/trim")
def trim(rid: int, body: TrimBody):
    proj = L._proj()
    with manager.session() as s:
        r = L._get(s, rid)
        if r.status not in ("recorded", "aligned"):
            raise HTTPException(409, "Diňe ýazylyp gutarylan / import edilen bap kesilýär")
        if any(g.clip_id for g in s.exec(select(Segment).where(Segment.recording_id == rid)).all()):
            raise HTTPException(409, "Bu bapdan klipler eýýäm maglumat toplumyna goşulypdyr; kesmek segmentleri bozar")
        p = L.wav_path(r)
        name = r.name
    if not p.exists():
        raise HTTPException(404, "Ses faýly ýok")
    info = sf.info(str(p))
    sr, total = info.samplerate, info.frames
    a = max(0, int(round(body.start * sr)))
    b = total if body.end <= 0 else min(total, int(round(body.end * sr)))
    if a == 0 and b >= total:
        raise HTTPException(400, "Üýtgeşme ýok")
    if b - a < sr:
        raise HTTPException(400, "Galan ses 1 sekuntdan az bolardy")

    orig_dir = proj / "long" / ".orig"
    orig_dir.mkdir(parents=True, exist_ok=True)
    bak = orig_dir / f"{name}__pre-trim_{datetime.now():%Y%m%d_%H%M%S}.wav"
    shutil.copy2(p, bak)
    tmp = p.with_suffix(".trim.wav")
    try:
        with sf.SoundFile(str(p)) as r_f, sf.SoundFile(str(tmp), "w", samplerate=sr, channels=info.channels, subtype=info.subtype, format="WAV") as w:
            r_f.seek(a)
            left = b - a
            while left > 0:
                x = r_f.read(min(BLOCK, left), dtype="float32", always_2d=True)
                if len(x) == 0:
                    break
                w.write(x)
                left -= len(x)
        _replace(tmp, p)
    finally:
        tmp.unlink(missing_ok=True)

    new_dur = sf.info(str(p)).duration
    shift = a / sr
    with manager.session() as s:
        r = L._get(s, rid)
        for g in s.exec(select(Segment).where(Segment.recording_id == rid)).all():
            s.delete(g)
        mk = [dict(m, t=round(m["t"] - shift, 3)) for m in L._loads(r.markers, []) if 0 <= m.get("t", -1) - shift <= new_dur]
        r.markers = json.dumps(mk, ensure_ascii=False)
        r.para_marks = "[]"
        r.duration = round(new_dur, 3)
        r.status = "recorded"
        r.align_state, r.align_progress, r.align_step, r.align_detail, r.align_error = "idle", 0.0, 0, "", ""
        s.add(r); s.commit(); s.refresh(r)
        out = L.rec_dict(r, full=True)
    L._emit(rid)
    return {**out, "trimmed": {"from": round(a / sr, 3), "to": round(b / sr, 3), "backup": str(bak.relative_to(proj))}}
