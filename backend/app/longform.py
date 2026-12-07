"""Uzyn okamak: çeşme (PDF/tekst) → baplar, bap ýazgysy (5 sek-lyk bölekler bilen long/<bap>.wav), belgiler.

Ýazgy diske her bölekden soň ýazylýar we WAV başlygy her gezek täzelenýär: brauzer çökse-de faýl okalýar.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import struct
from datetime import datetime
from pathlib import Path
from typing import Optional

import numpy as np
import soundfile as sf
from fastapi import APIRouter, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel
from sqlmodel import select

import longtext as LT
import quality as Q

from . import clips as C
from .db import manager, slugify
from .models import LongRecording, Segment, Source

router = APIRouter()
audio_router = APIRouter()
MAX_UPLOAD = 200 * 1024 * 1024
BYTES = {"16": 2, "24": 3, "32f": 4}


def _proj() -> Path:
    if not manager.path:
        raise HTTPException(409, "Taslama açylmady")
    return manager.path


# ---------------------------------------------------------------- WAV (ösýän faýl)
def wav_header(frames: int, sr: int, ch: int, bits: str) -> bytes:
    b = BYTES[bits]
    data = frames * ch * b
    fmt_tag = 3 if bits == "32f" else 1
    return (b"RIFF" + struct.pack("<I", 36 + data) + b"WAVE" + b"fmt " + struct.pack("<IHHIIHH", 16, fmt_tag, ch, sr, sr * ch * b, ch * b, b * 8)
            + b"data" + struct.pack("<I", data))


def wav_path(rec: LongRecording) -> Path:
    return _proj() / "long" / f"{rec.name}.wav"


def frames_on_disk(rec: LongRecording) -> int:
    p = wav_path(rec)
    if not p.exists():
        return 0
    fs = max(1, rec.channels) * BYTES.get(rec.bit_depth, 2)
    return max(0, (p.stat().st_size - 44) // fs)


def _trash_file(path: Path) -> Optional[Path]:
    if not path.exists():
        return None
    dest_dir = _proj() / "trash" / "long"
    dest_dir.mkdir(parents=True, exist_ok=True)
    dest = dest_dir / f"{path.stem}__{datetime.now():%Y%m%d_%H%M%S}{path.suffix}"
    shutil.move(str(path), str(dest))
    return dest


# ---------------------------------------------------------------- sözlük
def _loads(s: str, default):
    try:
        return json.loads(s)
    except ValueError:
        return default


def _low_count(rid: Optional[int]) -> int:
    """Belgilenen (pes ynamly), entek tassyklanmadyk we maglumat toplumyna goşulmadyk segmentler."""
    from sqlalchemy import func
    with manager.session() as s:
        return s.exec(select(func.count()).select_from(Segment).where(Segment.recording_id == rid, Segment.flagged == True, Segment.accepted == False, Segment.clip_id == None)).one()  # noqa: E712,E711


def rec_dict(r: LongRecording, full: bool = False) -> dict:
    paras = [p for p in re.split(r"\n\s*\n", r.text) if p.strip()]
    frames = frames_on_disk(r) if r.status in ("recording",) else 0
    dur = r.duration if r.status != "recording" else (frames / r.sample_rate if r.sample_rate else 0.0)
    d = {
        "id": r.id, "idx": r.idx, "name": r.name, "title": r.title, "origin": r.origin, "status": r.status, "duration": round(dur, 2),
        "page_from": r.page_from, "page_to": r.page_to, "paragraphs": len(paras), "source_id": r.source_id,
        "words": len(r.text.split()), "sample_rate": r.sample_rate, "channels": r.channels, "bit_depth": r.bit_depth,
        "markers": len(_loads(r.markers, [])),
        "low": _low_count(r.id),
        "align": {"state": r.align_state, "progress": round(r.align_progress, 1), "step": r.align_step, "detail": r.align_detail, "error": r.align_error},
    }
    if full:
        d.update({"paragraphs_list": paras, "paragraph_pages": _loads(r.paragraph_pages, []), "marker_list": _loads(r.markers, []),
                  "para_marks": _loads(r.para_marks, []), "text": r.text})
    return d


def listing() -> dict:
    with manager.session() as s:
        recs = s.exec(select(LongRecording).order_by(LongRecording.idx, LongRecording.id)).all()
        src = s.exec(select(Source).where(Source.role == "long").order_by(Source.id.desc())).first()
        return {
            "source": {"id": src.id, "filename": src.filename, "pages": src.pages, "kind": src.kind} if src else None,
            "chapters": [rec_dict(r) for r in recs],
        }


def _emit(rec_id: Optional[int] = None) -> None:
    C.service.emit("long.changed", {"id": rec_id})


def _get(s, rid: int) -> LongRecording:
    r = s.get(LongRecording, rid)
    if not r:
        raise HTTPException(404, "Bap tapylmady")
    return r


@router.get("/api/long")
def get_listing():
    _proj()
    return listing()


@router.get("/api/long/{rid}")
def get_one(rid: int):
    _proj()
    with manager.session() as s:
        return rec_dict(_get(s, rid), full=True)


# ---------------------------------------------------------------- çeşme ýüklemek we baplara bölmek
async def _save_upload(file: UploadFile, folder: Path) -> tuple[Path, str]:
    name = file.filename or "source.pdf"
    ext = Path(name).suffix.lower()
    if ext not in (".pdf", ".txt"):
        raise HTTPException(400, "Diňe PDF ýa-da .txt faýl")
    stem = slugify(Path(name).stem)
    dest = folder / f"{stem}{ext}"
    k = 1
    while dest.exists():
        k += 1
        dest = folder / f"{stem}-{k}{ext}"
    size = 0
    with dest.open("wb") as f:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_UPLOAD:
                f.close(); dest.unlink(missing_ok=True)
                raise HTTPException(413, "Faýl 200 MB-dan uly")
            f.write(chunk)
    return dest, name


def _create_chapters(sid: int, chapters: list[LT.Chapter]) -> int:
    with manager.session() as s:
        have = s.exec(select(LongRecording)).all()
        n = max([r.idx for r in have], default=0)
        used = {r.name for r in have}
        made = 0
        for ch in chapters:
            text, pages = LT.chapter_text(ch)
            if not text.strip():
                continue
            n += 1
            name = f"bap-{n:02d}"
            while name in used:
                n += 1
                name = f"bap-{n:02d}"
            used.add(name)
            s.add(LongRecording(source_id=sid, idx=n, name=name, title=ch.title, text=text, paragraph_pages=json.dumps(pages),
                                page_from=ch.page_from, page_to=ch.page_to))
            made += 1
        s.commit()
    return made


@router.post("/api/long/source")
async def upload_source(file: UploadFile):
    proj = _proj()
    dest, display = await _save_upload(file, proj / "sources")
    import anyio
    try:
        parsed = await anyio.to_thread.run_sync(LT.parse, dest)
    except Exception as e:
        dest.unlink(missing_ok=True)
        raise HTTPException(400, f"Faýl okalmady: {e}")
    if sum(len(p.text) for p in parsed.paras) < 20:
        dest.unlink(missing_ok=True)
        raise HTTPException(400, "Tekst gatlagy tapylmady (skanerlenen PDF bolmagy mümkin)")
    with manager.session() as s:
        src = Source(filename=display, kind="pdf" if dest.suffix.lower() == ".pdf" else "text", role="long", pages=parsed.pages)
        s.add(src); s.commit(); s.refresh(src)
        sid = src.id
    stored = dest.name
    chapters = LT.from_toc(parsed)
    made = _create_chapters(sid, chapters) if chapters else 0
    _emit()
    return {**listing(), "source_id": sid, "stored": stored, "auto": made, "needs_define": made == 0}


class DefineBody(BaseModel):
    mode: str            # pages | pattern | whole | toc
    spec: str = ""       # pages: «1-5 Giriş; 6-12», pattern: regex
    title: str = ""      # whole


@router.post("/api/long/source/{sid}/define")
async def define_chapters(sid: int, body: DefineBody):
    proj = _proj()
    with manager.session() as s:
        src = s.get(Source, sid)
        if not src or src.role != "long":
            raise HTTPException(404, "Çeşme tapylmady")
        existing = s.exec(select(LongRecording).where(LongRecording.source_id == sid)).all()
        keep = [r for r in existing if r.status != "todo"]
        stored = next((p for p in (proj / "sources").iterdir() if p.stem.startswith(slugify(Path(src.filename).stem)) and p.suffix.lower() in (".pdf", ".txt")), None)
    if not stored:
        raise HTTPException(404, "Çeşme faýly tapylmady")
    import anyio
    parsed = await anyio.to_thread.run_sync(LT.parse, stored)
    try:
        if body.mode == "pages":
            chapters = LT.by_ranges(parsed, body.spec)
        elif body.mode == "pattern":
            chapters = LT.by_pattern(parsed, body.spec)
        elif body.mode == "toc":
            chapters = LT.from_toc(parsed)
            if not chapters:
                raise ValueError("Bu faýlda mazmun (TOC) ýok")
        else:
            chapters = LT.whole(parsed, body.title or Path(src.filename).stem)
    except ValueError as e:
        raise HTTPException(400, str(e))
    # ýazylan baplar saklanýar; diňe «ýazylmadyk» baplar täzeden kesgitlenýär
    done_pages = {(r.page_from, r.page_to) for r in keep}
    chapters = [c for c in chapters if (c.page_from, c.page_to) not in done_pages]
    with manager.session() as s:
        for r in s.exec(select(LongRecording).where(LongRecording.source_id == sid, LongRecording.status == "todo")).all():
            s.delete(r)
        s.commit()
    made = _create_chapters(sid, chapters)
    if not made:
        raise HTTPException(400, "Bap döredilmedi (tekst ýok)")
    _emit()
    return {**listing(), "made": made, "kept": len(keep)}


class PatchBody(BaseModel):
    title: Optional[str] = None
    text: Optional[str] = None


@router.patch("/api/long/{rid}")
def patch_one(rid: int, body: PatchBody):
    _proj()
    with manager.session() as s:
        r = _get(s, rid)
        if body.title is not None:
            r.title = body.title.strip()
        if body.text is not None:
            t = re.sub(r"\r\n?", "\n", body.text).strip()
            if not t:
                raise HTTPException(400, "Tekst boş bolup bilmez")
            if t != r.text:
                old_paras = [p for p in re.split(r"\n\s*\n", r.text) if p.strip()]
                pages = _loads(r.paragraph_pages, [])
                new_paras = [p for p in re.split(r"\n\s*\n", t) if p.strip()]
                if len(new_paras) != len(old_paras):   # sahypa sanawy paragraf sanyna ýetişmese soňky sahypa bilen dolýar
                    last = pages[-1] if pages else r.page_from
                    pages = (pages + [last] * len(new_paras))[:len(new_paras)]
                    r.paragraph_pages = json.dumps(pages)
                r.text = t
                if r.align_state == "done":
                    r.align_state = "idle"   # tekst üýtgän bolsa öňki hizalama ýaramaz
                    r.status = "recorded" if r.status == "aligned" else r.status
                    for sg in s.exec(select(Segment).where(Segment.recording_id == rid)).all():
                        s.delete(sg)
        s.add(r); s.commit(); s.refresh(r)
        out = rec_dict(r, full=True)
    _emit(rid)
    return out


@router.delete("/api/long/{rid}")
def delete_one(rid: int):
    _proj()
    with manager.session() as s:
        r = _get(s, rid)
        _trash_file(wav_path(r))
        for sg in s.exec(select(Segment).where(Segment.recording_id == rid)).all():
            s.delete(sg)
        s.delete(r); s.commit()
    _emit(rid)
    return listing()


# ---------------------------------------------------------------- ýazga almak (bölek-bölek)
class StartBody(BaseModel):
    sample_rate: int
    channels: int = 1
    bit_depth: str = "16"
    resume: bool = False


@router.post("/api/long/{rid}/start")
def start_recording(rid: int, body: StartBody):
    _proj()
    if body.bit_depth not in BYTES:
        raise HTTPException(400, "bit_depth 16 | 24 | 32f")
    with manager.session() as s:
        r = _get(s, rid)
        p = wav_path(r)
        if body.resume and p.exists() and r.status == "recording":
            if (r.sample_rate, r.channels, r.bit_depth) != (body.sample_rate, body.channels, body.bit_depth):
                raise HTTPException(409, f"Ýarym galan ýazgy başga formatda ({r.sample_rate} Hz · {r.channels} kanal · {r.bit_depth}); şol sazlamany ulanyň ýa-da täzeden başlaň")
            frames = frames_on_disk(r)
            return {"frames": frames, "seconds": frames / r.sample_rate, "resumed": True}
        # öňki ýazgy (bar bolsa) trash/long/ -a gidýär; ýitirilmeýär
        old = _trash_file(p)
        for sg in s.exec(select(Segment).where(Segment.recording_id == rid)).all():
            s.delete(sg)
        r.sample_rate, r.channels, r.bit_depth = body.sample_rate, body.channels, body.bit_depth
        r.filename = p.name
        r.status = "recording"
        r.duration = 0.0
        r.markers, r.para_marks = "[]", "[]"
        r.align_state, r.align_progress, r.align_step, r.align_detail, r.align_error = "idle", 0.0, 0, "", ""
        p.parent.mkdir(exist_ok=True)
        p.write_bytes(wav_header(0, body.sample_rate, body.channels, body.bit_depth))
        s.add(r); s.commit()
    _emit(rid)
    return {"frames": 0, "seconds": 0.0, "resumed": False, "trashed": old.name if old else None}


@router.post("/api/long/{rid}/chunk")
async def post_chunk(rid: int, request: Request, offset: int):
    """Ham PCM bölegi (başlyksyz). `offset` = bu bölekden öň diskdäki kadr sany; gaýtadan iberme (retry) zyýan bermeýär."""
    _proj()
    data = await request.body()
    with manager.session() as s:
        r = _get(s, rid)
        if r.status != "recording":
            raise HTTPException(409, "Bu bap ýazga alynmaýar")
        sr, ch, bits = r.sample_rate, r.channels, r.bit_depth
    fs = ch * BYTES[bits]
    if len(data) % fs:
        raise HTTPException(400, "Bölek kadr çäginde däl")
    p = wav_path(r)
    have = frames_on_disk(r)
    if offset > have:
        raise HTTPException(409, f"Aralykda boşluk: diskde {have} kadr bar, {offset} gelýär")
    frames = offset + len(data) // fs
    with p.open("r+b") as f:
        f.seek(44 + offset * fs)
        f.truncate()
        f.write(data)
        f.seek(0)
        f.write(wav_header(frames, sr, ch, bits))
        f.flush()
        os.fsync(f.fileno())
    return {"frames": frames, "seconds": round(frames / sr, 3)}


class MarkBody(BaseModel):
    markers: list[dict] = []
    para_marks: list[dict] = []


@router.put("/api/long/{rid}/markers")
def put_markers(rid: int, body: MarkBody):
    _proj()
    with manager.session() as s:
        r = _get(s, rid)
        r.markers = json.dumps(body.markers, ensure_ascii=False)
        r.para_marks = json.dumps(body.para_marks)
        s.add(r); s.commit()
    return {"ok": True}


@router.post("/api/long/{rid}/finish")
def finish_recording(rid: int, body: MarkBody):
    _proj()
    with manager.session() as s:
        r = _get(s, rid)
        p = wav_path(r)
        frames = frames_on_disk(r)
        if frames < r.sample_rate * 1:
            raise HTTPException(400, "Ýazgy gaty gysga (1 sekuntdan az)")
        r.duration = round(frames / r.sample_rate, 3)
        r.status = "recorded"
        r.markers = json.dumps(body.markers, ensure_ascii=False)
        r.para_marks = json.dumps(body.para_marks)
        s.add(r); s.commit(); s.refresh(r)
        out = rec_dict(r, full=True)
    C.service.emit("long.changed", {"id": rid})
    return out


# ---------------------------------------------------------------- peaks / ses
@router.get("/api/long/{rid}/peaks")
def peaks(rid: int, n: int = 800, start: float = 0.0, end: float = 0.0):
    """[start,end] aralygy boýunça n sany pik (0..1). end=0 → ahyryna çenli."""
    _proj()
    with manager.session() as s:
        r = _get(s, rid)
        p = wav_path(r)
        sr0, ch0, bits = r.sample_rate, r.channels, r.bit_depth
    if not p.exists():
        raise HTTPException(404, "Ses ýok")
    info = sf.info(str(p))
    sr = info.samplerate
    total = info.frames
    a = max(0, int(start * sr))
    b = total if end <= 0 else min(total, int(end * sr))
    if b <= a:
        return {"peaks": [], "start": start, "end": start, "duration": total / sr}
    n = max(8, min(n, 8000))
    step = max(1, (b - a) // n)
    out: list[float] = []
    with sf.SoundFile(str(p)) as f:
        f.seek(a)
        pos = a
        block = step * 256
        while pos < b:
            x = f.read(min(block, b - pos), dtype="float32", always_2d=True)
            if len(x) == 0:
                break
            m = np.abs(x).max(axis=1)
            cnt = len(m) // step
            if cnt:
                out.extend(m[: cnt * step].reshape(cnt, step).max(axis=1).tolist())
            rest = len(m) - cnt * step
            if rest > 0 and pos + len(x) >= b:
                out.append(float(m[cnt * step:].max()))
            pos += len(x)
    out = [round(v, 3) for v in out][:n + 1]
    return {"peaks": out, "start": a / sr, "end": b / sr, "duration": total / sr}


@audio_router.get("/audio/long/{rid}")
def audio(rid: int, request: Request):
    _proj()
    with manager.session() as s:
        r = _get(s, rid)
        p = wav_path(r)
    if not p.exists():
        raise HTTPException(404, "Faýl ýok")
    return C.wav_response(p, request)


def quality_summary(rid: int) -> dict:
    """Uzyn ýazgynyň umumy ses derejesi (ýazgy soňy barlag üçin)."""
    with manager.session() as s:
        r = _get(s, rid)
        p = wav_path(r)
    x, sr = sf.read(str(p), dtype="float32", always_2d=True)
    m = x.mean(axis=1)
    return {"peak_db": Q._db(float(np.abs(m).max())) if len(m) else -120.0, "rms_db": Q._db(float(np.sqrt((m ** 2).mean()))) if len(m) else -120.0}
