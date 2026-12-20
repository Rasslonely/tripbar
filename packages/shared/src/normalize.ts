export const CANONICAL_DECIMALS = 14;
export const SCALE_1E14 = 100_000_000_000_000n;
export const BPS_SCALE = 10_000n;

export class InvalidPriceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidPriceError";
  }
}

export class InvalidDecimalsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvalidDecimalsError";
  }
}

function pow10(exp: number): bigint {
  return 10n ** BigInt(exp);
}

/**
 * Normalizes a positive fixed-point price from `decimals` to canonical `10^14` precision.
 * Rejects non-positive raw prices and underflowed `<= 0n` normalized outputs.
 */
export function normalizePriceTo1e14(raw: bigint, decimals: number): bigint {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 36) {
    throw new InvalidDecimalsError(
      `Expected integer decimals in [0, 36], received ${String(decimals)}`,
    );
  }
  if (raw <= 0n) {
    throw new InvalidPriceError("Raw oracle price must be strictly positive (> 0)");
  }

  const normalized =
    decimals <= CANONICAL_DECIMALS
      ? (raw * SCALE_1E14) / pow10(decimals)
      : raw / pow10(decimals - CANONICAL_DECIMALS);

  if (normalized <= 0n) {
    throw new InvalidPriceError(
      `Normalized 10^14 price underflowed to <= 0 for decimals=${String(decimals)}`,
    );
  }
  return normalized;
}

/**
 * Normalizes a Pyth Hermes `(price, expo)` reading (where `expo <= 0`) to `10^14`.
 */
export function normalizePythPriceTo1e14(priceStr: string, expo: number): bigint {
  if (!/^-?\d+$/.test(priceStr.trim())) {
    throw new InvalidPriceError(`Malformed Pyth integer price string: "${priceStr}"`);
  }
  if (!Number.isInteger(expo) || expo > 0 || expo < -36) {
    throw new InvalidDecimalsError(`Expected Pyth exponent in [-36, 0], received ${String(expo)}`);
  }
  return normalizePriceTo1e14(BigInt(priceStr.trim()), -expo);
}

/**
 * Computes ceiling-rounded cross-source spread in basis points:
 * `ceil((maxP - minP) * 10_000 / medianP)`.
 */
export function ceilSpreadBps(minP: bigint, maxP: bigint, medianP: bigint): bigint {
  if (minP <= 0n || maxP <= 0n || medianP <= 0n) {
    throw new InvalidPriceError("All prices in spread calculation must be > 0");
  }
  if (maxP < minP) {
    throw new InvalidPriceError("maxP must be >= minP in spread calculation");
  }
  if (maxP === minP) {
    return 0n;
  }
  return ((maxP - minP) * BPS_SCALE + (medianP - 1n)) / medianP;
}

/**
 * Computes ceiling-rounded stepwise velocity jump in basis points:
 * `ceil(|currP - prevP| * 10_000 / prevP)`.
 */
export function ceilStepBps(prevP: bigint, currP: bigint): bigint {
  if (prevP <= 0n || currP <= 0n) {
    throw new InvalidPriceError("Both previous and current prices must be > 0");
  }
  if (currP === prevP) {
    return 0n;
  }
  const delta = currP > prevP ? currP - prevP : prevP - currP;
  return (delta * BPS_SCALE + (prevP - 1n)) / prevP;
}

/**
 * Converts a positive `10^14` fixed-point BigInt into a finite JS number for UI display.
 */
export function price1e14ToUsdNumber(price1e14: bigint): number {
  if (price1e14 <= 0n) {
    throw new InvalidPriceError("Fixed-point 10^14 price must be > 0");
  }
  const whole = price1e14 / SCALE_1E14;
  const frac = price1e14 % SCALE_1E14;
  return Number(whole) + Number(frac) / 1e14;
}
