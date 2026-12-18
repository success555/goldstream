import { NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isResendConfigured } from "@/lib/resend";

export async function GET() {
  const ctx = await getGoldstreamSessionContext();

  return NextResponse.json({
    ...ctx,
    supabaseConfigured: isSupabaseConfigured(),
    resendConfigured: isResendConfigured(),
  });
}
