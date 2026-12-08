# Route editor

The browser editor works with routes of 2–100 ordered waypoints. Set a
takeoff point and a shared height above takeoff. Choose a fixed heading and
gimbal pitch, or set a target's location and height to face that target
throughout the route. The browser editor does not edit orbits.

Click the map to add waypoints in a supported map mode. Select a waypoint to
edit its coordinates; use the list to reorder or delete points. The
calculated waypoint table is read-only. The preview disappears when the
route stops calculating, and returns once the inputs are valid again.

## Drafts, review, and backups

- **New** starts a draft. Edits stay in memory until you save.
- **Save** opens a review of the source and calculated route. A valid takeoff
  point is required for review, even though the planner can calculate
  waypoints without it.
- **Load** restores the single saved draft from browser storage. The editor
  does not load it automatically or sync it to other devices.
- **Export backup** writes versioned JSON with the source draft, not
  calculated waypoints or review status. **Import backup** validates the file;
  an imported route must be reviewed again.

The implementation is in [`web/editor.ts`](../../web/editor.ts),
[`web/mission-input.ts`](../../web/mission-input.ts), and
[`web/draft-storage.ts`](../../web/draft-storage.ts).

## Camera preview

The planned camera preview lets you play or scrub a synthetic first-person
view, choose a lens, and download the current frame as PNG. It needs WebGL 2
but not map tile credentials. Its timeline estimates motion, not real flight
time, and its scenery does not represent real terrain. See
[Camera preview](../CAMERA_PREVIEW.md) for the framing assumptions.

[Wiki home](Home.md)
