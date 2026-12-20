import { randomUUID } from "node:crypto";
import type { TelemetryResponse } from "@tripbar/shared/schemas";
import { getTelemetrySnapshot } from "@tripbar/stellar-client/risk";
import { ensureMonorepoEnvLoaded } from "./rate-limit";

export interface TelemetryHandlerDeps {
  readonly getTelemetry?: () => Promise<TelemetryResponse>;
  readonly log?: (line: string) => void;
}

export function createTelemetryHandler(deps: TelemetryHandlerDeps = {}) {
  const getTelemetry =
    deps.getTelemetry ??
    (() => {
      ensureMonorepoEnvLoaded();
      return getTelemetrySnapshot({ env: process.env });
    });
  const log = deps.log ?? ((line: string) => console.info(line));

  return async function handleTelemetryGet(_request: Request): Promise<Response> {
    const requestId = randomUUID();
    const startedMs = Date.now();

    try {
      const snapshot = await getTelemetry();
      const latencyMs = Date.now() - startedMs;

      log(
        JSON.stringify({
          route: "/api/telemetry",
          requestId,
          cacheStatus: snapshot.cacheStatus,
          degraded: snapshot.degraded,
          latencyMs,
          txHash: null,
        }),
      );

      return Response.json(snapshot, {
        status: 200,
        headers: {
          "Cache-Control": "public, s-maxage=15, stale-while-revalidate=105",
          "X-Tripbar-Cache": snapshot.cacheStatus,
          "X-Tripbar-Snapshot-Hash": snapshot.snapshotHash,
          "X-Request-Id": requestId,
        },
      });
    } catch (error) {
      const latencyMs = Date.now() - startedMs;
      const message = error instanceof Error ? error.message : String(error);

      log(
        JSON.stringify({
          route: "/api/telemetry",
          requestId,
          cacheStatus: "ERROR",
          latencyMs,
          txHash: null,
          error: message,
        }),
      );

      return Response.json(
        {
          error: message,
          code: "TELEMETRY_UNAVAILABLE",
          requestId,
        },
        {
          status: 503,
          headers: {
            "Cache-Control": "no-store",
            "X-Request-Id": requestId,
          },
        },
      );
    }
  };
}

export const defaultTelemetryGet = createTelemetryHandler();
