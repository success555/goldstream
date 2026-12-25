"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Loader2, LogIn, UserPlus } from "lucide-react";
import { Navbar, type AppTab } from "@/components/Navbar";
import { LandingPageSection } from "@/components/LandingPageSection";
import { OverviewSection } from "@/components/OverviewSection";
import { StudioSection } from "@/components/StudioSection";
import { AccountHistorySection } from "@/components/AccountHistorySection";
import { PricingSection } from "@/components/PricingSection";
import { TutorialSection } from "@/components/TutorialSection";
import { UsersSection } from "@/components/UsersSection";
import { ApiDocsSection } from "@/components/ApiDocsSection";
import { WebSocketLabSection } from "@/components/WebSocketLabSection";
import { SettingsModal } from "@/components/SettingsModal";
import { ClerkClientSync } from "@/components/ClerkClientSync";
import { ReferralCaptureSync } from "@/components/ReferralCaptureSync";
import {
  authFetch,
  performFullGoldstreamLogout,
} from "@/lib/clerk-client-auth";
import type { GoldstreamSessionContext } from "@/lib/auth";
import type { StudioDefaults } from "@/lib/studio-defaults";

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
      if (requestedTab === "pricing" || requestedTab === "tutorial") {
        return requestedTab;
      }
      return "landing";
    }
    if (!initialAdmin) {
      if (
        requestedTab === "history" ||
        requestedTab === "pricing" ||
        requestedTab === "tutorial"
      ) {
        return requestedTab;
      }
      return defaultSignedInTab;
    }
    if (requestedTab && requestedTab !== "landing") {
      return requestedTab;
    }
    return defaultSignedInTab;
  });

  const [demoMode, setDemoMode] = useState(!initialViduHasKey);
  const [studioDefaults, setStudioDefaults] = useState<StudioDefaults>({
    model: "vidu-s3",
    resolution: "720p",
    demoMode: !initialViduHasKey,
    enhancePrompt: false,
    customPrompt: "",
  });
  const [hasServerKey, setHasServerKey] = useState(initialViduHasKey);
  const [realIsAdmin, setRealIsAdmin] = useState(initialAdmin);
  const [previewAsUser, setPreviewAsUser] = useState(false);
  const [clerkConfigured, setClerkConfigured] = useState(
    initialContext.clerkConfigured
  );
  const [signedIn, setSignedIn] = useState(initialSignedIn);
  const [currentUserId, setCurrentUserId] = useState<string | null>(
    initialContext.user?.clerkUserId ?? null
  );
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
  const [tutorialStartEditing, setTutorialStartEditing] = useState(false);
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(
    Boolean(initialContext.emailVerificationRequired)
  );
  const [accountLocked, setAccountLocked] = useState(
    Boolean(initialContext.accountLocked)
  );
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [creditBalance, setCreditBalance] = useState<number>(
    Number(
      initialContext.profile?.credits_balance ??
        initialContext.fallbackBilling?.creditsBalance ??
        0
    )
  );

  const handleClerkClientSync = useCallback(
    (state: {
      isLoaded: boolean;
      isSignedIn: boolean;
      isAdmin: boolean;
      userId?: string | null;
      emailVerificationRequired?: boolean;
      pendingEmail?: string | null;
    }) => {
      setClientAuthLoaded(state.isLoaded);
      setSignedIn(state.isSignedIn);
      setRealIsAdmin(state.isAdmin);
      if (state.userId !== undefined) {
        setCurrentUserId(state.userId);
      }
      setEmailVerificationRequired(Boolean(state.emailVerificationRequired));
      if (state.pendingEmail !== undefined) {
        setPendingEmail(state.pendingEmail);
      }

      if (state.isSignedIn) {
        setActiveTab((prev) => {
          if (prev === "landing") return defaultSignedInTab;
          if (
            !state.isAdmin &&
            !["studio", "history", "pricing", "tutorial"].includes(prev)
          ) {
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
        setEmailVerificationRequired(Boolean(ctx?.emailVerificationRequired));
        setAccountLocked(Boolean(ctx?.accountLocked));
        const serverSignedIn = Boolean(ctx?.signedIn);
        setSupabaseConfigured(Boolean(ctx?.supabaseConfigured));
        setResendConfigured(Boolean(ctx?.resendConfigured));

        if (serverSignedIn) {
          setSignedIn(true);
          if (ctx?.user?.clerkUserId) {
            setCurrentUserId(String(ctx.user.clerkUserId));
          }
          const adminFlag = Boolean(ctx?.isAdmin);
          setRealIsAdmin(adminFlag);
          const bal =
            ctx?.profile?.credits_balance ??
            ctx?.fallbackBilling?.creditsBalance;
          if (typeof bal === "number") {
            setCreditBalance(bal);
          }
          setActiveTab((prev) => {
            if (requestedTab && requestedTab !== "landing") {
              if (
                !adminFlag &&
                !["studio", "history", "pricing", "tutorial"].includes(requestedTab)
              ) {
                return defaultSignedInTab;
              }
              return requestedTab;
            }
            if (prev === "landing") return defaultSignedInTab;
            return prev;
          });
        }
      })
      .catch(() => {});

    if (signedIn) {
      authFetch("/api/dashboard/credits", { cache: "no-store" })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (data && typeof data.creditBalance === "number") {
            setCreditBalance(data.creditBalance);
          }
        })
        .catch(() => {});
    }

    authFetch("/api/vidu/status", { cache: "no-store" })
      .then((res) => res.json())
      .then((data) => {
        if (typeof data?.has_server_key === "boolean") {
          setHasServerKey(data.has_server_key);
          if (!data.has_server_key) setDemoMode(true);
        }
        if (data?.default_host) {
          setCustomHost(data.default_host);
        }
      })
      .catch(() => {});

    authFetch("/api/studio-defaults", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.defaults) {
          setStudioDefaults(data.defaults);
          setDemoMode(Boolean(data.defaults.demoMode));
        }
      })
      .catch(() => {});
  }, [requestedTab, defaultSignedInTab, clientAuthLoaded, signedIn]);

  const effectiveAdmin = realIsAdmin && !previewAsUser;

  const handleLoggedOut = useCallback(() => {
    setSignedIn(false);
    setCurrentUserId(null);
    setRealIsAdmin(false);
    setPreviewAsUser(false);
    setEmailVerificationRequired(false);
    setAccountLocked(false);
    setPendingEmail(null);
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
    <div className="gold-grid-bg min-h-screen overflow-x-clip pb-24 md:pb-8">
      <ReferralCaptureSync />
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
        {accountLocked ? (
          <div className="mx-auto my-12 max-w-md rounded-2xl border border-rose-500/35 bg-[#111216] p-6 text-center shadow-2xl">
            <h1 className="text-lg font-bold text-white">
              Account Temporarily Locked
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-zinc-300">
              Too many failed sign-in or authentication attempts were detected. Wait until the lockout window expires or contact an administrator to unlock your account.
            </p>
            <div className="mt-5 flex justify-center">
              <button
                type="button"
                onClick={() => void performFullGoldstreamLogout()}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-white/15 bg-zinc-900 px-5 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : emailVerificationRequired ? (
          <div className="mx-auto my-12 max-w-md rounded-2xl border border-amber-500/35 bg-[#111216] p-6 text-center shadow-2xl">
            <h1 className="text-lg font-bold text-white">
              Verify Your Email Address
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-zinc-300">
              Email verification is required before opening Goldstream Dashboard.
              {pendingEmail
                ? ` Please check ${pendingEmail} for your verification code or link.`
                : " Please check your inbox for your verification code or link."}
            </p>
            <div className="mt-5 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl bg-amber-500 px-5 py-2 text-xs font-semibold text-zinc-950 hover:brightness-105"
              >
                I&apos;ve Verified &mdash; Refresh
              </button>
              <button
                type="button"
                onClick={() => void performFullGoldstreamLogout()}
                className="inline-flex min-h-[42px] items-center justify-center rounded-xl border border-white/15 bg-zinc-900 px-5 py-2 text-xs font-semibold text-white hover:bg-zinc-800"
              >
                Sign Out
              </button>
            </div>
          </div>
        ) : isDashboardRoute && !signedIn && clerkConfigured && !clientAuthLoaded ? (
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
          ) : activeTab === "tutorial" ? (
            <TutorialSection
              isAdmin={false}
              signedIn={false}
              onOpenStudio={() => setActiveTab("landing")}
            />
          ) : (
            <LandingPageSection
              onViewPricing={() => setActiveTab("pricing")}
              onOpenTutorial={() => setActiveTab("tutorial")}
            />
          )
        ) : (
          <>
            {activeTab === "overview" && effectiveAdmin && (
              <OverviewSection onNavigate={setActiveTab} />
            )}
            {(activeTab === "studio" ||
              (!effectiveAdmin &&
                activeTab !== "history" &&
                activeTab !== "pricing" &&
                activeTab !== "tutorial")) && (
              <StudioSection
                demoMode={demoMode}
                setDemoMode={effectiveAdmin ? setDemoMode : undefined}
                globalDefaults={studioDefaults}
                onGlobalDefaultsSaved={(next) => {
                  setStudioDefaults(next);
                  setDemoMode(Boolean(next.demoMode));
                }}
                isAdmin={effectiveAdmin}
                userId={currentUserId}
                customToken={customToken}
                customHost={customHost}
                onCreditsChange={setCreditBalance}
                onOpenTutorial={() => setActiveTab("tutorial")}
                onOpenReferrals={() => setActiveTab("pricing")}
                onOpenHistory={() => setActiveTab("history")}
              />
            )}
            {activeTab === "history" && (
              <AccountHistorySection
                onOpenStudio={() => setActiveTab("studio")}
                onOpenPricing={() => setActiveTab("pricing")}
              />
            )}
            {activeTab === "tutorial" && (
              <TutorialSection
                isAdmin={effectiveAdmin}
                signedIn={signedIn}
                startEditing={tutorialStartEditing}
                onConsumeStartEditing={() => setTutorialStartEditing(false)}
                onOpenStudio={() => setActiveTab("studio")}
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
                onEditTutorial={() => {
                  setTutorialStartEditing(true);
                  setActiveTab("tutorial");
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

      <footer className="mx-auto mt-8 max-w-7xl border-t border-white/10 px-4 py-6 text-center text-xs text-zinc-500 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-center gap-4">
          <Link href="/privacy" className="text-zinc-400 transition hover:text-amber-300">
            Privacy Policy
          </Link>
          <Link href="/disclaimer" className="text-zinc-400 transition hover:text-amber-300">
            Industry Disclaimer
          </Link>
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
        onSaveGlobalDefaults={
          effectiveAdmin
            ? async () => {
                const res = await authFetch("/api/studio-defaults", {
                  method: "PUT",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ demoMode }),
                });
                const data = await res.json().catch(() => ({}));
                if (res.ok && data?.defaults) {
                  setStudioDefaults(data.defaults);
                  setDemoMode(Boolean(data.defaults.demoMode));
                  return {
                    ok: true as const,
                    warning:
                      typeof data.warning === "string"
                        ? data.warning
                        : undefined,
                  };
                }
                return {
                  ok: false as const,
                  error:
                    typeof data?.error === "string"
                      ? data.error
                      : "Could not save global mode default.",
                };
              }
            : undefined
        }
      />
    </div>
  );
}
