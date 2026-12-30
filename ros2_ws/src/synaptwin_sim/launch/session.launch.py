"""One learner's Gazebo world: server without a window, SYN-1, and the topic bridge."""

import json
import os

from ament_index_python.packages import get_package_prefix, get_package_share_directory
from launch import LaunchDescription
from launch.actions import AppendEnvironmentVariable, DeclareLaunchArgument, IncludeLaunchDescription
from launch.launch_description_sources import PythonLaunchDescriptionSource
from launch.substitutions import LaunchConfiguration
from launch_ros.actions import Node


def generate_launch_description():
    sim = get_package_share_directory("synaptwin_sim")
    description = get_package_share_directory("synaptwin_description")
    gz = get_package_share_directory("ros_gz_sim")
    world = os.path.join(sim, "worlds", "synaptwin_lab.sdf")
    with open(os.path.join(sim, "config", "world.json"), encoding="utf-8") as file:
        spawn = json.load(file)["spawn"]

    return LaunchDescription([
        # "-s --headless-rendering" for servers; pass gz_args:="-r" to see the Gazebo window.
        DeclareLaunchArgument("gz_args", default_value="-r -s --headless-rendering -v 1"),
        # Lets Gazebo resolve package://synaptwin_description/meshes/...
        AppendEnvironmentVariable("GZ_SIM_RESOURCE_PATH", os.path.join(get_package_prefix("synaptwin_description"), "share")),
        IncludeLaunchDescription(
            PythonLaunchDescriptionSource(os.path.join(gz, "launch", "gz_sim.launch.py")),
            launch_arguments={"gz_args": [LaunchConfiguration("gz_args"), " ", world], "on_exit_shutdown": "true"}.items(),
        ),
        Node(
            package="ros_gz_sim", executable="create", output="screen",
            arguments=["-name", "syn1", "-file", os.path.join(description, "urdf", "syn1.urdf"),
                       "-x", str(spawn["x"]), "-y", str(spawn["y"]), "-z", "0.01", "-Y", str(spawn["yaw"])],
        ),
        Node(
            package="ros_gz_bridge", executable="parameter_bridge", output="screen",
            parameters=[{"config_file": os.path.join(sim, "config", "bridge.yaml")}],
        ),
    ])
