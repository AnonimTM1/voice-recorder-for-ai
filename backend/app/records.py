"""Sözlem ýazgysy: çeşme (PDF) ýüklemek, sözlem saýlamak, ýazgyny barlamak we kabul etmek."""
from __future__ import annotations

import io
import re
import shutil
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Optional

import numpy as np
import soundfile as sf
from fastapi import APIRouter, HTTPException, Request, UploadFile
from pydantic import BaseModel
from sqlalchemy import func
from sqlmodel import select

import quality as Q
import sentences as S

from . import clips as C
from .db import manager, slugify
from .models import Clip, Sentence, Source

router = APIRouter()
MAX_UPLOAD = 200 * 1024 * 1024


def _proj() -> Path:
    if not manager.path:
        raise HTTPException(409, "Taslama açylmady")
    return manager.path


# ---------------------------------------------------------------- süzgüçler
def _flt(cfg: dict):
    mn, mx = int(cfg["filter_min_words"]), int(cfg["filter_max_words"])
    conds = [Sentence.words >= mn, Sentence.words <= mx, Sentence.non_latin == False]  # noqa: E712
    if cfg["filter_no_numbers"]:
        conds.append(Sentence.has_digit == False)  # noqa: E712
    return conds


def _active_source(s) -> Optional[Source]:
    return s.exec(select(Source).where(Source.role == "sentences").order_by(Source.id.desc())).first()


def summary() -> dict:
    cfg = manager.get_settings()
    with manager.session() as s:
        src = _active_source(s)
        if not src:
            return {"source": None}
        sid = src.id
        cnt = lambda *w: s.exec(select(func.count()).select_from(Sentence).where(Sentence.source_id == sid, *w)).one()  # noqa: E731
        mn, mx = int(cfg["filter_min_words"]), int(cfg["filter_max_words"])
        total = cnt()
        out_len = cnt((Sentence.words < mn) | (Sentence.words > mx))
        in_len = (Sentence.words >= mn, Sentence.words <= mx)
        out_num = cnt(*in_len, Sentence.has_digit == True) if cfg["filter_no_numbers"] else 0  # noqa: E712
        out_lat = cnt(*in_len, Sentence.non_latin == True, *( [Sentence.has_digit == False] if cfg["filter_no_numbers"] else []))  # noqa: E712
        kept = total - out_len - out_num - out_lat
        kept_c = _flt(cfg)
        recorded = s.exec(select(func.count()).select_from(Sentence).where(Sentence.source_id == sid, Sentence.status == "recorded", *kept_c)).one()
        skipped = s.exec(select(func.count()).select_from(Sentence).where(Sentence.source_id == sid, Sentence.status == "skipped", *kept_c)).one()
        elig = _eligible(cfg, sid)
        remaining = s.exec(select(func.count()).select_from(elig.subquery())).one()
        dup_removed = recorded if cfg["filter_dedup"] else 0
        return {
            "source": {"id": sid, "filename": src.filename, "pages": src.pages, "extracted": total},
            "kept": kept, "removed": {"length": out_len, "numbers": out_num, "non_latin": out_lat, "recorded": dup_removed},
            "recorded": recorded, "skipped": skipped, "remaining": remaining,
            "position": recorded + skipped + 1, "filters": {k: cfg[k] for k in ("filter_min_words", "filter_max_words", "filter_no_numbers", "filter_dedup")},
        }


def _eligible(cfg: dict, sid: int):
    stat = Sentence.status == "new" if cfg["filter_dedup"] else Sentence.status.in_(["new", "recorded"])  # type: ignore[attr-defined]
    return select(Sentence).where(Sentence.source_id == sid, stat, *_flt(cfg))


def sent_dict(x: Sentence) -> dict:
    return {"id": x.id, "text": x.edited_text or x.text, "original": x.text, "edited": x.edited_text is not None,
            "page": x.page, "idx": x.idx, "words": x.words, "status": x.status, "has_digit": x.has_digit}


@router.get("/api/sources/summary")
def get_summary():
    _proj()
    return summary()


@router.post("/api/sources")
async def upload_source(request: Request, file: UploadFile):
    proj = _proj()
    name = file.filename or "source.pdf"
    ext = Path(name).suffix.lower()
    if ext not in (".pdf", ".txt"):
        raise HTTPException(400, "Diňe PDF ýa-da .txt faýl")
    stem = slugify(Path(name).stem)
    dest = proj / "sources" / f"{stem}{ext}"
    k = 1
    while dest.exists():
        k += 1
        dest = proj / "sources" / f"{stem}-{k}{ext}"
    size = 0
    with dest.open("wb") as f:
        while chunk := await file.read(1024 * 1024):
            size += len(chunk)
            if size > MAX_UPLOAD:
                f.close(); dest.unlink(missing_ok=True)
                raise HTTPException(413, "Faýl 200 MB-dan uly")
            f.write(chunk)
    import anyio
    try:
        res = await anyio.to_thread.run_sync(_ingest, dest, name, ext)
    except HTTPException:
        dest.unlink(missing_ok=True)
        raise
    C.service.emit("sentences.changed", res)
    return res


def _ingest(path: Path, display: str, ext: str) -> dict:
    cfg = manager.get_settings()
    try:
        ex = S.extract_pdf(path) if ext == ".pdf" else S.extract_text_file(path)
    except Exception as e:
        raise HTTPException(400, f"Faýl okalmady: {e}")
    if len(ex.text.strip()) < 20:
        raise HTTPException(400, "Tekst gatlagy tapylmady (skanerlenen PDF bolmagy mümkin)")
    items = S.build(ex, cfg["abbreviations"])
    if not items:
        raise HTTPException(400, "Sözlem tapylmady")
    with manager.session() as s:
        src = Source(filename=display, kind="pdf" if ext == ".pdf" else "text", pages=ex.pages, sentence_count=len(items))
        s.add(src); s.commit(); s.refresh(src)
        s.add_all([Sentence(source_id=src.id, **it) for it in items])
        s.commit()
    return summary()


# ---------------------------------------------------------------- sözlem saýlamak
@router.get("/api/sentences/pick")
def pick(n: int = 2, mode: str = "random", exclude: str = ""):
    _proj()
    cfg = manager.get_settings()
    ex = [int(x) for x in exclude.split(",") if x.strip().isdigit()]
    with manager.session() as s:
        src = _active_source(s)
        if not src:
            return {"items": []}
        q = _eligible(cfg, src.id)
        if ex:
            q = q.where(Sentence.id.notin_(ex))  # type: ignore[attr-defined]
        q = q.order_by(func.random() if mode == "random" else Sentence.idx).limit(max(1, min(n, 10)))
        return {"items": [sent_dict(x) for x in s.exec(q).all()]}


class SentPatch(BaseModel):
    text: Optional[str] = None   # None -> asyl tekste dolanmak


@router.patch("/api/sentences/{sid}")
def patch_sentence(sid: int, body: SentPatch):
    _proj()
    with manager.session() as s:
        x = s.get(Sentence, sid)
        if not x:
            raise HTTPException(404, "Sözlem tapylmady")
        t = (body.text or "").strip()
        x.edited_text = t if t and t != x.text else None
        s.add(x); s.commit(); s.refresh(x)
        return sent_dict(x)


@router.post("/api/sentences/{sid}/skip")
def skip(sid: int):
    _proj()
    with manager.session() as s:
        x = s.get(Sentence, sid)
        if not x:
            raise HTTPException(404, "Sözlem tapylmady")
        x.status = "skipped"
        s.add(x); s.commit()
    C.service.emit("sentences.changed", summary())
    return summary()


# ---------------------------------------------------------------- ýazgyny barlamak / kabul etmek
def _prepare(raw: bytes) -> dict:
    """Ýazgyny okaýar, kesilmeli aralygy tapýar, kesilen sesiň kalitesini hasaplaýar."""
    try:
        data, sr = sf.read(io.BytesIO(raw), dtype="float32", always_2d=True)
        info = sf.info(io.BytesIO(raw))
    except Exception as e:
        raise HTTPException(400, f"WAV okalmady: {e}")
    mono = data.mean(axis=1)
    a, b, found = Q.trim_bounds(mono, sr)
    trimmed = data[a:b]
    return {"data": data, "trimmed": trimmed, "sr": sr, "subtype": info.subtype, "a": a, "b": b, "n": len(data), "found": found}


def _analysis(p: dict, cfg: dict) -> dict:
    with tempfile.TemporaryDirectory() as td:
        f = Path(td) / "t.wav"
        sf.write(str(f), p["trimmed"], p["sr"], subtype="FLOAT")
        res = Q.analyze_file(f, cfg["min_clip_s"], cfg["max_clip_s"], noise_ref=(p["data"].mean(axis=1), p["sr"]))
    sr = p["sr"]
    mono = p["trimmed"].mean(axis=1)
    edges = np.linspace(0, len(mono), 121).astype(int)
    a = np.abs(mono)
    peaks = [round(float(a[edges[i]:max(edges[i] + 1, edges[i + 1])].max()), 3) if edges[i] < len(a) else 0.0 for i in range(120)]
    reasons = res.reasons_json()
    return {
        "duration": res.duration, "orig_duration": round(p["n"] / sr, 3), "sample_rate": sr,
        "trim_lead": round(p["a"] / sr, 3), "trim_tail": round((p["n"] - p["b"]) / sr, 3), "speech_found": p["found"],
        "peak_db": res.peak_db, "rms_db": res.rms_db, "noise_db": res.noise_db, "lufs": res.lufs,
        "clip_events": res.clip_events, "lead_silence": res.lead_silence, "tail_silence": res.tail_silence,
        "quality": res.quality, "reasons": reasons, "peaks": peaks,
    }


@router.post("/api/record/analyze")
async def analyze(request: Request):
    _proj()
    raw = await request.body()
    return _analysis(_prepare(raw), manager.get_settings())


def _next_filename(s, cfg: dict) -> str:
    nums = []
    for fn in s.exec(select(Clip.filename)).all():
        m = re.search(r"(\d+)\.wav$", fn)
        if m:
            nums.append(int(m.group(1)))
    n = (max(nums) if nums else 0) + 1
    tpl = cfg["name_template"] or "tk_{nomer:06}.wav"
    while True:
        try:
            name = tpl.format(nomer=n, bap="00", sene=datetime.now().strftime("%Y%m%d"))
        except (KeyError, IndexError, ValueError):
            name = f"tk_{n:06d}.wav"
        name = slugify(name)
        if not name.lower().endswith(".wav"):
            name += ".wav"
        if not s.exec(select(Clip).where(Clip.filename == name)).first() and not (manager.path / "clips" / name).exists():  # type: ignore[operator]
            return name
        n += 1


@router.post("/api/record/accept")
async def accept(request: Request, sentence_id: Optional[int] = None, replace_clip_id: Optional[int] = None, text: Optional[str] = None):
    proj = _proj()
    raw = await request.body()
    cfg = manager.get_settings()
    p = _prepare(raw)
    if not p["found"]:
        raise HTTPException(400, "Ýazgyda ses tapylmady (diňe ümsümlik)")
    # 1) oka / ýer boşat (bu session ýapylýança başga ýazyjy session açylmaýar: SQLite gulplamasy)
    with manager.session() as s:
        sent = s.get(Sentence, sentence_id) if sentence_id else None
        old = s.get(Clip, replace_clip_id) if replace_clip_id else None
        if replace_clip_id and not old:
            raise HTTPException(404, "Çalşyljak klip tapylmady")
        txt = ((text if text is not None else (sent.edited_text or sent.text if sent else (old.text if old else None))) or "").strip()
        sent_id = sent.id if sent else (old.sentence_id if old else None)
        if old:
            name = old.filename
            if not old.deleted:
                C._trash(s, old)             # öňki klip trash/clips/-e gidýär
            old.filename = Path(old.trash_path or f"x__{old.id}.wav").name  # unikal at boşadylýar
            s.add(old); s.commit()
        else:
            name = _next_filename(s, cfg)
    # 2) faýllary ýaz
    clips_dir = proj / "clips"
    wav = clips_dir / name
    orig = clips_dir / ".orig" / name
    orig.parent.mkdir(exist_ok=True)
    orig.write_bytes(raw)                     # asyl (kesilmedik) ýazgy hemişe saklanýar
    if txt:
        wav.with_suffix(".txt").write_text(txt + chr(10), encoding="utf-8")
    sf.write(str(wav), p["trimmed"], p["sr"], subtype=p["subtype"])
    c = C.service.sync_wav(wav, force=True)
    if not c:
        raise HTTPException(500, "Klip bazaga goşulmady")
    # 3) baglanyşyklary täzele
    with manager.session() as s2:
        cc = s2.get(Clip, c.id)
        cc.sentence_id = sent_id  # type: ignore[union-attr]
        s2.add(cc)
        if sent_id and sentence_id:
            x = s2.get(Sentence, sent_id)
            x.status = "recorded"  # type: ignore[union-attr]
            s2.add(x)
        s2.commit(); s2.refresh(cc)  # type: ignore[arg-type]
        out = C.clip_dict(cc)  # type: ignore[arg-type]
    C.service.emit("sentences.changed", summary())
    return {"clip": out, "trim_lead": round(p["a"] / p["sr"], 3), "trim_tail": round((p["n"] - p["b"]) / p["sr"], 3), "summary": summary()}
