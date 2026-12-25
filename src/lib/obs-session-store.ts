import crypto from "crypto";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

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
  viduKeyIndex?: number;
  updatedAt: string;
}

export type PublicObsSessionState = Omit<
  ObsSessionState,
  "ownerClerkUserId" | "obsAccessKey" | "viduKeyIndex"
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
    viduKeyIndex: _viduKeyIndex,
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
    viduKeyIndex: state.viduKeyIndex ?? existing?.viduKeyIndex,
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
      const next: ObsSessionState = {
        ...session,
        active: false,
        obsOfferSdp: null,
        obsAnswerSdp: null,
        obsNeedsOffer: false,
        updatedAt: new Date().toISOString(),
      };
      sessionMap.set(liveId, next);
      ended.push(liveId);
      void persistObsSessionToSupabase(next);
    }
  }
  return ended;
}

async function persistObsSessionToSupabase(session: ObsSessionState): Promise<void> {
  if (!isSupabaseConfigured()) return;
  const supabase = getSupabaseAdmin();
  if (!supabase) return;
  try {
    const serialized = JSON.stringify(session);
    await supabase
      .from("stream_sessions")
      .upsert(
        {
          vidu_live_id: session.liveId,
          model: session.model || "vidu-s3",
          output_mode: session.outputMode || "subject_and_bg",
          resolution: session.resolution || "720p",
          rtc_render_uid: session.renderUid ?? null,
          obs_display_path: serialized,
          status: session.active ? "active" : "ended",
        },
        { onConflict: "vidu_live_id" }
      );
  } catch {
    // Non-fatal fallback to in-memory sessionMap
  }
}

export async function getObsSessionShared(
  liveId: string
): Promise<ObsSessionState | null> {
  const cached = sessionMap.get(liveId);
  if (isSupabaseConfigured()) {
    const supabase = getSupabaseAdmin();
    if (supabase) {
      try {
        const { data } = await supabase
          .from("stream_sessions")
          .select("obs_display_path, updated_at:created_at")
          .eq("vidu_live_id", liveId)
          .maybeSingle();
        if (
          data?.obs_display_path &&
          typeof data.obs_display_path === "string" &&
          data.obs_display_path.startsWith("{")
        ) {
          const parsed = JSON.parse(data.obs_display_path) as ObsSessionState;
          if (parsed && parsed.liveId === liveId) {
            if (!cached || parsed.updatedAt >= cached.updatedAt) {
              sessionMap.set(liveId, parsed);
              return parsed;
            }
          }
        }
      } catch {
        // Fall back cleanly to local instance cache
      }
    }
  }
  return cached ?? null;
}

export async function setObsSessionShared(
  state: ObsSessionState
): Promise<ObsSessionState> {
  const existing = await getObsSessionShared(state.liveId);
  const merged: ObsSessionState = {
    ...state,
    ownerClerkUserId: state.ownerClerkUserId ?? existing?.ownerClerkUserId,
    obsAccessKey:
      state.obsAccessKey ?? existing?.obsAccessKey ?? generateObsAccessKey(),
    viduKeyIndex: state.viduKeyIndex ?? existing?.viduKeyIndex,
    updatedAt: state.updatedAt || new Date().toISOString(),
  };
  sessionMap.set(state.liveId, merged);
  await persistObsSessionToSupabase(merged);
  return merged;
}

export async function updateObsSessionShared(
  liveId: string,
  patch: Partial<ObsSessionState>
): Promise<ObsSessionState | null> {
  const existing = await getObsSessionShared(liveId);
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
  await persistObsSessionToSupabase(updated);
  return updated;
}
