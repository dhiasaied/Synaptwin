"""Geometry of the lab: clearance and lidar rays. Standard library only."""

from __future__ import annotations

import json
import math
from pathlib import Path

LIDAR_MIN, LIDAR_MAX, LIDAR_RAYS = 0.08, 8.0, 136
LIDAR_START = -math.radians(135)
LIDAR_STEP = math.radians(270) / (LIDAR_RAYS - 1)


class World:
    def __init__(self, data: dict) -> None:
        self.data = data
        self.half_w = data["room"]["width"] / 2
        self.half_d = data["room"]["depth"] / 2
        self.solids = data["obstacles"] + data["stands"]
        self.spawn = data["spawn"]
        self.cube = data["cube"]

    @classmethod
    def load(cls, path: Path) -> "World":
        return cls(json.loads(Path(path).read_text(encoding="utf-8")))

    def clearance(self, x: float, y: float) -> float:
        """Distance from a point to the nearest wall or solid; negative inside one."""
        best = min(self.half_w - abs(x), self.half_d - abs(y))
        for s in self.solids:
            if s["shape"] == "cylinder":
                d = math.hypot(x - s["x"], y - s["y"]) - s["r"]
            else:
                dx, dy = abs(x - s["x"]) - s["sx"] / 2, abs(y - s["y"]) - s["sy"] / 2
                d = math.hypot(max(dx, 0), max(dy, 0)) + min(max(dx, dy), 0)
            best = min(best, d)
        return best

    def ray(self, x: float, y: float, angle: float, height: float) -> float:
        """Distance to the first surface along a horizontal ray."""
        c, s = math.cos(angle), math.sin(angle)
        c = c if abs(c) > 1e-9 else 1e-9
        s = s if abs(s) > 1e-9 else 1e-9
        best = min(((self.half_w if c > 0 else -self.half_w) - x) / c, ((self.half_d if s > 0 else -self.half_d) - y) / s)
        for o in self.solids:
            if o["h"] < height:
                continue
            ox, oy = o["x"] - x, o["y"] - y
            if o["shape"] == "cylinder":
                along = ox * c + oy * s
                gap = o["r"] ** 2 - (ox * ox + oy * oy - along * along)
                if along > 0 and gap > 0:
                    best = min(best, along - math.sqrt(gap))
            else:
                hx, hy = o["sx"] / 2, o["sy"] / 2
                t1, t2 = sorted(((ox - hx) / c, (ox + hx) / c))
                t3, t4 = sorted(((oy - hy) / s, (oy + hy) / s))
                near, far = max(t1, t3), min(t2, t4)
                if 0 < near < far:
                    best = min(best, near)
        return best

    def scan(self, x: float, y: float, yaw: float, height: float) -> list[float]:
        return [self.ray(x, y, yaw + LIDAR_START + i * LIDAR_STEP, height) for i in range(LIDAR_RAYS)]

    def support_under(self, x: float, y: float) -> float:
        """Height of the surface below a point: a stand, a crate or the floor."""
        height = 0.0
        for s in self.solids:
            inside = (
                math.hypot(x - s["x"], y - s["y"]) <= s["r"]
                if s["shape"] == "cylinder"
                else abs(x - s["x"]) <= s["sx"] / 2 and abs(y - s["y"]) <= s["sy"] / 2
            )
            if inside:
                height = max(height, s["h"])
        return height
