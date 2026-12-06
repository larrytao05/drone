'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import type { DraftAnalysis } from './mission-input';
import { createShotScrubber, createShotTimeline, previewSpeedMs, verticalFovDeg } from './planned-shot';
import type { createPlannedShotScene } from './planned-shot-scene';
import styles from './PlannedShotPreview.module.css';

type Calculated = Extract<DraftAnalysis['route'], { kind: 'calculated' }>;

const lenses = [
  { name: 'Narrow (35°)', fov: 35 },
  { name: 'Standard (70°)', fov: 70 },
  { name: 'Wide (95°)', fov: 95 },
];
const width = 800;
const height = 450;

function PlannedShotPlayer({ route: initialRoute }: { route: Calculated }) {
  const [route] = useState(initialRoute);
  const timeline = useMemo(() => createShotTimeline(route), [route]);
  const scrubber = useMemo(() => createShotScrubber(timeline.duration), [timeline.duration]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playbackStart = useRef(0);
  const sceneRef = useRef<ReturnType<typeof createPlannedShotScene> | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [seconds, setSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [fov, setFov] = useState(70);
  const [captureError, setCaptureError] = useState(false);
  const pose = useMemo(() => timeline.sample(seconds), [timeline, seconds]);
  const { framing, heightAboveTakeoffM } = route.input;
  const ready = status === 'ready';

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let active = true;
    void import('./planned-shot-scene').then(({ createPlannedShotScene }) => {
      if (!active) return;
      sceneRef.current = createPlannedShotScene(canvas, framing, heightAboveTakeoffM);
      setStatus('ready');
    }).catch(() => {
      if (active) setStatus('unavailable');
    });
    return () => {
      active = false;
      sceneRef.current?.destroy();
      sceneRef.current = null;
    };
  }, [framing, heightAboveTakeoffM]);

  useEffect(() => {
    if (!ready) return;
    try {
      sceneRef.current?.render(pose, fov);
    } catch {
      setStatus('unavailable');
      setPlaying(false);
    }
  }, [fov, pose, ready]);

  useEffect(() => {
    if (!playing) return;
    let requestId = 0;
    let start: number | null = null;
    const from = playbackStart.current;
    function tick(now: number) {
      start ??= now;
      const position = Math.min(timeline.duration, from + (now - start) / 1000);
      setSeconds(position);
      if (position >= timeline.duration) setPlaying(false);
      else requestId = requestAnimationFrame(tick);
    }
    requestId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(requestId);
  }, [playing, timeline.duration]);

  function togglePlayback() {
    if (!playing) {
      playbackStart.current = seconds >= timeline.duration ? 0 : seconds;
      setSeconds(playbackStart.current);
    }
    setPlaying(!playing);
  }

  function capture() {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    if (!canvas || !scene || !ready) return;
    setCaptureError(false);
    try {
      scene.render(pose, fov);
      canvas.toBlob(blob => {
        if (!blob) {
          setCaptureError(true);
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'planned-shot.png';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch {
      setCaptureError(true);
    }
  }

  return (
    <>
      <div className={styles.frame}>
        <canvas ref={canvasRef} width={width} height={height} aria-label="Synthetic first-person camera view" />
      </div>
      {status === 'loading' && <p role="status">Loading synthetic scenery…</p>}
      {status === 'unavailable' && <p role="alert">Camera preview unavailable. Try a browser with WebGL 2 support.</p>}
      <label className={styles.timeline}>
        Shot timeline
        <input type="range" min={0} max={scrubber.max} step={1} value={scrubber.toTick(seconds)}
          aria-valuetext={`${seconds.toFixed(1)} of ${timeline.duration.toFixed(1)} seconds`}
          disabled={!ready || timeline.duration === 0}
          onChange={event => { setPlaying(false); setSeconds(scrubber.toSeconds(event.currentTarget.valueAsNumber)); }} />
      </label>
      <div className={styles.controls}>
        <button type="button" disabled={!ready || timeline.duration === 0} onClick={togglePlayback}>{playing ? 'Pause' : 'Play'}</button>
        <button type="button" disabled={!ready} onClick={capture}>Download PNG</button>
      </div>
      <label className={styles.lens}>
        Lens
        <select disabled={!ready} value={fov} onChange={event => setFov(Number(event.currentTarget.value))}>
          {lenses.map(lens => <option key={lens.fov} value={lens.fov}>{lens.name}</option>)}
        </select>
      </label>
      {captureError && <p role="alert">Could not export the frame.</p>}
      <p className={styles.readout}>{seconds.toFixed(1)} / {timeline.duration.toFixed(1)} s · Assumed speed {previewSpeedMs} m/s</p>
      <p className={styles.readout}>Heading {pose.headingDeg.toFixed(1)}° · Gimbal pitch {pose.gimbalPitchDeg.toFixed(1)}° · {pose.heightAboveTakeoffM.toFixed(1)} m above takeoff</p>
      <p className={styles.readout}>{fov}° H × {verticalFovDeg(fov, width / height).toFixed(1)}° V · 16:9</p>
    </>
  );
}

export function PlannedShotPreview({ route }: { route: DraftAnalysis['route'] }) {
  return (
    <section className={styles.preview} id="planned-shot-preview" aria-label="Planned camera preview">
      <h2>Planned camera preview</h2>
      <p>Framing estimate with synthetic scenery. Not real terrain or a flight simulation.</p>
      {route.kind === 'calculated'
        ? <PlannedShotPlayer key={JSON.stringify(route.input)} route={route} />
        : <p>Complete a valid route and framing settings to preview the shot.</p>}
    </section>
  );
}
