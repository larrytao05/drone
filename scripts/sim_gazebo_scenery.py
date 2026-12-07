"""Fetch satellite imagery for the Gazebo world so Sensor video shows the real location.

The imagery is flat: map tiles laid on the ground around the takeoff point, with
no terrain relief and no buildings or trees. Tiles are fetched on the host before
the simulator starts, so the simulator containers stay without network access.
"""

from __future__ import annotations

import http.client
import math
import os
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import List, Mapping, NamedTuple, Optional, Tuple
from urllib.parse import quote, urlsplit

EARTH_RADIUS_M = 6378137.0
SCENERY_HALF_EXTENT_M = 300.0
DEFAULT_ZOOM = 18
MIN_ZOOM = 12
MAX_ZOOM = 20
MAX_TILES = 100
MAX_TILE_BYTES = 2_000_000
REQUEST_TIMEOUT_S = 8.0
FETCH_WORKERS = 8
MAX_MERCATOR_LATITUDE_DEG = 85.0
# Where the PX4 container sees the fetched tiles.
CONTAINER_SCENERY_DIR = "/opt/sim/scenery"
MAPTILER_TILE_URL = "https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key={key}"
MAPTILER_ATTRIBUTION = "\u00a9 MapTiler \u00a9 OpenStreetMap contributors"


class SceneryError(Exception):
    """Raised when imagery cannot be planned or fetched. Never carries the tile URL."""


class Tile(NamedTuple):
    z: int
    x: int
    y: int
    east_m: float
    north_m: float
    width_m: float
    height_m: float

    @property
    def filename(self) -> str:
        return f"{self.z}_{self.x}_{self.y}.jpg"


class ScenerySource(NamedTuple):
    url_template: str
    zoom: int
    attribution: str


def scenery_source(env: Optional[Mapping[str, str]] = None) -> ScenerySource:
    """Return the tile source from the environment, or raise SceneryError when none is configured."""
    env = os.environ if env is None else env
    template = env.get("SIM_SCENERY_TILE_URL", "").strip()
    attribution = env.get("SIM_SCENERY_ATTRIBUTION", "").strip()
    if not template:
        key = env.get("MAPTILER_API_KEY", "").strip()
        if not key:
            raise SceneryError("Real scenery needs MAPTILER_API_KEY or SIM_SCENERY_TILE_URL.")
        template = MAPTILER_TILE_URL.replace("{key}", quote(key, safe=""))
        attribution = MAPTILER_ATTRIBUTION
    try:
        parts = urlsplit(template)
        valid = parts.scheme == "https" and bool(parts.hostname)
    except ValueError:
        valid = False
    if not valid:
        raise SceneryError("The scenery tile URL must be an https URL.")
    if any(token not in template for token in ("{z}", "{x}", "{y}")):
        raise SceneryError("The scenery tile URL must contain {z}, {x} and {y}.")
    try:
        zoom = int(env.get("SIM_SCENERY_ZOOM", "").strip() or DEFAULT_ZOOM)
    except ValueError as exc:
        raise SceneryError("SIM_SCENERY_ZOOM must be a whole number.") from exc
    if not MIN_ZOOM <= zoom <= MAX_ZOOM:
        raise SceneryError(f"SIM_SCENERY_ZOOM must be between {MIN_ZOOM} and {MAX_ZOOM}.")
    return ScenerySource(template, zoom, attribution)


def _mercator_m(latitude_deg: float, longitude_deg: float) -> Tuple[float, float]:
    x = EARTH_RADIUS_M * math.radians(longitude_deg)
    y = EARTH_RADIUS_M * math.asinh(math.tan(math.radians(latitude_deg)))
    return x, y


def plan_tiles(home: Tuple[float, float], zoom: int = DEFAULT_ZOOM, half_extent_m: float = SCENERY_HALF_EXTENT_M) -> List[Tile]:
    """Return the tiles covering half_extent_m around home, placed in metres east and north of it.

    Tiles cover less ground toward the poles, so the zoom is lowered until at most MAX_TILES are needed.
    """
    latitude_deg, longitude_deg = home
    if abs(latitude_deg) > MAX_MERCATOR_LATITUDE_DEG:
        raise SceneryError("Real scenery is not available this close to a pole.")
    # Web Mercator stretches ground distance by 1 / cos(latitude).
    scale = math.cos(math.radians(latitude_deg))
    world_m = 2 * math.pi * EARTH_RADIUS_M
    home_x, home_y = _mercator_m(latitude_deg, longitude_deg)
    reach = half_extent_m / scale
    while True:
        count = 2 ** zoom
        tile_mercator_m = world_m / count
        columns = range(
            math.floor((home_x - reach + world_m / 2) / tile_mercator_m),
            math.floor((home_x + reach + world_m / 2) / tile_mercator_m) + 1,
        )
        rows = range(
            max(0, math.floor((world_m / 2 - home_y - reach) / tile_mercator_m)),
            min(count - 1, math.floor((world_m / 2 - home_y + reach) / tile_mercator_m)) + 1,
        )
        if len(columns) * len(rows) <= MAX_TILES or zoom <= MIN_ZOOM:
            break
        zoom -= 1
    size_m = tile_mercator_m * scale
    tiles = []
    for tile_column in columns:
        for tile_row in rows:
            centre_x = (tile_column + 0.5) * tile_mercator_m - world_m / 2
            centre_y = world_m / 2 - (tile_row + 0.5) * tile_mercator_m
            # Columns wrap at the antimeridian; the placement keeps the unwrapped position.
            tiles.append(Tile(zoom, tile_column % count, tile_row, (centre_x - home_x) * scale, (centre_y - home_y) * scale, size_m, size_m))
    return tiles


def _fetch_tile(url_template: str, tile: Tile, directory: Path) -> None:
    url = url_template.replace("{z}", str(tile.z)).replace("{x}", str(tile.x)).replace("{y}", str(tile.y))
    request = urllib.request.Request(url, headers={"User-Agent": "drone-simulator"})
    try:
        with urllib.request.urlopen(request, timeout=REQUEST_TIMEOUT_S) as response:
            data = response.read(MAX_TILE_BYTES + 1)
    except urllib.error.HTTPError as exc:
        raise SceneryError(f"The imagery provider answered HTTP {exc.code}.") from None
    except (OSError, ValueError, http.client.HTTPException):
        raise SceneryError("The imagery provider could not be reached.") from None
    if len(data) > MAX_TILE_BYTES:
        raise SceneryError("An imagery tile was larger than expected.")
    if not data.startswith(b"\xff\xd8\xff"):
        raise SceneryError("The imagery provider did not return JPEG tiles.")
    path = directory / tile.filename
    path.write_bytes(data)
    path.chmod(0o644)


def fetch_tiles(source: ScenerySource, tiles: List[Tile], directory: Path) -> None:
    """Download every tile into directory, or raise SceneryError; a partial set is never used."""
    with ThreadPoolExecutor(max_workers=FETCH_WORKERS) as pool:
        for _ in pool.map(lambda tile: _fetch_tile(source.url_template, tile, directory), tiles):
            pass


def tile_visual(tile: Tile) -> str:
    """Return the SDF visual that lays one tile on the ground, north up."""
    texture = f"{CONTAINER_SCENERY_DIR}/{tile.filename}"
    return (
        f'<visual name="imagery_{tile.z}_{tile.x}_{tile.y}"><pose>{tile.east_m:.3f} {tile.north_m:.3f} 0.05 0 0 0</pose>'
        f"<geometry><plane><normal>0 0 1</normal><size>{tile.width_m:.3f} {tile.height_m:.3f}</size></plane></geometry>"
        "<material><ambient>1 1 1 1</ambient><diffuse>1 1 1 1</diffuse><specular>0 0 0 1</specular>"
        f"<pbr><metal><albedo_map>{texture}</albedo_map><roughness>1</roughness><metalness>0</metalness></metal></pbr></material>"
        "</visual>"
    )
