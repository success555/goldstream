import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceKey) return null;

  return createClient(url, serviceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export interface ProfileRecord {
  id: string;
  clerk_user_id: string;
  email: string;
  full_name: string | null;
  role: "user" | "admin";
  active_plan: "none" | "standard" | "premium" | "ultimate";
  credits_balance: number;
  monthly_credit_allowance: number;
}

export async function syncProfileToSupabase(params: {
  clerkUserId: string;
  email: string;
  fullName?: string | null;
  avatarUrl?: string | null;
  role: "user" | "admin";
}): Promise<{ profile: ProfileRecord | null; isNewUser: boolean }> {
  const supabase = getSupabaseAdmin();
  if (!supabase) return { profile: null, isNewUser: false };

  const { data: existing } = await supabase
    .from("profiles")
    .select("*")
    .eq("clerk_user_id", params.clerkUserId)
    .maybeSingle();

  if (existing) {
    const { data: updated } = await supabase
      .from("profiles")
      .update({
        email: params.email,
        full_name: params.fullName ?? existing.full_name,
        avatar_url: params.avatarUrl ?? existing.avatar_url,
        role: params.role,
      })
      .eq("id", existing.id)
      .select("*")
      .single();
    return {
      profile: (updated as ProfileRecord) ?? (existing as ProfileRecord),
      isNewUser: false,
    };
  }

  const { data: created } = await supabase
    .from("profiles")
    .insert({
      clerk_user_id: params.clerkUserId,
      email: params.email,
      full_name: params.fullName ?? null,
      avatar_url: params.avatarUrl ?? null,
      role: params.role,
      active_plan: "none",
      credits_balance: 0,
    })
    .select("*")
    .single();

  return {
    profile: (created as ProfileRecord) ?? null,
    isNewUser: Boolean(created),
  };
}

export async function uploadImageToSupabaseStorage(params: {
  clerkUserId: string;
  profileId?: string;
  assetType: "subject" | "background";
  dataUri: string;
  fileName: string;
  width?: number;
  height?: number;
}): Promise<{
  stored: boolean;
  bucket?: string;
  path?: string;
  signedUrl?: string;
  error?: string;
}> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { stored: false, error: "Supabase not configured" };
  }

  const match = params.dataUri.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) {
    return { stored: false, error: "Invalid base64 image data URI" };
  }

  const mimeType = match[1];
  const buffer = Buffer.from(match[2], "base64");
  const ext = mimeType.includes("png")
    ? "png"
    : mimeType.includes("webp")
    ? "webp"
    : "jpg";
  const bucket =
    params.assetType === "background"
      ? "goldstream-backgrounds"
      : "goldstream-subjects";
  const safeBase = params.fileName.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 40);
  const storagePath = `${params.clerkUserId}/${Date.now()}_${safeBase}.${ext}`;

  const { error: uploadError } = await supabase.storage
    .from(bucket)
    .upload(storagePath, buffer, {
      contentType: mimeType,
      upsert: false,
    });

  if (uploadError) {
    return { stored: false, error: uploadError.message };
  }

  const { data: signedData } = await supabase.storage
    .from(bucket)
    .createSignedUrl(storagePath, 3600);

  if (params.profileId) {
    await supabase.from("uploaded_assets").insert({
      user_id: params.profileId,
      asset_type: params.assetType,
      storage_bucket: bucket,
      storage_path: storagePath,
      public_url: signedData?.signedUrl ?? null,
      mime_type: mimeType,
      width: params.width ?? null,
      height: params.height ?? null,
      size_bytes: buffer.length,
    });
  }

  return {
    stored: true,
    bucket,
    path: storagePath,
    signedUrl: signedData?.signedUrl,
  };
}
