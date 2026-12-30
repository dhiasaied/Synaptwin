"""SQLite storage: accounts, logins, results and a session journal."""

from __future__ import annotations

import sqlite3
import threading
import time
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  password TEXT NOT NULL, created REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS logins (
  digest TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS results (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, exercise TEXT NOT NULL,
  completions INTEGER NOT NULL, best_seconds REAL NOT NULL, fewest_contacts INTEGER NOT NULL, last REAL NOT NULL,
  PRIMARY KEY (user_id, exercise)
);
CREATE TABLE IF NOT EXISTS journal (
  session TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  backend TEXT NOT NULL, opened REAL NOT NULL, closed REAL, reason TEXT,
  commands INTEGER NOT NULL DEFAULT 0, clamped INTEGER NOT NULL DEFAULT 0, rejected INTEGER NOT NULL DEFAULT 0
);
"""


class Database:
    def __init__(self, path: Path | str) -> None:
        if str(path) != ":memory:":
            Path(path).parent.mkdir(parents=True, exist_ok=True)
        self.lock = threading.Lock()
        self.connection = sqlite3.connect(str(path), check_same_thread=False, isolation_level=None)
        self.connection.row_factory = sqlite3.Row
        self.connection.execute("PRAGMA journal_mode=WAL")
        self.connection.execute("PRAGMA foreign_keys=ON")
        self.connection.executescript(SCHEMA)

    def _run(self, sql: str, *values) -> list[sqlite3.Row]:
        with self.lock:
            return self.connection.execute(sql, values).fetchall()

    def close(self) -> None:
        self.connection.close()

    # accounts
    def add_user(self, email: str, name: str, password: str) -> dict | None:
        try:
            rows = self._run(
                "INSERT INTO users (email, name, password, created) VALUES (?,?,?,?) RETURNING id, email, name", email, name, password, time.time()
            )
        except sqlite3.IntegrityError:
            return None
        return dict(rows[0])

    def user_by_email(self, email: str) -> dict | None:
        rows = self._run("SELECT * FROM users WHERE email = ?", email)
        return dict(rows[0]) if rows else None

    # logins
    def add_login(self, digest: str, user_id: int, seconds: float) -> None:
        self._run("DELETE FROM logins WHERE expires < ?", time.time())
        self._run("INSERT INTO logins VALUES (?,?,?)", digest, user_id, time.time() + seconds)

    def user_by_login(self, digest: str) -> dict | None:
        rows = self._run(
            "SELECT u.id, u.email, u.name FROM logins l JOIN users u ON u.id = l.user_id WHERE l.digest = ? AND l.expires > ?", digest, time.time()
        )
        return dict(rows[0]) if rows else None

    def drop_login(self, digest: str) -> None:
        self._run("DELETE FROM logins WHERE digest = ?", digest)

    # results
    def save_result(self, user_id: int, exercise: str, seconds: float, contacts: int) -> None:
        self._run(
            """INSERT INTO results VALUES (?,?,1,?,?,?) ON CONFLICT (user_id, exercise) DO UPDATE SET
               completions = completions + 1, best_seconds = MIN(best_seconds, excluded.best_seconds),
               fewest_contacts = MIN(fewest_contacts, excluded.fewest_contacts), last = excluded.last""",
            user_id, exercise, seconds, contacts, time.time(),
        )

    def results(self, user_id: int) -> dict[str, dict]:
        rows = self._run("SELECT exercise, completions, best_seconds, fewest_contacts FROM results WHERE user_id = ?", user_id)
        return {r["exercise"]: {k: r[k] for k in ("completions", "best_seconds", "fewest_contacts")} for r in rows}

    # journal
    def journal_open(self, session: str, user_id: int, backend: str) -> None:
        self._run("INSERT INTO journal (session, user_id, backend, opened) VALUES (?,?,?,?)", session, user_id, backend, time.time())

    def journal_close(self, session: str, reason: str, counts: dict[str, int]) -> None:
        self._run(
            "UPDATE journal SET closed = ?, reason = ?, commands = ?, clamped = ?, rejected = ? WHERE session = ?",
            time.time(), reason, sum(counts.values()), counts["clamped"], counts["rejected"], session,
        )
