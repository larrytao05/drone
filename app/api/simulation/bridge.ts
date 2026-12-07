import "server-only";
import { createSimulationBridgeHandlers } from "../../../web/server/simulation-bridge.ts";

declare global {
  var droneSimulationBridgeHandlers: ReturnType<typeof createSimulationBridgeHandlers> | undefined;
}

export const simulationBridge = (globalThis.droneSimulationBridgeHandlers ??= createSimulationBridgeHandlers({ dockerMode: true }));

export function isBridgeOptedIn(): boolean {
  if (process.env.NODE_ENV === "production") {
    return false;
  }
  return (
    process.env.ENABLE_SIMULATION_BRIDGE === "1" ||
    process.env.ENABLE_SIMULATION_BRIDGE === "true" ||
    process.env.SIMULATION_ENABLED === "1"
  );
}

export function disabledResponse(): Response {
  return new Response(
    JSON.stringify({
      ok: false,
      error: {
        code: "PREREQUISITE_MISSING",
        message:
          "Simulation bridge is disabled. Set ENABLE_SIMULATION_BRIDGE=1 to enable in dev/local environments.",
      },
    }),
    {
      status: 404,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    }
  );
}
