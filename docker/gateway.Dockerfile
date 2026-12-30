# Gateway with the built-in simulator. No ROS inside.
FROM python:3.13-slim
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
WORKDIR /app/gateway
COPY gateway/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY ros2_ws/src /app/ros2_ws/src
COPY gateway/synaptwin_gateway ./synaptwin_gateway
RUN useradd --system --uid 10001 synaptwin && mkdir /data && chown synaptwin /data
USER synaptwin
EXPOSE 5441
CMD ["python", "-m", "synaptwin_gateway"]
