import { planMission } from '@drone/mission-planner';

export const imageWidth = 800;
export const imageHeight = 450;
export const horizontalFovDeg = 70;
export const targetWidthM = 10;

export const takeoff = {
  latitudeDeg: 37.7749,
  longitudeDeg: -122.4194,
  ellipsoidHeightM: 140,
};

const route = planMission({
  shot: {
    kind: 'route',
    anchors: [
      { latitudeDeg: 37.7740, longitudeDeg: -122.41985 },
      { latitudeDeg: 37.7740, longitudeDeg: takeoff.longitudeDeg },
      { latitudeDeg: takeoff.latitudeDeg, longitudeDeg: -122.42054 },
    ],
  },
  heightAboveTakeoffM: 48,
  framing: {
    kind: 'face-target',
    target: { coordinate: { latitudeDeg: takeoff.latitudeDeg, longitudeDeg: takeoff.longitudeDeg }, heightAboveTakeoffM: 0 },
  },
});

if (route.kind !== 'calculated') throw new Error('Camera calibration route must be valid.');

export const cameraViews = route.waypoints.map(({ coordinate, headingDeg, gimbalPitchDeg, heightAboveTakeoffM }) => ({
  ...coordinate,
  headingDeg,
  pitchDeg: gimbalPitchDeg,
  ellipsoidHeightM: takeoff.ellipsoidHeightM + heightAboveTakeoffM,
}));
