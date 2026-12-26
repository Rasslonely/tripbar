// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TelemetryResponse } from "@tripbar/shared/schemas";
import { afterEach, describe, expect, it } from "vitest";
import { HeaderStatusBar } from "../../apps/web/src/components/HeaderStatusBar.js";
import { RiskMatrixTable } from "../../apps/web/src/components/RiskMatrixTable.js";

afterEach(() => {
  cleanup();
});

function buildFixtureTelemetry(): TelemetryResponse {
  return {
    generatedAt: "2026-12-14T15:10:00.000Z",
    snapshotHash: "c".repeat(64),
    cacheStatus: "HIT",
    degraded: true,
    latestTestnetLedger: 6251234,
    assets: [
      {
        id: "EURC:TESTNET_FX",
        code: "EURC",
        issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
        isSandboxOnly: true,
        reflectorPrice1e14: "105300000000000",
        pythPrice1e14: "105320000000000",
        redstonePrice1e14: null,
        chaosPrice1e14: "10000000000000000",
        reflectorUsd: 1.053,
        pythUsd: 1.0532,
        spreadBps: 2,
        sdexTwoPercentDepthUsd: 84210.5,
        issuerFlags: {
          authRequired: true,
          authRevocable: false,
          authClawbackEnabled: false,
        },
        oracleTtlLedgers: 518390,
        circuitTripped: true,
        tripReason: "CrossSourceSpread",
        failMode: "HaltReturnNone",
        feedStatus: "LIVE",
      },
      {
        id: "USTRY:GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
        code: "USTRY",
        issuer: "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC",
        isSandboxOnly: false,
        reflectorPrice1e14: null,
        pythPrice1e14: null,
        redstonePrice1e14: null,
        chaosPrice1e14: null,
        reflectorUsd: null,
        pythUsd: null,
        spreadBps: null,
        sdexTwoPercentDepthUsd: 14200,
        issuerFlags: {
          authRequired: true,
          authRevocable: true,
          authClawbackEnabled: true,
        },
        oracleTtlLedgers: null,
        circuitTripped: false,
        tripReason: "None",
        failMode: "HaltReturnNone",
        feedStatus: "UNCONFIGURED",
      },
      {
        id: "XLM:native",
        code: "XLM",
        issuer: null,
        isSandboxOnly: false,
        reflectorPrice1e14: "21500000000000",
        pythPrice1e14: null,
        redstonePrice1e14: null,
        chaosPrice1e14: null,
        reflectorUsd: 0.215,
        pythUsd: null,
        spreadBps: null,
        sdexTwoPercentDepthUsd: null,
        issuerFlags: {
          authRequired: false,
          authRevocable: false,
          authClawbackEnabled: false,
        },
        oracleTtlLedgers: 518120,
        circuitTripped: false,
        tripReason: "None",
        failMode: "ClampToLastSafeTWAP",
        feedStatus: "DEGRADED",
      },
    ],
    bootstrapProofs: [
      {
        step: "deploy_oracle",
        txHash: "d".repeat(64),
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${"d".repeat(64)}`,
      },
    ],
  };
}

describe("Execution Unit 07-04: HeaderStatusBar & open hairline RiskMatrixTable", () => {
  it("renders tabular-nums matrix, USTRY CLAWBACK/REVOCABLE/AUTH flags, UNCONFIGURED/DEGRADED pills without NaN, and copyable SEP-40 ID", async () => {
    const telemetry = buildFixtureTelemetry();
    const copiedValues: string[] = [];
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (text: string) => {
          copiedValues.push(text);
        },
      },
      configurable: true,
    });

    let refreshCount = 0;
    render(
      <>
        <HeaderStatusBar
          telemetry={telemetry}
          oracleId="CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU"
          chaosFeedId="CA2CH7YH3VF44IVJDLDMQOTG2YCWA3DHU7INCT5UOQ52XIHZLO7A4N3V"
          isRefreshing={false}
          onRefresh={() => {
            refreshCount += 1;
          }}
        />
        <RiskMatrixTable telemetry={telemetry} isLoading={false} errorMessage={null} />
      </>,
    );

    expect(screen.getByRole("heading", { level: 1, name: /Tripbar/i })).toBeTruthy();
    expect(screen.getByText(/6,251,234/)).toBeTruthy();

    const copyBtn = screen.getByRole("button", { name: /Copy SEP-40 contract ID/i });
    fireEvent.click(copyBtn);
    expect(copiedValues).toEqual(["CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU"]);

    fireEvent.click(screen.getByRole("button", { name: /Refresh live feeds/i }));
    expect(refreshCount).toBe(1);

    const table = screen.getByRole("table", { name: /Cross-source oracle risk matrix/i });
    expect(table.className).toContain("tabular-nums");
    expect(table.parentElement?.className).toContain("overflow-x-auto");

    expect(screen.getAllByText("CLAWBACK").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("REVOCABLE").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("AUTH").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("UNCONFIGURED").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("DEGRADED").length).toBeGreaterThanOrEqual(1);
    expect(document.body.textContent).not.toContain("NaN");
    expect(document.body.textContent).not.toContain("$0.00");

    fireEvent.click(screen.getByRole("tab", { name: /Tripped/i }));
    expect(screen.getByText("EURC")).toBeTruthy();
    expect(screen.queryByText("USTRY")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Inspect EURC/i }));
    expect(screen.getByText(/Trip reason: CrossSourceSpread/)).toBeTruthy();

    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByText(/Trip reason: CrossSourceSpread/)).toBeNull();
    });
  });

  it("supports keyboard tablist navigation, visible search label, and filter clearing", () => {
    const telemetry = buildFixtureTelemetry();
    render(<RiskMatrixTable telemetry={telemetry} isLoading={false} errorMessage={null} />);

    const allTab = screen.getByRole("tab", { name: /All assets/i });
    const liveTab = screen.getByRole("tab", { name: /Live feeds/i });
    fireEvent.keyDown(allTab, { key: "ArrowRight" });
    expect(liveTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText("USTRY")).toBeTruthy();
    expect(screen.queryByText("EURC")).toBeNull();

    const searchInput = screen.getByLabelText("Search tracked assets");
    fireEvent.change(searchInput, { target: { value: "XLM" } });
    expect(screen.getByText("XLM")).toBeTruthy();
    expect(screen.queryByText("USTRY")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Clear asset filter/i }));
    expect(screen.getByText("USTRY")).toBeTruthy();
  });

  it("renders RADAR ONLY for off-chain unprotected assets and shows secondary reference feed provenance", () => {
    const telemetry = buildFixtureTelemetry();
    const enriched: TelemetryResponse = {
      ...telemetry,
      assets: telemetry.assets.map((item) => {
        if (item.code === "USTRY") {
          return {
            ...item,
            onChainProtected: false,
            primarySourceLabel: "Mainnet Horizon RWA",
          };
        }
        if (item.code === "XLM") {
          return {
            ...item,
            onChainProtected: true,
            primarySourceLabel: "Testnet Reflector Crypto",
            secondaryReflectorUsd: 0.2148,
            secondarySourceLabel: "Mainnet Reflector",
          };
        }
        return item;
      }),
    };

    render(<RiskMatrixTable telemetry={enriched} isLoading={false} errorMessage={null} />);

    expect(screen.getByText("RADAR ONLY")).toBeTruthy();
    expect(screen.getByText("Mainnet Reflector")).toBeTruthy();
    expect(screen.getByText("$0.2148")).toBeTruthy();
  });

  it("renders RedStone Mainnet as reference feed for XLM and primary feed for USTRY", () => {
    const telemetry = buildFixtureTelemetry();
    const withRedstone: TelemetryResponse = {
      ...telemetry,
      assets: telemetry.assets.map((item) => {
        if (item.code === "USTRY") {
          return {
            ...item,
            feedStatus: "LIVE",
            primarySourceLabel: "RedStone Mainnet",
            redstonePrice1e14: "108420000000000",
            redstoneUsd: 1.0842,
            onChainProtected: false,
          };
        }
        if (item.code === "XLM") {
          return {
            ...item,
            feedStatus: "LIVE",
            primarySourceLabel: "Testnet Reflector Crypto",
            redstonePrice1e14: "11300000000000",
            redstoneUsd: 0.113,
            onChainProtected: true,
          };
        }
        return item;
      }),
    };

    render(<RiskMatrixTable telemetry={withRedstone} isLoading={false} errorMessage={null} />);

    expect(screen.getAllByText("RedStone Mainnet").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("$1.0842")).toBeTruthy();
    expect(screen.getByText("$0.1130")).toBeTruthy();
    expect(screen.getByText("RedStone only")).toBeTruthy();
    expect(screen.getAllByText("Single leg").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("0 bps")).toBeNull();
  });

  it("renders crisp loading and error states when telemetry is unavailable", () => {
    render(<RiskMatrixTable telemetry={null} isLoading={true} errorMessage={null} />);
    expect(screen.getByText(/Loading live Stellar oracle telemetry/i)).toBeTruthy();

    cleanup();
    render(
      <RiskMatrixTable
        telemetry={null}
        isLoading={false}
        errorMessage="Testnet Soroban RPC unreachable"
      />,
    );
    expect(screen.getByText(/Testnet Soroban RPC unreachable/i)).toBeTruthy();
  });
});
