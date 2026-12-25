import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_RULES,
} from "@/lib/rate-limit";
import {
  fetchViduKeyWalletSnapshot,
  getConfiguredViduKeys,
  resolveViduBaseHost,
  type ViduCreditPackage,
  type ViduRemainBucket,
} from "@/lib/vidu-key-pool";

export const dynamic = "force-dynamic";

export type { ViduRemainBucket, ViduCreditPackage };

export interface AdminViduKeyStatus {
  index: number;
  label: string;
  envName: string;
  maskedPrefix: string;
  status: "active" | "exhausted" | "standby" | "error";
  creditRemain: number;
  concurrencyLimit: number;
  currentConcurrency: number;
  queueCount: number;
  validTo: string | null;
  error?: string;
}

export interface AdminViduCreditsResponse {
  configured: boolean;
  host: string;
  totalCreditRemain: number;
  concurrencyLimit: number;
  currentConcurrency: number;
  queueCount: number;
  remains: ViduRemainBucket[];
  packages: ViduCreditPackage[];
  keys: AdminViduKeyStatus[];
  activeKeyIndex: number | null;
  fetchedAt: string;
  error?: string;
}

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (!ctx.isAdmin) {
    return NextResponse.json(
      { error: "Admin role required to inspect Vidu API wallet balance." },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(
    `admin-vidu-credits:${ctx.user.clerkUserId}:${ip}`,
    RATE_LIMIT_RULES.PUBLIC_API
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please try again shortly." },
      { status: 429 }
    );
  }

  const baseHost = resolveViduBaseHost();
  const poolKeys = getConfiguredViduKeys();

  if (poolKeys.length === 0) {
    return NextResponse.json(
      {
        configured: false,
        host: baseHost,
        totalCreditRemain: 0,
        concurrencyLimit: 0,
        currentConcurrency: 0,
        queueCount: 0,
        remains: [],
        packages: [],
        keys: [],
        activeKeyIndex: null,
        fetchedAt: new Date().toISOString(),
        error: "VIDU_API_KEY is not configured.",
      } satisfies AdminViduCreditsResponse,
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  const snapshots = await Promise.all(
    poolKeys.map((entry) => fetchViduKeyWalletSnapshot(baseHost, entry))
  );

  // Pick the first key with positive credits as the currently active key
  const activeSnapshot =
    snapshots.find((s) => s.ok && s.creditRemain > 0) ?? null;

  const keys: AdminViduKeyStatus[] = snapshots.map((s) => {
    let status: AdminViduKeyStatus["status"] = "standby";
    if (!s.ok) {
      status = s.exhaustedCooldown ? "exhausted" : "error";
    } else if (s.creditRemain <= 0) {
      status = "exhausted";
    } else if (activeSnapshot && s.index === activeSnapshot.index) {
      status = "active";
    } else {
      status = "standby";
    }

    const earliestValidTo =
      s.packages.find((p) => Boolean(p.validTo))?.validTo ?? null;

    return {
      index: s.index,
      label: s.label,
      envName: s.envName,
      maskedPrefix: s.maskedPrefix,
      status,
      creditRemain: s.creditRemain,
      concurrencyLimit: s.concurrencyLimit,
      currentConcurrency: s.currentConcurrency,
      queueCount: s.queueCount,
      validTo: earliestValidTo,
      error: s.error,
    };
  });

  const totalCreditRemain = snapshots.reduce(
    (sum, s) => sum + (s.ok ? s.creditRemain : 0),
    0
  );
  const concurrencyLimit = snapshots.reduce(
    (max, s) => Math.max(max, s.concurrencyLimit),
    0
  );
  const currentConcurrency = snapshots.reduce(
    (sum, s) => sum + s.currentConcurrency,
    0
  );
  const queueCount = snapshots.reduce((sum, s) => sum + s.queueCount, 0);
  const remains = snapshots.flatMap((s) => s.remains);
  const packages = snapshots.flatMap((s) => s.packages);

  const allFailed = snapshots.every((s) => !s.ok);

  return NextResponse.json(
    {
      configured: true,
      host: baseHost,
      totalCreditRemain,
      concurrencyLimit,
      currentConcurrency,
      queueCount,
      remains,
      packages,
      keys,
      activeKeyIndex: activeSnapshot?.index ?? null,
      fetchedAt: new Date().toISOString(),
      error: allFailed
        ? snapshots[0]?.error || "Failed to query Vidu API wallets."
        : undefined,
    } satisfies AdminViduCreditsResponse,
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
