import importlib.util
import math
import struct
import xml.etree.ElementTree as ET

import pytest

from synaptwin_gateway.robot import wrap
from synaptwin_gateway.settings import ROOT, Settings

SETTINGS = Settings(_env_file=None)


def test_forward_kinematics_of_simple_poses(robot):
    a, b, c = robot.lengths
    up = {"base_yaw": 0, "shoulder": 0, "elbow": 0, "wrist": 0}
    assert robot.tool_in_base(up) == pytest.approx((robot.mount[0], 0, robot.mount[1] + a + b + c))
    left = up | {"shoulder": math.pi / 2, "base_yaw": math.pi / 2}
    assert robot.tool_in_base(left) == pytest.approx((robot.mount[0], a + b + c, robot.mount[1]))


def test_every_mesh_in_the_urdf_exists_and_is_valid():
    root = ET.parse(SETTINGS.description_dir / "urdf/syn1.urdf").getroot()
    names = {m.get("filename") for m in root.iter("mesh")}
    assert names
    for name in names:
        path = SETTINGS.description_dir.parent / name.removeprefix("package://")
        data = path.read_bytes()
        assert len(data) == 84 + 50 * struct.unpack("<I", data[80:84])[0]


def test_gazebo_world_matches_the_shared_lab_map(world):
    spec = importlib.util.spec_from_file_location("build_assets", ROOT / "tools/build_assets.py")
    tool = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tool)
    assert (tool.SIM / "worlds/synaptwin_lab.sdf").read_text(encoding="utf-8") == tool.world_sdf(world.data)


def test_urdf_speed_caps_match_the_gateway():
    root = ET.parse(SETTINGS.description_dir / "urdf/syn1.urdf").getroot()
    drive = next(p for p in root.iter("plugin") if p.get("name").endswith("DiffDrive"))
    assert float(drive.find("max_linear_velocity").text) == SETTINGS.max_linear
    assert float(drive.find("max_angular_velocity").text) == SETTINGS.max_angular


def test_rays_hit_walls_boxes_and_cylinders(world):
    assert world.ray(-2.2, -1.4, math.pi, 0.2) == pytest.approx(0.8)
    assert world.ray(-2.2, -0.1, 0, 0.2) == pytest.approx(-0.85 + 2.2)
    assert world.ray(0.9, 2.0, -math.pi / 2, 0.2) == pytest.approx(1.1)


def test_low_objects_are_invisible_to_a_high_ray(world):
    assert world.ray(-2.2, 1.6, 0, 0.2) == pytest.approx(0.92)
    assert world.ray(-2.2, 1.6, 0, 0.5) == pytest.approx(5.2)


def test_spawn_is_free_and_clearance_is_negative_inside(world, robot):
    assert world.clearance(world.spawn["x"], world.spawn["y"]) > robot.radius
    assert world.clearance(-0.6, -0.1) < 0


def test_wrap():
    assert wrap(3 * math.pi) == pytest.approx(math.pi)
    assert wrap(-math.pi / 2) == pytest.approx(-math.pi / 2)
