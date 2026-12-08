# Waypoint planner

`planMission(input)` is exported from `@drone/mission-planner`. It validates
an input containing a shot, shared height in meters relative to takeoff, and
camera framing. It returns either `calculated` with waypoints or
`invalid-input` with structured issues (path, code, and message).

| Shot | How waypoints are calculated |
| --- | --- |
| Route | Preserves 2–100 supplied anchors in order. The planner does not interpolate additional waypoints between them. |
| Orbit | Samples bearings around a center with WGS84 geodesics. The input specifies radius, start bearing, direction, and a closed or partial arc. Closed arcs repeat the first coordinate at the end. |

Each waypoint has a latitude and longitude, height above takeoff, heading,
and gimbal pitch. With fixed framing, all waypoints use the specified angles.
With target-facing framing, GeographicLib gives the initial bearing and
horizontal distance to the target. The planner derives pitch from that
distance and the target's height relative to the waypoint. Degenerate target
geometry, such as a target coinciding with a waypoint, returns an input issue.

The calculation is deterministic. It does not look up terrain, check
obstacles or permissions, model the aircraft's interpolated path, or assess
flight safety. The browser's takeoff point and review workflow are separate
from the planner input.

See [`src/core.ts`](../../src/core.ts) for the schemas and calculations and
[`tests/planner.test.ts`](../../tests/planner.test.ts) for examples.

[Wiki home](Home.md)
