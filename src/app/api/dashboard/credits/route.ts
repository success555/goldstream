import { NextRequest, NextResponse } from "next/server";
import {
  getGoldstreamClerkClient,
  getGoldstreamSessionContext,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { getObsSessionShared } from "@/lib/obs-session-store";
import { isResendConfigured, sendGoldstreamEmail } from "@/lib/resend";
import {
  getViduKeyByIndex,
  resolveViduBaseHost,
} from "@/lib/vidu-key-pool";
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
  balanceFrozen?: boolean;
  monthlyAllowance: number;
  creditsUsedAllTime: number;
  creditsStreamedThisWeek: number;
  previousStreamCredits: number;
  previousStreamDurationSec: number;
  previousStreamAt: string | null;
}

interface ViduAuthoritativeTelemetry {
  durationSec: number | null;
  viduCreditsCost: number | null;
  closeReason: string | null;
  traceId: string | null;
}

async function fetchViduAuthoritativeTelemetry(
  liveId: string,
  viduKeyIndex?: number | null
): Promise<ViduAuthoritativeTelemetry | null> {
  const keyEntry = getViduKeyByIndex(viduKeyIndex);
  if (!keyEntry || liveId.startsWith("live_edit_")) return null;
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(liveId)) return null;

  const baseHost = resolveViduBaseHost();
  try {
    const res = await fetch(`${baseHost}/live/v1/lives/${encodeURIComponent(liveId)}`, {
      headers: { Authorization: `Token ${keyEntry.key}` },
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      live?: {
        billed_seconds?: number;
        credits_cost?: number;
        close_reason?: string;
        trace_id?: string;
        start_time?: string | number;
        end_time?: string | number;
      };
    };
    const live = data?.live;
    if (!live) return null;

    let durationSec: number | null = null;
    if (
      typeof live.billed_seconds === "number" &&
      Number.isFinite(live.billed_seconds) &&
      live.billed_seconds > 0
    ) {
      durationSec = Math.round(live.billed_seconds);
    } else {
      const start = Number(live.start_time || 0);
      const end = Number(live.end_time || 0);
      if (start > 0 && end >= start) {
        durationSec = Math.round(end - start);
      }
    }

    return {
      durationSec,
      viduCreditsCost:
        typeof live.credits_cost === "number" ? live.credits_cost : null,
      closeReason:
        typeof live.close_reason === "string" && live.close_reason
          ? live.close_reason
          : null,
      traceId:
        typeof live.trace_id === "string" && live.trace_id
          ? live.trace_id
          : null,
    };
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
    balanceFrozen: Boolean(ctx.balanceFrozen),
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
  mode?: "heartbeat" | "finalize";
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

  const recordMode = body.mode === "heartbeat" ? "heartbeat" : "finalize";
  const isFinalize = recordMode === "finalize";

  // Verify stream ownership if tracked in OBS/session store
  const obsSession = await getObsSessionShared(liveId);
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
  const authoritativeTelemetry = isFinalize
    ? await fetchViduAuthoritativeTelemetry(liveId, obsSession?.viduKeyIndex)
    : null;
  const durationSec = Math.max(
    clientSec,
    authoritativeTelemetry?.durationSec ?? 0
  );
  if (durationSec <= 0 && !isFinalize) {
    const curBal = Number(
      ctx.profile?.credits_balance ?? ctx.fallbackBilling?.creditsBalance ?? 0
    );
    return NextResponse.json({
      recorded: false,
      creditBalance: curBal,
      balanceFrozen: Boolean(ctx.balanceFrozen),
      exhausted: !ctx.isAdmin && (curBal <= 0 || Boolean(ctx.balanceFrozen)),
    });
  }

  // Vidu S3-Editing consumes 1 credit per second
  const nowIso = new Date().toISOString();
  const telemetryTag =
    isFinalize && authoritativeTelemetry
      ? [
          authoritativeTelemetry.viduCreditsCost !== null
            ? `vidu_cost=${authoritativeTelemetry.viduCreditsCost}`
            : null,
          authoritativeTelemetry.closeReason
            ? `reason=${authoritativeTelemetry.closeReason}`
            : null,
          authoritativeTelemetry.traceId
            ? `trace=${authoritativeTelemetry.traceId}`
            : null,
        ]
          .filter(Boolean)
          .join(";")
      : "";
  const ledgerNote = isFinalize
    ? telemetryTag
      ? `stream:${liveId}|${telemetryTag}`
      : `stream:${liveId}`
    : `stream:${liveId}:heartbeat`;
  const supabase = isSupabaseConfigured() ? getSupabaseAdmin() : null;

  let nextBalance = Math.max(
    0,
    Number(
      ctx.profile?.credits_balance ??
        ctx.fallbackBilling?.creditsBalance ??
        0
    )
  );
  let alreadyFinalized = false;
  let alreadyBilledCredits = 0;
  let deltaDeducted = 0;
  let totalSessionCredits = Math.max(0, durationSec);
  let supabaseWriteSucceeded = false;

  if (supabase && ctx.profile) {
    const { data: existingSession } = await supabase
      .from("stream_sessions")
      .select("id, user_id, status, credits_used, duration_seconds")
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

    alreadyBilledCredits = Math.max(
      0,
      Math.round(Number(existingSession?.credits_used ?? 0))
    );

    if (existingSession?.status === "ended") {
      alreadyFinalized = true;
    }

    if (!alreadyFinalized) {
      totalSessionCredits = Math.max(alreadyBilledCredits, durationSec);
      const incrementalCredits = Math.max(
        0,
        totalSessionCredits - alreadyBilledCredits
      );
      const currentSbBal = Math.max(0, Number(ctx.profile.credits_balance ?? 0));
      deltaDeducted = Math.min(currentSbBal, incrementalCredits);
      const updatedTotalCredits = alreadyBilledCredits + deltaDeducted;

      const sessionPayload: Record<string, unknown> = {
        user_id: ctx.profile.id,
        vidu_live_id: liveId,
        model: modelCheck.value,
        output_mode: outputModeCheck.value,
        resolution: resCheck.value,
        status: isFinalize ? "ended" : "active",
        duration_seconds: totalSessionCredits,
        credits_used: updatedTotalCredits,
      };
      if (isFinalize) {
        sessionPayload.ended_at = nowIso;
      }

      const { data: sessionRow } = await supabase
        .from("stream_sessions")
        .upsert(sessionPayload, { onConflict: "vidu_live_id" })
        .select("id")
        .maybeSingle();

      if (deltaDeducted > 0) {
        const deductDelta = -deltaDeducted;
        const rpcRes = await supabase.rpc("apply_credit_adjustment", {
          p_user_id: ctx.profile.id,
          p_delta: deductDelta,
          p_reason: "stream_usage",
          p_notes: ledgerNote,
        });

        if (!rpcRes.error && typeof rpcRes.data === "number") {
          nextBalance = rpcRes.data;
          supabaseWriteSucceeded = true;
        } else {
          nextBalance = Math.max(0, currentSbBal + deductDelta);
          const { error: updErr } = await supabase
            .from("profiles")
            .update({ credits_balance: nextBalance })
            .eq("id", ctx.profile.id);
          if (!updErr) {
            supabaseWriteSucceeded = true;
            await supabase.from("credit_ledger").insert({
              user_id: ctx.profile.id,
              session_id: sessionRow?.id ?? null,
              delta_credits: deductDelta,
              reason: "stream_usage",
              notes: ledgerNote,
            });
          } else {
            deltaDeducted = 0;
            nextBalance = currentSbBal;
          }
        }
      } else {
        nextBalance = currentSbBal;
        supabaseWriteSucceeded = Boolean(sessionRow?.id);
      }

      totalSessionCredits = updatedTotalCredits;
    }
  }

  // Sync / record in Clerk publicMetadata incrementally & idempotently
  try {
    const clerk = getGoldstreamClerkClient();
    const clerkUser = await clerk.users.getUser(ctx.user.clerkUserId);
    const pub = (clerkUser.publicMetadata ?? {}) as Record<string, unknown>;
    const recordedIds = Array.isArray(pub.recordedLiveIds)
      ? (pub.recordedLiveIds as string[])
      : [];
    const sessionBilledMap: Record<string, number> =
      pub.sessionBilled && typeof pub.sessionBilled === "object"
        ? { ...(pub.sessionBilled as Record<string, number>) }
        : {};

    if (recordedIds.includes(liveId)) {
      alreadyFinalized = true;
    }

    if (alreadyFinalized) {
      return NextResponse.json({
        recorded: false,
        duplicate: true,
        creditBalance: nextBalance,
        exhausted: !ctx.isAdmin && nextBalance <= 0,
      });
    }

    const prevMetaBilled = Math.max(
      0,
      Math.round(Number(sessionBilledMap[liveId] ?? 0))
    );
    const effectiveAlreadyBilled = Math.max(alreadyBilledCredits, prevMetaBilled);
    const effectiveTargetTotal = Math.max(effectiveAlreadyBilled, durationSec);

    if (!ctx.profile || !supabaseWriteSucceeded) {
      const prevMetaBalance = Math.max(0, Number(pub.creditsBalance ?? 0) || 0);
      const needed = Math.max(0, effectiveTargetTotal - effectiveAlreadyBilled);
      deltaDeducted = Math.min(prevMetaBalance, needed);
      nextBalance = Math.max(0, prevMetaBalance - deltaDeducted);
      totalSessionCredits = effectiveAlreadyBilled + deltaDeducted;
    } else if (deltaDeducted === 0 && effectiveTargetTotal > effectiveAlreadyBilled) {
      totalSessionCredits = effectiveAlreadyBilled;
    }

    const metaDeltaUsed = Math.max(0, totalSessionCredits - prevMetaBilled);
    const prevAllTime = Math.max(0, Number(pub.creditsUsedAllTime ?? 0) || 0);
    const prevWeek = Math.max(
      0,
      Number(pub.creditsStreamedThisWeek ?? 0) || 0
    );

    if (isFinalize) {
      delete sessionBilledMap[liveId];
    } else {
      sessionBilledMap[liveId] = totalSessionCredits;
      const keys = Object.keys(sessionBilledMap);
      if (keys.length > 8) {
        delete sessionBilledMap[keys[0]];
      }
    }

    const prevCalls = Array.isArray(pub.recentCalls)
      ? (pub.recentCalls as Array<Record<string, unknown>>)
      : [];
    const callEntry = {
      id: liveId,
      durationSeconds: effectiveTargetTotal,
      creditsUsed: totalSessionCredits,
      status: isFinalize ? "ended" : "active",
      startedAt:
        (prevCalls.find((c) => c?.id === liveId)?.startedAt as string) ||
        nowIso,
      endedAt: isFinalize ? nowIso : null,
    };
    const nextCalls = [
      callEntry,
      ...prevCalls.filter((c) => c && c.id !== liveId),
    ].slice(0, 30);

    await clerk.users.updateUserMetadata(ctx.user.clerkUserId, {
      publicMetadata: {
        ...pub,
        creditsBalance: nextBalance,
        creditsUsedAllTime: prevAllTime + metaDeltaUsed,
        creditsStreamedThisWeek: prevWeek + metaDeltaUsed,
        previousStreamCredits: totalSessionCredits,
        previousStreamDurationSec: effectiveTargetTotal,
        previousStreamAt: nowIso,
        recentCalls: nextCalls,
        sessionBilled: sessionBilledMap,
        recordedLiveIds: isFinalize
          ? [...recordedIds.slice(-30), liveId]
          : recordedIds,
      },
    });
  } catch {
    // Non-fatal
  }

  if (isFinalize && isResendConfigured() && ctx.user?.email) {
    if (totalSessionCredits >= 30) {
      void sendGoldstreamEmail({
        to: ctx.user.email,
        template: "session_receipt",
        userId: ctx.profile?.id,
        meta: {
          liveId,
          durationSeconds: durationSec,
          creditsUsed: totalSessionCredits,
        },
      });
    }
    if (!ctx.isAdmin && nextBalance <= 120) {
      void sendGoldstreamEmail({
        to: ctx.user.email,
        template: "low_credits",
        userId: ctx.profile?.id,
        meta: { credits: nextBalance },
      });
    }
  }

  return NextResponse.json({
    recorded: true,
    mode: recordMode,
    creditsUsed: totalSessionCredits,
    deltaDeducted,
    creditBalance: nextBalance,
    balanceFrozen: Boolean(ctx.balanceFrozen),
    exhausted: !ctx.isAdmin && (nextBalance <= 0 || Boolean(ctx.balanceFrozen)),
    telemetry: authoritativeTelemetry,
  });
}
