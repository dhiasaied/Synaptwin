import math

import pytest
from conftest import Pilot


def test_nothing_moves_before_start(sim):
    Pilot(sim).drive(0.5, 0)
    assert sim.v == 0 and not sim.powered


def test_silence_stops_the_robot(sim):
    pilot = Pilot(sim)
    pilot.do("start")
    for _ in range(50):
        pilot.drive(0.5, 0)
    assert sim.v == pytest.approx(0.5)
    pilot.step(0.8)  # 0.4 s dead man's switch, then braking
    assert sim.v == 0


def test_stop_freezes_the_arm_halfway(sim):
    pilot = Pilot(sim)
    pilot.do("start")
    pilot.arm(0.5, shoulder=1.5)
    pilot.do("stop")
    frozen = sim.q["shoulder"]
    pilot.step(1)
    assert sim.q["shoulder"] == frozen < 1.5


def test_joint_speed_follows_the_urdf(sim, robot):
    pilot = Pilot(sim)
    pilot.do("start")
    before = sim.q["shoulder"]
    pilot.arm(0.5, shoulder=2.0)
    assert (sim.q["shoulder"] - before) / 0.52 == pytest.approx(robot.limits["shoulder"].velocity, rel=0.05)


def test_walls_block_but_let_the_robot_back_out(sim, world, robot):
    pilot = Pilot(sim)
    pilot.do("start")
    pilot.turn_to(math.pi)
    for _ in range(300):
        pilot.drive(0.6, 0)
    assert sim.contact and world.clearance(sim.x, sim.y) >= robot.radius - 0.02
    stuck = sim.x
    for _ in range(50):
        pilot.drive(-0.3, 0)
    assert sim.x > stuck + 0.1 and not sim.contact


def test_closing_on_air_holds_nothing(sim):
    pilot = Pilot(sim)
    pilot.do("start")
    pilot.do("gripper", opening=0.0)
    pilot.step(1)
    assert sim.grip == 0 and not sim.held


def test_reset_restores_everything(sim, world):
    pilot = Pilot(sim)
    pilot.do("start")
    pilot.go_to(-1.6, -1.4)
    pilot.do("reset")
    assert (sim.x, sim.y, sim.powered) == (world.spawn["x"], world.spawn["y"], False)


def test_snapshot_is_labelled_and_complete(sim):
    assert "Simulated" in sim.label
    state = sim.snapshot()
    assert len(state["lidar"]["ranges"]) == 136
    assert set(state["joints"]) == {"base_yaw", "shoulder", "elbow", "wrist", "gripper"}
