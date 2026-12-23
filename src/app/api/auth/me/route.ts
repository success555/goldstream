import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isResendConfigured } from "@/lib/resend";
import {
  claimReferralForNewUser,
  REFERRAL_COOKIE_NAME,
} from "@/lib/referrals";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  const rawRefCookie = req.cookies.get(REFERRAL_COOKIE_NAME)?.value;
  let shouldClearCookie = false;

  if (ctx.signedIn && ctx.user && rawRefCookie) {
    const claimRes = await claimReferralForNewUser({
      clerkUserId: ctx.user.clerkUserId,
      email: ctx.user.email,
      profileId: ctx.profile?.id ?? null,
      rawRefCookie,
    });
    if (
      claimRes.claimed ||
      ["self_referral_blocked", "already_subscribed", "already_claimed"].includes(
        claimRes.reason || ""
      )
    ) {
      shouldClearCookie = true;
    }
  }

  const res = NextResponse.json(
    {
      ...ctx,
      supabaseConfigured: ctx.signedIn ? isSupabaseConfigured() : false,
      resendConfigured: ctx.signedIn ? isResendConfigured() : false,
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );

  if (shouldClearCookie) {
    res.cookies.delete(REFERRAL_COOKIE_NAME);
  }
  return res;
}
