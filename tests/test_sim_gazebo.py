"""Unit tests for the optional Gazebo simulator engine: world generation and Docker arguments."""

import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from types import SimpleNamespace

from scripts.sim1_run_route import (
    GAZEBO_IMAGE,
    SimulatorError,
    effective_motion_timeout,
    gazebo_home,
    parse_args,
    px4_container_command,
)
from scripts.sim_gazebo_world import DEFAULT_HOME, WORLD_NAME, build_route_world_sdf, scenery_boxes


class TestGazeboWorld(unittest.TestCase):
    def test_world_is_well_formed_and_uses_route_home(self) -> None:
        world = ET.fromstring(build_route_world_sdf((42.4534, -76.4735))).find("world")
        assert world is not None
        self.assertEqual(world.get("name"), WORLD_NAME)
        self.assertEqual(float(world.findtext("spherical_coordinates/latitude_deg") or "nan"), 42.4534)
        self.assertEqual(float(world.findtext("spherical_coordinates/longitude_deg") or "nan"), -76.4735)
        self.assertEqual(world.findtext("spherical_coordinates/world_frame_orientation"), "ENU")

    def test_world_defaults_to_px4_home(self) -> None:
        world = ET.fromstring(build_route_world_sdf()).find("world")
        assert world is not None
        self.assertEqual(float(world.findtext("spherical_coordinates/latitude_deg") or "nan"), DEFAULT_HOME[0])

    def test_world_references_no_remote_assets(self) -> None:
        sdf = build_route_world_sdf()
        for marker in ("http://", "https://", "fuel", "<uri>", "<include>"):
            self.assertNotIn(marker, sdf.lower())

    def test_scenery_matches_preview_layout(self) -> None:
        boxes = scenery_boxes()
        self.assertEqual(sum(1 for box in boxes if box[0].startswith("tile_")), 21 * 21)
        self.assertEqual(sum(1 for box in boxes if box[0].startswith("block_")), 11 * 11)
        self.assertEqual(len({box[0] for box in boxes}), len(boxes))
        target = scenery_boxes((12.0, -30.0, 1.0))[-1]
        self.assertEqual(target[:4], ("target", 12.0, -30.0, 1.0))


class TestGazeboEngineSelection(unittest.TestCase):
    def test_engine_defaults_to_sih(self) -> None:
        self.assertEqual(parse_args([]).engine, "sih")
        self.assertEqual(parse_args(["--engine", "gazebo"]).engine, "gazebo")

    def test_sih_command_is_unchanged(self) -> None:
        args = SimpleNamespace(engine="sih", docker_image="px4io/px4-sitl:latest")
        self.assertEqual(
            px4_container_command(args, "px4", "client"),
            ["docker", "run", "-dt", "--rm", "--name", "px4", "--network", "container:client", "px4io/px4-sitl:latest"],
        )

    def test_gazebo_command_mounts_world_read_only_without_ports(self) -> None:
        args = SimpleNamespace(engine="gazebo", docker_image="px4io/px4-sitl:latest")
        cmd = px4_container_command(args, "px4", "client", Path("/tmp/w/route.sdf"))
        self.assertEqual(cmd[-1], GAZEBO_IMAGE)
        self.assertIn("container:client", cmd)
        self.assertIn(f"/tmp/w/route.sdf:/opt/px4-gazebo/share/gz/worlds/{WORLD_NAME}.sdf:ro", cmd)
        self.assertIn(f"PX4_GZ_WORLD={WORLD_NAME}", cmd)
        for flag in ("-p", "--publish", "--privileged", "--network=host"):
            self.assertNotIn(flag, cmd)

    def test_gazebo_command_requires_world(self) -> None:
        with self.assertRaises(SimulatorError):
            px4_container_command(SimpleNamespace(engine="gazebo", docker_image="x"), "px4", "client")

    def test_home_comes_from_first_waypoint(self) -> None:
        self.assertIsNone(gazebo_home(None))
        self.assertEqual(
            gazebo_home('[{"latitudeDeg": 42.4534, "longitudeDeg": -76.4735}, {"latitudeDeg": 42.5, "longitudeDeg": -76.5}]'),
            (42.4534, -76.4735),
        )
        self.assertEqual(gazebo_home('[{"latitude_deg": 1.5, "longitude_deg": 2.5}]'), (1.5, 2.5))
        self.assertEqual(gazebo_home('[{"lat": 1.5, "lon": 2.5}]'), (1.5, 2.5))
        for bad in ("[]", "[1]", "{}", "not json", '[{"latitudeDeg": 95, "longitudeDeg": 0}]', '[{"latitudeDeg": "x", "longitudeDeg": 0}]'):
            with self.assertRaises(SimulatorError):
                gazebo_home(bad)

    def test_climb_allowance_applies_only_to_gazebo(self) -> None:
        self.assertEqual(effective_motion_timeout(SimpleNamespace(engine="sih", motion_timeout=20.0, alt=40.0)), 20.0)
        self.assertEqual(effective_motion_timeout(SimpleNamespace(engine="gazebo", motion_timeout=20.0, alt=40.0)), 80.0)


if __name__ == "__main__":
    unittest.main()
