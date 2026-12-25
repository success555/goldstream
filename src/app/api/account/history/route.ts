import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  getUserAccountHistory,
  type UserAccountHistoryResponse,
  type UserBillingHistoryItem,
  type UserCallHistoryItem,
  type UserCreditEventItem,
} from "@/lib/account-activity";

export const dynamic = "force-dynamic";

export type {
  UserAccountHistoryResponse,
  UserBillingHistoryItem,
  UserCallHistoryItem,
  UserCreditEventItem,
};

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const { history } = await getUserAccountHistory({
    clerkUserId: ctx.user.clerkUserId,
    profileId: ctx.profile?.id ?? null,
    fallbackCreditsUsedAllTime:
      Number(ctx.fallbackBilling?.creditsUsedAllTime ?? 0) || 0,
  });

  return NextResponse.json(history satisfies UserAccountHistoryResponse, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
