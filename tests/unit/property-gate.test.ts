import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  acquireChannelSlot,
  advanceLedger,
  checkAndTrip,
  computeSpreadBps,
  createInitialTripbarState,
  evaluateLastPrice,
  evaluateQuorum,
  guardianHalt,
  MODEL_MAX_CLAMP_AGE_SECS,
  MODEL_MAX_DEVIATION_BPS,
  popcount3,
  releaseChannelSlot,
  resetCircuit,
  setFeed2Price,
  setFeed2TimestampMode,
  type TripbarStateModel,
  toggleFailMode,
} from "@tripbar/shared/state-machine";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");

function assertSafeCircuitState(state: TripbarStateModel): void {
  const quorum = evaluateQuorum(state);
  const last = evaluateLastPrice(state);
  if (!state.tripped && !quorum.ok && state.failMode === "HaltReturnNone" && last !== null) {
    throw new Error("Untripped diverging state leaked non-null price in HaltReturnNone");
  }
  if (!state.tripped && state.tripReason !== "None") {
    throw new Error(`Untripped state has non-None tripReason: ${state.tripReason}`);
  }
  if (state.tripped && state.tripReason === "None") {
    throw new Error("Tripped state must record a non-None tripReason");
  }
  if (last !== null && last.timestamp > state.ledgerTs) {
    throw new Error("Evaluated timestamp exceeded ledgerTs (future timestamp leak)");
  }
  if (
    state.tripped &&
    state.failMode === "ClampToLastSafeTWAP" &&
    state.ledgerTs - state.checkpointTs > MODEL_MAX_CLAMP_AGE_SECS &&
    last !== null
  ) {
    throw new Error("Expired clamp checkpoint leaked non-null price");
  }
}

describe("Execution Unit 08-01: 6-property formal state verification suite", () => {
  it("enforces quorum loss, 100x spike tripping, manual guardian halt, reset refusal, clamp expiry, monotonic timestamps, and no double-lease", () => {
    let state = createInitialTripbarState();
    assertSafeCircuitState(state);

    // 1. Quorum loss -> InsufficientQuorum trip
    const missingFeed = setFeed2Price(state, 0);
    expect(evaluateLastPrice(missingFeed)).toBeNull();
    const trippedQuorum = checkAndTrip(missingFeed);
    expect(trippedQuorum.tripped).toBe(true);
    expect(trippedQuorum.tripReason).toBe("InsufficientQuorum");
    expect(() => resetCircuit(trippedQuorum)).toThrow(/Cannot reset/);

    // 2. 100x YieldBlox spike -> CrossSourceSpread trip & reset refusal while diverging
    const spiked = setFeed2Price(state, 10_000);
    expect(computeSpreadBps(spiked.feed1Price, spiked.feed2Price)).toBeGreaterThan(
      MODEL_MAX_DEVIATION_BPS,
    );
    const trippedSpike = checkAndTrip(spiked);
    expect(trippedSpike.tripReason).toBe("CrossSourceSpread");
    expect(() => resetCircuit(trippedSpike)).toThrow(/Cannot reset/);

    // Heals only after Feed #2 returns to normal
    const healedFeed = setFeed2Price(trippedSpike, 100);
    const resetOk = resetCircuit(healedFeed);
    expect(resetOk.tripped).toBe(false);
    expect(resetOk.tripReason).toBe("None");

    // 3. Guardian manual halt + ClampToLastSafeTWAP bounded expiry
    let clampState = toggleFailMode(resetOk);
    clampState = guardianHalt(clampState);
    expect(clampState.tripReason).toBe("ManualGuardianHalt");
    // At ledgerTs=100, age=0 <= 120 -> returns safe checkpoint
    expect(evaluateLastPrice(clampState)).toEqual({ price: 100, timestamp: 100 });
    // At ledgerTs=190, age=90 <= 120 -> still within max_clamp_age_secs
    clampState = advanceLedger(clampState, 190);
    expect(evaluateLastPrice(clampState)).toEqual({ price: 100, timestamp: 100 });
    // At ledgerTs=250, age=150 > 120 -> must fail closed to null
    clampState = advanceLedger(clampState, 250);
    expect(evaluateLastPrice(clampState)).toBeNull();
    assertSafeCircuitState(clampState);

    // 4. Stale / future timestamps fail closed & monotonic effective_ts <= ledgerTs
    const futureFeed = setFeed2TimestampMode(resetOk, "future");
    expect(evaluateQuorum(futureFeed)).toEqual({
      ok: false,
      reason: "StaleOrFutureFeed",
      spreadBps: null,
    });
    expect(evaluateLastPrice(futureFeed)).toBeNull();

    // 5. Channel lease pool enforces mutual exclusion across 3 slots
    state = acquireChannelSlot(state, 0);
    state = acquireChannelSlot(state, 1);
    expect(() => acquireChannelSlot(state, 0)).toThrow(/already leased/);
    expect(() => acquireChannelSlot(state, 3)).toThrow(/Invalid channel slot/);
    expect(popcount3(state.leasedMask)).toBe(2);
    state = releaseChannelSlot(state, 0);
    expect(() => releaseChannelSlot(state, 0)).toThrow(/not currently leased/);
    expect(popcount3(state.leasedMask)).toBe(1);
  });

  it("adversarially detects a counterfactual buggy reset_circuit allowing reset while feeds diverge", () => {
    const spikedTripped = checkAndTrip(setFeed2Price(createInitialTripbarState(), 10_000));
    // Counterfactual buggy implementation: clears `tripped` even though spreadBps > maxDeviationBps
    const buggyResetCircuit = (s: TripbarStateModel): TripbarStateModel => ({
      ...s,
      tripped: false,
      tripReason: "None",
    });

    const illegalNext = buggyResetCircuit(spikedTripped);
    const violationDetected = illegalNext.tripped === false && !evaluateQuorum(illegalNext).ok;
    expect(violationDetected).toBe(true);
    expect(() => resetCircuit(spikedTripped)).toThrow(/Cannot reset/);
  });

  it("runs verify/tripbar-invariants.check.mjs --json to an exhaustive 0-failure pass", {
    timeout: 30_000,
  }, () => {
    const checkPath = resolve(ROOT, "verify/tripbar-invariants.check.mjs");
    expect(existsSync(checkPath)).toBe(true);

    const rawJson = execFileSync(process.execPath, [checkPath, "--json"], {
      cwd: ROOT,
      encoding: "utf8",
    });
    const report = JSON.parse(rawJson) as {
      exhaustive: boolean;
      states: number;
      transitions: number;
      checks: Array<{ name: string; ok: boolean; level: string; detail: string }>;
    };

    expect(report.exhaustive).toBe(true);
    expect(report.states).toBeGreaterThan(20);
    expect(report.transitions).toBeGreaterThan(50);
    expect(report.checks.length).toBeGreaterThan(10);
    for (const check of report.checks) {
      expect(check.ok, `${check.name} failed: ${check.detail}`).toBe(true);
    }
  });
});
