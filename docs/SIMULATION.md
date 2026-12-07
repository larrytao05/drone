# PX4 simulation smoke test

The smoke test runs a synthetic waypoint mission in an isolated PX4 software simulator. It checks northward route motion, autonomous hold before an injected blockage, continued hold after clearance, and motion after an explicit scripted resume.

## Scope & Constraints

- **Autonomous Simulation**: Connects programmatically to a local software simulator (PX4 SITL / SIH via MAVSDK).
- **Route Execution**: Uploads a fixed, benign synthetic waypoint mission and commands autonomous flight.
- **Telemetry Verification**: Streams live, timestamped position and speed telemetry from the autopilot and confirms sustained motion along the route.
- **Bounded Waits**: Uses strict timeouts for both simulator startup/readiness (30s default) and motion confirmation (20s default). Exits nonzero with structured error codes on timeout.
- **Hardware Isolation**: Docker mode confines PX4 and the client to a shared loopback-only network namespace. Native mode requires a trusted local simulator on a loopback address.
- **Out of Scope**: No UI, live LLM calls, obstacle perception, or physical aircraft.

---

## Architecture & Primary References

- **Simulator**: [PX4 Autopilot Software-in-the-Loop (SITL)](https://docs.px4.io/main/en/simulation/) running the built-in [Simulation In Hardware (SIH)](https://docs.px4.io/main/en/sim_sih/) lightweight physics engine.
- **Docker Container**: [`px4io/px4-sitl:latest`](https://hub.docker.com/r/px4io/px4-sitl) provides a headless, pre-compiled multi-arch (arm64/amd64) PX4 SIH image.
- **Protocol**: MAVLink v2 over UDP (standard offboard port `14540`).
- **Client Library**: [MAVSDK-Python / MAVSDK-gRPC](https://mavsdk.mavlink.io/main/en/python/) for async vehicle connection, telemetry streaming, and mission upload.

---

## Prerequisites

1. **Python 3.11+** (Apple Silicon or Intel macOS, Linux).
2. **MAVSDK for native mode** (Docker installs it in the client image):
   ```bash
   pip install -r requirements-sim.txt
   # or: pip install mavsdk-grpc
   ```
3. **Local Software Simulator**:
   - **Option A (Docker - Recommended)**: Docker Desktop running on your machine.
     The runner script can automatically launch and tear down the container when `--docker` is passed.
   - **Option B (Native PX4)**: If you have PX4-Autopilot built natively from source:
     ```bash
     make px4_sitl_sih sihsim_quadx
     ```

---

## Invocation

From the repository root, after starting Docker:

```bash
npm run test:sim
```

The command runs one full scenario. It prints separate events for the hold request, telemetry confirmation, clearance, continued hold, and explicit resume. Exit code zero requires both the scenario and container cleanup to succeed. PX4 and MAVSDK run in a shared network namespace without external connectivity or published ports.

### 1. Automated Run with Docker Container
The script builds a Python client image, then runs the client and PX4 in a shared Docker network namespace with networking disabled. MAVSDK connects to PX4 over loopback within that namespace. Both containers are removed when the run ends; building the client image requires network access. The motion check requires northward progress toward waypoint 1 and northward speed across three samples.

```bash
python3 scripts/sim1_run_route.py --docker
```

To inject a blockage after sustained route motion and verify that PX4 pauses before the blocked boundary:

```bash
python3 scripts/sim1_run_route.py --docker --scenario hold
```

The command reports the injected blockage, the pause request, and the stop confirmed by telemetry as separate events.

Use `--scenario full` to also print the fixed advisory, check continued hold for two seconds after clearance, and verify motion after the script explicitly resumes. The continued-hold check allows up to 0.75 m/s and 1 m of northward drift.

### Optional Gazebo engine
SIH stays the default. `--engine gazebo` (or `SIM_ENGINE=gazebo`) runs PX4 with Gazebo Harmonic and the `gz_x500_gimbal` model instead, in the same isolated namespace with no published ports:

```bash
npm run test:sim:gazebo
```

- The image is built from `scripts/sim-gazebo.Dockerfile` on `px4io/px4-sitl-gazebo:v1.18.0` (about 3 GB; the first build needs network access). It lowers the gimbal camera to 640x360 at 10 Hz so software rendering keeps up with real time on a machine without a GPU.
- `scripts/sim_gazebo_world.py` generates the world for each run and mounts it read-only: a checkerboard with a block every 80 m, matching the Camera preview scenery, with no remote assets. Its origin is the first route waypoint, so PX4 takes off at the route's takeoff point.
- Gazebo models the climb, so the motion timeout is extended by 1.5 s per metre of route altitude.
- The web bridge uses Gazebo when the server runs with `SIMULATION_ENGINE=gazebo`.
- The bridge runs `scripts/sim_camera_feed.py` inside the PX4 container with `docker exec` and reads JPEG frames from its output, so the camera needs no published port. It keeps only the latest frame, stops the feed before removing the containers, and serves the video to loopback callers of the active run at `GET /api/simulation/camera?runId=...` as MJPEG, to at most four viewers.
- When the route has a camera framing, the runner takes control of the gimbal after the mission uploads and resends its command every 0.5 s, because PX4 returns the gimbal to neutral on flight mode changes: compass heading and pitch for a fixed framing, or the heading and pitch from the aircraft's live position to the target for a face-target framing. During a turn the camera can trail the framing by up to about 20 degrees for a few seconds. Only the gimbal turns; the aircraft's own yaw still follows the route. The measured gimbal heading and pitch ride on each telemetry sample as `telemetry.camera`. Pitch is commanded as planned and not corrected from the measurement, so the camera can sit a few degrees off while the aircraft leans into a leg, and stops at the gimbal's travel limit on steep upward shots; the measured readout shows the real angle. A rejected gimbal command is logged as an event and the flight continues; SIH has no gimbal, so nothing is sent or reported there.
- Real scenery is opt-in: `--scenery real` (or `SIM_SCENERY=real`; `SIMULATION_SCENERY=real` for the web bridge) replaces the checkerboard with satellite imagery of the 300 m around the takeoff point. The web bridge ignores `SIM_SCENERY`, so imagery is requested for browser routes only with `SIMULATION_SCENERY=real`. `scripts/sim_gazebo_scenery.py` fetches the map tiles on the host before any container starts and mounts them read-only, so the simulator still has no network access. The imagery is laid flat: no terrain relief, buildings or trees, and thin seams can show between tiles. The source is MapTiler satellite tiles with `MAPTILER_API_KEY` from the environment (the web server passes its own on; export it for command-line runs), at zoom 18 (about 0.4 m per pixel at mid latitudes, lowered automatically near the poles); `SIM_SCENERY_TILE_URL` (an https template with `{z}`, `{x}`, `{y}`), `SIM_SCENERY_ZOOM` and `SIM_SCENERY_ATTRIBUTION` select another provider. Tiles are kept only for the run. If no source is configured or a tile cannot be fetched, the run uses the block world and logs why, without the tile URL or key.
- Simulation status carries `camera` (`available`, `frameSeq`, `frameAgeMs`, and `imagery.attribution` when real scenery loaded) on Gazebo runs. A frame older than 1.5 s is reported unavailable, independently of telemetry freshness. A feed failure is logged as an event and does not end the run.

### 2. Run Against Existing Local Simulator
If PX4 SITL/SIH is already running locally on port 14540:

```bash
python3 scripts/sim1_run_route.py
```

### 3. Custom Bounded Timeouts or Port
```bash
python3 scripts/sim1_run_route.py --address udpin://127.0.0.1:14540 --startup-timeout 30.0 --motion-timeout 25.0
```

---

## Exit Codes

| Code | Label | Description |
|---|---|---|
| `0` | `SUCCESS` | The selected scenario passed and any owned containers were removed. |
| `1` | `SIMULATOR_ERROR` | Command, Docker setup, or cleanup failure, or an interrupted run. |
| `2` | `STARTUP_TIMEOUT` | Simulator failed to connect or preflight checks did not pass within timeout. |
| `3` | `MOTION_TIMEOUT` | A motion, hold, or route-boundary assertion failed. |
| `4` | `SAFETY_VIOLATION` | Non-local or hardware address provided (strictly prohibited). |
| `5` | `PREREQUISITE_MISSING` | Required Python packages (`mavsdk-grpc`) or tools missing. |

---

## Verification & Testing

Unit tests cover address validation, route motion, hold and resume behavior, and cleanup:

```bash
python3 -m unittest tests/test_sim1_run_route.py
```
