"use client";

import React from "react";
import Link from "next/link";

export default function GoldstreamErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="gold-grid-bg flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl">
        <h1 className="text-lg font-bold text-white">
          Unable to Complete Request
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-zinc-400">
          An unexpected application error occurred. Please try again or return to the Goldstream home page.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2.5">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 hover:brightness-105"
          >
            Try Again
          </button>
          <Link
            href="/"
            className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-white/15 bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
          >
            Return Home
          </Link>
        </div>
      </div>
    </div>
  );
}
