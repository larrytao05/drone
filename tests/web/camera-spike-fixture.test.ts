import { describe, expect, it } from 'vitest';
import { cameraViews, takeoff } from '../../web/camera-spike-fixture.js';

describe('synthetic camera calibration route', () => {
  it('faces the target from southwest, south, and west', () => {
    expect(cameraViews).toHaveLength(3);
    expect(cameraViews[0]?.headingDeg).toBeCloseTo(21.6, 0);
    expect(cameraViews[1]?.headingDeg).toBeCloseTo(0, 2);
    expect(cameraViews[2]?.headingDeg).toBeCloseTo(90, 1);
    expect(cameraViews[1]?.pitchDeg).toBeCloseTo(-25.7, 0);
    expect(cameraViews[2]?.pitchDeg).toBeCloseTo(-25.6, 0);
  });

  it('uses the synthetic takeoff ellipsoid height, not the route height alone', () => {
    expect(cameraViews.map(view => view.ellipsoidHeightM)).toEqual([188, 188, 188]);
    expect(cameraViews.map(view => view.ellipsoidHeightM - takeoff.ellipsoidHeightM)).toEqual([48, 48, 48]);
  });
});
