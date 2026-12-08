# Getting started

## Open the editor without credentials

Use Node.js 22.17 or later in the 22.x line, Node.js 24.x, or Node.js 26 or
later. From the repository root:

```sh
npm ci
DRONE_MAP_MODE=local npm run dev:web
```

Open <http://localhost:3000>. The local map does not use satellite tiles and
does not require a map key, model provider, or simulator.

1. Select **Import backup** and open
   [eastbound-route.json](../../public/fixtures/eastbound-route.json).
2. Inspect the waypoint list, the selected waypoint's coordinates, and the
   calculated waypoint table. Try editing a coordinate or the shared height.
3. Open **Camera preview** next to the map. If WebGL 2 is available, scrub the
   route to see how the camera framing changes.
4. Select **Save**, review the route, mark it as reviewed, and confirm. Use
   **Load** to restore the saved route or **Export backup** for a portable copy.

Review checks the draft and its calculated preview; it does not establish
whether the route is safe, legal, or flyable. The app stores only one route per
browser profile and does not autosave.

## What to try next

- Start a new route and set takeoff, height, framing, and at least two
  waypoints. See [Route editor](Route-Editor.md).
- To use satellite imagery or sign into the assistant, see
  [Configuration](Configuration.md).
- To run the simulated route with Docker, see [Simulation](Simulation.md).

[Wiki home](Home.md)
