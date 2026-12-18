import React, { Suspense } from "react";
import { redirect } from "next/navigation";
import { GoldstreamApp } from "@/components/GoldstreamApp";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { isSupabaseConfigured } from "@/lib/supabase";
import { isResendConfigured } from "@/lib/resend";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const ctx = await getGoldstreamSessionContext();
  if (ctx.clerkConfigured && !ctx.signedIn) {
    redirect("/sign-in");
  }

  const hasViduKey = Boolean(process.env.VIDU_API_KEY?.trim());
  const viduHost = process.env.VIDU_API_HOST?.trim() || DEFAULT_VIDU_HOST;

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
        initialSupabaseConfigured={isSupabaseConfigured()}
        initialResendConfigured={isResendConfigured()}
        defaultSignedInTab="studio"
      />
    </Suspense>
  );
}
