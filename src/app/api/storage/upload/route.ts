import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  isSupabaseConfigured,
  uploadImageToSupabaseStorage,
} from "@/lib/supabase";

interface UploadBody {
  assetType: "subject" | "background";
  dataUri: string;
  fileName: string;
  width?: number;
  height?: number;
}

export async function POST(req: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      stored: false,
      configured: false,
      message: "Supabase not configured yet; using inline Base64 data URI.",
    });
  }

  const ctx = await getGoldstreamSessionContext(req);
  if (ctx.clerkConfigured && (!ctx.signedIn || !ctx.user?.clerkUserId)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: UploadBody;
  try {
    body = (await req.json()) as UploadBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const result = await uploadImageToSupabaseStorage({
    clerkUserId: ctx.user?.clerkUserId ?? "admin_local",
    profileId: ctx.profile?.id,
    assetType: body.assetType === "background" ? "background" : "subject",
    dataUri: body.dataUri,
    fileName: body.fileName || "upload",
    width: body.width,
    height: body.height,
  });

  if (!result.stored) {
    return NextResponse.json(
      { stored: false, error: result.error },
      { status: 400 }
    );
  }

  return NextResponse.json(result);
}
