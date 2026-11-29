"""Append-only SQLite event log. There is deliberately no update or delete path."""
from __future__ import annotations

import json
import sqlite3
import threading
import time
from pathlib import Path

from ..config import STATE_DIR

SCHEMA = """
CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    type TEXT NOT NULL,
    component TEXT NOT NULL,
    intent_id TEXT,
    policy_id TEXT,
    detail TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_type ON events(type);
CREATE TRIGGER IF NOT EXISTS events_no_update BEFORE UPDATE ON events
BEGIN SELECT RAISE(ABORT, 'event log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS events_no_delete BEFORE DELETE ON events
BEGIN SELECT RAISE(ABORT, 'event log is append-only'); END;
"""


class EventLog:
    def __init__(self, path: Path | None = None):
        path = path or STATE_DIR / "pathqos.db"
        path.parent.mkdir(parents=True, exist_ok=True)
        self.path = path
        self.db = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.executescript(SCHEMA)
        self.lock = threading.Lock()

    def add(self, type_: str, component: str, detail: dict | None = None, intent_id: str | None = None,
            policy_id: str | None = None) -> int:
        with self.lock:
            cur = self.db.execute(
                "INSERT INTO events(ts,type,component,intent_id,policy_id,detail) VALUES(?,?,?,?,?,?)",
                (time.time(), type_, component, intent_id, policy_id, json.dumps(detail or {}, default=str)))
            return cur.lastrowid

    def query(self, limit: int = 200, type_: str | None = None, component: str | None = None,
              since: float | None = None, after_id: int | None = None) -> list[dict]:
        sql, args = "SELECT id,ts,type,component,intent_id,policy_id,detail FROM events WHERE 1=1", []
        if type_:
            sql += " AND type=?"
            args.append(type_)
        if component:
            sql += " AND component=?"
            args.append(component)
        if since:
            sql += " AND ts>=?"
            args.append(since)
        if after_id:
            sql += " AND id>?"
            args.append(after_id)
        sql += " ORDER BY id DESC LIMIT ?"
        args.append(int(limit))
        with self.lock:
            rows = self.db.execute(sql, args).fetchall()
        return [{"id": r[0], "ts": r[1], "type": r[2], "component": r[3], "intent_id": r[4],
                 "policy_id": r[5], "detail": json.loads(r[6])} for r in rows]
