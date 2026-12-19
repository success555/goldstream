import crypto from "crypto";

export interface ObsSessionState {
  liveId: string;
  active: boolean;
  demoMode: boolean;
  model: string;
  outputMode: "subject_and_bg" | "subject_only" | "background_only";
  prompt?: string;
  resolution: string;
  renderUid?: string;
  obsOfferSdp?: string | null;
  obsAnswerSdp?: string | null;
  obsNeedsOffer?: boolean;
  ownerClerkUserId?: string;
  obsAccessKey?: string;
  updatedAt: string;
}

export type PublicObsSessionState = Omit<
  ObsSessionState,
  "ownerClerkUserId" | "obsAccessKey"
>;

const globalForObs = globalThis as unknown as {
  __goldstreamObsSessions?: Map<string, ObsSessionState>;
};

const sessionMap =
  globalForObs.__goldstreamObsSessions ?? new Map<string, ObsSessionState>();

if (!globalForObs.__goldstreamObsSessions) {
  globalForObs.__goldstreamObsSessions = sessionMap;
}

export function generateObsAccessKey(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function verifyObsAccessKey(
  session: ObsSessionState,
  providedKey: string | null | undefined
): boolean {
  if (!session.obsAccessKey || !providedKey) return false;
  const expected = Buffer.from(session.obsAccessKey, "utf8");
  const actual = Buffer.from(providedKey.trim(), "utf8");
  return (
    expected.length === actual.length && crypto.timingSafeEqual(expected, actual)
  );
}

export function toPublicObsSession(
  session: ObsSessionState
): PublicObsSessionState {
  const {
    ownerClerkUserId: _owner,
    obsAccessKey: _key,
    ...safeFields
  } = session;
  return safeFields;
}

export function setObsSession(state: ObsSessionState): ObsSessionState {
  const existing = sessionMap.get(state.liveId);
  const merged: ObsSessionState = {
    ...state,
    ownerClerkUserId: state.ownerClerkUserId ?? existing?.ownerClerkUserId,
    obsAccessKey:
      state.obsAccessKey ?? existing?.obsAccessKey ?? generateObsAccessKey(),
  };
  sessionMap.set(state.liveId, merged);
  return merged;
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
    ownerClerkUserId: existing.ownerClerkUserId ?? patch.ownerClerkUserId,
    obsAccessKey: existing.obsAccessKey ?? patch.obsAccessKey,
    updatedAt: new Date().toISOString(),
  };
  sessionMap.set(liveId, updated);
  return updated;
}

export function deactivateObsSessionsForUser(clerkUserId: string): string[] {
  const ended: string[] = [];
  for (const [liveId, session] of sessionMap.entries()) {
    if (session.ownerClerkUserId === clerkUserId && session.active) {
      sessionMap.set(liveId, {
        ...session,
        active: false,
        obsOfferSdp: null,
        obsAnswerSdp: null,
        obsNeedsOffer: false,
        updatedAt: new Date().toISOString(),
      });
      ended.push(liveId);
    }
  }
  return ended;
}
