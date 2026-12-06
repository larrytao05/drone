import geographiclib from 'geographiclib-geodesic';
import type { MissionInput, PlanResult, Target } from '@drone/mission-planner';

type Plan = Extract<PlanResult, { kind: 'calculated' }> & Readonly<{ input: MissionInput }>;
export type ShotPose = Readonly<{
  latitudeDeg: number;
  longitudeDeg: number;
  heightAboveTakeoffM: number;
  headingDeg: number;
  gimbalPitchDeg: number;
}>;

const geodesic = geographiclib.Geodesic.WGS84;
const normalizeHeading = (degrees: number) => (degrees % 360 + 360) % 360;
export const previewSpeedMs = 5;
const scrubTicksPerSecond = 10;

export function createShotScrubber(duration: number) {
  const max = Math.ceil(duration * scrubTicksPerSecond);
  return {
    max,
    toTick: (seconds: number) => seconds >= duration
      ? max
      : Math.min(max - 1, Math.floor(seconds * scrubTicksPerSecond)),
    toSeconds: (tick: number) => tick >= max ? duration : tick / scrubTicksPerSecond,
  };
}

function poseAtWaypoint(waypoint: Plan['waypoints'][number]): ShotPose {
  const { coordinate, ...pose } = waypoint;
  return { ...coordinate, ...pose };
}

export function targetFramingAt(
  { latitudeDeg, longitudeDeg, heightAboveTakeoffM }: Omit<ShotPose, 'headingDeg' | 'gimbalPitchDeg'>,
  target: Target,
) {
  const { s12, azi1 } = geodesic.Inverse(latitudeDeg, longitudeDeg, target.coordinate.latitudeDeg, target.coordinate.longitudeDeg);
  if (s12 === undefined || s12 <= 1e-6 || azi1 === undefined) return null;
  return {
    headingDeg: normalizeHeading(azi1),
    gimbalPitchDeg: Math.atan2(target.heightAboveTakeoffM - heightAboveTakeoffM, s12) * 180 / Math.PI,
  };
}

export function createShotTimeline(plan: Plan) {
  let distanceM = 0;
  const legs = plan.waypoints.slice(1).flatMap((waypoint, index) => {
    const from = poseAtWaypoint(plan.waypoints[index]!);
    const to = poseAtWaypoint(waypoint);
    const { azi1 = 0, s12 = 0 } = geodesic.Inverse(
      from.latitudeDeg, from.longitudeDeg, to.latitudeDeg, to.longitudeDeg,
    );
    if (s12 <= 0) return [];
    const startM = distanceM;
    distanceM += s12;
    return [{ from, to, azi1, startM, endM: distanceM }];
  });
  const duration = distanceM / previewSpeedMs;
  const framing = plan.input.framing;

  function sample(seconds: number): ShotPose {
    if (seconds <= 0 || duration === 0) return poseAtWaypoint(plan.waypoints[0]!);
    if (seconds >= duration) return poseAtWaypoint(plan.waypoints.at(-1)!);
    const distance = seconds * previewSpeedMs;
    const leg = legs.find(candidate => candidate.endM >= distance)!;
    const offset = distance - leg.startM;
    const fraction = offset / (leg.endM - leg.startM);
    if (fraction >= 1) return leg.to;
    const { lat2 = leg.from.latitudeDeg, lon2 = leg.from.longitudeDeg } = geodesic.Direct(
      leg.from.latitudeDeg, leg.from.longitudeDeg, leg.azi1, offset,
    );
    const heightAboveTakeoffM = leg.from.heightAboveTakeoffM
      + (leg.to.heightAboveTakeoffM - leg.from.heightAboveTakeoffM) * fraction;
    const turn = normalizeHeading(leg.to.headingDeg - leg.from.headingDeg + 180) - 180;
    const position = { latitudeDeg: lat2, longitudeDeg: lon2, heightAboveTakeoffM };
    const orientation = (framing.kind === 'face-target' ? targetFramingAt(position, framing.target) : null) ?? {
      headingDeg: normalizeHeading(leg.from.headingDeg + turn * fraction),
      gimbalPitchDeg: leg.from.gimbalPitchDeg + (leg.to.gimbalPitchDeg - leg.from.gimbalPitchDeg) * fraction,
    };
    return { ...position, ...orientation };
  }
  return { duration, sample };
}

export function verticalFovDeg(horizontalFovDeg: number, aspect: number) {
  return 2 * Math.atan(Math.tan(horizontalFovDeg * Math.PI / 360) / aspect) * 180 / Math.PI;
}
