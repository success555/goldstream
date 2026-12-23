"use client";

import { useEffect } from "react";
import { useSearchParams } from "next/navigation";

export function ReferralCaptureSync() {
  const searchParams = useSearchParams();
  const refCode = searchParams.get("ref")?.trim() || "";

  useEffect(() => {
    if (!refCode || !/^[A-Za-z0-9-]{4,24}$/.test(refCode)) return;
    void fetch("/api/referrals/capture", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: refCode }),
    }).catch(() => {});
  }, [refCode]);

  return null;
}
