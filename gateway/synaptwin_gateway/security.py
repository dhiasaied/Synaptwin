"""Passwords, login tokens and login throttling."""

from __future__ import annotations

import hashlib
import secrets
import time
from collections import defaultdict, deque

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()  # Argon2id
_DUMMY = _hasher.hash(secrets.token_urlsafe(16))


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(stored: str | None, password: str) -> bool:
    """Takes the same time for an unknown account, so emails cannot be probed by timing."""
    try:
        return _hasher.verify(stored or _DUMMY, password) and stored is not None
    except (VerificationError, InvalidHashError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def token_digest(token: str) -> str:
    """Only this digest is stored: a leaked database holds no usable login."""
    return hashlib.sha256(token.encode()).hexdigest()


class Throttle:
    """At most `limit` events per key in a sliding window."""

    def __init__(self, limit: int, window: float, clock=time.monotonic) -> None:
        self.limit, self.window, self.clock = limit, window, clock
        self.events: dict[str, deque[float]] = defaultdict(deque)

    def _recent(self, key: str) -> deque[float]:
        events, oldest = self.events[key], self.clock() - self.window
        while events and events[0] < oldest:
            events.popleft()
        return events

    def blocked(self, key: str) -> bool:
        full = len(self._recent(key)) >= self.limit
        if not self.events[key]:
            del self.events[key]
        return full

    def record(self, key: str) -> None:
        self._recent(key).append(self.clock())

    def clear(self, key: str) -> None:
        self.events.pop(key, None)
