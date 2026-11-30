"""SQLite şemasy (SQLModel). Her taslamanyň öz project.db faýly bar."""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from sqlmodel import Field, SQLModel


def now() -> datetime:
    return datetime.now(timezone.utc)


class Project(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    language: str = "tk"
    created_at: datetime = Field(default_factory=now)


class Source(SQLModel, table=True):
    """Ýüklenen PDF / tekst faýly (sources/ içinde)."""
    id: Optional[int] = Field(default=None, primary_key=True)
    filename: str
    kind: str = "pdf"  # pdf | text
    pages: int = 0
    sentence_count: int = 0
    created_at: datetime = Field(default_factory=now)


class Sentence(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    source_id: Optional[int] = Field(default=None, foreign_key="source.id", index=True)
    page: int = 0
    idx: int = 0
    text: str
    edited_text: Optional[str] = None
    # new | recorded | skipped
    status: str = "new"
    words: int = 0
    has_digit: bool = False
    non_latin: bool = False


class Clip(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    filename: str = Field(index=True, unique=True)
    text: Optional[str] = None
    sentence_id: Optional[int] = Field(default=None, foreign_key="sentence.id")
    segment_id: Optional[int] = None
    duration: float = 0.0
    sample_rate: int = 0
    peak_db: float = -120.0
    rms_db: float = -120.0
    lufs: Optional[float] = None
    clip_count: int = 0
    lead_silence: float = 0.0
    tail_silence: float = 0.0
    # ok | warn | bad | none (Tekstsiz): täsirli ýagdaý = status_override ýa-da (tekst ýok ? none : quality)
    status: str = "ok"
    quality: str = "ok"            # awtomatik kalite netijesi: ok | warn | bad
    status_override: Optional[str] = None
    reasons: str = "[]"            # JSON: [{"sev": "warn", "text": "..."}]
    clip_events: int = 0
    noise_db: Optional[float] = None
    mtime: float = 0.0
    size: int = 0
    deleted: bool = False
    trash_path: Optional[str] = None
    created_at: datetime = Field(default_factory=now)


class LongRecording(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    source_id: Optional[int] = Field(default=None, foreign_key="source.id")
    name: str  # bap-03
    title: str = ""
    text: str = ""
    filename: Optional[str] = None
    duration: float = 0.0
    # todo | recorded | aligned
    status: str = "todo"
    markers: str = "[]"  # JSON: [{t, kind, label}]
    created_at: datetime = Field(default_factory=now)


class Segment(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    recording_id: int = Field(foreign_key="longrecording.id", index=True)
    idx: int = 0
    start: float = 0.0
    end: float = 0.0
    text: str = ""
    confidence: float = 0.0
    flagged: bool = False
    accepted: bool = False


class Settings(SQLModel, table=True):
    key: str = Field(primary_key=True)
    value: str = ""  # JSON
