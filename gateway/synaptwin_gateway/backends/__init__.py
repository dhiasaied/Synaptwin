"""Robot backends. The rest of the gateway only knows the RobotBackend interface."""

from __future__ import annotations

from ..robot import RobotModel
from ..settings import Settings
from ..world import World
from .base import RobotBackend
from .builtin import BuiltinBackend
from .ros2 import Ros2Backend


def make_backend(settings: Settings, robot: RobotModel, world: World, slot: int, session_id: str) -> RobotBackend:
    if settings.backend == "ros2":
        return Ros2Backend(settings, slot, session_id)
    return BuiltinBackend(robot, world, settings.deadman_seconds)


__all__ = ["BuiltinBackend", "RobotBackend", "Ros2Backend", "make_backend"]
