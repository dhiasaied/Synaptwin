"""Facts about SYN-1, read from its URDF. Standard library only: the ROS worker imports it too."""

from __future__ import annotations

import math
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

ARM_JOINTS = ("base_yaw", "shoulder", "elbow", "wrist")
HOME = {"base_yaw": 0.0, "shoulder": -0.45, "elbow": 2.2, "wrist": 0.9}


@dataclass(frozen=True)
class JointLimit:
    lower: float
    upper: float
    velocity: float


@dataclass(frozen=True)
class RobotModel:
    limits: dict[str, JointLimit]
    gripper: JointLimit
    mount: tuple[float, float]  # x of the yaw axis, z of the shoulder axis
    lengths: tuple[float, float, float]  # upper arm, forearm, wrist to tool tip
    lidar: tuple[float, float]  # x and z of the scan plane, base frame
    radius: float = 0.235  # footprint used for contact checks

    @classmethod
    def from_urdf(cls, path: Path) -> "RobotModel":
        joints = {j.get("name"): j for j in ET.parse(path).getroot().findall("joint")}

        def origin(name: str) -> list[float]:
            node = joints[name].find("origin")
            return [float(v) for v in (node.get("xyz") or "0 0 0").split()]

        def limit(name: str) -> JointLimit:
            node = joints[name].find("limit")
            return JointLimit(float(node.get("lower")), float(node.get("upper")), float(node.get("velocity")))

        yaw, shoulder, lidar = origin("base_yaw"), origin("shoulder"), origin("lidar_joint")
        return cls(
            limits={name: limit(name) for name in ARM_JOINTS},
            gripper=limit("finger_left_joint"),
            mount=(yaw[0], yaw[2] + shoulder[2]),
            lengths=(origin("elbow")[2], origin("wrist")[2], origin("tool_joint")[2]),
            lidar=(lidar[0], lidar[2]),
        )

    def tool_in_base(self, q: dict[str, float]) -> tuple[float, float, float]:
        """Forward kinematics: tool tip in the robot's base frame."""
        reach, height, pitch = 0.0, self.mount[1], 0.0
        for length, joint in zip(self.lengths, ("shoulder", "elbow", "wrist")):
            pitch += q[joint]
            reach += length * math.sin(pitch)
            height += length * math.cos(pitch)
        return self.mount[0] + reach * math.cos(q["base_yaw"]), reach * math.sin(q["base_yaw"]), height

    def tool_in_world(self, q: dict[str, float], x: float, y: float, yaw: float) -> tuple[float, float, float]:
        tx, ty, tz = self.tool_in_base(q)
        return x + tx * math.cos(yaw) - ty * math.sin(yaw), y + tx * math.sin(yaw) + ty * math.cos(yaw), tz


def wrap(angle: float) -> float:
    """Angle in (-pi, pi]."""
    return -((math.pi - angle) % (2 * math.pi) - math.pi)
