"use client";

import React, { useEffect, useState } from "react";
import {
  Gift,
  Copy,
  Check,
  Lock,
  Unlock,
  Users,
  CheckCircle2,
  Loader2,
  Sparkles,
} from "lucide-react";
import { authFetch } from "@/lib/clerk-client-auth";
import type { UserReferralSummary } from "@/lib/referrals";

interface ReferralPanelProps {
  signedIn: boolean;
}

export function ReferralPanel({ signedIn }: ReferralPanelProps) {
  const [summary, setSummary] = useState<UserReferralSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    if (typeof window !== "undefined") {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!signedIn) {
      setSummary(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    authFetch("/api/referrals", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: UserReferralSummary | null) => {
        if (!cancelled && data) {
          setSummary(data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn]);

  if (!signedIn) return null;

  const shareUrl =
    summary?.referralCode && origin
      ? `${origin}/sign-up?ref=${encodeURIComponent(summary.referralCode)}`
      : "";

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section
      id="referrals"
      className="rounded-2xl border border-amber-500/30 bg-[#111216] p-5 sm:p-6"
    >
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
            <Gift className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-white sm:text-lg">
                Refer Friends &amp; Earn Bonus Credits
              </h2>
              {summary?.config.enabled && (
                <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-300">
                  {summary.config.rewardPercent}% on 1st Paid Plan
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-zinc-400">
              Earn{" "}
              <span className="font-semibold text-amber-300">
                {summary?.config.rewardPercent ?? 10}%
              </span>{" "}
              in bonus credits on your invited friend&apos;s first paid plan subscription.
              {" "}
              <span className="text-zinc-300">
                Referral bonuses unlock for streaming once you have subscribed to any pricing plan.
              </span>
            </p>
          </div>
        </div>

        {summary && !summary.config.enabled && (
          <span className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1 text-xs font-semibold text-zinc-400">
            Program Paused by Admin
          </span>
        )}
      </div>

      {loading && !summary ? (
        <div className="mt-5 flex items-center gap-2 text-xs text-zinc-400">
          <Loader2 className="h-4 w-4 animate-spin text-amber-400" />
          Loading your referral dashboard...
        </div>
      ) : summary ? (
        <div className="mt-5 space-y-4">
          {/* Subscription Eligibility Notice when unsubscribed */}
          {!summary.hasSubscribedHistory && (
            <div
              className={`flex flex-col justify-between gap-2 rounded-xl border p-3.5 text-xs sm:flex-row sm:items-center ${
                summary.lockedReferralCredits > 0
                  ? "border-amber-500/45 bg-amber-500/15 text-amber-200"
                  : "border-white/10 bg-zinc-950/70 text-zinc-300"
              }`}
            >
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div>
                  {summary.lockedReferralCredits > 0 ? (
                    <>
                      <p className="font-semibold text-amber-200">
                        {summary.lockedReferralCredits.toLocaleString()} Referral Bonus Credits Locked
                      </p>
                      <p className="mt-0.5 text-[11px] text-amber-200/85">
                        Your account history shows no plan subscription yet. Subscribe to Standard, Premium, or Ultimate above to unlock and use these referral credits.
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="font-semibold text-white">
                        Plan History Required to Use Referral Bonuses
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        You can share your link right away — referral bonuses earned become spendable as soon as you subscribe to any plan.
                      </p>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Share Link Bar */}
          <div className="flex flex-col gap-2 rounded-xl border border-white/10 bg-zinc-950/80 p-3 sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                Your Personal Referral Link ({summary.referralCode})
              </p>
              <p className="mt-0.5 truncate font-mono text-xs text-amber-300">
                {shareUrl || `?ref=${summary.referralCode}`}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopy()}
              disabled={!shareUrl}
              className="inline-flex min-h-[38px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400 to-amber-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:brightness-105 disabled:opacity-60"
            >
              {copied ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Copied!
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy Link
                </>
              )}
            </button>
          </div>

          {/* Stat Tiles */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-white/10 bg-zinc-950/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Friends Invited</span>
                <Users className="h-3.5 w-3.5 text-sky-400" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-bold text-white">
                {summary.totalInvited}
              </p>
            </div>

            <div className="rounded-xl border border-white/10 bg-zinc-950/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>1st Plan Conversions</span>
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              </div>
              <p className="mt-1.5 font-mono text-xl font-bold text-white">
                {summary.totalConverted}
              </p>
            </div>

            <div className="rounded-xl border border-amber-500/25 bg-zinc-950/70 p-3.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>
                  {summary.lockedReferralCredits > 0 && !summary.hasSubscribedHistory
                    ? "Locked Bonus Credits"
                    : "Usable Bonus Credits"}
                </span>
                {summary.lockedReferralCredits > 0 && !summary.hasSubscribedHistory ? (
                  <Lock className="h-3.5 w-3.5 text-amber-400" />
                ) : (
                  <Unlock className="h-3.5 w-3.5 text-emerald-400" />
                )}
              </div>
              <p className="mt-1.5 font-mono text-xl font-bold text-amber-300">
                {(summary.lockedReferralCredits > 0 && !summary.hasSubscribedHistory
                  ? summary.lockedReferralCredits
                  : summary.usableReferralCredits
                ).toLocaleString()}
              </p>
            </div>
          </div>

          {/* Referral History Table */}
          {summary.referrals.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-white/10 bg-zinc-950/60">
              <div className="border-b border-white/10 px-3.5 py-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Referral Activity
              </div>
              <div className="divide-y divide-white/10">
                {summary.referrals.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-medium text-white">
                        {item.referredEmailMasked}
                      </span>
                      {item.planId && (
                        <span className="ml-2 rounded bg-white/5 px-1.5 py-0.5 text-[10px] capitalize text-zinc-300">
                          {item.planId} ({item.rewardPercent}%)
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      {item.status === "signed_up" ? (
                        <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                          Signed Up • Awaiting 1st Plan
                        </span>
                      ) : item.status === "rewarded" && item.unlocked ? (
                        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          <Sparkles className="h-3 w-3" />+{item.rewardCredits.toLocaleString()} Unlocked
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          <Lock className="h-3 w-3" />+{item.rewardCredits.toLocaleString()} Locked (Subscribe to unlock)
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
