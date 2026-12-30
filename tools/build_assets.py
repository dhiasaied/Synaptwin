"""Build the SYN-1 meshes and the Gazebo world from code.

    python tools/build_assets.py

Writes binary STL files (metres, link frames) and synaptwin_lab.sdf.
Only the standard library is needed, so the output is reproducible anywhere.
"""

from __future__ import annotations

import json
import math
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MESHES = ROOT / "ros2_ws/src/synaptwin_description/meshes"
SIM = ROOT / "ros2_ws/src/synaptwin_sim"

Tri = tuple  # three (x, y, z) points


# ---------------------------------------------------------------- outlines
def rounded_rect(w: float, d: float, r: float, seg: int = 10):
    """Counter-clockwise rounded rectangle, returned as a function of inset."""

    def ring(inset: float):
        hw, hd, rr = w / 2 - inset, d / 2 - inset, max(r - inset, 0.0005)
        pts = []
        for cx, cy, a0 in ((hw - rr, hd - rr, 0), (-hw + rr, hd - rr, 90), (-hw + rr, -hd + rr, 180), (hw - rr, -hd + rr, 270)):
            for i in range(seg + 1):
                a = math.radians(a0 + 90 * i / seg)
                pts.append((cx + rr * math.cos(a), cy + rr * math.sin(a)))
        return pts

    return ring


def capsule(length: float, r0: float, r1: float, seg: int = 20):
    """Hull of two circles: r0 at the origin and r1 at +length on the second axis."""

    def ring(inset: float):
        a, b = r0 - inset, r1 - inset
        lean = math.asin((a - b) / length)
        pts = []
        for i in range(seg + 1):
            t = lean + (math.pi - 2 * lean) * i / seg
            pts.append((b * math.cos(t), length + b * math.sin(t)))
        for i in range(seg + 1):
            t = math.pi - lean + (math.pi + 2 * lean) * i / seg
            pts.append((a * math.cos(t), a * math.sin(t)))
        return pts

    return ring


# ---------------------------------------------------------------- solids
def loft(ring, stations):
    """Stack rings of the same outline. stations: (inset, height) from bottom to top."""
    rings = [[(x, y, h) for x, y in ring(inset)] for inset, h in stations]
    tris: list[Tri] = []
    n = len(rings[0])
    for lower, upper in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            tris += [(lower[i], lower[j], upper[j]), (lower[i], upper[j], upper[i])]
    for cap, flip in ((rings[0], True), (rings[-1], False)):
        c = tuple(sum(p[k] for p in cap) / n for k in range(3))
        for i in range(n):
            a, b = cap[i], cap[(i + 1) % n]
            tris.append((c, b, a) if flip else (c, a, b))
    return tris


def bevelled(ring, z0: float, z1: float, bevel: float, steps: int = 4):
    lo = [(bevel * (1 - math.sin(math.pi / 2 * i / steps)), z0 + bevel * (1 - math.cos(math.pi / 2 * i / steps))) for i in range(steps + 1)]
    hi = [(inset, z1 - (z - z0)) for inset, z in reversed(lo)]
    return loft(ring, lo + hi)


def lathe(profile, seg: int = 48):
    """Revolve (radius, z) points, listed bottom to top on the outside, around z."""
    tris: list[Tri] = []
    for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
        for i in range(seg):
            a, b = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
            p = [(r * math.cos(t), r * math.sin(t), z) for r, z, t in ((r0, z0, a), (r0, z0, b), (r1, z1, b), (r1, z1, a))]
            if r0 > 1e-9:
                tris.append((p[0], p[1], p[2]))
            if r1 > 1e-9:
                tris.append((p[0], p[2], p[3]))
    return tris


def move(tris, x=0.0, y=0.0, z=0.0):
    return [tuple((p[0] + x, p[1] + y, p[2] + z) for p in t) for t in tris]


def z_to_y(tris):
    """Rotate so that the build axis z becomes y and the outline's y becomes z."""
    return [tuple((p[0], p[2], p[1]) for p in (t[0], t[2], t[1])) for t in tris]


def disc(r: float, y0: float, y1: float, bevel: float = 0.003):
    """Cylinder along y with bevelled edges."""
    return z_to_y(lathe([(0, y0), (r - bevel, y0), (r, y0 + bevel), (r, y1 - bevel), (r - bevel, y1), (0, y1)]))


def plate(length, r0, r1, y0, y1, bevel=0.004):
    """Link plate in the xz plane, extruded along y."""
    return z_to_y(bevelled(capsule(length, r0, r1), y0, y1, bevel))


# ---------------------------------------------------------------- robot parts
def parts() -> dict[str, list[Tri]]:
    body = rounded_rect(0.44, 0.32, 0.09, 14)
    wheel_ring = [(0.05, -0.020), (0.074, -0.020), (0.079, -0.015), (0.08, -0.008)]
    treads = [(0.08, -0.002), (0.0775, -0.001), (0.0775, 0.001), (0.08, 0.002)]
    tyre = wheel_ring + treads + [(r, -z) for r, z in reversed(wheel_ring)] + [(0.05, -0.020)]
    return {
        "chassis": loft(body, [(0.03, 0.078), (0.0, 0.092), (0.0, 0.128), (0.004, 0.142), (0.012, 0.153), (0.024, 0.161), (0.04, 0.165)]),
        "skirt": loft(rounded_rect(0.40, 0.29, 0.075, 14), [(0.02, 0.045), (0.0, 0.055), (0.0, 0.092), (0.01, 0.094)]),
        "bumper": move(bevelled(rounded_rect(0.03, 0.17, 0.014), 0.098, 0.116, 0.004), x=0.211),
        "arm_mount": move(lathe([(0, 0.158), (0.082, 0.158), (0.082, 0.170), (0.076, 0.177), (0.066, 0.180), (0.062, 0.186), (0.062, 0.217), (0, 0.217)], 64), x=-0.05),
        "tyre": z_to_y(lathe(tyre, 56)),
        "hub": disc(0.051, -0.014, 0.014, 0.004) + disc(0.018, -0.022, 0.022, 0.004),
        "lidar": lathe([(0, -0.040), (0.042, -0.040), (0.042, -0.018), (0.036, -0.014), (0.036, 0.012), (0, 0.012)]),
        "lidar_cap": lathe([(0, 0.012), (0.041, 0.012), (0.042, 0.015), (0.040, 0.021), (0.034, 0.024), (0, 0.025)]),
        "turret": lathe([(0, 0), (0.058, 0), (0.062, 0.004), (0.062, 0.020), (0.056, 0.027), (0, 0.028)], 64)
        + move(plate(0.058, 0.040, 0.038, 0.034, 0.052), z=0.022)
        + move(plate(0.058, 0.040, 0.038, -0.052, -0.034), z=0.022),
        "turret_caps": move(disc(0.024, 0.050, 0.058) + disc(0.024, -0.058, -0.050), z=0.08),
        "upper_arm": plate(0.28, 0.040, 0.032, -0.030, 0.030, 0.008),
        "upper_arm_core": disc(0.026, -0.036, 0.036) + move(disc(0.020, -0.034, 0.034), z=0.28)
        + move(plate(0.13, 0.013, 0.011, -0.0325, 0.0325, 0.002), z=0.08),
        "forearm": plate(0.24, 0.034, 0.026, 0.034, 0.047, 0.003) + plate(0.24, 0.034, 0.026, -0.047, -0.034, 0.003)
        + move(disc(0.014, -0.036, 0.036), z=0.12),
        "forearm_caps": disc(0.020, 0.045, 0.052) + disc(0.020, -0.052, -0.045)
        + move(disc(0.015, 0.045, 0.052) + disc(0.015, -0.052, -0.045), z=0.24),
        "wrist": plate(0.045, 0.028, 0.024, -0.028, 0.028, 0.005),
        "palm": move(bevelled(rounded_rect(0.046, 0.104, 0.012), 0.050, 0.074, 0.004), z=0.0) + disc(0.017, -0.034, 0.034),
        "finger": move(bevelled(rounded_rect(0.030, 0.014, 0.004), 0.0, 0.070, 0.003), y=0.007),
    }


def write_stl(path: Path, tris) -> None:
    out = bytearray(b"SYN-1 mesh, generated by tools/build_assets.py".ljust(80, b" "))
    faces = []
    for a, b, c in tris:
        u, v = [b[i] - a[i] for i in range(3)], [c[i] - a[i] for i in range(3)]
        n = (u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0])
        size = math.sqrt(sum(k * k for k in n))
        if size < 1e-13:
            continue  # zero-area sliver
        faces.append(struct.pack("<12fH", *(k / size for k in n), *a, *b, *c, 0))
    out += struct.pack("<I", len(faces)) + b"".join(faces)
    path.write_bytes(out)


# ---------------------------------------------------------------- Gazebo world
def static_model(name: str, x: float, y: float, h: float, geometry: str, rgb: str) -> str:
    return f"""    <model name="{name}">
      <static>true</static>
      <pose>{x} {y} {h / 2:g} 0 0 0</pose>
      <link name="link">
        <collision name="collision"><geometry>{geometry}</geometry></collision>
        <visual name="visual"><geometry>{geometry}</geometry><material><ambient>{rgb} 1</ambient><diffuse>{rgb} 1</diffuse></material></visual>
      </link>
    </model>
"""


def world_sdf(world: dict) -> str:
    def box(sx, sy, h):
        return f"<box><size>{sx:g} {sy:g} {h:g}</size></box>"

    room = world["room"]
    w, d, h, t = room["width"], room["depth"], room["wall_height"], room["wall_thickness"]
    models = ""
    for name, x, y, sx, sy in (
        ("wall_east", w / 2 + t / 2, 0, t, d + 2 * t), ("wall_west", -w / 2 - t / 2, 0, t, d + 2 * t),
        ("wall_north", 0, d / 2 + t / 2, w, t), ("wall_south", 0, -d / 2 - t / 2, w, t),
    ):
        models += static_model(name, x, y, h, box(sx, sy, h), "0.85 0.89 0.9")
    for o in world["obstacles"] + world["stands"]:
        geo = box(o["sx"], o["sy"], o["h"]) if o["shape"] == "box" else f"<cylinder><radius>{o['r']:g}</radius><length>{o['h']:g}</length></cylinder>"
        models += static_model(o["id"], o["x"], o["y"], o["h"], geo, "0.72 0.78 0.8")
    c = world["cube"]
    inertia = c["mass"] * c["size"] ** 2 / 6
    size = box(c["size"], c["size"], c["size"])
    return f"""<?xml version="1.0"?>
<!-- Generated by tools/build_assets.py from config/world.json. Do not edit by hand. -->
<sdf version="1.10">
  <world name="{world['name']}">
    <physics name="1ms" type="ignored"><max_step_size>0.001</max_step_size><real_time_factor>1.0</real_time_factor></physics>
    <plugin filename="gz-sim-physics-system" name="gz::sim::systems::Physics"/>
    <plugin filename="gz-sim-user-commands-system" name="gz::sim::systems::UserCommands"/>
    <plugin filename="gz-sim-scene-broadcaster-system" name="gz::sim::systems::SceneBroadcaster"/>
    <plugin filename="gz-sim-imu-system" name="gz::sim::systems::Imu"/>
    <plugin filename="gz-sim-sensors-system" name="gz::sim::systems::Sensors"><render_engine>ogre2</render_engine></plugin>
    <light type="directional" name="sun">
      <cast_shadows>true</cast_shadows><pose>0 0 10 0 0 0</pose><direction>-0.4 0.3 -0.9</direction>
      <diffuse>0.9 0.9 0.88 1</diffuse><specular>0.3 0.3 0.3 1</specular>
    </light>
    <model name="floor">
      <static>true</static>
      <link name="link">
        <collision name="collision"><geometry><plane><normal>0 0 1</normal><size>20 20</size></plane></geometry></collision>
        <visual name="visual"><geometry><plane><normal>0 0 1</normal><size>20 20</size></plane></geometry><material><ambient>0.8 0.85 0.86 1</ambient><diffuse>0.8 0.85 0.86 1</diffuse></material></visual>
      </link>
    </model>
{models}    <model name="cube">
      <pose>{c['x']:g} {c['y']:g} {c['z']:g} 0 0 0</pose>
      <link name="link">
        <inertial><mass>{c['mass']:g}</mass><inertia><ixx>{inertia:.8f}</ixx><iyy>{inertia:.8f}</iyy><izz>{inertia:.8f}</izz></inertia></inertial>
        <collision name="collision"><geometry>{size}</geometry><surface><friction><ode><mu>2.5</mu><mu2>2.5</mu2></ode></friction></surface></collision>
        <visual name="visual"><geometry>{size}</geometry><material><ambient>0.14 0.25 0.9 1</ambient><diffuse>0.14 0.25 0.9 1</diffuse></material></visual>
      </link>
      <plugin filename="gz-sim-odometry-publisher-system" name="gz::sim::systems::OdometryPublisher">
        <odom_frame>world</odom_frame><robot_base_frame>cube</robot_base_frame>
        <odom_topic>cube_truth</odom_topic><odom_publish_frequency>20</odom_publish_frequency><dimensions>3</dimensions>
      </plugin>
    </model>
  </world>
</sdf>
"""


def main() -> None:
    MESHES.mkdir(parents=True, exist_ok=True)
    total = 0
    for name, tris in parts().items():
        write_stl(MESHES / f"{name}.stl", tris)
        total += len(tris)
    world = json.loads((SIM / "config/world.json").read_text(encoding="utf-8"))
    (SIM / "worlds").mkdir(exist_ok=True)
    (SIM / "worlds/synaptwin_lab.sdf").write_text(world_sdf(world), encoding="utf-8", newline="\n")
    print(f"{len(parts())} meshes, {total} triangles, world written")


if __name__ == "__main__":
    main()
