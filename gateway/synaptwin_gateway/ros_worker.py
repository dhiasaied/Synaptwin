"""ROS 2 side of one learner session. Runs in its own process, with the ROS Python.

It runs outside the gateway's virtual environment, so it may import only ROS packages, the
standard library, and the two dependency-free modules robot.py and world.py.

stdin:  one JSON command per line, already validated by the gateway
stdout: {"state": {...}} at 20 Hz, or {"state": null} while Gazebo starts

The simulator is reached only through standard ROS topics, so SYNAPTWIN_ROS_LAUNCH can
point to another simulator, such as Isaac Sim, that offers the same topics.
"""

from __future__ import annotations

import json
import math
import os
import queue
import shlex
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

import rclpy
from geometry_msgs.msg import Twist
from nav_msgs.msg import Odometry
from rclpy.node import Node
from rclpy.qos import qos_profile_sensor_data
from sensor_msgs.msg import Imu, JointState, LaserScan
from std_msgs.msg import Float64

from .robot import ARM_JOINTS, HOME, RobotModel
from .world import World

FINGERS = ("finger_left", "finger_right")


def yaw_of(q) -> float:
    return math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z))


class Simulator:
    """The launch process. A reset restarts it: slower than a world reset, always clean."""

    def __init__(self, command: str) -> None:
        self.command = shlex.split(command)
        self.process: subprocess.Popen | None = None

    def start(self) -> None:
        # stdout belongs to the JSON protocol, so ROS logs go to stderr.
        self.process = subprocess.Popen(self.command, stdin=subprocess.DEVNULL, stdout=sys.stderr, start_new_session=True)

    def stop(self) -> None:
        if not self.process or self.process.poll() is not None:
            return
        for sig, patience in ((signal.SIGINT, 6), (signal.SIGKILL, 2)):
            os.killpg(self.process.pid, sig)
            try:
                self.process.wait(patience)
                return
            except subprocess.TimeoutExpired:
                continue


class Bridge(Node):
    def __init__(self) -> None:
        super().__init__("synaptwin_bridge")
        self.robot = RobotModel.from_urdf(Path(os.environ["SYNAPTWIN_DESCRIPTION_DIR"]) / "urdf/syn1.urdf")
        self.world = World.load(Path(os.environ["SYNAPTWIN_WORLD_FILE"]))
        self.deadman = float(os.environ.get("SYNAPTWIN_DEADMAN_SECONDS", "0.4"))
        self.drive = self.create_publisher(Twist, "cmd_vel", 10)
        self.arm = {n: self.create_publisher(Float64, f"arm/{n}", 10) for n in ARM_JOINTS + FINGERS}
        self.create_subscription(Odometry, "pose_truth", self.on_odometry, qos_profile_sensor_data)
        self.create_subscription(Odometry, "cube_truth", self.on_cube, qos_profile_sensor_data)
        self.create_subscription(JointState, "joint_states", self.on_joints, qos_profile_sensor_data)
        self.create_subscription(LaserScan, "scan", self.on_scan, qos_profile_sensor_data)
        self.create_subscription(Imu, "imu", self.on_imu, qos_profile_sensor_data)
        self.forget()

    def forget(self) -> None:
        self.powered = False
        self.twist = (0.0, 0.0)
        self.drive_until = 0.0
        self.odometry = self.joints = self.scan = self.imu = self.cube = None

    # -------------------------------------------------------- subscriptions
    def on_odometry(self, m: Odometry) -> None:
        self.odometry = m

    def on_cube(self, m: Odometry) -> None:
        self.cube = m

    def on_joints(self, m: JointState) -> None:
        self.joints = dict(zip(m.name, m.position))

    def on_scan(self, m: LaserScan) -> None:
        self.scan = m

    def on_imu(self, m: Imu) -> None:
        self.imu = m

    # -------------------------------------------------------- commands
    def apply(self, command: dict) -> None:
        kind = command["type"]
        if kind == "start":
            self.powered = True
        elif kind == "stop":
            self.powered = False
            self.twist = (0.0, 0.0)
            self.publish_twist()
            if self.joints:  # hold the arm where it is
                self.move_arm({n: self.joints[n] for n in ARM_JOINTS if n in self.joints})
        elif not self.powered:
            return
        elif kind == "drive":
            self.twist = (command["linear"], command["angular"])
            self.drive_until = time.monotonic() + self.deadman
        elif kind == "joints":
            self.move_arm(command["positions"])
        elif kind == "gripper":
            self.move_arm(dict.fromkeys(FINGERS, command["opening"]))

    def move_arm(self, positions: dict) -> None:
        for name, value in positions.items():
            self.arm[name].publish(Float64(data=float(value)))

    def publish_twist(self) -> None:
        # Second dead man's switch, next to the robot: it still works if the gateway hangs.
        if time.monotonic() > self.drive_until:
            self.twist = (0.0, 0.0)
        message = Twist()
        message.linear.x, message.angular.z = self.twist
        self.drive.publish(message)

    # -------------------------------------------------------- state
    def state(self) -> dict | None:
        if None in (self.odometry, self.joints, self.scan, self.imu, self.cube):
            return None
        pose, twist = self.odometry.pose.pose, self.odometry.twist.twist
        x, y, yaw = pose.position.x, pose.position.y, yaw_of(pose.orientation)
        q = {n: self.joints.get(n, HOME[n]) for n in ARM_JOINTS}
        grip = (self.joints.get("finger_left_joint", 0.0) + self.joints.get("finger_right_joint", 0.0)) / 2
        tool = self.robot.tool_in_world(q, x, y, yaw)
        cube = self.cube.pose.pose
        at = [cube.position.x, cube.position.y, cube.position.z]
        half = self.world.cube["size"] / 2
        lifted = at[2] > self.world.support_under(at[0], at[1]) + half + 0.01
        far = self.scan.range_max
        stamp = self.odometry.header.stamp
        return {
            "t": stamp.sec + stamp.nanosec / 1e9,
            "powered": self.powered,
            "pose": {"x": x, "y": y, "yaw": yaw},
            "velocity": {"linear": twist.linear.x, "angular": twist.angular.z},
            "joints": q | {"gripper": grip},
            "tool": list(tool),
            "lidar": {
                "start": self.scan.angle_min, "step": self.scan.angle_increment, "max": far,
                "ranges": [round(r, 3) if math.isfinite(r) else far for r in self.scan.ranges],
            },
            "imu": {"gyro_z": self.imu.angular_velocity.z, "accel_x": self.imu.linear_acceleration.x},
            "cube": {"position": at, "yaw": yaw_of(cube.orientation), "held": lifted and math.dist(at, tool) < 0.05 and grip < half + 0.006},
            # Geometric contact check against the shared lab map.
            "contact": self.world.clearance(x, y) < self.robot.radius,
        }


def main() -> None:
    commands: queue.Queue = queue.Queue()

    def listen() -> None:
        for line in sys.stdin:
            commands.put(json.loads(line))
        commands.put(None)

    threading.Thread(target=listen, daemon=True).start()
    rclpy.init()
    bridge = Bridge()
    simulator = Simulator(os.environ["SYNAPTWIN_ROS_LAUNCH"])
    simulator.start()
    next_frame = 0.0
    try:
        while True:
            while not commands.empty():
                command = commands.get()
                if command is None:
                    return
                if command["type"] == "reset":
                    bridge.forget()
                    print(json.dumps({"state": None}), flush=True)
                    simulator.stop()
                    simulator.start()
                else:
                    bridge.apply(command)
            rclpy.spin_once(bridge, timeout_sec=0.01)
            if time.monotonic() >= next_frame:
                next_frame = time.monotonic() + 0.05
                bridge.publish_twist()
                print(json.dumps({"state": bridge.state()}), flush=True)
    finally:
        simulator.stop()
        bridge.destroy_node()
        rclpy.try_shutdown()


if __name__ == "__main__":
    main()
