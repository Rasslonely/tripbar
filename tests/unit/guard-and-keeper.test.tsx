// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AssetRiskReport } from "@tripbar/shared/schemas";
import { fetchPublicMarketSpotPrices } from "@tripbar/stellar-client/feeds";
import { evaluateAssetGuard, findTrackedAsset } from "@tripbar/stellar-client/guard";
import {
  assertWebhookDnsPublic,
  dispatchKeeperWebhook,
  formatWebhookPayload,
  InvalidWebhookUrlError,
  isBlockedIpAddress,
  type KeeperCycleReport,
  validateWebhookUrl,
} from "@tripbar/stellar-client/keeper";
import { afterEach, describe, expect, it } from "vitest";
import { PolicyDeployAndGuardPanel } from "../../apps/web/src/components/PolicyDeployAndGuardPanel.js";
import {
  createKeeperGetHandler,
  createKeeperPostHandler,
  isAuthorizedBearerToken,
} from "../../apps/web/src/lib/keeper-handler.js";
import type { RateLimitRedisStore } from "../../apps/web/src/lib/rate-limit.js";
import {
  resolveTestnetFeedsForAsset,
  TESTNET_REFLECTOR_CRYPTO_ID,
  TESTNET_REFLECTOR_FX_ID,
} from "../../apps/web/src/lib/self-deploy.js";

afterEach(() => {
  cleanup();
});

function makeAsset(overrides: Partial<AssetRiskReport> = {}): AssetRiskReport {
  return {
    id: "XLM:native",
    code: "XLM",
    issuer: null,
    isSandboxOnly: false,
    reflectorPrice1e14: "12000000000000",
    pythPrice1e14: null,
    redstonePrice1e14: null,
    chaosPrice1e14: null,
    reflectorUsd: 0.12,
    pythUsd: null,
    spreadBps: 12,
    sdexTwoPercentDepthUsd: 80_000,
    issuerFlags: {
      authRequired: false,
      authRevocable: false,
      authClawbackEnabled: false,
    },
    oracleTtlLedgers: 400_000,
    circuitTripped: false,
    tripReason: "None",
    failMode: "HaltReturnNone",
    feedStatus: "LIVE",
    primarySourceLabel: "Testnet Reflector Crypto",
    secondaryReflectorUsd: 0.1199,
    secondarySourceLabel: "Mainnet Reflector",
    onChainProtected: true,
    ...overrides,
  };
}

describe("Tahap 1 & 2: Guard API, SSRF-safe Keeper Webhooks, Public Market Spot & Self-Deploy Panel", () => {
  it("classifies SAFE, CAUTION (thin RWA + clawback + low TTL), and HALT verdicts accurately", () => {
    const ctx = {
      oracleId: "CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU",
      snapshotHash: "a".repeat(64),
      evaluatedAt: "2026-12-20T10:00:00.000Z",
    };

    const safe = evaluateAssetGuard(makeAsset(), ctx);
    expect(safe.verdict).toBe("SAFE");
    expect(safe.recommendedFailMode).toBe("ClampToLastSafeTWAP");
    expect(safe.recommendedMaxDeviationBps).toBe(300);

    const ustry = evaluateAssetGuard(
      makeAsset({
        id: "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
        code: "USTRY",
        sdexTwoPercentDepthUsd: 59,
        feedStatus: "UNCONFIGURED",
        onChainProtected: false,
        issuerFlags: {
          authRequired: true,
          authRevocable: true,
          authClawbackEnabled: true,
        },
      }),
      ctx,
    );
    expect(ustry.verdict).toBe("CAUTION");
    expect(ustry.recommendedFailMode).toBe("HaltReturnNone");
    expect(ustry.recommendedMaxDeviationBps).toBe(150);
    expect(ustry.reasons.some((r) => r.includes("$59"))).toBe(true);

    const safeWithRedstone = evaluateAssetGuard(
      makeAsset({
        redstonePrice1e14: "11980000000000",
        redstoneUsd: 0.1198,
      }),
      ctx,
    );
    expect(safeWithRedstone.verdict).toBe("SAFE");
    expect(safeWithRedstone.referenceSource).toBe("RedStone Mainnet");
    expect(safeWithRedstone.referencePriceUsd).toBeCloseTo(0.1198, 4);

    const ustryRedstone = evaluateAssetGuard(
      makeAsset({
        id: "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
        code: "USTRY",
        reflectorPrice1e14: null,
        reflectorUsd: null,
        redstonePrice1e14: "108420000000000",
        redstoneUsd: 1.0842,
        sdexTwoPercentDepthUsd: 57,
        feedStatus: "LIVE",
        primarySourceLabel: "RedStone Mainnet",
        secondaryReflectorUsd: null,
        secondarySourceLabel: null,
        onChainProtected: false,
        issuerFlags: {
          authRequired: true,
          authRevocable: true,
          authClawbackEnabled: true,
        },
      }),
      ctx,
    );
    expect(ustryRedstone.verdict).toBe("CAUTION");
    expect(ustryRedstone.priceUsd).toBeCloseTo(1.0842, 4);
    expect(ustryRedstone.referencePriceUsd).toBeNull();
    expect(ustryRedstone.referenceSource).toBeNull();
    expect(ustryRedstone.recommendedFailMode).toBe("HaltReturnNone");
    expect(ustryRedstone.reasons.some((r) => r.includes("RedStone Mainnet"))).toBe(true);

    const halted = evaluateAssetGuard(
      makeAsset({
        circuitTripped: true,
        tripReason: "CrossSourceSpread",
        spreadBps: 917_315,
      }),
      ctx,
    );
    expect(halted.verdict).toBe("HALT");
    expect(
      findTrackedAsset([makeAsset(), makeAsset({ code: "EURC", id: "EURC:TESTNET_FX" })], "eurc")
        ?.code,
    ).toBe("EURC");
  });

  it("blocks SSRF webhook targets and formats Discord, Slack, and JSON payloads safely", () => {
    const blockedUrls = [
      "http://example.com/webhook",
      "https://localhost/hook",
      "https://127.0.0.1/hook",
      "https://169.254.169.254/latest/meta-data",
      "https://10.0.0.1/hook",
      "https://192.168.1.10/hook",
      "https://[::1]/hook",
      "https://user:pass@discord.com/api/webhooks/1/2",
    ];
    for (const url of blockedUrls) {
      expect(() => validateWebhookUrl(url)).toThrow(InvalidWebhookUrlError);
    }

    const discordUrl = validateWebhookUrl("https://discord.com/api/webhooks/123/abc");
    const slackUrl = validateWebhookUrl("https://hooks.slack.com/services/T0/B0/X");
    const genericUrl = validateWebhookUrl("https://alerts.example.org/tripbar");

    const summary = {
      checkedAt: "2026-12-20T10:00:00.000Z",
      latestTestnetLedger: 6_347_000,
      snapshotHash: "b".repeat(64),
      alerts: [
        {
          assetId: "USTRY:GCRY...",
          symbol: "USTRY",
          severity: "CAUTION" as const,
          summary: "Thin SDEX 2% depth ($59).",
        },
      ],
      onChainActions: [],
    };

    const discordPayload = formatWebhookPayload(discordUrl, summary);
    expect(discordPayload.provider).toBe("discord");
    expect(String(discordPayload.body.content)).toContain("USTRY");

    const slackPayload = formatWebhookPayload(slackUrl, summary);
    expect(slackPayload.provider).toBe("slack");
    expect(String(slackPayload.body.text)).toContain("6,347,000");

    const genericPayload = formatWebhookPayload(genericUrl, summary);
    expect(genericPayload.provider).toBe("generic");
    expect(genericPayload.body.source).toBe("tripbar-keeper");
  });

  it("blocks private DNS resolutions, IPv4-mapped IPv6 addresses, and HTTP 3xx webhook redirects", async () => {
    const blockedIps = [
      "127.0.0.1",
      "10.0.0.5",
      "172.16.0.1",
      "192.168.1.2",
      "169.254.169.254",
      "100.64.0.1",
      "192.0.0.1",
      "198.18.0.1",
      "224.0.0.1",
      "::1",
      "::",
      "fd12:3456::1",
      "fe80::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:a9fe:a9fe",
    ];
    for (const ip of blockedIps) {
      expect(isBlockedIpAddress(ip), `Expected ${ip} to be blocked`).toBe(true);
    }
    expect(isBlockedIpAddress("93.184.216.34")).toBe(false);
    expect(isBlockedIpAddress("2606:2800:220:1:248:1893:25c8:1946")).toBe(false);

    const url = validateWebhookUrl("https://hooks.example.org/tripbar");
    await expect(
      assertWebhookDnsPublic(url, async () => [{ address: "127.0.0.1", family: 4 }]),
    ).rejects.toThrow(InvalidWebhookUrlError);
    await expect(
      assertWebhookDnsPublic(url, async () => [{ address: "169.254.169.254", family: 4 }]),
    ).rejects.toThrow(InvalidWebhookUrlError);
    await expect(
      assertWebhookDnsPublic(url, async () => [{ address: "::ffff:7f00:1", family: 6 }]),
    ).rejects.toThrow(InvalidWebhookUrlError);
    await expect(assertWebhookDnsPublic(url, async () => [])).rejects.toThrow(
      InvalidWebhookUrlError,
    );
    await expect(
      assertWebhookDnsPublic(url, async () => [{ address: "93.184.216.34", family: 4 }]),
    ).resolves.toBeUndefined();

    const summary = {
      checkedAt: "2026-12-26T15:00:00.000Z",
      latestTestnetLedger: 6_455_000,
      snapshotHash: "c".repeat(64),
      alerts: [],
      onChainActions: [],
    };

    const dnsBlocked = await dispatchKeeperWebhook("https://rebind.example.org/hook", summary, {
      dnsLookup: async () => [{ address: "10.0.0.5", family: 4 }],
      fetchFn: async () => {
        throw new Error("fetch must not run when DNS resolves private");
      },
    });
    expect(dnsBlocked.attempted).toBe(false);
    expect(dnsBlocked.ok).toBe(false);

    let capturedRedirect: RequestRedirect | undefined;
    const redirectBlocked = await dispatchKeeperWebhook(
      "https://alerts.example.org/hook",
      summary,
      {
        dnsLookup: async () => [{ address: "93.184.216.34", family: 4 }],
        fetchFn: async (_input, init) => {
          capturedRedirect = init?.redirect;
          return new Response(null, {
            status: 302,
            headers: { Location: "http://169.254.169.254/latest/meta-data" },
          });
        },
      },
    );
    expect(capturedRedirect).toBe("error");
    expect(redirectBlocked.attempted).toBe(true);
    expect(redirectBlocked.ok).toBe(false);
    expect(redirectBlocked.status).toBe(302);
    expect(redirectBlocked.error).toContain("redirect");
  });

  it("enforces fail-closed CRON_SECRET GET auth and IP-rate-limited cached POST on keeper handlers", async () => {
    const sampleReport: KeeperCycleReport = {
      checkedAt: "2026-12-26T15:00:00.000Z",
      latestTestnetLedger: 6_455_000,
      snapshotHash: "d".repeat(64),
      evaluatedAssets: 6,
      verdicts: [],
      alerts: [],
      onChainActions: [],
      webhook: { attempted: false, ok: true, status: null, provider: null, error: null },
    };

    expect(isAuthorizedBearerToken("Bearer secret-123", "secret-123")).toBe(true);
    expect(isAuthorizedBearerToken("Bearer secret-124", "secret-123")).toBe(false);
    expect(isAuthorizedBearerToken("Bearer secret-123", "")).toBe(false);
    expect(isAuthorizedBearerToken(null, "secret-123")).toBe(false);

    let getCalls = 0;
    const unconfiguredGet = createKeeperGetHandler({
      env: { RELAYER_SECRET_KEYS: "dummy" },
      runKeeper: async () => {
        getCalls += 1;
        return sampleReport;
      },
    });
    const res503 = await unconfiguredGet(new Request("http://localhost:3000/api/cron/keeper"));
    expect(res503.status).toBe(503);
    expect(getCalls).toBe(0);

    const configuredGet = createKeeperGetHandler({
      env: { CRON_SECRET: "top-secret-token", RELAYER_SECRET_KEYS: "" },
      runKeeper: async () => {
        getCalls += 1;
        return sampleReport;
      },
    });
    const res401 = await configuredGet(
      new Request("http://localhost:3000/api/cron/keeper", {
        headers: { authorization: "Bearer wrong-token" },
      }),
    );
    expect(res401.status).toBe(401);
    expect(getCalls).toBe(0);

    const res200 = await configuredGet(
      new Request("http://localhost:3000/api/cron/keeper", {
        headers: { authorization: "Bearer top-secret-token" },
      }),
    );
    expect(res200.status).toBe(200);
    expect(getCalls).toBe(1);

    const counters = new Map<string, number>();
    const store: RateLimitRedisStore = {
      async eval(_script, keys, args) {
        const key = keys[0] ?? "";
        const next = (counters.get(key) ?? 0) + 1;
        counters.set(key, next);
        return [next, Number(args[0] ?? 60)];
      },
      async get() {
        return null;
      },
      async set() {
        return "OK";
      },
    };

    const capturedPostOpts: Array<{ executeOnChain: boolean; forceRefresh: boolean }> = [];
    const postHandler = createKeeperPostHandler({
      env: {},
      store,
      rateLimitPerMin: 2,
      dnsLookup: async (host) =>
        host === "private.example.org"
          ? [{ address: "127.0.0.1", family: 4 }]
          : [{ address: "93.184.216.34", family: 4 }],
      runKeeper: async (opts) => {
        capturedPostOpts.push({
          executeOnChain: opts.executeOnChain,
          forceRefresh: opts.forceRefresh,
        });
        return sampleReport;
      },
    });

    const post1 = await postHandler(
      new Request("http://localhost:3000/api/cron/keeper", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.42" },
        body: JSON.stringify({ webhookUrl: "https://private.example.org/hook" }),
      }),
    );
    expect(post1.status).toBe(400);

    const post2 = await postHandler(
      new Request("http://localhost:3000/api/cron/keeper", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.42" },
        body: JSON.stringify({ dryRun: true }),
      }),
    );
    expect(post2.status).toBe(200);
    expect(capturedPostOpts).toEqual([{ executeOnChain: false, forceRefresh: false }]);

    const post3 = await postHandler(
      new Request("http://localhost:3000/api/cron/keeper", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-forwarded-for": "198.51.100.42" },
        body: JSON.stringify({ dryRun: true }),
      }),
    );
    expect(post3.status).toBe(429);
    expect(Number(post3.headers.get("Retry-After"))).toBeGreaterThan(0);
  });

  it("restricts Testnet self-deploy feed pairing to wire-compatible EURC Reflector quorum", () => {
    const eurcFeeds = resolveTestnetFeedsForAsset("eurc");
    expect(eurcFeeds).toEqual([
      { contractId: TESTNET_REFLECTOR_FX_ID, symbol: "EUR" },
      { contractId: TESTNET_REFLECTOR_CRYPTO_ID, symbol: "EURC" },
    ]);
    expect(() => resolveTestnetFeedsForAsset("XLM")).toThrow(/EURC only/i);
    expect(() => resolveTestnetFeedsForAsset("USDC")).toThrow(/EURC only/i);
  });

  it("fetches CoinGecko spot prices and cleanly falls back to Kraken on failure", async () => {
    const cgFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          stellar: { usd: 0.118 },
          "usd-coin": { usd: 1.0 },
          "euro-coin": { usd: 1.066 },
          bitcoin: { usd: 46500 },
          ethereum: { usd: 1550 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );

    const cgRows = await fetchPublicMarketSpotPrices({ fetchFn: cgFetch });
    const xlmCg = cgRows.find((r) => r.symbol === "XLM");
    expect(xlmCg?.ok).toBe(true);
    if (xlmCg?.ok) {
      expect(xlmCg.sourceLabel).toBe("CoinGecko Spot");
      expect(xlmCg.usdPrice).toBeCloseTo(0.118, 4);
    }

    let callIndex = 0;
    const krakenFallbackFetch: typeof fetch = async () => {
      callIndex += 1;
      if (callIndex === 1) {
        return new Response("rate limited", { status: 429 });
      }
      return new Response(
        JSON.stringify({
          result: {
            XLMUSD: { c: ["0.119500"] },
            USDCUSD: { c: ["0.999900"] },
            XXBTZUSD: { c: ["46400.0"] },
            XETHZUSD: { c: ["1548.5"] },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const krakenRows = await fetchPublicMarketSpotPrices({ fetchFn: krakenFallbackFetch });
    const xlmKraken = krakenRows.find((r) => r.symbol === "XLM");
    expect(xlmKraken?.ok).toBe(true);
    if (xlmKraken?.ok) {
      expect(xlmKraken.sourceLabel).toBe("Kraken Spot");
      expect(xlmKraken.usdPrice).toBeCloseTo(0.1195, 4);
    }
  });

  it("renders PolicyDeployAndGuardPanel cleanly and handles Guard API probe response", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      const url = String(input);
      if (url.includes("/api/v1/guard/")) {
        return new Response(
          JSON.stringify({
            assetId: "USTRY:GCRY...",
            symbol: "USTRY",
            verdict: "CAUTION",
            reasons: ["Thin SDEX 2% manipulation cost ($59 < $1,000)."],
            recommendedFailMode: "HaltReturnNone",
            recommendedMaxDeviationBps: 150,
            manipulationCost2PctUsd: 59,
            spreadBps: null,
            onChainProtected: false,
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          latestTestnetLedger: 6_347_805,
          evaluatedAssets: 6,
          alerts: [],
          webhook: { attempted: false, ok: true, provider: null, status: null, error: null },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    try {
      render(
        <PolicyDeployAndGuardPanel
          assetCode="USTRY"
          maxDeviationBps={150}
          maxStalenessSecs={600}
          maxClampAgeSecs={900}
          failMode="HaltReturnNone"
        />,
      );

      expect(screen.getByText(/Deploy your own TripbarOracle/i)).toBeTruthy();
      expect(screen.getByRole("button", { name: /Connect Freighter \(Testnet\)/i })).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: /Probe Guard API/i }));
      await waitFor(() => {
        expect(screen.getByText("CAUTION")).toBeTruthy();
        expect(screen.getByText(/\$59 < \$1,000/)).toBeTruthy();
      });

      fireEvent.click(screen.getByRole("button", { name: /Run Keeper Check/i }));
      await waitFor(() => {
        expect(screen.getByText(/6,347,805/)).toBeTruthy();
        expect(screen.getByText(/Skipped \(no URL entered\)/i)).toBeTruthy();
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
