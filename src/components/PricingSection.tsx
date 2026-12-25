"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Sparkles,
  ArrowRight,
  Clock,
  Shield,
  Pencil,
  Save,
  RotateCcw,
  Loader2,
  AlertCircle,
  CheckCircle2,
  CreditCard,
} from "lucide-react";
import {
  DEFAULT_GOLDSTREAM_TIERS,
  formatCreditDuration,
  type PlanId,
  type PricingTier,
} from "@/lib/pricing";
import { authFetch } from "@/lib/clerk-client-auth";
import { ReferralPanel } from "@/components/ReferralPanel";
import type { AppTab } from "./Navbar";

export type { PricingTier };
export const GOLDSTREAM_TIERS: PricingTier[] = DEFAULT_GOLDSTREAM_TIERS;

interface PricingSectionProps {
  onNavigate: (tab: AppTab) => void;
  isAdmin?: boolean;
  signedIn?: boolean;
}

export function PricingSection({
  onNavigate,
  isAdmin = false,
  signedIn = false,
}: PricingSectionProps) {
  const router = useRouter();
  const [tiers, setTiers] = useState<PricingTier[]>(DEFAULT_GOLDSTREAM_TIERS);
  const [draftTiers, setDraftTiers] = useState<PricingTier[]>(
    DEFAULT_GOLDSTREAM_TIERS
  );
  const [selectedTier, setSelectedTier] = useState<PlanId>("premium");
  const [editing, setEditing] = useState(false);
  const [savingPricing, setSavingPricing] = useState(false);
  const [pricingFeedback, setPricingFeedback] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const [checkoutTierId, setCheckoutTierId] = useState<PlanId | null>(null);
  const [checkoutNotice, setCheckoutNotice] = useState<{
    type: "error" | "info";
    message: string;
  } | null>(null);
  const [bachsConfigured, setBachsConfigured] = useState(false);
  const [bachsSandbox, setBachsSandbox] = useState(false);
  const [currency, setCurrency] = useState("USD");

  useEffect(() => {
    authFetch("/api/pricing", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.tiers && Array.isArray(data.tiers)) {
          setTiers(data.tiers);
          setDraftTiers(data.tiers);
        }
        if (typeof data?.bachsConfigured === "boolean") {
          setBachsConfigured(data.bachsConfigured);
        }
        if (typeof data?.bachsSandbox === "boolean") {
          setBachsSandbox(data.bachsSandbox);
        }
        if (typeof data?.currency === "string") {
          setCurrency(data.currency);
        }
      })
      .catch(() => {});
  }, []);

  const activeTier = tiers.find((t) => t.id === selectedTier) ?? tiers[1] ?? tiers[0];
  const liveDuration = formatCreditDuration(activeTier.credits);

  const handleChoosePlan = async (tier: PricingTier) => {
    setSelectedTier(tier.id);
    setCheckoutNotice(null);

    if (!signedIn) {
      router.push(`/sign-up?plan=${tier.id}`);
      return;
    }

    setCheckoutTierId(tier.id);
    try {
      const res = await authFetch("/api/billing/bachs/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: tier.id }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.checkoutUrl) {
        setCheckoutNotice({
          type: "error",
          message:
            data?.error ||
            "Unable to start Bachs.io checkout right now. Verify BACHS_API_KEY and BACHS_WEBHOOK_SECRET in .env.local.",
        });
        return;
      }

      window.location.href = data.checkoutUrl;
    } catch (err) {
      setCheckoutNotice({
        type: "error",
        message:
          err instanceof Error
            ? err.message
            : "Network error starting Bachs.io checkout.",
      });
    } finally {
      setCheckoutTierId(null);
    }
  };

  const updateDraftField = <K extends keyof PricingTier>(
    id: PlanId,
    field: K,
    value: PricingTier[K]
  ) => {
    setDraftTiers((prev) =>
      prev.map((t) => {
        if (field === "popular" && value === true) {
          return t.id === id ? { ...t, popular: true } : { ...t, popular: false };
        }
        return t.id === id ? { ...t, [field]: value } : t;
      })
    );
  };

  const handleSavePricing = async () => {
    if (!isAdmin) return;
    setSavingPricing(true);
    setPricingFeedback(null);

    try {
      const res = await authFetch("/api/pricing", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tiers: draftTiers }),
      });
      const data = await res.json().catch(() => ({}));

      if (!res.ok || !data?.tiers) {
        setPricingFeedback({
          type: "error",
          message: data?.error || "Failed to save pricing changes.",
        });
        return;
      }

      setTiers(data.tiers);
      setDraftTiers(data.tiers);
      setEditing(false);
      setPricingFeedback({
        type: "success",
        message: "Pricing plans updated across Goldstream & Bachs checkout.",
      });
    } catch (err) {
      setPricingFeedback({
        type: "error",
        message:
          err instanceof Error ? err.message : "Failed to save pricing plans.",
      });
    } finally {
      setSavingPricing(false);
    }
  };

  return (
    <div className="space-y-8 pb-12">
      {/* Header */}
      <div className="rounded-3xl border border-white/10 bg-[#111216] p-6 text-center sm:p-10">
        <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
          <Sparkles className="h-3.5 w-3.5" />
          Goldstream Monthly Plans
        </div>
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-white sm:text-4xl">
          Simple Monthly Credit Pricing
        </h1>
        <p className="mx-auto mt-2 max-w-2xl text-xs leading-relaxed text-zinc-400 sm:text-sm">
          Paid plans only—every subscription includes monthly credits for{" "}
          <strong className="text-zinc-200">
            Default Camera &rarr; Uploaded Image
          </strong>{" "}
          real-time stream editing at{" "}
          <strong className="text-amber-300">1 credit per second</strong>.
        </p>

        {isAdmin && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setDraftTiers(tiers);
                setPricingFeedback(null);
                setEditing((prev) => !prev);
              }}
              className="inline-flex min-h-[38px] items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
            >
              <Pencil className="h-3.5 w-3.5" />
              {editing ? "Close Pricing Editor" : "Edit Pricing (Admin Only)"}
            </button>

            <span className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-[11px] text-zinc-300">
              <CreditCard className="h-3.5 w-3.5 text-amber-400" />
              Bachs.io:{" "}
              <strong
                className={
                  bachsConfigured ? "text-emerald-400" : "text-amber-300"
                }
              >
                {bachsConfigured
                  ? bachsSandbox
                    ? `Sandbox (${currency})`
                    : `Live (${currency})`
                  : "Awaiting BACHS_API_KEY"}
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* Admin-Only Pricing Editor */}
      {isAdmin && editing && (
        <div className="rounded-3xl border border-amber-500/30 bg-[#111216] p-5 shadow-2xl sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <h2 className="text-base font-bold text-white">
                Admin Pricing Control
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                Changes save to Supabase and apply immediately to the pricing cards and Bachs.io checkout.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setDraftTiers(DEFAULT_GOLDSTREAM_TIERS)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-zinc-800"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>
              <button
                type="button"
                onClick={handleSavePricing}
                disabled={savingPricing}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-1.5 text-xs font-semibold text-zinc-950 hover:brightness-105 disabled:opacity-60"
              >
                {savingPricing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                {savingPricing ? "Saving..." : "Save Pricing"}
              </button>
            </div>
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-3">
            {draftTiers.map((draft) => (
              <div
                key={draft.id}
                className="space-y-3 rounded-2xl border border-white/10 bg-zinc-950 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-amber-300">
                    {draft.id}
                  </span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-zinc-300">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.popular)}
                      onChange={(e) =>
                        updateDraftField(draft.id, "popular", e.target.checked)
                      }
                      className="h-3.5 w-3.5 accent-amber-500"
                    />
                    Popular
                  </label>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Plan Name
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) =>
                      updateDraftField(draft.id, "name", e.target.value)
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#111216] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">
                      Price ({currency}/mo)
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="0.01"
                      value={draft.priceMonthly}
                      onChange={(e) =>
                        updateDraftField(
                          draft.id,
                          "priceMonthly",
                          Number(e.target.value)
                        )
                      }
                      className="w-full rounded-xl border border-white/15 bg-[#111216] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-zinc-400">
                      Monthly Credits
                    </label>
                    <input
                      type="number"
                      min={1}
                      step="1"
                      value={draft.credits}
                      onChange={(e) =>
                        updateDraftField(
                          draft.id,
                          "credits",
                          Number(e.target.value)
                        )
                      }
                      className="w-full rounded-xl border border-white/15 bg-[#111216] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Tagline
                  </label>
                  <input
                    type="text"
                    value={draft.tagline}
                    onChange={(e) =>
                      updateDraftField(draft.id, "tagline", e.target.value)
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#111216] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Features (one per line)
                  </label>
                  <textarea
                    rows={4}
                    value={draft.features.join("\n")}
                    onChange={(e) =>
                      updateDraftField(
                        draft.id,
                        "features",
                        e.target.value.split("\n")
                      )
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#111216] px-3 py-2 text-xs text-white focus:border-amber-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] text-zinc-400">
                    Bachs Product ID (optional)
                  </label>
                  <input
                    type="text"
                    placeholder="Leave empty for dynamic amount"
                    value={draft.bachsProductId || ""}
                    onChange={(e) =>
                      updateDraftField(
                        draft.id,
                        "bachsProductId",
                        e.target.value
                      )
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#111216] px-3 py-2 font-mono text-[11px] text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {pricingFeedback && (
        <div
          className={`flex items-start gap-2 rounded-2xl border p-4 text-xs ${
            pricingFeedback.type === "success"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
              : "border-rose-500/30 bg-rose-500/10 text-rose-300"
          }`}
        >
          {pricingFeedback.type === "success" ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          )}
          <span>{pricingFeedback.message}</span>
        </div>
      )}

      {checkoutNotice && (
        <div className="flex items-start gap-2 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{checkoutNotice.message}</span>
        </div>
      )}

      {/* 3 Paid Tiers Grid */}
      <div className="grid gap-5 md:grid-cols-3">
        {tiers.map((tier) => {
          const isSelected = tier.id === selectedTier;
          const durationLabel = formatCreditDuration(tier.credits);
          const isCheckingOut = checkoutTierId === tier.id;
          return (
            <div
              key={tier.id}
              onClick={() => setSelectedTier(tier.id)}
              className={`relative flex cursor-pointer flex-col justify-between rounded-2xl border p-6 transition ${
                tier.popular
                  ? "border-amber-500/60 bg-gradient-to-b from-amber-500/10 via-[#111216] to-[#111216] shadow-xl shadow-amber-500/10"
                  : isSelected
                  ? "border-amber-400/50 bg-[#111216]"
                  : "border-white/10 bg-[#111216] hover:border-white/25"
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-white">{tier.name}</h2>
                  {tier.popular && (
                    <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-zinc-950">
                      Popular
                    </span>
                  )}
                </div>

                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  {tier.tagline}
                </p>

                <div className="mt-5 flex items-baseline gap-1.5 border-b border-white/10 pb-5">
                  <span className="text-3xl font-extrabold text-white sm:text-4xl">
                    ${tier.priceMonthly}
                  </span>
                  <span className="text-xs font-medium text-zinc-400">
                    / month
                  </span>
                </div>

                <div className="mt-4 flex items-center justify-between rounded-xl border border-amber-500/20 bg-amber-500/10 px-3.5 py-2.5">
                  <span className="text-xs font-semibold text-amber-300">
                    {tier.credits.toLocaleString()} credits / mo
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] text-zinc-200">
                    <Clock className="h-3 w-3 text-amber-400" />
                    {durationLabel}
                  </span>
                </div>

                <ul className="mt-5 space-y-2.5">
                  {tier.features.map((feat, idx) => (
                    <li
                      key={`${tier.id}-feat-${idx}`}
                      className="flex items-start gap-2.5 text-xs text-zinc-300"
                    >
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={isCheckingOut}
                onClick={(e) => {
                  e.stopPropagation();
                  void handleChoosePlan(tier);
                }}
                className={`mt-6 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:opacity-60 ${
                  tier.popular || isSelected
                    ? "bg-gradient-to-r from-amber-400 to-amber-500 text-zinc-950 shadow-lg shadow-amber-500/15 hover:brightness-105"
                    : "border border-white/15 bg-zinc-900 text-white hover:bg-zinc-800"
                }`}
              >
                {isCheckingOut ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Opening Bachs Checkout...
                  </>
                ) : (
                  <>
                    Choose {tier.name}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          );
        })}
      </div>

      {/* User Referral Program Card */}
      <ReferralPanel signedIn={signedIn} />

      {/* Selected Plan Summary (Admin Only — hidden from regular users) */}
      {isAdmin && (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/10 bg-[#111216] p-5 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">
                Selected: {activeTier.name} (${activeTier.priceMonthly}/mo &bull;{" "}
                {activeTier.credits.toLocaleString()} credits)
              </p>
              <p className="mt-0.5 text-xs text-zinc-400">
                Includes {liveDuration} of live Camera &rarr; Image streaming per month. Credits reset monthly.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate("studio")}
            className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
          >
            Open Dashboard
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
