export interface ObsSessionState {
  liveId: string;
  active: boolean;
  demoMode: boolean;
  model: string;
  outputMode: "subject_and_bg" | "subject_only" | "background_only";
  prompt: string;
  resolution: string;
  targetImageDataUri?: string | null;
  backgroundImageDataUri?: string | null;
  wsUrl?: string;
  clientSecret?: string;
  rtc?: {
    provider?: string;
    app_id?: string;
    channel_id?: string;
    user_id?: string;
    render_uid?: string;
    token?: string;
  };
  obsOfferSdp?: string | null;
  obsAnswerSdp?: string | null;
  obsNeedsOffer?: boolean;
  updatedAt: string;
}

const globalForObs = globalThis as unknown as {
  __goldstreamObsSessions?: Map<string, ObsSessionState>;
};

const sessionMap =
  globalForObs.__goldstreamObsSessions ?? new Map<string, ObsSessionState>();

if (!globalForObs.__goldstreamObsSessions) {
  globalForObs.__goldstreamObsSessions = sessionMap;
}

export function setObsSession(state: ObsSessionState): ObsSessionState {
  sessionMap.set(state.liveId, state);
  return state;
}

export function getObsSession(liveId: string): ObsSessionState | null {
  return sessionMap.get(liveId) ?? null;
}

export function updateObsSession(
  liveId: string,
  patch: Partial<ObsSessionState>
): ObsSessionState | null {
  const existing = sessionMap.get(liveId);
  if (!existing) return null;
  const updated: ObsSessionState = {
    ...existing,
    ...patch,
    liveId,
    updatedAt: new Date().toISOString(),
  };
  sessionMap.set(liveId, updated);
  return updated;
}
