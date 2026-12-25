import {
  getGoldstreamClerkClient,
  isClerkConfigured,
  isEmailAdmin,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { hasAnyViduApiKey } from "@/lib/vidu-key-pool";
import {
  ALLOWED_MODELS,
  ALLOWED_RESOLUTIONS,
  validateEnum,
  validateSafeText,
} from "@/lib/validation";

export type StudioModel = (typeof ALLOWED_MODELS)[number];
export type StudioResolution = (typeof ALLOWED_RESOLUTIONS)[number];

export interface StudioDefaults {
  model: StudioModel;
  resolution: StudioResolution;
  demoMode: boolean;
  enhancePrompt: boolean;
  customPrompt?: string;
  updatedAt?: string;
}

export type StudioDefaultsSource = "supabase" | "clerk_fallback" | "default";

export interface StudioDefaultsResult {
  defaults: StudioDefaults;
  source: StudioDefaultsSource;
}

const STUDIO_DEFAULTS_CACHE_TTL_MS = 15_000;
const SITE_SETTINGS_KEY = "studio_defaults";

const globalDefaultsStore = globalThis as unknown as {
  __goldstreamStudioDefaultsCache?: {
    result: StudioDefaultsResult;
    expiresAt: number;
  };
};

export function getFactoryStudioDefaults(): StudioDefaults {
  const hasServerKey = hasAnyViduApiKey();
  return {
    model: "vidu-s3",
    resolution: "720p",
    demoMode: !hasServerKey,
    enhancePrompt: true,
    customPrompt: "",
  };
}

export function sanitizeStudioDefaults(
  raw: Partial<StudioDefaults> | null | undefined,
  fallback: StudioDefaults = getFactoryStudioDefaults()
): StudioDefaults {
  const modelRes = validateEnum(raw?.model, "model", ALLOWED_MODELS);
  const model: StudioModel = modelRes.ok ? modelRes.value : fallback.model;

  const resCheck = validateEnum(
    raw?.resolution,
    "resolution",
    ALLOWED_RESOLUTIONS
  );
  let resolution: StudioResolution = resCheck.ok
    ? resCheck.value
    : fallback.resolution;

  // Vidu S3 requires >= 720p; coerce 480p/540p safely when vidu-s3 is active
  if (model === "vidu-s3" && (resolution === "480p" || resolution === "540p")) {
    resolution = "720p";
  }

  const demoMode =
    typeof raw?.demoMode === "boolean" ? raw.demoMode : fallback.demoMode;

  const enhancePrompt =
    typeof raw?.enhancePrompt === "boolean"
      ? raw.enhancePrompt
      : fallback.enhancePrompt;

  let customPrompt = fallback.customPrompt?.trim() || "";
  if (typeof raw?.customPrompt === "string") {
    const promptCheck = validateSafeText(raw.customPrompt, "customPrompt", {
      maxLength: 2000,
    });
    customPrompt = promptCheck.ok ? promptCheck.value : "";
  }

  const updatedAt =
    typeof raw?.updatedAt === "string" && raw.updatedAt.trim()
      ? raw.updatedAt.trim()
      : fallback.updatedAt;

  return {
    model,
    resolution,
    demoMode,
    enhancePrompt,
    ...(customPrompt ? { customPrompt } : {}),
    ...(updatedAt ? { updatedAt } : {}),
  };
}

async function readDefaultsFromClerk(): Promise<StudioDefaults | null> {
  if (!isClerkConfigured()) return null;
  try {
    const clerk = getGoldstreamClerkClient();
    const list = await clerk.users.getUserList({ limit: 50 });
    let best: StudioDefaults | null = null;
    for (const user of list.data) {
      const pubMeta = (user.publicMetadata || {}) as Record<string, unknown>;
      const primaryEmail =
        user.emailAddresses.find(
          (e) => e.id === user.primaryEmailAddressId
        )?.emailAddress ||
        user.emailAddresses[0]?.emailAddress ||
        "";
      const userIsAdmin =
        pubMeta.role === "admin" || isEmailAdmin(primaryEmail);
      if (!userIsAdmin) continue;

      const candidateRaw = pubMeta.globalStudioDefaults;
      if (!candidateRaw || typeof candidateRaw !== "object") continue;

      const sanitized = sanitizeStudioDefaults(
        candidateRaw as Partial<StudioDefaults>
      );
      if (
        !best ||
        (sanitized.updatedAt || "") > (best.updatedAt || "")
      ) {
        best = sanitized;
      }
    }
    return best;
  } catch {
    return null;
  }
}

export async function getGlobalStudioDefaults(): Promise<StudioDefaultsResult> {
  const cached = globalDefaultsStore.__goldstreamStudioDefaultsCache;
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const factory = getFactoryStudioDefaults();

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data, error } = await supabase
          .from("site_settings")
          .select("value, updated_at")
          .eq("key", SITE_SETTINGS_KEY)
          .maybeSingle();

        if (!error && data?.value && typeof data.value === "object") {
          const defaults = sanitizeStudioDefaults(
            {
              ...(data.value as Partial<StudioDefaults>),
              updatedAt:
                (data.value as Partial<StudioDefaults>).updatedAt ||
                data.updated_at ||
                undefined,
            },
            factory
          );
          const result: StudioDefaultsResult = { defaults, source: "supabase" };
          globalDefaultsStore.__goldstreamStudioDefaultsCache = {
            result,
            expiresAt: Date.now() + STUDIO_DEFAULTS_CACHE_TTL_MS,
          };
          return result;
        }
      }
    } catch {
      // Fall through to Clerk metadata fallback
    }
  }

  const clerkDefaults = await readDefaultsFromClerk();
  if (clerkDefaults) {
    const result: StudioDefaultsResult = {
      defaults: clerkDefaults,
      source: "clerk_fallback",
    };
    globalDefaultsStore.__goldstreamStudioDefaultsCache = {
      result,
      expiresAt: Date.now() + STUDIO_DEFAULTS_CACHE_TTL_MS,
    };
    return result;
  }

  const result: StudioDefaultsResult = {
    defaults: factory,
    source: "default",
  };
  globalDefaultsStore.__goldstreamStudioDefaultsCache = {
    result,
    expiresAt: Date.now() + STUDIO_DEFAULTS_CACHE_TTL_MS,
  };
  return result;
}

export async function saveGlobalStudioDefaults(
  next: Partial<StudioDefaults>,
  adminClerkUserId?: string | null
): Promise<
  | {
      ok: true;
      defaults: StudioDefaults;
      source: StudioDefaultsSource;
      warning?: string;
    }
  | { ok: false; error: string }
> {
  const current = await getGlobalStudioDefaults();
  const timestamp = new Date().toISOString();
  const sanitized = sanitizeStudioDefaults(
    { ...next, updatedAt: timestamp },
    current.defaults
  );

  let supabaseSaved = false;
  let supabaseError: string | undefined;

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (!supabase) {
        supabaseError = "Supabase admin client unavailable.";
      } else {
        const { error } = await supabase.from("site_settings").upsert(
          {
            key: SITE_SETTINGS_KEY,
            value: sanitized,
            updated_at: timestamp,
          },
          { onConflict: "key" }
        );
        if (error) {
          supabaseError = error.message;
        } else {
          supabaseSaved = true;
        }
      }
    } catch (err) {
      supabaseError =
        err instanceof Error ? err.message : "Supabase write failed.";
    }
  } else {
    supabaseError = "Supabase is not configured.";
  }

  let clerkSaved = false;
  if (isClerkConfigured() && adminClerkUserId) {
    try {
      const clerk = getGoldstreamClerkClient();
      const adminUser = await clerk.users.getUser(adminClerkUserId);
      const existingPub = (adminUser.publicMetadata || {}) as Record<
        string,
        unknown
      >;
      await clerk.users.updateUserMetadata(adminClerkUserId, {
        publicMetadata: {
          ...existingPub,
          globalStudioDefaults: sanitized,
        },
      });
      clerkSaved = true;
    } catch {
      // Non-fatal if Supabase already succeeded
    }
  }

  if (!supabaseSaved && !clerkSaved) {
    return {
      ok: false,
      error:
        supabaseError ||
        "Could not persist global studio defaults. Configure Supabase or Clerk first.",
    };
  }

  const source: StudioDefaultsSource = supabaseSaved
    ? "supabase"
    : "clerk_fallback";

  globalDefaultsStore.__goldstreamStudioDefaultsCache = {
    result: { defaults: sanitized, source },
    expiresAt: Date.now() + STUDIO_DEFAULTS_CACHE_TTL_MS,
  };

  return {
    ok: true,
    defaults: sanitized,
    source,
    ...(supabaseError && !supabaseSaved
      ? {
          warning: `Saved via Clerk fallback (${supabaseError}). Run supabase/schema.sql in SQL Editor to sync Postgres.`,
        }
      : {}),
  };
}
