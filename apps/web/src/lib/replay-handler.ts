import { randomUUID } from "node:crypto";
import { DEFAULT_REPLAY_RATE_LIMIT_PER_MIN, loadRedisConfig } from "@tripbar/shared/config";
import { type ReplayProofResult, ReplayRequestSchema } from "@tripbar/shared/schemas";
import {
  ChannelBusyError,
  executeSponsoredReplay,
  FriendbotTopupRequiredError,
  PollTimeoutError,
  RelayerSubmissionError,
} from "@tripbar/stellar-client/relayer";
import { InvalidTxInputError, SimulationFailedError } from "@tripbar/stellar-client/tx-builder";
import {
  checkReplayRateLimit,
  createUpstashRateLimitStore,
  ensureMonorepoEnvLoaded,
  extractClientIp,
  type RateLimitRedisStore,
  readReplayIdempotency,
  writeReplayIdempotency,
} from "./rate-limit";

export interface ReplayHandlerDeps {
  readonly store?: RateLimitRedisStore | null;
  readonly rateLimitPerMin?: number;
  readonly executeReplay?: (input: {
    readonly scenario: "YIELD_BLOX_100X" | "STALE_FEED" | "RESET";
    readonly assetId: string;
  }) => Promise<ReplayProofResult>;
  readonly log?: (line: string) => void;
}

function mapReplayErrorStatus(error: unknown): {
  readonly status: number;
  readonly code: string;
  readonly message: string;
} {
  if (error instanceof ChannelBusyError) {
    return { status: error.httpStatus, code: error.code, message: error.message };
  }
  if (error instanceof FriendbotTopupRequiredError) {
    return { status: error.httpStatus, code: error.code, message: error.message };
  }
  if (error instanceof PollTimeoutError) {
    return { status: error.httpStatus, code: error.code, message: error.message };
  }
  if (error instanceof RelayerSubmissionError) {
    return { status: error.httpStatus, code: error.code, message: error.message };
  }
  if (error instanceof InvalidTxInputError) {
    return { status: 400, code: "INVALID_TX_INPUT", message: error.message };
  }
  if (error instanceof SimulationFailedError) {
    return { status: 422, code: "SIMULATION_FAILED", message: error.message };
  }
  const msg = error instanceof Error ? error.message : String(error);
  return { status: 500, code: "REPLAY_INTERNAL_ERROR", message: msg };
}

export function createReplayHandler(deps: ReplayHandlerDeps = {}) {
  const log = deps.log ?? ((line: string) => console.info(line));

  return async function handleReplayPost(request: Request): Promise<Response> {
    const requestId = randomUUID();
    const startedMs = Date.now();

    let rawJson: unknown;
    try {
      rawJson = await request.json();
    } catch {
      return Response.json(
        {
          error: "Malformed JSON request body",
          code: "INVALID_JSON",
          requestId,
        },
        { status: 400, headers: { "X-Request-Id": requestId } },
      );
    }

    const parsedReq = ReplayRequestSchema.safeParse(rawJson);
    if (!parsedReq.success) {
      return Response.json(
        {
          error: parsedReq.error.issues[0]?.message ?? "Invalid replay payload",
          code: "INVALID_REPLAY_PAYLOAD",
          issues: parsedReq.error.issues,
          requestId,
        },
        { status: 400, headers: { "X-Request-Id": requestId } },
      );
    }

    const hasExplicitStore = Object.hasOwn(deps, "store");
    if (!hasExplicitStore) {
      ensureMonorepoEnvLoaded();
    }
    const store = hasExplicitStore
      ? (deps.store ?? null)
      : createUpstashRateLimitStore(process.env);
    const redisCfg = hasExplicitStore ? null : loadRedisConfig(process.env);
    const limitPerMin =
      deps.rateLimitPerMin ?? redisCfg?.replayRateLimitPerMin ?? DEFAULT_REPLAY_RATE_LIMIT_PER_MIN;

    const { scenario, assetId, idempotencyKey } = parsedReq.data;

    try {
      const cachedProof = await readReplayIdempotency(store, assetId, idempotencyKey);
      if (cachedProof !== null) {
        const latencyMs = Date.now() - startedMs;
        log(
          JSON.stringify({
            route: "/api/sandbox/replay",
            requestId,
            cacheStatus: "IDEMPOTENT_HIT",
            latencyMs,
            txHash: cachedProof.txHash,
          }),
        );
        return Response.json(cachedProof, {
          status: 200,
          headers: {
            "Cache-Control": "no-store",
            "X-Tripbar-Idempotent-Replay": "hit",
            "X-Request-Id": requestId,
          },
        });
      }

      const clientIp = extractClientIp(request.headers);
      const rateCheck = await checkReplayRateLimit({
        store,
        clientIp,
        limitPerMin,
      });
      if (!rateCheck.allowed) {
        const latencyMs = Date.now() - startedMs;
        log(
          JSON.stringify({
            route: "/api/sandbox/replay",
            requestId,
            cacheStatus: "RATE_LIMITED",
            latencyMs,
            txHash: null,
          }),
        );
        return Response.json(
          {
            error: `Replay rate limit exceeded (${String(limitPerMin)}/min per IP); retry after ${String(rateCheck.retryAfterSecs)}s`,
            code: "RATE_LIMIT_EXCEEDED",
            retryAfterSecs: rateCheck.retryAfterSecs,
            requestId,
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(rateCheck.retryAfterSecs),
              "X-RateLimit-Remaining": "0",
              "X-Request-Id": requestId,
            },
          },
        );
      }

      const executeReplay =
        deps.executeReplay ??
        ((input: { readonly scenario: typeof scenario; readonly assetId: string }) =>
          executeSponsoredReplay({
            scenario: input.scenario,
            assetId: input.assetId,
            env: process.env,
            mode: "serverless",
          }));

      const result = await executeReplay({ scenario, assetId });
      await writeReplayIdempotency(store, assetId, idempotencyKey, result);

      const latencyMs = Date.now() - startedMs;
      log(
        JSON.stringify({
          route: "/api/sandbox/replay",
          requestId,
          cacheStatus: "EXECUTED",
          latencyMs,
          txHash: result.txHash,
        }),
      );

      return Response.json(result, {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
          "X-Tripbar-Idempotent-Replay": "miss",
          "X-RateLimit-Remaining": String(rateCheck.remaining),
          "X-Request-Id": requestId,
        },
      });
    } catch (error) {
      const mapped = mapReplayErrorStatus(error);
      const latencyMs = Date.now() - startedMs;
      log(
        JSON.stringify({
          route: "/api/sandbox/replay",
          requestId,
          cacheStatus: mapped.code,
          latencyMs,
          txHash: null,
        }),
      );

      return Response.json(
        {
          error: mapped.message,
          code: mapped.code,
          requestId,
        },
        {
          status: mapped.status,
          headers: {
            "Cache-Control": "no-store",
            "X-Request-Id": requestId,
          },
        },
      );
    }
  };
}

export const defaultReplayPost = createReplayHandler();
