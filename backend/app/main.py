"""Ses Ýazgy — FastAPI giriş nokdasy."""
from __future__ import annotations

import asyncio
import json
from contextlib import asynccontextmanager
from typing import Optional

from datetime import datetime
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from . import clips as clips_mod
from . import aligning as aligning_mod
from . import bookimport as bookimport_mod
from . import exports as exports_mod
from . import longform as longform_mod
from . import records as records_mod
from . import stats as stats_mod
from .db import ProjectError, manager


class Hub:
    """WebSocket ýaýradyjy: ähli ýüzlere habar iberýär."""

    def __init__(self) -> None:
        self.clients: set[WebSocket] = set()

    async def broadcast(self, event: str, data: Optional[dict] = None) -> None:
        msg = json.dumps({"event": event, "data": data or {}}, ensure_ascii=False)
        for ws in list(self.clients):
            try:
                await ws.send_text(msg)
            except Exception:
                self.clients.discard(ws)


hub = Hub()


@asynccontextmanager
async def lifespan(app: FastAPI):
    clips_mod.service.loop = asyncio.get_running_loop()
    clips_mod.service.broadcast = hub.broadcast
    manager.on_open.append(clips_mod.service.start)
    manager.on_open.append(aligning_mod.reset_stale)
    manager.open_last()
    yield
    clips_mod.service.stop()


app = FastAPI(title="Ses Ýazgy", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class CreateBody(BaseModel):
    path: str
    name: Optional[str] = None


class OpenBody(BaseModel):
    path: str


app.include_router(clips_mod.router)
app.include_router(records_mod.router)
app.include_router(exports_mod.router)
app.include_router(longform_mod.router)
app.include_router(aligning_mod.router)
app.include_router(bookimport_mod.router)
app.include_router(stats_mod.router)
app.include_router(clips_mod.audio_router)
app.include_router(longform_mod.audio_router)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.get("/api/project")
def get_project():
    return {"project": manager.info(), "recent": manager.recent()}


@app.post("/api/project/create")
async def create_project(body: CreateBody):
    try:
        info = manager.create(body.path, body.name)
    except ProjectError as e:
        raise HTTPException(400, str(e))
    await hub.broadcast("project.changed", info)
    return {"project": info, "recent": manager.recent()}


@app.post("/api/project/open")
async def open_project(body: OpenBody):
    try:
        info = manager.open(body.path)
    except ProjectError as e:
        raise HTTPException(400, str(e))
    await hub.broadcast("project.changed", info)
    return {"project": info, "recent": manager.recent()}


@app.post("/api/project/ensure-default")
async def ensure_default():
    """Taslama ýok bolsa ~/Documents/ses-yazgy/turkmen-ses-v1 papkasynda täze taslama döredýär."""
    if manager.info():
        return {"project": manager.info(), "recent": manager.recent()}
    path = Path.home() / "Documents" / "ses-yazgy" / "turkmen-ses-v1"
    try:
        info = manager.open(str(path)) if (path / "project.db").exists() else manager.create(str(path), "türkmen-ses-v1")
    except ProjectError as e:
        raise HTTPException(400, str(e))
    await hub.broadcast("project.changed", info)
    return {"project": info, "recent": manager.recent()}


def _require_project():
    if manager.info() is None:
        raise HTTPException(409, "Taslama açylmady")


@app.get("/api/settings")
def get_settings():
    _require_project()
    return manager.get_settings()


@app.put("/api/settings")
async def put_settings(patch: dict):
    _require_project()
    try:
        out = manager.update_settings(patch)
    except ProjectError as e:
        raise HTTPException(400, str(e))
    await hub.broadcast("settings.changed", out)
    return out


class NoiseBody(BaseModel):
    db: float
    note: str = ""


@app.post("/api/mic/noise-floor")
async def save_noise_floor(body: NoiseBody):
    """Otagyň ümsümlik synagynyň netijesi (dBFS). < −60 gowy, −60…−50 kabul ederlik, > −50 erbet."""
    _require_project()
    out = manager.update_settings({
        "noise_floor_db": round(body.db, 1),
        "noise_floor_at": datetime.now().isoformat(timespec="seconds"),
        "noise_floor_note": body.note,
    })
    await hub.broadcast("settings.changed", out)
    return {"noise_floor_db": out["noise_floor_db"], "noise_floor_at": out["noise_floor_at"], "grade": noise_grade(body.db)}


def noise_grade(db: float) -> str:
    return "good" if db < -60 else "ok" if db <= -50 else "bad"


@app.post("/api/recordings/recover")
async def recover_recording(request: Request):
    """Mikrofon kesilende ýarym galan ýazgyny (WAV baýtlary) trash/ papkasyna saklaýar; hiç wagt ýitmez."""
    _require_project()
    data = await request.body()
    if len(data) < 44 or data[:4] != b"RIFF":
        raise HTTPException(400, "WAV däl")
    dest = manager.path / "trash" / f"recovered_{datetime.now():%Y%m%d_%H%M%S}.wav"  # type: ignore[operator]
    dest.write_bytes(data)
    return {"file": dest.name, "bytes": len(data)}


@app.websocket("/ws")
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    hub.clients.add(ws)
    try:
        await ws.send_text(json.dumps({"event": "hello", "data": {"project": manager.info()}}, ensure_ascii=False))
        while True:
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        hub.clients.discard(ws)
