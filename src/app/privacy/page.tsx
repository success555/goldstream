import React from "react";
import Link from "next/link";
import { Activity, ArrowLeft, Lock, ShieldCheck } from "lucide-react";

export const metadata = {
  title: "Privacy Policy — Goldstream",
  description:
    "How Goldstream handles account data, uploaded images, real-time camera/microphone streams, billing, and user privacy.",
};

export default function PrivacyPolicyPage() {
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
        <div className="rounded-3xl border border-white/10 bg-[#111216] p-6 sm:p-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
            <Lock className="h-3.5 w-3.5" />
            Privacy Policy
          </div>
          <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Goldstream Privacy Policy
          </h1>
          <p className="mt-2 text-xs text-zinc-400 sm:text-sm">
            Last updated: December 19, 2026 &bull; Applies to all Goldstream web, mobile, Dashboard, and OBS display services.
          </p>
        </div>

        {/* Content Sections */}
        <div className="space-y-4 rounded-3xl border border-white/10 bg-[#111216] p-6 text-xs leading-relaxed text-zinc-300 sm:p-8 sm:text-sm">
          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              1. Information We Collect
            </h2>
            <p>
              When you create an account or use Goldstream, we process only the information required to operate your live transformation studio:
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
              <li>
                <strong className="text-white">Account &amp; Identity Data:</strong>{" "}
                Name, email address, profile avatar, and authentication identifiers provided through Clerk.
              </li>
              <li>
                <strong className="text-white">Uploaded Reference Media:</strong>{" "}
                Target subject/character images and background images you explicitly upload to drive your live transformation output.
              </li>
              <li>
                <strong className="text-white">Live Camera &amp; Microphone Streams:</strong>{" "}
                Real-time video and audio captured only after you grant browser permission and click{" "}
                <em>Enable Camera</em> or <em>Start Live Transform</em>.
              </li>
              <li>
                <strong className="text-white">Usage, Credits &amp; Billing Metadata:</strong>{" "}
                Active subscription plan, credit balance, session duration timestamps (1 credit = 1 second), and payment transaction references from Bachs.io. We do not store raw credit card numbers on Goldstream servers.
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              2. How Camera, Mic &amp; Uploaded Images Are Processed
            </h2>
            <p>
              Your browser captures your default camera and microphone locally via WebRTC. During an active live session, frames are transmitted over encrypted TLS/RTC channels solely to generate the real-time transformed video stream returned to your Goldstream Dashboard and OBS display URL.
            </p>
            <p className="text-zinc-400">
              Stopping the stream (<strong>Hangup</strong>) or revoking browser camera permissions immediately terminates live media transmission. Goldstream does not sell your biometric data, webcam feeds, voice recordings, or uploaded images to advertisers or data brokers.
            </p>
          </section>

          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              3. Infrastructure &amp; Service Providers
            </h2>
            <p>
              Goldstream relies on trusted infrastructure partners strictly to deliver core service functionality:
            </p>
            <ul className="list-disc space-y-1.5 pl-5 text-zinc-300">
              <li>
                <strong className="text-white">Authentication:</strong> Clerk (user accounts, sign-in security, session verification).
              </li>
              <li>
                <strong className="text-white">Real-Time AI Video Processing &amp; RTC:</strong> Vidu S3-Editing and Alibaba Cloud RTC (real-time video synthesis &amp; transport).
              </li>
              <li>
                <strong className="text-white">Database &amp; Object Storage:</strong> Supabase (session history, credit balances, uploaded image assets).
              </li>
              <li>
                <strong className="text-white">Payments &amp; Email:</strong> Bachs.io (checkout &amp; subscription webhooks) and Resend (account &amp; transactional notifications).
              </li>
            </ul>
          </section>

          <section className="space-y-2 border-b border-white/10 pb-5">
            <h2 className="text-base font-bold text-white">
              4. Security, Retention &amp; Your Controls
            </h2>
            <p>
              All traffic between your browser, Goldstream servers, and processing nodes is encrypted in transit via HTTPS and WSS. Uploaded images and session logs are retained only as long as your account remains active or as required to audit credit usage and prevent abuse.
            </p>
            <p>
              You may delete uploaded assets directly inside the Studio, revoke camera/mic permissions in your browser at any time, or remove your account from your Clerk profile menu.
            </p>
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-bold text-white">
              5. Eligibility &amp; Policy Updates
            </h2>
            <p>
              Goldstream is intended for users aged 18 and older (or the age of majority in your jurisdiction). We may update this Privacy Policy periodically as platform capabilities evolve; continued use after updates constitutes acceptance.
            </p>
          </section>
        </div>

        {/* Footer Links */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-1 text-xs text-zinc-400">
          <span>Goldstream Privacy Policy</span>
          <div className="flex items-center gap-4">
            <Link
              href="/disclaimer"
              className="inline-flex items-center gap-1.5 text-amber-300 hover:text-amber-200"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              Industry Disclaimer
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
