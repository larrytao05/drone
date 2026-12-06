import { expect, it } from 'vitest';
import type { SimulationRouteInput, SimulationStatus } from '../../src/simulation-contract.js';
import { blendFollowShot, executedShotPlan, sampleFollowShot } from '../../web/follow-shot.js';
import { createSimulationState } from '../../web/simulation.js';
import { projectStatusToState } from '../../web/simulation-client.js';

const route: SimulationRouteInput = {
  plannedAltitudeM: 30,
  waypoints: [
    { latitudeDeg: 0, longitudeDeg: -0.001, altitudeM: 30 },
    { latitudeDeg: 0, longitudeDeg: 0.001, altitudeM: 30 },
  ],
  cameraFraming: { kind: 'fixed', headingDeg: 35, gimbalPitchDeg: -42 },
};
const telemetry = {
  lat: 0, lon: 0, altM: 40, speedMs: 3, northProgressM: 20,
  timestamp: '2026-01-01T00:00:00Z', sampleAgeMs: 100,
};

it('uses latest position and relative height without replacing fixed planned angles with track', () => {
  const plan = executedShotPlan(route)!;
  const state = { ...createSimulationState(), fresh: true, telemetry };
  expect(sampleFollowShot(plan, state)).toEqual({
    latitudeDeg: 0, longitudeDeg: 0, heightAboveTakeoffM: 40, headingDeg: 35, gimbalPitchDeg: -42,
  });
  expect(sampleFollowShot(plan, { ...state, fresh: false })).toBeNull();
  expect(sampleFollowShot(plan, { ...state, telemetry: { ...telemetry, sampleAgeMs: 2001 } })).toBeNull();
});

it('faces the saved target from the measured position and falls back to active leg framing at coincidence', () => {
  const target = { coordinate: { latitudeDeg: 0.0005, longitudeDeg: 0 }, heightAboveTakeoffM: 10 };
  const plan = executedShotPlan({ ...route, cameraFraming: { kind: 'face-target', target } })!;
  const state = { ...createSimulationState(), fresh: true, telemetry };
  const pose = sampleFollowShot(plan, state)!;
  expect(pose.headingDeg).toBe(0);
  expect(pose.gimbalPitchDeg).toBeCloseTo(-28.48, 1);
  expect(sampleFollowShot(plan, {
    ...state, telemetry: { ...telemetry, lat: target.coordinate.latitudeDeg },
    activeLeg: { stage: 'leg', toWaypointIndex: 1 },
  })).toMatchObject({ headingDeg: plan.waypoints[1]!.headingDeg, gimbalPitchDeg: plan.waypoints[1]!.gimbalPitchDeg });
});

it('recovers framing from a run status but never reuses it across run IDs', () => {
  const status: SimulationStatus = {
    runId: 'sim_old', seq: 1, phase: 'holding', blocked: false, holdRequested: true,
    holdConfirmed: true, fresh: true, cleanupCompleted: false, route, telemetry: null, events: [], error: null,
  };
  const recovered = projectStatusToState(createSimulationState(), status);
  expect(recovered.executedRoute?.cameraFraming).toEqual(route.cameraFraming);
  expect(projectStatusToState(recovered, { ...status, route: null }).executedRoute).toBe(route);
  expect(projectStatusToState(recovered, { ...status, runId: 'sim_new', route: null }).executedRoute).toBeNull();
});

it('blends across longitude and heading wrap and stops at the measured endpoint', () => {
  const from = { latitudeDeg: 0, longitudeDeg: 179, heightAboveTakeoffM: 20, headingDeg: 350, gimbalPitchDeg: -50 };
  const to = { ...from, longitudeDeg: -179, headingDeg: 10, gimbalPitchDeg: -40 };
  expect(blendFollowShot(from, to, 0.5)).toMatchObject({ longitudeDeg: -180, headingDeg: 0, gimbalPitchDeg: -45 });
  expect(blendFollowShot(from, to, 1.5)).toBe(to);
});
