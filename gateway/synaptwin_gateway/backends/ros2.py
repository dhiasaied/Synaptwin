"""ROS 2 backend: one private Gazebo world and one private ROS domain per learner.

The gateway starts `ros_worker.py` as a child process and talks to it in JSON lines
over stdin and stdout. The worker is the only code that touches ROS, no ROS port is
opened towards the network, and a crash in one simulation cannot reach another.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import os
from pathlib import Path

from ..settings import Settings
from .base import RobotBackend

log = logging.getLogger("synaptwin.ros2")
PACKAGE_PARENT = Path(__file__).resolve().parents[2]


class Ros2Backend(RobotBackend):
    name = "ros2"
    label = "Simulated data: Gazebo physics over ROS 2"

    def __init__(self, settings: Settings, slot: int, session_id: str, worker: list[str] | None = None) -> None:
        self.settings, self.slot, self.session_id = settings, slot, session_id
        self.command_line = worker or [settings.ros_python, "-m", "synaptwin_gateway.ros_worker"]
        self.process: asyncio.subprocess.Process | None = None
        self.reader: asyncio.Task | None = None
        self.latest: dict | None = None

    def environment(self) -> dict[str, str]:
        return os.environ | {
            # Two learners never share a DDS domain or a Gazebo transport partition.
            "ROS_DOMAIN_ID": str(self.settings.ros_domain_base + self.slot),
            "ROS_AUTOMATIC_DISCOVERY_RANGE": "LOCALHOST",
            "GZ_PARTITION": f"synaptwin_{self.session_id}",
            "GZ_IP": "127.0.0.1",
            "PYTHONPATH": os.pathsep.join(p for p in (str(PACKAGE_PARENT), os.environ.get("PYTHONPATH", "")) if p),
            "SYNAPTWIN_ROS_LAUNCH": self.settings.ros_launch,
            "SYNAPTWIN_DEADMAN_SECONDS": str(self.settings.deadman_seconds),
            "SYNAPTWIN_WORLD_FILE": str(self.settings.world_file),
            "SYNAPTWIN_DESCRIPTION_DIR": str(self.settings.description_dir),
        }

    async def open(self) -> None:
        self.process = await asyncio.create_subprocess_exec(
            *self.command_line, env=self.environment(),
            stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE, limit=256 * 1024,
        )
        self.reader = asyncio.create_task(self._read())

    async def _read(self) -> None:
        async for line in self.process.stdout:
            try:
                message = json.loads(line)
            except ValueError:
                continue  # stray log output from a ROS tool
            if isinstance(message, dict):
                self.latest = message.get("state")
        self.latest = None
        log.warning("worker for session %s ended", self.session_id)

    def send(self, command: dict) -> None:
        if self.process and self.process.returncode is None and not self.process.stdin.is_closing():
            self.process.stdin.write(json.dumps(command).encode() + b"\n")

    def snapshot(self) -> dict | None:
        return self.latest

    async def close(self) -> None:
        if not self.process:
            return
        if self.process.returncode is None:
            self.process.stdin.close()  # end of input asks the worker to shut Gazebo down
            try:
                await asyncio.wait_for(self.process.wait(), 12)
            except TimeoutError:
                self.process.kill()
                await self.process.wait()
        if self.reader:
            self.reader.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.reader
