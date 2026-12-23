import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_RULES,
} from "@/lib/rate-limit";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";
import { safePublicErrorMessage } from "@/lib/log-redaction";

export const dynamic = "force-dynamic";

const ALLOWED_VIDU_HOSTS = new Set(["api.vidu.com", "api.vidu.cn"]);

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

export interface AdminViduCreditsResponse {
  configured: boolean;
  host: string;
  totalCreditRemain: number;
  concurrencyLimit: number;
  currentConcurrency: number;
  queueCount: number;
  remains: ViduRemainBucket[];
  packages: ViduCreditPackage[];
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

  let baseHost = DEFAULT_VIDU_HOST;
  const envHost = process.env.VIDU_API_HOST?.trim();
  if (envHost) {
    try {
      const parsed = new URL(envHost);
      if (
        parsed.protocol === "https:" &&
        ALLOWED_VIDU_HOSTS.has(parsed.hostname.toLowerCase())
      ) {
        baseHost = parsed.origin;
      }
    } catch {
      // Keep default Vidu host
    }
  }

  const apiKey = process.env.VIDU_API_KEY?.trim() || "";
  if (!apiKey) {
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
        fetchedAt: new Date().toISOString(),
        error: "VIDU_API_KEY is not configured.",
      } satisfies AdminViduCreditsResponse,
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }

  try {
    const upstreamRes = await fetch(`${baseHost}/ent/v2/credits`, {
      method: "GET",
      headers: {
        Authorization: `Token ${apiKey}`,
        "Content-Type": "application/json",
      },
      cache: "no-store",
    });

    const data = (await upstreamRes.json().catch(() => ({}))) as {
      remains?: Array<Record<string, unknown>>;
      packages?: Array<Record<string, unknown>>;
      message?: string;
      reason?: string;
    };

    if (!upstreamRes.ok) {
      return NextResponse.json(
        {
          configured: true,
          host: baseHost,
          totalCreditRemain: 0,
          concurrencyLimit: 0,
          currentConcurrency: 0,
          queueCount: 0,
          remains: [],
          packages: [],
          fetchedAt: new Date().toISOString(),
          error:
            (typeof data.message === "string" && data.message) ||
            (typeof data.reason === "string" && data.reason) ||
            `Vidu API returned HTTP ${upstreamRes.status}`,
        } satisfies AdminViduCreditsResponse,
        { headers: { "Cache-Control": "no-store, max-age=0" } }
      );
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
    const totalCreditRemain =
      remains.length > 0 ? sumFromRemains : sumFromPackages;

    const concurrencyLimit = remains.reduce(
      (max, r) => Math.max(max, r.concurrencyLimit),
      0
    );
    const currentConcurrency = remains.reduce(
      (s, r) => s + r.currentConcurrency,
      0
    );
    const queueCount = remains.reduce((s, r) => s + r.queueCount, 0);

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
        fetchedAt: new Date().toISOString(),
      } satisfies AdminViduCreditsResponse,
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (err) {
    return NextResponse.json(
      {
        configured: true,
        host: baseHost,
        totalCreditRemain: 0,
        concurrencyLimit: 0,
        currentConcurrency: 0,
        queueCount: 0,
        remains: [],
        packages: [],
        fetchedAt: new Date().toISOString(),
        error: safePublicErrorMessage(err, "Failed to query Vidu API credits."),
      } satisfies AdminViduCreditsResponse,
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
