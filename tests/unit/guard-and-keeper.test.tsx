// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { AssetRiskReport } from "@tripbar/shared/schemas";
import { fetchPublicMarketSpotPrices } from "@tripbar/stellar-client/feeds";
import { evaluateAssetGuard, findTrackedAsset } from "@tripbar/stellar-client/guard";
import {
  formatWebhookPayload,
  InvalidWebhookUrlError,
  validateWebhookUrl,
} from "@tripbar/stellar-client/keeper";
import { afterEach, describe, expect, it } from "vitest";
import { PolicyDeployAndGuardPanel } from "../../apps/web/src/components/PolicyDeployAndGuardPanel.js";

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
