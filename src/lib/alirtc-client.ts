"use client";

const ALIRTC_SDK_URL =
  "https://g.alicdn.com/apsara-media-box/imp-web-rtc/7.1.9/aliyun-rtc-sdk.js";
const ALIRTC_SDK_INTEGRITY =
  "sha384-gsmtiwEetIBwVqc2+k54DXCI8jY1FToUBqL651e25rnYqrZfcbPQoYyEYI6kthUD";

export interface AliRtcCredentials {
  provider?: string;
  app_id?: string;
  channel_id?: string;
  user_id?: string;
  render_uid?: string;
  token?: string;
  token_expire_at?: string | number;
}

interface AliRtcEngineInstance {
  on: (event: string, cb: (...args: unknown[]) => void) => void;
  setChannelProfile?: (profile: string) => Promise<void> | void;
  setCameraCapturerConfiguration?: (config: {
    width?: number;
    height?: number;
    frameRate?: number;
    maxSendFrameRate?: number;
    bitrate?: number;
  }) => Promise<void> | void;
  setCameraCapturerContentHint?: (
    hint: "motion" | "detail" | "text"
  ) => Promise<void> | void;
  setPlayoutVolume?: (volume: number) => void;
  setRemoteAudioVolume?: (uid: string, volume: number) => void;
  getAudioTrack?: (uid?: string) => MediaStreamTrack | null | undefined;
  setDefaultPublishLocalAudioStream?: (enable: boolean) => Promise<void> | void;
  setDefaultPublishLocalVideoStream?: (enable: boolean) => Promise<void> | void;
  setDefaultSubscribeAllRemoteAudioStreams?: (
    enable: boolean
  ) => Promise<void> | void;
  setDefaultSubscribeAllRemoteVideoStreams?: (
    enable: boolean
  ) => Promise<void> | void;
  joinChannel: (authInfo: unknown, userName?: string) => Promise<void>;
  setLocalViewConfig?: (
    view: HTMLElement | string | null,
    streamType: number
  ) => Promise<void> | void;
  setRemoteViewConfig?: (
    view: HTMLElement | string | null,
    uid: string,
    streamType: number
  ) => Promise<void> | void;
  startPreview?: (streamType?: number) => Promise<void>;
  stopPreview?: () => Promise<void>;
  publishLocalVideoStream?: (enable: boolean) => Promise<void>;
  publishLocalAudioStream?: (enable: boolean) => Promise<void>;
  leaveChannel?: () => Promise<void>;
  destroy?: () => void;
}

interface AliRtcStatic {
  isSupported: () => Promise<{ support: boolean; reason?: string }>;
  setLogLevel?: (level: number) => void;
  getInstance: () => AliRtcEngineInstance;
}

declare global {
  interface Window {
    AliRtcEngine?: AliRtcStatic;
  }
}

let sdkLoadPromise: Promise<AliRtcStatic> | null = null;

export function loadAliRtcSdk(): Promise<AliRtcStatic> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("AliRTC SDK only runs in the browser."));
  }
  if (window.AliRtcEngine) {
    return Promise.resolve(window.AliRtcEngine);
  }
  if (sdkLoadPromise) {
    return sdkLoadPromise;
  }

  sdkLoadPromise = new Promise<AliRtcStatic>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[src="${ALIRTC_SDK_URL}"]`
    );
    if (existing) {
      existing.addEventListener("load", () => {
        if (window.AliRtcEngine) resolve(window.AliRtcEngine);
        else reject(new Error("AliRtcEngine missing after script load."));
      });
      existing.addEventListener("error", () => {
        sdkLoadPromise = null;
        reject(new Error("Failed to load AliRTC Web SDK."));
      });
      return;
    }

    const script = document.createElement("script");
    script.src = ALIRTC_SDK_URL;
    script.integrity = ALIRTC_SDK_INTEGRITY;
    script.crossOrigin = "anonymous";
    script.async = true;
    script.onload = () => {
      if (window.AliRtcEngine) {
        resolve(window.AliRtcEngine);
      } else {
        sdkLoadPromise = null;
        reject(new Error("AliRTC Web SDK loaded without AliRtcEngine global."));
      }
    };
    script.onerror = () => {
      sdkLoadPromise = null;
      reject(
        new Error(
          `Unable to load AliRTC Web SDK (${ALIRTC_SDK_URL}). Check network access.`
        )
      );
    };
    document.head.appendChild(script);
  });

  return sdkLoadPromise;
}

function buildJoinAuthParam(rtc: AliRtcCredentials): unknown {
  const rawToken = (rtc.token || "").trim();
  if (rawToken) {
    try {
      const decoded = JSON.parse(window.atob(rawToken)) as Record<
        string,
        unknown
      >;
      if (decoded && decoded.appid && decoded.channelid) {
        return rawToken;
      }
    } catch {
      // Fall through to construct authInfo object
    }
  }

  return {
    appId: rtc.app_id || "",
    channelId: rtc.channel_id || "",
    userId: rtc.user_id || "",
    token: rawToken,
    timestamp: Number(rtc.token_expire_at || Math.floor(Date.now() / 1000) + 3600),
    nonce: "",
  };
}

export interface AliRtcSessionHandle {
  disconnect: () => Promise<void>;
  setOutputMuted: (muted: boolean) => void;
}

export async function connectAliRtcEditingStream(params: {
  rtc: AliRtcCredentials;
  renderUid?: string;
  localVideoEl: HTMLVideoElement | null;
  remoteVideoEl: HTMLVideoElement | null;
  publishAudio?: boolean;
  initialOutputMuted?: boolean;
  captureProfile?: "balanced" | "hd";
  onLog: (msg: string) => void;
  onJoined: () => void;
  onRemoteVideoActive: (uid: string) => void;
  onRemoteVideoEnded: (uid: string) => void;
  onRemoteAudioTrack?: (track: MediaStreamTrack) => void;
  onDisconnected: (reason: string) => void;
}): Promise<AliRtcSessionHandle> {
  params.onLog("Loading AliRTC Web SDK...");
  const AliRtcEngine = await loadAliRtcSdk();
  const supportCheck = await AliRtcEngine.isSupported();
  if (!supportCheck.support) {
    throw new Error(
      `Browser does not support WebRTC/AliRTC: ${supportCheck.reason || "unsupported"}`
    );
  }

  AliRtcEngine.setLogLevel?.(0);
  const engine = AliRtcEngine.getInstance();
  let disposed = false;

  engine.on("bye", (code) => {
    params.onLog(`AliRTC bye (code: ${String(code)})`);
    params.onDisconnected(`AliRTC session closed (code: ${String(code)})`);
  });

  engine.on("authInfoWillExpire", () => {
    params.onLog("AliRTC auth token expiring soon.");
  });

  engine.on("authInfoExpired", () => {
    params.onLog("AliRTC auth token expired.");
    params.onDisconnected("AliRTC token expired.");
  });

  engine.on("remoteUserOnLineNotify", (userId) => {
    params.onLog(`RTC remote user online: ${String(userId)}`);
  });

  engine.on("remoteUserOffLineNotify", (userId, reason) => {
    const uid = String(userId);
    params.onLog(`RTC remote user offline: ${uid} (${String(reason)})`);
    if (!params.renderUid || uid === params.renderUid) {
      params.onRemoteVideoEnded(uid);
    }
  });

  let activeRemoteUid: string | null = null;
  let outputMuted = params.initialOutputMuted ?? true;

  const isTargetRenderUid = (uid: string): boolean => {
    const targetRenderUid = (params.renderUid || params.rtc.render_uid || "").trim();
    if (targetRenderUid && uid !== targetRenderUid) {
      return false;
    }
    if (!targetRenderUid && params.rtc.user_id && uid === params.rtc.user_id) {
      return false;
    }
    return true;
  };

  const applyPlayoutMute = (muted: boolean) => {
    outputMuted = muted;
    const vol = muted ? 0 : 100;
    try {
      engine.setPlayoutVolume?.(vol);
      if (activeRemoteUid) {
        engine.setRemoteAudioVolume?.(activeRemoteUid, vol);
      }
    } catch {
      // Non-fatal
    }
  };

  const forwardRemoteAudioTrack = (uid: string) => {
    activeRemoteUid = uid;
    try {
      const vol = outputMuted ? 0 : 100;
      engine.setPlayoutVolume?.(vol);
      engine.setRemoteAudioVolume?.(uid, vol);
      const track = engine.getAudioTrack?.(uid);
      if (track && params.onRemoteAudioTrack) {
        params.onRemoteAudioTrack(track);
      }
    } catch {
      // Non-fatal if browser blocks audio volume adjustment before interaction
    }
  };

  engine.on("audioSubscribeStateChanged", (userId, _oldState, newState) => {
    const uid = String(userId);
    if (Number(newState) !== 3 || !isTargetRenderUid(uid)) return;
    params.onLog(`Subscribed to Vidu output audio stream (${uid})`);
    forwardRemoteAudioTrack(uid);
  });

  engine.on("videoSubscribeStateChanged", (userId, _oldState, newState) => {
    const uid = String(userId);
    const stateNum = Number(newState);
    if (stateNum !== 3 || !isTargetRenderUid(uid)) return;

    params.onLog(`Subscribed to Vidu transformed video stream (${uid})`);
    forwardRemoteAudioTrack(uid);
    if (params.remoteVideoEl) {
      void Promise.resolve(
        engine.setRemoteViewConfig?.(params.remoteVideoEl, uid, 1)
      )
        .then(() => {
          params.remoteVideoEl?.play().catch(() => {});
          params.onRemoteVideoActive(uid);
        })
        .catch((err) => {
          params.onLog(
            `Remote video bind warning: ${err instanceof Error ? err.message : String(err)}`
          );
        });
    } else {
      params.onRemoteVideoActive(uid);
    }
  });

  await engine.setChannelProfile?.("communication");
  await engine.setDefaultPublishLocalAudioStream?.(params.publishAudio ?? true);
  await engine.setDefaultPublishLocalVideoStream?.(true);
  await engine.setDefaultSubscribeAllRemoteAudioStreams?.(true);
  await engine.setDefaultSubscribeAllRemoteVideoStreams?.(true);

  const authParam = buildJoinAuthParam(params.rtc);
  params.onLog(
    `Joining AliRTC channel ${params.rtc.channel_id || "(from token)"} as ${params.rtc.user_id || "publisher"}`
  );
  await engine.joinChannel(authParam, params.rtc.user_id || "goldstream_user");
  engine.setPlayoutVolume?.(outputMuted ? 0 : 100);
  params.onLog("AliRTC channel joined.");
  params.onJoined();

  const isHdCapture = params.captureProfile === "hd";
  try {
    await engine.setCameraCapturerConfiguration?.({
      width: isHdCapture ? 1280 : 854,
      height: isHdCapture ? 720 : 480,
      frameRate: isHdCapture ? 30 : 24,
      maxSendFrameRate: isHdCapture ? 30 : 24,
      bitrate: isHdCapture ? 2000 : 1100,
    });
    await engine.setCameraCapturerContentHint?.("motion");
  } catch {
    // Non-fatal if browser webcam falls back to default capture constraints
  }

  if (params.localVideoEl) {
    await engine.setLocalViewConfig?.(params.localVideoEl, 1);
  }
  try {
    await engine.startPreview?.(1);
  } catch {
    await new Promise((r) => setTimeout(r, 400));
    await engine.startPreview?.(1);
  }
  await engine.publishLocalVideoStream?.(true);
  params.onLog(
    isHdCapture
      ? "Publishing 720p30 HD camera video to Vidu S3-Editing..."
      : "Publishing 480p24 Low-PC Smooth camera video to Vidu S3-Editing..."
  );

  if (params.publishAudio !== false) {
    try {
      await engine.publishLocalAudioStream?.(true);
      params.onLog("Publishing default microphone audio.");
    } catch (audioErr) {
      params.onLog(
        `Microphone publish skipped: ${
          audioErr instanceof Error ? audioErr.message : String(audioErr)
        }`
      );
    }
  }

  return {
    setOutputMuted: (muted: boolean) => {
      applyPlayoutMute(muted);
    },
    disconnect: async () => {
      if (disposed) return;
      disposed = true;
      try {
        await engine.stopPreview?.();
      } catch {
        // Ignore cleanup errors
      }
      try {
        await engine.leaveChannel?.();
      } catch {
        // Ignore cleanup errors
      }
      try {
        engine.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
    },
  };
}
