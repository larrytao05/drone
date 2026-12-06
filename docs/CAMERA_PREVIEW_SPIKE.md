# Camera preview calibration spike

On Node 24, run `npm ci`, then `npm run dev:web` and open
`http://localhost:3000/camera-preview-spike`. The separate page renders one
synthetic route through the existing planner; it does not modify the editor,
map, drafts, or simulation bridge. It needs WebGL 2, but no tile credentials.

Switch between the three waypoints to change the view of the same orange
10 m target. Waypoints 2 and 3 face approximately north and east respectively,
both looking down approximately 26°. The camera height is 188 m above the
WGS84 ellipsoid, 48 m above the assumed 140 m synthetic takeoff surface.
This is not ground elevation or altitude above actual terrain. The landscape
frustum uses a 70° horizontal FOV. Download PNG saves the 800 × 450 synthetic
frame, without editor controls. The two Cesium runtime assets served by this
spike support the fixed calibration date and engine credit only.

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
- The synthetic route tests coordinate and lens conversions, not terrain
  accuracy, tile streaming, or real-device performance. Compare tile load and
  rendering times on a representative laptop once a provider and locations
  are available; don't infer a frame-rate budget from a software-rendered
  synthetic scene.
