import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  claimReferralForNewUser,
  getUserReferralSummary,
  REFERRAL_COOKIE_NAME,
} from "@/lib/referrals";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const rawRefCookie = req.cookies.get(REFERRAL_COOKIE_NAME)?.value;
  let claimedNow = false;
  if (rawRefCookie) {
    const claimRes = await claimReferralForNewUser({
      clerkUserId: ctx.user.clerkUserId,
      email: ctx.user.email,
      profileId: ctx.profile?.id ?? null,
      rawRefCookie,
    });
    claimedNow = claimRes.claimed;
  }

  const summary = await getUserReferralSummary({
    clerkUserId: ctx.user.clerkUserId,
    profileId: ctx.profile?.id ?? null,
  });

  const res = NextResponse.json(summary, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });

  if (rawRefCookie && claimedNow) {
    res.cookies.delete(REFERRAL_COOKIE_NAME);
  }
  return res;
}
