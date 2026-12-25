"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Play,
  Square,
  Wand2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Radio,
  Copy,
  Check,
  Video,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  Tv,
  Coins,
  Clock,
  History,
  CalendarClock,
  Bookmark,
  Trash2,
  Volume2,
  VolumeX,
  Globe,
  RotateCcw,
  Gift,
} from "lucide-react";
import type { DashboardCreditsSummary } from "@/app/api/dashboard/credits/route";
import { formatCreditDuration } from "@/lib/pricing";
import type { StudioDefaults } from "@/lib/studio-defaults";
import {
  ImageUploadField,
  type UploadedImageValue,
} from "@/components/ImageUploadField";
import { redactSensitiveLog } from "@/lib/log-redaction";
import { DEFAULT_VIDU_HOST } from "@/lib/vidu-docs";
import {
  CameraSourceInput,
  type CameraStreamState,
} from "@/components/CameraSourceInput";
import {
  connectViduEditingSocket,
  extractEditingSessionInfo,
  type ViduStreamSessionInfo,
} from "@/lib/vidu-editing-client";
import {
  connectAliRtcEditingStream,
  type AliRtcSessionHandle,
} from "@/lib/alirtc-client";
import type { ObsSessionState } from "@/lib/obs-session-store";
import {
  authFetch,
  registerActiveLiveId,
  unregisterActiveLiveId,
} from "@/lib/clerk-client-auth";
import {
  clearLegacyPresetLocalStorage,
  deleteUserAsset,
  deleteUserPreset,
  listUserSavedAssets,
  listUserSavedPresets,
  saveUserAsset,
  saveUserPreset,
  type LocalSavedImageRecord,
  type SavedStudioPresetRecord,
} from "@/lib/local-preset-store";

type OutputMode = "subject_and_bg" | "subject_only" | "background_only";

interface StudioSectionProps {
  demoMode: boolean;
  setDemoMode?: (val: boolean) => void;
  globalDefaults?: StudioDefaults;
  onGlobalDefaultsSaved?: (next: StudioDefaults) => void;
  isAdmin: boolean;
  userId?: string | null;
  customToken: string;
  customHost: string;
  onCreditsChange?: (balance: number) => void;
  onOpenTutorial?: () => void;
  onOpenReferrals?: () => void;
  onOpenHistory?: () => void;
}

interface ProxyResult {
  mode: string;
  status: number;
  latency_ms?: number;
  upstream_url?: string;
  obsAccessKey?: string;
  creditBalance?: number;
  maxSecondsRemaining?: number | null;
  data?: Record<string, unknown>;
  error?: string;
}

const DEFAULT_PROMPTS: Record<OutputMode, string> = {
  subject_and_bg:
    "Replace the camera person 1:1 with the exact person in <Image1> — identical face, eye shape, nose, jawline, hair, clothing, and seamless skin tone matched cleanly across the face, forehead, ears, neck, throat, wrists, and hands with zero camera skin bleed-through. Replace the scene completely with the static, locked background in <Image2>. Drive <Image1>'s face and body strictly from the camera: accurate real-time talking lip sync, teeth and mouth articulation, natural eye blinks, smooth head turns, and clean five-fingered hand gestures with crisp studio detail.",
  subject_only:
    "Replace the camera person 1:1 with the exact person in <Image1> — identical face, eye shape, nose, jawline, hair, clothing, and seamless skin tone matched cleanly across the face, forehead, ears, neck, throat, wrists, and hands with zero camera skin bleed-through. Drive <Image1>'s face and body strictly from the camera: accurate real-time talking lip sync, teeth and mouth articulation, natural eye blinks, smooth head turns, and clean five-fingered hand gestures with crisp studio detail.",
  background_only:
    "Keep the exact person on camera in the foreground with their exact identity, skin tone, real-time talking lip sync, eye blinks, head turns, and hand gestures preserved naturally, and completely replace only the background behind them with the completely static, motionless background in <Image1> locked with zero movement.",
};

const STATIC_BG_CONSTRAINT =
  " Keep the background image completely static, locked, and motionless with zero pan, zoom, shake, or background movement.";

function redactDataUrisForDisplay(obj: unknown): unknown {
  if (typeof obj === "string") {
    if (obj.startsWith("data:") && obj.length > 96) {
      const prefix = obj.slice(0, obj.indexOf(",") + 1);
      return `${prefix}<base64:${obj.length}_chars>`;
    }
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(redactDataUrisForDisplay);
  }
  if (obj && typeof obj === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj)) {
      out[k] = redactDataUrisForDisplay(v);
    }
    return out;
  }
  return obj;
}

export function StudioSection({
  demoMode,
  setDemoMode,
  globalDefaults,
  onGlobalDefaultsSaved,
  isAdmin,
  userId = null,
  customToken,
  customHost,
  onCreditsChange,
  onOpenTutorial,
  onOpenReferrals,
  onOpenHistory,
}: StudioSectionProps) {
  const [mobilePane, setMobilePane] = useState<"configure" | "preview">("configure");

  // Vidu S3-Editing state (default camera -> subject &/or background image)
  const [model, setModel] = useState<"vidu-s3" | "vidu-s2">(
    globalDefaults?.model ?? "vidu-s3"
  );
  const [outputMode, setOutputMode] = useState<OutputMode>("subject_and_bg");
  const [editType, setEditType] = useState("subject_replacement");
  const [prompt, setPrompt] = useState(DEFAULT_PROMPTS.subject_and_bg);
  const [targetImage, setTargetImage] = useState<UploadedImageValue | null>(null);
  const [backgroundImage, setBackgroundImage] =
    useState<UploadedImageValue | null>(null);
  const [resolution, setResolution] = useState<string>(
    globalDefaults?.resolution ?? "720p"
  );
  const [enhancePrompt, setEnhancePrompt] = useState<boolean>(
    Boolean(globalDefaults?.enhancePrompt ?? true)
  );
  const [savingGlobalDefaults, setSavingGlobalDefaults] = useState(false);
  const [presetSavedFeedback, setPresetSavedFeedback] = useState(false);
  const [globalDefaultsNotice, setGlobalDefaultsNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!globalDefaults) return;
    setModel(globalDefaults.model);
    setResolution(globalDefaults.resolution);
    setEnhancePrompt(Boolean(globalDefaults.enhancePrompt ?? true));
    if (globalDefaults.customPrompt?.trim()) {
      setPrompt(globalDefaults.customPrompt.trim());
    }
  }, [globalDefaults]);

  const trimmedPrompt = prompt.trim();
  const isUsingCustomPrompt = Boolean(
    trimmedPrompt &&
      !Object.values(DEFAULT_PROMPTS).some((preset) => preset === trimmedPrompt)
  );
  const effectiveCustomPrompt = isUsingCustomPrompt ? trimmedPrompt : "";

  const hasUnsavedGlobalDefaults = Boolean(
    isAdmin &&
      globalDefaults &&
      (model !== globalDefaults.model ||
        resolution !== globalDefaults.resolution ||
        demoMode !== globalDefaults.demoMode ||
        enhancePrompt !== Boolean(globalDefaults.enhancePrompt ?? true) ||
        effectiveCustomPrompt !== (globalDefaults.customPrompt?.trim() || ""))
  );

  const handleModelChange = (nextModel: "vidu-s3" | "vidu-s2") => {
    setModel(nextModel);
    if (
      nextModel === "vidu-s3" &&
      (resolution === "480p" || resolution === "540p")
    ) {
      setResolution("720p");
    }
  };

  const handleSaveGlobalDefaults = async (resetToFactory = false) => {
    if (!isAdmin) return;
    setSavingGlobalDefaults(true);
    setGlobalDefaultsNotice(null);
    try {
      const res = await authFetch("/api/studio-defaults", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          resetToFactory
            ? { reset: true }
            : {
                model,
                resolution,
                demoMode,
                enhancePrompt,
                customPrompt: effectiveCustomPrompt,
              }
        ),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.defaults) {
        setGlobalDefaultsNotice({
          ok: false,
          message:
            typeof data?.error === "string"
              ? data.error
              : "Could not save global studio defaults.",
        });
        return;
      }
      const saved = data.defaults as StudioDefaults;
      setModel(saved.model);
      setResolution(saved.resolution);
      setDemoMode?.(Boolean(saved.demoMode));
      setEnhancePrompt(Boolean(saved.enhancePrompt ?? true));
      setPrompt(saved.customPrompt?.trim() || DEFAULT_PROMPTS[outputMode]);
      onGlobalDefaultsSaved?.(saved);
      setGlobalDefaultsNotice({
        ok: true,
        message:
          typeof data?.warning === "string"
            ? data.warning
            : `Default saved for all users: ${saved.model} • ${saved.resolution} • ${
                saved.demoMode ? "DEMO" : "LIVE"
              } • ${saved.enhancePrompt ? "Auto-Rewrite" : "Strict Prompt"}`,
      });
    } catch {
      setGlobalDefaultsNotice({
        ok: false,
        message: "Network error saving global studio defaults.",
      });
    } finally {
      setSavingGlobalDefaults(false);
    }
  };

  const [cameraState, setCameraState] = useState<CameraStreamState>({
    active: false,
    stream: null,
    deviceLabel: "System Default Camera",
    resolutionLabel: "854×480 @ 24fps",
    micEnabled: true,
    qualityPreset: "balanced",
  });

  const [editingSession, setEditingSession] = useState<ViduStreamSessionInfo | null>(
    null
  );
  const [wsAcked, setWsAcked] = useState(false);
  const [wsLogs, setWsLogs] = useState<string[]>([]);
  const [originUrl, setOriginUrl] = useState("");
  const [copiedObs, setCopiedObs] = useState(false);

  const sourceStageVideoRef = useRef<HTMLVideoElement | null>(null);
  const outputVideoRef = useRef<HTMLVideoElement | null>(null);
  const socketHandleRef = useRef<{
    sendConfigUpdate: (
      nextPrompt: string,
      images: string[],
      nextModel?: "vidu-s3" | "vidu-s2",
      enhance?: boolean
    ) => void;
    close: () => void;
  } | null>(null);
  const aliRtcHandleRef = useRef<AliRtcSessionHandle | null>(null);
  const obsPeerRef = useRef<RTCPeerConnection | null>(null);
  const remoteAudioTrackRef = useRef<MediaStreamTrack | null>(null);

  const [validationError, setValidationError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [rtcJoined, setRtcJoined] = useState(false);
  const [remoteOutputActive, setRemoteOutputActive] = useState(false);
  const [releaseCameraTrigger, setReleaseCameraTrigger] = useState(0);
  const [showAdminStreamControls, setShowAdminStreamControls] = useState(false);
  const [obsAccessKey, setObsAccessKey] = useState<string | null>(null);
  const [result, setResult] = useState<ProxyResult | null>(null);
  const [copied, setCopied] = useState(false);
  const [creditsSummary, setCreditsSummary] =
    useState<DashboardCreditsSummary | null>(null);
  const [liveElapsedSec, setLiveElapsedSec] = useState(0);
  const [maxSessionSeconds, setMaxSessionSeconds] = useState<number | null>(
    null
  );
  const [outputAudioMuted, setOutputAudioMuted] = useState(true);
  const outputAudioMutedRef = useRef(true);
  const [likenessConsent, setLikenessConsent] = useState(false);
  const [savedPresets, setSavedPresets] = useState<SavedStudioPresetRecord[]>(
    []
  );
  const [savedAssets, setSavedAssets] = useState<LocalSavedImageRecord[]>([]);
  const sessionStartedAtRef = useRef<number | null>(null);
  const maxSessionSecondsRef = useRef<number | null>(null);
  const sessionFinalizedRef = useRef(false);
  const lastHeartbeatSecRef = useRef(0);
  const autoFailoverCountRef = useRef(0);
  const handleDispatchRef = useRef<(isAutoFailover?: boolean) => Promise<void>>(
    async () => {}
  );

  const loadCreditsSummary = async () => {
    try {
      const res = await authFetch("/api/dashboard/credits", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as DashboardCreditsSummary;
        setCreditsSummary(data);
        onCreditsChange?.(data.creditBalance);
      }
    } catch {
      // Keep default credits summary
    }
  };

  useEffect(() => {
    let cancelled = false;
    if (typeof window !== "undefined") {
      setOriginUrl(window.location.origin);
      clearLegacyPresetLocalStorage(userId);
      try {
        if (window.localStorage.getItem("goldstream:likeness-consent") === "1") {
          setLikenessConsent(true);
        }
      } catch {
        // Ignore storage read failures
      }
    }

    // Clear active workspace images when switching accounts or signing out
    setTargetImage(null);
    setBackgroundImage(null);
    setSavedPresets([]);
    setSavedAssets([]);

    if (userId) {
      void Promise.all([
        listUserSavedPresets(userId),
        listUserSavedAssets(userId),
      ]).then(([presets, assets]) => {
        if (cancelled) return;
        setSavedPresets(presets);
        setSavedAssets(assets);
      });
    }

    void loadCreditsSummary();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const handleSaveCurrentPreset = async () => {
    if (!userId) {
      setValidationError("Sign in to save personal image & background presets.");
      return;
    }
    if (!targetImage && !backgroundImage) {
      setValidationError(
        "Upload a Target Image or Background Image before saving a preset."
      );
      return;
    }
    const labelBase =
      targetImage?.fileName?.replace(/\.[^.]+$/, "") ||
      backgroundImage?.fileName?.replace(/\.[^.]+$/, "") ||
      "Preset";
    const updated = await saveUserPreset(userId, {
      id: `preset_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      label: labelBase.slice(0, 28),
      outputMode,
      targetImage,
      backgroundImage,
      savedAt: new Date().toISOString(),
    });
    if (updated.length > 0) {
      setSavedPresets(updated);
      setPresetSavedFeedback(true);
      setTimeout(() => setPresetSavedFeedback(false), 2500);
    }
    setValidationError(null);
  };

  const handleApplyPreset = (preset: SavedStudioPresetRecord) => {
    handleOutputModeChange(preset.outputMode);
    setTargetImage(preset.targetImage);
    setBackgroundImage(preset.backgroundImage);
    setValidationError(null);
  };

  const handleApplySavedSingleAsset = (
    assetType: "subject" | "background",
    image: UploadedImageValue
  ) => {
    if (assetType === "subject") {
      setTargetImage(image);
      if (outputMode === "background_only") {
        handleOutputModeChange("subject_only");
      }
    } else {
      setBackgroundImage(image);
      if (outputMode === "subject_only") {
        handleOutputModeChange("subject_and_bg");
      }
    }
    setValidationError(null);
  };

  const handleDeletePreset = async (presetId: string) => {
    if (!userId) return;
    setSavedPresets((prev) => prev.filter((p) => p.id !== presetId));
    await deleteUserPreset(userId, presetId);
  };

  const handleDeleteSavedAsset = async (id: string): Promise<void> => {
    if (!userId) return;
    setSavedAssets((prev) => prev.filter((a) => a.id !== id));
    await deleteUserAsset(userId, id);
  };

  const handleToggleOutputAudio = () => {
    const next = !outputAudioMuted;
    outputAudioMutedRef.current = next;
    setOutputAudioMuted(next);
    aliRtcHandleRef.current?.setOutputMuted(next);
  };

  useEffect(() => {
    if (sourceStageVideoRef.current && !rtcJoined) {
      sourceStageVideoRef.current.srcObject = cameraState.stream ?? null;
    }
  }, [cameraState.stream, mobilePane, rtcJoined]);

  const activeLiveIdRef = useRef<string | null>(null);
  const stopSessionRef = useRef<() => void>(() => {});

  useEffect(() => {
    activeLiveIdRef.current = editingSession?.liveId ?? null;
  }, [editingSession?.liveId]);

  useEffect(() => {
    const endActiveSessions = () => {
      stopSessionRef.current();
      setTargetImage(null);
      setBackgroundImage(null);
      setSavedPresets([]);
      setSavedAssets([]);
    };
    const onPageHide = () => {
      const liveId = activeLiveIdRef.current;
      socketHandleRef.current?.close();
      void aliRtcHandleRef.current?.disconnect();
      obsPeerRef.current?.close();
      if (liveId && typeof navigator !== "undefined" && navigator.sendBeacon) {
        navigator.sendBeacon(
          "/api/auth/logout-cleanup",
          new Blob(
            [JSON.stringify({ liveIds: [liveId], revokeAllClerkSessions: false })],
            { type: "application/json" }
          )
        );
      }
    };

    window.addEventListener("goldstream:logout", endActiveSessions);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("goldstream:logout", endActiveSessions);
      window.removeEventListener("pagehide", onPageHide);
      socketHandleRef.current?.close();
      void aliRtcHandleRef.current?.disconnect();
      obsPeerRef.current?.close();
    };
  }, []);

  // Relay live transformed video stream to /obs/[liveId] via WebRTC when requested
  useEffect(() => {
    if (!sessionActive || !remoteOutputActive || !editingSession?.liveId) return;
    const liveId = editingSession.liveId;
    let cancelled = false;
    let creatingOffer = false;

    const getCaptureStream = (): MediaStream | null => {
      const videoEl = outputVideoRef.current as
        | (HTMLVideoElement & {
            captureStream?: () => MediaStream;
            mozCaptureStream?: () => MediaStream;
          })
        | null;
      if (!videoEl) return null;
      let baseStream: MediaStream | null = null;
      if (videoEl.srcObject instanceof MediaStream) {
        baseStream = videoEl.srcObject;
      } else if (typeof videoEl.captureStream === "function") {
        baseStream = videoEl.captureStream();
      } else if (typeof videoEl.mozCaptureStream === "function") {
        baseStream = videoEl.mozCaptureStream();
      }
      if (!baseStream) return null;

      // Ensure OBS Browser Source receives live audio alongside video
      if (baseStream.getAudioTracks().length === 0) {
        const candidateAudio =
          remoteAudioTrackRef.current ||
          (cameraState.micEnabled ? cameraState.stream?.getAudioTracks()[0] : undefined);
        if (candidateAudio && candidateAudio.readyState === "live") {
          return new MediaStream([...baseStream.getVideoTracks(), candidateAudio]);
        }
      }
      return baseStream;
    };

    const pollObsSignals = async () => {
      try {
        const res = await authFetch(
          `/api/vidu/obs/${encodeURIComponent(liveId)}`,
          {
            cache: "no-store",
          }
        );
        if (!res.ok || cancelled) return;
        const obsState = (await res.json()) as ObsSessionState;

        if (obsState.obsNeedsOffer && !creatingOffer) {
          const stream = getCaptureStream();
          if (!stream) return;
          creatingOffer = true;
          try {
            obsPeerRef.current?.close();
            const pc = new RTCPeerConnection({
              iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
            });
            obsPeerRef.current = pc;
            for (const track of stream.getTracks()) {
              pc.addTrack(track, stream);
            }
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await new Promise<void>((resolve) => {
              if (pc.iceGatheringState === "complete") return resolve();
              const timer = setTimeout(resolve, 1500);
              pc.addEventListener(
                "icegatheringstatechange",
                () => {
                  if (pc.iceGatheringState === "complete") {
                    clearTimeout(timer);
                    resolve();
                  }
                },
                { once: true }
              );
            });
            if (pc.localDescription?.sdp && !cancelled) {
              await authFetch(`/api/vidu/obs/${encodeURIComponent(liveId)}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  obsOfferSdp: pc.localDescription.sdp,
                  obsAnswerSdp: null,
                  obsNeedsOffer: false,
                }),
              });
            }
          } finally {
            creatingOffer = false;
          }
        } else if (
          obsState.obsAnswerSdp &&
          obsPeerRef.current &&
          obsPeerRef.current.signalingState === "have-local-offer"
        ) {
          await obsPeerRef.current.setRemoteDescription({
            type: "answer",
            sdp: obsState.obsAnswerSdp,
          });
        }
      } catch {
        // Ignore transient OBS relay polling failures
      }
    };

    const timer = setInterval(pollObsSignals, 1400);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [sessionActive, remoteOutputActive, editingSession?.liveId]);

  const handleTargetImageChange = (next: UploadedImageValue | null) => {
    setTargetImage(next);
    if (next && userId) {
      void saveUserAsset(userId, "subject", next).then((updated) => {
        if (updated.length > 0) setSavedAssets(updated);
      });
    }
  };

  const handleBackgroundImageChange = (next: UploadedImageValue | null) => {
    setBackgroundImage(next);
    if (next && userId) {
      void saveUserAsset(userId, "background", next).then((updated) => {
        if (updated.length > 0) setSavedAssets(updated);
      });
    }
  };

  const appendWsLog = (entry: string) => {
    const time = new Date().toLocaleTimeString();
    setWsLogs((prev) => [`[${time}] ${redactSensitiveLog(entry)}`, ...prev].slice(0, 12));
  };

  const getActiveReferenceImages = (): string[] => {
    if (outputMode === "subject_only") {
      return targetImage ? [targetImage.dataUri] : [];
    }
    if (outputMode === "background_only") {
      return backgroundImage ? [backgroundImage.dataUri] : [];
    }
    const refs: string[] = [];
    if (targetImage) refs.push(targetImage.dataUri);
    if (backgroundImage) refs.push(backgroundImage.dataUri);
    return refs.slice(0, 2);
  };

  const getEffectivePrompt = (): string => {
    let basePrompt = prompt.trim();
    if (
      outputMode === "subject_and_bg" &&
      basePrompt === DEFAULT_PROMPTS.subject_and_bg
    ) {
      if (targetImage && !backgroundImage) {
        return DEFAULT_PROMPTS.subject_only;
      }
      if (!targetImage && backgroundImage) {
        return DEFAULT_PROMPTS.background_only;
      }
    }

    const hasBackground =
      outputMode === "background_only" ||
      (outputMode === "subject_and_bg" && Boolean(backgroundImage));
    if (
      hasBackground &&
      !/\b(static|motionless|stationary|locked)\b/i.test(basePrompt)
    ) {
      basePrompt = `${basePrompt}${STATIC_BG_CONSTRAINT}`.slice(0, 2000);
    }
    return basePrompt;
  };

  const handleOutputModeChange = (nextMode: OutputMode) => {
    setOutputMode(nextMode);
    setPrompt(DEFAULT_PROMPTS[nextMode]);
    if (nextMode === "background_only") {
      setEditType("background_replacement");
    } else {
      setEditType("subject_replacement");
    }
  };

  const syncObsDisplayState = async (
    liveId: string,
    active: boolean,
    sessionOverride?: ViduStreamSessionInfo | null
  ) => {
    const activeSession = sessionOverride ?? editingSession;
    const statePayload: ObsSessionState = {
      liveId,
      active,
      demoMode,
      model,
      outputMode,
      resolution,
      renderUid: activeSession?.renderUid,
      updatedAt: new Date().toISOString(),
    };

    try {
      const obsRes = await authFetch(
        `/api/vidu/obs/${encodeURIComponent(liveId)}`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          keepalive: !active,
          body: JSON.stringify(statePayload),
        }
      );
      if (obsRes.ok) {
        const saved = (await obsRes.json()) as { obsAccessKey?: string };
        if (saved.obsAccessKey) {
          setObsAccessKey(saved.obsAccessKey);
        }
      }
    } catch {
      // Ignore non-blocking OBS state sync errors
    }
  };

  const buildRequestBody = () => {
    const activeImages = getActiveReferenceImages();
    const effectivePrompt = getEffectivePrompt();
    if (model === "vidu-s2") {
      return {
        model: "vidu-s2",
        editing_type: editType,
        image_url: activeImages[0] ?? "",
        prompt: effectivePrompt,
        managed_rtc: { provider: "artc" },
        resolution,
      };
    }

    return {
      model: "vidu-s3",
      prompt: effectivePrompt,
      images: activeImages,
      enhance: enhancePrompt,
      managed_rtc: { provider: "artc" },
      resolution: resolution === "540p" ? "720p" : resolution,
    };
  };

  const handleDispatch = async (isAutoFailover = false) => {
    setValidationError(null);
    if (!isAutoFailover) {
      autoFailoverCountRef.current = 0;
    }

    if (!demoMode) {
      if (outputMode === "subject_only" && !targetImage) {
        setValidationError("Please upload a Target Subject Image.");
        return;
      }
      if (outputMode === "background_only" && !backgroundImage) {
        setValidationError("Please upload an Output Background Image.");
        return;
      }
      if (outputMode === "subject_and_bg" && !targetImage && !backgroundImage) {
        setValidationError(
          "Please upload at least a Target Subject Image or Output Background Image."
        );
        return;
      }
      if (!likenessConsent) {
        setValidationError(
          "Please confirm likeness authorization and content guidelines before going live."
        );
        return;
      }
    }

    if (socketHandleRef.current) {
      socketHandleRef.current.close();
      socketHandleRef.current = null;
    }
    if (aliRtcHandleRef.current) {
      await aliRtcHandleRef.current.disconnect();
      aliRtcHandleRef.current = null;
    }
    if (obsPeerRef.current) {
      obsPeerRef.current.close();
      obsPeerRef.current = null;
    }
    if (outputVideoRef.current) {
      outputVideoRef.current.srcObject = null;
    }
    remoteAudioTrackRef.current = null;
    setWsAcked(false);
    setRtcJoined(false);
    setRemoteOutputActive(false);
    setObsAccessKey(null);
    setWsLogs([]);

    setIsLoading(true);
    setMobilePane("preview");

    try {
      const res = await authFetch("/api/vidu/proxy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          method: "POST",
          path: "/live/v1/streams",
          body: buildRequestBody(),
          demoMode,
          customToken: isAdmin && customToken ? customToken : undefined,
          customHost:
            isAdmin && customHost && customHost !== DEFAULT_VIDU_HOST
              ? customHost
              : undefined,
        }),
      });
      const json = (await res.json()) as ProxyResult;
      setResult(json);

      if (res.ok && json.status >= 200 && json.status < 300) {
        if (json.obsAccessKey) {
          setObsAccessKey(json.obsAccessKey);
        }
        setSessionActive(true);
        // Credit billing timer stays paused until output video feed connects (remoteOutputActive)
        sessionStartedAtRef.current = null;
        sessionFinalizedRef.current = false;
        lastHeartbeatSecRef.current = 0;
        setLiveElapsedSec(0);
        const sessionBudget =
          demoMode || isAdmin
            ? null
            : typeof json.maxSecondsRemaining === "number"
            ? json.maxSecondsRemaining
            : typeof creditsSummary?.creditBalance === "number"
            ? creditsSummary.creditBalance
            : null;
        maxSessionSecondsRef.current = sessionBudget;
        setMaxSessionSeconds(sessionBudget);
        const parsedSession = extractEditingSessionInfo(
          json.data,
          customHost || undefined
        );
        if (parsedSession) {
          setEditingSession(parsedSession);
          registerActiveLiveId(parsedSession.liveId);
          void syncObsDisplayState(parsedSession.liveId, true, parsedSession);
          socketHandleRef.current = connectViduEditingSocket(
            parsedSession,
            demoMode,
            {
              onLog: appendWsLog,
              onAckSuccess: (isReconnect) => {
                setWsAcked(true);
                if (isReconnect && aliRtcHandleRef.current) {
                  appendWsLog(
                    "Control link restored cleanly—continuing active video stream."
                  );
                  return;
                }
                if (demoMode) {
                  if (outputVideoRef.current && cameraState.stream) {
                    outputVideoRef.current.srcObject = cameraState.stream;
                    void outputVideoRef.current.play().catch(() => {});
                    setRemoteOutputActive(true);
                  }
                  return;
                }

                if (!parsedSession.rtc) {
                  setValidationError(
                    "Vidu session did not include RTC room credentials. Please try again."
                  );
                  return;
                }

                // Release browser preview lock cleanly before AliRTC opens the device camera
                setReleaseCameraTrigger((prev) => prev + 1);
                setTimeout(() => {
                  if (!parsedSession.rtc) return;
                  void connectAliRtcEditingStream({
                    rtc: parsedSession.rtc,
                    renderUid: parsedSession.renderUid,
                    localVideoEl: sourceStageVideoRef.current,
                    remoteVideoEl: outputVideoRef.current,
                    publishAudio: cameraState.micEnabled,
                    initialOutputMuted: outputAudioMutedRef.current,
                    captureProfile: cameraState.qualityPreset,
                    onLog: appendWsLog,
                    onJoined: () => setRtcJoined(true),
                    onRemoteVideoActive: () => {
                      setRemoteOutputActive(true);
                      if (!sessionStartedAtRef.current) {
                        sessionStartedAtRef.current = Date.now();
                        lastHeartbeatSecRef.current = 0;
                        setLiveElapsedSec(0);
                      }
                    },
                    onRemoteVideoEnded: () => {
                      setRemoteOutputActive(false);
                      remoteAudioTrackRef.current = null;
                    },
                    onRemoteAudioTrack: (track) => {
                      remoteAudioTrackRef.current = track;
                    },
                    onDisconnected: (reason) => {
                      appendWsLog(`RTC disconnected: ${reason}`);
                      setRtcJoined(false);
                      setRemoteOutputActive(false);
                    },
                  })
                    .then((handle) => {
                      handle.setOutputMuted(outputAudioMutedRef.current);
                      aliRtcHandleRef.current = handle;
                    })
                    .catch((rtcErr) => {
                      const msg =
                        rtcErr instanceof Error
                          ? rtcErr.message
                          : "Failed to publish camera to Vidu AliRTC.";
                      appendWsLog(`RTC error: ${msg}`);
                      setValidationError(msg);
                      socketHandleRef.current?.close();
                      socketHandleRef.current = null;
                      setSessionActive(false);
                      setWsAcked(false);
                      setRtcJoined(false);
                    });
                }, 450);
              },
              onHangup: (reason) => {
                const elapsedSec = sessionStartedAtRef.current
                  ? Math.floor((Date.now() - sessionStartedAtRef.current) / 1000)
                  : 0;
                const userHasBudget =
                  isAdmin ||
                  maxSessionSecondsRef.current === null ||
                  elapsedSec < maxSessionSecondsRef.current;

                void aliRtcHandleRef.current?.disconnect();
                aliRtcHandleRef.current = null;
                if (obsPeerRef.current) {
                  obsPeerRef.current.close();
                  obsPeerRef.current = null;
                }
                if (outputVideoRef.current) {
                  outputVideoRef.current.srcObject = null;
                }
                remoteAudioTrackRef.current = null;
                unregisterActiveLiveId(parsedSession.liveId);
                void syncObsDisplayState(parsedSession.liveId, false, parsedSession);
                if (!demoMode) {
                  void finalizeSessionCredits(parsedSession.liveId);
                }
                sessionStartedAtRef.current = null;
                maxSessionSecondsRef.current = null;
                setMaxSessionSeconds(null);
                setLiveElapsedSec(0);
                setSessionActive(false);
                setWsAcked(false);
                setRtcJoined(false);
                setRemoteOutputActive(false);

                const lowerReason = (reason || "").toLowerCase();
                const isCreditOrRenderFailover =
                  !demoMode &&
                  userHasBudget &&
                  getActiveReferenceImages().length > 0 &&
                  autoFailoverCountRef.current < 3 &&
                  lowerReason !== "user_hangup" &&
                  !/audit_violation|content_safety|moderation/.test(lowerReason);

                if (isCreditOrRenderFailover) {
                  autoFailoverCountRef.current += 1;
                  appendWsLog(
                    `Upstream session ended (${reason || "exhausted"}). Switching to next available Vidu API key (#${autoFailoverCountRef.current})...`
                  );
                  setTimeout(() => {
                    void handleDispatchRef.current(true);
                  }, 600);
                  return;
                }

                if (reason && reason !== "user_hangup") {
                  setValidationError(
                    `Live stream ended (${reason}). Vidu's render node closed or timed out—click Start Live Transform to start a fresh session (720p + clear target photo recommended).`
                  );
                }
              },
              onError: (errMsg) => appendWsLog(`Error: ${errMsg}`),
              onClose: () => {
                setWsAcked(false);
                setRtcJoined(false);
                setRemoteOutputActive(false);
              },
            }
          );
        }
      } else {
        setSessionActive(false);
        const upstreamReason = (json.data as { reason?: string } | undefined)?.reason;
        const upstreamMsg = (json.data as { message?: string } | undefined)?.message;
        setValidationError(
          upstreamReason === "CreditInsufficient"
            ? isAdmin
              ? "Vidu account has insufficient credits (CreditInsufficient)."
              : "Streaming credits are currently unavailable. Please contact support or try again later."
            : upstreamMsg || json.error || "Unable to start live stream. Please try again."
        );
      }
    } catch (err) {
      setSessionActive(false);
      setResult({
        mode: demoMode ? "demo" : "live",
        status: 500,
        error: err instanceof Error ? err.message : "Network error",
      });
      if (!isAdmin) {
        setValidationError(
          err instanceof Error ? err.message : "Unable to start live stream."
        );
      }
    } finally {
      setIsLoading(false);
    }
  };

  handleDispatchRef.current = handleDispatch;

  const handlePushLiveTargetUpdate = () => {
    if (!socketHandleRef.current || !editingSession) return;
    socketHandleRef.current.sendConfigUpdate(
      getEffectivePrompt(),
      getActiveReferenceImages(),
      model,
      enhancePrompt
    );
    void syncObsDisplayState(editingSession.liveId, true, editingSession);
  };

  const finalizeSessionCredits = (liveId: string, elapsedOverride?: number) => {
    if (sessionFinalizedRef.current) return;
    sessionFinalizedRef.current = true;
    const elapsedSec =
      typeof elapsedOverride === "number"
        ? elapsedOverride
        : sessionStartedAtRef.current
        ? Math.max(1, Math.round((Date.now() - sessionStartedAtRef.current) / 1000))
        : 0;
    if (elapsedSec <= 0) return;

    void authFetch("/api/dashboard/credits", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        viduLiveId: liveId,
        durationSeconds: elapsedSec,
        model,
        outputMode,
        resolution,
        mode: "finalize",
      }),
    }).then(() => loadCreditsSummary());
  };

  const handleStopSession = (stopNotice?: string) => {
    if (socketHandleRef.current) {
      socketHandleRef.current.close();
      socketHandleRef.current = null;
    }
    if (aliRtcHandleRef.current) {
      void aliRtcHandleRef.current.disconnect();
      aliRtcHandleRef.current = null;
    }
    if (obsPeerRef.current) {
      obsPeerRef.current.close();
      obsPeerRef.current = null;
    }
    if (outputVideoRef.current) {
      outputVideoRef.current.srcObject = null;
    }
    remoteAudioTrackRef.current = null;
    if (editingSession) {
      unregisterActiveLiveId(editingSession.liveId);
      void syncObsDisplayState(editingSession.liveId, false, editingSession);
      if (!demoMode && sessionStartedAtRef.current) {
        finalizeSessionCredits(editingSession.liveId);
      }
    }
    sessionStartedAtRef.current = null;
    maxSessionSecondsRef.current = null;
    setMaxSessionSeconds(null);
    setLiveElapsedSec(0);
    setSessionActive(false);
    setWsAcked(false);
    setRtcJoined(false);
    setRemoteOutputActive(false);
    if (stopNotice) {
      setValidationError(stopNotice);
    }
  };

  stopSessionRef.current = () => handleStopSession();

  // Live per-second credit countdown + 15s server heartbeat + auto-cutoff at 0 credits
  // Starts only once the live transformed output feed actually connects (remoteOutputActive)
  useEffect(() => {
    if (!sessionActive || demoMode || !editingSession?.liveId || !remoteOutputActive) {
      return;
    }
    if (!sessionStartedAtRef.current) {
      sessionStartedAtRef.current = Date.now();
    }
    const liveId = editingSession.liveId;
    let cancelled = false;

    const timer = setInterval(() => {
      if (cancelled || !sessionStartedAtRef.current) return;
      const elapsedSec = Math.max(
        0,
        Math.floor((Date.now() - sessionStartedAtRef.current) / 1000)
      );
      setLiveElapsedSec(elapsedSec);

      const budget = maxSessionSecondsRef.current;
      if (!isAdmin && budget !== null && elapsedSec >= budget) {
        appendWsLog(
          "Goldstream credits exhausted (0 remaining). Stopping live stream..."
        );
        handleStopSession(
          "Your Goldstream credits ran out during the call, so the live stream was stopped automatically. Upgrade or top up your balance in Pricing to keep streaming."
        );
        return;
      }

      if (
        elapsedSec >= lastHeartbeatSecRef.current + 15 &&
        !sessionFinalizedRef.current
      ) {
        lastHeartbeatSecRef.current = elapsedSec;
        void authFetch("/api/dashboard/credits", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            viduLiveId: liveId,
            durationSeconds: elapsedSec,
            model,
            outputMode,
            resolution,
            mode: "heartbeat",
          }),
        })
          .then(async (res) => {
            if (!res.ok || cancelled) return;
            const data = (await res.json()) as {
              creditBalance?: number;
              exhausted?: boolean;
            };
            if (typeof data.creditBalance === "number") {
              const nextBal = data.creditBalance;
              setCreditsSummary((prev) =>
                prev ? { ...prev, creditBalance: nextBal } : prev
              );
              onCreditsChange?.(nextBal);
            }
            if (!isAdmin && data.exhausted && !sessionFinalizedRef.current) {
              appendWsLog(
                "Server confirmed 0 credits remaining. Ending live session..."
              );
              handleStopSession(
                "Your Goldstream credits ran out during the call, so the live stream was stopped automatically. Upgrade or top up your balance in Pricing to keep streaming."
              );
            }
          })
          .catch(() => {});
      }
    }, 1000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionActive, demoMode, editingSession?.liveId, remoteOutputActive, isAdmin]);

  const handleCopyJson = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(JSON.stringify(result, null, 2));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const obsDisplayUrl = editingSession
    ? `${originUrl}/obs/${editingSession.liveId}?hud=0${
        obsAccessKey ? `&key=${encodeURIComponent(obsAccessKey)}` : ""
      }`
    : "";

  const handleCopyObsUrl = async () => {
    if (!obsDisplayUrl) return;
    await navigator.clipboard.writeText(obsDisplayUrl);
    setCopiedObs(true);
    setTimeout(() => setCopiedObs(false), 1800);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Studio Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div>
          <div className="flex items-center gap-2">
            <Wand2 className="h-5 w-5 text-amber-400" />
            <h1 className="text-xl font-bold text-white sm:text-2xl">
              Goldstream Dashboard
            </h1>
          </div>
          <p className="mt-1 text-xs text-zinc-400 sm:text-sm">
            Capture your default camera, change subject &amp; background live, and send a clean OBS stream link for display.
          </p>
        </div>
        {onOpenReferrals && (
          <button
            type="button"
            onClick={onOpenReferrals}
            className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/20"
          >
            <Gift className="h-3.5 w-3.5" />
            Refer &amp; Earn
          </button>
        )}
      </div>

      {/* Credit Balance, All-Time Usage & Weekly Streamed Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-amber-500/25 bg-[#111216] p-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">
              Credit Balance
            </span>
            <Coins className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-mono text-2xl font-extrabold text-white">
              {(creditsSummary?.creditBalance ?? 0).toLocaleString()}
            </p>
            <span className="inline-flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 font-mono text-xs font-semibold text-amber-300">
              <Clock className="h-3 w-3 shrink-0" />
              {formatCreditDuration(creditsSummary?.creditBalance ?? 0)} available
            </span>
          </div>
          {creditsSummary?.balanceFrozen && !isAdmin ? (
            <p className="mt-1 text-[11px] font-semibold text-sky-300">
              Balance Frozen by Admin &bull; Contact support
            </p>
          ) : (
            <p className="mt-1 text-[11px] text-zinc-400">
              Plan:{" "}
              <span className="font-semibold capitalize text-amber-300">
                {creditsSummary?.activePlan && creditsSummary.activePlan !== "none"
                  ? creditsSummary.activePlan
                  : "No active plan"}
              </span>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenHistory?.()}
          className="rounded-2xl border border-white/10 bg-[#111216] p-4 text-left transition hover:border-amber-500/35"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">
              Credits Used (All Time)
            </span>
            <History className="h-4 w-4 text-sky-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-white">
            {(creditsSummary?.creditsUsedAllTime ?? 0).toLocaleString()}
          </p>
          <p className="mt-1 text-[11px] text-zinc-400">
            {formatCreditDuration(creditsSummary?.creditsUsedAllTime ?? 0)} streamed &bull;{" "}
            <span className="text-amber-300">View history &rarr;</span>
          </p>
        </button>

        <button
          type="button"
          onClick={() => onOpenHistory?.()}
          className="rounded-2xl border border-white/10 bg-[#111216] p-4 text-left transition hover:border-amber-500/35"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-zinc-400">
              Streamed This Week
            </span>
            <CalendarClock className="h-4 w-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-extrabold text-white">
            {(creditsSummary?.creditsStreamedThisWeek ?? 0).toLocaleString()}
          </p>
          <p className="mt-1 truncate text-[11px] text-zinc-400">
            Previous stream:{" "}
            <span className="font-mono font-semibold text-emerald-300">
              {(creditsSummary?.previousStreamCredits ?? 0).toLocaleString()} credits
            </span>
            {creditsSummary?.previousStreamAt
              ? ` (${new Date(creditsSummary.previousStreamAt).toLocaleDateString()})`
              : ""}
          </p>
        </button>
      </div>

      {/* Mobile Pane Switcher (Sticky below Navbar) */}
      <div className="sticky top-[4.25rem] z-30 grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-[#111216]/95 p-1 shadow-lg backdrop-blur-md lg:hidden">
        <button
          type="button"
          onClick={() => setMobilePane("configure")}
          className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
            mobilePane === "configure"
              ? "bg-amber-500/20 text-amber-300"
              : "text-zinc-400"
          }`}
        >
          1. Camera &amp; Images
        </button>
        <button
          type="button"
          onClick={() => setMobilePane("preview")}
          className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
            mobilePane === "preview"
              ? "bg-amber-500/20 text-amber-300"
              : "text-zinc-400"
          }`}
        >
          2. Output &amp; OBS Link
        </button>
      </div>

      {/* Split Workspace */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Camera + Target Subject & Output Background Controls */}
        <div
          className={`min-w-0 space-y-4 rounded-2xl border border-white/10 bg-[#111216] p-4 sm:p-5 lg:col-span-5 ${
            mobilePane === "configure" ? "block" : "hidden lg:block"
          }`}
        >
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <span className="text-xs font-semibold text-amber-300">
              Gold Stream Ai
            </span>
            {isAdmin && (
              <button
                type="button"
                onClick={() => setShowAdminStreamControls((prev) => !prev)}
                className="rounded-md border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-amber-500/40 hover:text-amber-300"
              >
                {showAdminStreamControls
                  ? "Hide Admin Controls"
                  : "Admin Controls"}
              </button>
            )}
          </div>

          <CameraSourceInput
            onStreamChange={setCameraState}
            releaseTrigger={releaseCameraTrigger}
          />

          {/* Output Mode Pills */}
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Output Transformation Mode
            </label>
            <div className="grid grid-cols-3 gap-1.5 rounded-xl border border-white/10 bg-zinc-950 p-1">
              {(
                [
                  { id: "subject_and_bg", label: "Both" },
                  { id: "subject_only", label: "Image" },
                  { id: "background_only", label: "Background" },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleOutputModeChange(item.id)}
                  className={`min-h-[36px] rounded-lg px-2 text-[11px] font-semibold transition ${
                    outputMode === item.id
                      ? "bg-amber-500 text-zinc-950"
                      : "text-zinc-300 hover:bg-white/5"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {outputMode !== "background_only" && (
            <ImageUploadField
              label="Target Subject Image"
              helperText="Upload character/avatar to translate the camera person into"
              value={targetImage}
              onChange={handleTargetImageChange}
            />
          )}

          {outputMode !== "subject_only" && (
            <ImageUploadField
              label="Output Background Image (Static — Change Live Anytime)"
              helperText="Upload a static scene/studio backdrop (kept locked & stationary in output)"
              value={backgroundImage}
              onChange={handleBackgroundImageChange}
            />
          )}

          {isAdmin && showAdminStreamControls && (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Model
                  </label>
                  <select
                    value={model}
                    onChange={(e) =>
                      handleModelChange(e.target.value as "vidu-s3" | "vidu-s2")
                    }
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                  >
                    <option value="vidu-s3">vidu-s3 (Recommended)</option>
                    <option value="vidu-s2">vidu-s2</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Resolution
                  </label>
                  <select
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                  >
                    {model === "vidu-s2" && <option value="540p">540p</option>}
                    <option value="720p">720p</option>
                    <option value="1080p">1080p</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Stream Mode
                  </label>
                  <select
                    value={demoMode ? "demo" : "live"}
                    onChange={(e) => setDemoMode?.(e.target.value === "demo")}
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                  >
                    <option value="live">LIVE</option>
                    <option value="demo">DEMO</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Prompt Enforcement
                  </label>
                  <select
                    value={enhancePrompt ? "rewrite" : "strict"}
                    onChange={(e) => setEnhancePrompt(e.target.value === "rewrite")}
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                  >
                    <option value="rewrite">Vidu Auto-Rewrite (Recommended)</option>
                    <option value="strict">Strict Literal</option>
                  </select>
                </div>
              </div>

              <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                      <Globe className="h-3.5 w-3.5 text-amber-400" />
                      Global Default for All Users
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Active global default:{" "}
                      <span className="font-mono text-zinc-200">
                        {globalDefaults?.model ?? "vidu-s3"} •{" "}
                        {globalDefaults?.resolution ?? "720p"} •{" "}
                        {(globalDefaults?.demoMode ?? demoMode) ? "DEMO" : "LIVE"} •{" "}
                        {globalDefaults?.enhancePrompt !== false ? "Auto-Rewrite" : "Strict Prompt"}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingGlobalDefaults}
                      onClick={() => void handleSaveGlobalDefaults(true)}
                      title="Reset global defaults"
                      className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-[11px] font-medium text-zinc-300 transition hover:bg-white/10 disabled:opacity-50"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                    <button
                      type="button"
                      disabled={savingGlobalDefaults}
                      onClick={() => void handleSaveGlobalDefaults(false)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-semibold text-zinc-950 transition hover:brightness-105 disabled:opacity-60"
                    >
                      {savingGlobalDefaults ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Check className="h-3 w-3" />
                      )}
                      {hasUnsavedGlobalDefaults
                        ? "Save as Default for All Users"
                        : "Saved as Default"}
                    </button>
                  </div>
                </div>
                {globalDefaultsNotice && (
                  <p
                    className={`mt-2 text-[11px] ${
                      globalDefaultsNotice.ok
                        ? "text-emerald-300"
                        : "text-rose-300"
                    }`}
                  >
                    {globalDefaultsNotice.message}
                  </p>
                )}
              </div>

              {model === "vidu-s2" && (
                <div>
                  <label className="mb-1 block text-xs font-medium text-zinc-300">
                    Transform Mode (vidu-s2 only)
                  </label>
                  <select
                    value={editType}
                    onChange={(e) => setEditType(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                  >
                    <option value="subject_replacement">subject_replacement</option>
                    <option value="background_replacement">background_replacement</option>
                    <option value="style_transfer">style_transfer</option>
                    <option value="virtual_try-on">virtual_try-on</option>
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-300">
                  Real-Time Translation Prompt
                </label>
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => setPrompt(e.target.value)}
                  className="w-full rounded-xl border border-white/10 bg-zinc-950 px-3 py-2.5 text-sm text-white focus:border-amber-500/60 focus:outline-none"
                />
              </div>
            </>
          )}

          {/* Highlighted Saved Images & Presets (Private to Signed-In User) */}
          {userId && (
            <div className="rounded-2xl border border-amber-500/40 bg-gradient-to-br from-amber-500/10 via-[#14151b] to-zinc-950 p-3.5 shadow-lg shadow-amber-500/5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-500/20 text-amber-300">
                    <Bookmark className="h-3.5 w-3.5" />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-amber-200">
                      Your Saved Images &amp; Presets
                    </p>
                    <p className="text-[10px] text-amber-200/70">
                      Highlighted below &bull; only visible to your account
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleSaveCurrentPreset}
                  className={`shrink-0 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition ${
                    presetSavedFeedback
                      ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-200"
                      : "border-amber-400/50 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30"
                  }`}
                >
                  {presetSavedFeedback ? "Saved ✓" : "+ Save Preset"}
                </button>
              </div>

              {(savedPresets.length > 0 || savedAssets.length > 0) ? (
                <div className="mt-3 space-y-3">
                  {/* Combo Presets */}
                  {savedPresets.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                        Saved Combos ({savedPresets.length})
                      </p>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {savedPresets.map((preset) => {
                          const thumbUri =
                            preset.targetImage?.dataUri ||
                            preset.backgroundImage?.dataUri ||
                            "";
                          const isSelected =
                            (preset.targetImage?.dataUri ?? null) ===
                              (targetImage?.dataUri ?? null) &&
                            (preset.backgroundImage?.dataUri ?? null) ===
                              (backgroundImage?.dataUri ?? null) &&
                            outputMode === preset.outputMode;
                          return (
                            <div
                              key={preset.id}
                              className={`group relative overflow-hidden rounded-xl border transition ${
                                isSelected
                                  ? "border-amber-400 bg-amber-500/20 ring-2 ring-amber-400/40"
                                  : "border-amber-500/25 bg-zinc-900/90 hover:border-amber-400/60"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => handleApplyPreset(preset)}
                                className="flex w-full items-center gap-2 p-2 pr-8 text-left"
                              >
                                {thumbUri && (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={thumbUri}
                                    alt={preset.label}
                                    className="h-10 w-10 shrink-0 rounded-lg border border-white/10 object-cover"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-[11px] font-semibold text-white">
                                    {preset.label}
                                  </p>
                                  <div className="mt-0.5 flex items-center gap-1">
                                    <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-300">
                                      {preset.outputMode === "subject_and_bg"
                                        ? "Both"
                                        : preset.outputMode === "subject_only"
                                        ? "Image"
                                        : "Background"}
                                    </span>
                                    {isSelected && (
                                      <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                                        ACTIVE
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeletePreset(preset.id)}
                                title="Remove saved preset"
                                className="absolute right-1.5 top-1.5 rounded bg-black/70 p-1 text-zinc-400 transition hover:text-rose-300"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Individual Saved Images & Background Images */}
                  {savedAssets.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                        Your Saved Image &amp; Background Gallery
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {savedAssets.slice(0, 9).map((item) => {
                          const isSelected =
                            item.assetType === "subject"
                              ? targetImage?.dataUri === item.image.dataUri
                              : backgroundImage?.dataUri === item.image.dataUri;
                          return (
                            <div
                              key={item.id}
                              className={`relative overflow-hidden rounded-xl border transition ${
                                isSelected
                                  ? "border-amber-400 bg-amber-500/20 ring-2 ring-amber-400/50"
                                  : "border-white/15 bg-zinc-900/90 hover:border-amber-400/60"
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  handleApplySavedSingleAsset(
                                    item.assetType,
                                    item.image
                                  )
                                }
                                className="block w-full text-left"
                              >
                                {/* eslint-disable-next-line @next/next/no-img-element */}
                                <img
                                  src={item.image.dataUri}
                                  alt={item.image.fileName}
                                  className="h-14 w-full object-cover"
                                />
                                <div className="flex items-center justify-between gap-1 px-1.5 py-1">
                                  <span
                                    className={`rounded px-1 py-0.5 text-[9px] font-bold uppercase ${
                                      item.assetType === "background"
                                        ? "bg-sky-500/20 text-sky-300"
                                        : "bg-amber-500/20 text-amber-300"
                                    }`}
                                  >
                                    {item.assetType === "background"
                                      ? "BG"
                                      : "IMG"}
                                  </span>
                                  {isSelected && (
                                    <span className="text-[9px] font-bold text-emerald-300">
                                      ACTIVE
                                    </span>
                                  )}
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  void handleDeleteSavedAsset(item.id)
                                }
                                title="Delete saved image"
                                className="absolute right-1 top-1 rounded bg-black/75 p-0.5 text-zinc-300 transition hover:text-rose-300"
                              >
                                <Trash2 className="h-2.5 w-2.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="mt-2 text-[11px] text-zinc-400">
                  Any target character or background image you upload will be
                  highlighted here privately for 1-click reuse.
                </p>
              )}
            </div>
          )}

          {!demoMode && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-white/10 bg-zinc-950/60 p-3 text-[11px] text-zinc-300">
              <input
                type="checkbox"
                checked={likenessConsent}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setLikenessConsent(checked);
                  try {
                    window.localStorage.setItem(
                      "goldstream:likeness-consent",
                      checked ? "1" : "0"
                    );
                  } catch {
                    // Ignore storage write errors
                  }
                }}
                className="mt-0.5 h-3.5 w-3.5 accent-amber-500"
              />
              <span>
                I confirm I am authorized to use the uploaded image/likeness and
                agree to follow content safety guidelines.
              </span>
            </label>
          )}

          {validationError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => void handleDispatch(false)}
              disabled={isLoading}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 px-4 py-2.5 text-sm font-semibold text-zinc-950 shadow-lg shadow-amber-500/15 transition hover:brightness-105 disabled:opacity-60"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              {demoMode ? "Run in Demo Mode" : "Start Live Transform"}
            </button>

            {sessionActive && wsAcked && (
              <button
                type="button"
                onClick={handlePushLiveTargetUpdate}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3.5 py-2.5 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Update Output / BG
              </button>
            )}

            {sessionActive && (
              <button
                type="button"
                onClick={() => handleStopSession()}
                className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2.5 text-sm font-semibold text-rose-300 transition hover:bg-rose-500/20"
              >
                <Square className="h-4 w-4" />
                Hangup
              </button>
            )}
          </div>
        </div>

        {/* Right: Dual-Feed Preview Stage, OBS Stream Link & JSON Inspector */}
        <div
          className={`min-w-0 space-y-4 lg:col-span-7 ${
            mobilePane === "preview" ? "block" : "hidden lg:block"
          }`}
        >
          <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111216]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <Radio
                  className={`h-4 w-4 ${
                    sessionActive ? "animate-pulse text-emerald-400" : "text-zinc-500"
                  }`}
                />
                <span className="text-xs font-semibold text-white">
                  Default Camera &rarr; Translated Output
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono text-[11px]">
                {sessionActive && !demoMode && (
                  <span
                    className={`rounded-md px-2 py-0.5 ${
                      !remoteOutputActive
                        ? "bg-white/5 text-amber-200"
                        : !isAdmin &&
                          maxSessionSeconds !== null &&
                          Math.max(0, maxSessionSeconds - liveElapsedSec) <= 30
                        ? "animate-pulse bg-amber-500/20 text-amber-300"
                        : "bg-white/5 text-zinc-200"
                    }`}
                  >
                    {!remoteOutputActive ? (
                      <>
                        CONNECTING
                        {!isAdmin && maxSessionSeconds !== null
                          ? ` • ${maxSessionSeconds}s ready`
                          : ""}
                      </>
                    ) : (
                      <>
                        {Math.floor(liveElapsedSec / 60)}:
                        {String(liveElapsedSec % 60).padStart(2, "0")}
                        {!isAdmin && maxSessionSeconds !== null
                          ? ` • ${Math.max(0, maxSessionSeconds - liveElapsedSec)}s left`
                          : ""}
                      </>
                    )}
                  </span>
                )}
                {isAdmin && wsAcked && (
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                    conn_init_ack
                  </span>
                )}
                {isAdmin && (
                  <select
                    aria-label="Default stream resolution"
                    title="Change stream resolution (click Set Default to apply for all users)"
                    value={resolution}
                    onChange={(e) => setResolution(e.target.value)}
                    className="cursor-pointer rounded-md border border-white/10 bg-zinc-900 px-2 py-0.5 font-mono text-[11px] text-zinc-200 transition hover:border-amber-500/40 focus:outline-none"
                  >
                    {model === "vidu-s2" && <option value="540p">540p</option>}
                    <option value="720p">720p</option>
                    <option value="1080p">1080p</option>
                  </select>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    onClick={() => setDemoMode?.(!demoMode)}
                    title="Click to switch between LIVE and DEMO mode"
                    className={`cursor-pointer rounded-md px-2 py-0.5 transition hover:brightness-110 ${
                      demoMode
                        ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
                        : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                    }`}
                  >
                    {demoMode ? "DEMO" : "LIVE"}
                  </button>
                )}
                {isAdmin && (
                  <button
                    type="button"
                    disabled={savingGlobalDefaults}
                    onClick={() => void handleSaveGlobalDefaults(false)}
                    title="Apply current resolution, model & LIVE/DEMO mode as the global default for all users"
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-sans text-[10px] font-semibold transition disabled:opacity-60 ${
                      hasUnsavedGlobalDefaults
                        ? "bg-amber-500 text-zinc-950 hover:brightness-105"
                        : "border border-white/10 bg-white/5 text-zinc-300 hover:border-amber-500/40 hover:text-amber-300"
                    }`}
                  >
                    {savingGlobalDefaults ? (
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    ) : (
                      <Globe className="h-2.5 w-2.5" />
                    )}
                    {hasUnsavedGlobalDefaults ? "Set Default" : "Default"}
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-3 bg-zinc-950 p-4">
              {isAdmin && globalDefaultsNotice && (
                <div
                  className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11px] ${
                    globalDefaultsNotice.ok
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                      : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  }`}
                >
                  <span>{globalDefaultsNotice.message}</span>
                  <button
                    type="button"
                    onClick={() => setGlobalDefaultsNotice(null)}
                    className="text-zinc-400 hover:text-white"
                  >
                    Dismiss
                  </button>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                {/* Source Default Camera Feed */}
                <div className="relative overflow-hidden rounded-xl border border-white/10 bg-[#0d0e13]">
                  <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-zinc-200">
                      <Video className="h-3.5 w-3.5 text-amber-400" />
                      Source: Default Camera
                    </span>
                    <span
                      className={`font-mono text-[10px] ${
                        cameraState.active || rtcJoined
                          ? "text-emerald-300"
                          : "text-zinc-500"
                      }`}
                    >
                      {rtcJoined ? "LIVE RTC" : cameraState.active ? "ACTIVE" : "OFF"}
                    </span>
                  </div>
                  <div className="relative flex aspect-video items-center justify-center bg-black">
                    <video
                      ref={sourceStageVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className={`h-full w-full object-cover ${
                        cameraState.active || rtcJoined ? "block" : "hidden"
                      }`}
                    />
                    {!cameraState.active && !rtcJoined && (
                      <p className="px-4 text-center text-xs text-zinc-500">
                        Click &ldquo;Enable Camera&rdquo; to preview your default camera before streaming.
                      </p>
                    )}
                  </div>
                </div>

                {/* Output: Real-Time Transformed Video Feed */}
                <div className="relative overflow-hidden rounded-xl border border-amber-500/30 bg-[#0d0e13]">
                  <div className="flex items-center justify-between border-b border-white/10 px-3 py-1.5 text-[11px]">
                    <span className="flex items-center gap-1.5 font-semibold text-amber-300">
                      <Wand2 className="h-3.5 w-3.5" />
                      Output: Live Transformed Video
                    </span>
                    <div className="flex items-center gap-2">
                      {!demoMode && (
                        <button
                          type="button"
                          onClick={handleToggleOutputAudio}
                          title={
                            outputAudioMuted
                              ? "Local speaker monitor muted to prevent mic echo (unmute only with headphones)"
                              : "Mute local speaker monitor (prevents speaker/mic echo)"
                          }
                          className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 transition hover:border-amber-500/40 hover:text-amber-300"
                        >
                          {outputAudioMuted ? (
                            <>
                              <VolumeX className="h-3 w-3 text-rose-300" />
                              Muted
                            </>
                          ) : (
                            <>
                              <Volume2 className="h-3 w-3 text-emerald-300" />
                              Audio
                            </>
                          )}
                        </button>
                      )}
                      <span className="font-mono text-[10px] text-emerald-300">
                        {remoteOutputActive
                          ? demoMode
                            ? "DEMO VIDEO"
                            : "LIVE VIDEO"
                          : rtcJoined
                          ? "RENDERING..."
                          : wsAcked
                          ? "JOINING RTC..."
                          : sessionActive
                          ? "INIT..."
                          : "STANDBY"}
                      </span>
                    </div>
                  </div>
                  <div className="relative flex aspect-video flex-col items-center justify-center overflow-hidden bg-black text-center">
                    <video
                      ref={outputVideoRef}
                      autoPlay
                      playsInline
                      muted={demoMode || outputAudioMuted}
                      className={`h-full w-full object-cover ${
                        remoteOutputActive ? "block" : "hidden"
                      }`}
                    />

                    {!remoteOutputActive && (
                      <div className="relative z-10 flex flex-col items-center justify-center px-4">
                        {sessionActive ? (
                          <>
                            <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                            <p className="mt-2.5 text-xs font-semibold text-white">
                              {rtcJoined
                                ? "Publishing camera — waiting for live transformed video..."
                                : wsAcked
                                ? "Connecting camera to Vidu live stream..."
                                : "Initializing live transform session..."}
                            </p>
                            {isAdmin && editingSession?.renderUid && (
                              <p className="mt-1 font-mono text-[10px] text-amber-300">
                                render_uid: {editingSession.renderUid}
                              </p>
                            )}
                          </>
                        ) : (
                          <>
                            <p className="text-xs font-medium text-zinc-200">
                              {targetImage || backgroundImage
                                ? "Target loaded. Click Start Live Transform to stream live camera video as this character."
                                : "Upload a target image and/or background to begin."}
                            </p>
                            {(targetImage || backgroundImage) && (
                              <p className="mt-1.5 text-[11px] text-zinc-400">
                                Output will display live video copying your camera movements &amp; expressions.
                              </p>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Mobile Live Controls Bar (visible on <lg preview tab so users can Hangup without switching tabs) */}
              {(sessionActive || validationError) && (
                <div className="space-y-2 lg:hidden">
                  {validationError && (
                    <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{validationError}</span>
                    </div>
                  )}
                  {sessionActive && (
                    <div className="flex flex-wrap gap-2">
                      {wsAcked && (
                        <button
                          type="button"
                          onClick={handlePushLiveTargetUpdate}
                          className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Update Output / BG
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleStopSession()}
                        className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
                      >
                        <Square className="h-3.5 w-3.5" />
                        Hangup
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* OBS Display Link Card */}
              <div className="rounded-xl border border-amber-500/25 bg-[#0d0e13] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Tv className="h-4 w-4 text-amber-400" />
                    <span className="text-xs font-semibold text-white">
                      OBS Studio Display Stream Link
                    </span>
                  </div>

                  {editingSession && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleCopyObsUrl}
                        className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1 text-[11px] font-semibold text-zinc-950 transition hover:brightness-105"
                      >
                        {copiedObs ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedObs ? "Copied Link" : "Copy OBS Link"}
                      </button>
                      <a
                        href={obsDisplayUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/10"
                      >
                        Open
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  )}
                </div>

                {editingSession ? (
                  <div className="mt-2 space-y-1.5">
                    <code className="block break-all rounded-lg border border-white/10 bg-black/60 px-3 py-2 font-mono text-[11px] text-amber-300">
                      {obsDisplayUrl}
                    </code>
                    <p className="text-[11px] text-zinc-400">
                      In OBS Studio: <strong>Sources &rarr; + &rarr; Browser</strong> &rarr; paste link (1280&times;720) &rarr; <strong>Start Virtual Camera</strong>.
                    </p>
                  </div>
                ) : (
                  <p className="mt-1.5 text-[11px] text-zinc-400">
                    Start a session to generate a borderless OBS Browser Source URL you can paste into OBS on any PC.
                  </p>
                )}
                {onOpenTutorial && (
                  <button
                    type="button"
                    onClick={onOpenTutorial}
                    className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:text-amber-200"
                  >
                    Step-by-step Tutorial &amp; OBS Setup Guide &rarr;
                  </button>
                )}
              </div>

              {isAdmin && wsLogs.length > 0 && (
                <div className="rounded-xl border border-white/10 bg-[#0d0e13] p-3">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                    Vidu S3-Editing Signaling Log (WSS conn_init &rarr; RTC)
                  </p>
                  <div className="max-h-28 space-y-1 overflow-y-auto font-mono text-[11px] text-emerald-300">
                    {wsLogs.map((line, idx) => (
                      <div key={idx}>{line}</div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* JSON Response Output (Admin Only) */}
          {isAdmin && (
            <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#111216]">
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div className="flex items-center gap-2">
                  {result?.error || (result && result.status >= 400) ? (
                    <AlertCircle className="h-4 w-4 text-rose-400" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  )}
                  <span className="text-xs font-semibold text-white">
                    API Proxy Response
                  </span>
                  {result && (
                    <span className="rounded bg-white/5 px-2 py-0.5 font-mono text-[11px] text-zinc-300">
                      HTTP {result.status}
                    </span>
                  )}
                </div>

                {result && (
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-zinc-300 transition hover:bg-white/10"
                  >
                    {copied ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    {copied ? "Copied" : "Copy"}
                  </button>
                )}
              </div>

              <pre className="max-h-80 overflow-x-auto overflow-y-auto bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-200">
                {result
                  ? JSON.stringify(redactDataUrisForDisplay(result), null, 2)
                  : JSON.stringify(
                      redactDataUrisForDisplay(buildRequestBody()),
                      null,
                      2
                    )}
              </pre>
              {!result && (
                <div className="border-t border-white/10 bg-zinc-900/50 px-4 py-2 text-[11px] text-zinc-400">
                  Showing live request payload preview (base64 strings abbreviated for readability).
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
