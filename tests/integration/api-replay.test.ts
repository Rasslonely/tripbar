import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReplayProofResult } from "@tripbar/shared/schemas";
import { ChannelBusyError, PollTimeoutError } from "@tripbar/stellar-client/relayer";
import { describe, expect, it } from "vitest";
import type { RateLimitRedisStore } from "../../apps/web/src/lib/rate-limit.js";
import { createReplayHandler } from "../../apps/web/src/lib/replay-handler.js";

const ROOT = resolve(import.meta.dirname, "../..");

function createRealRedisProtocolStore(): RateLimitRedisStore {
  const strings = new Map<string, string>();
  const counters = new Map<string, number>();

  return {
    async eval(_script: string, keys: string[], args: string[]) {
      const key = keys[0] ?? "";
      const windowSecs = Number(args[0] ?? 60);
      const next = (counters.get(key) ?? 0) + 1;
      counters.set(key, next);
      return [next, windowSecs];
    },
    async get<T>(key: string) {
      const raw = strings.get(key);
      if (raw === undefined) {
        return null;
      }
      return JSON.parse(raw) as T;
    },
    async set(key: string, value: unknown) {
      strings.set(key, JSON.stringify(value));
      return "OK";
    },
  };
}

function sampleReplayResult(hashChar: string): ReplayProofResult {
  const txHash = hashChar.repeat(64);
  return {
    scenario: "YIELD_BLOX_100X",
    assetId: "EURC:TESTNET_FX",
    txHash,
    explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
    observedSpreadBps: 917315,
    circuitTripped: true,
    unprotectedBorrowOutcome: "APPROVED (DRAINED)",
    tripbarBorrowOutcome: "BLOCKED (OracleReturnedNone)",
    ttlLedgersAfter: 518400,
    executedAt: "2026-12-14T15:02:00.000Z",
  };
}

describe("Execution Unit 07-01: POST /api/sandbox/replay rate limit & idempotency", () => {
  it("validates malformed JSON and unsupported scenarios with HTTP 400", async () => {
    const handler = createReplayHandler({
      store: createRealRedisProtocolStore(),
      executeReplay: async () => sampleReplayResult("a"),
      log: () => {},
    });

    const badJson = await handler(
      new Request("http://localhost:3000/api/sandbox/replay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: "{bad-json",
      }),
    );
    expect(badJson.status).toBe(400);

    const badPayload = await handler(
      new Request("http://localhost:3000/api/sandbox/replay", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.10" },
        body: JSON.stringify({ scenario: "NOT_VALID", assetId: "EURC", idempotencyKey: "short" }),
      }),
    );
    expect(badPayload.status).toBe(400);
    const errBody = (await badPayload.json()) as { error?: string };
    expect(errBody.error).toBeTruthy();
  });

  it("caches idempotencyKey for 120s and enforces 5/min sliding rate limit with HTTP 429 + Retry-After", async () => {
    let relayerCalls = 0;
    const store = createRealRedisProtocolStore();
    const handler = createReplayHandler({
      store,
      rateLimitPerMin: 5,
      executeReplay: async () => {
        relayerCalls += 1;
        return sampleReplayResult(String(relayerCalls));
      },
      log: () => {},
    });

    const makeReq = (idempotencyKey: string, ip = "198.51.100.7") =>
      handler(
        new Request("http://localhost:3000/api/sandbox/replay", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
          body: JSON.stringify({
            scenario: "YIELD_BLOX_100X",
            assetId: "EURC:TESTNET_FX",
            idempotencyKey,
          }),
        }),
      );

    // First call executes relayer once.
    const first = await makeReq("idemp-key-000001");
    expect(first.status).toBe(200);
    expect(first.headers.get("X-Tripbar-Idempotent-Replay")).toBe("miss");
    const firstJson = (await first.json()) as ReplayProofResult;

    // Duplicate click with same idempotencyKey returns identical proof without hitting relayer again.
    const dup = await makeReq("idemp-key-000001");
    expect(dup.status).toBe(200);
    expect(dup.headers.get("X-Tripbar-Idempotent-Replay")).toBe("hit");
    const dupJson = (await dup.json()) as ReplayProofResult;
    expect(dupJson).toEqual(firstJson);
    expect(relayerCalls).toBe(1);

    // Exhaust remaining 4 unique requests inside the 5/min quota.
    for (const idx of [2, 3, 4, 5]) {
      const ok = await makeReq(`idemp-key-00000${idx}`);
      expect(ok.status).toBe(200);
    }

    // 6th request inside 60s from same IP MUST fail with 429 + Retry-After.
    const throttled = await makeReq("idemp-key-000006");
    expect(throttled.status).toBe(429);
    expect(Number(throttled.headers.get("Retry-After"))).toBeGreaterThan(0);
    const throttledBody = (await throttled.json()) as { code?: string };
    expect(throttledBody.code).toBe("RATE_LIMIT_EXCEEDED");
  });

  it("maps relayer ChannelBusyError to 429 and PollTimeoutError to 504 with zero secret leakage", async () => {
    const busyHandler = createReplayHandler({
      store: null,
      executeReplay: async () => {
        throw new ChannelBusyError();
      },
      log: () => {},
    });
    const busyRes = await busyHandler(
      new Request("http://localhost:3000/api/sandbox/replay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenario: "YIELD_BLOX_100X",
          assetId: "EURC:TESTNET_FX",
          idempotencyKey: "idemp-busy-0001",
        }),
      }),
    );
    expect(busyRes.status).toBe(429);
    const busyText = await busyRes.text();
    expect(busyText).not.toMatch(/\bS[A-Z0-9]{55}\b/);

    const timeoutHandler = createReplayHandler({
      store: null,
      executeReplay: async () => {
        throw new PollTimeoutError("c".repeat(64), 8_500);
      },
      log: () => {},
    });
    const timeoutRes = await timeoutHandler(
      new Request("http://localhost:3000/api/sandbox/replay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scenario: "RESET",
          assetId: "EURC:TESTNET_FX",
          idempotencyKey: "idemp-timeout-0001",
        }),
      }),
    );
    expect(timeoutRes.status).toBe(504);

    const routeSource = readFileSync(
      resolve(ROOT, "apps/web/src/app/api/sandbox/replay/route.ts"),
      "utf8",
    );
    const rateLimitSource = readFileSync(resolve(ROOT, "apps/web/src/lib/rate-limit.ts"), "utf8");
    expect(routeSource).not.toContain("ORACLE_ADMIN_SECRET_KEY");
    expect(rateLimitSource).not.toContain("ORACLE_ADMIN_SECRET_KEY");
  });
});
