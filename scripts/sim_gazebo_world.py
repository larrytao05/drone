"""Generate the offline Gazebo world used by the Gazebo simulator engine.

The world mirrors the synthetic scenery in web/planned-shot-scene.ts: a ground
surface, a checkerboard of 40 m tiles and a block every 80 m. It references no
remote assets, so it loads with the simulator's network disabled.
Coordinates are metres east (x), north (y) and up (z) from the takeoff point.
"""

from __future__ import annotations

from typing import Iterable, Optional, Sequence, Tuple

WORLD_NAME = "route"
SCENERY_HALF_EXTENT_M = 400
TILE_SPACING_M = 40
BLOCK_SPACING_M = 80

Box = Tuple[str, float, float, float, float, float, float, str]


def _rgb(hex_color: str) -> str:
    value = hex_color.lstrip("#")
    return " ".join(f"{int(value[i:i + 2], 16) / 255:.3f}" for i in (0, 2, 4))


def scenery_boxes(target_enu_m: Optional[Sequence[float]] = None) -> list[Box]:
    """Return (name, east, north, up, width, depth, height, colour) for every visual."""
    boxes: list[Box] = []
    for east in range(-SCENERY_HALF_EXTENT_M, SCENERY_HALF_EXTENT_M + 1, TILE_SPACING_M):
        for north in range(-SCENERY_HALF_EXTENT_M, SCENERY_HALF_EXTENT_M + 1, TILE_SPACING_M):
            alternating = ((east + north) // TILE_SPACING_M) % 2 == 0
            name = f"{east}_{north}".replace("-", "m")
            boxes.append((f"tile_{name}", east, north, 0.0, 38, 38, 0.2, "#345748" if alternating else "#3b6150"))
            if east % BLOCK_SPACING_M == 0 and north % BLOCK_SPACING_M == 0:
                boxes.append((f"block_{name}", east + 8, north + 6, 2.0, 10, 8, 4, "#6388a5" if alternating else "#8096a5"))
    if target_enu_m is not None:
        east, north, up = (float(v) for v in target_enu_m)
        boxes.append(("target", east, north, up, 3, 3, 2, "#ffb534"))
    return boxes


def _visual(box: Box) -> str:
    name, east, north, up, width, depth, height, color = box
    rgb = _rgb(color)
    return (
        f'<visual name="{name}"><pose>{east:g} {north:g} {up:g} 0 0 0</pose>'
        f"<geometry><box><size>{width:g} {depth:g} {height:g}</size></box></geometry>"
        f"<material><ambient>{rgb} 1</ambient><diffuse>{rgb} 1</diffuse><specular>0 0 0 1</specular></material>"
        "</visual>"
    )


# PX4's own default simulator origin, used when no route supplies a takeoff point.
DEFAULT_HOME = (47.397971057728974, 8.546163739800146)


def build_route_world_sdf(
    home: Optional[Tuple[float, float]] = None,
    target_enu_m: Optional[Sequence[float]] = None,
    boxes: Optional[Iterable[Box]] = None,
    imagery_visuals: Optional[Sequence[str]] = None,
) -> str:
    """Return the world SDF with its origin at home (latitude, longitude in degrees).

    imagery_visuals (see sim_gazebo_scenery.tile_visual) replace the checkerboard and blocks.
    """
    latitude_deg, longitude_deg = home if home is not None else DEFAULT_HOME
    if imagery_visuals is not None and boxes is None:
        boxes = [box for box in scenery_boxes(target_enu_m) if box[0] == "target"]
    visuals = "\n        ".join(
        [*(imagery_visuals or ()), *(_visual(box) for box in (boxes if boxes is not None else scenery_boxes(target_enu_m)))]
    )
    ground = _rgb("#284839")
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<sdf version="1.9">
  <world name="{WORLD_NAME}">
    <physics type="ode">
      <max_step_size>0.004</max_step_size>
      <real_time_factor>1.0</real_time_factor>
      <real_time_update_rate>250</real_time_update_rate>
    </physics>
    <gravity>0 0 -9.8</gravity>
    <magnetic_field>6e-06 2.3e-05 -4.2e-05</magnetic_field>
    <atmosphere type="adiabatic"/>
    <scene>
      <grid>false</grid>
      <ambient>0.6 0.6 0.6 1</ambient>
      <background>0.431 0.588 0.729 1</background>
      <shadows>false</shadows>
    </scene>
    <model name="ground_plane">
      <static>true</static>
      <link name="link">
        <collision name="collision">
          <geometry><plane><normal>0 0 1</normal><size>1 1</size></plane></geometry>
        </collision>
        <visual name="visual">
          <geometry><plane><normal>0 0 1</normal><size>24000 24000</size></plane></geometry>
          <material><ambient>{ground} 1</ambient><diffuse>{ground} 1</diffuse><specular>0 0 0 1</specular></material>
        </visual>
      </link>
    </model>
    <model name="scenery">
      <static>true</static>
      <link name="link">
        {visuals}
      </link>
    </model>
    <light name="sun" type="directional">
      <pose>0 0 500 0 0 0</pose>
      <cast_shadows>false</cast_shadows>
      <intensity>1</intensity>
      <direction>0.001 0.625 -0.78</direction>
      <diffuse>0.904 0.904 0.904 1</diffuse>
      <specular>0.271 0.271 0.271 1</specular>
    </light>
    <spherical_coordinates>
      <surface_model>EARTH_WGS84</surface_model>
      <world_frame_orientation>ENU</world_frame_orientation>
      <latitude_deg>{latitude_deg!r}</latitude_deg>
      <longitude_deg>{longitude_deg!r}</longitude_deg>
      <elevation>0</elevation>
    </spherical_coordinates>
  </world>
</sdf>
"""
