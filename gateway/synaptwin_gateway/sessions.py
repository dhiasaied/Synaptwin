"""Learner sessions: one user, one private robot, one browser connection."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import secrets
import time

from starlette.websockets import WebSocket, WebSocketDisconnect, WebSocketState

from .backends import RobotBackend, make_backend
from .database import Database
from .exercises import BY_ID, Runner
from .protocol import Guard, RateLimiter, Verdict
from .robot import RobotModel
from .settings import Settings
from .world import World

log = logging.getLogger("synaptwin.sessions")
MAX_FLOOD = 200  # commands over the rate limit before the connection is dropped


class CloseCode:
    LOGIN_REQUIRED = 4401
    REPLACED = 4409
    ENDED = 4410
    FLOOD = 4429
    FULL = 4503


class Full(Exception):
    pass


class Session:
    def __init__(self, manager: "SessionManager", user: dict, slot: int) -> None:
        self.manager, self.user, self.slot = manager, user, slot
        self.id = secrets.token_hex(8)
        self.settings = manager.settings
        self.backend: RobotBackend = make_backend(self.settings, manager.robot, manager.world, slot, self.id)
        self.guard = Guard(self.settings, manager.robot)
        self.limiter = RateLimiter(self.settings.commands_per_second)
        self.socket: WebSocket | None = None
        self.runner: Runner | None = None
        self.opened = self.last_command = time.monotonic()
        self.left: float | None = self.opened  # when the browser went away
        self.counts = {"accepted": 0, "clamped": 0, "rejected": 0}
        self.flood = 0
        self.task: asyncio.Task | None = None

    # ------------------------------------------------------------ connection
    def hello(self) -> dict:
        s = self.settings
        return {
            "type": "hello", "session": self.id, "backend": self.backend.name, "label": self.backend.label,
            "limits": {"linear": s.max_linear, "angular": s.max_angular},
            "joints": {n: {"lower": j.lower, "upper": j.upper} for n, j in self.manager.robot.limits.items()},
            "gripper": self.manager.robot.gripper.upper,
            "idle_seconds": s.idle_minutes * 60,
            "remaining": round(s.session_minutes * 60 - (time.monotonic() - self.opened)),
            "exercise": self.runner.view() if self.runner else None,
        }

    async def attach(self, socket: WebSocket) -> None:
        old, self.socket = self.socket, socket
        self.left = None
        if old:
            await close_socket(old, CloseCode.REPLACED, "Opened in another window.")
        await self.push(self.hello())

    def detach(self, socket: WebSocket) -> None:
        if self.socket is socket:
            self.socket, self.left = None, time.monotonic()
            self.backend.send({"type": "stop"})  # nobody is watching: motors off

    async def push(self, message: dict) -> None:
        socket = self.socket
        if not socket or socket.client_state is not WebSocketState.CONNECTED:
            return
        try:
            await asyncio.wait_for(socket.send_text(json.dumps(message, separators=(",", ":"))), 2)
        except (TimeoutError, RuntimeError, WebSocketDisconnect):
            self.detach(socket)

    # ------------------------------------------------------------ commands
    async def receive(self, raw: str) -> None:
        if not self.limiter.allow():
            self.flood += 1
            self.counts["rejected"] += 1
            if self.flood > MAX_FLOOD and self.socket:
                await close_socket(self.socket, CloseCode.FLOOD, "Too many commands.")
            elif self.flood % 20 == 1:
                await self.push(Verdict("rejected", detail="Too many commands per second.").ack())
            return
        state = self.backend.snapshot()
        verdict = self.guard.check(raw, powered=bool(state and state["powered"]))
        if verdict.status != "rejected" and state is None:
            verdict = Verdict("rejected", verdict.seq, verdict.kind, "The simulator is still starting.")
        if verdict.command:
            verdict = self._execute(verdict, state)
        self.counts[verdict.status] += 1
        if verdict.status != "rejected":
            self.last_command = time.monotonic()
        await self.push(verdict.ack())

    def _execute(self, verdict: Verdict, state: dict) -> Verdict:
        command = verdict.command
        if command["type"] == "exercise_start":
            exercise = BY_ID.get(command["exercise"])
            if not exercise:
                return Verdict("rejected", verdict.seq, verdict.kind, "Unknown exercise.")
            self.runner = Runner(exercise, self.manager.world.data, state)
        elif command["type"] == "exercise_stop":
            self.runner = None
        else:
            self.backend.send(command)
        return verdict

    # ------------------------------------------------------------ loop
    async def run(self) -> None:
        period = 1 / self.settings.telemetry_hz
        try:
            while not (reason := self.expired()):
                started = time.monotonic()
                await self.tick()
                await asyncio.sleep(max(0.001, period - (time.monotonic() - started)))
        except Exception:
            log.exception("session %s failed", self.id)
            reason = "error"
        await self.manager.end(self, reason)

    async def tick(self) -> None:
        state = self.backend.snapshot()
        if state is None:
            await self.push({"type": "starting"})
            return
        event = None
        if self.runner:
            event = self.runner.update(state)
            if event == "complete":
                self.manager.database.save_result(self.user["id"], self.runner.exercise.id, round(self.runner.elapsed, 1), self.runner.contacts)
        frame = {"type": "state", **state, "exercise": self.runner.view() if self.runner else None}
        if event:
            frame["event"] = event
        await self.push(frame)

    def expired(self) -> str | None:
        now, s = time.monotonic(), self.settings
        if now - self.opened > s.session_minutes * 60:
            return "time limit"
        if now - self.last_command > s.idle_minutes * 60:
            return "idle"
        if self.left is not None and now - self.left > s.reconnect_seconds:
            return "disconnected"
        return None


async def close_socket(socket: WebSocket, code: int, reason: str) -> None:
    with contextlib.suppress(RuntimeError, WebSocketDisconnect):
        await socket.close(code, reason)


class SessionManager:
    def __init__(self, settings: Settings, database: Database) -> None:
        self.settings, self.database = settings, database
        self.robot = RobotModel.from_urdf(settings.description_dir / "urdf/syn1.urdf")
        self.world = World.load(settings.world_file)
        self.sessions: dict[int, Session] = {}
        self.lock = asyncio.Lock()

    async def obtain(self, user: dict) -> Session:
        """The user's running session, or a new one if there is room."""
        async with self.lock:
            if session := self.sessions.get(user["id"]):
                return session
            taken = {s.slot for s in self.sessions.values()}
            slot = next((n for n in range(self.settings.max_sessions) if n not in taken), None)
            if slot is None:
                raise Full
            session = Session(self, user, slot)
            await session.backend.open()
            self.sessions[user["id"]] = session
            self.database.journal_open(session.id, user["id"], session.backend.name)
            session.task = asyncio.create_task(session.run())
            return session

    async def end(self, session: Session, reason: str) -> None:
        async with self.lock:
            if self.sessions.get(session.user["id"]) is not session:
                return
            # The slot stays taken until the robot is really gone.
            if session.task and session.task is not asyncio.current_task():
                session.task.cancel()
            await session.backend.close()
            del self.sessions[session.user["id"]]
            self.database.journal_close(session.id, reason, session.counts)
        if session.socket:
            await close_socket(session.socket, CloseCode.ENDED, reason)

    async def end_for(self, user_id: int, reason: str) -> None:
        if session := self.sessions.get(user_id):
            await self.end(session, reason)

    async def shutdown(self) -> None:
        for session in list(self.sessions.values()):
            await self.end(session, "shutdown")
