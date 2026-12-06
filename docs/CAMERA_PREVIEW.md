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
