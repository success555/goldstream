import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  generateObsAccessKey,
  getObsSessionShared,
  setObsSessionShared,
  toPublicObsSession,
  updateObsSessionShared,
  verifyObsAccessKey,
  type ObsSessionState,
} from "@/lib/obs-session-store";
import {
  ALLOWED_MODELS,
  ALLOWED_OUTPUT_MODES,
  ALLOWED_RESOLUTIONS,
  validateEnum,
  validateIdentifier,
  validateSafeText,
} from "@/lib/validation";
import {
  clearFailedAuthAttempts,
  getClientIp,
  isAuthLocked,
  recordFailedAuthAttempt,
} from "@/lib/rate-limit";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ liveId: string }> }
) {
  const { liveId: rawLiveId } = await context.params;
  const liveIdCheck = validateIdentifier(rawLiveId, "liveId");
  if (!liveIdCheck.ok) {
    return NextResponse.json({ error: liveIdCheck.error }, { status: 400 });
  }
  const liveId = liveIdCheck.value;
  const obsLockKey = `obs:${liveId}:${getClientIp(req)}`;
  const lockState = isAuthLocked(obsLockKey);
  if (lockState.locked) {
    return NextResponse.json(
      { error: "Too many failed OBS key attempts. Locked for 1 hour." },
      { status: 429, headers: { "Retry-After": String(lockState.retryAfterSec) } }
    );
  }

  const session = await getObsSessionShared(liveId);
  if (!session) {
    return NextResponse.json(
      { error: "OBS stream session not found", liveId },
      { status: 404 }
    );
  }

  const providedKey = req.nextUrl.searchParams.get("key");
  const keyOk = verifyObsAccessKey(session, providedKey);

  if (keyOk) {
    clearFailedAuthAttempts(obsLockKey);
  } else {
    const ctx = await getGoldstreamSessionContext(req);
    const ownerOk =
      ctx.signedIn &&
      (ctx.isAdmin ||
        (Boolean(session.ownerClerkUserId) &&
          session.ownerClerkUserId === ctx.user?.clerkUserId));
    if (!ownerOk) {
      if (providedKey) {
        const fail = recordFailedAuthAttempt(obsLockKey);
        if (fail.locked) {
          return NextResponse.json(
            { error: "OBS access temporarily locked after 10 failed attempts." },
            { status: 429, headers: { "Retry-After": String(fail.retryAfterSec) } }
          );
        }
      }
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
  const { liveId: rawLiveId } = await context.params;
  const liveIdCheck = validateIdentifier(rawLiveId, "liveId");
  if (!liveIdCheck.ok) {
    return NextResponse.json({ error: liveIdCheck.error }, { status: 400 });
  }
  const liveId = liveIdCheck.value;

  let body: Partial<ObsSessionState> & { obsKey?: string };
  try {
    body = (await req.json()) as Partial<ObsSessionState> & { obsKey?: string };
  } catch {
    return NextResponse.json(
      { error: "Invalid OBS session payload" },
      { status: 400 }
    );
  }

  if (body.model !== undefined) {
    const mRes = validateEnum(body.model, "model", ALLOWED_MODELS);
    if (!mRes.ok) return NextResponse.json({ error: mRes.error }, { status: 400 });
  }
  if (body.outputMode !== undefined) {
    const oRes = validateEnum(body.outputMode, "outputMode", ALLOWED_OUTPUT_MODES);
    if (!oRes.ok) return NextResponse.json({ error: oRes.error }, { status: 400 });
  }
  if (body.resolution !== undefined) {
    const rRes = validateEnum(body.resolution, "resolution", ALLOWED_RESOLUTIONS);
    if (!rRes.ok) return NextResponse.json({ error: rRes.error }, { status: 400 });
  }
  if (body.renderUid !== undefined) {
    const uidRes = validateSafeText(body.renderUid, "renderUid", { maxLength: 64 });
    if (!uidRes.ok) return NextResponse.json({ error: uidRes.error }, { status: 400 });
  }
  if (typeof body.obsOfferSdp === "string") {
    const sdpRes = validateSafeText(body.obsOfferSdp, "obsOfferSdp", { maxLength: 32768 });
    if (!sdpRes.ok || !sdpRes.value.startsWith("v=0")) {
      return NextResponse.json({ error: "Invalid obsOfferSdp payload." }, { status: 400 });
    }
  }
  if (typeof body.obsAnswerSdp === "string") {
    const sdpRes = validateSafeText(body.obsAnswerSdp, "obsAnswerSdp", { maxLength: 32768 });
    if (!sdpRes.ok || !sdpRes.value.startsWith("v=0")) {
      return NextResponse.json({ error: "Invalid obsAnswerSdp payload." }, { status: 400 });
    }
  }

  const existing = await getObsSessionShared(liveId);
  const providedKey =
    req.nextUrl.searchParams.get("key") || body.obsKey || null;
  const keyOk = existing ? verifyObsAccessKey(existing, providedKey) : false;

  const ctx = await getGoldstreamSessionContext(req);
  const isOwnerOrAdmin =
    ctx.signedIn &&
    (ctx.isAdmin ||
      (Boolean(existing?.ownerClerkUserId) &&
        existing?.ownerClerkUserId === ctx.user?.clerkUserId));

  if (!existing) {
    if (!ctx.signedIn || !ctx.user?.clerkUserId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const created = await setObsSessionShared({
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
    const updated = await updateObsSessionShared(liveId, {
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
    const updated = await updateObsSessionShared(liveId, viewerPatch);
    return NextResponse.json(updated ? toPublicObsSession(updated) : {});
  }

  return NextResponse.json({ error: "Forbidden" }, { status: 403 });
}
