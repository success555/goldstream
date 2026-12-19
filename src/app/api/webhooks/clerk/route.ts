import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { deactivateObsSessionsForUser } from "@/lib/obs-session-store";

export const dynamic = "force-dynamic";

function verifySvixSignature(
  rawBody: string,
  svixId: string | null,
  svixTimestamp: string | null,
  svixSignature: string | null,
  secret: string
): boolean {
  if (!svixId || !svixTimestamp || !svixSignature || !secret) return false;

  const tsSec = Number(svixTimestamp);
  if (!Number.isFinite(tsSec) || Math.abs(Date.now() / 1000 - tsSec) > 300) {
    return false;
  }

  const secretKeyPart = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const keyBytes = Buffer.from(secretKeyPart, "base64");
  const signedPayload = `${svixId}.${svixTimestamp}.${rawBody}`;
  const expectedBase64 = crypto
    .createHmac("sha256", keyBytes)
    .update(signedPayload, "utf8")
    .digest("base64");

  const signatures = svixSignature
    .split(" ")
    .map((s) => s.trim())
    .filter(Boolean);

  for (const sig of signatures) {
    const [, value] = sig.split(",");
    if (!value) continue;
    const a = Buffer.from(value, "utf8");
    const b = Buffer.from(expectedBase64, "utf8");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

export async function POST(req: NextRequest) {
  const webhookSecret = process.env.CLERK_WEBHOOK_SECRET?.trim() || "";
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "CLERK_WEBHOOK_SECRET is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const svixId = req.headers.get("svix-id");
  const svixTs = req.headers.get("svix-timestamp");
  const svixSig = req.headers.get("svix-signature");

  if (!verifySvixSignature(rawBody, svixId, svixTs, svixSig, webhookSecret)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  let event: { type?: string; data?: { user_id?: string } } = {};
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const eventType = String(event.type || "");
  if (
    ["session.ended", "session.removed", "session.revoked"].includes(eventType)
  ) {
    const clerkUserId = event.data?.user_id;
    if (clerkUserId) {
      const endedObsIds = deactivateObsSessionsForUser(clerkUserId);
      let endedDbSessions = 0;

      if (isSupabaseConfigured()) {
        const supabase = getSupabaseAdmin();
        if (supabase) {
          const { data: profile } = await supabase
            .from("profiles")
            .select("id")
            .eq("clerk_user_id", clerkUserId)
            .maybeSingle();

          if (profile?.id) {
            const { data } = await supabase
              .from("stream_sessions")
              .update({
                status: "ended",
                ended_at: new Date().toISOString(),
              })
              .eq("user_id", profile.id)
              .in("status", ["waiting", "active"])
              .select("id");
            endedDbSessions = data?.length ?? 0;
          }
        }
      }

      return NextResponse.json({
        received: true,
        endedObsIds,
        endedDbSessions,
      });
    }
  }

  return NextResponse.json({ received: true, ignored: eventType });
}
