"use client";

import React from "react";
import {
  ArrowRight,
  BookOpen,
  ImagePlus,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Video,
  Wand2,
} from "lucide-react";
import { VIDU_QUICKSTART_STEPS, VIDU_DOC_SOURCE } from "@/lib/vidu-docs";
import { GOLDSTREAM_TIERS } from "@/components/PricingSection";
import type { AppTab } from "./Navbar";

interface OverviewSectionProps {
  onNavigate: (tab: AppTab) => void;
}

const CAPABILITIES = [
  {
    title: "Default Camera Source",
    endpoint: "navigator.mediaDevices.getUserMedia",
    icon: Video,
    tag: "Web & Mobile",
    description:
      "Automatically captures your device's default webcam or mobile front/rear camera with optional default microphone audio.",
  },
  {
    title: "Uploaded Target Image",
    endpoint: "reference_images: [data:image/...]",
    icon: ImagePlus,
    tag: "Base64 Upload",
    description:
      "Upload any target character, style, outfit, or environment image directly from desktop or mobile photo library.",
  },
  {
    title: "Vidu S3 Live Translation",
    endpoint: "POST /live/v1/streams",
    icon: Wand2,
    tag: "Vidu S3-Editing",
    description:
      "Continuously transforms incoming camera frames into your uploaded target image guided by natural-language prompts.",
  },
  {
    title: "Live WebSocket Control",
    endpoint: "WSS /live/s_editing/realtime/{id}/stream",
    icon: RefreshCw,
    tag: "Zero-Downtime",
    description:
      "Runs the conn_init handshake and lets you swap target images or update prompts dynamically without dropping the stream.",
  },
];

export function OverviewSection({ onNavigate }: OverviewSectionProps) {
  return (
    <div className="space-y-12 pb-12">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#111216] p-5 sm:p-10 lg:p-12">
        <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-amber-500/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-orange-500/10 blur-3xl" />

        <div className="relative grid items-center gap-8 lg:grid-cols-12">
          <div className="min-w-0 space-y-5 lg:col-span-7">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Powered by Vidu S3-Editing
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-4xl lg:text-5xl">
              Live Camera Stream to{" "}
              <span className="bg-gradient-to-r from-amber-300 via-amber-400 to-orange-400 bg-clip-text text-transparent">
                Uploaded Image Output.
              </span>
            </h1>

            <p className="max-w-2xl text-sm leading-relaxed text-zinc-300 sm:text-base">
              <strong>Goldstream</strong> connects your device&apos;s default camera directly to{" "}
              <strong>Vidu S3 Real-Time Stream Editing</strong>, translating your live video into
              your uploaded target image across responsive desktop and mobile views.
            </p>

            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:flex-wrap">
              <button
                type="button"
                onClick={() => onNavigate("studio")}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:brightness-105"
              >
                Launch Camera Studio
                <ArrowRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => onNavigate("pricing")}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 px-5 py-3 text-sm font-semibold text-amber-300 transition hover:bg-amber-500/20"
              >
                View Pricing
              </button>

              <button
                type="button"
                onClick={() => onNavigate("docs")}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900/90 px-5 py-3 text-sm font-semibold text-white transition hover:border-amber-500/40 hover:bg-zinc-800"
              >
                <BookOpen className="h-4 w-4 text-amber-400" />
                Explore API Docs
              </button>

              <button
                type="button"
                onClick={() => onNavigate("websocket")}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm font-medium text-zinc-200 transition hover:bg-white/10"
              >
                <Radio className="h-4 w-4 text-emerald-400" />
                WebSocket Lab
              </button>
            </div>
          </div>

          {/* Responsive Architecture Summary Card */}
          <div className="min-w-0 rounded-2xl border border-white/10 bg-zinc-950/90 p-4 sm:p-5 lg:col-span-5">
            <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
              <span className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Vidu S3-Editing Blueprint
              </span>
              <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                HTTPS + WSS
              </span>
            </div>

            <div className="space-y-3 text-xs">
              <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-3">
                <div className="flex items-center justify-between font-mono text-[11px] text-zinc-400">
                  <span>ENDPOINT</span>
                  <span className="text-amber-300">POST /live/v1/streams</span>
                </div>
                <p className="mt-1 font-mono text-zinc-200">
                  model: &quot;vidu-s3&quot; (editing_type omitted)
                </p>
              </div>

              <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-3">
                <div className="flex items-center gap-2 font-medium text-white">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  Zero-Exposure Security Pattern
                </div>
                <p className="mt-1 leading-relaxed text-zinc-400">
                  Server routes authenticate with <code className="text-zinc-200">vda_xxx</code>{" "}
                  and issue a session <code className="text-amber-300">client_secret</code> for
                  WebSocket control.
                </p>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-white/10 bg-zinc-900/50 px-3 py-2.5">
                <span className="text-zinc-400">Payload Convention</span>
                <span className="font-mono text-amber-300">snake_case JSON</span>
              </div>
            </div>

            <a
              href={VIDU_DOC_SOURCE}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-4 block truncate text-center text-[11px] text-zinc-400 underline decoration-white/20 underline-offset-4 hover:text-amber-300"
            >
              Reference: {VIDU_DOC_SOURCE}
            </a>
          </div>
        </div>
      </section>

      {/* Capabilities */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-white sm:text-2xl">
            How Goldstream Works
          </h2>
          <p className="text-sm text-zinc-400">
            Dedicated end-to-end pipeline for live camera-to-image transformation.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {CAPABILITIES.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#111216] p-5 transition hover:border-amber-500/35"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-0.5 text-[11px] font-medium text-zinc-300">
                      {item.tag}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-white">{item.title}</h3>
                  <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                    {item.description}
                  </p>
                </div>

                <div className="mt-4 border-t border-white/10 pt-3">
                  <code className="block truncate font-mono text-[11px] text-amber-300">
                    {item.endpoint}
                  </code>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4-Step Quickstart Pipeline */}
      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-white sm:text-2xl">
            Real-Time Stream Editing Lifecycle
          </h2>
          <p className="text-sm text-zinc-400">
            4-step integration flow from default camera capture to live transformed output.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {VIDU_QUICKSTART_STEPS.map((s) => (
            <div
              key={s.step}
              className="rounded-2xl border border-white/10 bg-[#111216] p-5"
            >
              <span className="font-mono text-xs font-bold text-amber-400">
                STEP {s.step}
              </span>
              <h3 className="mt-2 text-base font-semibold text-white">{s.title}</h3>
              <p className="mt-2 text-xs leading-relaxed text-zinc-400">
                {s.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Goldstream Monthly Plans (No Free Tier) */}
      <section className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-xl font-bold text-white sm:text-2xl">
              Monthly Credit Plans
            </h2>
            <p className="text-sm text-zinc-400">
              Choose Standard, Premium, or Ultimate—paid plans only.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate("pricing")}
            className="inline-flex w-fit items-center gap-1.5 text-xs font-semibold text-amber-300 hover:text-amber-200"
          >
            Compare Full Details
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {GOLDSTREAM_TIERS.map((tier) => (
            <div
              key={tier.id}
              className={`rounded-2xl border p-5 ${
                tier.popular
                  ? "border-amber-500/50 bg-amber-500/5"
                  : "border-white/10 bg-[#111216]"
              }`}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-white">{tier.name}</h3>
                {tier.popular && (
                  <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold uppercase text-zinc-950">
                    Popular
                  </span>
                )}
              </div>
              <div className="mt-3 flex items-baseline gap-1">
                <span className="text-2xl font-extrabold text-white">
                  ${tier.priceMonthly}
                </span>
                <span className="text-xs text-zinc-400">/mo</span>
              </div>
              <p className="mt-1 font-mono text-xs text-amber-300">
                {tier.credits.toLocaleString()} credits / month
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
