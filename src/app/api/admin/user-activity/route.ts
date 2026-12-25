import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_RULES,
} from "@/lib/rate-limit";
import { validateIdentifier } from "@/lib/validation";
import {
  getUserAccountHistory,
  type AdminUserActivityResponse,
} from "@/lib/account-activity";

export const dynamic = "force-dynamic";

export type { AdminUserActivityResponse };

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (!ctx.isAdmin) {
    return NextResponse.json(
      { error: "Admin role required to inspect account activity." },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(
    `admin-user-activity:${ctx.user.clerkUserId}:${ip}`,
    RATE_LIMIT_RULES.PUBLIC_API
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Please try again shortly." },
      { status: 429 }
    );
  }

  const rawTargetId = req.nextUrl.searchParams.get("clerkUserId");
  const idCheck = validateIdentifier(
    rawTargetId,
    "clerkUserId",
    /^[a-zA-Z0-9_-]{4,128}$/
  );
  if (!idCheck.ok) {
    return NextResponse.json({ error: idCheck.error }, { status: 400 });
  }

  const { history, adminAccount } = await getUserAccountHistory({
    clerkUserId: idCheck.value,
    includeAdminMetadata: true,
  });

  if (!adminAccount) {
    return NextResponse.json(
      { error: "User account not found." },
      { status: 404 }
    );
  }

  return NextResponse.json(
    {
      ...history,
      account: adminAccount,
    } satisfies AdminUserActivityResponse,
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
