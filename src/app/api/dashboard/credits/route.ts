import { NextRequest, NextResponse } from "next/server";
import {
  getGoldstreamClerkClient,
  getGoldstreamSessionContext,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export interface DashboardCreditsSummary {
  signedIn: boolean;
  supabaseReady: boolean;
  activePlan: string;
  creditBalance: number;
  monthlyAllowance: number;
  creditsUsedAllTime: number;
  creditsStreamedThisWeek: number;
  previousStreamCredits: number;
  previousStreamDurationSec: number;
  previousStreamAt: string | null;
}

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  const fb = ctx.fallbackBilling;
  const base: DashboardCreditsSummary = {
    signedIn: ctx.signedIn,
    supabaseReady: Boolean(ctx.profile),
    activePlan: ctx.profile?.active_plan ?? fb?.activePlan ?? "none",
    creditBalance: ctx.profile
      ? Number(ctx.profile.credits_balance ?? 0)
      : Number(fb?.creditsBalance ?? 0),
    monthlyAllowance: ctx.profile
      ? Number(ctx.profile.monthly_credit_allowance ?? 0)
      : Number(fb?.monthlyAllowance ?? 0),
    creditsUsedAllTime: Number(fb?.creditsUsedAllTime ?? 0),
    creditsStreamedThisWeek: Number(fb?.creditsStreamedThisWeek ?? 0),
    previousStreamCredits: Number(fb?.previousStreamCredits ?? 0),
    previousStreamDurationSec: Number(fb?.previousStreamDurationSec ?? 0),
    previousStreamAt: fb?.previousStreamAt ?? null,
  };

  if (!isSupabaseConfigured() || !ctx.profile) {
    return NextResponse.json(base, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json(base, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  }

  const sevenDaysAgo = new Date(
    Date.now() - 7 * 24 * 60 * 60 * 1000
  ).toISOString();

  const [sessionsRes, ledgerRes] = await Promise.all([
    supabase
      .from("stream_sessions")
      .select("id, credits_used, duration_seconds, created_at, ended_at")
      .eq("user_id", ctx.profile.id)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("credit_ledger")
      .select("delta_credits, reason, created_at")
      .eq("user_id", ctx.profile.id)
      .eq("reason", "stream_usage")
      .order("created_at", { ascending: false })
      .limit(500),
  ]);

  if (sessionsRes.error && ledgerRes.error) {
    return NextResponse.json(base, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  }

  let allTime = 0;
  let thisWeek = 0;
  let prevCredits = 0;
  let prevDuration = 0;
  let prevAt: string | null = null;

  if (!sessionsRes.error && sessionsRes.data && sessionsRes.data.length > 0) {
    for (const row of sessionsRes.data) {
      const used = Number(row.credits_used ?? 0);
      allTime += used;
      const ts = String(row.ended_at || row.created_at);
      if (ts >= sevenDaysAgo) {
        thisWeek += used;
      }
    }
    const latest = sessionsRes.data[0];
    prevCredits = Number(latest.credits_used ?? 0);
    prevDuration = Number(latest.duration_seconds ?? 0);
    prevAt = String(latest.ended_at || latest.created_at);
  } else if (!ledgerRes.error && ledgerRes.data && ledgerRes.data.length > 0) {
    for (const row of ledgerRes.data) {
      const used = Math.abs(Number(row.delta_credits ?? 0));
      allTime += used;
      if (String(row.created_at) >= sevenDaysAgo) {
        thisWeek += used;
      }
    }
    const latest = ledgerRes.data[0];
    prevCredits = Math.abs(Number(latest.delta_credits ?? 0));
    prevDuration = prevCredits;
    prevAt = String(latest.created_at);
  }

  return NextResponse.json(
    {
      ...base,
      supabaseReady: true,
      creditsUsedAllTime: Math.round(allTime * 100) / 100,
      creditsStreamedThisWeek: Math.round(thisWeek * 100) / 100,
      previousStreamCredits: Math.round(prevCredits * 100) / 100,
      previousStreamDurationSec: prevDuration,
      previousStreamAt: prevAt,
    } satisfies DashboardCreditsSummary,
    {
      headers: { "Cache-Control": "no-store, max-age=0" },
    }
  );
}

interface RecordUsageBody {
  viduLiveId: string;
  durationSeconds: number;
  model?: string;
  outputMode?: "subject_and_bg" | "subject_only" | "background_only";
  resolution?: string;
}

export async function POST(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json({ recorded: false }, { status: 200 });
  }

  let body: RecordUsageBody;
  try {
    body = (await req.json()) as RecordUsageBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const durationSec = Math.max(0, Math.round(Number(body.durationSeconds || 0)));
  if (!body.viduLiveId || durationSec <= 0) {
    return NextResponse.json({ recorded: false });
  }

  // Vidu S3-Editing consumes 1 credit per second
  const creditsUsed = durationSec;
  const nowIso = new Date().toISOString();
  const supabase = isSupabaseConfigured() ? getSupabaseAdmin() : null;

  let nextBalance = Math.max(
    0,
    Number(ctx.profile?.credits_balance ?? ctx.fallbackBilling?.creditsBalance ?? 0) -
      creditsUsed
  );

  if (supabase && ctx.profile) {
    const { data: sessionRow } = await supabase
      .from("stream_sessions")
      .upsert(
        {
          user_id: ctx.profile.id,
          vidu_live_id: body.viduLiveId,
          model: body.model || "vidu-s3",
          output_mode: body.outputMode || "subject_and_bg",
          resolution: body.resolution || "1080p",
          status: "ended",
          duration_seconds: durationSec,
          credits_used: creditsUsed,
          ended_at: nowIso,
        },
        { onConflict: "vidu_live_id" }
      )
      .select("id")
      .maybeSingle();

    await supabase.from("credit_ledger").insert({
      user_id: ctx.profile.id,
      session_id: sessionRow?.id ?? null,
      delta_credits: -creditsUsed,
      reason: "stream_usage",
      notes: `Stream ${body.viduLiveId} (${durationSec}s)`,
    });

    await supabase
      .from("profiles")
      .update({ credits_balance: nextBalance })
      .eq("id", ctx.profile.id);
  }

  // Keep Clerk publicMetadata usage/balance synced (especially if Supabase GRANTs are pending)
  try {
    const clerk = getGoldstreamClerkClient();
    const clerkUser = await clerk.users.getUser(ctx.user.clerkUserId);
    const pub = (clerkUser.publicMetadata ?? {}) as Record<string, unknown>;
    const prevAllTime = Math.max(0, Number(pub.creditsUsedAllTime ?? 0) || 0);
    const prevWeek = Math.max(0, Number(pub.creditsStreamedThisWeek ?? 0) || 0);
    const prevMetaBalance = Math.max(0, Number(pub.creditsBalance ?? 0) || 0);
    if (!ctx.profile) {
      nextBalance = Math.max(0, prevMetaBalance - creditsUsed);
    }
    await clerk.users.updateUserMetadata(ctx.user.clerkUserId, {
      publicMetadata: {
        ...pub,
        creditsBalance: nextBalance,
        creditsUsedAllTime: prevAllTime + creditsUsed,
        creditsStreamedThisWeek: prevWeek + creditsUsed,
        previousStreamCredits: creditsUsed,
        previousStreamDurationSec: durationSec,
        previousStreamAt: nowIso,
      },
    });
  } catch {
    // Non-fatal if Clerk metadata sync fails
  }

  return NextResponse.json({
    recorded: true,
    creditsUsed,
    creditBalance: nextBalance,
  });
}
