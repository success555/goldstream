import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  getSupabaseAdmin,
  isSupabaseConfigured,
  uploadImageToSupabaseStorage,
} from "@/lib/supabase";
import {
  validateEnum,
  validateIdentifier,
  validateImagePayloadSizeAndMime,
  validateIntegerRange,
  validateSafeText,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!isSupabaseConfigured() || !ctx.profile) {
    return NextResponse.json({ assets: [], supabaseReady: false });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ assets: [], supabaseReady: false });
  }

  const { data, error } = await supabase
    .from("uploaded_assets")
    .select(
      "id, asset_type, storage_bucket, storage_path, mime_type, width, height, size_bytes, created_at"
    )
    .eq("user_id", ctx.profile.id)
    .order("created_at", { ascending: false })
    .limit(12);

  if (error || !data) {
    return NextResponse.json({ assets: [], supabaseReady: false });
  }

  const assets = await Promise.all(
    data.map(async (row) => {
      const { data: signed } = await supabase.storage
        .from(String(row.storage_bucket))
        .createSignedUrl(String(row.storage_path), 3600);
      return {
        id: String(row.id),
        assetType: row.asset_type === "background" ? "background" : "subject",
        signedUrl: signed?.signedUrl ?? null,
        width: row.width,
        height: row.height,
        sizeBytes: row.size_bytes,
        createdAt: String(row.created_at),
      };
    })
  );

  return NextResponse.json({
    assets: assets.filter((a) => Boolean(a.signedUrl)),
    supabaseReady: true,
  });
}

export async function DELETE(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const idCheck = validateIdentifier(req.nextUrl.searchParams.get("id"), "id");
  if (!idCheck.ok) {
    return NextResponse.json({ error: idCheck.error }, { status: 400 });
  }
  if (!isSupabaseConfigured() || !ctx.profile) {
    return NextResponse.json({ deleted: false });
  }
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json({ deleted: false });
  }

  const { data: existing } = await supabase
    .from("uploaded_assets")
    .select("id, user_id, storage_bucket, storage_path")
    .eq("id", idCheck.value)
    .maybeSingle();

  if (!existing || existing.user_id !== ctx.profile.id) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await supabase.storage
    .from(String(existing.storage_bucket))
    .remove([String(existing.storage_path)]);
  await supabase.from("uploaded_assets").delete().eq("id", idCheck.value);
  return NextResponse.json({ deleted: true });
}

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
