"use client";

import React, { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Navbar, type AppTab } from "@/components/Navbar";
import { LandingPageSection } from "@/components/LandingPageSection";
import { OverviewSection } from "@/components/OverviewSection";
import { StudioSection } from "@/components/StudioSection";
import { PricingSection } from "@/components/PricingSection";
import { UsersSection } from "@/components/UsersSection";
import { ApiDocsSection } from "@/components/ApiDocsSection";
import { WebSocketLabSection } from "@/components/WebSocketLabSection";
import { SettingsModal } from "@/components/SettingsModal";
import type { GoldstreamSessionContext } from "@/lib/auth";

interface GoldstreamAppProps {
  initialContext: GoldstreamSessionContext;
  initialViduHasKey: boolean;
  initialViduHost: string;
  initialSupabaseConfigured: boolean;
  initialResendConfigured: boolean;
  defaultSignedInTab?: AppTab;
}

export function GoldstreamApp({
  initialContext,
  initialViduHasKey,
  initialViduHost,
  initialSupabaseConfigured,
  initialResendConfigured,
  defaultSignedInTab = "studio",
}: GoldstreamAppProps) {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const requestedTab = (
    rawTab === "dashboard" ? "studio" : rawTab
  ) as AppTab | null;

  const initialSignedIn = initialContext.signedIn;
  const initialAdmin = Boolean(initialSignedIn && initialContext.isAdmin);

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (!initialSignedIn) {
      return requestedTab === "pricing" ? "pricing" : "landing";
    }
    if (!initialAdmin) {
      return requestedTab === "pricing" ? "pricing" : defaultSignedInTab;
    }
    if (requestedTab && requestedTab !== "landing") {
      return requestedTab;
    }
    return defaultSignedInTab;
  });

  const [demoMode, setDemoMode] = useState(!initialViduHasKey);
  const [hasServerKey, setHasServerKey] = useState(initialViduHasKey);
  const [realIsAdmin, setRealIsAdmin] = useState(initialAdmin);
  const [previewAsUser, setPreviewAsUser] = useState(false);
  const [clerkConfigured, setClerkConfigured] = useState(
    initialContext.clerkConfigured
  );
  const [signedIn, setSignedIn] = useState(initialSignedIn);
  const [supabaseConfigured, setSupabaseConfigured] = useState(
    initialSupabaseConfigured
  );
  const [resendConfigured, setResendConfigured] = useState(
    initialResendConfigured
  );

  const [customToken, setCustomToken] = useState("");
  const [customHost, setCustomHost] = useState(initialViduHost);
  const [settingsOpen, setSettingsOpen] = useState(false);

  // Keep client auth & status synced cleanly without cache
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" })
      .then((res) => res.json())
      .then((ctx) => {
        setClerkConfigured(Boolean(ctx?.clerkConfigured));
        const isSignedIn = Boolean(ctx?.signedIn);
        setSignedIn(isSignedIn);
        setSupabaseConfigured(Boolean(ctx?.supabaseConfigured));
        setResendConfigured(Boolean(ctx?.resendConfigured));

        const adminFlag = Boolean(isSignedIn && ctx?.isAdmin);
        setRealIsAdmin(adminFlag);

        if (!isSignedIn) {
          setActiveTab(requestedTab === "pricing" ? "pricing" : "landing");
        } else if (!adminFlag) {
          setActiveTab(requestedTab === "pricing" ? "pricing" : "studio");
        } else if (requestedTab && requestedTab !== "landing") {
          setActiveTab(requestedTab);
        }
      })
      .catch(() => {});

    fetch("/api/vidu/status", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (typeof data?.has_server_key === "boolean") {
          setHasServerKey(data.has_server_key);
          if (data.has_server_key) setDemoMode(false);
        }
        if (data?.default_host) {
          setCustomHost(data.default_host);
        }
      })
      .catch(() => {});
  }, [requestedTab]);

  const effectiveAdmin = realIsAdmin && !previewAsUser;

  const handleTogglePreviewAsUser = () => {
    const next = !previewAsUser;
    setPreviewAsUser(next);
    if (next) {
      setActiveTab("studio");
    } else {
      setActiveTab("overview");
    }
  };

  return (
    <div className="gold-grid-bg min-h-screen pb-20 md:pb-8">
      <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        demoMode={demoMode}
        hasServerKey={hasServerKey}
        isAdmin={effectiveAdmin}
        realIsAdmin={realIsAdmin}
        previewAsUser={previewAsUser}
        onTogglePreviewAsUser={handleTogglePreviewAsUser}
        clerkConfigured={clerkConfigured}
        signedIn={signedIn}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        {!signedIn ? (
          activeTab === "pricing" ? (
            <PricingSection onNavigate={setActiveTab} />
          ) : (
            <LandingPageSection onViewPricing={() => setActiveTab("pricing")} />
          )
        ) : (
          <>
            {activeTab === "overview" && effectiveAdmin && (
              <OverviewSection onNavigate={setActiveTab} />
            )}
            {(activeTab === "studio" ||
              (!effectiveAdmin && activeTab !== "pricing")) && (
              <StudioSection
                demoMode={demoMode}
                customToken={customToken}
                customHost={customHost}
              />
            )}
            {activeTab === "pricing" && (
              <PricingSection onNavigate={setActiveTab} />
            )}
            {activeTab === "users" && effectiveAdmin && (
              <UsersSection
                onPreviewUserView={() => {
                  setPreviewAsUser(true);
                  setActiveTab("studio");
                }}
              />
            )}
            {activeTab === "docs" && effectiveAdmin && (
              <ApiDocsSection
                demoMode={demoMode}
                customToken={customToken}
                customHost={customHost}
              />
            )}
            {activeTab === "websocket" && effectiveAdmin && (
              <WebSocketLabSection demoMode={demoMode} />
            )}
          </>
        )}
      </main>

      <footer className="mx-auto mt-8 max-w-7xl border-t border-white/10 px-4 py-6 text-center text-xs text-zinc-500 sm:flex sm:items-center sm:justify-between sm:px-6 lg:px-8">
        <p>Goldstream — Responsive Web &amp; Mobile Camera-to-Image Dashboard</p>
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
