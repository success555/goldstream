"use client";

import React from "react";

export default function GoldstreamGlobalErrorPage({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-screen items-center justify-center bg-[#09090b] px-4 text-zinc-100 antialiased">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl">
          <h1 className="text-lg font-bold text-white">
            Service Temporarily Unavailable
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-400">
            Please refresh the page to continue using Goldstream.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="mt-5 inline-flex min-h-[40px] items-center justify-center rounded-xl bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950 hover:brightness-105"
          >
            Reload App
          </button>
        </div>
      </body>
    </html>
  );
}
