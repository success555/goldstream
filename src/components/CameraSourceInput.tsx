"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Video,
  VideoOff,
  RefreshCw,
  Mic,
  MicOff,
  AlertCircle,
} from "lucide-react";

export interface CameraStreamState {
  active: boolean;
  stream: MediaStream | null;
  deviceLabel: string;
  resolutionLabel: string;
  micEnabled: boolean;
}

interface CameraSourceInputProps {
  onStreamChange: (state: CameraStreamState) => void;
  releaseTrigger?: number;
}

export function CameraSourceInput({
  onStreamChange,
  releaseTrigger = 0,
}: CameraSourceInputProps) {
  const [active, setActive] = useState(false);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("user");
  const [micEnabled, setMicEnabled] = useState(true);
  const [deviceLabel, setDeviceLabel] = useState("System Default Camera");
  const [resolutionLabel, setResolutionLabel] = useState("1280×720");
  const [error, setError] = useState<string | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }
    setActive(false);
    onStreamChange({
      active: false,
      stream: null,
      deviceLabel,
      resolutionLabel,
      micEnabled,
    });
  };

  useEffect(() => {
    if (releaseTrigger > 0) {
      stopCamera();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [releaseTrigger]);

  useEffect(() => {
    const onLogout = () => stopCamera();
    window.addEventListener("goldstream:logout", onLogout);
    return () => {
      window.removeEventListener("goldstream:logout", onLogout);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const startCamera = async (nextFacing: "user" | "environment" = facingMode) => {
    setError(null);
    if (!navigator?.mediaDevices?.getUserMedia) {
      setError(
        "Camera access requires HTTPS or http://localhost in your browser."
      );
      return;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: nextFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: micEnabled
          ? {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            }
          : false,
      });

      streamRef.current = stream;
      const videoTrack = stream.getVideoTracks()[0];
      const settings = videoTrack?.getSettings?.();
      const label = videoTrack?.label
        ? `Default (${videoTrack.label})`
        : "System Default Camera";
      const resText =
        settings?.width && settings?.height
          ? `${settings.width}×${settings.height}`
          : "720p";

      setDeviceLabel(label);
      setResolutionLabel(resText);
      setActive(true);

      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
      }

      onStreamChange({
        active: true,
        stream,
        deviceLabel: label,
        resolutionLabel: resText,
        micEnabled,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Permission denied for device default camera."
      );
    }
  };

  const handleFlipCamera = () => {
    const next = facingMode === "user" ? "environment" : "user";
    setFacingMode(next);
    if (active) {
      void startCamera(next);
    }
  };

  const handleToggleMic = () => {
    const nextMic = !micEnabled;
    setMicEnabled(nextMic);
    if (streamRef.current) {
      const audioTracks = streamRef.current.getAudioTracks();
      audioTracks.forEach((t) => {
        t.enabled = nextMic;
      });
      onStreamChange({
        active,
        stream: streamRef.current,
        deviceLabel,
        resolutionLabel,
        micEnabled: nextMic,
      });
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <label className="block text-xs font-medium text-zinc-300">
          Source Video (Device Default Camera)
        </label>
        <span className="rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[10px] text-amber-300">
          {active ? resolutionLabel : "Default Cam"}
        </span>
      </div>

      <div className="rounded-xl border border-white/10 bg-zinc-950 p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                active
                  ? "bg-emerald-500/15 text-emerald-400"
                  : "bg-white/5 text-zinc-400"
              }`}
            >
              {active ? (
                <Video className="h-4 w-4" />
              ) : (
                <VideoOff className="h-4 w-4" />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-white">
                {deviceLabel}
              </p>
              <p className="text-[11px] text-zinc-400">
                {active
                  ? "Capturing live default camera feed"
                  : "Tap Enable Camera to stream live source"}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {!active ? (
              <button
                type="button"
                onClick={() => startCamera(facingMode)}
                className="min-h-[36px] rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:brightness-105"
              >
                Enable Camera
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleToggleMic}
                  title={micEnabled ? "Mute mic" : "Unmute mic"}
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                >
                  {micEnabled ? (
                    <Mic className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <MicOff className="h-3.5 w-3.5 text-rose-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleFlipCamera}
                  title="Flip front/rear camera"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-200 hover:bg-white/10"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="min-h-[36px] rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
                >
                  Stop
                </button>
              </>
            )}
          </div>
        </div>

        {/* Compact Source Thumbnail Preview */}
        {active && (
          <div className="mt-3 overflow-hidden rounded-lg border border-white/10 bg-black">
            <video
              ref={videoPreviewRef}
              autoPlay
              playsInline
              muted
              className="aspect-video w-full object-cover"
            />
          </div>
        )}
      </div>

      {error && (
        <p className="flex items-center gap-1.5 text-[11px] text-rose-300">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          {error}
        </p>
      )}
    </div>
  );
}
