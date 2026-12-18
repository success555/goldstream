import React from "react";
import Link from "next/link";
import { SignIn } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/auth";

export default function SignInPage() {
  const clerkReady = isClerkConfigured();

  return (
    <div className="gold-grid-bg flex min-h-screen flex-col items-center justify-center p-4">
      {clerkReady ? (
        <SignIn
          path="/sign-in"
          routing="path"
          signUpUrl="/sign-up"
          forceRedirectUrl="/?tab=studio"
        />
      ) : (
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl">
          <h1 className="text-lg font-bold text-white">
            Clerk Sign-In Not Configured Yet
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Add <code className="text-amber-300">NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY</code> and{" "}
            <code className="text-amber-300">CLERK_SECRET_KEY</code> to{" "}
            <code className="text-zinc-200">.env.local</code>, then restart the server. Once
            configured, users will redirect straight to the <strong>Live Studio</strong> after login.
          </p>
          <Link
            href="/?tab=studio"
            className="mt-5 inline-flex min-h-[42px] items-center justify-center rounded-xl bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950"
          >
            Return to Goldstream
          </Link>
        </div>
      )}
    </div>
  );
}
