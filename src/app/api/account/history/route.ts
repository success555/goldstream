import { NextRequest, NextResponse } from "next/server";
import {
  getGoldstreamClerkClient,
  getGoldstreamSessionContext,
  isClerkConfigured,
} from "@/lib/auth";
import {
  getUserPaymentHistory,
  type PaymentStatus,
} from "@/lib/payments";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export interface UserCallHistoryItem {
  id: string;
  durationSeconds: number;
  creditsUsed: number;
  status: "waiting" | "active" | "ended" | "failed";
  startedAt: string;
  endedAt: string | null;
}

export interface UserBillingHistoryItem {
  id: string;
  planId: string;
  amountCents: number;
  currency: string;
  credits: number;
  status: PaymentStatus;
  eventType: string;
  failureReason: string | null;
  referenceId: string | null;
  createdAt: string;
}

export interface UserCreditEventItem {
  id: string;
  deltaCredits: number;
  reason: string;
  notes: string | null;
  createdAt: string;
}

export interface UserAccountHistoryResponse {
  calls: UserCallHistoryItem[];
  billing: UserBillingHistoryItem[];
  creditEvents: UserCreditEventItem[];
  summary: {
    totalCalls: number;
    totalCallSeconds: number;
    totalCreditsSpentOnCalls: number;
    totalSucceededPayments: number;
    totalPaidCents: number;
  };
  source: "supabase" | "clerk_fallback";
}

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }

  const paymentHistory = await getUserPaymentHistory({
    clerkUserId: ctx.user.clerkUserId,
    profileId: ctx.profile?.id ?? null,
    limit: 50,
  });

  const billing: UserBillingHistoryItem[] = paymentHistory.transactions.map(
    (tx) => ({
      id: tx.id,
      planId: tx.planId,
      amountCents: tx.amountCents,
      currency: tx.currency,
      credits: tx.credits,
      status: tx.status,
      eventType: tx.eventType,
      failureReason: tx.failureReason,
      referenceId: tx.externalPaymentId,
      createdAt: tx.createdAt,
    })
  );

  let calls: UserCallHistoryItem[] = [];
  let creditEvents: UserCreditEventItem[] = [];
  let callsFromSupabase = false;

  if (isSupabaseConfigured() && ctx.profile?.id) {
    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        const [sessionsRes, ledgerRes] = await Promise.all([
          supabase
            .from("stream_sessions")
            .select(
              "id, status, duration_seconds, credits_used, started_at, ended_at, created_at"
            )
            .eq("user_id", ctx.profile.id)
            .order("created_at", { ascending: false })
            .limit(60),
          supabase
            .from("credit_ledger")
            .select("id, delta_credits, reason, notes, created_at")
            .eq("user_id", ctx.profile.id)
            .neq("reason", "stream_usage")
            .order("created_at", { ascending: false })
            .limit(40),
        ]);

        if (!sessionsRes.error && Array.isArray(sessionsRes.data)) {
          callsFromSupabase = true;
          calls = sessionsRes.data.map((row) => ({
            id: String(row.id),
            durationSeconds: Math.max(0, Number(row.duration_seconds ?? 0) || 0),
            creditsUsed: Math.max(0, Number(row.credits_used ?? 0) || 0),
            status: (row.status as UserCallHistoryItem["status"]) || "ended",
            startedAt: String(row.started_at || row.created_at),
            endedAt: row.ended_at ? String(row.ended_at) : null,
          }));
        }

        if (!ledgerRes.error && Array.isArray(ledgerRes.data)) {
          creditEvents = ledgerRes.data.map((row) => ({
            id: String(row.id),
            deltaCredits: Number(row.delta_credits ?? 0) || 0,
            reason: String(row.reason || "adjustment"),
            notes: row.notes ? String(row.notes) : null,
            createdAt: String(row.created_at),
          }));
        }
      } catch {
        // Fall through to Clerk fallback
      }
    }
  }

  // Merge or fall back to Clerk metadata when Supabase isn't synced yet
  if (!callsFromSupabase && isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const clerkUser = await clerk.users.getUser(ctx.user.clerkUserId);
      const pub = (clerkUser.publicMetadata || {}) as Record<string, unknown>;
      const rawCalls = Array.isArray(pub.recentCalls)
        ? (pub.recentCalls as Array<Record<string, unknown>>)
        : [];
      calls = rawCalls.map((c, idx) => ({
        id: String(c.id || `call_${idx}`),
        durationSeconds: Math.max(0, Number(c.durationSeconds ?? 0) || 0),
        creditsUsed: Math.max(0, Number(c.creditsUsed ?? 0) || 0),
        status: (c.status as UserCallHistoryItem["status"]) || "ended",
        startedAt: String(c.startedAt || new Date().toISOString()),
        endedAt: c.endedAt ? String(c.endedAt) : null,
      }));

      if (
        calls.length === 0 &&
        (Number(pub.previousStreamCredits ?? 0) > 0 ||
          Number(pub.previousStreamDurationSec ?? 0) > 0)
      ) {
        calls.push({
          id: "latest_stream",
          durationSeconds: Math.max(
            0,
            Number(pub.previousStreamDurationSec ?? 0) || 0
          ),
          creditsUsed: Math.max(
            0,
            Number(pub.previousStreamCredits ?? 0) || 0
          ),
          status: "ended",
          startedAt:
            typeof pub.previousStreamAt === "string"
              ? pub.previousStreamAt
              : new Date().toISOString(),
          endedAt:
            typeof pub.previousStreamAt === "string"
              ? pub.previousStreamAt
              : null,
        });
      }
    } catch {
      // Ignore Clerk read failure
    }
  }

  const totalCallSeconds = calls.reduce((a, c) => a + c.durationSeconds, 0);
  const totalCreditsSpentOnCalls = Math.max(
    calls.reduce((a, c) => a + c.creditsUsed, 0),
    Number(ctx.fallbackBilling?.creditsUsedAllTime ?? 0) || 0
  );
  const succeededPayments = billing.filter((b) => b.status === "succeeded");
  const totalPaidCents = succeededPayments.reduce(
    (a, b) => a + b.amountCents,
    0
  );

  return NextResponse.json(
    {
      calls,
      billing,
      creditEvents,
      summary: {
        totalCalls: calls.length,
        totalCallSeconds,
        totalCreditsSpentOnCalls,
        totalSucceededPayments: succeededPayments.length,
        totalPaidCents,
      },
      source: callsFromSupabase ? "supabase" : paymentHistory.source,
    } satisfies UserAccountHistoryResponse,
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
