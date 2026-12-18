import { NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isResendConfigured } from "@/lib/resend";

export const dynamic = "force-dynamic";

export async function GET() {
  const ctx = await getGoldstreamSessionContext();

  return NextResponse.json(
    {
      ...ctx,
      supabaseConfigured: isSupabaseConfigured(),
      resendConfigured: isResendConfigured(),
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
