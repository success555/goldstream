import { NextRequest, NextResponse } from "next/server";
import {
  getObsSession,
  setObsSession,
  updateObsSession,
  type ObsSessionState,
} from "@/lib/obs-session-store";

export async function GET(
  _req: NextRequest,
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
  return NextResponse.json(session);
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ liveId: string }> }
) {
  const { liveId } = await context.params;
  try {
    const body = (await req.json()) as Partial<ObsSessionState>;
    const existing = getObsSession(liveId);
    if (!existing) {
      const created = setObsSession({
        liveId,
        active: body.active ?? true,
        demoMode: body.demoMode ?? true,
        model: body.model ?? "vidu-s3",
        outputMode: body.outputMode ?? "subject_and_bg",
        prompt: body.prompt ?? "",
        resolution: body.resolution ?? "720p",
        targetImageDataUri: body.targetImageDataUri ?? null,
        backgroundImageDataUri: body.backgroundImageDataUri ?? null,
        wsUrl: body.wsUrl,
        clientSecret: body.clientSecret,
        rtc: body.rtc,
        obsOfferSdp: body.obsOfferSdp ?? null,
        obsAnswerSdp: body.obsAnswerSdp ?? null,
        obsNeedsOffer: body.obsNeedsOffer ?? false,
        updatedAt: new Date().toISOString(),
      });
      return NextResponse.json(created);
    }

    const updated = updateObsSession(liveId, body);
    return NextResponse.json(updated);
  } catch {
    return NextResponse.json(
      { error: "Invalid OBS session payload" },
      { status: 400 }
    );
  }
}
