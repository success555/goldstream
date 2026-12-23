import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_RULES,
} from "@/lib/rate-limit";
import {
  getAdminReferralOverview,
  getFactoryReferralConfig,
  saveReferralConfig,
  type ReferralConfig,
} from "@/lib/referrals";

export const dynamic = "force-dynamic";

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
      { error: "Admin role required." },
      { status: 403 }
    );
  }

  const overview = await getAdminReferralOverview();
  return NextResponse.json(overview, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function PUT(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (!ctx.isAdmin) {
    return NextResponse.json(
      { error: "Admin role required to update referral settings." },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(
    `admin-referrals:${ctx.user.clerkUserId}:${ip}`,
    RATE_LIMIT_RULES.PUBLIC_API
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please try again shortly." },
      { status: 429 }
    );
  }

  let body: {
    enabled?: unknown;
    rewardPercent?: unknown;
    reset?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Body must be a JSON object." },
      { status: 400 }
    );
  }

  if (body.reset === true) {
    const res = await saveReferralConfig(
      getFactoryReferralConfig(),
      ctx.user.clerkUserId
    );
    if (!res.ok) {
      return NextResponse.json({ error: res.error }, { status: 500 });
    }
    return NextResponse.json({
      ok: true,
      config: res.config,
      source: res.source,
      warning: res.warning,
    });
  }

  const patch: Partial<ReferralConfig> = {};

  if (body.enabled !== undefined) {
    if (typeof body.enabled !== "boolean") {
      return NextResponse.json(
        { error: "enabled must be a boolean." },
        { status: 400 }
      );
    }
    patch.enabled = body.enabled;
  }

  if (body.rewardPercent !== undefined) {
    const num = Number(body.rewardPercent);
    if (!Number.isFinite(num) || num < 0 || num > 100) {
      return NextResponse.json(
        { error: "rewardPercent must be between 0 and 100." },
        { status: 400 }
      );
    }
    patch.rewardPercent = Math.round(num * 100) / 100;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      { error: "Provide enabled or rewardPercent to update." },
      { status: 400 }
    );
  }

  const result = await saveReferralConfig(patch, ctx.user.clerkUserId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    config: result.config,
    source: result.source,
    warning: result.warning,
  });
}
