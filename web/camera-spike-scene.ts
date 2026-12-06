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
import { cameraViews, horizontalFovDeg, imageHeight, imageWidth, takeoff, targetWidthM } from './camera-spike-fixture';

const fixtureTime = JulianDate.fromIso8601('2026-01-01T12:00:00Z');

export function createCameraSpikeScene(canvas: HTMLCanvasElement) {
  (globalThis as typeof globalThis & { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = '/camera-preview-spike/cesium/';
  const scene = new Scene({ canvas });
  try {
    scene.rethrowRenderErrors = true;
    scene.backgroundColor = Color.fromCssColorString('#6e96ba');
    scene.fog.enabled = false;
    const base = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(
      takeoff.longitudeDeg, takeoff.latitudeDeg, takeoff.ellipsoidHeightM,
    ));

    function box(east: number, north: number, up: number, width: number, depth: number, height: number, color: string) {
      return new GeometryInstance({
        geometry: BoxGeometry.fromDimensions({
          dimensions: new Cartesian3(width, depth, height),
          vertexFormat: PerInstanceColorAppearance.FLAT_VERTEX_FORMAT,
        }),
        modelMatrix: Matrix4.multiplyByTranslation(base, new Cartesian3(east, north, up), new Matrix4()),
        attributes: { color: ColorGeometryInstanceAttribute.fromColor(Color.fromCssColorString(color)) },
      });
    }

    scene.primitives.add(new Primitive({
      geometryInstances: [
        box(0, 0, -1, 420, 420, 2, '#284839'),
        box(0, 0, 0, targetWidthM, targetWidthM, 0.2, '#ffb534'),
        box(0, 22, 4, 10, 10, 8, '#559ee9'),
        box(22, 0, 6, 10, 10, 12, '#df624d'),
        box(-22, 0, 2, 10, 10, 4, '#7cd8b6'),
        box(0, -22, 1, 10, 10, 2, '#cfcfe2'),
      ],
      appearance: new PerInstanceColorAppearance({ flat: true, closed: true, translucent: false }),
      asynchronous: false,
    }));

    // Cesium interprets fov as horizontal at landscape aspect ratios.
    scene.camera.frustum = new PerspectiveFrustum({
      fov: CesiumMath.toRadians(horizontalFovDeg),
      aspectRatio: imageWidth / imageHeight,
      near: 1,
      far: 1000,
    });

    return {
      render(index: number) {
        const view = cameraViews[index]!;
        scene.camera.setView({
          destination: Cartesian3.fromDegrees(view.longitudeDeg, view.latitudeDeg, view.ellipsoidHeightM),
          orientation: {
            heading: CesiumMath.toRadians(view.headingDeg),
            pitch: CesiumMath.toRadians(view.pitchDeg),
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
