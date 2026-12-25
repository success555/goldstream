"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Check,
  ImagePlus,
  LogIn,
  MonitorPlay,
  ShieldCheck,
  Sparkles,
  Tv,
  UserPlus,
  Video,
  Wand2,
} from "lucide-react";
import { GOLDSTREAM_TIERS } from "@/components/PricingSection";
import { formatCreditDuration } from "@/lib/pricing";

interface LandingPageSectionProps {
  onViewPricing: () => void;
  onOpenTutorial?: () => void;
}

const WORKFLOW_STEPS = [
  {
    step: "01",
    title: "Capture Default Camera",
    icon: Video,
    description:
      "Turn on your laptop webcam or mobile front/rear camera directly in your browser—no heavy downloads or local GPU required.",
  },
  {
    step: "02",
    title: "Upload Character & Background",
    icon: ImagePlus,
    description:
      "Upload any target character image and/or studio background, and swap backgrounds live mid-stream whenever you want.",
  },
  {
    step: "03",
    title: "Stream Live to OBS & Calls",
    icon: Tv,
    description:
      "Copy your clean borderless Goldstream OBS link into OBS Studio, start Virtual Camera, and appear transformed on desktop calls.",
  },
];

const HIGHLIGHTS = [
  {
    icon: Wand2,
    title: "Real-Time Gold stream Ai Engine",
    description:
      "Cloud-powered frame-by-frame translation preserves your live pose, head movement, and expressions.",
  },
  {
    icon: MonitorPlay,
    title: "OBS Browser Source Link",
    description:
      "One-click borderless /obs display URL ready for OBS Studio Virtual Camera, Discord, Zoom, and desktop calls.",
  },
  {
    icon: ShieldCheck,
    title: "Secure Clerk & Cloud Stack",
    description:
      "Protected account access with Clerk authentication, monthly credit tracking, and encrypted asset storage.",
  },
];

export function LandingPageSection({
  onViewPricing,
  onOpenTutorial,
}: LandingPageSectionProps) {
  const [tiers, setTiers] = useState(GOLDSTREAM_TIERS);

  useEffect(() => {
    fetch("/api/pricing", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.tiers && Array.isArray(data.tiers)) {
          setTiers(data.tiers);
        }
      })
      .catch(() => {});
  }, []);

  return (
    <div className="space-y-14 pb-14">
      {/* Hero Section */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#111216] p-5 sm:p-10 lg:p-14">
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-amber-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-80 w-80 rounded-full bg-orange-500/10 blur-3xl" />

        <div className="relative grid items-center gap-8 lg:grid-cols-12 lg:gap-10">
          <div className="min-w-0 space-y-6 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3.5 py-1 text-xs font-semibold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Real-Time AI Camera Transformation
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl">
              Transform Your Live Camera Into{" "}
              <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 bg-clip-text text-transparent">
                Any Character &amp; Background.
              </span>
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-zinc-300 sm:text-base">
              <strong>Goldstream</strong> turns your device&apos;s default camera into a live AI
              stream—translating you into your uploaded character or background image in real
              time, with a ready-to-use <strong>OBS Studio stream link</strong> for desktop &amp;
              mobile workflows.
            </p>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap">
              <Link
                href="/sign-up"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:brightness-105"
              >
                <UserPlus className="h-4 w-4" />
                Create Account (Sign Up)
                <ArrowRight className="h-4 w-4" />
              </Link>

              <Link
                href="/sign-in"
                className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-6 py-3 text-sm font-semibold text-white transition hover:border-amber-500/40 hover:bg-zinc-800"
              >
                <LogIn className="h-4 w-4 text-amber-400" />
                Sign In to Dashboard
              </Link>

              {onOpenTutorial && (
                <button
                  type="button"
                  onClick={onOpenTutorial}
                  className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-5 py-3 text-sm font-semibold text-amber-200 transition hover:bg-amber-500/20"
                >
                  <Tv className="h-4 w-4 text-amber-400" />
                  How to Connect to OBS
                </button>
              )}
            </div>
          </div>

          {/* Visual Demo Video + Pipeline Card */}
          <div className="min-w-0 space-y-4 rounded-2xl border border-white/10 bg-zinc-950/90 p-4 sm:p-5 lg:col-span-5">
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Live Studio Showcase
              </span>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                WEB &bull; MOBILE &bull; OBS
              </span>
            </div>

            <div className="overflow-hidden rounded-xl border border-amber-500/30 bg-black">
              <video
                src="/ads/goldstream-ai-ad-16x9.mp4"
                autoPlay
                loop
                muted
                playsInline
                controls
                className="aspect-video w-full object-cover"
              />
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-zinc-900/70 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                    <Video className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-white">
                      1. Device Default Camera
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Webcam or mobile front/rear cam
                    </p>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-emerald-300">INPUT</span>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-zinc-900/70 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/15 text-amber-400">
                    <ImagePlus className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-white">
                      2. Uploaded Subject + Background
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      Real-time lip sync &amp; locked static BG
                    </p>
                  </div>
                </div>
                <span className="font-mono text-[10px] text-amber-300">Gold stream Ai</span>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-zinc-950">
                    <Tv className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-xs font-semibold text-white">
                      3. Borderless OBS Stream Link
                    </p>
                    <p className="text-[11px] text-zinc-300">
                      Paste straight into OBS Browser Source
                    </p>
                  </div>
                </div>
                <span className="font-mono text-[10px] font-bold text-amber-300">
                  OUTPUT
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 3-Step Workflow */}
      <section className="space-y-5">
        <div className="text-center">
          <h2 className="text-2xl font-bold text-white sm:text-3xl">
            How Goldstream Works
          </h2>
          <p className="mt-1.5 text-sm text-zinc-400">
            Sign up, open Live Studio, and go live in three simple steps.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {WORKFLOW_STEPS.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.step}
                className="rounded-2xl border border-white/10 bg-[#111216] p-6 transition hover:border-amber-500/35"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-amber-400">
                    STEP {item.step}
                  </span>
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                    <Icon className="h-4 w-4" />
                  </div>
                </div>
                <h3 className="mt-4 text-base font-bold text-white">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                  {item.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Platform Highlights */}
      <section className="grid gap-5 md:grid-cols-3">
        {HIGHLIGHTS.map((h) => {
          const Icon = h.icon;
          return (
            <div
              key={h.title}
              className="rounded-2xl border border-white/10 bg-[#111216] p-6"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/5 text-amber-400">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 text-base font-semibold text-white">
                {h.title}
              </h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                {h.description}
              </p>
            </div>
          );
        })}
      </section>

      {/* Paid Monthly Pricing Preview (No Free Tier) */}
      <section className="space-y-6">
        <div className="flex flex-col items-center justify-between gap-2 text-center sm:flex-row sm:text-left">
          <div>
            <h2 className="text-2xl font-bold text-white sm:text-3xl">
              Monthly Credit Plans
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Paid plans only—1 credit equals 1 second of real-time Camera &rarr; Image streaming.
            </p>
          </div>
          <button
            type="button"
            onClick={onViewPricing}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200"
          >
            Full Plan Details
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {tiers.map((tier) => (
            <div
              key={tier.id}
              className={`flex flex-col justify-between rounded-2xl border p-6 ${
                tier.popular
                  ? "border-amber-500/60 bg-gradient-to-b from-amber-500/10 via-[#111216] to-[#111216]"
                  : "border-white/10 bg-[#111216]"
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-white">{tier.name}</h3>
                  {tier.popular && (
                    <span className="rounded-full bg-amber-500 px-2.5 py-0.5 text-[10px] font-bold uppercase text-zinc-950">
                      Popular
                    </span>
                  )}
                </div>
                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-white">
                    ${tier.priceMonthly}
                  </span>
                  <span className="text-xs text-zinc-400">/ month</span>
                </div>
                <p className="mt-1 font-mono text-xs text-amber-300">
                  {tier.credits.toLocaleString()} credits ({formatCreditDuration(tier.credits)})
                </p>
                <ul className="mt-4 space-y-2">
                  {tier.features.slice(0, 3).map((f) => (
                    <li key={f} className="flex items-start gap-2 text-xs text-zinc-300">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <Link
                href="/sign-up"
                className={`mt-6 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  tier.popular
                    ? "bg-gradient-to-r from-amber-400 to-amber-500 text-zinc-950"
                    : "border border-white/15 bg-zinc-900 text-white hover:bg-zinc-800"
                }`}
              >
                Sign Up for {tier.name}
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          ))}
        </div>
      </section>

      {/* Bottom CTA */}
      <section className="rounded-3xl border border-amber-500/30 bg-gradient-to-r from-amber-500/10 via-[#111216] to-orange-500/10 p-6 text-center sm:p-10">
        <h2 className="text-xl font-bold text-white sm:text-2xl">
          Ready to Launch Your Live Stream?
        </h2>
        <p className="mx-auto mt-2 max-w-lg text-xs text-zinc-300 sm:text-sm">
          Create your account with Clerk and go straight into your Goldstream Dashboard.
        </p>
        <div className="mt-5 flex flex-col justify-center gap-3 sm:flex-row">
          <Link
            href="/sign-up"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-6 py-2.5 text-sm font-semibold text-zinc-950"
          >
            <UserPlus className="h-4 w-4" />
            Get Started (Sign Up)
          </Link>
          <Link
            href="/sign-in"
            className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-6 py-2.5 text-sm font-semibold text-white"
          >
            <LogIn className="h-4 w-4 text-amber-400" />
            Sign In
          </Link>
        </div>
        <div className="mt-5 flex items-center justify-center gap-5 text-xs text-zinc-400">
          <Link href="/privacy" className="underline-offset-4 hover:text-amber-300 hover:underline">
            Privacy Policy
          </Link>
          <span>&bull;</span>
          <Link href="/disclaimer" className="underline-offset-4 hover:text-amber-300 hover:underline">
            Industry Disclaimer
          </Link>
        </div>
      </section>
    </div>
  );
}
