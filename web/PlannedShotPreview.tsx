'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { Framing } from '@drone/mission-planner';
import { SIMULATION_MAX_SAMPLE_AGE_MS } from '../src/simulation-contract';
import { blendFollowShot, executedShotPlan, sampleFollowShot } from './follow-shot';
import type { DraftAnalysis } from './mission-input';
import { createShotScrubber, createShotTimeline, previewSpeedMs, verticalFovDeg, type ShotPose } from './planned-shot';
import type { createPlannedShotScene } from './planned-shot-scene';
import { formatLegDisplay, type SimulationState } from './simulation';
import { readSensorStream } from './sensor-stream';
import styles from './PlannedShotPreview.module.css';

type Calculated = Extract<DraftAnalysis['route'], { kind: 'calculated' }>;

const lenses = [
  { name: 'Narrow (35°)', fov: 35 },
  { name: 'Standard (70°)', fov: 70 },
  { name: 'Wide (95°)', fov: 95 },
];
const width = 800;
const height = 450;
const followBlendMs = 200;

function useShotFrame(pose: ShotPose | null, fov: number, framing: Framing, heightAboveTakeoffM: number) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sceneRef = useRef<ReturnType<typeof createPlannedShotScene> | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [captureError, setCaptureError] = useState(false);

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
    if (status !== 'ready' || !pose) return;
    try {
      sceneRef.current?.render(pose, fov);
    } catch {
      setStatus('unavailable');
    }
  }, [fov, pose, status]);

  function capture() {
    const canvas = canvasRef.current;
    const scene = sceneRef.current;
    if (!canvas || !scene || !pose || status !== 'ready') return;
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

  return { canvasRef, status, capture, captureError };
}

function ShotCanvas({ canvasRef, status }: { canvasRef: RefObject<HTMLCanvasElement | null>; status: ReturnType<typeof useShotFrame>['status'] }) {
  return (
    <>
      <div className={styles.frame}>
        <canvas ref={canvasRef} width={width} height={height} aria-label="Synthetic first-person camera view" />
      </div>
      {status === 'loading' && <p role="status">Loading synthetic scenery…</p>}
      {status === 'unavailable' && <p role="alert">Camera preview unavailable. Try a browser with WebGL 2 support.</p>}
    </>
  );
}

type LensProps = { fov: number; setFov: (fov: number) => void };

function ShotLens({ fov, setFov, disabled }: LensProps & { disabled: boolean }) {
  return (
    <label className={styles.lens}>
      Lens
      <select disabled={disabled} value={fov} onChange={event => setFov(Number(event.currentTarget.value))}>
        {lenses.map(lens => <option key={lens.fov} value={lens.fov}>{lens.name}</option>)}
      </select>
    </label>
  );
}

function PoseReadout({ pose, fov, origin = 'takeoff' }: { pose: ShotPose; fov: number; origin?: string }) {
  return (
    <>
      <p className={styles.readout}>Heading {pose.headingDeg.toFixed(1)}° · Gimbal pitch {pose.gimbalPitchDeg.toFixed(1)}° · {pose.heightAboveTakeoffM.toFixed(1)} m above {origin}</p>
      <p className={styles.readout}>{fov}° H × {verticalFovDeg(fov, width / height).toFixed(1)}° V · 16:9</p>
    </>
  );
}

function PlannedShotPlayer({ route: initialRoute, fov, setFov }: { route: Calculated } & LensProps) {
  const [route] = useState(initialRoute);
  const timeline = useMemo(() => createShotTimeline(route), [route]);
  const scrubber = useMemo(() => createShotScrubber(timeline.duration), [timeline.duration]);
  const playbackStart = useRef(0);
  const [seconds, setSeconds] = useState(0);
  const [playing, setPlaying] = useState(false);
  const pose = useMemo(() => timeline.sample(seconds), [timeline, seconds]);
  const frame = useShotFrame(pose, fov, route.input.framing, route.input.heightAboveTakeoffM);
  const ready = frame.status === 'ready';

  useEffect(() => {
    if (!playing || !ready) return;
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
  }, [playing, ready, timeline.duration]);

  function togglePlayback() {
    if (!playing) {
      playbackStart.current = seconds >= timeline.duration ? 0 : seconds;
      setSeconds(playbackStart.current);
    }
    setPlaying(!playing);
  }

  return (
    <>
      <ShotCanvas {...frame} />
      <label className={styles.timeline}>
        Shot timeline
        <input type="range" min={0} max={scrubber.max} step={1} value={scrubber.toTick(seconds)}
          aria-valuetext={`${seconds.toFixed(1)} of ${timeline.duration.toFixed(1)} seconds`}
          disabled={!ready || timeline.duration === 0}
          onChange={event => { setPlaying(false); setSeconds(scrubber.toSeconds(event.currentTarget.valueAsNumber)); }} />
      </label>
      <div className={styles.controls}>
        <button type="button" disabled={!ready || timeline.duration === 0} onClick={togglePlayback}>{playing ? 'Pause' : 'Play'}</button>
        <button type="button" disabled={!ready} onClick={frame.capture}>Download PNG</button>
      </div>
      <ShotLens fov={fov} setFov={setFov} disabled={!ready} />
      {frame.captureError && <p role="alert">Could not export the frame.</p>}
      <p className={styles.readout}>{seconds.toFixed(1)} / {timeline.duration.toFixed(1)} s · Assumed speed {previewSpeedMs} m/s</p>
      <PoseReadout pose={pose} fov={fov} />
    </>
  );
}

function FollowShotPlayer({ route, simulation, fov, setFov }: { route: Calculated; simulation: SimulationState } & LensProps) {
  const { telemetry, fresh } = simulation;
  const [expiredTelemetry, setExpiredTelemetry] = useState<typeof telemetry>(null);
  const livePose = useMemo(() => simulation.telemetry === expiredTelemetry ? null
    : sampleFollowShot(route, simulation), [route, simulation, expiredTelemetry]);
  useEffect(() => {
    if (!telemetry || !fresh) return;
    const timer = setTimeout(() => setExpiredTelemetry(telemetry), SIMULATION_MAX_SAMPLE_AGE_MS - telemetry.sampleAgeMs);
    return () => clearTimeout(timer);
  }, [telemetry, fresh]);
  const lastPose = useRef<ShotPose | null>(null);
  const [pose, setPose] = useState<ShotPose | null>(null);
  useEffect(() => {
    if (!livePose) return;
    const from = lastPose.current;
    function publish(frame: ShotPose) {
      lastPose.current = frame;
      setPose(frame);
    }
    if (!from) {
      publish(livePose);
      return;
    }
    const target = livePose;
    const start = performance.now();
    let requestId = requestAnimationFrame(tick);
    function tick(now: number) {
      const fraction = Math.max(0, (now - start) / followBlendMs);
      publish(blendFollowShot(from!, target, fraction));
      if (fraction < 1) requestId = requestAnimationFrame(tick);
    }
    return () => cancelAnimationFrame(requestId);
  }, [livePose]);
  const frame = useShotFrame(pose, fov, route.input.framing, route.input.heightAboveTakeoffM);
  const ready = frame.status === 'ready';
  return (
    <>
      <p role="status">{livePose ? 'Following PX4 telemetry.' : pose ? 'Telemetry stale. Showing the last frame.' : 'Waiting for fresh PX4 telemetry.'}</p>
      <ShotCanvas {...frame} />
      <div className={styles.controls}>
        <button type="button" disabled={!ready || !pose} onClick={frame.capture}>Download PNG</button>
      </div>
      <ShotLens fov={fov} setFov={setFov} disabled={!ready} />
      {frame.captureError && <p role="alert">Could not export the frame.</p>}
      <p className={styles.readout}>{formatLegDisplay(simulation.activeLeg)} · {livePose ? `${simulation.telemetry!.speedMs.toFixed(1)} m/s` : 'Speed unavailable'}</p>
      {pose && <p className={styles.readout} aria-label="Camera position">{pose.latitudeDeg.toFixed(6)}, {pose.longitudeDeg.toFixed(6)}</p>}
      {pose && <PoseReadout pose={pose} fov={fov} origin="PX4 home" />}
    </>
  );
}

const sensorWidth = 640;
const sensorHeight = 360;

function SensorFeedPlayer({ simulation }: { simulation: SimulationState }) {
  const imageRef = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  const [captureError, setCaptureError] = useState(false);
  const camera = simulation.camera;
  const hasFrame = loaded && (camera?.frameSeq ?? 0) > 0;
  const live = hasFrame && camera?.available === true;

  // The stream is read with fetch so that leaving Sensor aborts the request.
  const runId = simulation.runId ?? '';
  useEffect(() => {
    const controller = new AbortController();
    let frameUrls: string[] = [];
    readSensorStream(`/api/simulation/camera?runId=${encodeURIComponent(runId)}`, controller.signal, jpeg => {
      const image = imageRef.current;
      if (!image) return;
      // The frame on screen stays valid until the next one has loaded, for export.
      const next = URL.createObjectURL(new Blob([jpeg as BlobPart], { type: 'image/jpeg' }));
      frameUrls.push(next);
      image.onload = () => {
        for (const url of frameUrls) if (url !== next) URL.revokeObjectURL(url);
        frameUrls = [next];
        setLoaded(true);
      };
      image.src = next;
    }).catch(() => {});
    return () => {
      controller.abort();
      for (const url of frameUrls) URL.revokeObjectURL(url);
    };
  }, [runId]);

  function capture() {
    const image = imageRef.current;
    if (!image || !hasFrame) return;
    setCaptureError(false);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth || sensorWidth;
      canvas.height = image.naturalHeight || sensorHeight;
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const credit = simulation.camera?.imagery?.attribution;
      if (credit) {
        // Imagery providers require their credit on saved copies too.
        context.font = '11px sans-serif';
        const creditWidth = context.measureText(credit).width + 8;
        context.fillStyle = 'rgba(0, 0, 0, 0.6)';
        context.fillRect(canvas.width - creditWidth, canvas.height - 16, creditWidth, 16);
        context.fillStyle = '#fff';
        context.textBaseline = 'middle';
        context.fillText(credit, canvas.width - creditWidth + 4, canvas.height - 8);
      }
      canvas.toBlob(blob => {
        if (!blob) {
          setCaptureError(true);
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'sensor-frame.png';
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    } catch {
      setCaptureError(true);
    }
  }

  return (
    <>
      <p role="status">{live ? 'Live sensor video from the simulated camera.'
        : hasFrame ? 'Sensor video stale. Showing the last frame.' : 'Waiting for the first sensor frame.'}</p>
      <div className={styles.frame}>
        <img ref={imageRef} width={sensorWidth} height={sensorHeight} alt="Simulated camera sensor video"
          style={{ visibility: loaded ? 'visible' : 'hidden' }} />
      </div>
      <div className={styles.controls}>
        <button type="button" disabled={!hasFrame} onClick={capture}>Download PNG</button>
      </div>
      {captureError && <p role="alert">Could not export the frame.</p>}
      <p className={styles.readout}>{formatLegDisplay(simulation.activeLeg)} · {simulation.fresh && simulation.telemetry ? `${simulation.telemetry.speedMs.toFixed(1)} m/s` : 'Speed unavailable'}</p>
      <p className={styles.readout}>{simulation.fresh && simulation.telemetry?.camera
        ? `Measured heading ${simulation.telemetry.camera.headingDeg.toFixed(0)}° · pitch ${simulation.telemetry.camera.pitchDeg.toFixed(0)}°`
        : 'Camera pointing unavailable'}</p>
      <p className={styles.readout}>{sensorWidth} × {sensorHeight} · 10 Hz · 16:9</p>
    </>
  );
}

export function PlannedShotPreview({ route, simulation }: { route: DraftAnalysis['route']; simulation: SimulationState }) {
  const [mode, setMode] = useState<'planned' | 'follow' | 'sensor'>('planned');
  const [fov, setFov] = useState(70);
  const executedRoute = simulation.executedRoute;
  const executedPlan = useMemo(() => executedRoute ? executedShotPlan(executedRoute) : null, [executedRoute]);
  const live = simulation.mode === 'live';
  const active = simulation.runId && !simulation.cleanupCompleted && simulation.phase !== 'ended' && simulation.phase !== 'failed';
  const sensorOffered = live && simulation.camera != null;
  const sensing = sensorOffered && mode === 'sensor';
  const following = live && (mode === 'follow' || (mode === 'sensor' && !sensorOffered));
  const title = sensing ? 'Sensor camera feed' : following ? 'PX4 camera preview' : 'Planned camera preview';
  const planned = active && executedPlan ? executedPlan : route;
  return (
    <section className={styles.preview} id="planned-shot-preview" aria-label={title}>
      <h2>{title}</h2>
      {live && (
        <div className={styles.controls} role="group" aria-label="Camera source">
          <button type="button" aria-pressed={!following && !sensing} onClick={() => setMode('planned')}>Planned</button>
          <button type="button" aria-pressed={following} onClick={() => setMode('follow')}>Follow</button>
          {sensorOffered && <button type="button" aria-pressed={sensing} onClick={() => setMode('sensor')}>Sensor</button>}
        </div>
      )}
      {sensing ? (
        <>
          {simulation.camera?.imagery
            ? <p>Video rendered by the simulated camera on the simulated aircraft, over satellite imagery of the route&apos;s location laid flat. No terrain relief, buildings or trees. The gimbal is pointed by the planned framing.{simulation.camera.imagery.attribution && ` Imagery ${simulation.camera.imagery.attribution}.`}</p>
            : (simulation.camera?.frameSeq ?? 0) > 0
              ? <p>Video rendered by the simulated camera on the simulated aircraft, over generated block scenery. Not the real location. The gimbal is pointed by the planned framing.</p>
              : <p>Video rendered by the simulated camera on the simulated aircraft. The gimbal is pointed by the planned framing.</p>}
          {active
            ? <SensorFeedPlayer key={simulation.runId} simulation={simulation} />
            : <p role="status">Start a simulation to see sensor video.</p>}
        </>
      ) : following ? (
        <>
          <p>Framing estimate with synthetic scenery. PX4 position, planned heading and gimbal pitch. Not sensor video.</p>
          {active && executedPlan
            ? <FollowShotPlayer key={simulation.runId} route={executedPlan} simulation={simulation} fov={fov} setFov={setFov} />
            : <p role="status">{active ? 'This run has no saved camera framing.' : 'Start a simulation to follow PX4.'}</p>}
        </>
      ) : (
        <>
          <p>Framing estimate with synthetic scenery. Not real terrain or a flight simulation.</p>
          {planned.kind === 'calculated'
            ? <PlannedShotPlayer key={JSON.stringify(planned.input)} route={planned} fov={fov} setFov={setFov} />
            : <p>Complete a valid route and framing settings to preview the shot.</p>}
        </>
      )}
    </section>
  );
}
