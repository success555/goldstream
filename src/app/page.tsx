"use client";

import React, { Suspense, useEffect, useState } from "react";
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
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";

function HomePageInner() {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const requestedTab = (rawTab === "dashboard" ? "studio" : rawTab) as AppTab | null;

  const [activeTab, setActiveTab] = useState<AppTab>(
    requestedTab === "pricing" ? "pricing" : "landing"
  );
  const [demoMode, setDemoMode] = useState(true);
  const [hasServerKey, setHasServerKey] = useState(false);

  const [realIsAdmin, setRealIsAdmin] = useState(false);
  const [previewAsUser, setPreviewAsUser] = useState(false);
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
        const isSignedIn = Boolean(ctx?.signedIn);
        setSignedIn(isSignedIn);
        setSupabaseConfigured(Boolean(ctx?.supabaseConfigured));
        setResendConfigured(Boolean(ctx?.resendConfigured));

        const adminFlag = Boolean(isSignedIn && ctx?.isAdmin);
        setRealIsAdmin(adminFlag);

        if (!isSignedIn) {
          setActiveTab(requestedTab === "pricing" ? "pricing" : "landing");
        } else if (!adminFlag) {
          // Signed-in regular users go straight to Live Studio
          setActiveTab(requestedTab === "pricing" ? "pricing" : "studio");
        } else if (requestedTab && requestedTab !== "landing") {
          setActiveTab(requestedTab);
        } else {
          // Land signed-in admins on Live Studio by default too (Overview remains in nav)
          setActiveTab("studio");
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
