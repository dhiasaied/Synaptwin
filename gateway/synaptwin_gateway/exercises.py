"""Guided exercises. Progress is judged here, on the server, from the robot's own state."""

from __future__ import annotations

import math
from collections.abc import Callable
from dataclasses import dataclass, field

from .robot import wrap

DEG = math.pi / 180


@dataclass
class Context:
    """What a check may look at besides the current state."""

    world: dict
    begin: dict  # state when the current step began
    first: dict  # state when the exercise began
    memory: dict = field(default_factory=dict)  # cleared for every step

    def held_for(self, condition: bool, now: float) -> float:
        """Seconds the condition has been true without a break."""
        if not condition:
            self.memory.pop("since", None)
            return 0.0
        return now - self.memory.setdefault("since", now)


# A check returns (done, progress from 0 to 1, feedback sentence).
Check = Callable[[dict, Context], tuple[bool, float, str]]


@dataclass(frozen=True)
class Step:
    text: str
    hint: str
    check: Check
    marker: dict | None = None  # drawn in the 3D lab


@dataclass(frozen=True)
class Exercise:
    id: str
    title: str
    skill: str
    lesson: str
    minutes: int
    steps: tuple[Step, ...]

    def public(self) -> dict:
        return {
            "id": self.id, "title": self.title, "skill": self.skill, "lesson": self.lesson, "minutes": self.minutes,
            "steps": [{"text": s.text, "hint": s.hint, "marker": s.marker} for s in self.steps],
        }


# ---------------------------------------------------------------- measurements
def front_range(state: dict) -> float:
    """Median of the five rays that point straight ahead."""
    r = state["lidar"]["ranges"]
    middle = len(r) // 2
    return sorted(r[middle - 2 : middle + 3])[2]


def still(state: dict) -> bool:
    return abs(state["velocity"]["linear"]) < 0.02 and abs(state["velocity"]["angular"]) < 0.05


def closeness(error: float, scale: float) -> float:
    return max(0.0, min(1.0, 1 - error / scale))


# ---------------------------------------------------------------- checks
def powered(on: bool) -> Check:
    def check(s, _):
        done = s["powered"] is on
        return done, float(done), "" if done else ("Motors are off." if on else "Motors are still on.")

    return check


def travelled(metres: float) -> Check:
    def check(s, c):
        a, b = s["pose"], c.begin["pose"]
        d = (a["x"] - b["x"]) * math.cos(b["yaw"]) + (a["y"] - b["y"]) * math.sin(b["yaw"])
        return d >= metres, max(0, min(1, d / metres)), f"{max(0, metres - d):.2f} m to go."

    return check


def turned(degrees: float, tolerance: float = 4) -> Check:
    def check(s, c):
        now = s["pose"]["yaw"] / DEG
        last = c.memory.setdefault("yaw", c.begin["pose"]["yaw"] / DEG)
        c.memory["total"] = c.memory.get("total", 0.0) + wrap((now - last) * DEG) / DEG
        c.memory["yaw"] = now
        error = degrees - c.memory["total"]
        side = "left" if error > 0 else "right"
        close = abs(error) <= tolerance
        note = "Good angle. Let the robot come to rest." if close else f"Turn {abs(error):.0f}° more to the {side}."
        return close and still(s), closeness(abs(error), abs(degrees)), note

    return check


def front_at(metres: float, tolerance: float, seconds: float = 1.0) -> Check:
    def check(s, c):
        r = front_range(s)
        error = r - metres
        good = abs(error) <= tolerance and still(s)
        done = c.held_for(good, s["t"]) >= seconds
        if good:
            note = "Hold still."
        elif abs(error) <= tolerance:
            note = "Right distance. Now stop."
        else:
            note = f"Front reading {r:.2f} m: move {'closer' if error > 0 else 'back'} by {abs(error):.2f} m."
        return done, closeness(abs(error), 2.0), note

    return check


def at_point(key: str, radius: float) -> Check:
    def check(s, c):
        p = next(p for p in c.world["pads"] if p["id"] == key)
        d = math.hypot(s["pose"]["x"] - p["x"], s["pose"]["y"] - p["y"])
        note = "On the pad. Stop here." if d <= radius else f"{d:.2f} m from the centre of the pad."
        return d <= radius and still(s), closeness(d, 4.0), note

    return check


def facing(degrees: float, tolerance: float) -> Check:
    def check(s, _):
        error = wrap(degrees * DEG - s["pose"]["yaw"]) / DEG
        note = f"{abs(error):.0f}° off. Turn {'left' if error > 0 else 'right'}." if abs(error) > tolerance else "Aligned. Stop here."
        return abs(error) <= tolerance and still(s), closeness(abs(error), 180), note

    return check


def joint_at(name: str, degrees: float, tolerance: float = 3) -> Check:
    def check(s, _):
        now = s["joints"][name] / DEG
        error = degrees - now
        return abs(error) <= tolerance, closeness(abs(error), 90), f"{name} is at {now:.0f}°, target {degrees:.0f}°."

    return check


def tool_at(reach: float, height: float, tolerance: float = 0.025) -> Check:
    """Tool tip position in the robot's own frame, straight ahead."""

    def check(s, c):
        p, t = s["pose"], s["tool"]
        dx, dy = t[0] - p["x"], t[1] - p["y"]
        ahead = dx * math.cos(p["yaw"]) + dy * math.sin(p["yaw"])
        side = -dx * math.sin(p["yaw"]) + dy * math.cos(p["yaw"])
        error = math.dist((ahead, side, t[2]), (reach, 0, height))
        note = f"Reach {ahead:.2f} of {reach:.2f} m, height {t[2]:.2f} of {height:.2f} m."
        return c.held_for(error <= tolerance, s["t"]) >= 0.4, closeness(error, 0.6), note

    return check


def tool_near_cube(distance: float) -> Check:
    def check(s, _):
        cube = s["cube"]["position"]
        d = math.dist(s["tool"], cube)
        open_enough = s["joints"]["gripper"] > 0.026
        if d <= distance and not open_enough:
            return False, 0.9, "Open the gripper before you approach."
        lift = cube[2] - s["tool"][2]
        flat = math.dist(s["tool"][:2], cube[:2])
        return d <= distance, closeness(d, 2.0), f"{flat:.2f} m away on the floor plan, {abs(lift):.2f} m {'below' if lift > 0 else 'above'} the cube."

    return check


def holding() -> Check:
    def check(s, _):
        held = s["cube"]["held"]
        return held, float(held), "" if held else "Close the gripper around the cube."

    return check


def lifted(height: float) -> Check:
    def check(s, _):
        if not s["cube"]["held"]:
            return False, 0.0, "The cube slipped. Pick it up again, or press Reset to put it back."
        z = s["cube"]["position"][2]
        return z >= height, closeness(height - z, 0.3), f"Cube at {z:.2f} m, lift it to {height:.2f} m."

    return check


def cube_over(stand_id: str) -> Check:
    def check(s, c):
        stand = next(o for o in c.world["stands"] if o["id"] == stand_id)
        x, y, z = s["cube"]["position"]
        if not s["cube"]["held"]:
            return False, 0.0, "The cube slipped. Pick it up again, or press Reset to put it back."
        d = math.hypot(x - stand["x"], y - stand["y"])
        ok = d <= 0.08 and z > stand["h"]
        return ok, closeness(d, 4.0), "Above the stand." if ok else f"Cube is {d:.2f} m from the stand."

    return check


def cube_resting_on(stand_id: str) -> Check:
    def check(s, c):
        stand = next(o for o in c.world["stands"] if o["id"] == stand_id)
        x, y, z = s["cube"]["position"]
        over = abs(x - stand["x"]) <= stand["sx"] / 2 and abs(y - stand["y"]) <= stand["sy"] / 2
        rest = abs(z - stand["h"] - c.world["cube"]["size"] / 2) < 0.015
        if s["cube"]["held"]:
            return False, 0.5, "Open the gripper to let go."
        if not over:
            return False, 0.0, "The cube missed the stand. Press Reset and try again."
        return rest, 1.0 if rest else 0.8, "Settling."

    return check


# ---------------------------------------------------------------- the course
EXERCISES: tuple[Exercise, ...] = (
    Exercise(
        "first-impulse", "First impulse", "Drive",
        "A robot only moves while it keeps receiving commands. Let go, and it stops on its own: this is called a dead man's switch.", 2,
        (
            Step("Press Start to power the motors.", "Start is in the control panel. Nothing moves until you ask.", powered(True)),
            Step("Drive one metre forward.", "Hold the up arrow on the pad, or W on a keyboard.", travelled(1.0)),
            Step("Press Stop to cut the power.", "Stop always works, whatever the robot is doing.", powered(False)),
        ),
    ),
    Exercise(
        "quarter-turn", "Quarter turn", "Drive",
        "SYN-1 has two driven wheels. Turning them in opposite directions rotates the robot on the spot. Left turns are positive angles.", 3,
        (
            Step("Turn 90° to the left on the spot.", "Hold the left arrow, and let go a little early: the robot needs time to slow down.", turned(90)),
            Step("Turn back 90° to the right.", "Lower the speed slider if you overshoot.", turned(-90)),
        ),
    ),
    Exercise(
        "sense-distance", "Sense the distance", "Sensors",
        "The lidar measures distance with light, 136 rays over 270°. The number that matters here is the one straight ahead.", 3,
        (
            Step("Stop with exactly 0.50 m of free space in front of the lidar.", "Watch the Front value in the sensor panel, not the 3D view.", front_at(0.5, 0.05)),
            Step("Back away until the front reading is 1.00 m.", "Drive backwards in short taps.", front_at(1.0, 0.05)),
        ),
    ),
    Exercise(
        "dock", "Dock on the pad", "Navigation",
        "Good docking means the right place and the right heading. Plan the path around the crates before you move.", 5,
        (
            Step("Drive to the blue pad and stop on it.", "The top camera shows the whole route.", at_point("dock", 0.1), {"kind": "pad", "id": "dock"}),
            Step("Turn to face the west wall, back towards the start.", "West is a heading of 180°.", facing(180, 6), {"kind": "pad", "id": "dock"}),
        ),
    ),
    Exercise(
        "name-the-joints", "Name the joints", "Arm",
        "An arm is a chain. Each joint carries every joint after it, so moving the shoulder moves everything.", 4,
        (
            Step("Set the shoulder to 40°.", "Zero means straight up. Positive angles lean forward.", joint_at("shoulder", 40)),
            Step("Set the elbow to 60°.", "Watch how the forearm keeps its angle to the upper arm.", joint_at("elbow", 60)),
            Step("Set the wrist to 30°.", "The three angles add up: 40 + 60 + 30 = 130° from vertical.", joint_at("wrist", 30)),
        ),
    ),
    Exercise(
        "reach-a-point", "Reach a point", "Kinematics",
        "Forward kinematics turns joint angles into a position. Working backwards, from a position to angles, is inverse kinematics.", 5,
        (
            Step("Put the tool tip on the marker: 0.45 m ahead, 0.30 m high.", "Use the joints, or the tip pad, which solves the angles for you.", tool_at(0.45, 0.30), {"kind": "tool", "x": 0.45, "z": 0.30}),
            Step("Now 0.30 m ahead and 0.60 m high.", "Many joint combinations reach the same point.", tool_at(0.30, 0.60), {"kind": "tool", "x": 0.30, "z": 0.60}),
        ),
    ),
    Exercise(
        "grasp", "Grasp the cube", "Manipulation",
        "Approach with the gripper open, line up, then close. Rushing the last centimetres is how robots knock things over.", 7,
        (
            Step("Bring the open gripper around the blue cube.", "Park about 0.45 m in front of the stand, facing it, then use the tip pad.", tool_near_cube(0.035), {"kind": "cube"}),
            Step("Close the gripper.", "It stops by itself when it touches the cube.", holding(), {"kind": "cube"}),
            Step("Lift the cube to 0.45 m.", "Move the tip up.", lifted(0.45), {"kind": "cube"}),
        ),
    ),
    Exercise(
        "deliver", "Deliver the cube", "Full task",
        "Everything at once: drive, sense, reach and release. This is the core of most warehouse robots.", 9,
        (
            Step("Pick up the blue cube.", "If it fell on the floor, Reset puts it back on its stand.", holding(), {"kind": "cube"}),
            Step("Carry it over the stand in the far corner.", "Keep the arm folded while you drive.", cube_over("drop_stand"), {"kind": "stand", "id": "drop_stand"}),
            Step("Open the gripper and leave the cube on the stand.", "Lower it first, so that it does not bounce.", cube_resting_on("drop_stand"), {"kind": "stand", "id": "drop_stand"}),
        ),
    ),
)
BY_ID = {e.id: e for e in EXERCISES}


class Runner:
    """One attempt at one exercise."""

    def __init__(self, exercise: Exercise, world: dict, state: dict) -> None:
        self.exercise, self.index, self.contacts = exercise, 0, 0
        self.elapsed = 0.0
        self.last_t = state["t"]
        self.touching = False
        self.context = Context(world, begin=state, first=state)
        self.progress, self.message = 0.0, ""

    @property
    def complete(self) -> bool:
        return self.index >= len(self.exercise.steps)

    def update(self, state: dict) -> str | None:
        """Judge one state. Returns 'step', 'complete' or None."""
        if self.complete:
            return None
        self.elapsed += max(0.0, min(1.0, state["t"] - self.last_t))  # survives a clock reset
        self.last_t = state["t"]
        if state["contact"] and not self.touching:
            self.contacts += 1
        self.touching = state["contact"]
        done, self.progress, self.message = self.exercise.steps[self.index].check(state, self.context)
        if not done and not state["powered"]:
            self.message = "Press Start to power the motors."
        elif self.touching and not done:
            self.message = "Contact! Back away before you continue."
        if not done:
            return None
        self.index += 1
        self.progress, self.message = 0.0, ""
        self.context = Context(self.context.world, begin=state, first=self.context.first)
        return "complete" if self.complete else "step"

    def view(self) -> dict:
        return {
            "id": self.exercise.id, "step": self.index, "progress": round(self.progress, 3), "message": self.message,
            "elapsed": round(self.elapsed, 1), "contacts": self.contacts, "complete": self.complete,
        }
