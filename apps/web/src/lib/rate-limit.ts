import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { type EnvRecord, loadRedisConfig } from "@tripbar/shared/config";
import type { ReplayProofResult } from "@tripbar/shared/schemas";
import { Redis } from "@upstash/redis";

/**
 * Loads monorepo root `.env.local` when Next.js runs with `cwd = apps/web` and env vars are unset.
 */
export function ensureMonorepoEnvLoaded(): void {
  if (process.env.SANDBOX_GUARDIAN_SECRET_KEY && process.env.NEXT_PUBLIC_TRIPBAR_ORACLE_ID) {
    return;
  }
  const candidates = [
    resolve(process.cwd(), ".env.local"),
    resolve(process.cwd(), "../../.env.local"),
  ];
  for (const filePath of candidates) {
    if (
      existsSync(/*turbopackIgnore: true*/ filePath) &&
      typeof process.loadEnvFile === "function"
    ) {
      process.loadEnvFile(/*turbopackIgnore: true*/ filePath);
    }
  }
}

export const REPLAY_RATE_LIMIT_KEY_PREFIX = "tripbar:ratelimit:replay:";
export const KEEPER_RATE_LIMIT_KEY_PREFIX = "tripbar:ratelimit:keeper:";
export const DEFAULT_KEEPER_RATE_LIMIT_PER_MIN = 10;
export const REPLAY_IDEMPOTENCY_KEY_PREFIX = "tripbar:replay:idemp:";
export const REPLAY_RATE_WINDOW_SECS = 60;
export const REPLAY_IDEMPOTENCY_TTL_SECS = 120;

export const SLIDING_RATE_LIMIT_LUA =
  'local c = redis.call("incr", KEYS[1]); if c == 1 then redis.call("expire", KEYS[1], ARGV[1]) end; local t = redis.call("ttl", KEYS[1]); if t < 0 then redis.call("expire", KEYS[1], ARGV[1]); t = tonumber(ARGV[1]) end; return {c, t}';

export interface RateLimitRedisStore {
  eval(script: string, keys: string[], args: string[]): Promise<unknown>;
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown, opts?: { ex?: number }): Promise<unknown>;
}

export interface RateLimitCheckResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly retryAfterSecs: number;
  readonly mode: "upstash" | "local_unconfigured";
}

export function hashClientIp(rawIp: string): string {
  const normalized = rawIp.trim().toLowerCase() || "127.0.0.1";
  return createHash("sha256").update(normalized).digest("hex");
}

export function hashIdempotencyToken(token: string): string {
  return createHash("sha256").update(token.trim()).digest("hex").slice(0, 32);
}

export function extractClientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first && first.length > 0) {
      return first;
    }
  }
  const realIp = headers.get("x-real-ip")?.trim();
  if (realIp && realIp.length > 0) {
    return realIp;
  }
  const vercelIp = headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim();
  if (vercelIp && vercelIp.length > 0) {
    return vercelIp;
  }
  return "127.0.0.1";
}

export function formatRateLimitKey(ipHash: string, prefix = REPLAY_RATE_LIMIT_KEY_PREFIX): string {
  return `${prefix}${ipHash}`;
}

export function formatIdempotencyKey(assetId: string, idempotencyKey: string): string {
  const cleanAsset = assetId.trim().replace(/[^A-Za-z0-9:_-]/g, "_");
  return `${REPLAY_IDEMPOTENCY_KEY_PREFIX}${cleanAsset}:${hashIdempotencyToken(idempotencyKey)}`;
}

export function createUpstashRateLimitStore(
  env: EnvRecord = process.env,
): RateLimitRedisStore | null {
  const cfg = loadRedisConfig(env);
  if (cfg === null) {
    return null;
  }
  const redis = new Redis({ url: cfg.restUrl, token: cfg.restToken });
  return {
    eval: (script, keys, args) => redis.eval(script, keys, args),
    get: <T>(key: string) => redis.get<T>(key),
    set: (key, value, opts) =>
      opts?.ex !== undefined ? redis.set(key, value, { ex: opts.ex }) : redis.set(key, value),
  };
}

/**
 * Enforces a per-IP sliding 60s window limit under the supplied Redis key prefix.
 * When Upstash Redis is unconfigured in local `pnpm demo`, runs in explicit unthrottled local mode.
 */
export async function checkIpRateLimit(opts: {
  readonly store: RateLimitRedisStore | null;
  readonly clientIp: string;
  readonly limitPerMin: number;
  readonly keyPrefix: string;
}): Promise<RateLimitCheckResult> {
  if (opts.store === null) {
    return {
      allowed: true,
      remaining: opts.limitPerMin,
      retryAfterSecs: 0,
      mode: "local_unconfigured",
    };
  }

  const key = formatRateLimitKey(hashClientIp(opts.clientIp), opts.keyPrefix);
  const raw = await opts.store.eval(
    SLIDING_RATE_LIMIT_LUA,
    [key],
    [String(REPLAY_RATE_WINDOW_SECS)],
  );

  const tuple = Array.isArray(raw) ? raw : [1, REPLAY_RATE_WINDOW_SECS];
  const count = Number(tuple[0] ?? 1);
  const ttlRaw = Number(tuple[1] ?? REPLAY_RATE_WINDOW_SECS);
  const retryAfterSecs =
    Number.isFinite(ttlRaw) && ttlRaw > 0 ? Math.ceil(ttlRaw) : REPLAY_RATE_WINDOW_SECS;

  const allowed = count <= opts.limitPerMin;
  return {
    allowed,
    remaining: Math.max(0, opts.limitPerMin - count),
    retryAfterSecs: allowed ? 0 : retryAfterSecs,
    mode: "upstash",
  };
}

/**
 * Enforces a per-IP sliding 60s window limit (`REPLAY_RATE_LIMIT_PER_MIN`).
 * When Upstash Redis is unconfigured in local `pnpm demo`, runs in explicit unthrottled local mode.
 */
export async function checkReplayRateLimit(opts: {
  readonly store: RateLimitRedisStore | null;
  readonly clientIp: string;
  readonly limitPerMin: number;
}): Promise<RateLimitCheckResult> {
  return checkIpRateLimit({
    ...opts,
    keyPrefix: REPLAY_RATE_LIMIT_KEY_PREFIX,
  });
}

export async function readReplayIdempotency(
  store: RateLimitRedisStore | null,
  assetId: string,
  idempotencyKey: string,
): Promise<ReplayProofResult | null> {
  if (store === null) {
    return null;
  }
  const key = formatIdempotencyKey(assetId, idempotencyKey);
  return store.get<ReplayProofResult>(key);
}

export async function writeReplayIdempotency(
  store: RateLimitRedisStore | null,
  assetId: string,
  idempotencyKey: string,
  result: ReplayProofResult,
): Promise<void> {
  if (store === null) {
    return;
  }
  const key = formatIdempotencyKey(assetId, idempotencyKey);
  await store.set(key, result, { ex: REPLAY_IDEMPOTENCY_TTL_SECS });
}
