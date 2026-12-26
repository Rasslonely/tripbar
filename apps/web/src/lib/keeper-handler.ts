import { createHash, timingSafeEqual } from "node:crypto";
import type { EnvRecord } from "@tripbar/shared/config";
import {
  assertWebhookDnsPublic,
  InvalidWebhookUrlError,
  type KeeperCycleReport,
  runKeeperCycle,
  validateWebhookUrl,
  type WebhookDnsLookupFn,
} from "@tripbar/stellar-client/keeper";
import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkIpRateLimit,
  createUpstashRateLimitStore,
  DEFAULT_KEEPER_RATE_LIMIT_PER_MIN,
  ensureMonorepoEnvLoaded,
  extractClientIp,
  KEEPER_RATE_LIMIT_KEY_PREFIX,
  type RateLimitRedisStore,
} from "./rate-limit";

const KeeperPostBodySchema = z.object({
  webhookUrl: z.string().trim().max(512).optional(),
  dryRun: z.boolean().optional(),
});

export interface KeeperHandlerDeps {
  readonly env?: EnvRecord;
  readonly store?: RateLimitRedisStore | null;
  readonly rateLimitPerMin?: number;
  readonly dnsLookup?: WebhookDnsLookupFn;
  readonly runKeeper?: (opts: {
    readonly env: EnvRecord;
    readonly webhookUrl?: string | null;
    readonly executeOnChain: boolean;
    readonly forceRefresh: boolean;
    readonly dnsLookup?: WebhookDnsLookupFn;
  }) => Promise<KeeperCycleReport>;
}

/**
 * Constant-time SHA-256 comparison of an HTTP `Authorization` header against `Bearer <secret>`.
 */
export function isAuthorizedBearerToken(
  authHeader: string | null,
  expectedSecret: string,
): boolean {
  const secret = expectedSecret.trim();
  if (!authHeader || secret.length === 0) {
    return false;
  }
  const actualDigest = createHash("sha256").update(authHeader, "utf8").digest();
  const expectedDigest = createHash("sha256").update(`Bearer ${secret}`, "utf8").digest();
  return timingSafeEqual(actualDigest, expectedDigest);
}

export function createKeeperGetHandler(deps: KeeperHandlerDeps = {}) {
  return async function handleKeeperGet(request: Request): Promise<Response> {
    const hasExplicitEnv = Object.hasOwn(deps, "env");
    if (!hasExplicitEnv) {
      ensureMonorepoEnvLoaded();
    }
    const env = deps.env ?? process.env;
    const cronSecret = env.CRON_SECRET?.trim() ?? "";

    if (cronSecret.length === 0) {
      return NextResponse.json(
        {
          error: "Keeper cron endpoint is disabled until CRON_SECRET is configured.",
          code: "CRON_SECRET_UNCONFIGURED",
        },
        { status: 503 },
      );
    }

    if (!isAuthorizedBearerToken(request.headers.get("authorization"), cronSecret)) {
      return NextResponse.json(
        {
          error: "Unauthorized cron invocation.",
          code: "UNAUTHORIZED",
        },
        { status: 401 },
      );
    }

    try {
      const execute = deps.runKeeper ?? runKeeperCycle;
      const report = await execute({
        env,
        executeOnChain: Boolean(env.RELAYER_SECRET_KEYS?.trim()),
        forceRefresh: true,
        ...(deps.dnsLookup ? { dnsLookup: deps.dnsLookup } : {}),
      });
      return NextResponse.json(report, { status: 200 });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return NextResponse.json({ error: `Keeper cycle failed: ${message}` }, { status: 500 });
    }
  };
}

export function createKeeperPostHandler(deps: KeeperHandlerDeps = {}) {
  return async function handleKeeperPost(request: Request): Promise<Response> {
    const hasExplicitEnv = Object.hasOwn(deps, "env");
    if (!hasExplicitEnv) {
      ensureMonorepoEnvLoaded();
    }
    const env = deps.env ?? process.env;
    const hasExplicitStore = Object.hasOwn(deps, "store");
    const store = hasExplicitStore ? (deps.store ?? null) : createUpstashRateLimitStore(env);
    const limitPerMin = deps.rateLimitPerMin ?? DEFAULT_KEEPER_RATE_LIMIT_PER_MIN;

    const clientIp = extractClientIp(request.headers);
    const rateCheck = await checkIpRateLimit({
      store,
      clientIp,
      limitPerMin,
      keyPrefix: KEEPER_RATE_LIMIT_KEY_PREFIX,
    });
    if (!rateCheck.allowed) {
      return NextResponse.json(
        {
          error: `Keeper rate limit exceeded (${String(limitPerMin)}/min per IP); retry after ${String(rateCheck.retryAfterSecs)}s`,
          code: "RATE_LIMIT_EXCEEDED",
          retryAfterSecs: rateCheck.retryAfterSecs,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(rateCheck.retryAfterSecs),
            "X-RateLimit-Remaining": "0",
          },
        },
      );
    }

    let body: z.infer<typeof KeeperPostBodySchema>;
    try {
      const raw: unknown = await request.json();
      body = KeeperPostBodySchema.parse(raw);
    } catch {
      return NextResponse.json({ error: "Invalid keeper request payload." }, { status: 400 });
    }

    const webhookUrl = body.webhookUrl && body.webhookUrl.length > 0 ? body.webhookUrl : null;
    if (webhookUrl !== null) {
      try {
        const parsed = validateWebhookUrl(webhookUrl);
        await assertWebhookDnsPublic(parsed, deps.dnsLookup);
      } catch (error) {
        const message =
          error instanceof InvalidWebhookUrlError ? error.message : "Invalid webhook URL.";
        return NextResponse.json({ error: message }, { status: 400 });
      }
    }

    try {
      const execute = deps.runKeeper ?? runKeeperCycle;
      // Public POST uses SWR cache (forceRefresh: false) and never executes on-chain tx.
      const report = await execute({
        env,
        webhookUrl,
        executeOnChain: false,
        forceRefresh: false,
        ...(deps.dnsLookup ? { dnsLookup: deps.dnsLookup } : {}),
      });
      return NextResponse.json(report, {
        status: 200,
        headers: {
          "X-RateLimit-Remaining": String(rateCheck.remaining),
        },
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      return NextResponse.json({ error: `Keeper check failed: ${message}` }, { status: 500 });
    }
  };
}

export const defaultKeeperGet = createKeeperGetHandler();
export const defaultKeeperPost = createKeeperPostHandler();
