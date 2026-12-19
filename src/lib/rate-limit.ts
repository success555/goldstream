import { NextResponse } from "next/server";

export interface RateLimitRule {
  id: string;
  limit: number;
  windowMs: number;
}

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAtMs: number;
  retryAfterSec: number;
}

interface BucketEntry {
  timestamps: number[];
  expiresAtMs: number;
}

interface LockoutEntry {
  failures: number[];
  lockedUntilMs: number;
}

export const MAX_FAILED_AUTH_ATTEMPTS = 10;
export const AUTH_LOCKOUT_WINDOW_MS = 15 * 60 * 1000; // 15 min failure tracking window
export const AUTH_LOCKOUT_DURATION_MS = 60 * 60 * 1000; // 1 hour lockout after 10 failures

export const RATE_LIMIT_RULES = {
  AUTH_PAGES: {
    id: "auth_pages",
    limit: 20,
    windowMs: 15 * 60 * 1000, // 20 req / 15 min (login, signup, password reset)
  },
  PUBLIC_API: {
    id: "public_api",
    limit: 60,
    windowMs: 60 * 1000, // 60 req / min
  },
  OBS_SIGNALING: {
    id: "obs_signaling",
    limit: 150,
    windowMs: 60 * 1000, // 150 req / min (allows ~1.4s OBS + studio polling)
  },
  CHECKOUT_UPLOAD: {
    id: "checkout_upload",
    limit: 10,
    windowMs: 60 * 1000, // 10 req / min
  },
  AUTH_API_WRITE: {
    id: "auth_api_write",
    limit: 30,
    windowMs: 60 * 1000, // 30 req / min
  },
  ADMIN_API: {
    id: "admin_api",
    limit: 40,
    windowMs: 60 * 1000, // 40 req / min
  },
  EMAIL_SEND: {
    id: "email_send",
    limit: 10,
    windowMs: 60 * 1000, // 10 req / min
  },
  WEBHOOK: {
    id: "webhook",
    limit: 120,
    windowMs: 60 * 1000, // 120 req / min
  },
} as const satisfies Record<string, RateLimitRule>;

const globalStore = globalThis as unknown as {
  __goldstreamRateBuckets?: Map<string, BucketEntry>;
  __goldstreamLockouts?: Map<string, LockoutEntry>;
};

const buckets =
  globalStore.__goldstreamRateBuckets ?? new Map<string, BucketEntry>();
const lockouts =
  globalStore.__goldstreamLockouts ?? new Map<string, LockoutEntry>();

if (!globalStore.__goldstreamRateBuckets) {
  globalStore.__goldstreamRateBuckets = buckets;
}
if (!globalStore.__goldstreamLockouts) {
  globalStore.__goldstreamLockouts = lockouts;
}

const MAX_MAP_ENTRIES = 10_000;

function pruneMapIfNeeded<V extends { expiresAtMs?: number; lockedUntilMs?: number }>(
  map: Map<string, V>,
  now: number
) {
  if (map.size < MAX_MAP_ENTRIES) return;
  for (const [k, entry] of map.entries()) {
    if (
      (entry.expiresAtMs && entry.expiresAtMs <= now) ||
      (entry.lockedUntilMs && entry.lockedUntilMs <= now)
    ) {
      map.delete(k);
    }
    if (map.size < MAX_MAP_ENTRIES * 0.8) break;
  }
}

export function getClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  const realIp = req.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp.slice(0, 64);
  return "127.0.0.1";
}

export function checkRateLimit(
  clientKey: string,
  rule: RateLimitRule,
  now = Date.now()
): RateLimitResult {
  pruneMapIfNeeded(buckets, now);
  const bucketKey = `${rule.id}:${clientKey}`;
  const cutoff = now - rule.windowMs;

  const existing = buckets.get(bucketKey);
  const recent = existing
    ? existing.timestamps.filter((ts) => ts > cutoff)
    : [];

  if (recent.length >= rule.limit) {
    const oldest = recent[0] ?? now;
    const resetAtMs = oldest + rule.windowMs;
    const retryAfterSec = Math.max(1, Math.ceil((resetAtMs - now) / 1000));
    buckets.set(bucketKey, {
      timestamps: recent,
      expiresAtMs: now + rule.windowMs,
    });
    return {
      allowed: false,
      limit: rule.limit,
      remaining: 0,
      resetAtMs,
      retryAfterSec,
    };
  }

  recent.push(now);
  buckets.set(bucketKey, {
    timestamps: recent,
    expiresAtMs: now + rule.windowMs,
  });

  const oldest = recent[0] ?? now;
  return {
    allowed: true,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - recent.length),
    resetAtMs: oldest + rule.windowMs,
    retryAfterSec: 0,
  };
}

export function isAuthLocked(key: string, now = Date.now()): {
  locked: boolean;
  retryAfterSec: number;
} {
  const entry = lockouts.get(key);
  if (!entry) return { locked: false, retryAfterSec: 0 };
  if (entry.lockedUntilMs > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntilMs - now) / 1000)),
    };
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailedAuthAttempt(
  key: string,
  now = Date.now()
): { locked: boolean; attempts: number; retryAfterSec: number } {
  pruneMapIfNeeded(lockouts, now);
  const existing = lockouts.get(key);
  if (existing && existing.lockedUntilMs > now) {
    return {
      locked: true,
      attempts: existing.failures.length,
      retryAfterSec: Math.max(1, Math.ceil((existing.lockedUntilMs - now) / 1000)),
    };
  }

  const cutoff = now - AUTH_LOCKOUT_WINDOW_MS;
  const failures = (existing?.failures ?? []).filter((ts) => ts > cutoff);
  failures.push(now);

  const lockedUntilMs =
    failures.length >= MAX_FAILED_AUTH_ATTEMPTS
      ? now + AUTH_LOCKOUT_DURATION_MS
      : 0;

  lockouts.set(key, { failures, lockedUntilMs });

  return {
    locked: lockedUntilMs > now,
    attempts: failures.length,
    retryAfterSec:
      lockedUntilMs > now
        ? Math.ceil(AUTH_LOCKOUT_DURATION_MS / 1000)
        : 0,
  };
}

export function clearFailedAuthAttempts(key: string): void {
  lockouts.delete(key);
}

export function buildRateLimitHeaders(result: RateLimitResult): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(Math.ceil(result.resetAtMs / 1000)),
    ...(result.allowed ? {} : { "Retry-After": String(result.retryAfterSec) }),
  };
}

export function rateLimitExceededResponse(
  result: RateLimitResult,
  message = "Too many requests. Please slow down and try again shortly."
): NextResponse {
  return NextResponse.json(
    {
      error: message,
      retryAfterSeconds: result.retryAfterSec,
    },
    {
      status: 429,
      headers: buildRateLimitHeaders(result),
    }
  );
}
