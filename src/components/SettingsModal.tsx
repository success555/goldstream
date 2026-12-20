"use client";

import React, { useState } from "react";
import { X, ShieldCheck, KeyRound, Server, Sparkles, Database, Mail, Users, Globe, Loader2 } from "lucide-react";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  demoMode: boolean;
  setDemoMode: (val: boolean) => void;
  hasServerKey: boolean;
  clerkConfigured: boolean;
  supabaseConfigured: boolean;
  resendConfigured: boolean;
  customToken: string;
  setCustomToken: (val: string) => void;
  customHost: string;
  setCustomHost: (val: string) => void;
  onSaveGlobalDefaults?: () => Promise<{
    ok: boolean;
    error?: string;
    warning?: string;
  }>;
}

export function SettingsModal({
  open,
  onClose,
  demoMode,
  setDemoMode,
  hasServerKey,
  clerkConfigured,
  supabaseConfigured,
  resendConfigured,
  customToken,
  setCustomToken,
  customHost,
  setCustomHost,
  onSaveGlobalDefaults,
}: SettingsModalProps) {
  const [savingGlobal, setSavingGlobal] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  if (!open) return null;

  const handleSaveGlobalClick = async () => {
    if (!onSaveGlobalDefaults) return;
    setSavingGlobal(true);
    setGlobalNotice(null);
    try {
      const res = await onSaveGlobalDefaults();
      if (res.ok) {
        setGlobalNotice({
          ok: true,
          message:
            res.warning ||
            `${demoMode ? "DEMO" : "LIVE"} mode saved as the default for all users.`,
        });
      } else {
        setGlobalNotice({
          ok: false,
          message: res.error || "Could not save global mode default.",
        });
      }
    } catch {
      setGlobalNotice({
        ok: false,
        message: "Network error saving global mode default.",
      });
    } finally {
      setSavingGlobal(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div className="w-full max-w-lg rounded-t-3xl border border-white/15 bg-[#111216] p-5 shadow-2xl sm:rounded-2xl sm:p-6">
        <div className="flex items-center justify-between border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 id="settings-modal-title" className="text-base font-semibold text-white">
                Goldstream Admin &amp; Stack Status
              </h2>
              <p className="text-xs text-zinc-400">
                Vidu, Clerk, Supabase &amp; Resend configuration
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-full text-zinc-400 transition hover:bg-white/10 hover:text-white"
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {/* Execution Mode Toggle */}
          <div className="rounded-xl border border-white/10 bg-zinc-900/70 p-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-medium text-white">
                  <Sparkles className="h-4 w-4 text-amber-400" />
                  Interactive Demo Mode
                </p>
                <p className="mt-0.5 text-xs text-zinc-400">
                  Simulate Vidu S3 responses locally without consuming credits.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDemoMode(!demoMode)}
                className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
                  demoMode ? "bg-amber-500" : "bg-zinc-700"
                }`}
                aria-pressed={demoMode}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${
                    demoMode ? "translate-x-6" : "translate-x-1"
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Stack Integration Status Grid */}
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/50 p-3">
              <ShieldCheck className={`h-4 w-4 shrink-0 ${hasServerKey ? "text-emerald-400" : "text-zinc-500"}`} />
              <div>
                <p className="font-semibold text-white">Vidu API</p>
                <p className="text-[11px] text-zinc-400">{hasServerKey ? "Key Loaded" : "Missing Key"}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/50 p-3">
              <Users className={`h-4 w-4 shrink-0 ${clerkConfigured ? "text-emerald-400" : "text-amber-400"}`} />
              <div>
                <p className="font-semibold text-white">Clerk Auth</p>
                <p className="text-[11px] text-zinc-400">{clerkConfigured ? "Connected" : "Set .env.local"}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/50 p-3">
              <Database className={`h-4 w-4 shrink-0 ${supabaseConfigured ? "text-emerald-400" : "text-amber-400"}`} />
              <div>
                <p className="font-semibold text-white">Supabase</p>
                <p className="text-[11px] text-zinc-400">{supabaseConfigured ? "Connected" : "Set .env.local"}</p>
              </div>
            </div>

            <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/50 p-3">
              <Mail className={`h-4 w-4 shrink-0 ${resendConfigured ? "text-emerald-400" : "text-amber-400"}`} />
              <div>
                <p className="font-semibold text-white">Resend</p>
                <p className="text-[11px] text-zinc-400">{resendConfigured ? "Connected" : "Set .env.local"}</p>
              </div>
            </div>
          </div>

          {/* Optional Session Token */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Optional Session Token (Authorization: Token vda_xxx)
            </label>
            <input
              type="password"
              value={customToken}
              onChange={(e) => setCustomToken(e.target.value)}
              placeholder="vda_..."
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
            />
          </div>

          {/* API Host */}
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300">
              <Server className="h-3.5 w-3.5 text-zinc-400" />
              Vidu API Host
            </label>
            <input
              type="url"
              value={customHost}
              onChange={(e) => setCustomHost(e.target.value)}
              placeholder={DEFAULT_VIDU_HOST}
              className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none"
            />
          </div>
        </div>

        {globalNotice && (
          <div
            className={`mt-4 rounded-xl border px-3 py-2 text-xs ${
              globalNotice.ok
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                : "border-rose-500/30 bg-rose-500/10 text-rose-300"
            }`}
          >
            {globalNotice.message}
          </div>
        )}

        <div className="mt-6 flex flex-wrap items-center justify-end gap-2 border-t border-white/10 pt-4">
          {onSaveGlobalDefaults && (
            <button
              type="button"
              disabled={savingGlobal}
              onClick={handleSaveGlobalClick}
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-60"
            >
              {savingGlobal ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Globe className="h-3.5 w-3.5" />
              )}
              Save Mode for All Users
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-5 py-2 text-sm font-semibold text-zinc-950 transition hover:brightness-105"
          >
            Save &amp; Return
          </button>
        </div>
      </div>
    </div>
  );
}
