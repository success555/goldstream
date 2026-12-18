"use client";

import React, { useState } from "react";
import { Check, Sparkles, ArrowRight, Clock, Shield } from "lucide-react";
import type { AppTab } from "./Navbar";

export interface PricingTier {
  id: "standard" | "premium" | "ultimate";
  name: string;
  priceMonthly: number;
  credits: number;
  popular?: boolean;
  tagline: string;
  features: string[];
}

export const GOLDSTREAM_TIERS: PricingTier[] = [
  {
    id: "standard",
    name: "Standard",
    priceMonthly: 15,
    credits: 700,
    tagline: "For creators starting with live camera-to-image transformation.",
    features: [
      "700 credits / month (~11.7 mins live)",
      "1 credit = 1 second of live Vidu S3-Editing",
      "Device default camera & mic capture",
      "Up to 1080p real-time stream output",
      "Desktop Virtual Camera compatible (OBS)",
    ],
  },
  {
    id: "premium",
    name: "Premium",
    priceMonthly: 49,
    credits: 3500,
    popular: true,
    tagline: "Balanced monthly allowance for regular live streams and calls.",
    features: [
      "3,500 credits / month (~58.3 mins live)",
      "1 credit = 1 second of live Vidu S3-Editing",
      "Zero-downtime target image & prompt swaps",
      "Full WebSocket control & API Docs access",
      "Desktop Virtual Camera compatible (OBS)",
    ],
  },
  {
    id: "ultimate",
    name: "Ultimate",
    priceMonthly: 150,
    credits: 10000,
    tagline: "High-volume monthly capacity for heavy daily broadcasting.",
    features: [
      "10,000 credits / month (~166.7 mins live)",
      "1 credit = 1 second of live Vidu S3-Editing",
      "Live session usage & duration telemetry",
      "Priority studio configuration & WSS lab",
      "Desktop Virtual Camera compatible (OBS)",
    ],
  },
];

interface PricingSectionProps {
  onNavigate: (tab: AppTab) => void;
}

export function PricingSection({ onNavigate }: PricingSectionProps) {
  const [selectedTier, setSelectedTier] = useState<PricingTier["id"]>("premium");

  const activeTier =
    GOLDSTREAM_TIERS.find((t) => t.id === selectedTier) ?? GOLDSTREAM_TIERS[1];
  const liveMinutes = (activeTier.credits / 60).toFixed(1);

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
          real-time stream editing at <strong className="text-amber-300">1 credit per second</strong>.
        </p>
      </div>

      {/* 3 Paid Tiers Grid */}
      <div className="grid gap-5 md:grid-cols-3">
        {GOLDSTREAM_TIERS.map((tier) => {
          const isSelected = tier.id === selectedTier;
          const mins = (tier.credits / 60).toFixed(1);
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
                    ~{mins} mins
                  </span>
                </div>

                <ul className="mt-5 space-y-2.5">
                  {tier.features.map((feat) => (
                    <li
                      key={feat}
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
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedTier(tier.id);
                  onNavigate("studio");
                }}
                className={`mt-6 flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition ${
                  tier.popular || isSelected
                    ? "bg-gradient-to-r from-amber-400 to-amber-500 text-zinc-950 shadow-lg shadow-amber-500/15 hover:brightness-105"
                    : "border border-white/15 bg-zinc-900 text-white hover:bg-zinc-800"
                }`}
              >
                Choose {tier.name}
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Selected Plan Summary */}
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
              Includes ~{liveMinutes} minutes of live Camera &rarr; Image streaming per month. Credits reset monthly.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate("studio")}
          className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
        >
          Open Camera Studio
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
