"""Panel: umumy statistika (hemmesi hakyky maglumatdan)."""
from __future__ import annotations

import json
import math
import statistics
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException
from sqlmodel import select

from . import clips as C
from .db import manager
from .models import Clip

router = APIRouter()
DAYS = ["Du", "Si", "Ça", "Pe", "An", "Şe", "Ýe"]   # Duşenbe … Ýekşenbe


def _local(dt: datetime) -> datetime:
    from datetime import timezone
    return dt.replace(tzinfo=timezone.utc).astimezone().replace(tzinfo=None)


@router.get("/api/stats/panel")
def panel():
    if manager.info() is None:
        raise HTTPException(409, "Taslama açylmady")
    cfg = manager.get_settings()
    with manager.session() as s:
        rows = s.exec(select(Clip).where(Clip.deleted == False)).all()  # noqa: E712
        items = [(c, C.effective_status(c), _local(c.created_at) if c.created_at else datetime.now()) for c in rows]
    now = datetime.now()
    today = now.date()
    durs = [c.duration for c, _, _ in items]
    total_s = sum(durs)
    by = {"ok": 0, "warn": 0, "bad": 0, "none": 0}
    for _, st, _ in items:
        by[st] = by.get(st, 0) + 1
    n = len(items)
    # çeşme boýunça: segment_id bar bolsa uzyn okamadan
    long_s = sum(c.duration for c, _, _ in items if c.segment_id)
    sent_s = total_s - long_s
    # bugünki
    t_items = [(c, st, d) for c, st, d in items if d.date() == today]
    # histogram: 0..14 sek (1 sek-lyk), 15+
    bins = [0] * 16
    for d in durs:
        bins[min(15, int(d))] += 1
    mn, mx = float(cfg["min_clip_s"]), float(cfg["max_clip_s"])
    short = sum(1 for d in durs if d < mn)
    long_ = sum(1 for d in durs if d > mx)
    # soňky 7 gün (iň soňky = bu gün)
    days = []
    for k in range(6, -1, -1):
        day = today - timedelta(days=k)
        sec = sum(c.duration for c, _, d in items if d.date() == day)
        days.append({"label": DAYS[day.weekday()], "minutes": round(sec / 60, 1), "date": day.isoformat()})
    wk = sum(x["minutes"] for x in days)
    active = [x for x in days if x["minutes"] > 0]
    goal_s = float(cfg["goal_hours"]) * 3600
    remain = max(0.0, goal_s - total_s)
    pace = (wk * 60 / len(active)) if active else 0.0     # sek / işjeň gün
    eta_days = math.ceil(remain / pace) if pace > 0 and remain > 0 else None
    review = sorted([(c, st, d) for c, st, d in items if st in ("warn", "bad")], key=lambda x: x[2], reverse=True)[:3]
    last = max((d for _, _, d in items), default=None)
    return {
        "total": n, "total_seconds": round(total_s, 1), "goal_hours": cfg["goal_hours"], "goal_pct": min(100, round(100 * total_s / goal_s)) if goal_s else 0,
        "remaining_seconds": round(remain, 1), "eta_days": eta_days,
        "counts": by, "avg": round(statistics.fmean(durs), 2) if durs else 0, "median": round(statistics.median(durs), 2) if durs else 0,
        "sources": {"sentences": round(sent_s, 1), "long": round(long_s, 1)},
        "today": {"clips": len(t_items), "seconds": round(sum(c.duration for c, _, _ in t_items), 1)},
        "hist": bins, "in_range": sum(1 for d in durs if mn <= d <= mx), "short": short, "long_count": long_, "min_s": mn, "max_s": mx,
        "days": days, "week_minutes": round(wk, 1), "best_day": max(days, key=lambda x: x["minutes"]) if active else None,
        "avg_day_minutes": round(wk / len(active), 1) if active else 0,
        "review": [{"id": c.id, "text": c.text or "", "reason": (json.loads(c.reasons or "[]") or [{"text": ""}])[0]["text"], "duration": c.duration, "status": st} for c, st, _ in review],
        "last_at": last.isoformat() if last else None,
        "noise_floor_db": cfg.get("noise_floor_db"), "last_mode": cfg.get("last_mode", "sozlem"),
    }
