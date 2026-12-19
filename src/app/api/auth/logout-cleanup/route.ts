import { NextRequest, NextResponse } from "next/server";
import {
  getGoldstreamClerkClient,
  getGoldstreamSessionContext,
  isClerkConfigured,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import {
  deactivateObsSessionsForUser,
  getObsSession,
  updateObsSession,
} from "@/lib/obs-session-store";

export const dynamic = "force-dynamic";

interface LogoutCleanupBody {
  liveIds?: string[];
  revokeAllClerkSessions?: boolean;
}

export async function POST(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (isClerkConfigured() && (!ctx.signedIn || !ctx.user?.clerkUserId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: LogoutCleanupBody = {};
  try {
    body = (await req.json()) as LogoutCleanupBody;
  } catch {
    body = {};
  }

  const endedObsIds = new Set<string>();
  if (ctx.user?.clerkUserId) {
    for (const id of deactivateObsSessionsForUser(ctx.user.clerkUserId)) {
      endedObsIds.add(id);
    }
  }

  if (Array.isArray(body.liveIds)) {
    for (const rawId of body.liveIds) {
      const liveId = typeof rawId === "string" ? rawId.trim() : "";
      if (!liveId) continue;
      const existing = getObsSession(liveId);
      if (!existing) continue;
      const canStop =
        ctx.isAdmin ||
        (Boolean(existing.ownerClerkUserId) &&
          existing.ownerClerkUserId === ctx.user?.clerkUserId);
      if (!canStop) continue;
      const updated = updateObsSession(liveId, {
        active: false,
        obsOfferSdp: null,
        obsAnswerSdp: null,
        obsNeedsOffer: false,
      });
      if (updated) {
        endedObsIds.add(liveId);
      }
    }
  }

  let endedDbSessions = 0;
  let revokedClerkSessions = 0;

  if (ctx.signedIn && ctx.user?.clerkUserId) {
    if (isSupabaseConfigured() && ctx.profile) {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const nowIso = new Date().toISOString();
        const { data } = await supabase
          .from("stream_sessions")
          .update({ status: "ended", ended_at: nowIso })
          .eq("user_id", ctx.profile.id)
          .in("status", ["waiting", "active"])
          .select("id");
        endedDbSessions = data?.length ?? 0;
      }
    }

    if (body.revokeAllClerkSessions && isClerkConfigured()) {
      try {
        const clerk = getGoldstreamClerkClient();
        const sessionsRes = await clerk.sessions.getSessionList({
          userId: ctx.user.clerkUserId,
          status: "active",
          limit: 50,
        });
        await Promise.all(
          sessionsRes.data.map(async (s) => {
            try {
              await clerk.sessions.revokeSession(s.id);
              revokedClerkSessions += 1;
            } catch {
              // Session may already be expired/revoked
            }
          })
        );
      } catch {
        // Non-fatal
      }
    }
  }

  return NextResponse.json({
    ok: true,
    endedObsIds: [...endedObsIds],
    endedDbSessions,
    revokedClerkSessions,
  });
}
