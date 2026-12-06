import { planMission, type MissionInput } from '@drone/mission-planner';
import { SIMULATION_MAX_SAMPLE_AGE_MS, type SimulationRouteInput } from '../src/simulation-contract';
import { targetFramingAt, type ShotPose } from './planned-shot';
import type { SimulationState } from './simulation';

export function executedShotPlan(route: SimulationRouteInput) {
  if (!route.cameraFraming) return null;
  const input: MissionInput = {
    shot: {
      kind: 'route',
      anchors: route.waypoints.map(({ latitudeDeg, longitudeDeg }) => ({ latitudeDeg, longitudeDeg })),
    },
    framing: route.cameraFraming,
    heightAboveTakeoffM: route.plannedAltitudeM,
  };
  const plan = planMission(input);
  return plan.kind === 'calculated' ? { ...plan, input } : null;
}

export function sampleFollowShot(plan: NonNullable<ReturnType<typeof executedShotPlan>>, state: SimulationState): ShotPose | null {
  const { telemetry, activeLeg } = state;
  if (!telemetry || !state.fresh || telemetry.sampleAgeMs > SIMULATION_MAX_SAMPLE_AGE_MS
    || Math.abs(telemetry.lat) > 90 || Math.abs(telemetry.lon) > 180) return null;
  const position = { latitudeDeg: telemetry.lat, longitudeDeg: telemetry.lon, heightAboveTakeoffM: telemetry.altM };
  const { framing } = plan.input;
  const anchor = (activeLeg?.stage === 'completed' ? plan.waypoints.at(-1)
    : plan.waypoints[activeLeg?.toWaypointIndex ?? 0]) ?? plan.waypoints[0]!;
  const orientation = framing.kind === 'fixed'
    ? framing : targetFramingAt(position, framing.target) ?? anchor;
  return { ...position, headingDeg: orientation.headingDeg, gimbalPitchDeg: orientation.gimbalPitchDeg };
}

export function blendFollowShot(from: ShotPose, to: ShotPose, fraction: number): ShotPose {
  if (fraction >= 1) return to;
  const lerp = (a: number, b: number) => a + (b - a) * fraction;
  const turn = (a: number, b: number) => ((b - a + 540) % 360) - 180;
  return {
    latitudeDeg: lerp(from.latitudeDeg, to.latitudeDeg),
    longitudeDeg: ((from.longitudeDeg + turn(from.longitudeDeg, to.longitudeDeg) * fraction + 540) % 360) - 180,
    heightAboveTakeoffM: lerp(from.heightAboveTakeoffM, to.heightAboveTakeoffM),
    headingDeg: (from.headingDeg + turn(from.headingDeg, to.headingDeg) * fraction + 360) % 360,
    gimbalPitchDeg: lerp(from.gimbalPitchDeg, to.gimbalPitchDeg),
  };
}
