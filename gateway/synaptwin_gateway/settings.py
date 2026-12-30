"""Configuration. Every value can be set with an environment variable: SYNAPTWIN_<NAME>."""

from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_prefix="SYNAPTWIN_", env_file=".env", extra="ignore")

    host: str = "127.0.0.1"
    port: int = 5441
    backend: Literal["builtin", "ros2"] = "builtin"
    database: Path = ROOT / "gateway/data/synaptwin.db"
    description_dir: Path = ROOT / "ros2_ws/src/synaptwin_description"
    world_file: Path = ROOT / "ros2_ws/src/synaptwin_sim/config/world.json"

    # Browser origins allowed to use the API, comma separated.
    allowed_origins: str = "http://localhost:5440,http://127.0.0.1:5440"
    trusted_proxies: str = ""
    cookie_secure: bool = False
    login_hours: int = Field(12, ge=1, le=168)

    # Limits enforced on every command, whatever the browser asks for.
    max_linear: float = Field(0.6, gt=0, le=0.6)
    max_angular: float = Field(1.5, gt=0, le=1.5)
    deadman_seconds: float = Field(0.4, gt=0, le=2)
    commands_per_second: float = Field(40, gt=0)
    max_message_bytes: int = Field(2048, ge=256)

    # Learner sessions.
    max_sessions: int = Field(20, ge=1)
    idle_minutes: float = Field(10, gt=0)
    session_minutes: float = Field(45, gt=0)
    reconnect_seconds: float = Field(60, ge=0)
    telemetry_hz: float = Field(20, gt=0, le=60)

    # ROS 2 backend only.
    ros_python: str = "python3"
    ros_domain_base: int = Field(20, ge=1, le=80)
    ros_launch: str = "ros2 launch synaptwin_sim session.launch.py"

    @property
    def origins(self) -> set[str]:
        return {o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()}
