"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Users,
  RefreshCw,
  Shield,
  User as UserIcon,
  Coins,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
  Plus,
  Minus,
  Search,
  Copy,
  Check,
  BookOpen,
  Pencil,
  Gift,
  Lock,
  Unlock,
  Save,
  CreditCard,
  XCircle,
  Clock,
  Snowflake,
  Ban,
  Trash2,
  Server,
  Activity,
  PhoneCall,
  X,
} from "lucide-react";
import type { AdminUserItem } from "@/app/api/admin/users/route";
import type { AdminViduCreditsResponse } from "@/app/api/admin/vidu-credits/route";
import type { AdminUserActivityResponse } from "@/app/api/admin/user-activity/route";
import type { AdminReferralAuditRow, ReferralConfig } from "@/lib/referrals";
import type {
  PaymentHistoryTotals,
  PaymentStatus,
  PaymentTransactionRecord,
} from "@/lib/payments";
import { formatCreditDuration } from "@/lib/pricing";
import { authFetch } from "@/lib/clerk-client-auth";

interface UsersSectionProps {
  onPreviewUserView: () => void;
  onEditTutorial?: () => void;
  onCreditsUpdated?: () => void;
  authReady?: boolean;
}

const SUPABASE_GRANT_FIX_SQL = `grant usage on schema public to postgres, anon, authenticated, service_role;
grant all privileges on all tables in schema public to postgres, service_role;
grant all privileges on all sequences in schema public to postgres, service_role;
grant all privileges on all routines in schema public to postgres, service_role;
alter default privileges in schema public grant all on tables to postgres, service_role;

create table if not exists public.pricing_plans (
  id text primary key check (id in ('standard', 'premium', 'ultimate')),
  sort_order integer not null default 0,
  name text not null,
  price_monthly numeric(10, 2) not null,
  credits integer not null,
  popular boolean not null default false,
  tagline text not null,
  features jsonb not null default '[]'::jsonb,
  bachs_product_id text,
  updated_at timestamptz not null default now()
);
alter table public.pricing_plans enable row level security;
drop policy if exists "Anyone can view pricing plans" on public.pricing_plans;
create policy "Anyone can view pricing plans" on public.pricing_plans for select to anon, authenticated using (true);
drop policy if exists "Service role manages pricing plans" on public.pricing_plans;
create policy "Service role manages pricing plans" on public.pricing_plans for all to service_role using (true) with check (true);
grant all privileges on table public.pricing_plans to postgres, service_role;
grant select on table public.pricing_plans to anon, authenticated;

create table if not exists public.site_tutorials (
  id text primary key default 'default',
  content jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.site_tutorials enable row level security;
drop policy if exists "Anyone can view site tutorials" on public.site_tutorials;
create policy "Anyone can view site tutorials" on public.site_tutorials for select to anon, authenticated using (true);
drop policy if exists "Service role manages site tutorials" on public.site_tutorials;
create policy "Service role manages site tutorials" on public.site_tutorials for all to service_role using (true) with check (true);
grant all privileges on table public.site_tutorials to postgres, service_role;
grant select on table public.site_tutorials to anon, authenticated;

create table if not exists public.site_settings (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.site_settings enable row level security;
drop policy if exists "Anyone can view site settings" on public.site_settings;
create policy "Anyone can view site settings" on public.site_settings for select to anon, authenticated using (true);
drop policy if exists "Service role manages site settings" on public.site_settings;
create policy "Service role manages site settings" on public.site_settings for all to service_role using (true) with check (true);
grant all privileges on table public.site_settings to postgres, service_role;
grant select on table public.site_settings to anon, authenticated;

alter table public.profiles
  add column if not exists referral_code text unique,
  add column if not exists referred_by_user_id uuid references public.profiles(id) on delete set null,
  add column if not exists referral_credits_locked integer not null default 0 check (referral_credits_locked >= 0);

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_user_id uuid not null references public.profiles(id) on delete cascade,
  referred_user_id uuid not null unique references public.profiles(id) on delete cascade,
  referral_code text not null,
  status text not null default 'signed_up' check (status in ('signed_up', 'rewarded', 'rejected')),
  plan_id text,
  reward_percent numeric(5, 2) not null default 0,
  reward_credits integer not null default 0,
  unlocked boolean not null default false,
  qualifying_payment_ref text,
  created_at timestamptz not null default now(),
  rewarded_at timestamptz,
  unlocked_at timestamptz
);
alter table public.referrals enable row level security;
drop policy if exists "Users can view own referrals" on public.referrals;
create policy "Users can view own referrals" on public.referrals for select to authenticated using (
  referrer_user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
  or referred_user_id in (select id from public.profiles where clerk_user_id = (auth.jwt() ->> 'sub'))
);
drop policy if exists "Service role manages referrals" on public.referrals;
create policy "Service role manages referrals" on public.referrals for all to service_role using (true) with check (true);
grant all privileges on table public.referrals to postgres, service_role;
grant select on table public.referrals to authenticated;

create table if not exists public.payment_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  clerk_user_id text,
  user_email text,
  plan_id text not null,
  amount_cents integer not null default 0,
  currency text not null default 'USD',
  credits integer not null default 0,
  status text not null check (status in ('pending', 'succeeded', 'failed')),
  event_type text not null,
  external_payment_id text unique,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.payment_transactions enable row level security;
drop policy if exists "Service role manages payment transactions" on public.payment_transactions;
create policy "Service role manages payment transactions" on public.payment_transactions for all to service_role using (true) with check (true);
grant all privileges on table public.payment_transactions to postgres, service_role;
revoke all on table public.payment_transactions from anon, authenticated;

alter table public.profiles
  add column if not exists balance_frozen boolean not null default false;

notify pgrst, 'reload schema';`;

export function UsersSection({
  onPreviewUserView,
  onEditTutorial,
  onCreditsUpdated,
  authReady = true,
}: UsersSectionProps) {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [supabaseWarning, setSupabaseWarning] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [creditAmounts, setCreditAmounts] = useState<Record<string, string>>({});
  const [creditNotes, setCreditNotes] = useState<Record<string, string>>({});
  const [copiedSql, setCopiedSql] = useState(false);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(
    null
  );
  const [userTotals, setUserTotals] = useState({
    totalUsers: 0,
    totalWalletCredits: 0,
    activePlansCount: 0,
    frozenCount: 0,
    blockedCount: 0,
  });
  const [viduWallet, setViduWallet] =
    useState<AdminViduCreditsResponse | null>(null);
  const [viduLoading, setViduLoading] = useState(false);

  const [activityUser, setActivityUser] = useState<AdminUserItem | null>(null);
  const [activityData, setActivityData] =
    useState<AdminUserActivityResponse | null>(null);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityTab, setActivityTab] = useState<
    "all" | "calls" | "billing" | "credits"
  >("all");

  const loadUserActivity = useCallback(async (user: AdminUserItem) => {
    setActivityUser(user);
    setActivityLoading(true);
    setActivityError(null);
    setActivityTab("all");
    try {
      const res = await authFetch(
        `/api/admin/user-activity?clerkUserId=${encodeURIComponent(
          user.clerkUserId
        )}`,
        { cache: "no-store" }
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActivityError(data?.error || "Could not load account activity.");
        setActivityData(null);
        return;
      }
      setActivityData(data as AdminUserActivityResponse);
    } catch {
      setActivityError("Network error loading account activity.");
      setActivityData(null);
    } finally {
      setActivityLoading(false);
    }
  }, []);

  const loadViduWalletAdmin = useCallback(async () => {
    setViduLoading(true);
    try {
      const res = await authFetch("/api/admin/vidu-credits", {
        cache: "no-store",
      });
      if (!res.ok) return;
      const data = (await res.json()) as AdminViduCreditsResponse;
      setViduWallet(data);
    } catch {
      // Ignore Vidu wallet fetch failures
    } finally {
      setViduLoading(false);
    }
  }, []);

  // Admin Referral Program state
  const [refConfig, setRefConfig] = useState<ReferralConfig>({
    enabled: true,
    rewardPercent: 10,
  });
  const [refPercentInput, setRefPercentInput] = useState("10");
  const [refTotals, setRefTotals] = useState({
    totalReferrals: 0,
    convertedReferrals: 0,
    unlockedCredits: 0,
    lockedCredits: 0,
  });
  const [recentReferrals, setRecentReferrals] = useState<AdminReferralAuditRow[]>([]);
  const [savingReferral, setSavingReferral] = useState(false);
  const [referralNotice, setReferralNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Admin Payment History state (Successful & Failed payments — Admin Only)
  const [paymentRows, setPaymentRows] = useState<PaymentTransactionRecord[]>([]);
  const [paymentTotals, setPaymentTotals] = useState<PaymentHistoryTotals>({
    totalCount: 0,
    succeededCount: 0,
    failedCount: 0,
    pendingCount: 0,
    grossRevenueCents: 0,
  });
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    "all" | PaymentStatus
  >("all");
  const [paymentSearch, setPaymentSearch] = useState("");
  const [paymentLoading, setPaymentLoading] = useState(false);
  const [paymentWarning, setPaymentWarning] = useState<string | null>(null);

  const loadPaymentsAdmin = useCallback(
    async (
      statusOverride?: "all" | PaymentStatus,
      searchOverride?: string
    ) => {
      setPaymentLoading(true);
      try {
        const st = statusOverride ?? paymentStatusFilter;
        const q = (searchOverride ?? paymentSearch).trim();
        const params = new URLSearchParams({ status: st, limit: "100" });
        if (q) params.set("search", q);
        const res = await authFetch(`/api/admin/payments?${params.toString()}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          transactions?: PaymentTransactionRecord[];
          totals?: PaymentHistoryTotals;
          warning?: string;
        };
        if (Array.isArray(data.transactions)) {
          setPaymentRows(data.transactions);
        }
        if (data.totals) {
          setPaymentTotals(data.totals);
        }
        setPaymentWarning(data.warning || null);
      } catch {
        // Ignore payment fetch failures
      } finally {
        setPaymentLoading(false);
      }
    },
    [paymentStatusFilter, paymentSearch]
  );

  const loadReferralsAdmin = useCallback(async () => {
    try {
      const res = await authFetch("/api/admin/referrals", { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        config?: ReferralConfig;
        totals?: typeof refTotals;
        recentReferrals?: AdminReferralAuditRow[];
      };
      if (data.config) {
        setRefConfig(data.config);
        setRefPercentInput(String(data.config.rewardPercent));
      }
      if (data.totals) setRefTotals(data.totals);
      if (Array.isArray(data.recentReferrals)) {
        setRecentReferrals(data.recentReferrals);
      }
    } catch {
      // Ignore referral admin fetch errors
    }
  }, []);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Failed to load users");
      } else {
        const list = (data.users || []) as AdminUserItem[];
        setUsers(list);
        setUserTotals(
          data.totals || {
            totalUsers: Number(data.totalUsers ?? list.length) || list.length,
            totalWalletCredits: list.reduce(
              (sum, u) => sum + Math.max(0, Number(u.creditsBalance ?? 0) || 0),
              0
            ),
            activePlansCount: list.filter((u) => u.activePlan !== "none").length,
            frozenCount: list.filter((u) => u.balanceFrozen).length,
            blockedCount: list.filter((u) => u.locked).length,
          }
        );
        setSupabaseWarning(data.supabaseError || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    void loadUsers();
    void loadReferralsAdmin();
    void loadPaymentsAdmin();
    void loadViduWalletAdmin();
  }, [
    loadUsers,
    loadReferralsAdmin,
    loadPaymentsAdmin,
    loadViduWalletAdmin,
    authReady,
  ]);

  const handleSaveReferralSettings = async (nextEnabled?: boolean) => {
    const pct = Number(refPercentInput);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      setReferralNotice({
        type: "error",
        message: "Referral percentage must be between 0 and 100.",
      });
      return;
    }
    setSavingReferral(true);
    setReferralNotice(null);
    try {
      const enabledValue =
        typeof nextEnabled === "boolean" ? nextEnabled : refConfig.enabled;
      const res = await authFetch("/api/admin/referrals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: enabledValue,
          rewardPercent: Math.round(pct * 100) / 100,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.config) {
        setReferralNotice({
          type: "error",
          message: data?.error || "Failed to update referral settings.",
        });
        return;
      }
      setRefConfig(data.config);
      setRefPercentInput(String(data.config.rewardPercent));
      setReferralNotice({
        type: "success",
        message:
          typeof data.warning === "string"
            ? data.warning
            : `Referral reward updated: ${data.config.rewardPercent}% (${
                data.config.enabled ? "Enabled" : "Paused"
              }).`,
      });
    } catch {
      setReferralNotice({
        type: "error",
        message: "Network error saving referral settings.",
      });
    } finally {
      setSavingReferral(false);
    }
  };

  const handleAction = async (
    user: AdminUserItem,
    payload: {
      role?: "admin" | "user";
      lockAction?: "lock" | "unlock";
      freezeAction?: "freeze" | "unfreeze";
      plan?: "standard" | "premium" | "ultimate";
      creditAction?: "fund" | "deduct";
      amount?: number;
      notes?: string;
    }
  ) => {
    setBusyId(user.clerkUserId);
    setActionFeedback(null);
    try {
      const res = await authFetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clerkUserId: user.clerkUserId, ...payload }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setActionFeedback({
          type: "error",
          message: data?.error || "Failed to update user account.",
        });
        return;
      }

      const label = user.email || user.fullName || user.clerkUserId;
      if (payload.creditAction === "fund" && typeof data.creditsBalance === "number") {
        setActionFeedback({
          type: "success",
          message: `Funded +${(payload.amount ?? 0).toLocaleString()} credits to ${label} (New balance: ${data.creditsBalance.toLocaleString()} credits).`,
        });
      } else if (
        payload.creditAction === "deduct" &&
        typeof data.creditsBalance === "number"
      ) {
        setActionFeedback({
          type: "success",
          message: `Deducted -${(payload.amount ?? 0).toLocaleString()} credits from ${label} (New balance: ${data.creditsBalance.toLocaleString()} credits).`,
        });
      } else if (payload.plan) {
        setActionFeedback({
          type: "success",
          message: `Assigned ${payload.plan} plan to ${label}${
            typeof data.creditsBalance === "number"
              ? ` (Balance: ${data.creditsBalance.toLocaleString()} credits)`
              : ""
          }.`,
        });
      } else if (payload.role) {
        setActionFeedback({
          type: "success",
          message: `Updated ${label} role to ${payload.role}.`,
        });
      } else if (payload.freezeAction) {
        setActionFeedback({
          type: "success",
          message:
            payload.freezeAction === "freeze"
              ? `Froze credit balance for ${label}. They cannot spend credits until unfrozen.`
              : `Unfroze credit balance for ${label}.`,
        });
      } else if (payload.lockAction) {
        setActionFeedback({
          type: "success",
          message:
            payload.lockAction === "lock"
              ? `Blocked ${label} and revoked active sessions.`
              : `Unblocked ${label}. They can sign in again.`,
        });
      }

      await loadUsers();
      onCreditsUpdated?.();
    } catch (err) {
      setActionFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Network error",
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (user: AdminUserItem) => {
    setBusyId(user.clerkUserId);
    setActionFeedback(null);
    try {
      const res = await authFetch("/api/admin/users", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clerkUserId: user.clerkUserId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionFeedback({
          type: "error",
          message: data?.error || "Failed to delete user account.",
        });
        return;
      }
      setConfirmDeleteUserId(null);
      const label = user.email || user.fullName || user.clerkUserId;
      setActionFeedback({
        type: "success",
        message: `Deleted user account for ${label}.`,
      });
      await loadUsers();
      onCreditsUpdated?.();
    } catch (err) {
      setActionFeedback({
        type: "error",
        message: err instanceof Error ? err.message : "Network error deleting user.",
      });
    } finally {
      setBusyId(null);
    }
  };

  const getAmountForUser = (clerkUserId: string) => {
    const raw = creditAmounts[clerkUserId] ?? "100";
    const parsed = Math.trunc(Number(raw));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };

  const filteredUsers = users.filter((u) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      u.email.toLowerCase().includes(q) ||
      (u.fullName || "").toLowerCase().includes(q) ||
      u.clerkUserId.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-amber-400" />
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Users &amp; Account Credits
            </h1>
          </div>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            Fund accounts, deduct credits from balances, assign paid plans, or manage admin roles.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {onEditTutorial && (
            <button
              type="button"
              onClick={onEditTutorial}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:border-amber-500/40 hover:bg-zinc-800"
            >
              <BookOpen className="h-4 w-4 text-amber-400" />
              <Pencil className="h-3.5 w-3.5 text-amber-300" />
              Edit Tutorial &amp; OBS Guide
            </button>
          )}

          <button
            type="button"
            onClick={onPreviewUserView}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
          >
            <Eye className="h-4 w-4" />
            Preview User View
          </button>

          <button
            type="button"
            onClick={() => {
              void loadUsers();
              void loadReferralsAdmin();
              void loadPaymentsAdmin();
              void loadViduWalletAdmin();
            }}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Admin Referral Program % Configuration */}
      <div className="space-y-4 rounded-2xl border border-amber-500/25 bg-[#111216] p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <Gift className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white sm:text-base">
                Referral Program &amp; Percentage Settings
              </h2>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Referrer earns this % on a friend&apos;s{" "}
                <strong className="text-zinc-200">1st paid subscription only</strong>.
                Bonus stays locked until the referrer has subscribed to any plan in their history.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={savingReferral}
              onClick={() => void handleSaveReferralSettings(!refConfig.enabled)}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                refConfig.enabled
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-white/10 bg-zinc-900 text-zinc-400"
              }`}
            >
              {refConfig.enabled ? "Program Enabled" : "Program Paused"}
            </button>

            <div className="flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={100}
                step={0.5}
                value={refPercentInput}
                onChange={(e) => setRefPercentInput(e.target.value)}
                aria-label="Referral reward percentage"
                className="w-20 rounded-lg border border-white/15 bg-zinc-950 px-2.5 py-1.5 text-center font-mono text-xs text-white focus:border-amber-500/60 focus:outline-none"
              />
              <span className="text-xs font-bold text-amber-300">%</span>
            </div>

            <button
              type="button"
              disabled={savingReferral}
              onClick={() => void handleSaveReferralSettings()}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 transition hover:brightness-105 disabled:opacity-60"
            >
              {savingReferral ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Save className="h-3.5 w-3.5" />
              )}
              Save Referral %
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-white/10 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">Total Referrals</p>
            <p className="mt-1 font-mono text-base font-bold text-white">
              {refTotals.totalReferrals}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">1st Plan Conversions</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-300">
              {refTotals.convertedReferrals}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">Unlocked Credits</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-300">
              {refTotals.unlockedCredits.toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">Locked Credits</p>
            <p className="mt-1 font-mono text-base font-bold text-amber-300">
              {refTotals.lockedCredits.toLocaleString()}
            </p>
          </div>
        </div>

        {referralNotice && (
          <div
            className={`rounded-xl border px-3 py-2 text-xs ${
              referralNotice.type === "success"
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {referralNotice.message}
          </div>
        )}

        {recentReferrals.length > 0 && (
          <div className="overflow-hidden rounded-xl border border-white/10 bg-zinc-950/60">
            <div className="border-b border-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Recent Referral Events
            </div>
            <div className="max-h-48 divide-y divide-white/10 overflow-y-auto">
              {recentReferrals.map((row) => (
                <div
                  key={row.id}
                  className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-white">
                      {row.referrerEmail}
                    </span>{" "}
                    <span className="text-zinc-500">&rarr;</span>{" "}
                    <span className="text-zinc-300">{row.referredEmailMasked}</span>
                    {row.planId && (
                      <span className="ml-2 rounded bg-white/5 px-1.5 py-0.5 text-[10px] capitalize text-zinc-300">
                        {row.planId} ({row.rewardPercent}%)
                      </span>
                    )}
                  </div>
                  <div>
                    {row.status === "signed_up" ? (
                      <span className="text-zinc-400">Awaiting 1st plan</span>
                    ) : row.unlocked ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                        <Unlock className="h-3 w-3" />+{row.rewardCredits} unlocked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                        <Lock className="h-3 w-3" />+{row.rewardCredits} locked
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Admin-Only Payment History (Successful & Failed Payments) */}
      <div className="space-y-4 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
              <CreditCard className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-white sm:text-base">
                  Payment History (Admin Only)
                </h2>
                <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-300">
                  Bachs.io
                </span>
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Tracks checkout attempts, successful subscriptions, and failed or expired payments.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: "all", label: "All" },
                { id: "succeeded", label: "Succeeded" },
                { id: "failed", label: "Failed" },
                { id: "pending", label: "Pending" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setPaymentStatusFilter(tab.id);
                  void loadPaymentsAdmin(tab.id, paymentSearch);
                }}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                  paymentStatusFilter === tab.id
                    ? "border-amber-500/50 bg-amber-500/20 text-amber-200"
                    : "border-white/10 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-emerald-500/25 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">Successful Payments</p>
            <p className="mt-1 font-mono text-base font-bold text-emerald-300">
              {paymentTotals.succeededCount}
            </p>
          </div>
          <div className="rounded-xl border border-rose-500/25 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">Failed Payments</p>
            <p className="mt-1 font-mono text-base font-bold text-rose-300">
              {paymentTotals.failedCount}
            </p>
          </div>
          <div className="rounded-xl border border-amber-500/25 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">Pending Checkouts</p>
            <p className="mt-1 font-mono text-base font-bold text-amber-300">
              {paymentTotals.pendingCount}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-zinc-950/70 p-3">
            <p className="text-[10px] text-zinc-400">Gross Revenue</p>
            <p className="mt-1 font-mono text-base font-bold text-white">
              ${(paymentTotals.grossRevenueCents / 100).toLocaleString(undefined, {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
            <input
              type="text"
              value={paymentSearch}
              onChange={(e) => setPaymentSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  void loadPaymentsAdmin(paymentStatusFilter, paymentSearch);
                }
              }}
              placeholder="Filter payments by email, plan, failure reason, or ID..."
              className="w-full rounded-xl border border-white/10 bg-zinc-950 py-2 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={paymentLoading}
            onClick={() =>
              void loadPaymentsAdmin(paymentStatusFilter, paymentSearch)
            }
            className="inline-flex min-h-[34px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${paymentLoading ? "animate-spin" : ""}`}
            />
            Refresh Payments
          </button>
        </div>

        {paymentWarning && (
          <p className="text-[11px] text-amber-300/90">
            Showing fallback cache ({paymentWarning}). Run the updated{" "}
            <code>supabase/schema.sql</code> in SQL Editor to persist full Postgres payment history.
          </p>
        )}

        {paymentLoading && paymentRows.length === 0 ? (
          <div className="flex items-center gap-2 py-4 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
            Loading payment history...
          </div>
        ) : paymentRows.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-zinc-950/60 p-4 text-center text-xs text-zinc-400">
            No {paymentStatusFilter === "all" ? "" : `${paymentStatusFilter} `}
            payment transactions recorded yet.
          </div>
        ) : (
          <div className="overflow-hidden rounded-xl border border-white/10 bg-zinc-950/60">
            <div className="max-h-72 divide-y divide-white/10 overflow-y-auto">
              {paymentRows.map((tx) => (
                <div
                  key={tx.id}
                  className="flex flex-col justify-between gap-2 px-3.5 py-2.5 text-xs sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-white">
                        {tx.userEmail || tx.clerkUserId || "Unknown customer"}
                      </span>
                      <span className="rounded bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-amber-200">
                        {tx.planId}
                      </span>
                      <span className="font-mono text-[11px] font-bold text-zinc-200">
                        ${(tx.amountCents / 100).toFixed(2)} {tx.currency}
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        ({tx.credits.toLocaleString()} credits)
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-zinc-400">
                      <span>{new Date(tx.createdAt).toLocaleString()}</span>
                      <span>&bull;</span>
                      <span className="font-mono">{tx.eventType}</span>
                      {tx.externalPaymentId && (
                        <>
                          <span>&bull;</span>
                          <span className="font-mono text-zinc-500">
                            {tx.externalPaymentId}
                          </span>
                        </>
                      )}
                    </div>

                    {tx.status === "failed" && tx.failureReason && (
                      <p className="text-[11px] text-rose-300">
                        Reason: {tx.failureReason}
                      </p>
                    )}
                  </div>

                  <div className="shrink-0">
                    {tx.status === "succeeded" ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Succeeded
                      </span>
                    ) : tx.status === "failed" ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-rose-300">
                        <XCircle className="h-3 w-3" />
                        Failed
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300">
                        <Clock className="h-3 w-3" />
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Total Users, User Wallets & Vidu API Wallet Overview Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-2xl border border-amber-500/30 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">Total Users</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-white">
            {userTotals.totalUsers.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-4">
          <p className="text-[11px] font-medium text-amber-200">
            Total Wallet Credits
          </p>
          <p className="mt-1 flex items-center gap-1.5 font-mono text-2xl font-extrabold text-amber-300">
            <Coins className="h-5 w-5 shrink-0" />
            {userTotals.totalWalletCredits.toLocaleString()}
          </p>
          <p className="mt-0.5 text-[10px] text-amber-200/75">
            ~{Math.round(userTotals.totalWalletCredits / 60).toLocaleString()} mins across all users
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-4">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[11px] font-medium text-emerald-200">
              Vidu API Wallet
            </p>
            <Server className="h-3.5 w-3.5 shrink-0 text-emerald-300" />
          </div>
          {viduLoading && !viduWallet ? (
            <p className="mt-2 flex items-center gap-1.5 text-xs text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-300" />
              Loading...
            </p>
          ) : viduWallet && !viduWallet.configured ? (
            <p className="mt-1.5 text-xs font-semibold text-amber-300">
              API Key Not Set
            </p>
          ) : viduWallet?.error ? (
            <p className="mt-1.5 line-clamp-2 text-[11px] font-medium text-rose-300">
              {viduWallet.error}
            </p>
          ) : (
            <>
              <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300">
                {(viduWallet?.totalCreditRemain ?? 0).toLocaleString()}
              </p>
              <p className="mt-0.5 text-[10px] text-emerald-200/80">
                Slots: {viduWallet?.currentConcurrency ?? 0}/
                {viduWallet?.concurrencyLimit ?? 0}
                {viduWallet?.keys && viduWallet.keys.length > 1
                  ? ` • ${viduWallet.keys.length} keys`
                  : ""}
                {(viduWallet?.packages?.[0]?.validTo &&
                  ` • Exp ${new Date(viduWallet.packages[0].validTo).toLocaleDateString()}`) ||
                  ""}
              </p>
              {viduWallet?.keys && viduWallet.keys.length > 0 && (
                <div className="mt-2 space-y-1 border-t border-emerald-500/20 pt-1.5">
                  {viduWallet.keys.map((k) => (
                    <div
                      key={`${k.index}-${k.maskedPrefix}`}
                      className="flex items-center justify-between gap-1 text-[10px]"
                    >
                      <span className="truncate font-mono text-zinc-300">
                        {k.label}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono font-semibold ${
                          k.status === "active"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : k.status === "standby"
                            ? "bg-sky-500/20 text-sky-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {k.status === "exhausted" || k.status === "error"
                          ? k.status.toUpperCase()
                          : `${k.creditRemain.toLocaleString()} (${k.status})`}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              {viduWallet &&
                viduWallet.totalCreditRemain < userTotals.totalWalletCredits && (
                  <p className="mt-1 text-[10px] font-semibold text-amber-300">
                    Lower than user wallets!
                  </p>
                )}
            </>
          )}
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">
            Active Paid Plans
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300">
            {userTotals.activePlansCount.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-sky-500/25 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">
            Frozen Balances
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-sky-300">
            {userTotals.frozenCount.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-rose-500/25 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">
            Blocked Accounts
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-rose-300">
            {userTotals.blockedCount.toLocaleString()}
          </p>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search user by email, name, or Clerk ID..."
          className="w-full rounded-xl border border-white/10 bg-[#111216] py-2.5 pl-10 pr-4 text-xs text-white placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none sm:text-sm"
        />
      </div>

      {supabaseWarning && (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200 sm:flex-row sm:items-center">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>
              <p className="font-semibold">
                Supabase Permissions Pending (Clerk Fallback Active)
              </p>
              <p className="mt-0.5 text-amber-200/80">
                Fund, Deduct, and Plan assignments work now via Clerk, while Supabase Postgres audit logs need table grants ({supabaseWarning}). Run the latest{" "}
                <code>supabase/schema.sql</code> in Supabase SQL Editor to enable Postgres sync.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(SUPABASE_GRANT_FIX_SQL);
              setCopiedSql(true);
              setTimeout(() => setCopiedSql(false), 2000);
            }}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-400/40 bg-zinc-950/70 px-3 py-2 text-[11px] font-semibold text-amber-300 hover:bg-zinc-900"
          >
            {copiedSql ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Copied GRANT SQL
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy Fix SQL
              </>
            )}
          </button>
        </div>
      )}

      {actionFeedback && (
        <div
          className={`flex items-start gap-2 rounded-2xl border p-4 text-xs ${
            actionFeedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/30 bg-rose-500/10 text-rose-300"
          }`}
        >
          {actionFeedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{actionFeedback.message}</span>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-[#111216] p-12 text-sm text-zinc-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-amber-400" />
          Loading users...
        </div>
      ) : error ? null : filteredUsers.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#111216] p-10 text-center">
          <p className="text-sm font-semibold text-white">No users found</p>
          <p className="mt-1 text-xs text-zinc-400">
            Users will appear here as soon as they sign up with Clerk.
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {filteredUsers.map((u) => {
            const isBusy = busyId === u.clerkUserId;
            const amountValue = creditAmounts[u.clerkUserId] ?? "100";
            const parsedAmount = getAmountForUser(u.clerkUserId);
            const noteValue = creditNotes[u.clerkUserId] ?? "";

            return (
              <div
                key={u.clerkUserId}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#111216] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {u.fullName || u.email || u.clerkUserId}
                      </p>
                      <p className="truncate text-xs text-zinc-400">{u.email}</p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                      {u.balanceFrozen && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-sky-500/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-sky-300">
                          <Snowflake className="h-2.5 w-2.5" />
                          Frozen
                        </span>
                      )}
                      {u.locked && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold uppercase text-rose-300">
                          <Ban className="h-2.5 w-2.5" />
                          Blocked
                        </span>
                      )}
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                          u.role === "admin"
                            ? "border border-amber-500/40 bg-amber-500/15 text-amber-300"
                            : "border border-white/10 bg-white/5 text-zinc-300"
                        }`}
                      >
                        {u.role === "admin" ? (
                          <Shield className="h-2.5 w-2.5" />
                        ) : (
                          <UserIcon className="h-2.5 w-2.5" />
                        )}
                        {u.role}
                      </span>
                    </div>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-zinc-950 p-3 text-xs">
                    <div>
                      <p className="text-[10px] uppercase text-zinc-500">Plan</p>
                      <p className="mt-0.5 font-semibold capitalize text-white">
                        {u.activePlan}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-zinc-500">
                        Credit Balance
                      </p>
                      <p className="mt-0.5 flex items-center gap-1 font-mono font-semibold text-amber-300">
                        <Coins className="h-3 w-3" />
                        {u.creditsBalance.toLocaleString()}
                        <span className="text-[10px] font-normal text-zinc-400">
                          ({formatCreditDuration(u.creditsBalance)})
                        </span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Fund & Deduct Credit Controls */}
                <div className="mt-4 space-y-2.5 border-t border-white/10 pt-3">
                  <div className="rounded-xl border border-white/10 bg-zinc-950/90 p-3">
                    <div className="mb-2 flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-zinc-200">
                        Fund / Deduct Credits
                      </span>
                      <div className="flex gap-1">
                        {[100, 500, 1000].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() =>
                              setCreditAmounts((prev) => ({
                                ...prev,
                                [u.clerkUserId]: String(preset),
                              }))
                            }
                            className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-mono text-zinc-300 hover:border-amber-500/40 hover:text-amber-300"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={amountValue}
                        onChange={(e) =>
                          setCreditAmounts((prev) => ({
                            ...prev,
                            [u.clerkUserId]: e.target.value,
                          }))
                        }
                        placeholder="Amount"
                        className="w-full rounded-lg border border-white/15 bg-[#111216] px-2.5 py-1.5 text-xs font-mono text-white focus:border-amber-400 focus:outline-none"
                      />
                      <input
                        type="text"
                        value={noteValue}
                        onChange={(e) =>
                          setCreditNotes((prev) => ({
                            ...prev,
                            [u.clerkUserId]: e.target.value,
                          }))
                        }
                        placeholder="Note (optional)"
                        className="w-full rounded-lg border border-white/15 bg-[#111216] px-2.5 py-1.5 text-xs text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                      />
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy || parsedAmount <= 0}
                        onClick={() =>
                          handleAction(u, {
                            creditAction: "fund",
                            amount: parsedAmount,
                            notes: noteValue,
                          })
                        }
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1.5 text-xs font-semibold text-emerald-300 transition hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Fund
                      </button>

                      <button
                        type="button"
                        disabled={
                          isBusy || parsedAmount <= 0 || u.creditsBalance <= 0
                        }
                        onClick={() =>
                          handleAction(u, {
                            creditAction: "deduct",
                            amount: parsedAmount,
                            notes: noteValue,
                          })
                        }
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25 disabled:opacity-50"
                      >
                        <Minus className="h-3.5 w-3.5" />
                        Deduct
                      </button>
                    </div>
                  </div>

                  {/* Quick Plan Assignment */}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["standard", "premium", "ultimate"] as const).map(
                      (plan) => (
                        <button
                          key={plan}
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleAction(u, { plan })}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] font-semibold capitalize text-zinc-200 transition hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-50"
                        >
                          + {plan}
                        </button>
                      )
                    )}
                  </div>

                  {/* Role Toggle & Account Activity (Admin Only) */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(u, {
                          role: u.role === "admin" ? "user" : "admin",
                        })
                      }
                      className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {u.role === "admin" ? "Set as User" : "Make Admin"}
                    </button>

                    <button
                      type="button"
                      onClick={() => void loadUserActivity(u)}
                      className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 transition hover:bg-amber-500/20"
                    >
                      <Activity className="h-3.5 w-3.5" />
                      View Activity
                    </button>
                  </div>

                  {/* Freeze Balance & Block Account Controls */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(u, {
                          freezeAction: u.balanceFrozen ? "unfreeze" : "freeze",
                        })
                      }
                      className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
                        u.balanceFrozen
                          ? "border-sky-400/50 bg-sky-500/20 text-sky-200 hover:bg-sky-500/30"
                          : "border-white/10 bg-zinc-900 text-zinc-300 hover:border-sky-500/40 hover:text-sky-300"
                      }`}
                    >
                      <Snowflake className="h-3 w-3" />
                      {u.balanceFrozen ? "Unfreeze Bal" : "Freeze Bal"}
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(u, {
                          lockAction: u.locked ? "unlock" : "lock",
                        })
                      }
                      className={`inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
                        u.locked
                          ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                          : "border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                      }`}
                    >
                      <Ban className="h-3 w-3" />
                      {u.locked ? "Unblock" : "Block User"}
                    </button>
                  </div>

                  {/* Delete Account (2-step Confirmation) */}
                  {confirmDeleteUserId === u.clerkUserId ? (
                    <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2">
                      <p className="text-[10px] font-medium text-rose-200">
                        Permanently delete this user?
                      </p>
                      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDeleteUser(u)}
                          className="rounded-md bg-rose-600 px-2 py-1 text-[11px] font-bold text-white transition hover:bg-rose-500 disabled:opacity-50"
                        >
                          {isBusy ? "Deleting..." : "Confirm Delete"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteUserId(null)}
                          className="rounded-md border border-white/15 bg-zinc-900 px-2 py-1 text-[11px] font-medium text-zinc-300 hover:bg-zinc-800"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => setConfirmDeleteUserId(u.clerkUserId)}
                      className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/5 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 transition hover:border-rose-500/50 hover:bg-rose-500/15 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Delete Account
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Admin-Only Account Activity Modal */}
      {activityUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setActivityUser(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-amber-500/30 bg-[#111216] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 border-b border-white/10 p-4 sm:p-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Activity className="h-4 w-4 shrink-0 text-amber-400" />
                  <h2 className="truncate text-base font-bold text-white sm:text-lg">
                    Account Activity:{" "}
                    {activityUser.fullName ||
                      activityUser.email ||
                      activityUser.clerkUserId}
                  </h2>
                  <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                    Admin Only
                  </span>
                </div>
                <p className="mt-0.5 truncate text-xs text-zinc-400">
                  {activityUser.email || activityUser.clerkUserId}
                  {activityData?.account?.lastSignInAt
                    ? ` • Last sign-in ${new Date(
                        activityData.account.lastSignInAt
                      ).toLocaleString()}`
                    : ""}
                  {activityData?.account?.lastActiveAt
                    ? ` • Last active ${new Date(
                        activityData.account.lastActiveAt
                      ).toLocaleString()}`
                    : ""}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={activityLoading}
                  onClick={() => void loadUserActivity(activityUser)}
                  className="inline-flex h-8 items-center gap-1 rounded-lg border border-white/15 bg-zinc-900 px-2.5 text-[11px] font-semibold text-zinc-200 transition hover:bg-zinc-800 disabled:opacity-60"
                >
                  <RefreshCw
                    className={`h-3 w-3 ${activityLoading ? "animate-spin" : ""}`}
                  />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => setActivityUser(null)}
                  aria-label="Close activity modal"
                  className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/15 bg-zinc-900 text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {activityLoading && !activityData ? (
                <div className="flex items-center justify-center py-12 text-xs text-zinc-400">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin text-amber-400" />
                  Loading account activities...
                </div>
              ) : activityError ? (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{activityError}</span>
                </div>
              ) : activityData ? (
                <>
                  {/* Account Metadata + Summary Strip */}
                  <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                    <div className="rounded-xl border border-white/10 bg-zinc-950/80 p-3">
                      <p className="text-[10px] text-zinc-400">Calls Made</p>
                      <p className="mt-1 font-mono text-base font-bold text-white">
                        {activityData.summary.totalCalls}
                      </p>
                      <p className="mt-0.5 font-mono text-[10px] text-zinc-400">
                        {formatCreditDuration(activityData.summary.totalCallSeconds)}
                      </p>
                    </div>
                    <div className="rounded-xl border border-amber-500/25 bg-zinc-950/80 p-3">
                      <p className="text-[10px] text-zinc-400">
                        Credits Used
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-amber-300">
                        {activityData.summary.totalCreditsSpentOnCalls.toLocaleString()}
                      </p>
                      <p className="mt-0.5 text-[10px] text-zinc-400">
                        Bal: {activityData.account.creditsBalance.toLocaleString()}
                      </p>
                    </div>
                    <div className="rounded-xl border border-emerald-500/25 bg-zinc-950/80 p-3">
                      <p className="text-[10px] text-zinc-400">
                        Total Paid ({activityData.summary.totalSucceededPayments})
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-emerald-300">
                        $
                        {(activityData.summary.totalPaidCents / 100).toLocaleString(
                          undefined,
                          { minimumFractionDigits: 2, maximumFractionDigits: 2 }
                        )}
                      </p>
                      <p className="mt-0.5 text-[10px] capitalize text-zinc-400">
                        Plan: {activityData.account.activePlan}
                      </p>
                    </div>
                    <div className="rounded-xl border border-sky-500/25 bg-zinc-950/80 p-3">
                      <p className="text-[10px] text-zinc-400">
                        Credit Events &amp; Refs
                      </p>
                      <p className="mt-1 font-mono text-base font-bold text-sky-300">
                        {activityData.creditEvents.length}
                      </p>
                      <p className="mt-0.5 text-[10px] text-zinc-400">
                        Referrals: {activityData.account.referralsCount}
                      </p>
                    </div>
                  </div>

                  {/* Filter Tabs */}
                  <div className="flex flex-wrap gap-1.5">
                    {(
                      [
                        {
                          id: "all",
                          label: `All Activity (${
                            activityData.calls.length +
                            activityData.billing.length +
                            activityData.creditEvents.length
                          })`,
                        },
                        {
                          id: "calls",
                          label: `Calls (${activityData.calls.length})`,
                        },
                        {
                          id: "billing",
                          label: `Payments (${activityData.billing.length})`,
                        },
                        {
                          id: "credits",
                          label: `Credit Changes (${activityData.creditEvents.length})`,
                        },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActivityTab(tab.id)}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                          activityTab === tab.id
                            ? "border-amber-500/50 bg-amber-500/20 text-amber-200"
                            : "border-white/10 bg-zinc-900 text-zinc-400 hover:text-zinc-200"
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {/* Activity Lists */}
                  <div className="space-y-4">
                    {(activityTab === "all" || activityTab === "calls") && (
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                          <PhoneCall className="h-3.5 w-3.5 text-amber-400" />
                          Live Calls &amp; Streams ({activityData.calls.length})
                        </h3>
                        {activityData.calls.length === 0 ? (
                          <p className="rounded-xl border border-white/10 bg-zinc-950/60 p-3 text-xs text-zinc-500">
                            No live calls recorded for this account yet.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {activityData.calls.map((c) => (
                              <div
                                key={c.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                        c.status === "active"
                                          ? "bg-emerald-500/20 text-emerald-300"
                                          : c.status === "failed"
                                          ? "bg-rose-500/20 text-rose-300"
                                          : "bg-white/10 text-zinc-300"
                                      }`}
                                    >
                                      {c.status}
                                    </span>
                                    <span className="font-mono font-semibold text-white">
                                      {formatCreditDuration(c.durationSeconds)}
                                    </span>
                                    {(c.model || c.resolution) && (
                                      <span className="font-mono text-[10px] text-zinc-400">
                                        {c.model || "vidu-s3"}
                                        {c.resolution ? ` • ${c.resolution}` : ""}
                                      </span>
                                    )}
                                  </div>
                                  <p className="mt-0.5 text-[10px] text-zinc-500">
                                    {new Date(c.startedAt).toLocaleString()}
                                    {c.endedAt
                                      ? ` → ${new Date(c.endedAt).toLocaleTimeString()}`
                                      : ""}
                                  </p>
                                </div>
                                <span className="font-mono text-xs font-semibold text-amber-300">
                                  -{c.creditsUsed.toLocaleString()} credits
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {(activityTab === "all" || activityTab === "billing") && (
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                          <CreditCard className="h-3.5 w-3.5 text-emerald-400" />
                          Payments &amp; Subscriptions ({activityData.billing.length})
                        </h3>
                        {activityData.billing.length === 0 ? (
                          <p className="rounded-xl border border-white/10 bg-zinc-950/60 p-3 text-xs text-zinc-500">
                            No payment attempts or subscriptions for this account.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {activityData.billing.map((b) => (
                              <div
                                key={b.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span
                                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                        b.status === "succeeded"
                                          ? "bg-emerald-500/20 text-emerald-300"
                                          : b.status === "failed"
                                          ? "bg-rose-500/20 text-rose-300"
                                          : "bg-amber-500/20 text-amber-300"
                                      }`}
                                    >
                                      {b.status}
                                    </span>
                                    <span className="font-semibold capitalize text-white">
                                      {b.planId} Plan
                                    </span>
                                    <span className="font-mono text-emerald-300">
                                      +$
                                      {(b.amountCents / 100).toLocaleString(undefined, {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })}
                                    </span>
                                  </div>
                                  <p className="mt-0.5 text-[10px] text-zinc-500">
                                    {new Date(b.createdAt).toLocaleString()}
                                    {b.failureReason ? ` • ${b.failureReason}` : ""}
                                  </p>
                                </div>
                                <span className="font-mono text-xs font-semibold text-amber-300">
                                  +{b.credits.toLocaleString()} credits
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {(activityTab === "all" || activityTab === "credits") && (
                      <div className="space-y-2">
                        <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
                          <Coins className="h-3.5 w-3.5 text-sky-400" />
                          Admin Funds, Deductions &amp; Rewards (
                          {activityData.creditEvents.length})
                        </h3>
                        {activityData.creditEvents.length === 0 ? (
                          <p className="rounded-xl border border-white/10 bg-zinc-950/60 p-3 text-xs text-zinc-500">
                            No manual credit adjustments or referral bonuses recorded.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {activityData.creditEvents.map((ev) => (
                              <div
                                key={ev.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <p className="font-medium capitalize text-white">
                                    {ev.reason.replace(/_/g, " ")}
                                  </p>
                                  <p className="mt-0.5 text-[10px] text-zinc-500">
                                    {new Date(ev.createdAt).toLocaleString()}
                                    {ev.notes ? ` • ${ev.notes}` : ""}
                                  </p>
                                </div>
                                <span
                                  className={`font-mono text-xs font-bold ${
                                    ev.deltaCredits >= 0
                                      ? "text-emerald-300"
                                      : "text-rose-300"
                                  }`}
                                >
                                  {ev.deltaCredits >= 0 ? "+" : ""}
                                  {ev.deltaCredits.toLocaleString()} credits
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
