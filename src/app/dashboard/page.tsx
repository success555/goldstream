import React, { Suspense } from "react";
import { GoldstreamApp } from "@/components/GoldstreamApp";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isResendConfigured } from "@/lib/resend";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";
import { hasAnyViduApiKey } from "@/lib/vidu-key-pool";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await getGoldstreamSessionContext();
  const hasViduKey = ctx.signedIn && hasAnyViduApiKey();
  const viduHost = ctx.isAdmin
    ? process.env.VIDU_API_HOST?.trim() || DEFAULT_VIDU_HOST
    : DEFAULT_VIDU_HOST;

  return (
    <Suspense
      fallback={
        <div className="gold-grid-bg flex min-h-screen items-center justify-center text-xs text-zinc-400">
          Loading Goldstream Dashboard...
        </div>
      }
    >
      <GoldstreamApp
        initialContext={ctx}
        initialViduHasKey={hasViduKey}
        initialViduHost={viduHost}
        initialSupabaseConfigured={ctx.signedIn && isSupabaseConfigured()}
        initialResendConfigured={ctx.signedIn && isResendConfigured()}
        defaultSignedInTab="studio"
        isDashboardRoute
      />
    </Suspense>
  );
}
