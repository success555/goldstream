import {
  getGoldstreamClerkClient,
  isClerkConfigured,
} from "@/lib/auth";
import {
  getUserPaymentHistory,
  type PaymentStatus,
} from "@/lib/payments";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export interface UserCallHistoryItem {
  id: string;
  durationSeconds: number;
  creditsUsed: number;
  status: "waiting" | "active" | "ended" | "failed";
  model?: string;
  resolution?: string;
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

export interface AdminUserActivityResponse extends UserAccountHistoryResponse {
  account: {
    clerkUserId: string;
    email: string;
    fullName: string | null;
    role: "admin" | "user";
    activePlan: string;
    creditsBalance: number;
    locked: boolean;
    balanceFrozen: boolean;
    createdAt: string | null;
    lastSignInAt: string | null;
    lastActiveAt: string | null;
    referralsCount: number;
  };
}

export async function getUserAccountHistory(params: {
  clerkUserId: string;
  profileId?: string | null;
  fallbackCreditsUsedAllTime?: number;
  includeAdminMetadata?: boolean;
}): Promise<{
  history: UserAccountHistoryResponse;
  adminAccount?: AdminUserActivityResponse["account"];
}> {
  const {
    clerkUserId,
    fallbackCreditsUsedAllTime = 0,
    includeAdminMetadata = false,
  } = params;

  let resolvedProfileId = params.profileId ?? null;
  let profileRow: Record<string, unknown> | null = null;
  const supabase = isSupabaseConfigured() ? getSupabaseAdmin() : null;

  if (supabase && !resolvedProfileId) {
    try {
      const { data } = await supabase
        .from("profiles")
        .select("*")
        .eq("clerk_user_id", clerkUserId)
        .maybeSingle();
      if (data?.id) {
        resolvedProfileId = String(data.id);
        profileRow = data as Record<string, unknown>;
      }
    } catch {
      // Non-fatal fallback
    }
  }

  const paymentHistory = await getUserPaymentHistory({
    clerkUserId,
    profileId: resolvedProfileId,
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
  let referralsCount = 0;

  if (supabase && resolvedProfileId) {
    try {
      const [sessionsRes, ledgerRes, referralsRes] = await Promise.all([
        supabase
          .from("stream_sessions")
          .select(
            "id, status, model, resolution, duration_seconds, credits_used, started_at, ended_at, created_at"
          )
          .eq("user_id", resolvedProfileId)
          .order("created_at", { ascending: false })
          .limit(60),
        supabase
          .from("credit_ledger")
          .select("id, delta_credits, reason, notes, created_at")
          .eq("user_id", resolvedProfileId)
          .neq("reason", "stream_usage")
          .order("created_at", { ascending: false })
          .limit(40),
        includeAdminMetadata
          ? supabase
              .from("referrals")
              .select("id", { count: "exact", head: true })
              .eq("referrer_clerk_user_id", clerkUserId)
          : Promise.resolve({ count: 0, error: null }),
      ]);

      if (!sessionsRes.error && Array.isArray(sessionsRes.data)) {
        callsFromSupabase = true;
        calls = sessionsRes.data.map((row) => ({
          id: String(row.id),
          durationSeconds: Math.max(0, Number(row.duration_seconds ?? 0) || 0),
          creditsUsed: Math.max(0, Number(row.credits_used ?? 0) || 0),
          status: (row.status as UserCallHistoryItem["status"]) || "ended",
          ...(includeAdminMetadata && row.model
            ? { model: String(row.model) }
            : {}),
          ...(includeAdminMetadata && row.resolution
            ? { resolution: String(row.resolution) }
            : {}),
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

      if (!referralsRes.error && typeof referralsRes.count === "number") {
        referralsCount = referralsRes.count;
      }
    } catch {
      // Fall through to Clerk fallback
    }
  }

  let clerkMetaCreditsUsed = 0;
  let adminAccount: AdminUserActivityResponse["account"] | undefined;

  if ((!callsFromSupabase || includeAdminMetadata) && isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const clerkUser = await clerk.users.getUser(clerkUserId);
      const pub = (clerkUser.publicMetadata || {}) as Record<string, unknown>;
      clerkMetaCreditsUsed = Math.max(
        0,
        Number(pub.creditsUsedAllTime ?? 0) || 0
      );

      if (!callsFromSupabase) {
        const rawCalls = Array.isArray(pub.recentCalls)
          ? (pub.recentCalls as Array<Record<string, unknown>>)
          : [];
        calls = rawCalls.map((c, idx) => ({
          id: String(c.id || `call_${idx}`),
          durationSeconds: Math.max(0, Number(c.durationSeconds ?? 0) || 0),
          creditsUsed: Math.max(0, Number(c.creditsUsed ?? 0) || 0),
          status: (c.status as UserCallHistoryItem["status"]) || "ended",
          ...(includeAdminMetadata && typeof c.model === "string"
            ? { model: c.model }
            : {}),
          ...(includeAdminMetadata && typeof c.resolution === "string"
            ? { resolution: c.resolution }
            : {}),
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
      }

      if (includeAdminMetadata) {
        const email =
          clerkUser.emailAddresses?.find(
            (e) => e.id === clerkUser.primaryEmailAddressId
          )?.emailAddress ||
          clerkUser.emailAddresses?.[0]?.emailAddress ||
          "";
        const fullName =
          [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
          clerkUser.username ||
          null;
        adminAccount = {
          clerkUserId,
          email,
          fullName,
          role: pub.role === "admin" ? "admin" : "user",
          activePlan: profileRow
            ? String(profileRow.active_plan ?? pub.activePlan ?? "none")
            : String(pub.activePlan ?? "none"),
          creditsBalance: profileRow
            ? Math.max(0, Number(profileRow.credits_balance ?? 0) || 0)
            : Math.max(0, Number(pub.creditsBalance ?? 0) || 0),
          locked: Boolean(clerkUser.locked || clerkUser.banned),
          balanceFrozen: Boolean(
            profileRow?.balance_frozen === true || pub.balanceFrozen === true
          ),
          createdAt: clerkUser.createdAt
            ? new Date(clerkUser.createdAt).toISOString()
            : null,
          lastSignInAt: clerkUser.lastSignInAt
            ? new Date(clerkUser.lastSignInAt).toISOString()
            : null,
          lastActiveAt: clerkUser.lastActiveAt
            ? new Date(clerkUser.lastActiveAt).toISOString()
            : null,
          referralsCount,
        };
      }
    } catch {
      // Ignore Clerk read failure
    }
  }

  if (includeAdminMetadata && !adminAccount && profileRow) {
    adminAccount = {
      clerkUserId,
      email: String(profileRow.email ?? ""),
      fullName: profileRow.full_name ? String(profileRow.full_name) : null,
      role: profileRow.role === "admin" ? "admin" : "user",
      activePlan: String(profileRow.active_plan ?? "none"),
      creditsBalance: Math.max(
        0,
        Number(profileRow.credits_balance ?? 0) || 0
      ),
      locked: false,
      balanceFrozen: Boolean(profileRow.balance_frozen === true),
      createdAt: profileRow.created_at
        ? String(profileRow.created_at)
        : null,
      lastSignInAt: null,
      lastActiveAt: null,
      referralsCount,
    };
  }

  const totalCallSeconds = calls.reduce((a, c) => a + c.durationSeconds, 0);
  const totalCreditsSpentOnCalls = Math.max(
    calls.reduce((a, c) => a + c.creditsUsed, 0),
    fallbackCreditsUsedAllTime,
    clerkMetaCreditsUsed
  );
  const succeededPayments = billing.filter((b) => b.status === "succeeded");
  const totalPaidCents = succeededPayments.reduce(
    (a, b) => a + b.amountCents,
    0
  );

  return {
    history: {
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
    },
    adminAccount,
  };
}
