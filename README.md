# Synaptwin

**Learn on the twin. Master the robot.**

![Synaptwin landing page: a neuron connected to a 3D robot by nerve fibres](docs/screenshots/landing.png)

## Overview

Synaptwin is a web platform for remote robotics education. A learner opens a browser, signs in and receives a private simulated robot to drive and observe through guided exercises. No robot, and no robotics software on the learner's computer, is required.

The name joins *synapse*, the point where learning happens, with *digital twin*, the simulated robot. The interface makes that link visible: nerve fibres run from the learner's neuron to the robot, and every answered command travels along them.

The project was designed for Brain Train, whose aim is to make robotics practice accessible to people who have no hardware.

> **All robot and sensor data is simulated.** The lab shows the active data source on screen at all times. Synaptwin does not control physical robots.

### Project status

| Part | Status |
| --- | --- |
| Web application, gateway and built-in simulator | Working. Covered by automated tests and a browser demonstration. |
| ROS 2 and Gazebo backend | Implemented. Message handling, process isolation and topic names are tested with stand-ins. **It has not yet been run against a real ROS 2 and Gazebo installation.** |
| Docker files | Written, **not yet built or run**, because Docker was not available on the development machine. |
| Isaac Sim | Not integrated. The ROS 2 backend can start another simulator that offers the same topics. |

## Project Objectives

- Provide a robotics simulation environment built for learning.
- Offer web components that let learners interact with a robotic system.
- Keep the learner experience smooth, reliable and secure.
- Validate the solution with automated tests and a functional demonstration.

## Features

### Virtual lab

- 3D laboratory with **SYN-1**, an original mobile manipulator loaded from its URDF file: differential drive, four-joint arm, two-finger gripper, lidar and IMU
- Three cameras: whole room, follow and top
- Optional overlays for the lidar scan and the neural link

### Robot control

- **Start**, **Stop** and **Reset**, on screen at every size; `Esc` also stops the robot
- Hold-to-drive pad, or `W` `A` `S` `D` and the arrow keys
- One slider per arm joint, showing both the target and the measured angle
- Tip control that moves the tool in a straight line using inverse kinematics
- A written answer from the gateway for every command: accepted, limited or refused, with the reason

### Live data

- Lidar scope, front distance, position, heading, IMU turn rate, tool height, gripper and contact state
- Speed chart covering the last ten seconds

### Guided exercises

Progress is measured on the server from the robot's own state, with live feedback and a hint for every step. Best times are saved to the learner's account.

| # | Exercise | Skill | Steps |
| --- | --- | --- | --- |
| 1 | First impulse | Drive | 3 |
| 2 | Quarter turn | Drive | 2 |
| 3 | Sense the distance | Sensors | 2 |
| 4 | Dock on the pad | Navigation | 2 |
| 5 | Name the joints | Arm | 3 |
| 6 | Reach a point | Kinematics | 2 |
| 7 | Grasp the cube | Manipulation | 3 |
| 8 | Deliver the cube | Full task | 3 |

### Accounts and sessions

- Sign-up and sign-in with email and password
- One isolated simulation per learner; reloading the page returns to the same robot with its motors off

## Technologies Used

| Area | Technologies |
| --- | --- |
| Frontend | React 19, Vite 8, React Router, Zustand |
| 3D | Three.js, React Three Fiber, Drei, urdf-loader, custom GLSL shaders |
| Motion | GSAP with ScrollTrigger, Lenis |
| Typography | Lexend and Martian Mono, self-hosted through Fontsource |
| Backend | Python, FastAPI, Uvicorn, Pydantic, Argon2, SQLite |
| Real-time link | WebSocket with JSON messages |
| Robotics | URDF, ROS 2 Jazzy, Gazebo Harmonic, `ros_gz_bridge` |
| Testing | pytest, Vitest, Testing Library, Playwright |
| Deployment | Docker Compose, nginx |

## UI/UX Design

**Visual motif.** The learner is a neuron, and its axons end at the robot's wheels, arm, gripper and lidar. In the lab, an amber impulse means the gateway accepted or limited a command, a red one means it was refused, and a blue one carries sensor data back.

| Colour | Hex | Role |
| --- | --- | --- |
| Ground | `#DCE6E6` | Calm studio background |
| Pine | `#0B2B2B` | Text, structure, axons |
| Impulse | `#FFB000` | Anything the learner does |
| Twin | `#2440E6` | The digital side: twin, sensors, targets |
| Alert | `#D3312B` | Stop, refused commands, contact |

**Principles**

- Stop is always reachable.
- The robot model is never covered by control panels.
- Errors say what happened and what to do next.
- Labels use plain words, and units are always shown.

**Accessibility.** Controls have accessible names and visible focus, driving works from the keyboard, step changes are announced to screen readers, and animation is reduced when the operating system asks for it.

**3D.** The scene uses soft studio lighting, real-time shadows and physically based materials. The robot's meshes are generated by code in `tools/build_assets.py`.

## Project Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React panels]
    Scene[3D lab]
  end
  subgraph Gateway[Python gateway]
    Auth[Login and origin check]
    Guard[Command guard]
    Session[Session and exercises]
    DB[(SQLite)]
  end
  subgraph Private[One per learner]
    Builtin[Built-in simulator]
    Worker[ROS 2 worker] <--> Bridge[ros_gz_bridge] <--> Gazebo
  end
  UI -- "WebSocket: commands" --> Auth --> Guard --> Session
  Session -- "WebSocket: state, 20 Hz" --> Scene
  Session --- DB
  Session <--> Builtin
  Session <-- "stdin and stdout" --> Worker
```

- **One source of truth.** The browser, the built-in simulator and Gazebo share the same URDF. The lab layout comes from a single `world.json`, from which the Gazebo world is generated.
- **Interchangeable simulators.** The gateway depends only on a small `RobotBackend` interface.

| Backend | Purpose | What it models |
| --- | --- | --- |
| `builtin` (default) | Runs anywhere, with no ROS installation | Speed and acceleration limits, footprint contact, lidar, simple IMU, snap grasp. No mass, friction, wheel slip or arm collisions. |
| `ros2` | Physics with standard ROS topics | One Gazebo server, ROS domain and Gazebo partition per learner |

- **Smooth playback.** The browser draws the robot 100 ms in the past and interpolates between states. It never predicts or invents motion.

## Installation

**Requirements**

- Node.js 22.12 or later
- Python 3.11 or later
- A browser with WebGL 2

**1. Gateway**

Windows (PowerShell):

```powershell
cd gateway
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-dev.txt
```

Linux or macOS:

```bash
cd gateway
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements-dev.txt
```

**2. Web application**

```bash
cd web
npm install
```

## Getting Started

Run the two parts in separate terminals.

```powershell
# Terminal 1, in gateway/ (Linux and macOS: .venv/bin/python)
.venv\Scripts\python -m synaptwin_gateway
```

```bash
# Terminal 2, in web/
npm run dev
```

Open <http://localhost:5440>, create an account and press **Start** in the lab.

### Production build

```bash
cd web
npm run build
npm run preview
```

### Docker

These files have not been built yet; see [Project status](#project-status).

```bash
# Built-in simulator
docker compose up --build

# ROS 2 and Gazebo
docker compose -f compose.yaml -f compose.ros.yaml up --build
```

The site is then served on <http://localhost:8080>.

### Tests

| Command | Folder | Covers |
| --- | --- | --- |
| `.venv\Scripts\python -m pytest` | `gateway/` | 81 tests: security, sessions, simulator, ROS worker logic, and every exercise played to the end |
| `npm test` | `web/` | 30 tests: kinematics, playback, reconnection, panels, security policy |
| `npm run e2e` | `web/` | Functional demonstration in Edge or Chrome, from sign-up to saved results. Run `npm run build` first. |

### Regenerating robot and world files

Run this after editing `world.json` or the mesh code:

```bash
python tools/build_assets.py
```

## Project Structure

```text
synaptwin/
├── gateway/
│   ├── synaptwin_gateway/
│   │   ├── app.py             HTTP and WebSocket interface
│   │   ├── protocol.py        Command models, limits and rate limiter
│   │   ├── sessions.py        Private sessions and timeouts
│   │   ├── exercises.py       Course content and progress checks
│   │   ├── security.py        Passwords, tokens and throttling
│   │   ├── database.py        SQLite storage
│   │   ├── robot.py           URDF reader and forward kinematics
│   │   ├── world.py           Lab geometry and lidar rays
│   │   ├── ros_worker.py      ROS 2 side of one session
│   │   └── backends/          Built-in and ROS 2 simulators
│   └── tests/
├── ros2_ws/src/
│   ├── synaptwin_description/ URDF and meshes
│   └── synaptwin_sim/         Gazebo world, launch file and topic bridge
├── web/
│   ├── src/
│   │   ├── pages/             Landing, sign-in and lab
│   │   ├── lab/               Control, sensor and exercise panels
│   │   ├── scene/             3D scenes, neural link and robot loading
│   │   ├── lib/               Gateway client, kinematics, playback and state
│   │   └── styles/
│   ├── tests/                 Unit and component tests
│   └── e2e/                   Browser demonstration and screenshots
├── tools/build_assets.py      Mesh and Gazebo world generator
├── docker/                    Dockerfiles and nginx configuration
├── docs/screenshots/
├── compose.yaml
└── compose.ros.yaml
```

## Configuration

The gateway reads environment variables, or a `gateway/.env` file. The defaults work for local use. `.env.example` is a starting point for Docker.

| Variable | Default | Meaning |
| --- | --- | --- |
| `SYNAPTWIN_BACKEND` | `builtin` | `builtin` or `ros2` |
| `SYNAPTWIN_HOST`, `SYNAPTWIN_PORT` | `127.0.0.1`, `5441` | Gateway address |
| `SYNAPTWIN_DATABASE` | `gateway/data/synaptwin.db` | SQLite file |
| `SYNAPTWIN_ALLOWED_ORIGINS` | `http://localhost:5440,http://127.0.0.1:5440` | Sites allowed to use the gateway |
| `SYNAPTWIN_COOKIE_SECURE` | `false` | Set to `true` behind HTTPS |
| `SYNAPTWIN_LOGIN_HOURS` | `12` | Lifetime of a login |
| `SYNAPTWIN_MAX_LINEAR` | `0.6` | Speed limit in m/s; cannot be raised above the robot's own limit |
| `SYNAPTWIN_MAX_ANGULAR` | `1.5` | Turn limit in rad/s; cannot be raised above the robot's own limit |
| `SYNAPTWIN_DEADMAN_SECONDS` | `0.4` | Silence after which the robot stops |
| `SYNAPTWIN_COMMANDS_PER_SECOND` | `40` | Rate limit per learner |
| `SYNAPTWIN_MAX_SESSIONS` | `20` | Simulations at the same time (4 in `compose.ros.yaml`) |
| `SYNAPTWIN_IDLE_MINUTES` | `10` | Idle timeout |
| `SYNAPTWIN_SESSION_MINUTES` | `45` | Maximum session length |
| `SYNAPTWIN_RECONNECT_SECONDS` | `60` | How long a robot waits for a lost browser |
| `SYNAPTWIN_ROS_LAUNCH` | `ros2 launch synaptwin_sim session.launch.py` | Command that starts the simulator |

The remaining options are documented in `gateway/synaptwin_gateway/settings.py`. The web development server uses `SYNAPTWIN_GATEWAY` (default `http://127.0.0.1:5441`) to find the gateway.

## Screenshots & Preview

| The lab | A guided exercise |
| --- | --- |
| ![Lab with the whole room, controls and sensors](docs/screenshots/lab.png) | ![Follow camera during the Reach a point exercise](docs/screenshots/lab-exercise.png) |

| One model, two bodies | What the robot senses |
| --- | --- |
| ![The robot beside its digital twin](docs/screenshots/landing-twin.png) | ![The lab seen from above with the lidar scan](docs/screenshots/landing-sensors.png) |

| Exercises | Phone |
| --- | --- |
| ![List of the eight exercises](docs/screenshots/landing-course.png) | <img src="docs/screenshots/phone-landing.png" alt="Landing page on a phone" width="200"> <img src="docs/screenshots/phone-drive.png" alt="Drive controls on a phone" width="200"> |

## Video Presentation

To be added.

## Performance & Optimization

- **Nerve fibres on the GPU.** Each axon is one shared mesh bent by a vertex shader, so following the robot changes a few numbers instead of rebuilding geometry.
- **Two update rates.** State arrives at 20 Hz. Panels refresh at up to 10 Hz, while the 3D scene interpolates at the display's own rate without re-rendering React.
- **Instanced lidar points.** All 136 hits are drawn in one call.
- **Split code.** Three.js, the animation libraries, the landing scene and the lab are separate files, and the 3D scenes load on demand.
- **Bounded pixel ratio.** Rendering is capped at 1.75 times the CSS resolution.
- **Light assets.** Lighting is defined in code, so no environment images are downloaded.

Measured on the development machine (Windows 11, 8 GB of memory, 1366 × 768 window): 141 frames per second in the lab, and about 17 ms of processor time per simulated second for one built-in session.

## Responsive Design

| Width | Lab layout |
| --- | --- |
| 1100 px and wider | Exercises, 3D view with sensors, and controls side by side |
| 700 to 1099 px | 3D view and power controls stay on top; panels scroll in two columns |
| Below 700 px | 3D view and power controls on top; one panel at a time, chosen from a tab bar |

The landing page changes its camera framing for narrow screens, so the robot stays clear of the text. Layouts were checked at 1440 × 860, 820 × 1180 and 390 × 844 in an emulated browser window. Physical phones and tablets, Safari and Firefox have not been tested.

## Security

**ROS 2 is never exposed to the browser.** The gateway is the only entry point. It starts the ROS worker as a child process and exchanges JSON lines through its standard input and output, so no ROS port is opened to the network.

| Protection | Detail |
| --- | --- |
| Command validation | Strict schemas refuse unknown commands, extra fields, wrong types, infinite numbers and messages above 2 KB |
| Motion limits | Speeds are limited on the server; joint targets outside the URDF range are refused |
| Dead man's switch | The robot stops 0.4 s after the last drive command, or when the browser disconnects |
| Rate limiting | 40 commands per second; persistent flooding closes the connection |
| Session control | Idle, duration and reconnection timeouts, one session per learner and a global capacity limit |
| Isolation | A separate simulator per learner; with ROS 2, also a separate process, ROS domain and Gazebo partition |
| Passwords | Hashed with Argon2id; repeated failures are throttled |
| Logins | Random tokens in `HttpOnly`, `SameSite=Strict` cookies; only their digest is stored |
| Cross-site requests | Origin checked on every state-changing request and before every WebSocket handshake |
| Browser policy | Restrictive Content Security Policy, also active during the browser tests |
| Containers | Gateway not published, internal network, no added privileges, non-root users |

Before a public deployment, serve the site over HTTPS, set `SYNAPTWIN_COOKIE_SECURE=true` and set `SYNAPTWIN_ALLOWED_ORIGINS` to the real address. Email verification and password recovery are not implemented.

## Future Improvements

- Run and tune the ROS 2 and Gazebo backend on real installations, and measure how many sessions a server can host
- Build and verify the container images
- Add an Isaac Sim launch package that offers the same topics
- Move live sessions out of gateway memory, so that several gateways can share the load
- Add email verification and password recovery
- Add a teacher view with learner progress
- Let learners write small programs for the robot
- Test on physical phones and tablets, Safari and Firefox

## Author

Dhia Eddine Saied - Full Stack Developer and UI/UX Designer

* GitHub: [@dhiasaied](https://github.com/dhiasaied)
* LinkedIn: [saied-dhia](https://www.linkedin.com/in/saied-dhia)
* TikTok: [@devdhia](https://www.tiktok.com/@devdhia)

## License

© Dhia Eddine Saied — All Rights Reserved.
