"""Point the simulated gimbal camera from the route's planned framing and read back where it points."""

import asyncio
import json
import math
import os
import sys
from typing import Any, Callable, Dict, Optional

GIMBAL_DISCOVERY_TIMEOUT_S = 5.0
GIMBAL_COMMAND_TIMEOUT_S = 5.0
COMMAND_INTERVAL_S = 0.5
EARTH_RADIUS_M = 6371000.0
SETTLED_DEG = 0.5
ON_COMMAND_DEG = 2.0
ON_TARGET_DEG = 3.0
OFFSET_DEADBAND_DEG = 1.0
REAR_STOP_DEG = 175.0
FAILURES_BEFORE_REPORT = 3


def parse_camera_framing(raw: Optional[str]) -> Optional[Dict[str, Any]]:
    """Validate --camera-framing JSON: fixed heading and pitch, or a target to face."""
    if not raw:
        return None
    try:
        framing = json.loads(raw)
        kind = framing["kind"]
        if kind == "fixed":
            heading = float(framing["headingDeg"])
            pitch = float(framing["gimbalPitchDeg"])
            if not (0.0 <= heading < 360.0 and -90.0 <= pitch <= 90.0):
                raise ValueError("heading or pitch out of range")
            return {"kind": "fixed", "heading_deg": heading, "pitch_deg": pitch}
        if kind == "face-target":
            target = framing["target"]
            lat = float(target["coordinate"]["latitudeDeg"])
            lon = float(target["coordinate"]["longitudeDeg"])
            height = float(target["heightAboveTakeoffM"])
            if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0 and math.isfinite(height)):
                raise ValueError("target out of range")
            return {"kind": "face-target", "lat": lat, "lon": lon, "height_m": height}
        raise ValueError(f"unknown kind {kind!r}")
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError(f"Invalid camera framing: {exc}") from exc


def camera_attitude(attitude: Any) -> Optional[Dict[str, float]]:
    """Compass heading and pitch of the camera from a gimbal attitude sample."""
    euler = getattr(attitude, "euler_angle_north", None)
    yaw = getattr(euler, "yaw_deg", None)
    pitch = getattr(euler, "pitch_deg", None)
    if yaw is None or pitch is None or not (math.isfinite(yaw) and math.isfinite(pitch)):
        return None
    return {"heading_deg": yaw % 360.0, "pitch_deg": max(-90.0, min(90.0, pitch))}


def wrap_deg(angle_deg: float) -> float:
    """Angle folded into -180..180."""
    return (angle_deg + 180.0) % 360.0 - 180.0


def desired_pointing(framing: Dict[str, Any], position: Optional[Dict[str, float]]) -> Optional[Dict[str, float]]:
    """Compass heading and pitch the framing asks for; a face-target framing needs the aircraft position."""
    if framing["kind"] == "fixed":
        return {"heading_deg": framing["heading_deg"], "pitch_deg": framing["pitch_deg"]}
    if not position:
        return None
    lat = math.radians(position["lat"])
    north_m = math.radians(framing["lat"] - position["lat"]) * EARTH_RADIUS_M
    east_m = math.radians(wrap_deg(framing["lon"] - position["lon"])) * EARTH_RADIUS_M * math.cos(lat)
    ground_m = math.hypot(north_m, east_m)
    up_m = framing["height_m"] - position["alt_m"]
    if ground_m < 0.5 and abs(up_m) < 0.5:
        return None
    heading = math.degrees(math.atan2(east_m, north_m)) % 360.0 if ground_m >= 0.5 else None
    pitch = max(-90.0, min(90.0, math.degrees(math.atan2(up_m, ground_m))))
    return {"heading_deg": heading, "pitch_deg": pitch}  # heading None: straight above or below, keep the yaw


class PointingController:
    """Turns the desired pointing into gimbal commands, corrected by what the gimbal measures.

    PX4's Gazebo gimbal takes yaw relative to the aircraft's heading plus a constant, whatever
    frame the command names. The command therefore subtracts the aircraft heading, and the constant
    is learned from the measured heading whenever gimbal and aircraft have settled on a command.
    """

    def __init__(self) -> None:
        self.yaw_offset_deg = 0.0
        self.last_command: Optional[Dict[str, float]] = None
        self.last_measured: Optional[Dict[str, float]] = None
        self.last_vehicle_deg = 0.0

    def next_command(
        self, desired: Dict[str, Any], measured: Optional[Dict[str, float]], vehicle_heading_deg: float = 0.0,
    ) -> Dict[str, float]:
        if measured and self.last_command and self.last_measured:
            settled = (
                abs(wrap_deg(measured["heading_deg"] - self.last_measured["heading_deg"])) < SETTLED_DEG
                and abs(wrap_deg(vehicle_heading_deg - self.last_vehicle_deg)) < SETTLED_DEG
                and abs(measured["pitch_deg"] - self.last_command["pitch_deg"]) < ON_COMMAND_DEG
            )
            offset = wrap_deg(measured["heading_deg"] - self.last_command["yaw_deg"] - vehicle_heading_deg)
            if settled and abs(wrap_deg(offset - self.yaw_offset_deg)) > OFFSET_DEADBAND_DEG:
                self.yaw_offset_deg = offset
        self.last_measured = dict(measured) if measured else None
        self.last_vehicle_deg = vehicle_heading_deg
        heading = desired["heading_deg"]
        if heading is None:
            yaw = self.last_command["yaw_deg"] if self.last_command else 0.0
        else:
            yaw = wrap_deg(heading - self.yaw_offset_deg - vehicle_heading_deg)
            last_yaw = self.last_command["yaw_deg"] if self.last_command else yaw
            if abs(yaw) > REAR_STOP_DEG and abs(last_yaw) > 90.0 and yaw * last_yaw < 0:
                # Straight behind the aircraft the yaw wraps; stay on one side rather than swing all the way round.
                yaw = math.copysign(179.9, last_yaw)
        self.last_command = {"yaw_deg": yaw, "pitch_deg": desired["pitch_deg"]}
        return self.last_command


def on_target(desired: Dict[str, Any], measured: Optional[Dict[str, float]]) -> bool:
    if not measured:
        return False
    heading_ok = desired["heading_deg"] is None or abs(wrap_deg(measured["heading_deg"] - desired["heading_deg"])) <= ON_TARGET_DEG
    return heading_ok and abs(measured["pitch_deg"] - desired["pitch_deg"]) <= ON_TARGET_DEG


async def _first(stream: Any, timeout: float) -> Any:
    async def read() -> Any:
        async for sample in stream:
            return sample
        raise StopAsyncIteration
    return await asyncio.wait_for(read(), timeout)


async def _track_attitude(drone: Any, latest: Dict[str, float]) -> None:
    try:
        async for attitude in drone.gimbal.attitude():
            sample = camera_attitude(attitude)
            if sample:
                latest.update(sample)
    except asyncio.CancelledError:
        raise
    except Exception:
        latest.clear()


async def _track_vehicle_heading(drone: Any, latest: Dict[str, float]) -> None:
    try:
        async for heading in drone.telemetry.heading():
            value = getattr(heading, "heading_deg", None)
            if value is not None and math.isfinite(value):
                latest["deg"] = value
    except asyncio.CancelledError:
        raise
    except Exception:
        latest.clear()


async def run_camera_pointing(
    drone: Any,
    framing: Optional[Dict[str, Any]],
    latest: Dict[str, float],
    position: Callable[[], Optional[Dict[str, float]]],
    report: Callable[[str], None],
    interval_s: float = COMMAND_INTERVAL_S,
) -> None:
    """Until cancelled: keep `latest` at the measured camera heading and pitch, and hold the gimbal on the framing.

    The command is resent every interval because PX4 returns the gimbal to neutral on flight mode changes.
    Does nothing when the simulator has no gimbal. A pointing failure never ends the flight.
    """
    try:
        from mavsdk_grpc.gimbal import ControlMode, GimbalMode, SendMode
    except ImportError:
        from mavsdk.gimbal import ControlMode, GimbalMode, SendMode  # type: ignore[no-redef]

    try:
        gimbals = (await _first(drone.gimbal.gimbal_list(), GIMBAL_DISCOVERY_TIMEOUT_S)).gimbals
    except (asyncio.TimeoutError, StopAsyncIteration):
        gimbals = []
    if not gimbals:
        return
    gimbal_id = gimbals[0].gimbal_id
    vehicle: Dict[str, float] = {}
    trackers = [asyncio.create_task(_track_attitude(drone, latest))]
    try:
        if framing is None:
            await trackers[0]
            return
        trackers.append(asyncio.create_task(_track_vehicle_heading(drone, vehicle)))
        controller = PointingController()
        in_control = False
        state = ""
        failures = 0
        while True:
            desired = desired_pointing(framing, position())
            if desired is not None:
                try:
                    if not in_control:
                        await asyncio.wait_for(drone.gimbal.take_control(gimbal_id, ControlMode.PRIMARY), GIMBAL_COMMAND_TIMEOUT_S)
                        in_control = True
                    command = controller.next_command(desired, dict(latest) if latest else None, vehicle.get("deg", 0.0))
                    if os.environ.get("SIM_CAMERA_DEBUG"):
                        print(f"[camera] measured={dict(latest)} vehicle={vehicle} command={command} offset={controller.yaw_offset_deg:.1f}", file=sys.stderr, flush=True)
                    await asyncio.wait_for(
                        drone.gimbal.set_angles(gimbal_id, 0.0, command["pitch_deg"], command["yaw_deg"], GimbalMode.YAW_LOCK, SendMode.ONCE),
                        GIMBAL_COMMAND_TIMEOUT_S,
                    )
                    failures = 0
                    if state != "on" and on_target(desired, dict(latest) if latest else None):
                        state = "on"
                        report("Camera is on the planned framing" if framing["kind"] == "fixed" else "Camera is facing the target")
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    in_control = False
                    failures += 1
                    if failures >= FAILURES_BEFORE_REPORT and state != "failed":
                        state = "failed"
                        report(f"Camera pointing failed: {type(exc).__name__}")
            await asyncio.sleep(interval_s)
    finally:
        for tracker in trackers:
            tracker.cancel()
