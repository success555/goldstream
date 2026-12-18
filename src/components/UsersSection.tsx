"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Users,
  RefreshCw,
  Shield,
  User as UserIcon,
  Coins,
  AlertCircle,
  Loader2,
  Eye,
} from "lucide-react";
import type { AdminUserItem } from "@/app/api/admin/users/route";

interface UsersSectionProps {
  onPreviewUserView: () => void;
}

export function UsersSection({ onPreviewUserView }: UsersSectionProps) {
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [supabaseWarning, setSupabaseWarning] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        setError(data?.error || "Failed to load users");
      } else {
        setUsers(data.users || []);
        setSupabaseWarning(data.supabaseError || null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const handleAction = async (
    clerkUserId: string,
    payload: {
      role?: "admin" | "user";
      plan?: "standard" | "premium" | "ultimate";
      addCredits?: number;
    }
  ) => {
    setBusyId(clerkUserId);
    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clerkUserId, ...payload }),
      });
      if (res.ok) {
        await loadUsers();
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-amber-400" />
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Users &amp; Access Management
            </h1>
          </div>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            View signed-up Clerk &amp; Supabase users, assign paid plans, adjust credits, or preview the regular User page.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onPreviewUserView}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
          >
            <Eye className="h-4 w-4" />
            Preview User View (Live Studio)
          </button>

          <button
            type="button"
            onClick={() => loadUsers()}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-xl border border-white/15 bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {supabaseWarning && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <p className="font-semibold">Supabase SQL Schema Notice</p>
            <p className="mt-0.5 text-amber-200/80">
              Showing users from Clerk. Run <code>supabase/schema.sql</code> in your Supabase SQL Editor to store plans &amp; credits ({supabaseWarning}).
            </p>
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-[#111216] p-12 text-sm text-zinc-400">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-amber-400" />
          Loading users...
        </div>
      ) : users.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#111216] p-10 text-center">
          <p className="text-sm font-semibold text-white">No users found yet</p>
          <p className="mt-1 text-xs text-zinc-400">
            Users will appear here as soon as they sign up with Clerk (or when Clerk keys are active in this environment).
          </p>
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {users.map((u) => {
            const isBusy = busyId === u.clerkUserId;
            return (
              <div
                key={u.clerkUserId}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-[#111216] p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {u.fullName || u.email || u.clerkUserId}
                      </p>
                      <p className="truncate text-xs text-zinc-400">{u.email}</p>
                    </div>
                    <span
                      className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                        u.role === "admin"
                          ? "border border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border border-white/10 bg-white/5 text-zinc-300"
                      }`}
                    >
                      {u.role === "admin" ? (
                        <Shield className="h-2.5 w-2.5" />
                      ) : (
                        <UserIcon className="h-2.5 w-2.5" />
                      )}
                      {u.role}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-zinc-950 p-3 text-xs">
                    <div>
                      <p className="text-[10px] uppercase text-zinc-500">Plan</p>
                      <p className="mt-0.5 font-semibold capitalize text-white">
                        {u.activePlan}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] uppercase text-zinc-500">Credits</p>
                      <p className="mt-0.5 flex items-center gap-1 font-mono font-semibold text-amber-300">
                        <Coins className="h-3 w-3" />
                        {u.creditsBalance.toLocaleString()}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-2 border-t border-white/10 pt-3">
                  <div className="grid grid-cols-3 gap-1.5">
                    {(["standard", "premium", "ultimate"] as const).map((plan) => (
                      <button
                        key={plan}
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleAction(u.clerkUserId, { plan })}
                        className="rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-[10px] font-semibold capitalize text-zinc-200 transition hover:border-amber-500/40 hover:text-amber-300 disabled:opacity-50"
                      >
                        + {plan}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(u.clerkUserId, {
                          role: u.role === "admin" ? "user" : "admin",
                        })
                      }
                      className="flex-1 rounded-lg border border-white/10 bg-zinc-900 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-zinc-800 disabled:opacity-50"
                    >
                      {u.role === "admin" ? "Set as User" : "Make Admin"}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        handleAction(u.clerkUserId, { addCredits: 100 })
                      }
                      className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
                    >
                      +100 Credits
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
