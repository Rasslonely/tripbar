export declare const MODEL_MAX_STALENESS_SECS: 60;
export declare const MODEL_MAX_CLAMP_AGE_SECS: 120;
export declare const MODEL_MAX_DEVIATION_BPS: 500;
export declare const MODEL_MIN_QUORUM: 2;
export declare const MODEL_CHANNEL_SLOTS: 3;
export declare const MODEL_VALID_LEDGER_TS: readonly [100, 190, 250];

export type TripReasonModel =
  "None" | "InsufficientQuorum" | "StaleOrFutureFeed" | "CrossSourceSpread" | "ManualGuardianHalt";

export type FailModeModel = "HaltReturnNone" | "ClampToLastSafeTWAP";
export type Feed2TimestampMode = "fresh" | "stale" | "future";

export interface TripbarStateModel {
  readonly ledgerTs: number;
  readonly feed1Price: number;
  readonly feed2Price: number;
  readonly feed2Ts: number;
  readonly tripped: boolean;
  readonly tripReason: TripReasonModel;
  readonly failMode: FailModeModel;
  readonly checkpointPrice: number;
  readonly checkpointTs: number;
  readonly leasedMask: number;
}

export type QuorumEvaluation =
  | {
      readonly ok: true;
      readonly price: number;
      readonly effectiveTs: number;
      readonly spreadBps: number;
    }
  | {
      readonly ok: false;
      readonly reason: Exclude<TripReasonModel, "None" | "ManualGuardianHalt">;
      readonly spreadBps: number | null;
    };

export interface EvaluatedLastPrice {
  readonly price: number;
  readonly timestamp: number;
}

export declare function createInitialTripbarState(): TripbarStateModel;
export declare function popcount3(mask: number): number;
export declare function computeSpreadBps(p1: number, p2: number): number | null;
export declare function evaluateQuorum(state: TripbarStateModel): QuorumEvaluation;
export declare function evaluateLastPrice(state: TripbarStateModel): EvaluatedLastPrice | null;
export declare function advanceLedger(state: TripbarStateModel, nextTs: number): TripbarStateModel;
export declare function setFeed2Price(state: TripbarStateModel, price: number): TripbarStateModel;
export declare function resolveFeed2TimestampForMode(
  state: TripbarStateModel,
  mode: Feed2TimestampMode,
): number | null;
export declare function setFeed2TimestampMode(
  state: TripbarStateModel,
  mode: Feed2TimestampMode,
): TripbarStateModel;
export declare function toggleFailMode(state: TripbarStateModel): TripbarStateModel;
export declare function checkAndTrip(state: TripbarStateModel): TripbarStateModel;
export declare function guardianHalt(state: TripbarStateModel): TripbarStateModel;
export declare function resetCircuit(state: TripbarStateModel): TripbarStateModel;
export declare function acquireChannelSlot(
  state: TripbarStateModel,
  slot: number,
): TripbarStateModel;
export declare function releaseChannelSlot(
  state: TripbarStateModel,
  slot: number,
): TripbarStateModel;
