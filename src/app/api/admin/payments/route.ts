import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { getAdminPaymentHistory, type PaymentStatus } from "@/lib/payments";
import { validateSafeText } from "@/lib/validation";

export const dynamic = "force-dynamic";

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
      { error: "Admin role required to inspect payment history." },
      { status: 403 }
    );
  }

  const rawStatus = req.nextUrl.searchParams.get("status")?.trim() || "all";
  const status: "all" | PaymentStatus = ["all", "succeeded", "failed", "pending"].includes(
    rawStatus
  )
    ? (rawStatus as "all" | PaymentStatus)
    : "all";

  const rawSearch = req.nextUrl.searchParams.get("search") || "";
  const searchCheck = validateSafeText(rawSearch, "search", { maxLength: 120 });
  if (!searchCheck.ok) {
    return NextResponse.json({ error: searchCheck.error }, { status: 400 });
  }

  const rawLimit = Number(req.nextUrl.searchParams.get("limit") || "100");
  const limit = Number.isFinite(rawLimit)
    ? Math.min(200, Math.max(1, Math.trunc(rawLimit)))
    : 100;

  const history = await getAdminPaymentHistory({
    status,
    search: searchCheck.value,
    limit,
  });

  return NextResponse.json(history, {
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
