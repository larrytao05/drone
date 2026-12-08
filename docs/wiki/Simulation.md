# Simulation

The development-only bridge starts local PX4 software-in-the-loop simulation
for a route snapshot. It does not connect to a DJI aircraft. Simulated hold
and resume do not validate obstacle detection or flight safety.

## Run it from the editor

1. Start Docker. Run `ENABLE_SIMULATION_BRIDGE=1 DRONE_MAP_MODE=local npm run dev:web`.
2. Open <http://localhost:3000> and import
   [multi-leg-route.json](../../public/fixtures/multi-leg-route.json).
3. Open **Simulation** and start the run. Inspect progress and telemetry.
   With **Camera preview** open, select **Follow** to see a synthetic camera
   view driven by telemetry.
4. Select **End simulation** to clean up the run.

The editor locks draft modifications while a run is active and can recover
an existing run on browser reload. The server's active run is not a saved
route.

## Bridge and camera modes

The [simulation route](../../app/api/simulation/route.ts) exposes bridge status
and commands (start, status, resume, and end). Its
[shared contract](../../src/simulation-contract.ts) defines the accepted route,
telemetry, phases, and errors. The
[bridge](../../web/server/simulation-bridge.ts) manages the local runner and
container lifecycle.

| Camera mode | What it shows |
| --- | --- |
| Planned | A synthetic preview calculated from the planned route. |
| Follow | The simulator's position, with estimated framing based on the route. Stale telemetry freezes the view. |
| Sensor | Video rendered by the simulated Gazebo camera, with measured gimbal angles when available. SIH does not supply sensor video. |

SIH is the default. See [Configuration](Configuration.md) to opt into Gazebo,
[Camera preview](../CAMERA_PREVIEW.md) for camera behavior, and the
[PX4 simulation guide](../SIMULATION.md) for Docker smoke tests and native
simulator prerequisites.

[Wiki home](Home.md)
