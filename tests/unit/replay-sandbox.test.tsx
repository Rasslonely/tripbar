// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReplayProofResult, TelemetryResponse } from "@tripbar/shared/schemas";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { ReplaySandboxPanel } from "../../apps/web/src/components/ReplaySandboxPanel.js";
import { TripbarConsoleShell } from "../../apps/web/src/components/TripbarConsoleShell.js";

beforeAll(() => {
  if (typeof window.matchMedia !== "function") {
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      value: (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
      }),
    });
  }
});

afterEach(() => {
  cleanup();
});

const SAMPLE_TELEMETRY: TelemetryResponse = {
  generatedAt: "2026-12-14T15:10:00.000Z",
  snapshotHash: "e".repeat(64),
  cacheStatus: "MISS",
  degraded: false,
  latestTestnetLedger: 6252000,
  assets: [
    {
      id: "EURC:TESTNET_FX",
      code: "EURC",
      issuer: "GDHU6WRG4IEQXM5NZ4BMPKOXHW76MZM4Y2IEMFDVXBSDP6SJY4ITNPP2",
      isSandboxOnly: true,
      reflectorPrice1e14: "105300000000000",
      pythPrice1e14: null,
      redstonePrice1e14: null,
      chaosPrice1e14: "105300000000000",
      reflectorUsd: 1.053,
      pythUsd: null,
      spreadBps: 0,
      sdexTwoPercentDepthUsd: 80000,
      issuerFlags: {
        authRequired: true,
        authRevocable: false,
        authClawbackEnabled: false,
      },
      oracleTtlLedgers: 518400,
      circuitTripped: false,
      tripReason: "None",
      failMode: "HaltReturnNone",
      feedStatus: "LIVE",
    },
  ],
  bootstrapProofs: [
    {
      step: "deploy_oracle",
      txHash: "f".repeat(64),
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${"f".repeat(64)}`,
    },
  ],
};

describe("Execution Unit 07-05: ReplaySandboxPanel & bounded Wayfind console", () => {
  it("badges TripbarChaosFeed as Testnet Sandbox, deduplicates double-clicks via idempotencyKey, and renders BlendProbe verdicts + explorer links", async () => {
    const proof: ReplayProofResult = {
      scenario: "YIELD_BLOX_100X",
      assetId: "EURC:TESTNET_FX",
      txHash: "1".repeat(64),
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${"1".repeat(64)}`,
      observedSpreadBps: 917315,
      circuitTripped: true,
      unprotectedBorrowOutcome: "APPROVED (DRAINED)",
      tripbarBorrowOutcome: "BLOCKED (OracleReturnedNone)",
      ttlLedgersAfter: 518400,
      executedAt: "2026-12-14T15:12:00.000Z",
    };

    let fetchCount = 0;
    let resolveFetch: ((res: Response) => void) | undefined;
    const controlledFetch: typeof fetch = () => {
      fetchCount += 1;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    };

    const recordedProofs: ReplayProofResult[] = [];
    render(
      <ReplaySandboxPanel
        chaosFeedId="CA2CH7YH3VF44IVJDLDMQOTG2YCWA3DHU7INCT5UOQ52XIHZLO7A4N3V"
        blendProbeId="CBEJTHJM37WW2MXN2G4YVT2SJCARSEGF47UIPEO2UZ7XVW7WIC5CPQRE"
        fetchImpl={controlledFetch}
        onProofExecuted={(item) => {
          recordedProofs.push(item);
        }}
      />,
    );

    expect(screen.getByText(/Testnet attack sandbox: TripbarChaosFeed/i)).toBeTruthy();

    const replayBtn = screen.getByRole("button", {
      name: /Replay YieldBlox-Pattern 100x Spike on Testnet EURC \(\$1\.05 -> \$100\)/i,
    });
    const resetBtn = screen.getByRole("button", { name: /Reset Sandbox Circuit/i });
    expect(resetBtn).toBeTruthy();

    fireEvent.click(replayBtn);
    fireEvent.click(replayBtn);
    expect(fetchCount).toBe(1);

    resolveFetch?.(
      new Response(JSON.stringify(proof), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await waitFor(() => {
      expect(screen.getByText("APPROVED (DRAINED)")).toBeTruthy();
      expect(screen.getByText("BLOCKED (OracleReturnedNone)")).toBeTruthy();
    });

    const explorerLink = screen.getByRole("link", {
      name: /Inspect Testnet tx on Stellar Expert/i,
    });
    expect(explorerLink.getAttribute("href")).toBe(proof.explorerUrl);
    expect(recordedProofs).toEqual([proof]);
  });

  it("respects the <= 3 bounded card ceiling across the full TripbarConsoleShell", () => {
    const { container } = render(
      <TripbarConsoleShell
        initialTelemetry={SAMPLE_TELEMETRY}
        initialError={null}
        oracleId="CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU"
        chaosFeedId="CA2CH7YH3VF44IVJDLDMQOTG2YCWA3DHU7INCT5UOQ52XIHZLO7A4N3V"
        blendProbeId="CBEJTHJM37WW2MXN2G4YVT2SJCARSEGF47UIPEO2UZ7XVW7WIC5CPQRE"
      />,
    );

    const boundedPanels = container.querySelectorAll("[data-bounded-panel]");
    expect(boundedPanels.length).toBeLessThanOrEqual(3);
    expect(boundedPanels.length).toBe(2);
    expect(screen.getByText("deploy_oracle")).toBeTruthy();
  });

  it("renders non-contradictory verdict explanation for STALE_FEED rejection", async () => {
    const staleProof: ReplayProofResult = {
      scenario: "STALE_FEED",
      assetId: "EURC:TESTNET_FX",
      txHash: "2".repeat(64),
      explorerUrl: `https://stellar.expert/explorer/testnet/tx/${"2".repeat(64)}`,
      observedSpreadBps: 0,
      circuitTripped: true,
      unprotectedBorrowOutcome: "REJECTED (StalePrice)",
      tripbarBorrowOutcome: "BLOCKED (OracleReturnedNone)",
      ttlLedgersAfter: 518400,
      executedAt: "2026-12-20T02:20:11.569Z",
    };

    render(
      <ReplaySandboxPanel
        chaosFeedId="CA2CH7YH3VF44IVJDLDMQOTG2YCWA3DHU7INCT5UOQ52XIHZLO7A4N3V"
        blendProbeId="CBEJTHJM37WW2MXN2G4YVT2SJCARSEGF47UIPEO2UZ7XVW7WIC5CPQRE"
        fetchImpl={async () =>
          new Response(JSON.stringify(staleProof), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        }
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Simulate Stale Feed Trip/i }));

    await waitFor(() => {
      expect(screen.getByText("REJECTED (StalePrice)")).toBeTruthy();
      expect(screen.getByText(/rejected stale timestamp locally/i)).toBeTruthy();
    });
    expect(document.body.textContent).not.toMatch(/Borrow executes on manipulated 100x spot feed/i);
  });

  it("switches cleanly between Risk Monitor, Policy Lab, and Attack Proof workspace views", () => {
    render(
      <TripbarConsoleShell
        initialTelemetry={SAMPLE_TELEMETRY}
        initialError={null}
        oracleId="CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU"
        chaosFeedId="CA2CH7YH3VF44IVJDLDMQOTG2YCWA3DHU7INCT5UOQ52XIHZLO7A4N3V"
        blendProbeId="CBEJTHJM37WW2MXN2G4YVT2SJCARSEGF47UIPEO2UZ7XVW7WIC5CPQRE"
      />,
    );

    const monitorTab = screen.getByRole("tab", { name: /1\. Risk Monitor/i });
    const policyTab = screen.getByRole("tab", { name: /2\. Policy Lab/i });
    const proofTab = screen.getByRole("tab", { name: /3\. Attack Proof/i });
    expect(monitorTab.getAttribute("aria-selected")).toBe("true");
    expect(document.body.textContent).not.toContain("NaN");

    // Switch to Policy Lab and test FailMode toggle + shock slider
    fireEvent.click(policyTab);
    expect(policyTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/Policy and stress lab/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /ClampToLastSafeTWAP/i }));
    expect(screen.getByText(/--fail_mode ClampToLastSafeTWAP/)).toBeTruthy();

    const shockSlider = screen.getByLabelText(/Simulated spot shock/i);
    fireEvent.change(shockSlider, { target: { value: "1" } });
    expect(screen.getByText(/ARMED \(WITHIN BOUNDS\)/i)).toBeTruthy();

    // Switch to Attack Proof studio
    fireEvent.click(proofTab);
    expect(proofTab.getAttribute("aria-selected")).toBe("true");
    expect(screen.getByText(/On-chain attack proof studio/i)).toBeTruthy();
  });
});
