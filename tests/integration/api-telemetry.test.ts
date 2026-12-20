import { type TelemetryResponse, TelemetryResponseSchema } from "@tripbar/shared/schemas";
import { describe, expect, it } from "vitest";
import { createTelemetryHandler } from "../../apps/web/src/lib/telemetry-handler.js";

function sampleTelemetry(): TelemetryResponse {
  return {
    generatedAt: "2026-12-14T15:00:00.000Z",
    snapshotHash: "a".repeat(64),
    cacheStatus: "MISS",
    degraded: false,
    latestTestnetLedger: 6250000,
    assets: [
      {
        id: "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
        code: "USTRY",
        issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
        isSandboxOnly: false,
        reflectorPrice1e14: "105200000000000",
        pythPrice1e14: null,
        redstonePrice1e14: null,
        chaosPrice1e14: null,
        reflectorUsd: 1.052,
        pythUsd: null,
        spreadBps: null,
        sdexTwoPercentDepthUsd: 12450,
        issuerFlags: {
          authRequired: true,
          authRevocable: true,
          authClawbackEnabled: true,
        },
        oracleTtlLedgers: null,
        circuitTripped: false,
        tripReason: "None",
        failMode: "HaltReturnNone",
        feedStatus: "LIVE",
      },
    ],
    bootstrapProofs: [
      {
        step: "deploy_oracle",
        txHash: "b".repeat(64),
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${"b".repeat(64)}`,
      },
    ],
  };
}

describe("Execution Unit 07-01: GET /api/telemetry route contract", () => {
  it("returns 200 TelemetryResponse JSON, SWR Cache-Control headers, and zero secrets", async () => {
    const logs: string[] = [];
    const handler = createTelemetryHandler({
      getTelemetry: async () => sampleTelemetry(),
      log: (line) => logs.push(line),
    });

    const response = await handler(new Request("http://localhost:3000/api/telemetry"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=15");
    expect(response.headers.get("X-Tripbar-Cache")).toBe("MISS");
    expect(response.headers.get("X-Tripbar-Snapshot-Hash")).toBe("a".repeat(64));
    expect(response.headers.get("X-Request-Id")).toBeTruthy();

    const rawBody = await response.text();
    expect(rawBody).not.toMatch(/\bS[A-Z0-9]{55}\b/);
    expect(rawBody).not.toContain("ORACLE_ADMIN_SECRET_KEY");

    const parsed = TelemetryResponseSchema.parse(JSON.parse(rawBody));
    expect(parsed.assets[0]?.issuerFlags.authClawbackEnabled).toBe(true);
    expect(parsed.assets[0]?.issuerFlags.authRevocable).toBe(true);

    expect(logs.length).toBe(1);
    const logObj = JSON.parse(logs[0] ?? "{}") as Record<string, unknown>;
    expect(logObj.route).toBe("/api/telemetry");
    expect(logObj.cacheStatus).toBe("MISS");
  });

  it("returns HTTP 503 structured error JSON when telemetry builder fails", async () => {
    const handler = createTelemetryHandler({
      getTelemetry: async () => {
        throw new Error("RPC upstream unreachable");
      },
      log: () => {},
    });

    const response = await handler(new Request("http://localhost:3000/api/telemetry"));
    expect(response.status).toBe(503);
    const body = (await response.json()) as { error?: string; requestId?: string };
    expect(body.error).toContain("RPC upstream unreachable");
    expect(body.requestId).toBeTruthy();
  });
});
