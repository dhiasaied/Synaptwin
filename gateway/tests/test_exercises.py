"""Every exercise is played to the end by a pilot that only uses learner commands."""

import math

import pytest
from conftest import Pilot

from synaptwin_gateway.exercises import BY_ID, EXERCISES, Runner, front_range

DEG = math.pi / 180


def begin(sim, name) -> Pilot:
    return Pilot(sim, Runner(BY_ID[name], sim.world.data, sim.snapshot()))


def first_impulse(p):
    p.do("start")
    for _ in range(300):
        p.drive(0.4, 0)
        if p.runner.index == 2:
            break
    p.do("stop")


def quarter_turn(p):
    p.do("start")
    p.turn_to(90 * DEG)
    p.step(0.5)
    p.turn_to(0)
    p.step(0.5)


def sense_distance(p):
    p.do("start")
    for target in (0.5, 1.0):
        for _ in range(1500):
            error = front_range(p.sim.snapshot()) - target
            if abs(error) < 0.02:
                break
            p.drive(max(-0.4, min(0.4, error)), 0)
        p.step(1.8)


def dock(p):
    p.do("start")
    p.go_to(0.2, -1.9)
    p.go_to(1.7, -2.0)
    p.go_to(2.3, -1.6)
    p.turn_to(math.pi)
    p.step(0.5)


def name_the_joints(p):
    p.do("start")
    p.arm(shoulder=40 * DEG)
    p.arm(elbow=60 * DEG)
    p.arm(wrist=30 * DEG)


def reach_a_point(p):
    p.do("start")
    p.tip(0.45, 0.30)
    p.tip(0.30, 0.60)


def pick(p):
    """Approach from the west, where the floor is free."""
    p.do("start")
    p.tip(0.32, 0.45)
    p.go_to(-2.2, 1.6)
    p.turn_to(0)
    p.go_to(-1.2 - 0.45, 1.6, 0.01)
    p.turn_to(0)
    s = p.sim
    p.tip(s.cube[0] - s.x, 0.285)
    p.do("gripper", opening=0.0)
    p.step(1)


def grasp(p):
    pick(p)
    p.tip(0.40, 0.50)


def deliver(p):
    pick(p)
    p.tip(0.32, 0.50)
    p.go_to(-1.7, 1.0)
    p.go_to(0.0, 1.0)
    p.go_to(0.2, 1.75)
    p.go_to(1.2, 1.75)
    p.go_to(1.72, 1.5, 0.02)
    p.turn_to(0)
    p.tip(2.2 - p.sim.x, 0.30)
    p.tip(2.2 - p.sim.x, 0.235)
    p.do("gripper", opening=0.035)
    p.step(1)


PLAYS = {
    "first-impulse": first_impulse, "quarter-turn": quarter_turn, "sense-distance": sense_distance, "dock": dock,
    "name-the-joints": name_the_joints, "reach-a-point": reach_a_point, "grasp": grasp, "deliver": deliver,
}


@pytest.mark.parametrize("name", [e.id for e in EXERCISES])
def test_exercise_can_be_completed(sim, name):
    pilot = begin(sim, name)
    PLAYS[name](pilot)
    assert pilot.runner.complete, pilot.runner.view()
    assert pilot.events == ["step"] * (len(BY_ID[name].steps) - 1) + ["complete"]
    assert pilot.runner.contacts == 0


def test_doing_nothing_completes_nothing(world, robot):
    from synaptwin_gateway.backends.builtin import BuiltinBackend

    for exercise in EXERCISES:
        pilot = begin(BuiltinBackend(robot, world), exercise.id)
        pilot.step(3)
        assert pilot.runner.index == 0, exercise.id


def test_a_half_turn_the_wrong_way_does_not_count(sim):
    pilot = begin(sim, "quarter-turn")
    pilot.do("start")
    pilot.turn_to(-90 * DEG)
    pilot.step(0.5)
    assert pilot.runner.index == 0 and "left" in pilot.runner.message


def test_contacts_are_counted_and_explained(sim):
    pilot = begin(sim, "dock")
    pilot.do("start")
    pilot.turn_to(math.pi)
    for _ in range(200):
        pilot.drive(0.6, 0)
    assert pilot.runner.contacts == 1 and "Contact" in pilot.runner.message


def test_a_robot_without_power_says_what_to_do(sim):
    pilot = begin(sim, "dock")
    pilot.step()
    assert pilot.runner.message == "Press Start to power the motors."


def test_public_text_has_everything_the_page_needs():
    for e in EXERCISES:
        data = e.public()
        assert data["lesson"] and data["steps"]
        assert all(s["text"] and s["hint"] for s in data["steps"])
