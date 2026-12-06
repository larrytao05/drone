import "server-only";
import { simulationBridge as bridge, isBridgeOptedIn, disabledResponse } from "./bridge.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!isBridgeOptedIn()) {
    return disabledResponse();
  }
  return bridge.get(request);
}

export async function POST(request: Request): Promise<Response> {
  if (!isBridgeOptedIn()) {
    return disabledResponse();
  }
  return bridge.post(request);
}
