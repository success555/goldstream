import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";
import { safePublicErrorMessage } from "@/lib/log-redaction";

const ALLOWED_VIDU_HOSTS = new Set(["api.vidu.com", "api.vidu.cn"]);
const KEY_EXHAUSTED_TTL_MS = 180_000; // 3 mins cooldown after hitting 0 credits
const BALANCE_CACHE_TTL_MS = 30_000; // 30s balance probe cache

export interface ViduPoolKeyEntry {
  index: number;
  label: string;
  envName: string;
  key: string;
  maskedPrefix: string;
}

export interface ViduRemainBucket {
  type: string;
  creditRemain: number;
  concurrencyLimit: number;
  currentConcurrency: number;
  queueCount: number;
}

export interface ViduCreditPackage {
  id: string;
  name: string;
  type: string;
  concurrency: number;
  creditAmount: number;
  creditRemain: number;
  validFrom: string | null;
  validTo: string | null;
}

export interface ViduKeyWalletSnapshot {
  index: number;
  label: string;
  envName: string;
  maskedPrefix: string;
  ok: boolean;
  creditRemain: number;
  concurrencyLimit: number;
  currentConcurrency: number;
  queueCount: number;
  remains: ViduRemainBucket[];
  packages: ViduCreditPackage[];
  exhaustedCooldown: boolean;
  error?: string;
}

interface KeyHealthState {
  exhaustedUntil: number;
  lastError?: string;
  cachedBalance?: number;
  balanceCheckedAt?: number;
}

const globalPoolStore = globalThis as unknown as {
  __goldstreamViduKeyHealth?: Map<string, KeyHealthState>;
};

const keyHealthMap =
  globalPoolStore.__goldstreamViduKeyHealth ?? new Map<string, KeyHealthState>();

if (!globalPoolStore.__goldstreamViduKeyHealth) {
  globalPoolStore.__goldstreamViduKeyHealth = keyHealthMap;
}

function maskViduKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (trimmed.length >= 14) {
    return `${trimmed.slice(0, 8)}...${trimmed.slice(-4)}`;
  }
  return trimmed.length > 4 ? `${trimmed.slice(0, 4)}...` : "***";
}

function getKeyFingerprint(key: string): string {
  return key.trim();
}

export function resolveViduBaseHost(customHost?: string | null): string {
  const candidate =
    (typeof customHost === "string" && customHost.trim()) ||
    process.env.VIDU_API_HOST?.trim();
  if (candidate) {
    try {
      const parsed = new URL(candidate);
      if (
        parsed.protocol === "https:" &&
        ALLOWED_VIDU_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        return parsed.origin;
      }
    } catch {
      // Fall back cleanly to default host
    }
  }
  return DEFAULT_VIDU_HOST;
}

/**
 * Returns configured server Vidu API keys in strict priority order:
 * 1) VIDU_API_KEY, 2) VIDU_API_KEY_2..10, 3) VIDU_API_KEYS (comma/newline list).
 */
export function getConfiguredViduKeys(): ViduPoolKeyEntry[] {
  const candidates: Array<{ envName: string; key: string }> = [];

  const primary = process.env.VIDU_API_KEY?.trim();
  if (primary) {
    candidates.push({ envName: "VIDU_API_KEY", key: primary });
  }

  for (let i = 2; i <= 10; i++) {
    const envName = `VIDU_API_KEY_${i}`;
    const val = process.env[envName]?.trim();
    if (val) {
      candidates.push({ envName, key: val });
    }
  }

  const extraList = process.env.VIDU_API_KEYS?.trim();
  if (extraList) {
    const parts = extraList
      .split(/[\s,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      candidates.push({ envName: "VIDU_API_KEYS", key: part });
    }
  }

  const seen = new Set<string>();
  const unique: ViduPoolKeyEntry[] = [];
  for (const item of candidates) {
    if (seen.has(item.key)) continue;
    seen.add(item.key);
    const index = unique.length + 1;
    unique.push({
      index,
      label: `Key #${index}`,
      envName: item.envName,
      key: item.key,
      maskedPrefix: maskViduKey(item.key),
    });
  }

  return unique;
}

export function hasAnyViduApiKey(): boolean {
  return getConfiguredViduKeys().length > 0;
}

export function getViduKeyByIndex(
  index: number | null | undefined
): ViduPoolKeyEntry | null {
  const keys = getConfiguredViduKeys();
  if (keys.length === 0) return null;
  if (typeof index === "number" && Number.isInteger(index) && index >= 1) {
    const found = keys.find((k) => k.index === index);
    if (found) return found;
  }
  return keys[0];
}

export function markViduKeyExhausted(key: string, reason?: string): void {
  const fp = getKeyFingerprint(key);
  const prev = keyHealthMap.get(fp);
  keyHealthMap.set(fp, {
    ...prev,
    exhaustedUntil: Date.now() + KEY_EXHAUSTED_TTL_MS,
    cachedBalance: 0,
    balanceCheckedAt: Date.now(),
    lastError: reason,
  });
}

export function clearViduKeyExhausted(key: string, balance?: number): void {
  const fp = getKeyFingerprint(key);
  const prev = keyHealthMap.get(fp);
  keyHealthMap.set(fp, {
    ...prev,
    exhaustedUntil: 0,
    lastError: undefined,
    cachedBalance:
      typeof balance === "number" ? balance : prev?.cachedBalance,
    balanceCheckedAt:
      typeof balance === "number" ? Date.now() : prev?.balanceCheckedAt,
  });
}

export function isKeyInExhaustedCooldown(key: string): boolean {
  const state = keyHealthMap.get(getKeyFingerprint(key));
  return Boolean(state && state.exhaustedUntil > Date.now());
}

/**
 * Checks whether an upstream HTTP response or JSON body indicates the current
 * Vidu API key is out of credits, rate-limited, or disabled so we can fail over.
 */
export function isViduKeyCreditOrQuotaError(
  status: number,
  parsedData: unknown
): boolean {
  if (status === 401 || status === 402 || status === 429) {
    return true;
  }

  let msgText = "";
  if (typeof parsedData === "string") {
    msgText = parsedData;
  } else if (parsedData && typeof parsedData === "object") {
    const obj = parsedData as Record<string, unknown>;
    msgText = [obj.reason, obj.code, obj.error_code, obj.message, obj.error]
      .filter((v) => typeof v === "string")
      .join(" ");
  }

  const lower = msgText.toLowerCase();
  if (
    /audit_violation|content_safety|moderation|invalid_param/.test(lower)
  ) {
    return false;
  }

  if (
    status === 403 ||
    /credit|balance|insufficient|arrearage|quota|exhausted|recharge|payment|expired/.test(
      lower
    )
  ) {
    return true;
  }

  return false;
}

export async function fetchViduKeyWalletSnapshot(
  baseHost: string,
  entry: ViduPoolKeyEntry
): Promise<ViduKeyWalletSnapshot> {
  const cooldown = isKeyInExhaustedCooldown(entry.key);
  try {
    const upstreamRes = await fetch(`${baseHost}/ent/v2/credits`, {
      method: "GET",
      headers: {
        Authorization: `Token ${entry.key}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(4500),
    });

    const data = (await upstreamRes.json().catch(() => ({}))) as {
      remains?: Array<Record<string, unknown>>;
      packages?: Array<Record<string, unknown>>;
      message?: string;
      reason?: string;
    };

    if (!upstreamRes.ok) {
      const errMsg =
        (typeof data.message === "string" && data.message) ||
        (typeof data.reason === "string" && data.reason) ||
        `HTTP ${upstreamRes.status}`;
      if (isViduKeyCreditOrQuotaError(upstreamRes.status, data)) {
        markViduKeyExhausted(entry.key, errMsg);
      }
      return {
        index: entry.index,
        label: entry.label,
        envName: entry.envName,
        maskedPrefix: entry.maskedPrefix,
        ok: false,
        creditRemain: 0,
        concurrencyLimit: 0,
        currentConcurrency: 0,
        queueCount: 0,
        remains: [],
        packages: [],
        exhaustedCooldown: true,
        error: errMsg,
      };
    }

    const remains: ViduRemainBucket[] = Array.isArray(data.remains)
      ? data.remains.map((r) => ({
          type: String(r.type || "metered"),
          creditRemain: Math.max(0, Number(r.credit_remain ?? 0) || 0),
          concurrencyLimit: Math.max(
            0,
            Number(r.concurrency_limit ?? 0) || 0
          ),
          currentConcurrency: Math.max(
            0,
            Number(r.current_concurrency ?? 0) || 0
          ),
          queueCount: Math.max(0, Number(r.queue_count ?? 0) || 0),
        }))
      : [];

    const packages: ViduCreditPackage[] = Array.isArray(data.packages)
      ? data.packages.map((p) => ({
          id: String(p.id || ""),
          name: String(p.name || "Credit Package"),
          type: String(p.type || "metered"),
          concurrency: Math.max(0, Number(p.concurrency ?? 0) || 0),
          creditAmount: Math.max(0, Number(p.credit_amount ?? 0) || 0),
          creditRemain: Math.max(0, Number(p.credit_remain ?? 0) || 0),
          validFrom: p.valid_from ? String(p.valid_from) : null,
          validTo: p.valid_to ? String(p.valid_to) : null,
        }))
      : [];

    const sumFromRemains = remains.reduce((s, r) => s + r.creditRemain, 0);
    const sumFromPackages = packages.reduce((s, p) => s + p.creditRemain, 0);
    const creditRemain = remains.length > 0 ? sumFromRemains : sumFromPackages;

    if (creditRemain <= 0) {
      markViduKeyExhausted(entry.key, "0 Vidu credits remaining");
    } else {
      clearViduKeyExhausted(entry.key, creditRemain);
    }

    return {
      index: entry.index,
      label: entry.label,
      envName: entry.envName,
      maskedPrefix: entry.maskedPrefix,
      ok: true,
      creditRemain,
      concurrencyLimit: remains.reduce(
        (max, r) => Math.max(max, r.concurrencyLimit),
        0
      ),
      currentConcurrency: remains.reduce(
        (s, r) => s + r.currentConcurrency,
        0
      ),
      queueCount: remains.reduce((s, r) => s + r.queueCount, 0),
      remains,
      packages,
      exhaustedCooldown: creditRemain <= 0 || cooldown,
    };
  } catch (err) {
    return {
      index: entry.index,
      label: entry.label,
      envName: entry.envName,
      maskedPrefix: entry.maskedPrefix,
      ok: false,
      creditRemain: 0,
      concurrencyLimit: 0,
      currentConcurrency: 0,
      queueCount: 0,
      remains: [],
      packages: [],
      exhaustedCooldown: cooldown,
      error: safePublicErrorMessage(err, "Wallet probe failed"),
    };
  }
}

/**
 * Returns configured Vidu keys ordered so keys with confirmed available credits
 * come first (in priority order Key #1 -> Key #2 -> Key #3), unprobed keys next,
 * and exhausted keys last as fallback.
 */
export async function getOrderedViduCandidateKeys(
  baseHost: string
): Promise<ViduPoolKeyEntry[]> {
  const keys = getConfiguredViduKeys();
  if (keys.length <= 1) return keys;

  const now = Date.now();
  const stale = keys.filter((k) => {
    const state = keyHealthMap.get(getKeyFingerprint(k.key));
    return !state?.balanceCheckedAt || now - state.balanceCheckedAt > BALANCE_CACHE_TTL_MS;
  });

  if (stale.length > 0) {
    await Promise.all(
      stale.map((k) => fetchViduKeyWalletSnapshot(baseHost, k))
    ).catch(() => {});
  }

  return [...keys].sort((a, b) => {
    const sa = keyHealthMap.get(getKeyFingerprint(a.key));
    const sb = keyHealthMap.get(getKeyFingerprint(b.key));
    const aExhausted = isKeyInExhaustedCooldown(a.key);
    const bExhausted = isKeyInExhaustedCooldown(b.key);
    if (aExhausted !== bExhausted) return aExhausted ? 1 : -1;

    const aHasBal = typeof sa?.cachedBalance === "number" && sa.cachedBalance > 0;
    const bHasBal = typeof sb?.cachedBalance === "number" && sb.cachedBalance > 0;
    if (aHasBal !== bHasBal) return aHasBal ? -1 : 1;

    return a.index - b.index;
  });
}
