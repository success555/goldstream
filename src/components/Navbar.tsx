"use client";

import React from "react";
import Link from "next/link";
import { UserButton } from "@clerk/nextjs";
import {
  Sparkles,
  BookOpen,
  Radio,
  Layers,
  Settings,
  Activity,
  CreditCard,
  LogIn,
  LogOut,
  UserPlus,
  Shield,
  Users,
  Eye,
  Home,
  Coins,
  Tv,
} from "lucide-react";
import { performFullGoldstreamLogout } from "@/lib/clerk-client-auth";

export type AppTab =
  | "landing"
  | "overview"
  | "studio"
  | "pricing"
  | "tutorial"
  | "users"
  | "docs"
  | "websocket";

interface NavbarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  demoMode: boolean;
  hasServerKey: boolean;
  isAdmin: boolean;
  realIsAdmin: boolean;
  previewAsUser: boolean;
  onTogglePreviewAsUser: () => void;
  clerkConfigured: boolean;
  signedIn: boolean;
  creditBalance?: number | null;
  onOpenSettings: () => void;
}

export function Navbar({
  activeTab,
  onSelectTab,
  demoMode,
  hasServerKey,
  isAdmin,
  realIsAdmin,
  previewAsUser,
  onTogglePreviewAsUser,
  clerkConfigured,
  signedIn,
  creditBalance = 0,
  onOpenSettings,
}: NavbarProps) {
  const visibleItems: {
    id: AppTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
  }[] = !signedIn
    ? [
        { id: "landing", label: "Home", shortLabel: "Home", icon: Home },
        { id: "tutorial", label: "Tutorial & OBS", shortLabel: "OBS Guide", icon: Tv },
        { id: "pricing", label: "Pricing", shortLabel: "Pricing", icon: CreditCard },
      ]
    : isAdmin
    ? [
        { id: "overview", label: "Overview", shortLabel: "Home", icon: Layers },
        { id: "studio", label: "Dashboard", shortLabel: "Dashboard", icon: Sparkles },
        { id: "tutorial", label: "Tutorial & OBS", shortLabel: "OBS Guide", icon: Tv },
        { id: "pricing", label: "Pricing", shortLabel: "Pricing", icon: CreditCard },
        { id: "users", label: "Users", shortLabel: "Users", icon: Users },
        { id: "docs", label: "API Docs", shortLabel: "Docs", icon: BookOpen },
        { id: "websocket", label: "WS Lab", shortLabel: "WS Lab", icon: Radio },
      ]
    : [
        { id: "studio", label: "Dashboard", shortLabel: "Dashboard", icon: Sparkles },
        { id: "tutorial", label: "Tutorial & OBS", shortLabel: "OBS Guide", icon: Tv },
        { id: "pricing", label: "Pricing", shortLabel: "Pricing", icon: CreditCard },
      ];

  return (
    <>
      {/* Top Header (Desktop + Mobile) */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-[#09090b]/85 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-3 sm:px-6 lg:px-8">
          {/* Brand */}
          <button
            type="button"
            onClick={() =>
              onSelectTab(!signedIn ? "landing" : isAdmin ? "overview" : "studio")
            }
            className="flex items-center gap-2.5 text-left focus:outline-none"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 via-amber-500 to-orange-600 shadow-lg shadow-amber-500/20">
              <Activity className="h-5 w-5 text-zinc-950" />
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-base font-bold tracking-tight text-white sm:text-lg">
                  Goldstream
                </span>
                {isAdmin && (
                  <span className="hidden items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300 sm:inline-flex">
                    <Shield className="h-2.5 w-2.5" />
                    Admin
                  </span>
                )}
              </div>
              <p className="hidden text-[11px] text-zinc-400 xl:block">
                Real-Time Camera Stream Editing
              </p>
            </div>
          </button>

          {/* Desktop Center Nav */}
          <nav
            aria-label="Primary Navigation"
            className="hidden items-center gap-1 rounded-full border border-white/10 bg-zinc-900/70 p-1 md:flex"
          >
            {visibleItems.map((item) => {
              const Icon = item.icon;
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectTab(item.id)}
                  className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-all lg:px-3.5 lg:text-sm ${
                    isActive
                      ? "bg-gradient-to-r from-amber-400 to-amber-500 text-zinc-950 shadow-sm"
                      : "text-zinc-300 hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 lg:h-4 lg:w-4" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right Action Controls */}
          <div className="flex items-center gap-1.5 sm:gap-2">
            {realIsAdmin && signedIn && (
              <button
                type="button"
                onClick={onTogglePreviewAsUser}
                className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                  previewAsUser
                    ? "border-amber-500 bg-amber-500 text-zinc-950"
                    : "border-white/10 bg-zinc-900 text-zinc-200 hover:border-amber-500/40"
                }`}
                title="Switch between Admin View and Regular User View"
              >
                <Eye className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {previewAsUser ? "Back to Admin" : "User View"}
                </span>
              </button>
            )}

            {isAdmin && signedIn && (
              <button
                type="button"
                onClick={onOpenSettings}
                className="flex min-h-[36px] items-center gap-2 rounded-full border border-white/10 bg-zinc-900/90 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-500/40 hover:bg-zinc-800"
                title="Configure API Mode & Integrations"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    demoMode
                      ? "bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.8)]"
                      : hasServerKey
                      ? "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]"
                      : "bg-sky-400"
                  }`}
                />
                <span className="hidden lg:inline">
                  {demoMode ? "Demo Mode" : "Live API"}
                </span>
                <Settings className="h-3.5 w-3.5 text-zinc-400" />
              </button>
            )}

            {signedIn && (
              <button
                type="button"
                onClick={() => onSelectTab("pricing")}
                title="Available credit balance — click to view plans & add credits"
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-semibold text-amber-300 transition hover:border-amber-400/60 hover:bg-amber-500/20"
              >
                <Coins className="h-3.5 w-3.5 text-amber-400" />
                <span className="tabular-nums">
                  {(creditBalance ?? 0).toLocaleString()}
                </span>
                <span className="hidden text-amber-200/80 sm:inline">
                  credits
                </span>
              </button>
            )}

            {signedIn && clerkConfigured ? (
              <div className="flex items-center gap-1.5">
                <UserButton />
                <button
                  type="button"
                  onClick={() => void performFullGoldstreamLogout()}
                  title="Sign out & end all active sessions"
                  className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-white/15 bg-zinc-900 px-2.5 py-1 text-xs font-medium text-zinc-200 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Log Out</span>
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-1.5">
                <Link
                  href="/sign-in"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-zinc-900 px-3 py-1.5 text-xs font-semibold text-white transition hover:border-amber-500/40 hover:bg-zinc-800"
                >
                  <LogIn className="h-3.5 w-3.5 text-amber-400" />
                  Sign In
                </Link>
                <Link
                  href="/sign-up"
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-400 to-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:brightness-105"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  Sign Up
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="pb-safe fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#09090b]/95 backdrop-blur-xl md:hidden"
      >
        <div
          className={`gap-1 px-1 py-1.5 ${
            visibleItems.length <= 3
              ? "grid grid-cols-3"
              : "flex overflow-x-auto"
          }`}
        >
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`flex min-h-[48px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl px-2.5 py-1.5 text-[10px] font-medium transition ${
                  isActive
                    ? "bg-amber-500/15 text-amber-300"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${isActive ? "text-amber-400" : "text-zinc-400"}`}
                />
                <span className="truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </>
  );
}
