"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  History,
  CreditCard,
  PhoneCall,
  RefreshCw,
  Clock,
  Coins,
  CheckCircle2,
  XCircle,
  Loader2,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import { authFetch } from "@/lib/clerk-client-auth";
import type { UserAccountHistoryResponse } from "@/app/api/account/history/route";

interface AccountHistorySectionProps {
  onOpenStudio?: () => void;
  onOpenPricing?: () => void;
}

function formatDurationMmSs(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function AccountHistorySection({
  onOpenStudio,
  onOpenPricing,
}: AccountHistorySectionProps) {
  const [data, setData] = useState<UserAccountHistoryResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"all" | "calls" | "billing">("all");

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch("/api/account/history", {
        cache: "no-store",
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) {
        setError(json?.error || "Unable to load your history right now.");
      } else {
        setData(json as UserAccountHistoryResponse);
      }
    } catch {
      setError("Network error loading account history.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const showCalls = view === "all" || view === "calls";
  const showBilling = view === "all" || view === "billing";

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <History className="h-5 w-5 text-amber-400" />
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Calls &amp; Billing History
            </h1>
          </div>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            Review every live stream call you have made, credits used, and your plan payments.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-white/10 bg-zinc-950 p-1">
            {(
              [
                { id: "all", label: "All" },
                { id: "calls", label: "Calls" },
                { id: "billing", label: "Billing" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setView(tab.id)}
                className={`min-h-[34px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                  view === tab.id
                    ? "bg-amber-500 text-zinc-950"
                    : "text-zinc-300 hover:text-white"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadHistory()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">Calls Made</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-white">
            {(data?.summary.totalCalls ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">
            Total Stream Time
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-sky-300">
            {formatDurationMmSs(data?.summary.totalCallSeconds ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-amber-500/25 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">
            Credits Used
          </p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-amber-300">
            {(data?.summary.totalCreditsSpentOnCalls ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-500/25 bg-[#111216] p-4">
          <p className="text-[11px] font-medium text-zinc-400">Total Billed</p>
          <p className="mt-1 font-mono text-2xl font-extrabold text-emerald-300">
            ${((data?.summary.totalPaidCents ?? 0) / 100).toFixed(2)}
          </p>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-[#111216] p-10 text-xs text-zinc-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-amber-400" />
          Loading your calls &amp; billing history...
        </div>
      ) : (
        <div
          className={`grid gap-6 ${
            showCalls && showBilling ? "lg:grid-cols-2" : "grid-cols-1"
          }`}
        >
          {/* Call History Card */}
          {showCalls && (
            <section className="min-w-0 space-y-3 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <PhoneCall className="h-4 w-4 text-sky-400" />
                  <h2 className="text-sm font-bold text-white sm:text-base">
                    Call &amp; Stream History
                  </h2>
                </div>
                {onOpenStudio && (
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200"
                  >
                    Open Dashboard
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              {!data || data.calls.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-zinc-950/60 p-6 text-center text-xs text-zinc-400">
                  No completed live stream calls recorded yet.
                </div>
              ) : (
                <div className="max-h-[420px] divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10 bg-zinc-950/60">
                  {data.calls.map((call) => (
                    <div
                      key={call.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-3 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="font-semibold text-white">
                          Live Video Call
                        </p>
                        <p className="text-[11px] text-zinc-400">
                          {new Date(call.startedAt).toLocaleString()}
                        </p>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 font-mono text-[11px] text-zinc-200">
                          <Clock className="h-3 w-3 text-sky-400" />
                          {formatDurationMmSs(call.durationSeconds)}
                        </span>
                        <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-300">
                          <Coins className="h-3 w-3" />
                          {call.creditsUsed.toLocaleString()}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            call.status === "active"
                              ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                              : call.status === "failed"
                              ? "border border-rose-500/40 bg-rose-500/15 text-rose-300"
                              : "border border-white/10 bg-white/5 text-zinc-300"
                          }`}
                        >
                          {call.status === "ended" ? "Completed" : call.status}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Billing & Credit Adjustments Card */}
          {showBilling && (
            <section className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:p-5">
              <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
                <div className="flex items-center gap-2">
                  <CreditCard className="h-4 w-4 text-emerald-400" />
                  <h2 className="text-sm font-bold text-white sm:text-base">
                    Billing &amp; Plan History
                  </h2>
                </div>
                {onOpenPricing && (
                  <button
                    type="button"
                    onClick={onOpenPricing}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200"
                  >
                    View Plans
                    <ArrowRight className="h-3 w-3" />
                  </button>
                )}
              </div>

              {!data || data.billing.length === 0 ? (
                <div className="rounded-xl border border-white/10 bg-zinc-950/60 p-6 text-center text-xs text-zinc-400">
                  No subscription payments recorded yet.
                </div>
              ) : (
                <div className="max-h-[340px] divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10 bg-zinc-950/60">
                  {data.billing.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex flex-col justify-between gap-2 px-3.5 py-3 text-xs sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold capitalize text-white">
                            {tx.planId} Plan
                          </span>
                          <span className="font-mono font-bold text-zinc-200">
                            ${(tx.amountCents / 100).toFixed(2)} {tx.currency}
                          </span>
                          <span className="text-[11px] text-amber-300">
                            +{tx.credits.toLocaleString()} credits
                          </span>
                        </div>
                        <p className="text-[11px] text-zinc-400">
                          {new Date(tx.createdAt).toLocaleString()}
                        </p>
                        {tx.status === "failed" && tx.failureReason && (
                          <p className="text-[11px] text-rose-300">
                            {tx.failureReason}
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
              )}

              {data && data.creditEvents.length > 0 && (
                <div className="space-y-1.5">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    <Sparkles className="h-3 w-3 text-amber-400" />
                    Credit &amp; Referral Adjustments
                  </p>
                  <div className="max-h-48 divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10 bg-zinc-950/60">
                    {data.creditEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[11px]"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-zinc-200">
                            {ev.notes || ev.reason.replace(/_/g, " ")}
                          </span>
                          <p className="text-[10px] text-zinc-500">
                            {new Date(ev.createdAt).toLocaleString()}
                          </p>
                        </div>
                        <span
                          className={`font-mono font-bold ${
                            ev.deltaCredits >= 0
                              ? "text-emerald-300"
                              : "text-rose-300"
                          }`}
                        >
                          {ev.deltaCredits >= 0
                            ? `+${ev.deltaCredits.toLocaleString()}`
                            : ev.deltaCredits.toLocaleString()}{" "}
                          credits
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
