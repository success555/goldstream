import React from "react";
import Link from "next/link";
import { Activity, ArrowLeft, AlertTriangle, Lock } from "lucide-react";

export const metadata = {
  title: "Industry Disclaimer & Responsible AI Use — Goldstream",
  description:
    "Synthetic media disclosures, consent and likeness rights, content moderation, third-party streaming compliance, and service disclaimers for Goldstream.",
};

export default function IndustryDisclaimerPage() {
  return (
    <div className="gold-grid-bg min-h-screen px-4 py-8 sm:px-6 lg:px-8">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Top Bar */}
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-zinc-300 transition hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Goldstream
          </Link>

          <Link href="/" className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-600">
              <Activity className="h-4 w-4 text-zinc-950" />
            </div>
            <span className="text-sm font-bold text-white">Goldstream</span>
          </Link>
        </div>

        {/* Hero Card */}
        <div className="rounded-3xl border border-amber-500/25 bg-[#111216] p-6 sm:p-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5" />
            Industry Disclaimer &amp; Acceptable Use
          </div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Real-Time Synthetic Media Disclaimer
          </h1>
          <p className="mt-2 text-xs text-zinc-400 sm:text-sm">
            Effective December 19, 2026 &bull; Important legal, likeness consent, and broadcasting disclosures for all Goldstream creators and organizations.
          </p>
        </div>

        {/* Disclaimer Clauses */}
        <div className="space-y-4 rounded-3xl border border-white/10 bg-[#111216] p-6 text-xs leading-relaxed text-zinc-300 sm:p-8 sm:text-sm">
          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              1. AI-Generated &amp; Synthetic Media Notice
            </h2>
            <p>
              Video outputs produced by Goldstream are synthetic real-time visual transformations powered by generative video models. Outputs map your live camera motion, facial expressions, and activities onto uploaded reference imagery and may exhibit latency, visual artifacts, temporal flickering, or variations depending on lighting, camera quality, and network conditions.
            </p>
          </section>

          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              2. Likeness Rights, Consent &amp; Prohibited Impersonation
            </h2>
            <p>
              By uploading any face, character, outfit, brand logo, or background asset into Goldstream, you represent and warrant that you own all intellectual property rights or hold documented consent from the depicted person or rights holder.
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
              <li>
                <strong className="text-white">No Unlawful Impersonation or Fraud:</strong>{" "}
                You may not use Goldstream to deceive viewers, conduct financial or identity fraud, bypass KYC/identity verification checks, or impersonate public officials, private individuals, or organizations without authorization.
              </li>
              <li>
                <strong className="text-white">No Harmful or Non-Consensual Content:</strong>{" "}
                Non-consensual intimate imagery, harassment, hate speech, defamation, child exploitation, and deceptive election/civic manipulation are strictly prohibited.
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              3. Automated Content Review &amp; Enforcement
            </h2>
            <p>
              Live transformation prompts and uploaded reference assets are subject to automated moderation checks. Sessions flagged for safety or policy violations (including <code>audit_violation</code> events) are terminated immediately without credit refund, and accounts engaging in abusive use may be suspended or permanently terminated.
            </p>
          </section>

          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              4. Third-Party Platforms, OBS &amp; Disclosure Compliance
            </h2>
            <p>
              When routing Goldstream outputs through OBS Studio (Browser Source or Virtual Camera) or third-party conferencing, livestreaming, and messaging platforms (such as YouTube, Twitch, Zoom, Discord, WhatsApp, or Telegram), you are solely responsible for disclosing AI-generated content where required by platform rules or applicable law (including synthetic media labeling and privacy regulations).
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">
              5. No Warranty &amp; Limitation of Liability
            </h2>
            <p>
              Goldstream is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis without warranties of uninterrupted availability, exact likeness reproduction, or fitness for mission-critical, medical, legal, safety, or identity-verification workflows. Active streaming is metered at 1 credit per second, and users assume full responsibility for their broadcasts, uploaded media, and viewer disclosures.
            </p>
          </section>
        </div>

        {/* Footer Links */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-zinc-400">
          <span>Goldstream Industry Disclaimer</span>
          <div className="flex items-center gap-4">
            <Link
              href="/privacy"
              className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200"
            >
              <Lock className="h-3.5 w-3.5" />
              Privacy Policy
            </Link>
            <Link href="/dashboard" className="hover:text-white">
              Dashboard
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
