"""Klipler: DB bilen clips/ papkasynyň sinhronizasiýasy (watchdog), kalite analizi, API, ses hyzmaty."""
from __future__ import annotations

import asyncio
import json
import shutil
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Optional

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import Response, StreamingResponse
from pydantic import BaseModel
from sqlalchemy import func, or_
from sqlmodel import Session, select
from watchdog.events import FileSystemEvent, FileSystemEventHandler
from watchdog.observers import Observer

import audioops as A
import quality as Q

from .db import manager
from .models import Clip

router = APIRouter()
audio_router = APIRouter()

Broadcast = Callable[[str, Optional[dict]], "asyncio.Future | None"]


def wav_response(path: Path, request: Request, media_type: str = "audio/wav"):
    """Range (206) bilen faýl hyzmaty.

    Faýl diňe her bölek okalanda açylýar: Windows-da açyk faýly çalşyp/göçürip bolmaýar, brauzer bolsa
    (duruzylan pleýer) birikmäni uzak saklap bilýär — kesmek, pozmak, täzeden ýazmak şonda ýykylýardy."""
    st = path.stat()
    size = st.st_size
    hdr = {"Accept-Ranges": "bytes", "Cache-Control": "no-cache"}
    rng = request.headers.get("range")
    a, b, status = 0, size - 1, 200
    if rng:
        import re as _re
        m = _re.fullmatch(r"bytes=(\d*)-(\d*)", rng.strip())
        if not m or (not m.group(1) and not m.group(2)):
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        if m.group(1):
            a = int(m.group(1)); b = int(m.group(2)) if m.group(2) else size - 1
        else:
            n = int(m.group(2)); a = max(0, size - n); b = size - 1
        b = min(b, size - 1)
        if a > b or a >= size:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        status = 206
        hdr["Content-Range"] = f"bytes {a}-{b}/{size}"

    def gen():
        pos = a
        while pos <= b:
            now = path.stat()
            if (now.st_mtime_ns, now.st_size) != (st.st_mtime_ns, size):
                return   # faýl arada çalşyldy: köne we täze baýtlary garyşdyrma, brauzer täzeden sorar
            with path.open("rb") as f:
                f.seek(pos)
                chunk = f.read(min(1024 * 1024, b - pos + 1))
            if not chunk:
                return
            pos += len(chunk)
            yield chunk

    return StreamingResponse(gen(), status_code=status, media_type=media_type,
                             headers={**hdr, "Content-Length": str(b - a + 1)})


def effective_status(c: Clip) -> str:
    if c.status_override:
        return c.status_override
    if not (c.text or "").strip():
        return "none"
    return c.quality


def read_text(txt: Path) -> Optional[str]:
    try:
        t = txt.read_text(encoding="utf-8-sig").strip()
    except OSError:
        return None
    return t or None


# ---------------------------------------------------------------- peaks
def peaks_for(c: Clip, bins: int = 800) -> list[float]:
    cache = manager.path / ".cache" / "peaks"  # type: ignore[operator]
    f = cache / f"{c.id}_{int(c.mtime)}_{c.size}_{bins}.json"
    if f.exists():
        try:
            return json.loads(f.read_text())
        except ValueError:
            pass
    peaks = Q.compute_peaks(manager.path / "clips" / c.filename, bins)  # type: ignore[operator]
    cache.mkdir(parents=True, exist_ok=True)
    for old in cache.glob(f"{c.id}_*_{bins}.json"):
        old.unlink(missing_ok=True)
    f.write_text(json.dumps(peaks))
    return peaks


def mini_wave(c: Clip, n: int = 20) -> list[float]:
    try:
        p = peaks_for(c)
    except Exception:
        return [0.0] * n
    step = len(p) / n
    return [round(max(p[int(i * step): max(int(i * step) + 1, int((i + 1) * step))]), 3) for i in range(n)]


def clip_dict(c: Clip, with_mini: bool = True) -> dict:
    age = (datetime.now(timezone.utc) - c.created_at.replace(tzinfo=timezone.utc)).total_seconds() if c.created_at else 1e9
    return {
        "id": c.id, "file": c.filename, "text": c.text, "duration": c.duration, "sample_rate": c.sample_rate,
        "peak_db": c.peak_db, "rms_db": c.rms_db, "lufs": c.lufs, "clip_samples": c.clip_count, "clip_events": c.clip_events,
        "lead_silence": c.lead_silence, "tail_silence": c.tail_silence, "noise_db": c.noise_db,
        "status": c.status, "quality": c.quality, "override": c.status_override,
        "reasons": json.loads(c.reasons or "[]"), "deleted": c.deleted, "is_new": age < 300,
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "url": f"/audio/{c.id}", "mini": mini_wave(c) if with_mini and not c.deleted else [],
        "mtime": c.mtime, "has_orig": bool(manager.path and (manager.path / "clips" / ".orig" / c.filename).exists()),
    }


# ---------------------------------------------------------------- sinhronizasiýa
class ClipService:
    def __init__(self) -> None:
        self.observer: Optional[Observer] = None
        self.loop: Optional[asyncio.AbstractEventLoop] = None
        self.broadcast: Optional[Callable] = None
        self._timers: dict[str, threading.Timer] = {}
        self._lock = threading.Lock()
        self._sync_lock = threading.RLock()
        self.root: Optional[Path] = None

    # -- baglanyşyk
    def emit(self, event: str, data: Optional[dict] = None) -> None:
        if self.loop and self.broadcast:
            asyncio.run_coroutine_threadsafe(self.broadcast(event, data), self.loop)

    def start(self, project_path: Path) -> None:
        self.stop()
        self.root = project_path
        clips = project_path / "clips"
        clips.mkdir(exist_ok=True)
        obs = Observer()
        obs.schedule(_Handler(self), str(clips), recursive=False)
        obs.start()
        self.observer = obs
        threading.Thread(target=self.scan, daemon=True).start()

    def stop(self) -> None:
        if self.observer:
            self.observer.stop()
            self.observer.join(timeout=2)
            self.observer = None
        with self._lock:
            for t in self._timers.values():
                t.cancel()
            self._timers.clear()

    # -- debounce (faýl ýazylyp ýören wagty garaşýar)
    def schedule(self, path: Path, kind: str) -> None:
        key = str(path)
        with self._lock:
            old = self._timers.pop(key, None)
            if old:
                old.cancel()
            t = threading.Timer(0.5, self._run, args=(path, kind))
            t.daemon = True
            self._timers[key] = t
            t.start()

    def _run(self, path: Path, kind: str) -> None:
        with self._lock:
            self._timers.pop(str(path), None)
        try:
            if kind == "deleted":
                (self.remove_wav if path.suffix.lower() == ".wav" else self.sync_txt)(path)
            elif path.suffix.lower() == ".wav":
                self.sync_wav(path)
            elif path.suffix.lower() == ".txt":
                self.sync_txt(path)
        except Exception as e:  # watcher ýykylmasyn
            print("clip sync error:", path, e)

    @staticmethod
    def _stable(path: Path, tries: int = 20) -> bool:
        last = -1
        for _ in range(tries):
            try:
                s = path.stat().st_size
            except OSError:
                return False
            if s == last and s > 44:
                return True
            last = s
            time.sleep(0.15)
        return last > 44

    # -- bir WAV-y DB bilen deňleşdir
    def sync_wav(self, path: Path, force: bool = False) -> Optional[Clip]:
        # izleýji (watchdog) bilen API bir wagtda syn etse, ikisi hem INSERT etmesin (UNIQUE ýalňyşlygy)
        with self._sync_lock:
            return self._sync_wav(path, force)

    def _sync_wav(self, path: Path, force: bool = False) -> Optional[Clip]:
        if not path.exists() or not self._stable(path):
            return None
        st = path.stat()
        cfg = manager.get_settings()
        with manager.session() as s:
            c = s.exec(select(Clip).where(Clip.filename == path.name)).first()
            txt = read_text(path.with_suffix(".txt"))
            if c and not force and c.mtime == st.st_mtime and c.size == st.st_size and not c.deleted:
                if c.text != txt:
                    c.text = txt
                    c.status = effective_status(c)
                    s.add(c); s.commit(); s.refresh(c)
                    self.emit("clip.changed", clip_dict(c))
                return c
            try:
                orig = path.parent / ".orig" / path.name
                res = Q.analyze_file(path, cfg["min_clip_s"], cfg["max_clip_s"], noise_ref=orig if orig.exists() else None)
            except Exception as e:  # bozuk / doly ýazylmadyk WAV
                res = Q.QualityResult(0, 0, 0, -120, -120, None, 0, 0, 0, 0, -120, "bad", [Q.Reason("bad", f"Faýl okalmady: {e}", "unreadable")])
            if not c:
                c = Clip(filename=path.name)
            c.text = txt
            c.duration, c.sample_rate = res.duration, res.sample_rate
            c.peak_db, c.rms_db, c.lufs = res.peak_db, res.rms_db, res.lufs
            c.clip_count, c.clip_events = res.clip_samples, res.clip_events
            c.lead_silence, c.tail_silence, c.noise_db = res.lead_silence, res.tail_silence, res.noise_db
            c.quality, c.reasons = res.quality, json.dumps(res.reasons_json(), ensure_ascii=False)
            c.mtime, c.size, c.deleted, c.trash_path = st.st_mtime, st.st_size, False, None
            c.status = effective_status(c)
            s.add(c); s.commit(); s.refresh(c)
            data = clip_dict(c)
        self.emit("clip.changed", data)
        return c

    def sync_txt(self, txt: Path) -> None:
        wav = txt.with_suffix(".wav")
        with manager.session() as s:
            c = s.exec(select(Clip).where(Clip.filename == wav.name)).first()
            if not c or c.deleted:
                return
            new = read_text(txt) if txt.exists() else None
            if new == c.text:
                return
            c.text = new
            c.status = effective_status(c)
            s.add(c); s.commit(); s.refresh(c)
            data = clip_dict(c)
        self.emit("clip.changed", data)

    def remove_wav(self, path: Path) -> None:
        if path.exists():
            return
        with manager.session() as s:
            c = s.exec(select(Clip).where(Clip.filename == path.name)).first()
            if not c or c.deleted:   # özümiz trash/-a göçüren bolsa, goşulmaýar
                return
            cid = c.id
            s.delete(c); s.commit()
        self.emit("clip.removed", {"id": cid, "file": path.name})

    def scan(self) -> None:
        """Taslama açylanda: clips/ bilen DB-ni doly deňleşdirýär."""
        if not manager.path:
            return
        clips = manager.path / "clips"
        seen = set()
        for w in sorted(clips.glob("*.wav")):
            seen.add(w.name)
            try:
                self.sync_wav(w)
            except Exception as e:
                print("scan error", w, e)
        with manager.session() as s:
            for c in s.exec(select(Clip).where(Clip.deleted == False)).all():  # noqa: E712
                if c.filename not in seen:
                    s.delete(c)
            s.commit()
        self.emit("clips.scanned", {})


class _Handler(FileSystemEventHandler):
    def __init__(self, svc: ClipService) -> None:
        self.svc = svc

    def _p(self, e: FileSystemEvent, attr: str = "src_path") -> Optional[Path]:
        if e.is_directory:
            return None
        p = Path(str(getattr(e, attr)))
        return p if p.suffix.lower() in (".wav", ".txt") else None

    def on_created(self, e): p = self._p(e); p and self.svc.schedule(p, "changed")
    def on_modified(self, e): p = self._p(e); p and self.svc.schedule(p, "changed")
    def on_deleted(self, e): p = self._p(e); p and self.svc.schedule(p, "deleted")

    def on_moved(self, e):
        src, dst = self._p(e), self._p(e, "dest_path")
        if src:
            self.svc.schedule(src, "deleted")
        if dst:
            self.svc.schedule(dst, "changed")


service = ClipService()


# ---------------------------------------------------------------- API
def _proj() -> Path:
    if not manager.path:
        raise HTTPException(409, "Taslama açylmady")
    return manager.path


def _get(s: Session, cid: int) -> Clip:
    c = s.get(Clip, cid)
    if not c:
        raise HTTPException(404, "Klip tapylmady")
    return c


SORTS = {
    "new": Clip.created_at.desc(), "old": Clip.created_at.asc(), "dur": Clip.duration.desc(),
    "dur_asc": Clip.duration.asc(), "name": Clip.filename.asc(), "level": Clip.rms_db.asc(),
}


@router.get("/api/clips")
def list_clips(
    q: str = "", status: str = "all", min_dur: Optional[float] = None, max_dur: Optional[float] = None,
    sort: str = "new", page: int = 1, page_size: int = Query(50, le=500), trash: bool = False,
):
    _proj()
    with manager.session() as s:
        base = select(Clip).where(Clip.deleted == trash)  # noqa: E712
        if q:
            like = f"%{q}%"
            base = base.where(or_(Clip.text.like(like), Clip.filename.like(like)))
        if min_dur is not None:
            base = base.where(Clip.duration >= min_dur)
        if max_dur is not None:
            base = base.where(Clip.duration <= max_dur)
        counts_q = select(Clip.status, func.count(), func.coalesce(func.sum(Clip.duration), 0)).where(Clip.deleted == trash)  # noqa: E712
        counts = {"all": 0, "ok": 0, "warn": 0, "bad": 0, "none": 0}
        total_dur = 0.0
        for st, n, d in s.exec(counts_q.group_by(Clip.status)).all():
            counts[st] = n
            counts["all"] += n
            total_dur += d
        if status != "all":
            base = base.where(Clip.status == status)
        total = s.exec(select(func.count()).select_from(base.subquery())).one()
        rows = s.exec(base.order_by(SORTS.get(sort, SORTS["new"]), Clip.id.desc()).offset((page - 1) * page_size).limit(page_size)).all()
        return {"items": [clip_dict(c) for c in rows], "total": total, "page": page, "page_size": page_size,
                "pages": max(1, -(-total // page_size)), "counts": counts, "total_duration": round(total_dur, 2)}


@router.get("/api/clips/{cid}")
def get_clip(cid: int):
    _proj()
    with manager.session() as s:
        return clip_dict(_get(s, cid))


@router.get("/api/clips/{cid}/peaks")
def get_peaks(cid: int, n: int = Query(800, ge=20, le=4000)):
    _proj()
    with manager.session() as s:
        c = _get(s, cid)
        return {"id": cid, "duration": c.duration, "peaks": peaks_for(c, n)}


class PatchBody(BaseModel):
    text: Optional[str] = None
    status: Optional[str] = None   # ok | warn | bad | auto


def _apply_patch(s: Session, c: Clip, body: PatchBody) -> None:
    proj = _proj()
    if body.text is not None:
        txt = (proj / "clips" / c.filename).with_suffix(".txt")
        txt.write_text(body.text.strip() + "\n", encoding="utf-8")
        c.text = body.text.strip() or None
    if body.status is not None:
        if body.status not in ("ok", "warn", "bad", "auto"):
            raise HTTPException(400, "Nädogry ýagdaý")
        c.status_override = None if body.status == "auto" else body.status
    c.status = effective_status(c)
    s.add(c)


@router.patch("/api/clips/{cid}")
def patch_clip(cid: int, body: PatchBody):
    _proj()
    with manager.session() as s:
        c = _get(s, cid)
        _apply_patch(s, c, body)
        s.commit(); s.refresh(c)
        d = clip_dict(c)
    service.emit("clip.changed", d)
    return d


def _trash(s: Session, c: Clip) -> None:
    proj = _proj()
    if c.deleted:
        return
    tdir = proj / "trash" / "clips"
    tdir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    wav = proj / "clips" / c.filename
    dest = tdir / f"{wav.stem}__{stamp}.wav"
    c.deleted = True
    c.trash_path = str(dest.relative_to(proj))
    s.add(c); s.commit()   # DB ilki: watcher ýalňyş "daşarda pozuldy" diýmesin
    if wav.exists():
        shutil.move(str(wav), str(dest))
    txt = wav.with_suffix(".txt")
    if txt.exists():
        shutil.move(str(txt), str(dest.with_suffix(".txt")))


def _restore(s: Session, c: Clip) -> None:
    proj = _proj()
    if not c.deleted or not c.trash_path:
        return
    src = proj / c.trash_path
    dst = proj / "clips" / c.filename
    if dst.exists():
        raise HTTPException(409, f"{c.filename} clips/ içinde eýýäm bar")
    if not src.exists():
        raise HTTPException(404, "Trash-daky faýl tapylmady")
    shutil.move(str(src), str(dst))
    if src.with_suffix(".txt").exists():
        shutil.move(str(src.with_suffix(".txt")), str(dst.with_suffix(".txt")))
    c.deleted = False
    c.trash_path = None
    s.add(c); s.commit()


@router.delete("/api/clips/{cid}")
def delete_clip(cid: int):
    _proj()
    with manager.session() as s:
        c = _get(s, cid)
        _trash(s, c)
        d = clip_dict(c, with_mini=False)
    service.emit("clip.removed", {"id": cid, "file": d["file"]})
    return d


@router.post("/api/clips/{cid}/restore")
def restore_clip(cid: int):
    _proj()
    with manager.session() as s:
        c = _get(s, cid)
        _restore(s, c)
        s.refresh(c)
        d = clip_dict(c)
    service.emit("clip.changed", d)
    return d


class BulkBody(BaseModel):
    ids: list[int]
    action: str           # delete | restore | status | reanalyze | normalize | denoise
    status: Optional[str] = None
    options: Optional[dict] = None


@router.post("/api/clips/bulk")
def bulk(body: BulkBody):
    proj = _proj()
    done, errors = 0, []
    with manager.session() as s:
        for cid in body.ids:
            c = s.get(Clip, cid)
            if not c:
                errors.append({"id": cid, "error": "tapylmady"})
                continue
            try:
                if body.action == "delete":
                    _trash(s, c)
                    service.emit("clip.removed", {"id": cid, "file": c.filename})
                elif body.action == "restore":
                    _restore(s, c); s.refresh(c)
                    service.emit("clip.changed", clip_dict(c))
                elif body.action == "status":
                    _apply_patch(s, c, PatchBody(status=body.status or "auto")); s.commit(); s.refresh(c)
                    service.emit("clip.changed", clip_dict(c))
                elif body.action == "normalize":
                    s.commit()
                    A.normalize_file(proj / "clips" / c.filename)
                    service.sync_wav(proj / "clips" / c.filename, force=True)
                elif body.action == "denoise":
                    s.commit()
                    o = body.options or {}
                    try:
                        A.denoise_file(proj / "clips" / c.filename, o.get("strength", "light"), bool(o.get("highpass", True)), int(o.get("hum_hz", 0)))
                    except ValueError as e:
                        raise HTTPException(400, str(e))
                    service.sync_wav(proj / "clips" / c.filename, force=True)
                elif body.action == "reanalyze":
                    s.commit()
                    service.sync_wav(proj / "clips" / c.filename, force=True)
                else:
                    raise HTTPException(400, "Näbelli amal")
                done += 1
            except HTTPException as e:
                errors.append({"id": cid, "error": e.detail})
    return {"done": done, "errors": errors}


@audio_router.get("/audio/{cid}")
def audio(cid: int, request: Request):
    """WAV hyzmaty (Range 206) — brauzer/wavesurfer üçin; wav_response serediň."""
    proj = _proj()
    with manager.session() as s:
        c = _get(s, cid)
        path = proj / (c.trash_path if c.deleted and c.trash_path else f"clips/{c.filename}")
    if not path.exists():
        raise HTTPException(404, "Faýl ýok")
    return wav_response(path, request)


class TrimBody(BaseModel):
    start: float
    end: float


@router.post("/api/clips/{cid}/trim")
def trim_clip(cid: int, body: TrimBody):
    """Klipi [start, end] sek aralygyna kesýär. Öňki nusga .orig/ içinde saklanýar (revert-trim bilen yzyna alynýar)."""
    proj = _proj()
    with manager.session() as s:
        c = _get(s, cid)
        name, dur = c.filename, c.duration
    if not (0 <= body.start < body.end <= dur + 0.05):
        raise HTTPException(400, "Nädogry aralyk")
    try:
        cut_a, cut_b = A.trim_file(proj / "clips" / name, body.start, body.end)
    except ValueError as e:
        raise HTTPException(400, str(e))
    service.sync_wav(proj / "clips" / name, force=True)
    with manager.session() as s:
        d = clip_dict(_get(s, cid))
    return {"clip": d, "cut_lead": round(cut_a, 3), "cut_tail": round(cut_b, 3)}


@router.post("/api/clips/{cid}/revert-trim")
def revert_trim(cid: int):
    """Asyl (kesilmedik) nusgany yzyna getirýär. Häzirki nusga .orig/-de galýar."""
    proj = _proj()
    with manager.session() as s:
        name = _get(s, cid).filename
    wav = proj / "clips" / name
    orig = proj / "clips" / ".orig" / name
    if not orig.exists():
        raise HTTPException(404, "Asyl nusga ýok")
    A.backup_original(wav, "pre-revert")
    shutil.copy2(orig, wav)
    service.sync_wav(wav, force=True)
    with manager.session() as s:
        return clip_dict(_get(s, cid))


# ---------------------------------------------------------------- gürültü azaltmak (arassalamak)
class DenoiseBody(BaseModel):
    strength: str = "light"     # light | medium
    highpass: bool = True       # 75 Hz ýokary geçiriji
    hum_hz: int = 0             # 0 | 50 | 60


def _preview_path(proj: Path, c: Clip, b: "DenoiseBody") -> Path:
    d = proj / ".cache" / "denoise"
    d.mkdir(parents=True, exist_ok=True)
    return d / f"{c.id}_{int(c.mtime)}_{c.size}_{b.strength}_{int(b.highpass)}_{b.hum_hz}.wav"


@router.post("/api/clips/{cid}/denoise-preview")
def denoise_preview(cid: int, body: DenoiseBody):
    """Arassalanan nusgany diňe diňlemek üçin taýýarlaýar (klip üýtgemeýär). A/B: /audio/{id} bilen deňeşdir."""
    import soundfile as sf
    proj = _proj()
    with manager.session() as s:
        c = _get(s, cid)
        name, mt, sz = c.filename, c.mtime, c.size
        out = _preview_path(proj, c, body)
    data, sr = sf.read(str(proj / "clips" / name), dtype="float32", always_2d=True)
    try:
        if not out.exists():
            for old in out.parent.glob(f"{cid}_*.wav"):
                if f"_{int(mt)}_{sz}_" not in old.name:
                    old.unlink(missing_ok=True)
            res = A.denoise(data, sr, body.strength, body.highpass, body.hum_hz)
            sf.write(str(out), res, sr, subtype="PCM_16")
        else:
            res, _ = sf.read(str(out), dtype="float32", always_2d=True)
    except ValueError as e:
        raise HTTPException(400, str(e))
    before = Q.frame_noise_db(data.mean(axis=1), sr)
    after = Q.frame_noise_db(res.mean(axis=1), sr)
    return {"url": f"/api/clips/{cid}/denoise-preview.wav?strength={body.strength}&highpass={int(body.highpass)}&hum_hz={body.hum_hz}&v={int(mt)}",
            "noise_before_db": round(before, 1), "noise_after_db": round(after, 1)}


@router.get("/api/clips/{cid}/denoise-preview.wav")
def denoise_preview_file(cid: int, request: Request, strength: str = "light", highpass: int = 1, hum_hz: int = 0, v: int = 0):
    proj = _proj()
    with manager.session() as s:
        c = _get(s, cid)
        p = _preview_path(proj, c, DenoiseBody(strength=strength, highpass=bool(highpass), hum_hz=hum_hz))
    if not p.exists():
        raise HTTPException(404, "Ilki denoise-preview çagyryň")
    return wav_response(p, request)


@router.post("/api/clips/{cid}/denoise")
def denoise_clip(cid: int, body: DenoiseBody):
    """Klipi arassalaýar. Öňki nusga .orig/<ad>__pre-denoise_*.wav; «Asyl nusga» (revert-trim) iň ilkinji nusga getirýär."""
    proj = _proj()
    with manager.session() as s:
        name = _get(s, cid).filename
    try:
        A.denoise_file(proj / "clips" / name, body.strength, body.highpass, body.hum_hz)
    except ValueError as e:
        raise HTTPException(400, str(e))
    service.sync_wav(proj / "clips" / name, force=True)
    with manager.session() as s:
        return clip_dict(_get(s, cid))
