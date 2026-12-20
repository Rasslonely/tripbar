import {
  ceilSpreadBps,
  ceilStepBps,
  InvalidDecimalsError,
  InvalidPriceError,
  normalizePriceTo1e14,
  normalizePythPriceTo1e14,
  price1e14ToUsdNumber,
  SCALE_1E14,
} from "@tripbar/shared/normalize";
import { describe, expect, it } from "vitest";

describe("Execution Unit 01-03: Canonical 10^14 fixed-point normalization & spread math", () => {
  it("normalizes positive prices across decimals = 0, 7, 8, 14, and 18 accurately", () => {
    expect(normalizePriceTo1e14(2n, 0)).toBe(2n * SCALE_1E14);
    expect(normalizePriceTo1e14(10_500_000n, 7)).toBe(105_000_000_000_000n);
    expect(normalizePriceTo1e14(105_000_000n, 8)).toBe(105_000_000_000_000n);
    expect(normalizePriceTo1e14(105_000_000_000_000n, 14)).toBe(105_000_000_000_000n);
    expect(normalizePriceTo1e14(1_050_000_000_000_000_000n, 18)).toBe(105_000_000_000_000n);
  });

  it("normalizes Pyth Hermes price strings and negative exponents to 10^14", () => {
    expect(normalizePythPriceTo1e14("105000000", -8)).toBe(105_000_000_000_000n);
    expect(normalizePythPriceTo1e14("105000", -5)).toBe(105_000_000_000_000n);
    expect(() => normalizePythPriceTo1e14("0", -8)).toThrow(InvalidPriceError);
    expect(() => normalizePythPriceTo1e14("-12", -8)).toThrow(InvalidPriceError);
    expect(() => normalizePythPriceTo1e14("105", 2)).toThrow(InvalidDecimalsError);
  });

  it("computes ceiling-rounded spreadBps accurately", () => {
    const base = 100_000_000_000_000n;
    expect(ceilSpreadBps(base, base, base)).toBe(0n);

    // 1 unit diff over 100_000_000_000_000n => tiny positive fraction < 1 bps, MUST ceil to 1n
    expect(ceilSpreadBps(base, base + 1n, base)).toBe(1n);

    // Exact 100 bps (1%)
    expect(ceilSpreadBps(base, 101_000_000_000_000n, base)).toBe(100n);

    // YieldBlox-scale spike: $1.05 -> $100.00 with median $50.525
    const reflector = 105_000_000_000_000n;
    const chaos = 10_000_000_000_000_000n;
    const midpoint = (reflector + chaos) / 2n;
    expect(ceilSpreadBps(reflector, chaos, midpoint)).toBe(19_585n);
  });

  it("computes ceiling-rounded stepwise velocity ceilStepBps cleanly", () => {
    const prev = 100_000_000_000_000n;
    expect(ceilStepBps(prev, prev)).toBe(0n);
    expect(ceilStepBps(prev, prev + 1n)).toBe(1n);
    expect(ceilStepBps(prev, 95_000_000_000_000n)).toBe(500n);
    expect(ceilStepBps(prev, 105_000_000_000_000n)).toBe(500n);
  });

  it("converts 10^14 fixed-point BigInt to finite USD float for display", () => {
    expect(price1e14ToUsdNumber(105_000_000_000_000n)).toBeCloseTo(1.05, 8);
  });

  it("adversarially rejects zero/negative raw prices and invalid decimals", () => {
    expect(() => normalizePriceTo1e14(0n, 7)).toThrow(InvalidPriceError);
    expect(() => normalizePriceTo1e14(-500n, 7)).toThrow(InvalidPriceError);
    expect(() => normalizePriceTo1e14(1n, 18)).toThrow(InvalidPriceError);
    expect(() => normalizePriceTo1e14(100n, -1)).toThrow(InvalidDecimalsError);
    expect(() => normalizePriceTo1e14(100n, 7.5)).toThrow(InvalidDecimalsError);
    expect(() => ceilSpreadBps(200n, 100n, 150n)).toThrow(InvalidPriceError);
    expect(() => ceilSpreadBps(0n, 100n, 50n)).toThrow(InvalidPriceError);
    expect(() => ceilStepBps(0n, 100n)).toThrow(InvalidPriceError);
  });
});
