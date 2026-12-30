import json

import pytest

from synaptwin_gateway.protocol import Guard, RateLimiter
from synaptwin_gateway.settings import Settings


@pytest.fixture
def check(robot):
    guard = Guard(Settings(_env_file=None), robot)
    return lambda powered=True, **msg: guard.check(json.dumps({"seq": 1, **msg}), powered)


def test_speed_is_limited_and_the_learner_is_told(check):
    verdict = check(type="drive", linear=3.0, angular=-9.0)
    assert verdict.status == "clamped"
    assert verdict.command == {"type": "drive", "linear": 0.6, "angular": -1.5}
    assert "0.6 m/s" in verdict.detail


def test_normal_drive_is_unchanged(check):
    assert check(type="drive", linear=0.2, angular=0.1).status == "accepted"


@pytest.mark.parametrize("kind", [
    {"type": "drive", "linear": 0.1, "angular": 0}, {"type": "joints", "positions": {"wrist": 0}}, {"type": "gripper", "opening": 0},
])
def test_motion_needs_power(check, kind):
    assert check(powered=False, **kind).status == "rejected"


def test_stop_and_reset_work_without_power(check):
    assert check(powered=False, type="stop").status == "accepted"
    assert check(powered=False, type="reset").status == "accepted"


def test_joint_outside_the_urdf_range_is_refused(check):
    verdict = check(type="joints", positions={"elbow": -0.5})
    assert verdict.status == "rejected" and verdict.command is None and "elbow" in verdict.detail


@pytest.mark.parametrize("raw", [
    "", "hello", "[]", "{}", '{"type":"shell","seq":1}', '{"type":"start"}', '{"type":"start","seq":1,"topic":"/cmd_vel"}',
    '{"type":"drive","seq":1,"linear":NaN,"angular":0}', '{"type":"drive","seq":1,"linear":1e999,"angular":0}',
    '{"type":"drive","seq":1,"linear":"0.2","angular":0}', '{"type":"joints","seq":1,"positions":{}}',
    '{"type":"joints","seq":1,"positions":{"finger":0}}', '{"type":"exercise_start","seq":1,"exercise":"../etc"}',
    '{"type":"start","seq":1,"pad":"' + "x" * 4000 + '"}',
])
def test_malformed_messages_are_refused(robot, raw):
    verdict = Guard(Settings(_env_file=None), robot).check(raw, True)
    assert verdict.status == "rejected" and verdict.command is None and verdict.detail


def test_rate_limiter_refills():
    now = [0.0]
    limiter = RateLimiter(10, clock=lambda: now[0])
    assert sum(limiter.allow() for _ in range(30)) == 10
    now[0] = 0.5
    assert sum(limiter.allow() for _ in range(30)) == 5


def test_settings_cannot_raise_the_speed_above_the_robot():
    with pytest.raises(ValueError):
        Settings(_env_file=None, max_linear=2.0)
