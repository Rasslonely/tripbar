// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TryHackSimulatorStrip } from "../../apps/web/src/components/TryHackSimulatorStrip.js";

afterEach(() => {
  cleanup();
});

const ORACLE_ID = "CAB7KULTOZW7ZM7KXU3DBT7VNYCYV6QKFAAAMMQYI6TAL7PGUHX4LSCU";

describe("TryHackSimulatorStrip — Interactive 3-step human-first story flow", () => {
  it("starts healthy, demonstrates -$10.69M drain on 100x fake spike, locks on 15m stale feed, and wires Step 2/3 actions", async () => {
    let policyClicks = 0;
    let proofClicks = 0;
    const copied: string[] = [];

    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value: string) => {
          copied.push(value);
        },
      },
      configurable: true,
    });

    render(
      <TryHackSimulatorStrip
        oracleId={ORACLE_ID}
        onOpenPolicy={() => {
          policyClicks += 1;
        }}
        onOpenAttackProof={() => {
          proofClicks += 1;
        }}
      />,
    );

    // Healthy baseline: both vaults show $10.69M safe
    expect(screen.getByText(/Stop \$10\.69M oracle hacks automatically/i)).toBeTruthy();
    expect(screen.getAllByText("$10.69M").length).toBe(2);
    expect(screen.getByText(/\$10\.69M safe · Normal market/i)).toBeTruthy();

    // Step 1: Inject 100x fake price
    fireEvent.click(screen.getByRole("button", { name: /Inject 100x Fake Price \(\$100\)/i }));
    expect(screen.getByText("$0")).toBeTruthy();
    expect(screen.getByText(/-\$10\.69M STOLEN · Borrow Approved/i)).toBeTruthy();
    expect(screen.getByText(/\$0 LOST · Circuit Snapped Shut/i)).toBeTruthy();

    // Step 1: Freeze feed 15m stale
    fireEvent.click(screen.getByRole("button", { name: /Freeze Price Feed \(15m stale\)/i }));
    expect(
      screen.getByText(/Stale price blocked · Breaker latched OPEN across all pools/i),
    ).toBeTruthy();
    expect(screen.getByText(/Risk exposed · No shared breaker latch/i)).toBeTruthy();

    // Step 2: Open live Testnet proof
    fireEvent.click(screen.getByRole("button", { name: /Run Real Testnet Proof \(Free\)/i }));
    expect(proofClicks).toBe(1);

    // Step 3: Tune safety rules + copy SEP-40 contract address
    fireEvent.click(screen.getByRole("button", { name: /Tune Safety Rules/i }));
    expect(policyClicks).toBe(1);

    fireEvent.click(screen.getByRole("button", { name: /Copy SEP-40 Address/i }));
    expect(copied).toEqual([ORACLE_ID]);
  });
});
