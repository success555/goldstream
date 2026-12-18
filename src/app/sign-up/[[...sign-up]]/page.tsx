import React from "react";
import Link from "next/link";
import { SignUp } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/auth";

export default function SignUpPage() {
  const clerkReady = isClerkConfigured();

  return (
    <div className="gold-grid-bg flex min-h-screen flex-col items-center justify-center p-4">
      {clerkReady ? (
        <SignUp
          path="/sign-up"
          routing="path"
          signInUrl="/sign-in"
          forceRedirectUrl="/?tab=studio"
        />
      ) : (
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl">
          <h1 className="text-lg font-bold text-white">
            Clerk Sign-Up Not Configured Yet
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Add your Clerk keys to <code className="text-zinc-200">.env.local</code> and restart
            the server to enable user registration.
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
