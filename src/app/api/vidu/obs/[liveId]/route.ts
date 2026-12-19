import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext, isClerkConfigured } from "@/lib/auth";
import {
  generateObsAccessKey,
  getObsSession,
  setObsSession,
  toPublicObsSession,
  updateObsSession,
  verifyObsAccessKey,
  type ObsSessionState,
} from "@/lib/obs-session-store";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ liveId: string }> }
) {
  const { liveId } = await context.params;
  const session = getObsSession(liveId);
  if (!session) {
    return NextResponse.json(
      { error: "OBS stream session not found", liveId },
      { status: 404 }
    );
  }

  const providedKey = req.nextUrl.searchParams.get("key");
  const keyOk = verifyObsAccessKey(session, providedKey);

  if (!keyOk) {
    const ctx = await getGoldstreamSessionContext(req);
    const ownerOk =
      ctx.signedIn &&
      (ctx.isAdmin ||
        (Boolean(session.ownerClerkUserId) &&
          session.ownerClerkUserId === ctx.user?.clerkUserId));
    if (!ownerOk) {
      return NextResponse.json(
        { error: "Unauthorized OBS stream access" },
        { status: 403 }
      );
    }
  }

  return NextResponse.json(toPublicObsSession(session), {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ liveId: string }> }
) {
  const { liveId } = await context.params;
  let body: Partial<ObsSessionState> & { obsKey?: string };
  try {
    body = (await req.json()) as Partial<ObsSessionState> & { obsKey?: string };
  } catch {
    return NextResponse.json(
      { error: "Invalid OBS session payload" },
      { status: 400 }
    );
  }

  const existing = getObsSession(liveId);
  const providedKey =
    req.nextUrl.searchParams.get("key") || body.obsKey || null;
  const keyOk = existing ? verifyObsAccessKey(existing, providedKey) : false;

  const ctx = await getGoldstreamSessionContext(req);
  const isOwnerOrAdmin =
    (!isClerkConfigured() && ctx.signedIn) ||
    (ctx.signedIn &&
      (ctx.isAdmin ||
        !existing?.ownerClerkUserId ||
        existing.ownerClerkUserId === ctx.user?.clerkUserId));

  if (!existing) {
    if (!ctx.signedIn && isClerkConfigured()) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const created = setObsSession({
      liveId,
      active: body.active ?? true,
      demoMode: body.demoMode ?? true,
      model: body.model ?? "vidu-s3",
      outputMode: body.outputMode ?? "subject_and_bg",
      resolution: body.resolution ?? "1080p",
      renderUid: body.renderUid,
      obsOfferSdp: body.obsOfferSdp ?? null,
      obsAnswerSdp: body.obsAnswerSdp ?? null,
      obsNeedsOffer: body.obsNeedsOffer ?? false,
      ownerClerkUserId: ctx.user?.clerkUserId,
      obsAccessKey: generateObsAccessKey(),
      updatedAt: new Date().toISOString(),
    });
    return NextResponse.json({
      ...toPublicObsSession(created),
      obsAccessKey: created.obsAccessKey,
    });
  }

  if (isOwnerOrAdmin) {
    // Strip sensitive fields even if caller sends them
    const updated = updateObsSession(liveId, {
      active: body.active,
      demoMode: body.demoMode,
      model: body.model,
      outputMode: body.outputMode,
      resolution: body.resolution,
      renderUid: body.renderUid,
      obsOfferSdp: body.obsOfferSdp,
      obsAnswerSdp: body.obsAnswerSdp,
      obsNeedsOffer: body.obsNeedsOffer,
    });
    return NextResponse.json({
      ...(updated ? toPublicObsSession(updated) : {}),
      obsAccessKey: existing.obsAccessKey,
    });
  }

  // OBS Browser Source receiver authenticated solely with ?key=<obsAccessKey>
  // may only request an offer or post its WebRTC SDP answer.
  if (keyOk) {
    const viewerPatch: Partial<ObsSessionState> = {};
    if (typeof body.obsNeedsOffer === "boolean") {
      viewerPatch.obsNeedsOffer = body.obsNeedsOffer;
    }
    if (typeof body.obsAnswerSdp === "string") {
      viewerPatch.obsAnswerSdp = body.obsAnswerSdp;
    }
    const updated = updateObsSession(liveId, viewerPatch);
    return NextResponse.json(updated ? toPublicObsSession(updated) : {});
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}
