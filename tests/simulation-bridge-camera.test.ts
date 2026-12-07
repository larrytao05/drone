import { describe, expect, it } from "vitest";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import type { ChildProcess } from "node:child_process";
import {
  CAMERA_FEED_SCRIPT,
  CAMERA_MAX_FRAME_BYTES,
  CAMERA_MAX_VIEWERS,
  createSimulationBridgeHandlers,
  getRunContainerNames,
  type SimulationEngine,
} from "../web/server/simulation-bridge.ts";
import { SIMULATION_MAX_SAMPLE_AGE_MS, simulationStatusSchema } from "../src/simulation-contract.ts";

function mockChild() {
  const emitter = new EventEmitter();
  const stdout = new PassThrough();
  const killed: string[] = [];
  const child = Object.assign(emitter, {
    stdin: new PassThrough(),
    stdout,
    stderr: new PassThrough(),
    kill: (signal?: string) => {
      killed.push(signal ?? "SIGTERM");
      setImmediate(() => emitter.emit("close", 0));
      return true;
    },
  }) as unknown as ChildProcess;
  return { child, stdout, killed };
}

function packFrame(jpeg: Buffer, simTimeMs = 1234, magic = "SIMF", length = jpeg.length): Buffer {
  const header = Buffer.alloc(16);
  header.write(magic, 0, "latin1");
  header.writeUInt32BE(length, 4);
  header.writeBigUInt64BE(BigInt(simTimeMs), 8);
  return Buffer.concat([header, jpeg]);
}

async function startRun(engine: SimulationEngine = "gazebo") {
  let now = 1_000_000;
  const runner = mockChild();
  const feed = mockChild();
  const feedCalls: { command: string; args: string[] }[] = [];
  const handlers = createSimulationBridgeHandlers({
    engine,
    now: () => now,
    spawnRunner: () => runner.child,
    spawnCameraFeed: (command, args) => {
      feedCalls.push({ command, args });
      return feed.child;
    },
    cleanupContainers: async () => true,
  });
  const { session } = handlers;
  const runId = (await session.start()).status.runId!;
  const containers = getRunContainerNames(runId);
  session.handleRunnerMessage({ type: "containers", containers: [...containers] });
  const request = (id: string | null = runId, headers: Record<string, string> = { host: "localhost:3000" }) =>
    new Request(`http://localhost:3000/api/simulation/camera${id ? `?runId=${id}` : ""}`, { headers });
  return { handlers, session, runId, containers, feed, feedCalls, request, advance: (ms: number) => { now += ms; } };
}

describe("Simulation bridge camera feed", () => {
  it("starts the feed inside the run's PX4 container only on Gazebo", async () => {
    const gazebo = await startRun();
    expect(gazebo.feedCalls).toHaveLength(1);
    expect(gazebo.feedCalls[0]!.command).toBe("docker");
    expect(gazebo.feedCalls[0]!.args.slice(0, 6)).toEqual(["exec", "-i", gazebo.containers[0], "python3", "-u", CAMERA_FEED_SCRIPT]);
    expect(gazebo.feedCalls[0]!.args).not.toContain("-p");
    expect(gazebo.session.getSnapshot().status.camera).toEqual({ available: false, frameSeq: 0, frameAgeMs: null });

    const sih = await startRun("sih");
    expect(sih.feedCalls).toHaveLength(0);
    expect(sih.session.getSnapshot().status.camera).toBeUndefined();
    expect((await sih.handlers.camera(sih.request())).status).toBe(404);
  });

  it("reassembles frames split across chunks and reports freshness", async () => {
    const run = await startRun();
    const data = Buffer.concat([packFrame(Buffer.from("first-jpeg")), packFrame(Buffer.from("second-jpeg"))]);
    run.feed.stdout.write(data.subarray(0, 7));
    run.feed.stdout.write(data.subarray(7, 30));
    run.feed.stdout.write(data.subarray(30));
    await new Promise((resolve) => setImmediate(resolve));

    const status = run.session.getSnapshot().status;
    expect(simulationStatusSchema.safeParse(status).success).toBe(true);
    expect(status.camera).toEqual({ available: true, frameSeq: 2, frameAgeMs: 0 });
    expect(status.events.map((event) => event.label)).toContain("Camera feed started");

    run.advance(SIMULATION_MAX_SAMPLE_AGE_MS + 1);
    expect(run.session.getSnapshot().status.camera).toEqual({
      available: false,
      frameSeq: 2,
      frameAgeMs: SIMULATION_MAX_SAMPLE_AGE_MS + 1,
    });
  });

  it("stops the feed on a malformed or oversized frame without failing the run", async () => {
    for (const bad of [
      packFrame(Buffer.from("x"), 0, "NOPE"),
      packFrame(Buffer.alloc(0), 0, "SIMF", CAMERA_MAX_FRAME_BYTES + 1),
    ]) {
      const run = await startRun();
      run.session.consumeCameraData(bad);
      expect(run.feed.killed).toEqual(["SIGKILL"]);
      const status = run.session.getSnapshot().status;
      expect(status.camera?.frameSeq).toBe(0);
      expect(status.phase).toBe("starting");
      expect(status.error).toBeNull();
    }
  });

  it("streams MJPEG to a loopback viewer of the active run and ends it at teardown", async () => {
    const run = await startRun();
    run.session.consumeCameraData(packFrame(Buffer.from("frame-one")));
    const response = await run.handlers.camera(run.request());
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("multipart/x-mixed-replace; boundary=simframe");
    expect(response.headers.get("cache-control")).toBe("no-store");

    const reader = response.body!.getReader();
    const first = Buffer.from((await reader.read()).value!).toString("latin1");
    expect(first).toBe("--simframe\r\nContent-Type: image/jpeg\r\nContent-Length: 9\r\n\r\nframe-one\r\n");
    run.session.consumeCameraData(packFrame(Buffer.from("frame-two!")));
    expect(Buffer.from((await reader.read()).value!).toString("latin1")).toContain("Content-Length: 10\r\n\r\nframe-two!");

    await run.session.end(run.runId);
    expect((await reader.read()).done).toBe(true);
    expect(run.feed.killed).toEqual(["SIGKILL"]);
    expect((await run.handlers.camera(run.request())).status).toBe(404);
  });

  it("reports measured camera pointing from telemetry and drops out-of-range values", async () => {
    const run = await startRun();
    const sample = { type: "telemetry", lat: 47.4, lon: 8.5, alt_m: 10, north_progress_m: 1, speed_m_s: 4, north_speed_m_s: 4 };
    run.session.handleRunnerMessage({ ...sample, camera_heading_deg: 270, camera_pitch_deg: -30 });
    const status = run.session.getSnapshot().status;
    expect(status.telemetry?.camera).toEqual({ headingDeg: 270, pitchDeg: -30 });
    expect(simulationStatusSchema.safeParse(status).success).toBe(true);

    run.session.handleRunnerMessage({ ...sample, camera_heading_deg: 360, camera_pitch_deg: -30 });
    expect(run.session.getSnapshot().status.telemetry?.camera).toBeUndefined();
    run.session.handleRunnerMessage(sample);
    expect(run.session.getSnapshot().status.telemetry?.camera).toBeUndefined();
  });

  it("reports imagery scenery with its attribution once the runner loads it", async () => {
    const run = await startRun();
    expect(run.session.getSnapshot().status.camera?.imagery).toBeUndefined();
    run.session.handleRunnerMessage({ type: "scenery", kind: "imagery", attribution: "\u00a9 Example" });
    const status = run.session.getSnapshot().status;
    expect(status.camera?.imagery).toEqual({ attribution: "\u00a9 Example" });
    expect(simulationStatusSchema.safeParse(status).success).toBe(true);
  });

  it("rejects other runs, foreign origins and excess viewers", async () => {
    const run = await startRun();
    expect((await run.handlers.camera(run.request("sim_other"))).status).toBe(404);
    expect((await run.handlers.camera(run.request(null))).status).toBe(404);
    expect((await run.handlers.camera(run.request(run.runId, { host: "evil.example" }))).status).toBe(403);
    expect((await run.handlers.camera(run.request(run.runId, { host: "localhost:3000", origin: "https://evil.example" }))).status).toBe(403);
    expect((await run.handlers.camera(run.request(run.runId, { host: "localhost:3000", "sec-fetch-site": "cross-site" }))).status).toBe(403);

    const viewers = [];
    for (let i = 0; i < CAMERA_MAX_VIEWERS; i++) viewers.push(await run.handlers.camera(run.request()));
    expect(viewers.every((viewer) => viewer.status === 200)).toBe(true);
    expect((await run.handlers.camera(run.request())).status).toBe(429);
    await viewers[0]!.body!.cancel();
    expect((await run.handlers.camera(run.request())).status).toBe(200);
  });
});
