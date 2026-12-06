import { expect, it } from 'vitest';
import { planMission, type MissionInput } from '@drone/mission-planner';
import { createShotScrubber, createShotTimeline, verticalFovDeg } from '../../web/planned-shot.js';

const fixed = { kind: 'fixed', headingDeg: 350, gimbalPitchDeg: -25 } as const;
const a = { latitudeDeg: 0, longitudeDeg: 179.999 };
const b = { latitudeDeg: 0, longitudeDeg: -179.999 };

function timeline(input: MissionInput) {
  const plan = planMission(input);
  if (plan.kind !== 'calculated') throw new Error('Expected a calculated fixture');
  return { plan, ...createShotTimeline({ ...plan, input }) };
}

it('samples geodesic route legs across the dateline and snaps to the endpoints', () => {
  const shot = timeline({ shot: { kind: 'route', anchors: [a, a, b] }, heightAboveTakeoffM: 45, framing: fixed });
  expect(shot.duration).toBeCloseTo(44.53, 2);
  expect(shot.sample(0)).toMatchObject(a);
  expect(shot.sample(shot.duration)).toMatchObject(b);
  const middle = shot.sample(shot.duration / 2);
  expect(Math.abs(middle.longitudeDeg)).toBeCloseTo(180);
  expect(middle).toMatchObject({ heightAboveTakeoffM: 45, headingDeg: 350, gimbalPitchDeg: -25 });
});

it('recalculates face-target pitch at an intermediate pose', () => {
  const shot = timeline({
    shot: { kind: 'route', anchors: [{ latitudeDeg: 0, longitudeDeg: -0.001 }, { latitudeDeg: 0, longitudeDeg: 0.001 }] },
    heightAboveTakeoffM: 40,
    framing: { kind: 'face-target', target: { coordinate: { latitudeDeg: 0.0005, longitudeDeg: 0 }, heightAboveTakeoffM: 10 } },
  });
  const middle = shot.sample(shot.duration / 2);
  expect(middle.headingDeg).toBeCloseTo(0);
  expect(middle.gimbalPitchDeg).toBeCloseTo(-28.48, 1);
  expect(middle.gimbalPitchDeg).toBeLessThan(shot.sample(0).gimbalPitchDeg);
});

it('plays the library orbit waypoints and returns exactly to the origin for a closed arc', () => {
  const shot = timeline({
    shot: { kind: 'orbit', centre: { latitudeDeg: 37, longitudeDeg: -122 }, radiusM: 50,
      startBearingDeg: 0, direction: 'clockwise', arc: { kind: 'closed' } },
    heightAboveTakeoffM: 30,
    framing: fixed,
  });
  expect(shot.duration).toBeGreaterThan(60);
  expect(shot.sample(shot.duration / 4).longitudeDeg).toBeGreaterThan(-122);
  expect(shot.sample(shot.duration)).toEqual(shot.sample(0));
});

it('keeps a still shot when all route anchors coincide', () => {
  const shot = timeline({ shot: { kind: 'route', anchors: [a, a] }, heightAboveTakeoffM: 45, framing: fixed });
  expect(shot.duration).toBe(0);
  expect(shot.sample(1)).toMatchObject(a);
});

it.each([29.24296743468501, 53.120435828200854, 0.04])('maps the final slider tick to the exact duration %s', (duration) => {
  const scrubber = createShotScrubber(duration);
  expect(Number.isInteger(scrubber.max)).toBe(true);
  expect(scrubber.max).toBeGreaterThan(0);
  expect(scrubber.toSeconds(0)).toBe(0);
  expect(scrubber.toTick(duration - Number.EPSILON * duration)).toBeLessThan(scrubber.max);
  expect(scrubber.toTick(duration)).toBe(scrubber.max);
  expect(scrubber.toSeconds(scrubber.max)).toBe(duration);
});

it('relates horizontal and vertical rectilinear field of view to aspect ratio', () => {
  expect(verticalFovDeg(70, 1)).toBeCloseTo(70);
  expect(verticalFovDeg(70, 16 / 9)).toBeCloseTo(43, 0);
  expect(verticalFovDeg(95, 16 / 9)).toBeGreaterThan(verticalFovDeg(35, 16 / 9));
});
