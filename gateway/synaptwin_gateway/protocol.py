"""Commands a browser may send, and the guard every one of them passes through."""

from __future__ import annotations

import time
from dataclasses import dataclass, field
from typing import Annotated, Any, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, FiniteFloat, TypeAdapter, ValidationError

from .robot import RobotModel
from .settings import Settings


class Message(BaseModel):
    # Unknown fields and loose types ("1" for 1, true for 1.0) are refused.
    model_config = ConfigDict(extra="forbid", strict=True)
    seq: int = Field(ge=0, le=2**31)


class Start(Message):
    type: Literal["start"]


class Stop(Message):
    type: Literal["stop"]


class Reset(Message):
    type: Literal["reset"]


class Drive(Message):
    type: Literal["drive"]
    linear: FiniteFloat
    angular: FiniteFloat


class Joints(Message):
    type: Literal["joints"]
    positions: dict[Literal["base_yaw", "shoulder", "elbow", "wrist"], FiniteFloat] = Field(min_length=1)


class Gripper(Message):
    type: Literal["gripper"]
    opening: FiniteFloat


class ExerciseStart(Message):
    type: Literal["exercise_start"]
    exercise: str = Field(max_length=40, pattern=r"^[a-z-]+$")


class ExerciseStop(Message):
    type: Literal["exercise_stop"]


Command = Annotated[
    Union[Start, Stop, Reset, Drive, Joints, Gripper, ExerciseStart, ExerciseStop],
    Field(discriminator="type"),
]
_adapter: TypeAdapter[Any] = TypeAdapter(Command)


@dataclass
class Verdict:
    """What the guard decided. `command` is safe to forward when status is not 'rejected'."""

    status: Literal["accepted", "clamped", "rejected"]
    seq: int | None = None
    kind: str | None = None
    detail: str = ""
    command: dict | None = None

    def ack(self) -> dict:
        applied = {k: v for k, v in (self.command or {}).items() if k != "type"}
        return {"type": "ack", "seq": self.seq, "kind": self.kind, "status": self.status, "detail": self.detail, "applied": applied}


@dataclass
class RateLimiter:
    """Token bucket holding at most one second of commands."""

    rate: float
    clock: Any = time.monotonic
    tokens: float = field(init=False)
    last: float = field(init=False)

    def __post_init__(self) -> None:
        self.tokens, self.last = self.rate, self.clock()

    def allow(self) -> bool:
        now = self.clock()
        self.tokens = min(self.rate, self.tokens + (now - self.last) * self.rate)
        self.last = now
        if self.tokens < 1:
            return False
        self.tokens -= 1
        return True


class Guard:
    def __init__(self, settings: Settings, robot: RobotModel) -> None:
        self.settings, self.robot = settings, robot

    def check(self, raw: str, powered: bool) -> Verdict:
        if len(raw.encode()) > self.settings.max_message_bytes:
            return Verdict("rejected", detail="Message too large.")
        try:
            msg = _adapter.validate_json(raw)
        except ValidationError as error:
            first = error.errors(include_url=False, include_input=False, include_context=False)[0]
            where = ".".join(str(p) for p in first["loc"])
            return Verdict("rejected", detail=f"Invalid command: {where or 'message'}: {first['msg']}")
        kind, seq = msg.type, msg.seq
        if kind in ("drive", "joints", "gripper") and not powered:
            return Verdict("rejected", seq, kind, "Motors are off. Press Start first.")
        if kind == "drive":
            return self._drive(msg)
        if kind == "joints":
            return self._joints(msg)
        if kind == "gripper":
            upper = self.robot.gripper.upper
            opening = min(max(msg.opening, 0.0), upper)
            status = "accepted" if opening == msg.opening else "clamped"
            detail = "" if status == "accepted" else f"Gripper opening limited to 0 to {upper:g} m."
            return Verdict(status, seq, kind, detail, {"type": kind, "opening": opening})
        return Verdict("accepted", seq, kind, command=msg.model_dump(exclude={"seq"}))

    def _drive(self, msg: Drive) -> Verdict:
        s = self.settings
        linear = min(max(msg.linear, -s.max_linear), s.max_linear)
        angular = min(max(msg.angular, -s.max_angular), s.max_angular)
        clamped = linear != msg.linear or angular != msg.angular
        detail = f"Speed limited to {s.max_linear:g} m/s and {s.max_angular:g} rad/s." if clamped else ""
        return Verdict("clamped" if clamped else "accepted", msg.seq, "drive", detail, {"type": "drive", "linear": linear, "angular": angular})

    def _joints(self, msg: Joints) -> Verdict:
        # A joint target outside the URDF range is a mistake to explain, not a value to guess.
        for name, value in msg.positions.items():
            limit = self.robot.limits[name]
            if not limit.lower <= value <= limit.upper:
                return Verdict("rejected", msg.seq, "joints", f"{name} must be between {limit.lower:g} and {limit.upper:g} rad.")
        return Verdict("accepted", msg.seq, "joints", command={"type": "joints", "positions": dict(msg.positions)})
