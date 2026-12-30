# Gateway with ROS 2 Jazzy and Gazebo Harmonic. One Gazebo server is started per learner session.
FROM ros:jazzy-ros-base
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ros-jazzy-ros-gz-sim ros-jazzy-ros-gz-bridge python3-venv libegl1 libgl1-mesa-dri libglx-mesa0 \
 && rm -rf /var/lib/apt/lists/*
# Software rendering for the lidar sensor. Set to 0 on hosts that pass a GPU to the container.
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 LIBGL_ALWAYS_SOFTWARE=1

WORKDIR /app/ros2_ws
COPY ros2_ws/src ./src
RUN . /opt/ros/jazzy/setup.sh && colcon build

# The web packages stay in their own environment; the ROS worker uses the system Python.
WORKDIR /app/gateway
COPY gateway/requirements.txt .
RUN python3 -m venv /opt/gateway && /opt/gateway/bin/pip install --no-cache-dir -r requirements.txt
COPY gateway/synaptwin_gateway ./synaptwin_gateway
RUN useradd --system --create-home --uid 10001 synaptwin && mkdir /data && chown synaptwin /data
USER synaptwin
ENV SYNAPTWIN_BACKEND=ros2 SYNAPTWIN_ROS_PYTHON=/usr/bin/python3
EXPOSE 5441
CMD ["bash", "-c", "source /app/ros2_ws/install/setup.bash && exec /opt/gateway/bin/python -m synaptwin_gateway"]
