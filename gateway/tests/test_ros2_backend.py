"""The ROS 2 backend without ROS: process handling with a stand-in worker, and the real
worker's message handling with stand-in ROS modules. Gazebo itself is not covered here."""

import asyncio
import importlib
import json
import subprocess
import sys
import types
import xml.etree.ElementTree as ET
from types import SimpleNamespace as NS

import pytest

from synaptwin_gateway.backends.ros2 import Ros2Backend
from synaptwin_gateway.settings import ROOT, Settings

ECHO = """
import json, os, sys
print("noise from a ROS tool", flush=True)
state = {"powered": False, "domain": os.environ["ROS_DOMAIN_ID"], "partition": os.environ["GZ_PARTITION"]}
print(json.dumps({"state": state}), flush=True)
for line in sys.stdin:
    state["powered"] = json.loads(line)["type"] == "start"
    print(json.dumps({"state": state}), flush=True)
"""


async def wait_for(condition):
    for _ in range(400):
        if condition():
            return
        await asyncio.sleep(0.01)
    raise AssertionError("condition never met")


def test_worker_process_protocol_and_isolation():
    async def scenario():
        settings = Settings(_env_file=None, backend="ros2")
        backends = [Ros2Backend(settings, n, f"s{n}", [sys.executable, "-c", ECHO]) for n in (0, 1)]
        for b in backends:
            await b.open()
        await wait_for(lambda: all(b.snapshot() for b in backends))
        assert {b.snapshot()["domain"] for b in backends} == {"20", "21"}
        assert {b.snapshot()["partition"] for b in backends} == {"synaptwin_s0", "synaptwin_s1"}
        backends[0].send({"type": "start"})
        await wait_for(lambda: backends[0].snapshot()["powered"])
        assert backends[1].snapshot()["powered"] is False
        for b in backends:
            await b.close()
        assert all(b.process.returncode == 0 and b.snapshot() is None for b in backends)

    asyncio.run(scenario())


class FakeNode:
    def __init__(self, name):
        self.sent = {}

    def create_publisher(self, kind, topic, depth):
        self.sent[topic] = []
        return NS(publish=self.sent[topic].append)

    def create_subscription(self, kind, topic, callback, qos):
        setattr(self, "topic_" + topic, callback)


def vector():
    return NS(x=0.0, y=0.0, z=0.0)


@pytest.fixture
def bridge(monkeypatch):
    settings = Settings(_env_file=None)
    names = {
        "rclpy": {}, "rclpy.node": {"Node": FakeNode}, "rclpy.qos": {"qos_profile_sensor_data": None},
        "geometry_msgs": {}, "geometry_msgs.msg": {"Twist": lambda: NS(linear=vector(), angular=vector())},
        "nav_msgs": {}, "nav_msgs.msg": {"Odometry": object},
        "sensor_msgs": {}, "sensor_msgs.msg": {"Imu": object, "JointState": object, "LaserScan": object},
        "std_msgs": {}, "std_msgs.msg": {"Float64": lambda data: NS(data=data)},
    }
    for name, values in names.items():
        module = types.ModuleType(name)
        module.__dict__.update(values)
        monkeypatch.setitem(sys.modules, name, module)
    monkeypatch.setenv("SYNAPTWIN_DESCRIPTION_DIR", str(settings.description_dir))
    monkeypatch.setenv("SYNAPTWIN_WORLD_FILE", str(settings.world_file))
    worker = importlib.import_module("synaptwin_gateway.ros_worker")
    yield worker.Bridge()
    sys.modules.pop("synaptwin_gateway.ros_worker")


def feed(bridge, x=-2.2, y=-1.4):
    def odometry(px, py, pz):
        pose = NS(position=NS(x=px, y=py, z=pz), orientation=NS(x=0.0, y=0.0, z=0.0, w=1.0))
        return NS(header=NS(stamp=NS(sec=3, nanosec=500_000_000)), pose=NS(pose=pose), twist=NS(twist=NS(linear=vector(), angular=vector())))

    bridge.topic_pose_truth(odometry(x, y, 0.0))
    bridge.topic_cube_truth(odometry(-1.2, 1.6, 0.285))
    bridge.topic_joint_states(NS(name=["shoulder", "elbow", "wrist", "base_yaw", "finger_left_joint", "finger_right_joint"], position=[0.1, 0.2, 0.3, 0.0, 0.03, 0.03]))
    bridge.topic_scan(NS(angle_min=-2.35, angle_increment=0.035, range_max=8.0, ranges=[1.0, float("inf")]))
    bridge.topic_imu(NS(angular_velocity=vector(), linear_acceleration=vector()))


def test_ros_state_has_the_same_shape_as_the_builtin_one(bridge, sim):
    assert bridge.state() is None
    feed(bridge)
    state, reference = bridge.state(), sim.snapshot()
    assert state.keys() == reference.keys()
    for key in ("pose", "velocity", "joints", "lidar", "imu", "cube"):
        assert state[key].keys() == reference[key].keys(), key
    assert state["lidar"]["ranges"] == [1.0, 8.0]  # infinity is not valid JSON
    json.dumps(state, allow_nan=False)
    assert not state["contact"] and not state["cube"]["held"]


def test_ros_commands_and_dead_mans_switch(bridge):
    feed(bridge)
    bridge.apply({"type": "drive", "linear": 0.3, "angular": 0})
    bridge.publish_twist()
    assert bridge.sent["cmd_vel"][-1].linear.x == 0  # motors off
    bridge.apply({"type": "start"})
    bridge.apply({"type": "drive", "linear": 0.3, "angular": 0})
    bridge.publish_twist()
    assert bridge.sent["cmd_vel"][-1].linear.x == 0.3
    bridge.drive_until = 0
    bridge.publish_twist()
    assert bridge.sent["cmd_vel"][-1].linear.x == 0
    bridge.apply({"type": "gripper", "opening": 0.01})
    assert bridge.sent["arm/finger_left"][-1].data == bridge.sent["arm/finger_right"][-1].data == 0.01
    bridge.apply({"type": "stop"})
    assert bridge.sent["arm/elbow"][-1].data == 0.2 and not bridge.powered


def test_worker_needs_no_gateway_packages():
    """The ROS Python has rclpy but not FastAPI or pydantic."""
    code = '''
import sys, types
for name in ("pydantic", "pydantic_settings", "fastapi", "starlette", "argon2"):
    sys.modules[name] = None
class Any(types.ModuleType):
    def __getattr__(self, key): return type(key, (), {})
for name in ("rclpy", "rclpy.node", "rclpy.qos", *(p + s for p in ("geometry_msgs", "nav_msgs", "sensor_msgs", "std_msgs") for s in ("", ".msg"))):
    sys.modules[name] = Any(name)
import synaptwin_gateway.ros_worker
'''
    subprocess.run([sys.executable, "-c", code], cwd=ROOT / "gateway", check=True)


def test_bridge_topics_match_worker_and_urdf(bridge):
    text = (ROOT / "ros2_ws/src/synaptwin_sim/config/bridge.yaml").read_text()
    bridged = {line.split("gz_topic_name: /")[1].split(",")[0] for line in text.splitlines() if "gz_topic_name" in line}
    subscribed = {n.removeprefix("topic_") for n in vars(bridge) if n.startswith("topic_")}
    assert set(bridge.sent) | subscribed | {"clock"} == bridged
    files = ("synaptwin_description/urdf/syn1.urdf", "synaptwin_sim/worlds/synaptwin_lab.sdf")
    tags = {"topic", "odom_topic"}
    simulated = {e.text for f in files for e in ET.parse(ROOT / "ros2_ws/src" / f).iter() if e.tag in tags}
    assert bridged - {"clock"} <= simulated
