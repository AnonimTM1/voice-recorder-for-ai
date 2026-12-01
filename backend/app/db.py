"""Taslama papkasy + SQLite birikdirmesi. Soňky açylan taslama ýatda saklanýar."""
from __future__ import annotations

import json
import re
import threading
from pathlib import Path
from typing import Optional

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlmodel import Session, SQLModel, create_engine, select

from .models import Project, Settings

SUBDIRS = ["clips", "long", "sources", "trash", "exports"]
STATE_FILE = Path(__file__).resolve().parent.parent / "data" / "state.json"

DEFAULT_SETTINGS = {
    "goal_hours": 5,
    "sample_rate": 44100,
    "min_clip_s": 1.0,
    "max_clip_s": 15.0,
    "language": "tk",
    "name_template": "tk_{nomer:06}.wav",
    "align_conf_threshold": 0.7,
    "last_mode": "sozlem",       # Panel «Ýazga dowam et» soňky ulanylan režime barýar: sozlem | uzyn
    "abbreviations": ["b.m.", "we ş.m.", "ş.m.", "ýa-da", "s.", "sah.", "g.", "ý.", "döw.", "prof.", "dr.", "doç.", "k.", "t.", "b.e.", "m.ö.", "çap."],
    # sözlem süzgüçleri / tertibi (Sözlem ýazgysy)
    "filter_min_words": 4,
    "filter_max_words": 24,
    "filter_no_numbers": True,
    "filter_dedup": True,
    "sentence_mode": "random",
    "silence_threshold_db": -42,
    "silence_hold_s": 1.2,
    "auto_stop": True,
    # mikrofon
    "device_id": "",
    "bit_depth": "16",          # 16 | 24 | 32f
    "channels": 1,
    "input_gain_db": 0,
    "monitor": False,
    "monitor_vol": 70,
    "noise_floor_db": None,
    "noise_floor_at": None,
    "noise_floor_note": "",
}


class ProjectError(Exception):
    pass


def migrate(engine: Engine) -> None:
    """create_all tek-tük sütun goşmaýar: modelde bar, DB-de ýok sütunlary ALTER TABLE bilen goşýar."""
    insp = inspect(engine)
    with engine.begin() as conn:
        for table in SQLModel.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            have = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name in have:
                    continue
                typ = col.type.compile(engine.dialect)
                default = ""
                if col.default is not None and getattr(col.default, "is_scalar", False):
                    v = col.default.arg
                    default = f" DEFAULT {int(v) if isinstance(v, bool) else repr(v)}"
                conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN "{col.name}" {typ}{default}'))


class ProjectManager:
    def __init__(self) -> None:
        self.path: Optional[Path] = None
        self.engine: Optional[Engine] = None
        self._lock = threading.Lock()
        self.on_open: list = []   # taslama açylanda çagyrylýan hook-lar (path)

    # ---- state (soňky açylan taslama) ----
    @staticmethod
    def _read_state() -> dict:
        try:
            return json.loads(STATE_FILE.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}

    @staticmethod
    def _write_state(state: dict) -> None:
        STATE_FILE.parent.mkdir(parents=True, exist_ok=True)
        STATE_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")

    def recent(self) -> list[str]:
        return self._read_state().get("recent", [])

    def _remember(self, path: Path) -> None:
        state = self._read_state()
        rec = [p for p in state.get("recent", []) if p != str(path)]
        rec.insert(0, str(path))
        state["recent"] = rec[:10]
        state["last"] = str(path)
        self._write_state(state)

    # ---- açmak / döretmek ----
    def _connect(self, path: Path) -> None:
        engine = create_engine(
            f"sqlite:///{(path / 'project.db').as_posix()}",
            connect_args={"check_same_thread": False},
        )
        SQLModel.metadata.create_all(engine)
        migrate(engine)
        with self._lock:
            if self.engine is not None:
                self.engine.dispose()
            self.engine = engine
            self.path = path
        for hook in self.on_open:
            try:
                hook(path)
            except Exception as e:
                print("on_open hook error:", e)

    def create(self, folder: str, name: Optional[str] = None) -> dict:
        if not folder or not folder.strip():
            raise ProjectError("Papka ýoly boş")
        path = Path(folder).expanduser().resolve()
        if (path / "project.db").exists():
            raise ProjectError("Bu papkada taslama eýýäm bar; «Aç» ulanyň")
        path.mkdir(parents=True, exist_ok=True)
        for sub in SUBDIRS:
            (path / sub).mkdir(exist_ok=True)
        self._connect(path)
        with Session(self.engine) as s:  # type: ignore[arg-type]
            s.add(Project(name=name or path.name))
            for k, v in DEFAULT_SETTINGS.items():
                s.add(Settings(key=k, value=json.dumps(v, ensure_ascii=False)))
            s.commit()
        self._remember(path)
        return self.info()  # type: ignore[return-value]

    def open(self, folder: str) -> dict:
        path = Path(folder).expanduser().resolve()
        if not (path / "project.db").exists():
            raise ProjectError("Bu papkada project.db tapylmady")
        for sub in SUBDIRS:
            (path / sub).mkdir(exist_ok=True)
        self._connect(path)
        with Session(self.engine) as s:  # type: ignore[arg-type]
            have = {r.key for r in s.exec(select(Settings)).all()}
            for k, v in DEFAULT_SETTINGS.items():
                if k not in have:
                    s.add(Settings(key=k, value=json.dumps(v, ensure_ascii=False)))
            s.commit()
        self._remember(path)
        return self.info()  # type: ignore[return-value]

    def open_last(self) -> None:
        last = self._read_state().get("last")
        if last and (Path(last) / "project.db").exists():
            try:
                self.open(last)
            except Exception:
                pass

    # ---- maglumat ----
    def info(self) -> Optional[dict]:
        if self.engine is None or self.path is None:
            return None
        with Session(self.engine) as s:
            p = s.exec(select(Project)).first()
        return {
            "path": str(self.path),
            "name": p.name if p else self.path.name,
            "language": p.language if p else "tk",
            "folders": {sub: str(self.path / sub) for sub in SUBDIRS},
        }

    # ---- ayarlar ----
    def get_settings(self) -> dict:
        out = dict(DEFAULT_SETTINGS)
        with self.session() as s:
            for r in s.exec(select(Settings)).all():
                try:
                    out[r.key] = json.loads(r.value)
                except ValueError:
                    pass
        return out

    def update_settings(self, patch: dict) -> dict:
        unknown = [k for k in patch if k not in DEFAULT_SETTINGS]
        if unknown:
            raise ProjectError(f"Näbelli ayar: {', '.join(unknown)}")
        with self.session() as s:
            for k, v in patch.items():
                row = s.get(Settings, k)
                val = json.dumps(v, ensure_ascii=False)
                if row:
                    row.value = val
                    s.add(row)
                else:
                    s.add(Settings(key=k, value=val))
            s.commit()
        return self.get_settings()

    def session(self) -> Session:
        if self.engine is None:
            raise ProjectError("Taslama açylmady")
        return Session(self.engine)


_TR = str.maketrans({
    "ä": "a", "Ä": "A", "ç": "c", "Ç": "C", "ž": "z", "Ž": "Z", "ň": "n", "Ň": "N",
    "ö": "o", "Ö": "O", "ş": "s", "Ş": "S", "ü": "u", "Ü": "U", "ý": "y", "Ý": "Y",
})


def slugify(text: str) -> str:
    """Türkmen harflerini ASCII-e öwürýär (diňe faýl atlary üçin)."""
    s = re.sub(r"[^A-Za-z0-9._-]+", "-", text.translate(_TR)).strip("-")
    return s or "file"


manager = ProjectManager()
