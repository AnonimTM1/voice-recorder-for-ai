"""Hizalama: arka plan iş kuyruğy (MMS_FA), segment redaktirlemek, «tassykla we maglumat toplumyna goş»."""
from __future__ import annotations

import json
import queue
import threading
import time
import traceback
from pathlib import Path
from typing import Optional

import soundfile as sf

import audioops as A
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlmodel import select

from . import clips as C
from . import longform as L
from .db import manager
from .models import Clip, LongRecording, Segment

router = APIRouter()
WEIGHTS = [0.03, 0.02, 0.80, 0.10, 0.05]     # 5 ädimiň umumy göterimdäki paýy


def _proj() -> Path:
    if not manager.path:
        raise HTTPException(409, "Taslama açylmady")
    return manager.path


# ---------------------------------------------------------------- iş kuyruğy
class Worker:
    def __init__(self) -> None:
        self.q: "queue.Queue[int]" = queue.Queue()
        self.cancel: set[int] = set()
        self.thread: Optional[threading.Thread] = None
        self.current: Optional[int] = None

    def ensure(self) -> None:
        if not self.thread or not self.thread.is_alive():
            self.thread = threading.Thread(target=self._loop, daemon=True, name="align-worker")
            self.thread.start()

    def submit(self, rid: int) -> None:
        self.cancel.discard(rid)
        self.q.put(rid)
        self.ensure()

    def _loop(self) -> None:
        while True:
            rid = self.q.get()
            self.current = rid
            try:
                self._run(rid)
            except Exception:
                traceback.print_exc()
            finally:
                self.current = None

    def _state(self, rid: int, **kw) -> None:
        with manager.session() as s:
            r = s.get(LongRecording, rid)
            if not r:
                return
            for k, v in kw.items():
                setattr(r, k, v)
            s.add(r); s.commit()

    def _emit(self, rid: int, **kw) -> None:
        C.service.emit("align.progress", {"id": rid, **kw})

    def _run(self, rid: int) -> None:
        import align.engine as E
        import align.pipeline as P

        with manager.session() as s:
            r = s.get(LongRecording, rid)
            if not r or r.align_state != "queued":
                return
            text, wav = r.text, L.wav_path(r)
            markers = json.loads(r.markers or "[]")
            name = r.name
        cfg = manager.get_settings()
        if not wav.exists():
            self._state(rid, align_state="error", align_error="Ses faýly ýok")
            self._emit(rid, state="error", error="Ses faýly ýok")
            return
        if not E.model_cached():
            msg = "MMS_FA modeli (≈1,2 GB) entek ýüklenmedi. Ilkinji ulanyşda internet gerek; ýüklenmegi gutarandan soň täzeden synanyşyň."
        else:
            msg = ""
        t0 = time.time()
        last = [0.0]
        self._state(rid, align_state="running", align_progress=0.0, align_step=0, align_detail="", align_error="")
        self._emit(rid, state="running", progress=0, step=0, detail=msg or "")

        def step(i: int, p: float, d: str) -> None:
            pct = 100 * (sum(WEIGHTS[:i]) + WEIGHTS[i] * p)
            if time.time() - last[0] < 0.4 and p < 1.0:
                return
            last[0] = time.time()
            self._state(rid, align_progress=pct, align_step=i, align_detail=d)
            self._emit(rid, state="running", progress=round(pct, 1), step=i, detail=d, elapsed=round(time.time() - t0, 1))

        try:
            res = P.run(wav, text, abbreviations=cfg["abbreviations"], conf_threshold=float(cfg["align_conf_threshold"]), markers=markers,
                        lang="tuk", step=step, cancel=lambda: rid in self.cancel)
        except E.Cancelled:
            self.cancel.discard(rid)
            self._state(rid, align_state="cancelled", align_detail="")
            self._emit(rid, state="cancelled")
            C.service.emit("long.changed", {"id": rid})
            return
        except Exception as e:
            traceback.print_exc()
            self._state(rid, align_state="error", align_error=str(e)[:400])
            self._emit(rid, state="error", error=str(e)[:400])
            C.service.emit("long.changed", {"id": rid})
            return
        with manager.session() as s:
            for sg in s.exec(select(Segment).where(Segment.recording_id == rid)).all():
                s.delete(sg)
            for sg in res.segments:
                s.add(Segment(recording_id=rid, idx=sg.idx, start=round(sg.start, 3), end=round(sg.end, 3), text=sg.text, heard=sg.heard,
                              words=json.dumps(sg.words, ensure_ascii=False), confidence=sg.confidence, flagged=sg.flagged, flag_reason=sg.flag_reason))
            r = s.get(LongRecording, rid)
            r.align_state, r.align_progress, r.align_step = "done", 100.0, 4  # type: ignore[union-attr]
            r.align_detail = f"{len(res.segments)} segment · {res.unaligned} sözlem hizalanmady · {res.device} · {time.time() - t0:.0f} sek"  # type: ignore[union-attr]
            s.add(r); s.commit()
        self._emit(rid, state="done", progress=100, step=4)
        C.service.emit("long.changed", {"id": rid})


worker = Worker()


def reset_stale(_path: Path) -> None:
    """Serwer täzeden açylanda ýarym galan işler «error» bolýar."""
    with manager.session() as s:
        for r in s.exec(select(LongRecording).where(LongRecording.align_state.in_(["queued", "running"]))).all():  # type: ignore[attr-defined]
            r.align_state, r.align_error = "error", "Serwer täzeden açyldy: iş ýarym galdy"
            s.add(r)
        s.commit()


# ---------------------------------------------------------------- API: iş
class JobBody(BaseModel):
    recording_id: int


@router.post("/api/align/jobs")
def create_job(body: JobBody):
    _proj()
    with manager.session() as s:
        r = s.get(LongRecording, body.recording_id)
        if not r:
            raise HTTPException(404, "Bap tapylmady")
        if r.status not in ("recorded", "aligned"):
            raise HTTPException(409, "Ilki bapy ýazyp tamamlaň")
        if r.align_state in ("queued", "running"):
            raise HTTPException(409, "Deňleşdirme eýýäm işleýär")
        if r.status == "aligned" and any(x.clip_id for x in s.exec(select(Segment).where(Segment.recording_id == r.id)).all()):
            raise HTTPException(409, "Bu bap eýýäm maglumat toplumyna goşuldy; täzeden hizalamak üçin ilki bapy täzeden ýazyň")
        for sg in s.exec(select(Segment).where(Segment.recording_id == r.id)).all():
            s.delete(sg)
        r.align_state, r.align_progress, r.align_step, r.align_detail, r.align_error = "queued", 0.0, 0, "", ""
        s.add(r); s.commit()
    worker.submit(body.recording_id)
    C.service.emit("long.changed", {"id": body.recording_id})
    C.service.emit("align.progress", {"id": body.recording_id, "state": "queued", "progress": 0, "step": 0})
    return {"ok": True}


@router.post("/api/align/jobs/{rid}/cancel")
def cancel_job(rid: int):
    _proj()
    with manager.session() as s:
        r = s.get(LongRecording, rid)
        if not r:
            raise HTTPException(404, "Bap tapylmady")
        if r.align_state == "queued":
            r.align_state = "cancelled"
            s.add(r); s.commit()
            C.service.emit("align.progress", {"id": rid, "state": "cancelled"})
        elif r.align_state == "running":
            worker.cancel.add(rid)
    return {"ok": True}


@router.get("/api/align/model")
def model_status():
    import align.engine as E
    import torch
    return {"cached": E.model_cached(), "device": "cuda" if torch.cuda.is_available() else "cpu"}


# ---------------------------------------------------------------- API: segmentler
def seg_dict(g: Segment) -> dict:
    return {"id": g.id, "n": g.idx + 1, "start": g.start, "end": g.end, "duration": round(g.end - g.start, 3), "text": g.text, "heard": g.heard,
            "confidence": g.confidence, "flagged": g.flagged, "flag_reason": g.flag_reason, "accepted": g.accepted, "clip_id": g.clip_id,
            "words": json.loads(g.words or "[]")}


def _segs(s, rid: int) -> list[Segment]:
    return s.exec(select(Segment).where(Segment.recording_id == rid).order_by(Segment.start, Segment.id)).all()


def _reindex(s, rid: int) -> None:
    for i, g in enumerate(_segs(s, rid)):
        g.idx = i
        s.add(g)


def _payload(rid: int) -> dict:
    with manager.session() as s:
        r = s.get(LongRecording, rid)
        if not r:
            raise HTTPException(404, "Bap tapylmady")
        segs = [seg_dict(g) for g in _segs(s, rid)]
        thr = float(manager.get_settings()["align_conf_threshold"])
        return {"recording": L.rec_dict(r), "segments": segs, "threshold": thr,
                "summary": {"count": len(segs), "low": sum(1 for g in segs if g["flagged"]), "accepted": sum(1 for g in segs if g["accepted"]),
                            "added": sum(1 for g in segs if g["clip_id"])}}


@router.get("/api/align/{rid}")
def get_alignment(rid: int):
    _proj()
    return _payload(rid)


class SegPatch(BaseModel):
    text: Optional[str] = None
    accepted: Optional[bool] = None
    start: Optional[float] = None
    end: Optional[float] = None


def _locked(g: Segment) -> None:
    if g.clip_id:
        raise HTTPException(409, "Bu segment eýýäm maglumat toplumyna goşuldy")


@router.patch("/api/align/segments/{sid}")
def patch_segment(sid: int, body: SegPatch):
    _proj()
    with manager.session() as s:
        g = s.get(Segment, sid)
        if not g:
            raise HTTPException(404, "Segment tapylmady")
        if body.text is not None or body.start is not None or body.end is not None:
            _locked(g)
        if body.text is not None:
            t = body.text.strip()
            if not t:
                raise HTTPException(400, "Tekst boş bolup bilmez")
            g.text = t
        if body.start is not None:
            g.start = max(0.0, body.start)
        if body.end is not None:
            g.end = body.end
        if g.end - g.start < 0.2:
            raise HTTPException(400, "Segment 0,2 sek-dan gysga bolmaly däl")
        if body.accepted is not None:
            g.accepted = body.accepted
        s.add(g); s.commit()
        rid = g.recording_id
    return _payload(rid)


class Bounds(BaseModel):
    changes: list[dict]    # [{id, start, end}]


@router.post("/api/align/{rid}/bounds")
def set_bounds(rid: int, body: Bounds):
    """Serhet süýşürmek (goňşy segmentler bilen bilelikde)."""
    _proj()
    with manager.session() as s:
        r = s.get(LongRecording, rid)
        if not r:
            raise HTTPException(404, "Bap tapylmady")
        for ch in body.changes:
            g = s.get(Segment, int(ch["id"]))
            if not g or g.recording_id != rid:
                continue
            _locked(g)
            st, en = float(ch.get("start", g.start)), float(ch.get("end", g.end))
            if en - st < 0.2:
                raise HTTPException(400, "Segment 0,2 sek-dan gysga bolmaly däl")
            g.start, g.end = max(0.0, round(st, 3)), min(r.duration or en, round(en, 3))
            s.add(g)
        s.commit()
    return _payload(rid)


@router.delete("/api/align/segments/{sid}")
def delete_segment(sid: int):
    _proj()
    with manager.session() as s:
        g = s.get(Segment, sid)
        if not g:
            raise HTTPException(404, "Segment tapylmady")
        _locked(g)
        rid = g.recording_id
        s.delete(g); s.commit()
        _reindex(s, rid); s.commit()
    return _payload(rid)


def _mean(a: float, b: float) -> float:
    return round((a + b) / 2, 4)


@router.post("/api/align/segments/{sid}/merge")
def merge_with_next(sid: int):
    _proj()
    with manager.session() as s:
        g = s.get(Segment, sid)
        if not g:
            raise HTTPException(404, "Segment tapylmady")
        rid = g.recording_id
        segs = _segs(s, rid)
        i = next(k for k, x in enumerate(segs) if x.id == sid)
        if i + 1 >= len(segs):
            raise HTTPException(400, "Soňky segment: goşmaga indiki segment ýok")
        n = segs[i + 1]
        _locked(g); _locked(n)
        merged = [g.idx + 1, n.idx + 1]
        g.text = (g.text + " " + n.text).strip()
        g.words = json.dumps(json.loads(g.words or "[]") + json.loads(n.words or "[]"), ensure_ascii=False)
        g.heard = (g.heard + " " + n.heard).strip()
        g.end, g.confidence = n.end, _mean(g.confidence, n.confidence)
        g.flagged, g.accepted = g.flagged or n.flagged, False
        g.flag_reason = "; ".join(x for x in dict.fromkeys([g.flag_reason, n.flag_reason]) if x)
        s.add(g); s.delete(n); s.commit()
        _reindex(s, rid); s.commit()
    return {**_payload(rid), "merged": merged}


class SplitBody(BaseModel):
    t: Optional[float] = None


@router.post("/api/align/segments/{sid}/split")
def split_segment(sid: int, body: SplitBody):
    """t berilse şol wagtda; berilmese sözler arasyndaky iň uzyn aralykda (ortasyna ýakyn) bölýär."""
    _proj()
    with manager.session() as s:
        g = s.get(Segment, sid)
        if not g:
            raise HTTPException(404, "Segment tapylmady")
        _locked(g)
        words = json.loads(g.words or "[]")
        timed = [w for w in words if w[1] is not None]
        if len(words) < 2:
            raise HTTPException(400, "Bölmek üçin azyndan 2 söz gerek")
        t = body.t
        if t is None or not (g.start + 0.1 < t < g.end - 0.1):
            gaps = []
            for k in range(len(timed) - 1):
                gap = timed[k + 1][1] - timed[k][2]
                mid = (timed[k + 1][1] + timed[k][2]) / 2
                gaps.append((gap - 0.02 * abs(mid - (g.start + g.end) / 2), mid))
            if not gaps:
                raise HTTPException(400, "Bu segmentde söz wagtlary ýok")
            t = max(gaps)[1]
        first = [w for w in words if w[1] is None or (w[1] + w[2]) / 2 < t]
        second = words[len(first):]
        if not first or not second:
            raise HTTPException(400, "Bu nokatda bölüp bolmaýar: iki tarapda hem söz bolmaly")
        sc = lambda ws: [w[3] for w in ws if w[3] is not None]  # noqa: E731
        avg = lambda ws, d: round(sum(sc(ws)) / len(sc(ws)), 4) if sc(ws) else d  # noqa: E731
        n = Segment(recording_id=g.recording_id, idx=g.idx + 1, start=round(t, 3), end=g.end, text=" ".join(w[0] for w in second), heard=" ".join(w[4] for w in second if w[4]),
                    words=json.dumps(second, ensure_ascii=False), confidence=avg(second, g.confidence), flagged=g.flagged, flag_reason=g.flag_reason)
        g.end, g.text, g.words = round(t, 3), " ".join(w[0] for w in first), json.dumps(first, ensure_ascii=False)
        g.heard, g.confidence, g.accepted = " ".join(w[4] for w in first if w[4]), avg(first, g.confidence), False
        s.add(g); s.add(n); s.commit()
        rid = g.recording_id
        _reindex(s, rid); s.commit()
    return {**_payload(rid), "at": round(t, 3)}


# ---------------------------------------------------------------- tassykla we goş
class CommitBody(BaseModel):
    include_flagged: bool = True


@router.post("/api/align/{rid}/commit")
def commit(rid: int, body: CommitBody):
    """Segmentleri clips/ içine WAV + TXT edip kesýär, bazaga goşýar (kalite analizi sync_wav-da), bap «aligned» bolýar."""
    from .records import _next_filename

    proj = _proj()
    cfg = manager.get_settings()
    with manager.session() as s:
        r = s.get(LongRecording, rid)
        if not r:
            raise HTTPException(404, "Bap tapylmady")
        if r.align_state != "done":
            raise HTTPException(409, "Ilki hizalama gutarmaly")
        src = L.wav_path(r)
        ids = [g.id for g in _segs(s, rid) if not g.clip_id and (body.include_flagged or g.accepted or not g.flagged)]
        bap = r.name.split("-")[-1]
    if not ids:
        raise HTTPException(400, "Goşular ýaly segment ýok")
    info = sf.info(str(src))
    sr = info.samplerate
    added = 0
    added_ids: list[int] = []
    with sf.SoundFile(str(src)) as f:
        for sid in ids:
            with manager.session() as s:
                g = s.get(Segment, sid)
                if not g or g.clip_id:
                    continue
                start, end, text = g.start, g.end, g.text
                orig_tpl = cfg["name_template"]
                name = _next_filename(s, {**cfg, "name_template": orig_tpl.replace("{bap}", bap)})
            f.seek(max(0, int(start * sr)))
            data = f.read(max(1, int((end - start) * sr)), dtype="float32", always_2d=True)
            wav = proj / "clips" / name
            (wav.with_suffix(".txt")).write_text(text.strip() + "\n", encoding="utf-8")
            A.write_like(wav, data, sr, info.subtype)
            c = C.service.sync_wav(wav, force=True)
            if not c:
                continue
            with manager.session() as s:
                cc = s.get(Clip, c.id)
                cc.segment_id = sid  # type: ignore[union-attr]
                g = s.get(Segment, sid)
                g.clip_id, g.accepted = c.id, True  # type: ignore[union-attr]
                s.add(cc); s.add(g); s.commit()
            added += 1
            added_ids.append(c.id)  # type: ignore[arg-type]
    with manager.session() as s:
        r = s.get(LongRecording, rid)
        r.status = "aligned"  # type: ignore[union-attr]
        s.add(r); s.commit()
    C.service.emit("long.changed", {"id": rid})
    return {**_payload(rid), "added": added}
