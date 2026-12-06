'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { cameraViews, horizontalFovDeg, imageHeight, imageWidth, takeoff, targetWidthM } from './camera-spike-fixture';
import type { createCameraSpikeScene } from './camera-spike-scene';
import styles from './CameraPreviewSpike.module.css';

export function CameraPreviewSpike() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<ReturnType<typeof createCameraSpikeScene> | null>(null);
  const [index, setIndex] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [captureError, setCaptureError] = useState(false);

  useEffect(() => {
    let active = true;
    const canvas = canvasRef.current!;
    void import('./camera-spike-scene').then(({ createCameraSpikeScene }) => {
      if (!active) return;
      sceneRef.current = createCameraSpikeScene(canvas);
      sceneRef.current.render(0);
      setStatus('ready');
    }).catch(() => {
      if (active) setStatus('unavailable');
    });
    return () => {
      active = false;
      sceneRef.current?.destroy();
      sceneRef.current = null;
    };
  }, []);

  function renderView(view: number) {
    try {
      sceneRef.current?.render(view);
      setIndex(view);
      setCaptureError(false);
    } catch {
      setStatus('unavailable');
    }
  }

  function capture() {
    setCaptureError(false);
    const canvas = canvasRef.current;
    if (!canvas || !sceneRef.current) return;
    try {
      sceneRef.current.render(index);
      canvas.toBlob(blob => {
        if (!blob) {
          setCaptureError(true);
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `camera-spike-waypoint-${index + 1}.png`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch {
      setCaptureError(true);
    }
  }

  const view = cameraViews[index]!;
  return (
    <main className={styles.spike}>
      <Link href="/">Back to mission editor</Link>
      <h1>Camera preview calibration</h1>
      <p>A synthetic route with a fixed lens and a {targetWidthM} m wide orange target. No terrain, imagery, or flight telemetry.</p>
      <div className={styles.frame}>
        <canvas ref={canvasRef} width={imageWidth} height={imageHeight} aria-label="Synthetic first-person camera view" />
      </div>
      {status === 'loading' && <p role="status">Loading the synthetic scene…</p>}
      {status === 'unavailable' && <p role="alert">Camera preview unavailable. Try a browser with WebGL 2 support.</p>}
      <div className={styles.controls} aria-label="Camera calibration controls">
        {cameraViews.map((_, i) => (
          <button key={i} type="button" disabled={status !== 'ready'} aria-pressed={index === i} onClick={() => renderView(i)}>
            Waypoint {i + 1}
          </button>
        ))}
        <button type="button" disabled={status !== 'ready'} onClick={capture}>Download PNG</button>
      </div>
      {captureError && <p role="alert">Could not export the frame.</p>}
      <p>Heading {view.headingDeg.toFixed(1)}° · Pitch {view.pitchDeg.toFixed(1)}° · Horizontal FOV {horizontalFovDeg}°</p>
      <p>Camera {view.ellipsoidHeightM} m WGS84 ellipsoid · Synthetic takeoff reference {takeoff.ellipsoidHeightM} m WGS84 ellipsoid</p>
    </main>
  );
}
