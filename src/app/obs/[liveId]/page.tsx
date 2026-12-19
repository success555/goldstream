"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import type { PublicObsSessionState } from "@/lib/obs-session-store";

async function waitForIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = 1500
): Promise<void> {
  if (pc.iceGatheringState === "complete") return;
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      pc.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    }, timeoutMs);
    const onChange = () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(timer);
        pc.removeEventListener("icegatheringstatechange", onChange);
        resolve();
      }
    };
    pc.addEventListener("icegatheringstatechange", onChange);
  });
}

function ObsDisplayInner() {
  const params = useParams<{ liveId: string }>();
  const searchParams = useSearchParams();
  const liveId = params?.liveId ?? "";
  const obsKey = searchParams.get("key") ?? "";
  const showHud = searchParams.get("hud") !== "0";

  const [session, setSession] = useState<PublicObsSessionState | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [unauthorized, setUnauthorized] = useState(false);
  const [hasLiveVideo, setHasLiveVideo] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const appliedOfferRef = useRef<string | null>(null);
  const requestedOfferRef = useRef(false);

  useEffect(() => {
    if (!liveId) return;
    let cancelled = false;
    const obsApiUrl = `/api/vidu/obs/${encodeURIComponent(liveId)}${
      obsKey ? `?key=${encodeURIComponent(obsKey)}` : ""
    }`;

    const cleanupPeer = () => {
      if (peerRef.current) {
        peerRef.current.close();
        peerRef.current = null;
      }
      appliedOfferRef.current = null;
      setHasLiveVideo(false);
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    };

    const handleSessionState = async (data: PublicObsSessionState) => {
      setSession(data);
      setNotFound(false);
      setUnauthorized(false);

      if (!data.active) {
        requestedOfferRef.current = false;
        cleanupPeer();
        return;
      }

      if (!data.obsOfferSdp && !requestedOfferRef.current) {
        requestedOfferRef.current = true;
        void fetch(obsApiUrl, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ obsNeedsOffer: true, obsKey }),
        }).catch(() => {});
      }

      if (data.obsOfferSdp && data.obsOfferSdp !== appliedOfferRef.current) {
        appliedOfferRef.current = data.obsOfferSdp;
        if (peerRef.current) {
          peerRef.current.close();
          peerRef.current = null;
        }
        try {
          const pc = new RTCPeerConnection({
            iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
          });
          peerRef.current = pc;

          pc.ontrack = (ev) => {
            const stream = ev.streams?.[0] ?? new MediaStream([ev.track]);
            if (videoRef.current) {
              videoRef.current.srcObject = stream;
              void videoRef.current.play().catch(() => {});
            }
            if (!cancelled) {
              setHasLiveVideo(true);
            }
          };

          pc.onconnectionstatechange = () => {
            if (
              pc.connectionState === "failed" ||
              pc.connectionState === "closed"
            ) {
              if (!cancelled) setHasLiveVideo(false);
            }
          };

          await pc.setRemoteDescription({
            type: "offer",
            sdp: data.obsOfferSdp,
          });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await waitForIceGatheringComplete(pc);

          if (pc.localDescription?.sdp && !cancelled) {
            await fetch(obsApiUrl, {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                obsAnswerSdp: pc.localDescription.sdp,
                obsNeedsOffer: false,
                obsKey,
              }),
            });
          }
        } catch {
          appliedOfferRef.current = null;
        }
      }
    };

    const loadSession = async () => {
      try {
        const res = await fetch(obsApiUrl, {
          cache: "no-store",
        });
        if (res.status === 401 || res.status === 403) {
          if (!cancelled) setUnauthorized(true);
          return;
        }
        if (!res.ok) {
          if (!cancelled) setNotFound(true);
          return;
        }
        const data = (await res.json()) as PublicObsSessionState;
        if (!cancelled) {
          await handleSessionState(data);
        }
      } catch {
        // Keep current frame on transient poll failure
      }
    };

    void loadSession();
    const interval = setInterval(loadSession, 1200);

    return () => {
      cancelled = true;
      clearInterval(interval);
      cleanupPeer();
    };
  }, [liveId, obsKey]);

  return (
    <div className="relative flex h-screen w-screen items-center justify-center overflow-hidden bg-black text-white">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted={false}
        className={`h-full w-full object-cover ${
          hasLiveVideo ? "block" : "hidden"
        }`}
      />

      {!hasLiveVideo && (
        <div className="relative z-10 px-6 text-center">
          <p className="text-sm font-semibold text-zinc-200">
            {unauthorized
              ? "Missing or invalid OBS stream key."
              : notFound
              ? `Waiting for Goldstream session "${liveId}"...`
              : session?.active
              ? "Connecting live transformed camera output..."
              : "Goldstream OBS Display Standby"}
          </p>
          <p className="mt-1.5 font-mono text-xs text-zinc-400">
            {unauthorized
              ? "Copy the full OBS Display Stream Link (including ?key=...) from Goldstream Studio."
              : session?.active
              ? "Keep the Goldstream Studio tab open while streaming transformed video to OBS."
              : "Start Live Transform in Goldstream Studio"}
          </p>
        </div>
      )}

      {showHud && (
        <div className="pointer-events-none absolute left-4 top-4 z-20 flex items-center gap-2 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 backdrop-blur-md">
          <span
            className={`h-2 w-2 rounded-full ${
              hasLiveVideo
                ? "animate-pulse bg-emerald-400"
                : session?.active
                ? "bg-amber-400"
                : "bg-zinc-500"
            }`}
          />
          <span className="font-mono text-[11px] font-semibold text-white">
            Goldstream OBS &bull; {liveId}
          </span>
          {session?.renderUid && (
            <span className="font-mono text-[10px] text-amber-300">
              {session.renderUid}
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
