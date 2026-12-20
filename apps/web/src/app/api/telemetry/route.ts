import { defaultTelemetryGet } from "@/lib/telemetry-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  return defaultTelemetryGet(request);
}
