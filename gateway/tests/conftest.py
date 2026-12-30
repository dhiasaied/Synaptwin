from __future__ import annotations

import math
import time

import pytest
from fastapi.testclient import TestClient

from synaptwin_gateway.app import create_app
from synaptwin_gateway.backends.builtin import DT, BuiltinBackend
from synaptwin_gateway.robot import RobotModel, wrap
from synaptwin_gateway.settings import Settings
from synaptwin_gateway.world import World

ORIGIN = "http://localhost:5440"
ACCOUNT = {"name": "Test Learner", "email": "learner@example.test", "password": "only-for-tests-123"}


@pytest.fixture(scope="session")
def robot():
    return RobotModel.from_urdf(Settings(_env_file=None).description_dir / "urdf/syn1.urdf")


@pytest.fixture(scope="session")
def world():
    return World.load(Settings(_env_file=None).world_file)


@pytest.fixture
def sim(robot, world):
    return BuiltinBackend(robot, world)


@pytest.fixture
def make_client(tmp_path):
    opened = []

    def make(**overrides) -> TestClient:
        settings = Settings(_env_file=None, database=tmp_path / f"{len(opened)}.db", **overrides)
        client = TestClient(create_app(settings), headers={"origin": ORIGIN})
        client.__enter__()
        opened.append(client)
        return client

    yield make
    for client in opened:
        client.__exit__(None, None, None)


@pytest.fixture
def client(make_client):
    return make_client()


@pytest.fixture
def learner(client):
    assert client.post("/api/auth/signup", json=ACCOUNT).status_code == 201
    return client


def until(socket, wanted, seconds: float = 5):
    """Read frames until one satisfies `wanted`."""
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        frame = socket.receive_json()
        if wanted(frame):
            return frame
    raise AssertionError("frame not received in time")


class Pilot:
    """Drives the built-in simulator faster than real time, the way a learner would."""

    def __init__(self, sim: BuiltinBackend, runner=None) -> None:
        self.sim, self.runner, self.events = sim, runner, []

    def step(self, seconds: float = DT) -> None:
        for _ in range(max(1, round(seconds / DT))):
            self.sim.step()
            if self.runner and (event := self.runner.update(self.sim.snapshot())):
                self.events.append(event)

    def do(self, kind: str, **values) -> None:
        self.sim.send({"type": kind, **values})
        self.step()

    def drive(self, linear: float, angular: float) -> None:
        self.do("drive", linear=linear, angular=angular)

    def turn_to(self, yaw: float) -> None:
        for _ in range(3000):
            error = wrap(yaw - self.sim.yaw)
            if abs(error) < 0.01 and abs(self.sim.w) < 0.02:
                return
            self.drive(0, max(-1.2, min(1.2, 3 * error)))
        raise AssertionError("never reached the heading")

    def go_to(self, x: float, y: float, tolerance: float = 0.03) -> None:
        for _ in range(6000):
            dx, dy = x - self.sim.x, y - self.sim.y
            distance = math.hypot(dx, dy)
            if distance < tolerance:
                self.step(0.6)
                return
            error = wrap(math.atan2(dy, dx) - self.sim.yaw)
            self.drive(0 if abs(error) > 0.3 else min(0.5, 1.2 * distance), max(-1.4, min(1.4, 3 * error)))
        raise AssertionError("never reached the point")

    def arm(self, seconds: float = 3.5, **positions) -> None:
        self.do("joints", positions=positions)
        self.step(seconds)

    def tip(self, reach: float, height: float, pitch: float = math.pi / 2) -> None:
        """Inverse kinematics, only needed by the tests on this side."""
        a, b, c = self.sim.robot.lengths
        r = reach - self.sim.robot.mount[0] - c * math.sin(pitch)
        h = height - self.sim.robot.mount[1] - c * math.cos(pitch)
        elbow = math.acos((r * r + h * h - a * a - b * b) / (2 * a * b))
        shoulder = math.atan2(r, h) - math.atan2(b * math.sin(elbow), a + b * math.cos(elbow))
        self.arm(base_yaw=0.0, shoulder=shoulder, elbow=elbow, wrist=pitch - shoulder - elbow)
