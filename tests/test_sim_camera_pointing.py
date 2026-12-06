"""Unit tests for pointing the simulated gimbal camera from the planned framing."""

import asyncio
import json
import sys
import types
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from scripts.sim_camera_pointing import (
    PointingController,
    camera_attitude,
    desired_pointing,
    on_target,
    parse_camera_framing,
    run_camera_pointing,
    wrap_deg,
)

FIXED = {"kind": "fixed", "headingDeg": 270, "gimbalPitchDeg": -30}
TARGET = {"kind": "face-target", "target": {"coordinate": {"latitudeDeg": 47.4, "longitudeDeg": 8.5}, "heightAboveTakeoffM": 5}}


def fake_gimbal_module() -> types.ModuleType:
    module = types.ModuleType("mavsdk_grpc.gimbal")
    module.ControlMode = SimpleNamespace(PRIMARY="primary")
    module.GimbalMode = SimpleNamespace(YAW_LOCK="yaw_lock")
    module.SendMode = SimpleNamespace(ONCE="once")
    return module


def fake_drone(gimbal_ids: list[int], attitudes: list[object] = ()) -> SimpleNamespace:
    async def gimbal_list():
        if gimbal_ids:
            yield SimpleNamespace(gimbals=[SimpleNamespace(gimbal_id=i) for i in gimbal_ids])
        else:
            await asyncio.sleep(3600)

    async def attitude():
        for sample in attitudes:
            yield sample
        await asyncio.sleep(3600)

    async def heading():
        yield SimpleNamespace(heading_deg=0.0)
        await asyncio.sleep(3600)

    return SimpleNamespace(telemetry=SimpleNamespace(heading=heading), gimbal=SimpleNamespace(
        gimbal_list=gimbal_list, attitude=attitude,
        take_control=AsyncMock(), set_angles=AsyncMock(),
    ))


class TestCameraFraming(unittest.TestCase):
    def test_parses_both_framing_kinds(self) -> None:
        self.assertIsNone(parse_camera_framing(None))
        self.assertEqual(parse_camera_framing(json.dumps(FIXED)), {"kind": "fixed", "heading_deg": 270.0, "pitch_deg": -30.0})
        self.assertEqual(parse_camera_framing(json.dumps(TARGET)), {"kind": "face-target", "lat": 47.4, "lon": 8.5, "height_m": 5.0})

    def test_rejects_invalid_framing(self) -> None:
        for bad in ("not json", "[]", '{"kind":"orbit"}', '{"kind":"fixed","headingDeg":360,"gimbalPitchDeg":0}',
                    '{"kind":"fixed","headingDeg":0,"gimbalPitchDeg":-91}', '{"kind":"face-target","target":{}}'):
            with self.assertRaises(ValueError):
                parse_camera_framing(bad)

    def test_reads_measured_attitude_as_compass_heading(self) -> None:
        self.assertEqual(wrap_deg(270.0), -90.0)
        sample = SimpleNamespace(euler_angle_north=SimpleNamespace(yaw_deg=-90.0, pitch_deg=-30.0))
        self.assertEqual(camera_attitude(sample), {"heading_deg": 270.0, "pitch_deg": -30.0})
        self.assertIsNone(camera_attitude(SimpleNamespace(euler_angle_north=SimpleNamespace(yaw_deg=float("nan"), pitch_deg=0.0))))

    def test_fixed_framing_ignores_position(self) -> None:
        framing = parse_camera_framing(json.dumps(FIXED))
        self.assertEqual(desired_pointing(framing, None), {"heading_deg": 270.0, "pitch_deg": -30.0})

    def test_face_target_points_from_the_aircraft_to_the_target(self) -> None:
        framing = parse_camera_framing(json.dumps(TARGET))
        self.assertIsNone(desired_pointing(framing, None))
        # 100 m south of the target and 100 m above it: look north, 45 degrees down.
        south = {"lat": 47.4 - 100.0 / 111194.9, "lon": 8.5, "alt_m": 105.0}
        desired = desired_pointing(framing, south)
        self.assertAlmostEqual(wrap_deg(desired["heading_deg"]), 0.0, places=3)
        self.assertAlmostEqual(desired["pitch_deg"], -45.0, places=1)
        west = {"lat": 47.4, "lon": 8.5 - 0.001, "alt_m": 5.0}
        desired = desired_pointing(framing, west)
        self.assertAlmostEqual(desired["heading_deg"], 90.0, places=3)
        self.assertAlmostEqual(desired["pitch_deg"], 0.0, places=3)
        above = desired_pointing(framing, {"lat": 47.4, "lon": 8.5, "alt_m": 30.0})
        self.assertEqual(above, {"heading_deg": None, "pitch_deg": -90.0})

    def test_face_target_takes_the_short_way_across_the_antimeridian(self) -> None:
        framing = {"kind": "face-target", "lat": 0.0, "lon": -179.9995, "height_m": 0.0}
        desired = desired_pointing(framing, {"lat": 0.0, "lon": 179.9995, "alt_m": 0.0})
        self.assertAlmostEqual(desired["heading_deg"], 90.0, places=3)

    def test_controller_learns_the_gimbal_yaw_frame(self) -> None:
        controller = PointingController()
        desired = {"heading_deg": 270.0, "pitch_deg": -30.0}
        self.assertEqual(controller.next_command(desired, {"heading_deg": 90.0, "pitch_deg": 0.0}), {"yaw_deg": -90.0, "pitch_deg": -30.0})
        # Still slewing: no correction yet.
        self.assertEqual(controller.next_command(desired, {"heading_deg": 40.0, "pitch_deg": -20.0})["yaw_deg"], -90.0)
        # Settled 90 degrees off the command: the offset is learned and the command corrected.
        controller.next_command(desired, {"heading_deg": 0.0, "pitch_deg": -30.0})
        self.assertEqual(controller.next_command(desired, {"heading_deg": 0.0, "pitch_deg": -30.0})["yaw_deg"], 180.0 - 360.0)
        self.assertEqual(controller.yaw_offset_deg, 90.0)
        # The aircraft turns 90 degrees: the command follows at once, with the offset unchanged.
        self.assertEqual(controller.next_command(desired, {"heading_deg": 0.0, "pitch_deg": -30.0}, 90.0)["yaw_deg"], 90.0)
        self.assertEqual(controller.yaw_offset_deg, 90.0)
        controller.next_command(desired, {"heading_deg": 270.0, "pitch_deg": -30.0}, 90.0)
        self.assertEqual(controller.next_command(desired, {"heading_deg": 270.0, "pitch_deg": -30.0}, 90.0)["yaw_deg"], 90.0)
        controller.next_command(desired, {"heading_deg": 270.0, "pitch_deg": -30.0}, 0.0)
        # Returned to neutral by the autopilot (pitch off the command): the offset is kept.
        controller.next_command(desired, {"heading_deg": 5.0, "pitch_deg": 0.0})
        controller.next_command(desired, {"heading_deg": 5.0, "pitch_deg": 0.0})
        self.assertEqual(controller.yaw_offset_deg, 90.0)

    def test_controller_does_not_swing_round_when_the_yaw_wraps_behind_the_aircraft(self) -> None:
        controller = PointingController()
        self.assertEqual(controller.next_command({"heading_deg": 174.0, "pitch_deg": 0.0}, None)["yaw_deg"], 174.0)
        self.assertEqual(controller.next_command({"heading_deg": 182.0, "pitch_deg": 0.0}, None)["yaw_deg"], 179.9)
        self.assertEqual(controller.next_command({"heading_deg": 190.0, "pitch_deg": 0.0}, None)["yaw_deg"], -170.0)

    def test_on_target_tolerance(self) -> None:
        desired = {"heading_deg": 359.0, "pitch_deg": -30.0}
        self.assertTrue(on_target(desired, {"heading_deg": 1.0, "pitch_deg": -31.0}))
        self.assertFalse(on_target(desired, {"heading_deg": 10.0, "pitch_deg": -30.0}))
        self.assertFalse(on_target(desired, None))


class TestRunCameraPointing(unittest.IsolatedAsyncioTestCase):
    def setUp(self) -> None:
        self._saved = sys.modules.get("mavsdk_grpc.gimbal")
        sys.modules.setdefault("mavsdk_grpc", types.ModuleType("mavsdk_grpc"))
        sys.modules["mavsdk_grpc.gimbal"] = fake_gimbal_module()
        self.events: list[str] = []
        self.latest: dict[str, float] = {}

    def tearDown(self) -> None:
        if self._saved is None:
            sys.modules.pop("mavsdk_grpc.gimbal", None)
        else:
            sys.modules["mavsdk_grpc.gimbal"] = self._saved

    async def run_for(self, drone: SimpleNamespace, framing: object, seconds: float = 0.08) -> None:
        task = asyncio.create_task(run_camera_pointing(drone, framing, self.latest, lambda: None, self.events.append, interval_s=0.01))
        await asyncio.sleep(seconds)
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)

    async def test_resends_the_fixed_framing_and_reports_when_on_it(self) -> None:
        sample = SimpleNamespace(euler_angle_north=SimpleNamespace(yaw_deg=-90.0, pitch_deg=-30.0))
        drone = fake_drone([1], [sample])
        await self.run_for(drone, parse_camera_framing(json.dumps(FIXED)))
        drone.gimbal.take_control.assert_awaited_once_with(1, "primary")
        self.assertGreater(drone.gimbal.set_angles.await_count, 2)
        self.assertEqual(drone.gimbal.set_angles.await_args_list[0].args, (1, 0.0, -30.0, -90.0, "yaw_lock", "once"))
        self.assertEqual(self.events, ["Camera is on the planned framing"])
        self.assertEqual(self.latest, {"heading_deg": 270.0, "pitch_deg": -30.0})

    async def test_without_framing_only_measures(self) -> None:
        sample = SimpleNamespace(euler_angle_north=SimpleNamespace(yaw_deg=10.0, pitch_deg=0.0))
        drone = fake_drone([1], [sample])
        await self.run_for(drone, None)
        drone.gimbal.take_control.assert_not_awaited()
        drone.gimbal.set_angles.assert_not_awaited()
        self.assertEqual(self.latest, {"heading_deg": 10.0, "pitch_deg": 0.0})

    async def test_face_target_waits_for_a_position(self) -> None:
        drone = fake_drone([1])
        await self.run_for(drone, parse_camera_framing(json.dumps(TARGET)))
        drone.gimbal.set_angles.assert_not_awaited()

    async def test_without_a_gimbal_nothing_is_commanded(self) -> None:
        import scripts.sim_camera_pointing as pointing
        saved, pointing.GIMBAL_DISCOVERY_TIMEOUT_S = pointing.GIMBAL_DISCOVERY_TIMEOUT_S, 0.01
        try:
            drone = fake_drone([])
            await self.run_for(drone, parse_camera_framing(json.dumps(FIXED)))
        finally:
            pointing.GIMBAL_DISCOVERY_TIMEOUT_S = saved
        drone.gimbal.take_control.assert_not_awaited()
        self.assertEqual(self.events, [])

    async def test_a_rejected_command_is_reported_once_and_retried(self) -> None:
        drone = fake_drone([1])
        drone.gimbal.set_angles.side_effect = RuntimeError("denied")
        await self.run_for(drone, parse_camera_framing(json.dumps(FIXED)))
        self.assertEqual(self.events, ["Camera pointing failed: RuntimeError"])
        self.assertGreater(drone.gimbal.set_angles.await_count, 1)


if __name__ == "__main__":
    unittest.main()
