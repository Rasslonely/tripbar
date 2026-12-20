export const MODEL_MAX_STALENESS_SECS = 60;
export const MODEL_MAX_CLAMP_AGE_SECS = 120;
export const MODEL_MAX_DEVIATION_BPS = 500;
export const MODEL_MIN_QUORUM = 2;
export const MODEL_CHANNEL_SLOTS = 3;
export const MODEL_VALID_LEDGER_TS = Object.freeze([100, 190, 250]);

const FEED1_PRICE = 100;

/**
 * Creates the canonical initial explicit-state snapshot for Tripbar's oracle circuit breaker
 * and 3-slot channel pool.
 */
export function createInitialTripbarState() {
  return {
    ledgerTs: 100,
    feed1Price: FEED1_PRICE,
    feed2Price: 100,
    feed2Ts: 100,
    tripped: false,
    tripReason: "None",
    failMode: "HaltReturnNone",
    checkpointPrice: 100,
    checkpointTs: 100,
    leasedMask: 0,
  };
}

/**
 * Counts the number of active channel lease bits in a 3-slot bitmask (0..7).
 */
export function popcount3(mask) {
  let count = 0;
  for (let slot = 0; slot < MODEL_CHANNEL_SLOTS; slot += 1) {
    if ((mask & (1 << slot)) !== 0) {
      count += 1;
    }
  }
  return count;
}

/**
 * Computes ceiling-rounded spread in basis points between two positive prices:
 * `ceil(|p2 - p1| * 10_000 / midpoint)`.
 */
export function computeSpreadBps(p1, p2) {
  if (!Number.isInteger(p1) || !Number.isInteger(p2) || p1 <= 0 || p2 <= 0) {
    return null;
  }
  if (p1 === p2) {
    return 0;
  }
  const minP = Math.min(p1, p2);
  const maxP = Math.max(p1, p2);
  const midpoint = Math.floor((minP + maxP) / 2);
  if (midpoint <= 0) {
    return null;
  }
  return Math.ceil(((maxP - minP) * 10_000) / midpoint);
}

/**
 * Evaluates live multi-oracle quorum, non-floored freshness (`feed2Ts <= ledgerTs`),
 * and cross-source spread parity matching `contracts/tripbar-oracle/src/lib.rs`.
 */
export function evaluateQuorum(state) {
  if (!Number.isInteger(state.feed2Price) || state.feed2Price <= 0 || state.feed2Ts <= 0) {
    return {
      ok: false,
      reason: "InsufficientQuorum",
      spreadBps: null,
    };
  }
  if (state.feed2Ts > state.ledgerTs || state.ledgerTs - state.feed2Ts > MODEL_MAX_STALENESS_SECS) {
    return {
      ok: false,
      reason: "StaleOrFutureFeed",
      spreadBps: null,
    };
  }
  const spreadBps = computeSpreadBps(state.feed1Price, state.feed2Price);
  if (spreadBps === null || spreadBps > MODEL_MAX_DEVIATION_BPS) {
    return {
      ok: false,
      reason: "CrossSourceSpread",
      spreadBps,
    };
  }
  return {
    ok: true,
    price: Math.floor((state.feed1Price + state.feed2Price) / 2),
    effectiveTs: Math.min(state.feed2Ts, state.ledgerTs),
    spreadBps,
  };
}

function applyFailMode(state) {
  if (state.failMode === "HaltReturnNone") {
    return null;
  }
  if (state.failMode === "ClampToLastSafeTWAP") {
    if (state.checkpointPrice <= 0 || state.checkpointTs <= 0) {
      return null;
    }
    if (state.ledgerTs - state.checkpointTs > MODEL_MAX_CLAMP_AGE_SECS) {
      return null;
    }
    return {
      price: state.checkpointPrice,
      timestamp: Math.min(state.checkpointTs, state.ledgerTs),
    };
  }
  return null;
}

/**
 * Mirrors `TripbarOracle::lastprice` FailMode semantics:
 * - While tripped: `HaltReturnNone` returns `null`; `ClampToLastSafeTWAP` returns the bounded
 *   safe checkpoint only when `ledgerTs - checkpointTs <= max_clamp_age_secs`.
 * - While untripped: returns live quorum price if valid, else falls back via FailMode.
 */
export function evaluateLastPrice(state) {
  if (state.tripped) {
    return applyFailMode(state);
  }
  const quorum = evaluateQuorum(state);
  if (quorum.ok) {
    return {
      price: quorum.price,
      timestamp: quorum.effectiveTs,
    };
  }
  return applyFailMode(state);
}

/**
 * Advances the monotonic ledger timestamp to the next discrete horizon (`190` or `250`).
 */
export function advanceLedger(state, nextTs) {
  if (
    !Number.isInteger(nextTs) ||
    !MODEL_VALID_LEDGER_TS.includes(nextTs) ||
    nextTs <= state.ledgerTs
  ) {
    throw new Error(`Invalid monotonic ledger timestamp transition: ${String(nextTs)}`);
  }
  return {
    ...state,
    ledgerTs: nextTs,
  };
}

/**
 * Updates simulated secondary feed (`TripbarChaosFeed`) price: `0` (missing), `100` (nominal),
 * or `10000` (100x YieldBlox spike). Refuses no-op or out-of-domain prices.
 */
export function setFeed2Price(state, price) {
  if (!Number.isInteger(price) || (price !== 0 && price !== 100 && price !== 10000)) {
    throw new Error(`Unsupported feed2Price value: ${String(price)}`);
  }
  if (price === state.feed2Price) {
    throw new Error("feed2Price is already set to this value");
  }
  const nextFeed2Ts = price === 0 ? 0 : state.feed2Ts === 0 ? state.ledgerTs : state.feed2Ts;
  return {
    ...state,
    feed2Price: price,
    feed2Ts: nextFeed2Ts,
  };
}

/**
 * Computes the discrete timestamp for Feed #2 timestamp mode (`fresh`, `stale`, `future`).
 */
export function resolveFeed2TimestampForMode(state, mode) {
  if (mode === "fresh") {
    return state.ledgerTs;
  }
  if (mode === "stale") {
    return 100;
  }
  if (mode === "future") {
    return state.ledgerTs + 30;
  }
  return null;
}

/**
 * Switches secondary feed timestamp freshness mode (`fresh`, `stale`, `future`).
 */
export function setFeed2TimestampMode(state, mode) {
  if (state.feed2Price <= 0) {
    throw new Error("Cannot change timestamp while Feed #2 price is missing");
  }
  const nextTs = resolveFeed2TimestampForMode(state, mode);
  if (nextTs === null) {
    throw new Error(`Unsupported timestamp mode: ${String(mode)}`);
  }
  if (mode === "stale" && state.ledgerTs - 100 <= MODEL_MAX_STALENESS_SECS) {
    throw new Error("Stale timestamp mode requires ledgerTs - 100 > max_staleness_secs");
  }
  if (nextTs === state.feed2Ts) {
    throw new Error("Feed #2 timestamp already matches requested mode");
  }
  return {
    ...state,
    feed2Ts: nextTs,
  };
}

/**
 * Toggles configured per-asset FailMode between `HaltReturnNone` and `ClampToLastSafeTWAP`.
 */
export function toggleFailMode(state) {
  return {
    ...state,
    failMode: state.failMode === "HaltReturnNone" ? "ClampToLastSafeTWAP" : "HaltReturnNone",
  };
}

/**
 * Permissionless `check_and_trip`: latches `tripped = true` only when untripped and quorum breaches.
 */
export function checkAndTrip(state) {
  if (state.tripped) {
    throw new Error("Circuit is already tripped");
  }
  const quorum = evaluateQuorum(state);
  if (quorum.ok) {
    throw new Error("Cannot trip while quorum is healthy");
  }
  return {
    ...state,
    tripped: true,
    tripReason: quorum.reason,
  };
}

/**
 * Guardian emergency halt (`guardian_halt`): latches `ManualGuardianHalt` even if feeds appear nominal.
 */
export function guardianHalt(state) {
  if (state.tripped) {
    throw new Error("Circuit is already tripped");
  }
  return {
    ...state,
    tripped: true,
    tripReason: "ManualGuardianHalt",
  };
}

/**
 * Guardian `reset_circuit`: refuses reset while quorum is missing, stale/future, or diverging.
 */
export function resetCircuit(state) {
  if (!state.tripped) {
    throw new Error("Circuit is not tripped");
  }
  const quorum = evaluateQuorum(state);
  if (!quorum.ok) {
    throw new Error(`Cannot reset circuit while breach holds: ${quorum.reason}`);
  }
  return {
    ...state,
    tripped: false,
    tripReason: "None",
    checkpointPrice: quorum.price,
    checkpointTs: quorum.effectiveTs,
  };
}

/**
 * Acquires an exclusive channel lease on slot `0..2`; refuses double-lease and invalid slot indexes.
 */
export function acquireChannelSlot(state, slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= MODEL_CHANNEL_SLOTS) {
    throw new Error(`Invalid channel slot index: ${String(slot)}`);
  }
  const bit = 1 << slot;
  if ((state.leasedMask & bit) !== 0) {
    throw new Error(`Channel slot ${String(slot)} is already leased`);
  }
  return {
    ...state,
    leasedMask: state.leasedMask | bit,
  };
}

/**
 * Releases an active channel lease on slot `0..2`.
 */
export function releaseChannelSlot(state, slot) {
  if (!Number.isInteger(slot) || slot < 0 || slot >= MODEL_CHANNEL_SLOTS) {
    throw new Error(`Invalid channel slot index: ${String(slot)}`);
  }
  const bit = 1 << slot;
  if ((state.leasedMask & bit) === 0) {
    throw new Error(`Channel slot ${String(slot)} is not currently leased`);
  }
  return {
    ...state,
    leasedMask: state.leasedMask & ~bit,
  };
}
