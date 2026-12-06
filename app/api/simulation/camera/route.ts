import "server-only";
import { simulationBridge, isBridgeOptedIn, disabledResponse } from "../bridge.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!isBridgeOptedIn()) {
    return disabledResponse();
  }
  return simulationBridge.camera(request);
}
