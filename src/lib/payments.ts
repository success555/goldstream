import {
  getGoldstreamClerkClient,
  isClerkConfigured,
  isEmailAdmin,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export type PaymentStatus = "pending" | "succeeded" | "failed";

export interface PaymentTransactionRecord {
  id: string;
  userId: string | null;
  clerkUserId: string | null;
  userEmail: string | null;
  planId: string;
  amountCents: number;
  currency: string;
  credits: number;
  status: PaymentStatus;
  eventType: string;
  externalPaymentId: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentHistoryTotals {
  totalCount: number;
  succeededCount: number;
  failedCount: number;
  pendingCount: number;
  grossRevenueCents: number;
}

const MAX_FALLBACK_TRANSACTIONS = 80;

const globalPaymentStore = globalThis as unknown as {
  __goldstreamPaymentFallback?: PaymentTransactionRecord[];
};

function upsertInMemoryFallback(record: PaymentTransactionRecord): void {
  const current = globalPaymentStore.__goldstreamPaymentFallback ?? [];
  const filtered = current.filter((item) => {
    if (record.externalPaymentId && item.externalPaymentId) {
      return item.externalPaymentId !== record.externalPaymentId;
    }
    return item.id !== record.id;
  });
  globalPaymentStore.__goldstreamPaymentFallback = [record, ...filtered].slice(
    0,
    MAX_FALLBACK_TRANSACTIONS
  );
}

async function saveFallbackToClerkAdmin(
  record: PaymentTransactionRecord
): Promise<void> {
  if (!isClerkConfigured()) return;
  try {
    const clerk = getGoldstreamClerkClient();
    const list = await clerk.users.getUserList({ limit: 50 });
    const adminUser = list.data.find((u) => {
      const pub = (u.publicMetadata || {}) as Record<string, unknown>;
      const primaryEmail =
        u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId)
          ?.emailAddress ||
        u.emailAddresses[0]?.emailAddress ||
        "";
      return pub.role === "admin" || isEmailAdmin(primaryEmail);
    });
    if (!adminUser) return;

    const pub = (adminUser.publicMetadata || {}) as Record<string, unknown>;
    const existing = Array.isArray(pub.paymentTransactionsFallback)
      ? (pub.paymentTransactionsFallback as PaymentTransactionRecord[])
      : [];

    const filtered = existing.filter((item) => {
      if (record.externalPaymentId && item.externalPaymentId) {
        return item.externalPaymentId !== record.externalPaymentId;
      }
      return item.id !== record.id;
    });

    const next = [record, ...filtered].slice(0, MAX_FALLBACK_TRANSACTIONS);
    await clerk.users.updateUserMetadata(adminUser.id, {
      publicMetadata: {
        ...pub,
        paymentTransactionsFallback: next,
      },
    });
  } catch {
    // Non-fatal fallback error
  }
}

async function readFallbackFromClerkAdmin(): Promise<PaymentTransactionRecord[]> {
  if (!isClerkConfigured()) {
    return globalPaymentStore.__goldstreamPaymentFallback ?? [];
  }
  try {
    const clerk = getGoldstreamClerkClient();
    const list = await clerk.users.getUserList({ limit: 50 });
    const merged: PaymentTransactionRecord[] = [
      ...(globalPaymentStore.__goldstreamPaymentFallback ?? []),
    ];
    for (const u of list.data) {
      const pub = (u.publicMetadata || {}) as Record<string, unknown>;
      const primaryEmail =
        u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId)
          ?.emailAddress ||
        u.emailAddresses[0]?.emailAddress ||
        "";
      if (pub.role !== "admin" && !isEmailAdmin(primaryEmail)) continue;
      if (Array.isArray(pub.paymentTransactionsFallback)) {
        for (const row of pub.paymentTransactionsFallback as PaymentTransactionRecord[]) {
          if (row && typeof row === "object" && row.id) {
            merged.push(row);
          }
        }
      }
    }

    const deduped = new Map<string, PaymentTransactionRecord>();
    for (const item of merged) {
      const key = item.externalPaymentId || item.id;
      const prev = deduped.get(key);
      if (!prev || (item.updatedAt || "") > (prev.updatedAt || "")) {
        deduped.set(key, item);
      }
    }
    return Array.from(deduped.values()).sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt))
    );
  } catch {
    return globalPaymentStore.__goldstreamPaymentFallback ?? [];
  }
}

export async function recordPaymentTransaction(input: {
  userId?: string | null;
  clerkUserId?: string | null;
  userEmail?: string | null;
  planId: string;
  amountCents: number;
  currency?: string;
  credits: number;
  status: PaymentStatus;
  eventType: string;
  externalPaymentId?: string | null;
  failureReason?: string | null;
}): Promise<{ savedToSupabase: boolean; warning?: string }> {
  const nowIso = new Date().toISOString();
  const cleanExternalId =
    typeof input.externalPaymentId === "string" && input.externalPaymentId.trim()
      ? input.externalPaymentId.trim().slice(0, 160)
      : null;

  const fallbackRecord: PaymentTransactionRecord = {
    id:
      cleanExternalId ||
      `pay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    userId: input.userId ?? null,
    clerkUserId: input.clerkUserId ?? null,
    userEmail: input.userEmail ? String(input.userEmail).slice(0, 180) : null,
    planId: String(input.planId || "standard").slice(0, 40),
    amountCents: Math.max(0, Math.round(Number(input.amountCents) || 0)),
    currency: String(input.currency || "USD").trim().toUpperCase().slice(0, 10),
    credits: Math.max(0, Math.round(Number(input.credits) || 0)),
    status: input.status,
    eventType: String(input.eventType || "payment.event").slice(0, 80),
    externalPaymentId: cleanExternalId,
    failureReason: input.failureReason
      ? String(input.failureReason).trim().slice(0, 400)
      : null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  upsertInMemoryFallback(fallbackRecord);

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        // Resolve missing profile UUID / email by Clerk ID if needed
        let resolvedUserId = input.userId ?? null;
        let resolvedEmail = fallbackRecord.userEmail;
        if ((!resolvedUserId || !resolvedEmail) && input.clerkUserId) {
          const { data: prof } = await supabase
            .from("profiles")
            .select("id, email")
            .eq("clerk_user_id", input.clerkUserId)
            .maybeSingle();
          if (prof) {
            if (!resolvedUserId) resolvedUserId = String(prof.id);
            if (!resolvedEmail && prof.email) resolvedEmail = String(prof.email);
          }
        }

        const rowPayload = {
          user_id: resolvedUserId,
          clerk_user_id: input.clerkUserId ?? null,
          user_email: resolvedEmail,
          plan_id: fallbackRecord.planId,
          amount_cents: fallbackRecord.amountCents,
          currency: fallbackRecord.currency,
          credits: fallbackRecord.credits,
          status: fallbackRecord.status,
          event_type: fallbackRecord.eventType,
          external_payment_id: cleanExternalId,
          failure_reason: fallbackRecord.failureReason,
          updated_at: nowIso,
        };

        if (cleanExternalId) {
          const { error } = await supabase
            .from("payment_transactions")
            .upsert(rowPayload, { onConflict: "external_payment_id" });
          if (!error) {
            return { savedToSupabase: true };
          }
          await saveFallbackToClerkAdmin(fallbackRecord);
          return { savedToSupabase: false, warning: error.message };
        } else {
          const { error } = await supabase
            .from("payment_transactions")
            .insert(rowPayload);
          if (!error) {
            return { savedToSupabase: true };
          }
          await saveFallbackToClerkAdmin(fallbackRecord);
          return { savedToSupabase: false, warning: error.message };
        }
      }
    } catch (err) {
      await saveFallbackToClerkAdmin(fallbackRecord);
      return {
        savedToSupabase: false,
        warning: err instanceof Error ? err.message : "Supabase insert failed.",
      };
    }
  }

  await saveFallbackToClerkAdmin(fallbackRecord);
  return { savedToSupabase: false, warning: "Supabase not configured." };
}

export async function getAdminPaymentHistory(options: {
  status?: "all" | PaymentStatus;
  search?: string;
  limit?: number;
} = {}): Promise<{
  transactions: PaymentTransactionRecord[];
  totals: PaymentHistoryTotals;
  source: "supabase" | "clerk_fallback";
  warning?: string;
}> {
  const statusFilter = options.status ?? "all";
  const search = (options.search ?? "").trim().toLowerCase();
  const limit = Math.min(200, Math.max(1, options.limit ?? 100));

  let allRows: PaymentTransactionRecord[] = [];
  let source: "supabase" | "clerk_fallback" = "clerk_fallback";
  let warning: string | undefined;

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data, error } = await supabase
          .from("payment_transactions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(200);

        if (!error && Array.isArray(data)) {
          source = "supabase";
          allRows = data.map((row) => ({
            id: String(row.id),
            userId: row.user_id ? String(row.user_id) : null,
            clerkUserId: row.clerk_user_id ? String(row.clerk_user_id) : null,
            userEmail: row.user_email ? String(row.user_email) : null,
            planId: String(row.plan_id || "standard"),
            amountCents: Number(row.amount_cents ?? 0) || 0,
            currency: String(row.currency || "USD"),
            credits: Number(row.credits ?? 0) || 0,
            status: (row.status as PaymentStatus) || "pending",
            eventType: String(row.event_type || ""),
            externalPaymentId: row.external_payment_id
              ? String(row.external_payment_id)
              : null,
            failureReason: row.failure_reason
              ? String(row.failure_reason)
              : null,
            createdAt: String(row.created_at),
            updatedAt: String(row.updated_at || row.created_at),
          }));
        } else if (error) {
          warning = error.message;
        }
      }
    } catch (err) {
      warning = err instanceof Error ? err.message : "Failed querying Supabase.";
    }
  }

  if (source !== "supabase") {
    allRows = await readFallbackFromClerkAdmin();
  }

  const totals: PaymentHistoryTotals = {
    totalCount: allRows.length,
    succeededCount: allRows.filter((r) => r.status === "succeeded").length,
    failedCount: allRows.filter((r) => r.status === "failed").length,
    pendingCount: allRows.filter((r) => r.status === "pending").length,
    grossRevenueCents: allRows
      .filter((r) => r.status === "succeeded")
      .reduce((acc, r) => acc + r.amountCents, 0),
  };

  const filtered = allRows
    .filter((r) => {
      if (statusFilter !== "all" && r.status !== statusFilter) return false;
      if (!search) return true;
      return (
        (r.userEmail || "").toLowerCase().includes(search) ||
        (r.clerkUserId || "").toLowerCase().includes(search) ||
        r.planId.toLowerCase().includes(search) ||
        (r.externalPaymentId || "").toLowerCase().includes(search) ||
        (r.failureReason || "").toLowerCase().includes(search)
      );
    })
    .slice(0, limit);

  return {
    transactions: filtered,
    totals,
    source,
    ...(warning ? { warning } : {}),
  };
}

export async function getUserPaymentHistory(options: {
  clerkUserId: string;
  profileId?: string | null;
  limit?: number;
}): Promise<{
  transactions: PaymentTransactionRecord[];
  source: "supabase" | "clerk_fallback";
}> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 50));

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const queries = [
          supabase
            .from("payment_transactions")
            .select("*")
            .eq("clerk_user_id", options.clerkUserId)
            .order("created_at", { ascending: false })
            .limit(limit),
        ];
        if (options.profileId) {
          queries.push(
            supabase
              .from("payment_transactions")
              .select("*")
              .eq("user_id", options.profileId)
              .order("created_at", { ascending: false })
              .limit(limit)
          );
        }

        const results = await Promise.all(queries);
        const anySucceeded = results.some((r) => !r.error && Array.isArray(r.data));

        if (anySucceeded) {
          const deduped = new Map<string, PaymentTransactionRecord>();
          for (const res of results) {
            if (res.error || !Array.isArray(res.data)) continue;
            for (const row of res.data) {
              const rec: PaymentTransactionRecord = {
                id: String(row.id),
                userId: row.user_id ? String(row.user_id) : null,
                clerkUserId: row.clerk_user_id ? String(row.clerk_user_id) : null,
                userEmail: row.user_email ? String(row.user_email) : null,
                planId: String(row.plan_id || "standard"),
                amountCents: Number(row.amount_cents ?? 0) || 0,
                currency: String(row.currency || "USD"),
                credits: Number(row.credits ?? 0) || 0,
                status: (row.status as PaymentStatus) || "pending",
                eventType: String(row.event_type || ""),
                externalPaymentId: row.external_payment_id
                  ? String(row.external_payment_id)
                  : null,
                failureReason: row.failure_reason
                  ? String(row.failure_reason)
                  : null,
                createdAt: String(row.created_at),
                updatedAt: String(row.updated_at || row.created_at),
              };
              deduped.set(rec.externalPaymentId || rec.id, rec);
            }
          }
          const rows = Array.from(deduped.values())
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .slice(0, limit);
          return { transactions: rows, source: "supabase" };
        }
      }
    } catch {
      // Fall back to Clerk fallback cache
    }
  }

  const allFallback = await readFallbackFromClerkAdmin();
  const mine = allFallback
    .filter((item) => item.clerkUserId === options.clerkUserId)
    .slice(0, limit);

  return { transactions: mine, source: "clerk_fallback" };
}
