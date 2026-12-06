"""Unit tests for real-location scenery: tile planning, fetching, the world file and fallback."""

import http.client
import io
import tempfile
import unittest
import urllib.error
import xml.etree.ElementTree as ET
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

from scripts import sim1_run_route, sim_gazebo_scenery
from scripts.sim1_run_route import parse_args, px4_container_command, write_gazebo_world
from scripts.sim_gazebo_scenery import (
    CONTAINER_SCENERY_DIR,
    MAX_TILES,
    SCENERY_HALF_EXTENT_M,
    SceneryError,
    ScenerySource,
    fetch_tiles,
    plan_tiles,
    scenery_source,
    tile_visual,
)
from scripts.sim_gazebo_world import build_route_world_sdf

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 32
ROUTE = '[{"lat": 47.397742, "lon": 8.545594}, {"lat": 47.398342, "lon": 8.545594}]'
SOURCE = ScenerySource("https://tiles.example/{z}/{x}/{y}.jpg?key=secret-key", 18, "Example imagery")


class FakeResponse(io.BytesIO):
    def __enter__(self) -> "FakeResponse":
        return self

    def __exit__(self, *exc: object) -> None:
        self.close()


class TestScenerySource(unittest.TestCase):
    def test_uses_the_maptiler_key(self) -> None:
        source = scenery_source({"MAPTILER_API_KEY": "a&b"})
        self.assertEqual(source.url_template, "https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=a%26b")
        self.assertIn("MapTiler", source.attribution)
        self.assertEqual(source.zoom, 18)

    def test_custom_source_overrides_the_key(self) -> None:
        source = scenery_source({
            "MAPTILER_API_KEY": "k",
            "SIM_SCENERY_TILE_URL": "https://tiles.example/{z}/{y}/{x}",
            "SIM_SCENERY_ZOOM": "16",
            "SIM_SCENERY_ATTRIBUTION": "Example",
        })
        self.assertEqual(source, ScenerySource("https://tiles.example/{z}/{y}/{x}", 16, "Example"))

    def test_rejects_missing_or_unsafe_configuration(self) -> None:
        for env in (
            {},
            {"SIM_SCENERY_TILE_URL": "http://tiles.example/{z}/{x}/{y}"},
            {"SIM_SCENERY_TILE_URL": "https://tiles.example/{z}/{x}"},
            {"SIM_SCENERY_TILE_URL": "https://[tiles.example/{z}/{x}/{y}"},
            {"MAPTILER_API_KEY": "k", "SIM_SCENERY_ZOOM": "many"},
            {"MAPTILER_API_KEY": "k", "SIM_SCENERY_ZOOM": "30"},
        ):
            with self.assertRaises(SceneryError):
                scenery_source(env)


class TestTilePlan(unittest.TestCase):
    def test_tiles_cover_the_area_around_home_without_gaps(self) -> None:
        tiles = plan_tiles((47.397742, 8.545594))
        self.assertLessEqual(len(tiles), MAX_TILES)
        size = tiles[0].width_m
        self.assertAlmostEqual(size, 103.5, delta=0.5)
        easts = sorted({round(tile.east_m, 3) for tile in tiles})
        norths = sorted({round(tile.north_m, 3) for tile in tiles})
        self.assertEqual(len(easts) * len(norths), len(tiles))
        for values in (easts, norths):
            self.assertLessEqual(values[0] - size / 2, -SCENERY_HALF_EXTENT_M)
            self.assertGreaterEqual(values[-1] + size / 2, SCENERY_HALF_EXTENT_M)
            for left, right in zip(values, values[1:]):
                self.assertAlmostEqual(right - left, size, places=2)

    def test_tile_containing_home_is_placed_over_it(self) -> None:
        # Tile 18/137294/91776 spans longitude 8.54507..8.54645 and latitude 47.39723..47.39816.
        tile = next(tile for tile in plan_tiles((47.397742, 8.545594)) if (tile.x, tile.y) == (137294, 91776))
        self.assertLess(abs(tile.east_m), tile.width_m / 2)
        self.assertLess(abs(tile.north_m), tile.height_m / 2)
        north_tile = next(t for t in plan_tiles((47.397742, 8.545594)) if (t.x, t.y) == (137294, 91775))
        east_tile = next(t for t in plan_tiles((47.397742, 8.545594)) if (t.x, t.y) == (137295, 91776))
        self.assertGreater(north_tile.north_m, tile.north_m)
        self.assertGreater(east_tile.east_m, tile.east_m)

    def test_zoom_drops_where_tiles_cover_less_ground(self) -> None:
        tiles = plan_tiles((80.0, 10.0))
        self.assertLessEqual(len(tiles), MAX_TILES)
        self.assertLess(tiles[0].z, 18)

    def test_columns_wrap_at_the_antimeridian(self) -> None:
        tiles = plan_tiles((0.0, 179.9999))
        columns = {tile.x for tile in tiles}
        self.assertIn(0, columns)
        self.assertIn(2 ** 18 - 1, columns)
        self.assertTrue(all(abs(tile.east_m) < 2 * SCENERY_HALF_EXTENT_M for tile in tiles))

    def test_rejects_the_poles(self) -> None:
        with self.assertRaises(SceneryError):
            plan_tiles((89.0, 0.0))


class TestFetchTiles(unittest.TestCase):
    def test_writes_every_tile(self) -> None:
        tiles = plan_tiles((47.397742, 8.545594))
        requested = []

        def urlopen(request: object, timeout: float) -> FakeResponse:
            requested.append(request.full_url)  # type: ignore[attr-defined]
            return FakeResponse(JPEG)

        with tempfile.TemporaryDirectory() as directory, mock.patch.object(sim_gazebo_scenery.urllib.request, "urlopen", urlopen):
            fetch_tiles(SOURCE, tiles, Path(directory))
            self.assertEqual(sorted(path.name for path in Path(directory).iterdir()), sorted(tile.filename for tile in tiles))
        self.assertIn(f"https://tiles.example/18/{tiles[0].x}/{tiles[0].y}.jpg?key=secret-key", requested)

    def test_errors_never_carry_the_url_or_key(self) -> None:
        tiles = plan_tiles((47.397742, 8.545594))[:1]
        failures = (
            urllib.error.HTTPError("https://tiles.example/?key=secret-key", 403, "Forbidden", None, None),  # type: ignore[arg-type]
            urllib.error.URLError("https://tiles.example/?key=secret-key unreachable"),
            http.client.IncompleteRead(b"https://tiles.example/?key=secret-key"),
        )
        for failure in failures:
            with tempfile.TemporaryDirectory() as directory, mock.patch.object(sim_gazebo_scenery.urllib.request, "urlopen", side_effect=failure):
                with self.assertRaises(SceneryError) as raised:
                    fetch_tiles(SOURCE, tiles, Path(directory))
            self.assertNotIn("secret-key", str(raised.exception))
            self.assertNotIn("tiles.example", str(raised.exception))

    def test_rejects_responses_that_are_not_jpeg(self) -> None:
        tiles = plan_tiles((47.397742, 8.545594))[:1]
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(
            sim_gazebo_scenery.urllib.request, "urlopen", lambda request, timeout: FakeResponse(b"<html>Invalid key</html>")
        ):
            with self.assertRaises(SceneryError):
                fetch_tiles(SOURCE, tiles, Path(directory))


class TestRealSceneryWorld(unittest.TestCase):
    def test_imagery_replaces_blocks_and_stays_local(self) -> None:
        tiles = plan_tiles((47.397742, 8.545594))
        sdf = build_route_world_sdf((47.397742, 8.545594), imagery_visuals=[tile_visual(tile) for tile in tiles])
        world = ET.fromstring(sdf).find("world")
        assert world is not None
        names = [visual.get("name") or "" for visual in world.findall("model[@name='scenery']/link/visual")]
        self.assertEqual(len(names), len(tiles))
        self.assertTrue(all(name.startswith("imagery_") for name in names))
        self.assertIn(f"<albedo_map>{CONTAINER_SCENERY_DIR}/{tiles[0].filename}</albedo_map>", sdf)
        for marker in ("http://", "https://", "key="):
            self.assertNotIn(marker, sdf)

    def test_scenery_defaults_to_blocks(self) -> None:
        with mock.patch.dict("os.environ", {}, clear=False) as env:
            env.pop("SIM_SCENERY", None)
            self.assertEqual(parse_args([]).scenery, "blocks")

    def _write(self, **patches: object) -> tuple[str, object, list[tuple[str, dict]]]:
        events: list[tuple[str, dict]] = []
        args = SimpleNamespace(engine="gazebo", scenery="real", interactive=True, route_json=ROUTE)
        with tempfile.TemporaryDirectory() as directory, mock.patch.object(
            sim1_run_route, "emit_interactive", lambda kind, data: events.append((kind, data))
        ), mock.patch.multiple(sim1_run_route, **patches):
            world_file, scenery_dir = write_gazebo_world(args, Path(directory))
            return world_file.read_text(encoding="utf-8"), scenery_dir, events

    def test_real_scenery_is_fetched_and_mounted_read_only(self) -> None:
        sdf, scenery_dir, events = self._write(scenery_source=lambda: SOURCE, fetch_tiles=lambda source, tiles, directory: None)
        self.assertIsNotNone(scenery_dir)
        self.assertIn("imagery_18_", sdf)
        self.assertNotIn("block_", sdf)
        self.assertIn(("scenery", {"kind": "imagery", "attribution": "Example imagery"}), events)
        args = SimpleNamespace(engine="gazebo", docker_image="unused")
        command = px4_container_command(args, "px4", "client", Path("/tmp/route.sdf"), Path("/tmp/scenery"))
        self.assertIn(f"/tmp/scenery:{CONTAINER_SCENERY_DIR}:ro", command)
        self.assertNotIn("-p", command)

    def test_failed_fetch_falls_back_to_blocks(self) -> None:
        def fail(source: object, tiles: object, directory: object) -> None:
            raise SceneryError("The imagery provider answered HTTP 403.")

        sdf, scenery_dir, events = self._write(scenery_source=lambda: SOURCE, fetch_tiles=fail)
        self.assertIsNone(scenery_dir)
        self.assertIn("block_", sdf)
        self.assertNotIn("imagery_", sdf)
        self.assertEqual(events, [("event", {"label": "Real scenery unavailable, using the block world: The imagery provider answered HTTP 403."})])


if __name__ == "__main__":
    unittest.main()
