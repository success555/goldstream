import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  isSupabaseConfigured,
  uploadImageToSupabaseStorage,
} from "@/lib/supabase";
import {
  validateEnum,
  validateImagePayloadSizeAndMime,
  validateIntegerRange,
  validateSafeText,
} from "@/lib/validation";

interface UploadBody {
  assetType?: unknown;
  dataUri?: unknown;
  fileName?: unknown;
  width?: unknown;
  height?: unknown;
}

export async function POST(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: UploadBody;
  try {
    body = (await req.json()) as UploadBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const assetTypeCheck = validateEnum(
    body.assetType ?? "subject",
    "assetType",
    ["subject", "background"] as const
  );
  if (!assetTypeCheck.ok) {
    return NextResponse.json({ stored: false, error: assetTypeCheck.error }, { status: 400 });
  }

  const fileNameCheck = validateSafeText(body.fileName ?? "upload", "fileName", {
    required: true,
    minLength: 1,
    maxLength: 120,
  });
  if (!fileNameCheck.ok) {
    return NextResponse.json({ stored: false, error: fileNameCheck.error }, { status: 400 });
  }

  const dataUriCheck = validateImagePayloadSizeAndMime(body.dataUri, "Image");
  if (!dataUriCheck.ok) {
    return NextResponse.json({ stored: false, error: dataUriCheck.error }, { status: 400 });
  }

  let validatedWidth: number | undefined;
  if (body.width !== undefined && body.width !== null) {
    const wCheck = validateIntegerRange(body.width, "width", 1, 8192);
    if (!wCheck.ok) {
      return NextResponse.json({ stored: false, error: wCheck.error }, { status: 400 });
    }
    validatedWidth = wCheck.value;
  }

  let validatedHeight: number | undefined;
  if (body.height !== undefined && body.height !== null) {
    const hCheck = validateIntegerRange(body.height, "height", 1, 8192);
    if (!hCheck.ok) {
      return NextResponse.json({ stored: false, error: hCheck.error }, { status: 400 });
    }
    validatedHeight = hCheck.value;
  }

  if (!isSupabaseConfigured()) {
    return NextResponse.json({
      stored: false,
      configured: false,
      message: "Supabase not configured yet; using inline Base64 data URI.",
    });
  }

  const result = await uploadImageToSupabaseStorage({
    clerkUserId: ctx.user.clerkUserId,
    profileId: ctx.profile?.id,
    assetType: assetTypeCheck.value,
    dataUri: dataUriCheck.value,
    fileName: fileNameCheck.value,
    width: validatedWidth,
    height: validatedHeight,
  });

  if (!result.stored) {
    return NextResponse.json(
      { stored: false, error: result.error },
      { status: 400 }
    );
  }

  return NextResponse.json(result);
}
