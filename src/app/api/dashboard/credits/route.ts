import { NextRequest, NextResponse } from "next/server";
import {
  getGoldstreamClerkClient,
  getGoldstreamSessionContext,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { getObsSession } from "@/lib/obs-session-store";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";
import {
  ALLOWED_MODELS,
  ALLOWED_OUTPUT_MODES,
  ALLOWED_RESOLUTIONS,
  validateEnum,
  validateIntegerRange,
} from "@/lib/validation";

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

async function fetchViduAuthoritativeDurationSec(
  liveId: string
): Promise<number | null> {
  const apiKey = process.env.VIDU_API_KEY?.trim();
  if (!apiKey || liveId.startsWith("live_edit_")) return null;
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(liveId)) return null;

  const baseHost = process.env.VIDU_API_HOST?.trim() || DEFAULT_VIDU_HOST;
  try {
    const res = await fetch(`${baseHost}/live/v1/lives/${encodeURIComponent(liveId)}`, {
      headers: { Authorization: `Token ${apiKey}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      live?: {
        billed_seconds?: number;
        start_time?: string | number;
        end_time?: string | number;
      };
    };
    const live = data?.live;
    if (!live) return null;

    if (
      typeof live.billed_seconds === "number" &&
      Number.isFinite(live.billed_seconds) &&
      live.billed_seconds > 0
    ) {
      return Math.round(live.billed_seconds);
    }

    const start = Number(live.start_time || 0);
    const end = Number(live.end_time || 0);
    if (start > 0 && end >= start) {
      return Math.round(end - start);
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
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
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: RecordUsageBody;
  try {
    body = (await req.json()) as RecordUsageBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const liveId = String(body.viduLiveId || "").trim();
  if (!liveId || !/^[a-zA-Z0-9_-]{4,64}$/.test(liveId)) {
    return NextResponse.json({ recorded: false }, { status: 400 });
  }

  // Verify stream ownership if tracked in OBS/session store
  const obsSession = getObsSession(liveId);
  if (
    obsSession?.ownerClerkUserId &&
    obsSession.ownerClerkUserId !== ctx.user.clerkUserId &&
    !ctx.isAdmin
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const secCheck = validateIntegerRange(
    body.durationSeconds ?? 0,
    "durationSeconds",
    0,
    86400
  );
  if (!secCheck.ok) {
    return NextResponse.json({ error: secCheck.error }, { status: 400 });
  }

  const modelCheck = validateEnum(
    body.model ?? "vidu-s3",
    "model",
    ALLOWED_MODELS
  );
  if (!modelCheck.ok) {
    return NextResponse.json({ error: modelCheck.error }, { status: 400 });
  }

  const outputModeCheck = validateEnum(
    body.outputMode ?? "subject_and_bg",
    "outputMode",
    ALLOWED_OUTPUT_MODES
  );
  if (!outputModeCheck.ok) {
    return NextResponse.json({ error: outputModeCheck.error }, { status: 400 });
  }

  const resCheck = validateEnum(
    body.resolution ?? "1080p",
    "resolution",
    ALLOWED_RESOLUTIONS
  );
  if (!resCheck.ok) {
    return NextResponse.json({ error: resCheck.error }, { status: 400 });
  }

  const clientSec = secCheck.value;
  const authoritativeSec = await fetchViduAuthoritativeDurationSec(liveId);
  const durationSec = Math.max(clientSec, authoritativeSec ?? 0);
  if (durationSec <= 0) {
    return NextResponse.json({ recorded: false });
  }

  // Vidu S3-Editing consumes 1 credit per second
  const creditsUsed = durationSec;
  const nowIso = new Date().toISOString();
  const ledgerNote = `stream:${liveId}`;
  const supabase = isSupabaseConfigured() ? getSupabaseAdmin() : null;

  let nextBalance = Math.max(
    0,
    Number(
      ctx.profile?.credits_balance ??
        ctx.fallbackBilling?.creditsBalance ??
        0
    )
  );
  let alreadyRecorded = false;

  if (supabase && ctx.profile) {
    // Check ownership & idempotency in Supabase first
    const { data: existingSession } = await supabase
      .from("stream_sessions")
      .select("id, user_id, status, credits_used")
      .eq("vidu_live_id", liveId)
      .maybeSingle();

    if (
      existingSession &&
      existingSession.user_id &&
      existingSession.user_id !== ctx.profile.id &&
      !ctx.isAdmin
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { data: existingLedger } = await supabase
      .from("credit_ledger")
      .select("id")
      .eq("user_id", ctx.profile.id)
      .eq("reason", "stream_usage")
      .eq("notes", ledgerNote)
      .maybeSingle();

    if (
      existingLedger ||
      (existingSession?.status === "ended" &&
        Number(existingSession.credits_used ?? 0) > 0)
    ) {
      alreadyRecorded = true;
    }

    if (!alreadyRecorded) {
      const { data: sessionRow } = await supabase
        .from("stream_sessions")
        .upsert(
          {
            user_id: ctx.profile.id,
            vidu_live_id: liveId,
            model: modelCheck.value,
            output_mode: outputModeCheck.value,
            resolution: resCheck.value,
            status: "ended",
            duration_seconds: durationSec,
            credits_used: creditsUsed,
            ended_at: nowIso,
          },
          { onConflict: "vidu_live_id" }
        )
        .select("id")
        .maybeSingle();

      // Deduct atomically up to available balance via RPC, or safely fall back
      const currentSbBal = Number(ctx.profile.credits_balance ?? 0);
      const deductDelta = -Math.min(currentSbBal, creditsUsed);

      if (deductDelta !== 0) {
        const rpcRes = await supabase.rpc("apply_credit_adjustment", {
          p_user_id: ctx.profile.id,
          p_delta: deductDelta,
          p_reason: "stream_usage",
          p_notes: ledgerNote,
        });

        if (!rpcRes.error && typeof rpcRes.data === "number") {
          nextBalance = rpcRes.data;
        } else {
          nextBalance = Math.max(0, currentSbBal + deductDelta);
          await supabase
            .from("profiles")
            .update({ credits_balance: nextBalance })
            .eq("id", ctx.profile.id);
          await supabase.from("credit_ledger").insert({
            user_id: ctx.profile.id,
            session_id: sessionRow?.id ?? null,
            delta_credits: deductDelta,
            reason: "stream_usage",
            notes: ledgerNote,
          });
        }
      } else {
        nextBalance = currentSbBal;
      }
    }
  }

  // Sync / record in Clerk publicMetadata idempotently as well
  try {
    const clerk = getGoldstreamClerkClient();
    const clerkUser = await clerk.users.getUser(ctx.user.clerkUserId);
    const pub = (clerkUser.publicMetadata ?? {}) as Record<string, unknown>;
    const recordedIds = Array.isArray(pub.recordedLiveIds)
      ? (pub.recordedLiveIds as string[])
      : [];

    if (!alreadyRecorded && !recordedIds.includes(liveId)) {
      const prevAllTime = Math.max(0, Number(pub.creditsUsedAllTime ?? 0) || 0);
      const prevWeek = Math.max(
        0,
        Number(pub.creditsStreamedThisWeek ?? 0) || 0
      );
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
          recordedLiveIds: [...recordedIds.slice(-30), liveId],
        },
      });
    } else if (alreadyRecorded) {
      return NextResponse.json({
        recorded: false,
        duplicate: true,
        creditBalance: nextBalance,
      });
    }
  } catch {
    // Non-fatal
  }

  return NextResponse.json({
    recorded: true,
    creditsUsed,
    creditBalance: nextBalance,
  });
}
