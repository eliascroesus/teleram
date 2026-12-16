"""SQLite storage for invite links and join/leave events.

Only the minimum is stored: a member's numeric Telegram ID and when they
joined or left. No names, usernames or phone numbers.
"""

import sqlite3
import time
from dataclasses import dataclass


@dataclass
class LinkStats:
    name: str
    url: str
    revoked: bool
    joined: int  # total joins through this link
    still_in: int  # of those, how many are still in the group


SCHEMA = """
CREATE TABLE IF NOT EXISTS links (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    url        TEXT NOT NULL UNIQUE,
    created_at INTEGER NOT NULL,
    revoked    INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS joins (
    id        INTEGER PRIMARY KEY,
    user_id   INTEGER NOT NULL,
    link_url  TEXT,            -- NULL = joined some other way
    joined_at INTEGER NOT NULL,
    left_at   INTEGER
);
CREATE INDEX IF NOT EXISTS joins_user ON joins(user_id);
CREATE INDEX IF NOT EXISTS joins_link ON joins(link_url);
"""


class Storage:
    def __init__(self, path: str):
        self.db = sqlite3.connect(path)
        self.db.executescript(SCHEMA)
        self.db.commit()

    # ---- links -------------------------------------------------------
    def add_link(self, name: str, url: str) -> None:
        self.db.execute(
            "INSERT INTO links (name, url, created_at) VALUES (?, ?, ?)",
            (name, url, int(time.time())),
        )
        self.db.commit()

    def get_link(self, name: str):
        row = self.db.execute(
            "SELECT name, url, revoked FROM links WHERE name = ?", (name,)
        ).fetchone()
        return row  # (name, url, revoked) or None

    def is_known_link(self, url: str) -> bool:
        return (
            self.db.execute("SELECT 1 FROM links WHERE url = ?", (url,)).fetchone()
            is not None
        )

    def mark_revoked(self, name: str) -> None:
        self.db.execute("UPDATE links SET revoked = 1 WHERE name = ?", (name,))
        self.db.commit()

    # ---- members -----------------------------------------------------
    def record_join(self, user_id: int, link_url: str | None) -> None:
        # Close any open record first (e.g. a missed "left" event).
        self.record_leave(user_id, commit=False)
        self.db.execute(
            "INSERT INTO joins (user_id, link_url, joined_at) VALUES (?, ?, ?)",
            (user_id, link_url, int(time.time())),
        )
        self.db.commit()

    def record_leave(self, user_id: int, commit: bool = True) -> None:
        self.db.execute(
            "UPDATE joins SET left_at = ? WHERE user_id = ? AND left_at IS NULL",
            (int(time.time()), user_id),
        )
        if commit:
            self.db.commit()

    # ---- reporting ---------------------------------------------------
    def link_stats(self) -> list[LinkStats]:
        rows = self.db.execute(
            """
            SELECT l.name, l.url, l.revoked,
                   COUNT(j.id),
                   COALESCE(SUM(j.id IS NOT NULL AND j.left_at IS NULL), 0)
            FROM links l
            LEFT JOIN joins j ON j.link_url = l.url
            GROUP BY l.id
            ORDER BY COUNT(j.id) DESC, l.name
            """
        ).fetchall()
        return [LinkStats(r[0], r[1], bool(r[2]), r[3], r[4]) for r in rows]

    def other_joins(self) -> tuple[int, int]:
        """Joins that did not come through one of our tracked links."""
        r = self.db.execute(
            """
            SELECT COUNT(*), COALESCE(SUM(left_at IS NULL), 0) FROM joins
            WHERE link_url IS NULL
               OR link_url NOT IN (SELECT url FROM links)
            """
        ).fetchone()
        return r[0], r[1]
