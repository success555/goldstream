"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import type { ObsSessionState } from "@/lib/obs-session-store";

function ObsDisplayInner() {
  const params = useParams<{ liveId: string }>();
  const searchParams = useSearchParams();
  const liveId = params?.liveId ?? "";
  const showHud = searchParams.get("hud") !== "0";

  const [session, setSession] = useState<ObsSessionState | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!liveId) return;
    let cancelled = false;

    const loadSession = async () => {
      try {
        const res = await fetch(`/api/vidu/obs/${encodeURIComponent(liveId)}`, {
          cache: "no-store",
        });
        if (!res.ok) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const data = (await res.json()) as ObsSessionState;
        if (!cancelled) {
          setSession(data);
          setNotFound(false);
        }
      } catch {
        // Keep current frame on transient poll failure
      }
    };

    void loadSession();
    const interval = setInterval(loadSession, 1200);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      channel = new BroadcastChannel("goldstream-obs-sync");
      channel.onmessage = (ev) => {
        const incoming = ev.data as ObsSessionState | undefined;
        if (incoming?.liveId === liveId) {
          setSession(incoming);
          setNotFound(false);
        }
      };
    }

    return () => {
      cancelled = true;
      clearInterval(interval);
      channel?.close();
    };
  }, [liveId]);

  return (
    <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-black text-white">
      {session?.backgroundImageDataUri && (
        <img
          src={session.backgroundImageDataUri}
          alt="Output background"
          className="absolute inset-0 h-full w-full object-cover"
        />
      )}

      {session?.targetImageDataUri &&
        session.outputMode !== "background_only" && (
          <div className="relative z-10 flex h-full w-full items-center justify-center p-6">
            <img
              src={session.targetImageDataUri}
              alt="Target character output"
              className="max-h-full max-w-full rounded-2xl object-contain shadow-2xl"
            />
          </div>
        )}

      {!session?.backgroundImageDataUri &&
        (!session?.targetImageDataUri ||
          session.outputMode === "background_only") && (
          <div className="relative z-10 text-center">
            <p className="text-sm font-semibold text-zinc-300">
              {notFound
                ? `Waiting for Goldstream session "${liveId}"...`
                : session?.active
                ? "Goldstream OBS Output Active"
                : "Goldstream OBS Display Standby"}
            </p>
            <p className="mt-1 font-mono text-xs text-zinc-500">
              {session?.rtc?.render_uid
                ? `RTC render_uid: ${session.rtc.render_uid}`
                : "Start Live Transform in Goldstream Studio"}
            </p>
          </div>
        )}

      {showHud && (
        <div className="pointer-events-none absolute left-4 top-4 z-20 flex items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 backdrop-blur-md">
          <span
            className={`h-2 w-2 rounded-full ${
              session?.active ? "animate-pulse bg-emerald-400" : "bg-amber-400"
            }`}
          />
          <span className="font-mono text-[11px] font-semibold text-white">
            Goldstream OBS &bull; {liveId}
          </span>
          {session?.rtc?.render_uid && (
            <span className="font-mono text-[10px] text-amber-300">
              {session.rtc.render_uid}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export default function ObsDisplayPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen w-screen items-center justify-center bg-black text-xs text-zinc-400">
          Loading Goldstream OBS Display...
        </div>
      }
    >
      <ObsDisplayInner />
    </Suspense>
  );
}
