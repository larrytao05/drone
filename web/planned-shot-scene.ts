import {
  BoxGeometry,
  Cartesian3,
  Color,
  ColorGeometryInstanceAttribute,
  GeometryInstance,
  JulianDate,
  Math as CesiumMath,
  Matrix4,
  PerInstanceColorAppearance,
  PerspectiveFrustum,
  Primitive,
  Scene,
  Transforms,
} from 'cesium';
import type { Framing } from '@drone/mission-planner';
import type { ShotPose } from './planned-shot';

const fixtureTime = JulianDate.fromIso8601('2026-01-01T12:00:00Z');
const sceneryClearanceM = 15;

export function createPlannedShotScene(canvas: HTMLCanvasElement, framing: Framing, routeHeightM: number) {
  (globalThis as typeof globalThis & { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = '/camera-preview-assets/';
  const scene = new Scene({ canvas });
  try {
    scene.rethrowRenderErrors = true;
    scene.backgroundColor = Color.fromCssColorString('#6e96ba');
    scene.fog.enabled = false;
    function box(east: number, north: number, up: number, width: number, depth: number, height: number, color: string) {
      return new GeometryInstance({
        geometry: BoxGeometry.fromDimensions({
          dimensions: new Cartesian3(width, depth, height),
          vertexFormat: PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
        }),
        modelMatrix: Matrix4.fromTranslation(new Cartesian3(east, north, up)),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(color)) },
      });
    }

    function addScene(geometryInstances: GeometryInstance[], modelMatrix = Matrix4.IDENTITY) {
      return scene.primitives.add(new Primitive({
        geometryInstances,
        modelMatrix,
        appearance: new PerInstanceColorAppearance({ flat: true, closed: true, translucent: false }),
        asynchronous: false,
      }));
    }

    const sampleBlocks = [];
    for (let east = -400; east <= 400; east += 40) {
      for (let north = -400; north <= 400; north += 40) {
        const alternating = ((east + north) / 40) % 2 === 0;
        sampleBlocks.push(box(east, north, 0, 38, 38, 0.2, alternating ? '#345748' : '#3b6150'));
        if (east % 80 === 0 && north % 80 === 0) {
          sampleBlocks.push(box(east + 8, north + 6, 2, 10, 8, 4, alternating ? '#6388a5' : '#8096a5'));
        }
      }
    }
    const surface = addScene([
      box(0, 0, -1, 24000, 24000, 2, '#284839'),
      ...sampleBlocks,
    ]);
    const targetHeightM = framing.kind === 'face-target' ? framing.target.heightAboveTakeoffM : routeHeightM;
    const groundHeightM = Math.min(0, Math.min(routeHeightM, targetHeightM) - sceneryClearanceM);
    if (framing.kind === 'face-target') {
      const { coordinate, heightAboveTakeoffM } = framing.target;
      const target = Cartesian3.fromDegrees(coordinate.longitudeDeg, coordinate.latitudeDeg, heightAboveTakeoffM);
      addScene([box(0, 0, 0, 3, 3, 2, '#ffb534')], Transforms.eastNorthUpToFixedFrame(target));
    }

    const frustum = new PerspectiveFrustum({
      fov: CesiumMath.toRadians(70),
      aspectRatio: canvas.width / canvas.height,
      near: 0.1,
      far: 24000,
    });
    scene.camera.frustum = frustum;
    let cellKey = '';

    return {
      render(pose: ShotPose, horizontalFovDeg: number) {
        const { latitudeDeg, longitudeDeg, heightAboveTakeoffM, headingDeg, gimbalPitchDeg } = pose;
        const latitudeCell = Math.round(latitudeDeg * 250) / 250;
        const longitudeCell = Math.round(longitudeDeg * 250) / 250;
        const key = `${latitudeCell}/${longitudeCell}`;
        if (key !== cellKey) {
          cellKey = key;
          surface.modelMatrix = Transforms.eastNorthUpToFixedFrame(
            Cartesian3.fromDegrees(longitudeCell, latitudeCell, groundHeightM),
          );
        }
        frustum.fov = CesiumMath.toRadians(horizontalFovDeg);
        scene.camera.setView({
          destination: Cartesian3.fromDegrees(longitudeDeg, latitudeDeg, heightAboveTakeoffM),
          orientation: {
            heading: CesiumMath.toRadians(headingDeg),
            pitch: CesiumMath.toRadians(gimbalPitchDeg),
            roll: 0,
          },
        });
        scene.render(fixtureTime);
      },
      destroy() {
        scene.destroy();
      },
    };
  } catch (error) {
    scene.destroy();
    throw error;
  }
}
