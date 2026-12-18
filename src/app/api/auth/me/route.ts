import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isResendConfigured } from "@/lib/resend";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);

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
