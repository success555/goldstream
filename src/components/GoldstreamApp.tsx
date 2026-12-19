"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2, LogIn, UserPlus } from "lucide-react";
import { Navbar, type AppTab } from "@/components/Navbar";
import { LandingPageSection } from "@/components/LandingPageSection";
import { OverviewSection } from "@/components/OverviewSection";
import { StudioSection } from "@/components/StudioSection";
import { PricingSection } from "@/components/PricingSection";
import { UsersSection } from "@/components/UsersSection";
import { ApiDocsSection } from "@/components/ApiDocsSection";
import { WebSocketLabSection } from "@/components/WebSocketLabSection";
import { SettingsModal } from "@/components/SettingsModal";
import { ClerkClientSync } from "@/components/ClerkClientSync";
import { authFetch } from "@/lib/clerk-client-auth";
import type { GoldstreamSessionContext } from "@/lib/auth";

interface GoldstreamAppProps {
  initialContext: GoldstreamSessionContext;
  initialViduHasKey: boolean;
  initialViduHost: string;
  initialSupabaseConfigured: boolean;
  initialResendConfigured: boolean;
  defaultSignedInTab?: AppTab;
  isDashboardRoute?: boolean;
}

export function GoldstreamApp({
  initialContext,
  initialViduHasKey,
  initialViduHost,
  initialSupabaseConfigured,
  initialResendConfigured,
  defaultSignedInTab = "studio",
  isDashboardRoute = false,
}: GoldstreamAppProps) {
  const searchParams = useSearchParams();
  const rawTab = searchParams.get("tab");
  const requestedTab = (
    rawTab === "dashboard" ? "studio" : rawTab
  ) as AppTab | null;

  const initialSignedIn = initialContext.signedIn;
  const initialAdmin = Boolean(initialSignedIn && initialContext.isAdmin);

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    if (!initialSignedIn && !isDashboardRoute) {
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
  const [clientAuthLoaded, setClientAuthLoaded] = useState(
    !initialContext.clerkConfigured
  );
  const [supabaseConfigured, setSupabaseConfigured] = useState(
    initialSupabaseConfigured
  );
  const [resendConfigured, setResendConfigured] = useState(
    initialResendConfigured
  );

  const [customToken, setCustomToken] = useState("");
  const [customHost, setCustomHost] = useState(initialViduHost);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [creditBalance, setCreditBalance] = useState<number>(
    Number(
      initialContext.profile?.credits_balance ??
        initialContext.fallbackBilling?.creditsBalance ??
        0
    )
  );

  const handleClerkClientSync = useCallback(
    (state: { isLoaded: boolean; isSignedIn: boolean; isAdmin: boolean }) => {
      setClientAuthLoaded(state.isLoaded);
      setSignedIn(state.isSignedIn);
      setRealIsAdmin(state.isAdmin);

      if (state.isSignedIn) {
        setActiveTab((prev) => {
          if (prev === "landing") return defaultSignedInTab;
          if (!state.isAdmin && !["studio", "pricing"].includes(prev)) {
            return "studio";
          }
          return prev;
        });
      }
    },
    [defaultSignedInTab]
  );

  useEffect(() => {
    authFetch("/api/auth/me", { cache: "no-store" })
      .then((res) => res.json())
      .then((ctx) => {
        setClerkConfigured(Boolean(ctx?.clerkConfigured));
        const serverSignedIn = Boolean(ctx?.signedIn);
        setSupabaseConfigured(Boolean(ctx?.supabaseConfigured));
        setResendConfigured(Boolean(ctx?.resendConfigured));

        if (serverSignedIn) {
          setSignedIn(true);
          const adminFlag = Boolean(ctx?.isAdmin);
          setRealIsAdmin(adminFlag);
          const bal =
            ctx?.profile?.credits_balance ??
            ctx?.fallbackBilling?.creditsBalance;
          if (typeof bal === "number") {
            setCreditBalance(bal);
          }
          setActiveTab((prev) => {
            if (requestedTab && requestedTab !== "landing") return requestedTab;
            if (prev === "landing") return defaultSignedInTab;
            return prev;
          });
        }
      })
      .catch(() => {});

    authFetch("/api/dashboard/credits", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.creditBalance === "number") {
          setCreditBalance(data.creditBalance);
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
  }, [requestedTab, defaultSignedInTab, clientAuthLoaded, signedIn]);

  const effectiveAdmin = realIsAdmin && !previewAsUser;

  const handleLoggedOut = useCallback(() => {
    setSignedIn(false);
    setRealIsAdmin(false);
    setPreviewAsUser(false);
    setCreditBalance(0);
    setCustomToken("");
    setSettingsOpen(false);
    setActiveTab("landing");
  }, []);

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
      {clerkConfigured && (
        <ClerkClientSync
          onSync={handleClerkClientSync}
          onLoggedOut={handleLoggedOut}
        />
      )}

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
        creditBalance={creditBalance}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <main className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
        {isDashboardRoute && !signedIn && clerkConfigured && !clientAuthLoaded ? (
          <div className="mx-auto my-12 flex max-w-md flex-col items-center justify-center rounded-2xl border border-white/10 bg-[#111216] p-10 text-center">
            <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
            <p className="mt-3 text-sm font-semibold text-white">
              Opening your Goldstream Dashboard...
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Verifying your Clerk session
            </p>
          </div>
        ) : isDashboardRoute && !signedIn && clerkConfigured && clientAuthLoaded ? (
          <div className="mx-auto my-12 max-w-md rounded-2xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl">
            <h1 className="text-lg font-bold text-white">
              Sign in to open your Dashboard
            </h1>
            <p className="mt-1.5 text-xs text-zinc-400">
              Your session is signed out. Sign in or create an account to continue.
            </p>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <Link
                href="/sign-in"
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </Link>
              <Link
                href="/sign-up"
                className="inline-flex min-h-[42px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-5 py-2 text-xs font-semibold text-white"
              >
                <UserPlus className="h-3.5 w-3.5 text-amber-400" />
                Sign Up
              </Link>
            </div>
          </div>
        ) : !signedIn && clerkConfigured ? (
          activeTab === "pricing" ? (
            <PricingSection
              onNavigate={setActiveTab}
              isAdmin={false}
              signedIn={false}
            />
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
                isAdmin={effectiveAdmin}
                customToken={customToken}
                customHost={customHost}
                onCreditsChange={setCreditBalance}
              />
            )}
            {activeTab === "pricing" && (
              <PricingSection
                onNavigate={setActiveTab}
                isAdmin={effectiveAdmin}
                signedIn={signedIn}
              />
            )}
            {activeTab === "users" && effectiveAdmin && (
              <UsersSection
                authReady={clientAuthLoaded}
                onPreviewUserView={() => {
                  setPreviewAsUser(true);
                  setActiveTab("studio");
                }}
                onCreditsUpdated={() => {
                  authFetch("/api/dashboard/credits", { cache: "no-store" })
                    .then((res) => (res.ok ? res.json() : null))
                    .then((data) => {
                      if (data && typeof data.creditBalance === "number") {
                        setCreditBalance(data.creditBalance);
                      }
                    })
                    .catch(() => {});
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
        <p>Goldstream — Real-Time Camera Transformation Studio</p>
        <div className="mt-2 flex flex-wrap items-center justify-center gap-4 sm:mt-0">
          <Link href="/privacy" className="text-zinc-400 transition hover:text-amber-300">
            Privacy Policy
          </Link>
          <Link href="/disclaimer" className="text-zinc-400 transition hover:text-amber-300">
            Industry Disclaimer
          </Link>
          {effectiveAdmin && (
            <span className="text-zinc-600">
              Vidu S3-Editing &bull; Clerk &bull; Supabase &bull; Bachs.io
            </span>
          )}
        </div>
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
