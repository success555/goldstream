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
import { validateIdentifier } from "@/lib/validation";

export const dynamic = "force-dynamic";

interface LogoutCleanupBody {
  liveIds?: string[];
  revokeAllClerkSessions?: boolean;
}

export async function POST(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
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

  if (body.liveIds !== undefined) {
    if (!Array.isArray(body.liveIds) || body.liveIds.length > 50) {
      return NextResponse.json(
        { error: "liveIds must be an array of at most 50 identifiers." },
        { status: 400 }
      );
    }
    for (const rawId of body.liveIds) {
      const idCheck = validateIdentifier(rawId, "liveId");
      if (!idCheck.ok) continue;
      const liveId = idCheck.value;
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
