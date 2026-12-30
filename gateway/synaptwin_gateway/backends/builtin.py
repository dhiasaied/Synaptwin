"""Built-in simulator: a kinematic SYN-1 in pure Python.

It needs no ROS installation, so learners and tests can run anywhere. It models
speed and acceleration limits, footprint contact, a 270 degree lidar, a simple IMU
and a snap grasp. It does not model mass, arm collisions, wheel slip or friction:
that is what the Gazebo backend is for.
"""

from __future__ import annotations

import asyncio
import contextlib
import math
import random
import time

from ..robot import ARM_JOINTS, HOME, RobotModel, wrap
from ..world import LIDAR_MAX, LIDAR_MIN, LIDAR_START, LIDAR_STEP, World
from .base import RobotBackend

DT = 0.02
SCAN_EVERY = 5  # steps, so 10 Hz
GRASP_DISTANCE = 0.04
LINEAR_ACCEL, LINEAR_BRAKE, ANGULAR_ACCEL = 1.2, 2.4, 5.0


def approach(value: float, target: float, step: float) -> float:
    return target if abs(target - value) <= step else value + math.copysign(step, target - value)


class BuiltinBackend(RobotBackend):
    name = "builtin"
    label = "Simulated data: built-in kinematic simulator"

    def __init__(self, robot: RobotModel, world: World, deadman: float = 0.4, seed: int = 7) -> None:
        self.robot, self.world, self.deadman = robot, world, deadman
        self.random = random.Random(seed)
        self.task: asyncio.Task | None = None
        self.time = 0.0
        self.reset()

    # ------------------------------------------------------------ lifecycle
    async def open(self) -> None:
        self.task = asyncio.create_task(self._run())

    async def close(self) -> None:
        if self.task:
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.task

    async def _run(self) -> None:
        due = time.monotonic()
        while True:
            now = time.monotonic()
            # After a stall, catch up a little instead of jumping ahead.
            due = max(due, now - 0.2)
            while due <= now:
                self.step()
                due += DT
            await asyncio.sleep(DT)

    # ------------------------------------------------------------ commands
    def reset(self) -> None:
        spawn, cube = self.world.spawn, self.world.cube
        self.powered = False
        self.x, self.y, self.yaw = spawn["x"], spawn["y"], spawn["yaw"]
        self.v = self.w = self.target_v = self.target_w = self.accel = 0.0
        self.drive_until = 0.0
        self.q = dict(HOME)
        self.target_q = dict(HOME)
        self.grip = self.target_grip = self.robot.gripper.upper
        self.cube = [cube["x"], cube["y"], cube["z"]]
        self.cube_yaw = 0.0
        self.cube_fall = 0.0
        self.held = self.contact = False
        self.steps = 0
        self.ranges: list[float] = []
        self._scan()

    def send(self, command: dict) -> None:
        kind = command["type"]
        if kind == "start":
            self.powered = True
        elif kind == "stop":
            self.powered = False
            self.target_v = self.target_w = 0.0
            self.target_q = dict(self.q)
            self.target_grip = self.grip
        elif kind == "reset":
            self.reset()
        elif not self.powered:
            return
        elif kind == "drive":
            self.target_v, self.target_w = command["linear"], command["angular"]
            self.drive_until = self.time + self.deadman
        elif kind == "joints":
            self.target_q.update(command["positions"])
        elif kind == "gripper":
            self.target_grip = command["opening"]

    # ------------------------------------------------------------ physics
    def step(self) -> None:
        self.time += DT
        self.steps += 1
        if self.time > self.drive_until:  # dead man's switch: silence means stop
            self.target_v = self.target_w = 0.0
        self._move_base()
        for name in ARM_JOINTS:
            self.q[name] = approach(self.q[name], self.target_q[name], self.robot.limits[name].velocity * DT)
        self._move_gripper()
        if self.steps % SCAN_EVERY == 0:
            self._scan()

    def _move_base(self) -> None:
        slowing = abs(self.target_v) < abs(self.v) or self.target_v * self.v < 0
        before = self.v
        self.v = approach(self.v, self.target_v, (LINEAR_BRAKE if slowing else LINEAR_ACCEL) * DT)
        self.w = approach(self.w, self.target_w, ANGULAR_ACCEL * DT)
        middle = self.yaw + self.w * DT / 2
        nx, ny = self.x + self.v * math.cos(middle) * DT, self.y + self.v * math.sin(middle) * DT
        now, after = self.world.clearance(self.x, self.y), self.world.clearance(nx, ny)
        # Blocked only when moving further in, so the learner can always back away.
        if after < self.robot.radius and after < now:
            self.v, after = 0.0, now
        else:
            self.x, self.y = nx, ny
        self.contact = after < self.robot.radius + 0.01
        self.yaw = wrap(self.yaw + self.w * DT)
        self.accel = (self.v - before) / DT

    def _move_gripper(self) -> None:
        tool = self.robot.tool_in_world(self.q, self.x, self.y, self.yaw)
        half = self.world.cube["size"] / 2
        goal = self.target_grip
        closing = goal < half
        if not self.held and closing and self.grip >= half and math.dist(tool, self.cube) <= GRASP_DISTANCE:
            goal = half  # the fingers stop on the cube
            self.held = self.grip <= half + 0.001
        elif self.held:
            goal = max(goal, half)
            self.held = goal <= half + 0.001
        self.grip = approach(self.grip, goal, self.robot.gripper.velocity * DT)
        if self.held:
            self.cube = [c + (t - c) * 0.3 for c, t in zip(self.cube, tool)]
            self.cube_yaw = wrap(self.yaw + self.q["base_yaw"])
            self.cube_fall = 0.0
        else:
            rest = self.world.support_under(self.cube[0], self.cube[1]) + half
            if self.cube[2] > rest:
                self.cube_fall += 9.81 * DT
                self.cube[2] = max(rest, self.cube[2] - self.cube_fall * DT)
            else:
                self.cube_fall = 0.0

    def _scan(self) -> None:
        lx, lz = self.robot.lidar
        ox, oy = self.x + lx * math.cos(self.yaw), self.y + lx * math.sin(self.yaw)
        self.ranges = [
            round(min(max(r + self.random.gauss(0, 0.004), LIDAR_MIN), LIDAR_MAX), 3)
            for r in self.world.scan(ox, oy, self.yaw, lz)
        ]

    # ------------------------------------------------------------ state
    def snapshot(self) -> dict:
        tool = self.robot.tool_in_world(self.q, self.x, self.y, self.yaw)
        noise = self.random.gauss
        return {
            "t": round(self.time, 3),
            "powered": self.powered,
            "pose": {"x": round(self.x, 4), "y": round(self.y, 4), "yaw": round(self.yaw, 4)},
            "velocity": {"linear": round(self.v, 3), "angular": round(self.w, 3)},
            "joints": {k: round(v, 4) for k, v in self.q.items()} | {"gripper": round(self.grip, 4)},
            "tool": [round(v, 4) for v in tool],
            "lidar": {"start": LIDAR_START, "step": LIDAR_STEP, "max": LIDAR_MAX, "ranges": self.ranges},
            "imu": {"gyro_z": round(self.w + noise(0, 0.003), 3), "accel_x": round(self.accel + noise(0, 0.02), 3)},
            "cube": {"position": [round(v, 4) for v in self.cube], "yaw": round(self.cube_yaw, 3), "held": self.held},
            "contact": self.contact,
        }
