"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Navbar, type AppTab } from "@/components/Navbar";
import { OverviewSection } from "@/components/OverviewSection";
import { StudioSection } from "@/components/StudioSection";
import { PricingSection } from "@/components/PricingSection";
import { ApiDocsSection } from "@/components/ApiDocsSection";
import { WebSocketLabSection } from "@/components/WebSocketLabSection";
import { SettingsModal } from "@/components/SettingsModal";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";

function HomePageInner() {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab") as AppTab | null;

  const [activeTab, setActiveTab] = useState<AppTab>(requestedTab || "overview");
  const [demoMode, setDemoMode] = useState(true);
  const [hasServerKey, setHasServerKey] = useState(false);

  // Auth & Stack Status (defaults to current Admin view until Clerk user logs in)
  const [isAdmin, setIsAdmin] = useState(true);
  const [clerkConfigured, setClerkConfigured] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [supabaseConfigured, setSupabaseConfigured] = useState(false);
  const [resendConfigured, setResendConfigured] = useState(false);

  const [customToken, setCustomToken] = useState("");
  const [customHost, setCustomHost] = useState(DEFAULT_VIDU_HOST);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    fetch("/api/vidu/status")
      .then((res) => res.json())
      .then((data) => {
        if (data?.has_server_key) {
          setHasServerKey(true);
          setDemoMode(false);
        }
        if (data?.default_host) {
          setCustomHost(data.default_host);
        }
      })
      .catch(() => {});

    fetch("/api/auth/me")
      .then((res) => res.json())
      .then((ctx) => {
        setClerkConfigured(Boolean(ctx?.clerkConfigured));
        setSignedIn(Boolean(ctx?.signedIn));
        setSupabaseConfigured(Boolean(ctx?.supabaseConfigured));
        setResendConfigured(Boolean(ctx?.resendConfigured));

        const adminFlag = Boolean(ctx?.isAdmin);
        setIsAdmin(adminFlag);

        // After login or when in non-admin mode, ensure activeTab is never stuck on an admin-only tab
        if (!adminFlag) {
          setActiveTab(requestedTab === "pricing" ? "pricing" : "studio");
        } else if (requestedTab) {
          setActiveTab(requestedTab);
        }
      })
      .catch(() => {});
  }, [requestedTab]);

  return (
    <div className="gold-grid-bg min-h-screen pb-20 md:pb-8">
      <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        demoMode={demoMode}
        hasServerKey={hasServerKey}
        isAdmin={isAdmin}
        clerkConfigured={clerkConfigured}
        signedIn={signedIn}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        {activeTab === "overview" && isAdmin && (
          <OverviewSection onNavigate={setActiveTab} />
        )}
        {(activeTab === "studio" ||
          (!isAdmin && activeTab !== "pricing")) && (
          <StudioSection
            demoMode={demoMode}
            customToken={customToken}
            customHost={customHost}
          />
        )}
        {activeTab === "pricing" && (
          <PricingSection onNavigate={setActiveTab} />
        )}
        {activeTab === "docs" && isAdmin && (
          <ApiDocsSection
            demoMode={demoMode}
            customToken={customToken}
            customHost={customHost}
          />
        )}
        {activeTab === "websocket" && isAdmin && (
          <WebSocketLabSection demoMode={demoMode} />
        )}
      </main>

      <footer className="mx-auto mt-8 max-w-7xl border-t border-white/10 px-4 py-6 text-center text-xs text-zinc-500 sm:flex sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <p>Goldstream — Responsive Web &amp; Mobile Camera-to-Image Studio</p>
        <p className="mt-1 sm:mt-0">
          Powered by Vidu S3-Editing &bull; Clerk &bull; Supabase &bull; Resend
        </p>
      </footer>

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        demoMode={demoMode}
        setDemoMode={setDemoMode}
        hasServerKey={hasServerKey}
        clerkConfigured={clerkConfigured}
        supabaseConfigured={supabaseConfigured}
        resendConfigured={resendConfigured}
        customToken={customToken}
        setCustomToken={setCustomToken}
        customHost={customHost}
        setCustomHost={setCustomHost}
      />
    </div>
  );
}

export default function HomePage() {
  return (
    <Suspense
      fallback={
        <div className="gold-grid-bg flex min-h-screen items-center justify-center text-xs text-zinc-400">
          Loading Goldstream...
        </div>
      }
    >
      <HomePageInner />
    </Suspense>
  );
}
