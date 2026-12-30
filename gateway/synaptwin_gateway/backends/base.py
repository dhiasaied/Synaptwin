from __future__ import annotations

from abc import ABC, abstractmethod


class RobotBackend(ABC):
    """One isolated robot for one learner."""

    name: str
    label: str  # shown to the learner, so nobody mistakes the data source

    @abstractmethod
    async def open(self) -> None: ...

    @abstractmethod
    async def close(self) -> None: ...

    @abstractmethod
    def send(self, command: dict) -> None:
        """Forward one command that already passed the guard."""

    @abstractmethod
    def snapshot(self) -> dict | None:
        """Latest robot state, or None while the simulator is still starting."""
