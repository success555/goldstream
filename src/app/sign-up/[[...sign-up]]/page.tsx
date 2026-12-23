import React, { Suspense } from "react";
import Link from "next/link";
import { ClerkLoaded, ClerkLoading, SignUp } from "@clerk/nextjs";
import { Activity, ArrowLeft, Loader2 } from "lucide-react";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { GOLDSTREAM_CLERK_APPEARANCE } from "@/lib/clerk-theme";
import { ClerkSignedInRedirect } from "@/components/ClerkClientSync";
import { ReferralCaptureSync } from "@/components/ReferralCaptureSync";

export const dynamic = "force-dynamic";

export default async function SignUpPage() {
  const ctx = await getGoldstreamSessionContext();

  return (
    <div className="gold-grid-bg flex min-h-screen flex-col items-center justify-center px-4 py-8">
      <Suspense fallback={null}>
        <ReferralCaptureSync />
      </Suspense>
      <div className="mb-6 flex w-full max-w-md items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-2 text-xs font-medium text-zinc-300 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Goldstream
        </Link>

        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-amber-400 to-orange-600">
            <Activity className="h-4 w-4 text-zinc-950" />
          </div>
          <span className="text-sm font-bold text-white">Goldstream</span>
        </div>
      </div>

      {!ctx.clerkConfigured ? (
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl">
          <h1 className="text-lg font-bold text-white">
            Clerk Sign-Up Not Configured Yet
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Add <code className="text-amber-300">NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> and{" "}
            <code className="text-amber-300">CLERK_SECRET_KEY</code> to{" "}
            <code className="text-zinc-200">.env.local</code> (or Vercel Environment Variables), then
            redeploy.
          </p>
          <Link
            href="/?tab=dashboard"
            className="mt-5 inline-flex min-h-[42px] items-center justify-center rounded-xl bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950"
          >
            Return to Goldstream
          </Link>
        </div>
      ) : ctx.signedIn ? (
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl">
          <h1 className="text-lg font-bold text-white">
            You&apos;re already signed in
          </h1>
          <p className="mt-1.5 text-xs text-zinc-400">
            Continue directly to your Goldstream Dashboard.
          </p>
          <Link
            href="/dashboard"
            className="mt-5 inline-flex min-h-[42px] items-center justify-center rounded-xl bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950"
          >
            Open Dashboard
          </Link>
        </div>
      ) : (
        <>
          <ClerkLoading>
            <div className="flex w-full max-w-md flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#111216] p-10 text-center shadow-2xl">
              <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
              <p className="mt-3 text-xs font-medium text-zinc-300">
                Loading Goldstream Sign-Up...
              </p>
            </div>
          </ClerkLoading>
          <ClerkLoaded>
            <ClerkSignedInRedirect to="/dashboard" />
            <SignUp
              path="/sign-up"
              routing="path"
              signInUrl="/sign-in"
              forceRedirectUrl="/dashboard"
              fallbackRedirectUrl="/dashboard"
              appearance={GOLDSTREAM_CLERK_APPEARANCE}
            />
          </ClerkLoaded>
        </>
      )}
    </div>
  );
}
