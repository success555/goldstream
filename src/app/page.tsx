"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { LogIn, UserPlus, Sparkles, ShieldCheck, ArrowRight } from "lucide-react";
import { Navbar, type AppTab } from "@/components/Navbar";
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
  const requestedTab = searchParams.get("tab") as AppTab | null;

  const [activeTab, setActiveTab] = useState<AppTab>(
    requestedTab === "pricing" ? "pricing" : "studio"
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
        setSignedIn(Boolean(ctx?.signedIn));
        setSupabaseConfigured(Boolean(ctx?.supabaseConfigured));
        setResendConfigured(Boolean(ctx?.resendConfigured));

        const adminFlag = Boolean(ctx?.signedIn && ctx?.isAdmin);
        setRealIsAdmin(adminFlag);

        if (!adminFlag) {
          setActiveTab(requestedTab === "pricing" ? "pricing" : "studio");
        } else if (requestedTab) {
          setActiveTab(requestedTab);
        } else {
          setActiveTab("overview");
        }
      })
      .catch(() => {});
  }, [requestedTab]);

  const effectiveAdmin = realIsAdmin && !previewAsUser;
  const showAuthGate =
    clerkConfigured && !signedIn && activeTab !== "pricing";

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
        {showAuthGate ? (
          <section className="mx-auto my-6 max-w-2xl rounded-3xl border border-white/10 bg-[#111216] p-6 text-center shadow-2xl sm:p-10">
            <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
              <Sparkles className="h-3.5 w-3.5" />
              Goldstream Account Required
            </div>

            <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Sign In or Create Your Goldstream Account
            </h1>
            <p className="mx-auto mt-2 max-w-lg text-xs leading-relaxed text-zinc-400 sm:text-sm">
              Authenticate with <strong>Clerk</strong> to launch the{" "}
              <strong>Live Camera &rarr; Image Studio</strong>, upload your subject and background
              images, and generate your OBS display stream link.
            </p>

            <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
              <Link
                href="/sign-up"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-6 py-3 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/20 transition hover:brightness-105"
              >
                <UserPlus className="h-4 w-4" />
                Create Account (Sign Up)
              </Link>

              <Link
                href="/sign-in"
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-6 py-3 text-sm font-semibold text-white transition hover:border-amber-500/40 hover:bg-zinc-800"
              >
                <LogIn className="h-4 w-4 text-amber-400" />
                Sign In to Studio
              </Link>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-4 border-t border-white/10 pt-5 text-xs text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Redirects straight to Live Studio after login
              </span>
              <button
                type="button"
                onClick={() => setActiveTab("pricing")}
                className="inline-flex items-center gap-1 font-semibold text-amber-300 hover:text-amber-200"
              >
                View Monthly Plans
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </section>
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
