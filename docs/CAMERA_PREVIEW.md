# Planned camera preview

Run `npm ci`, then `DRONE_MAP_MODE=local npm run dev:web` and open
`http://localhost:3000`. The local map and camera preview need no tile
credentials; the camera needs WebGL 2. Import `public/fixtures/eastbound-route.json`
or create a route, then open **Camera preview** beside the map. Play, pause,
or scrub the timeline; choose a rectilinear lens; and download the
800 × 450 PNG without editor controls.

The timeline starts at the first waypoint and estimates a constant 5 m/s over
geodesic legs. It uses calculated heading and gimbal pitch, recalculates
target framing between waypoints, and assumes stabilized roll. The on-screen
height is relative to takeoff. The synthetic surface sits at or below
takeoff height to keep low targets visible; it doesn't infer the real takeoff
elevation. The repeating scenery
isn't real terrain, doesn't check clearance, and can shift across cells.
No pixels or route coordinates are sent to a camera provider.

## Follow a PX4 simulation

With Docker running, start the editor with the local simulation bridge:

```sh
ENABLE_SIMULATION_BRIDGE=1 DRONE_MAP_MODE=local npm run dev:web
```

Import `public/fixtures/multi-leg-route.json`, open **Simulation**, open
**Camera preview**, select **Follow**, and start the simulation. Follow uses
PX4 position, speed, and height relative to PX4 home. Heading and pitch
are estimated from the executed route's planned framing, not measured aircraft
attitude. Target framing assumes the planned takeoff elevation matches PX4
home; the preview does not resolve the actual elevation. The bridge keeps
the planned framing for the run, including after a page
reload. A stale stream freezes the last frame; the preview does not predict
motion. Use **Planned** for the scrubber, and **End simulation** to clean up.
The camera still uses local synthetic scenery and needs no tile credentials.

## Sensor video from a Gazebo simulation

Start the editor with the Gazebo engine to add a **Sensor** mode beside
Planned and Follow:

```sh
ENABLE_SIMULATION_BRIDGE=1 SIMULATION_ENGINE=gazebo DRONE_MAP_MODE=local npm run dev:web
```

Sensor shows video rendered by the simulated camera on the simulated
aircraft, at 640 x 360 and 10 Hz. The scenery is the generated block world,
not the real location, unless the server also runs with
`SIMULATION_SCENERY=real` and a MapTiler key: then the ground shows satellite
imagery of the route's location, laid flat with no terrain relief, buildings
or trees, and the imagery credit is shown with the video. The gimbal is pointed by the route's framing: a fixed
framing holds its compass heading and pitch, and a face-target framing keeps
the camera on the target. The heading and pitch the simulator measures are
shown above the video; they are what the camera did, not the plan. Video older than 1.5 s freezes on the last
frame and is marked stale, separately from telemetry. **Download PNG** saves
the frame on screen. Sensor is not offered on the default SIH engine, which
has no camera. See [SIMULATION.md](SIMULATION.md) for how frames reach the
browser.

## Before selecting tiles

- [Cesium World Terrain](https://cesium.com/platform/cesium-ion/content/cesium-world-terrain/)
  lists global coverage with variable resolution, as coarse as 1,000 m in its
  worldwide fallback. Terrain alone does not show buildings. Check resolution,
  elevation datum, and 3D building coverage at the intended filming locations
  using a scoped Cesium ion token before selecting a source.
- [Cesium ion content and attribution](https://cesium.com/learn/ion/content-usage-and-attribution-guide/)
  and [Google Map Tiles policies](https://developers.google.com/maps/documentation/tile/policies)
  govern provider display and exports independently of the CesiumJS license.
  Google Photorealistic 3D Tiles requires an enabled Map Tiles API and API key
  for direct use. Confirm permitted screenshot/video use, required attribution,
  offline restrictions, and costs for the actual asset and plan. Don't enable
  provider-backed PNG export before this review.
- The synthetic preview tests coordinate and lens conversions, not terrain
  accuracy, tile streaming, or real-device performance. Compare tile load and
  rendering times on a representative laptop once a provider and locations
  are available; don't infer a frame-rate budget from a software-rendered
  synthetic scene.
