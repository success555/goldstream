import crypto from "crypto";
import {
  getGoldstreamClerkClient,
  isClerkConfigured,
  isEmailAdmin,
} from "@/lib/auth";
import { isResendConfigured, sendGoldstreamEmail } from "@/lib/resend";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export interface ReferralConfig {
  enabled: boolean;
  rewardPercent: number;
  updatedAt?: string;
}

export type ReferralConfigSource = "supabase" | "clerk_fallback" | "default";

export interface ReferralActivityItem {
  id: string;
  referredEmailMasked: string;
  status: "signed_up" | "rewarded" | "rejected";
  planId: string | null;
  rewardPercent: number;
  rewardCredits: number;
  unlocked: boolean;
  createdAt: string;
  rewardedAt: string | null;
}

export interface UserReferralSummary {
  referralCode: string;
  config: ReferralConfig;
  hasSubscribedHistory: boolean;
  usableReferralCredits: number;
  lockedReferralCredits: number;
  totalInvited: number;
  totalConverted: number;
  referrals: ReferralActivityItem[];
  source: "supabase" | "clerk_fallback";
}

export interface AdminReferralAuditRow extends ReferralActivityItem {
  referrerEmail: string;
  referrerClerkUserId: string;
  referredClerkUserId: string;
  referralCode: string;
}

const REFERRAL_CONFIG_KEY = "referral_config";
const REFERRAL_CACHE_TTL_MS = 15_000;
export const REFERRAL_COOKIE_NAME = "gs_ref";

const globalRefStore = globalThis as unknown as {
  __goldstreamReferralConfigCache?: {
    config: ReferralConfig;
    source: ReferralConfigSource;
    expiresAt: number;
  };
};

export function getFactoryReferralConfig(): ReferralConfig {
  return {
    enabled: true,
    rewardPercent: 10,
  };
}

export function sanitizeReferralConfig(
  raw: Partial<ReferralConfig> | null | undefined,
  fallback: ReferralConfig = getFactoryReferralConfig()
): ReferralConfig {
  const enabled =
    typeof raw?.enabled === "boolean" ? raw.enabled : fallback.enabled;

  const parsedPct = Number(raw?.rewardPercent);
  const rewardPercent =
    Number.isFinite(parsedPct) && parsedPct >= 0 && parsedPct <= 100
      ? Math.round(parsedPct * 100) / 100
      : fallback.rewardPercent;

  const updatedAt =
    typeof raw?.updatedAt === "string" && raw.updatedAt.trim()
      ? raw.updatedAt.trim()
      : fallback.updatedAt;

  return {
    enabled,
    rewardPercent,
    ...(updatedAt ? { updatedAt } : {}),
  };
}

function getCookieSecret(): string {
  return (
    process.env.CLERK_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    "goldstream-referral-signing-key"
  );
}

export function normalizeReferralCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,24}$/.test(cleaned)) return null;
  return cleaned;
}

export function signReferralCookieValue(code: string): string {
  const normalized = normalizeReferralCode(code) || "";
  const mac = crypto
    .createHmac("sha256", getCookieSecret())
    .update(normalized)
    .digest("hex")
    .slice(0, 24);
  return `${normalized}.${mac}`;
}

export function verifyReferralCookieValue(
  rawCookie: string | null | undefined
): string | null {
  if (!rawCookie || typeof rawCookie !== "string") return null;
  const dotIdx = rawCookie.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const code = normalizeReferralCode(rawCookie.slice(0, dotIdx));
  const sig = rawCookie.slice(dotIdx + 1);
  if (!code || !sig) return null;

  const expected = crypto
    .createHmac("sha256", getCookieSecret())
    .update(code)
    .digest("hex")
    .slice(0, 24);

  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return code;
}

export function maskEmailForReferralUi(email: string | null | undefined): string {
  const raw = String(email || "").trim();
  const at = raw.indexOf("@");
  if (at <= 0) return "Invited user";
  const local = raw.slice(0, at);
  const domain = raw.slice(at + 1);
  const head = local.slice(0, Math.min(2, local.length));
  return `${head}***@${domain}`;
}

export function buildDeterministicReferralCode(clerkUserId: string): string {
  const hash = crypto
    .createHash("sha256")
    .update(clerkUserId)
    .digest("hex")
    .toUpperCase()
    .slice(0, 6);
  return `GOLD-${hash}`;
}

async function readReferralConfigFromClerk(): Promise<ReferralConfig | null> {
  if (!isClerkConfigured()) return null;
  try {
    const clerk = getGoldstreamClerkClient();
    const list = await clerk.users.getUserList({ limit: 50 });
    let best: ReferralConfig | null = null;
    for (const u of list.data) {
      const pub = (u.publicMetadata || {}) as Record<string, unknown>;
      const primaryEmail =
        u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId)
          ?.emailAddress ||
        u.emailAddresses[0]?.emailAddress ||
        "";
      const isAdmin = pub.role === "admin" || isEmailAdmin(primaryEmail);
      if (!isAdmin) continue;
      if (!pub.globalReferralConfig || typeof pub.globalReferralConfig !== "object") {
        continue;
      }
      const cfg = sanitizeReferralConfig(
        pub.globalReferralConfig as Partial<ReferralConfig>
      );
      if (!best || (cfg.updatedAt || "") > (best.updatedAt || "")) {
        best = cfg;
      }
    }
    return best;
  } catch {
    return null;
  }
}

export async function getReferralConfig(): Promise<{
  config: ReferralConfig;
  source: ReferralConfigSource;
}> {
  const cached = globalRefStore.__goldstreamReferralConfigCache;
  if (cached && cached.expiresAt > Date.now()) {
    return { config: cached.config, source: cached.source };
  }

  const factory = getFactoryReferralConfig();

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data, error } = await supabase
          .from("site_settings")
          .select("value, updated_at")
          .eq("key", REFERRAL_CONFIG_KEY)
          .maybeSingle();

        if (!error && data?.value && typeof data.value === "object") {
          const config = sanitizeReferralConfig(
            {
              ...(data.value as Partial<ReferralConfig>),
              updatedAt:
                (data.value as Partial<ReferralConfig>).updatedAt ||
                data.updated_at ||
                undefined,
            },
            factory
          );
          globalRefStore.__goldstreamReferralConfigCache = {
            config,
            source: "supabase",
            expiresAt: Date.now() + REFERRAL_CACHE_TTL_MS,
          };
          return { config, source: "supabase" };
        }
      }
    } catch {
      // Fall through to Clerk fallback
    }
  }

  const clerkCfg = await readReferralConfigFromClerk();
  if (clerkCfg) {
    globalRefStore.__goldstreamReferralConfigCache = {
      config: clerkCfg,
      source: "clerk_fallback",
      expiresAt: Date.now() + REFERRAL_CACHE_TTL_MS,
    };
    return { config: clerkCfg, source: "clerk_fallback" };
  }

  globalRefStore.__goldstreamReferralConfigCache = {
    config: factory,
    source: "default",
    expiresAt: Date.now() + REFERRAL_CACHE_TTL_MS,
  };
  return { config: factory, source: "default" };
}

export async function saveReferralConfig(
  patch: Partial<ReferralConfig>,
  adminClerkUserId?: string | null
): Promise<
  | {
      ok: true;
      config: ReferralConfig;
      source: ReferralConfigSource;
      warning?: string;
    }
  | { ok: false; error: string }
> {
  const current = await getReferralConfig();
  const timestamp = new Date().toISOString();
  const sanitized = sanitizeReferralConfig(
    { ...patch, updatedAt: timestamp },
    current.config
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
            key: REFERRAL_CONFIG_KEY,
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
          globalReferralConfig: sanitized,
        },
      });
      clerkSaved = true;
    } catch {
      // Non-fatal if Supabase saved
    }
  }

  if (!supabaseSaved && !clerkSaved) {
    return {
      ok: false,
      error:
        supabaseError ||
        "Could not persist referral configuration. Check Supabase or Clerk settings.",
    };
  }

  const source: ReferralConfigSource = supabaseSaved
    ? "supabase"
    : "clerk_fallback";

  globalRefStore.__goldstreamReferralConfigCache = {
    config: sanitized,
    source,
    expiresAt: Date.now() + REFERRAL_CACHE_TTL_MS,
  };

  return {
    ok: true,
    config: sanitized,
    source,
    ...(supabaseError && !supabaseSaved
      ? {
          warning: `Saved via Clerk fallback (${supabaseError}). Run supabase/schema.sql in SQL Editor to sync Postgres.`,
        }
      : {}),
  };
}

export async function ensureUserReferralCode(
  clerkUserId: string
): Promise<string> {
  const deterministic = buildDeterministicReferralCode(clerkUserId);

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("id, referral_code")
          .eq("clerk_user_id", clerkUserId)
          .maybeSingle();

        if (profile?.referral_code) {
          return String(profile.referral_code);
        }
        if (profile?.id) {
          await supabase
            .from("profiles")
            .update({ referral_code: deterministic })
            .eq("id", profile.id);
        }
      }
    } catch {
      // Fall through to Clerk metadata sync
    }
  }

  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const user = await clerk.users.getUser(clerkUserId);
      const pub = (user.publicMetadata || {}) as Record<string, unknown>;
      if (typeof pub.referralCode === "string" && pub.referralCode.trim()) {
        return pub.referralCode.trim().toUpperCase();
      }
      await clerk.users.updateUserMetadata(clerkUserId, {
        publicMetadata: {
          ...pub,
          referralCode: deterministic,
        },
      });
    } catch {
      // Ignore metadata write failures
    }
  }

  return deterministic;
}

interface ResolvedReferrer {
  clerkUserId: string;
  email: string;
  profileId: string | null;
  referralCode: string;
}

async function findReferrerByCode(
  code: string
): Promise<ResolvedReferrer | null> {
  const normalized = normalizeReferralCode(code);
  if (!normalized) return null;

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data } = await supabase
          .from("profiles")
          .select("id, clerk_user_id, email, referral_code")
          .eq("referral_code", normalized)
          .maybeSingle();

        if (data?.clerk_user_id) {
          return {
            clerkUserId: String(data.clerk_user_id),
            email: String(data.email || ""),
            profileId: String(data.id),
            referralCode: normalized,
          };
        }
      }
    } catch {
      // Fall through to Clerk scan
    }
  }

  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      let offset = 0;
      const limit = 100;
      while (offset < 500) {
        const page = await clerk.users.getUserList({ limit, offset });
        for (const u of page.data) {
          const pub = (u.publicMetadata || {}) as Record<string, unknown>;
          const storedCode =
            typeof pub.referralCode === "string"
              ? pub.referralCode.trim().toUpperCase()
              : "";
          const derivedCode = buildDeterministicReferralCode(u.id);
          if (storedCode === normalized || derivedCode === normalized) {
            const email =
              u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId)
                ?.emailAddress ||
              u.emailAddresses[0]?.emailAddress ||
              "";
            return {
              clerkUserId: u.id,
              email,
              profileId: null,
              referralCode: normalized,
            };
          }
        }
        if (page.data.length < limit) break;
        offset += limit;
      }
    } catch {
      // Ignore Clerk scan failure
    }
  }

  return null;
}

async function checkHasSubscribedHistory(params: {
  clerkUserId: string;
  profileId?: string | null;
}): Promise<boolean> {
  if (isSupabaseConfigured() && params.profileId) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("active_plan")
          .eq("id", params.profileId)
          .maybeSingle();

        if (profile && profile.active_plan && profile.active_plan !== "none") {
          return true;
        }

        const { count: subCount } = await supabase
          .from("subscriptions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", params.profileId);

        if ((subCount ?? 0) > 0) return true;

        const { count: ledgerCount } = await supabase
          .from("credit_ledger")
          .select("id", { count: "exact", head: true })
          .eq("user_id", params.profileId)
          .eq("reason", "subscription_grant");

        if ((ledgerCount ?? 0) > 0) return true;
      }
    } catch {
      // Fall back to Clerk metadata check
    }
  }

  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const user = await clerk.users.getUser(params.clerkUserId);
      const pub = (user.publicMetadata || {}) as Record<string, unknown>;
      if (pub.hasSubscribedHistory === true) return true;
      const plan = typeof pub.activePlan === "string" ? pub.activePlan : "none";
      if (["standard", "premium", "ultimate"].includes(plan)) {
        return true;
      }
    } catch {
      // Ignore
    }
  }

  return false;
}

export async function claimReferralForNewUser(params: {
  clerkUserId: string;
  email: string;
  profileId?: string | null;
  rawRefCookie: string | null | undefined;
}): Promise<{ claimed: boolean; reason?: string }> {
  const code = verifyReferralCookieValue(params.rawRefCookie);
  if (!code) {
    return { claimed: false, reason: "no_valid_cookie" };
  }

  const { config } = await getReferralConfig();
  if (!config.enabled) {
    return { claimed: false, reason: "disabled" };
  }

  const referrer = await findReferrerByCode(code);
  if (!referrer) {
    return { claimed: false, reason: "referrer_not_found" };
  }

  if (
    referrer.clerkUserId === params.clerkUserId ||
    (referrer.email &&
      params.email &&
      referrer.email.toLowerCase() === params.email.toLowerCase())
  ) {
    return { claimed: false, reason: "self_referral_blocked" };
  }

  // Never allow a user who has already subscribed or already been referred to claim again
  const alreadySubscribed = await checkHasSubscribedHistory({
    clerkUserId: params.clerkUserId,
    profileId: params.profileId,
  });
  if (alreadySubscribed) {
    return { claimed: false, reason: "already_subscribed" };
  }

  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const buyerUser = await clerk.users.getUser(params.clerkUserId);
      const buyerPub = (buyerUser.publicMetadata || {}) as Record<
        string,
        unknown
      >;
      if (buyerPub.referredByClerkUserId) {
        return { claimed: false, reason: "already_claimed" };
      }
    } catch {
      // Continue
    }
  }

  let dbClaimed = false;
  if (isSupabaseConfigured() && params.profileId && referrer.profileId) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data: existing } = await supabase
          .from("referrals")
          .select("id")
          .eq("referred_user_id", params.profileId)
          .maybeSingle();

        if (existing) {
          return { claimed: false, reason: "already_claimed" };
        }

        const { error: insErr } = await supabase.from("referrals").insert({
          referrer_user_id: referrer.profileId,
          referred_user_id: params.profileId,
          referral_code: referrer.referralCode,
          status: "signed_up",
          reward_percent: config.rewardPercent,
          reward_credits: 0,
          unlocked: false,
        });

        if (!insErr) {
          dbClaimed = true;
          await supabase
            .from("profiles")
            .update({ referred_by_user_id: referrer.profileId })
            .eq("id", params.profileId);
        }
      }
    } catch {
      // Fall back to Clerk metadata
    }
  }

  // Mirror claim cleanly in Clerk metadata so attribution persists even if Postgres grants are pending
  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const buyerUser = await clerk.users.getUser(params.clerkUserId);
      const buyerPub = (buyerUser.publicMetadata || {}) as Record<
        string,
        unknown
      >;
      if (!buyerPub.referredByClerkUserId) {
        await clerk.users.updateUserMetadata(params.clerkUserId, {
          publicMetadata: {
            ...buyerPub,
            referredByClerkUserId: referrer.clerkUserId,
            referredByCode: referrer.referralCode,
            referralClaimedAt: new Date().toISOString(),
          },
        });
      }

      const refUser = await clerk.users.getUser(referrer.clerkUserId);
      const refPub = (refUser.publicMetadata || {}) as Record<string, unknown>;
      const existingEvents = Array.isArray(refPub.referralEvents)
        ? (refPub.referralEvents as Array<Record<string, unknown>>)
        : [];
      const alreadyListed = existingEvents.some(
        (ev) => ev.referredClerkUserId === params.clerkUserId
      );
      if (!alreadyListed) {
        const nextEvents = [
          {
            id: `ref_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            referredClerkUserId: params.clerkUserId,
            referredEmailMasked: maskEmailForReferralUi(params.email),
            status: "signed_up",
            planId: null,
            rewardPercent: config.rewardPercent,
            rewardCredits: 0,
            unlocked: false,
            createdAt: new Date().toISOString(),
            rewardedAt: null,
          },
          ...existingEvents,
        ].slice(0, 50);

        await clerk.users.updateUserMetadata(referrer.clerkUserId, {
          publicMetadata: {
            ...refPub,
            referralCode:
              typeof refPub.referralCode === "string"
                ? refPub.referralCode
                : referrer.referralCode,
            referralEvents: nextEvents,
          },
        });
      }
      return { claimed: true };
    } catch {
      return { claimed: dbClaimed };
    }
  }

  return { claimed: dbClaimed };
}

export async function processReferralOnPaidSubscription(params: {
  buyerClerkUserId: string;
  buyerProfileId?: string | null;
  planId: string;
  planCredits: number;
  paymentRef: string;
  priorSubscriptionsCount?: number;
}): Promise<{
  unlockedOwnBonusCredits: number;
  awardedReferrerCredits: number;
  awardedReferrerUnlocked: boolean;
}> {
  let unlockedOwnBonusCredits = 0;
  let awardedReferrerCredits = 0;
  let awardedReferrerUnlocked = false;

  // --------------------------------------------------------------------------
  // STEP 1: Because this user just subscribed to a plan, unlock ANY locked
  // referral bonuses they previously earned while unsubscribed!
  // --------------------------------------------------------------------------
  if (isSupabaseConfigured() && params.buyerProfileId) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data: buyerProfile } = await supabase
          .from("profiles")
          .select("id, referral_credits_locked")
          .eq("id", params.buyerProfileId)
          .maybeSingle();

        const lockedDb = Math.max(
          0,
          Number(buyerProfile?.referral_credits_locked ?? 0) || 0
        );
        if (lockedDb > 0) {
          const rpcUnlock = await supabase.rpc("apply_credit_adjustment", {
            p_user_id: params.buyerProfileId,
            p_delta: lockedDb,
            p_reason: "referral_bonus",
            p_notes: `Unlocked referral credits upon ${params.planId} subscription`,
          });

          if (!rpcUnlock.error) {
            unlockedOwnBonusCredits = lockedDb;
            await supabase
              .from("profiles")
              .update({ referral_credits_locked: 0 })
              .eq("id", params.buyerProfileId);
            await supabase
              .from("referrals")
              .update({
                unlocked: true,
                unlocked_at: new Date().toISOString(),
              })
              .eq("referrer_user_id", params.buyerProfileId)
              .eq("unlocked", false)
              .eq("status", "rewarded");
          }
        }
      }
    } catch {
      // Non-fatal; Clerk fallback below also handles locked bonus unlock
    }
  }

  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const buyerUser = await clerk.users.getUser(params.buyerClerkUserId);
      const buyerPub = (buyerUser.publicMetadata || {}) as Record<
        string,
        unknown
      >;
      const lockedClerk = Math.max(
        0,
        Number(buyerPub.lockedReferralCredits ?? 0) || 0
      );
      const toUnlock = Math.max(unlockedOwnBonusCredits, lockedClerk);

      const updatedEvents = Array.isArray(buyerPub.referralEvents)
        ? (buyerPub.referralEvents as Array<Record<string, unknown>>).map(
            (ev) =>
              ev.status === "rewarded" && !ev.unlocked
                ? { ...ev, unlocked: true }
                : ev
          )
        : buyerPub.referralEvents;

      if (lockedClerk > 0 || !buyerPub.hasSubscribedHistory) {
        const currentBal = Math.max(
          0,
          Number(buyerPub.creditsBalance ?? 0) || 0
        );
        await clerk.users.updateUserMetadata(params.buyerClerkUserId, {
          publicMetadata: {
            ...buyerPub,
            hasSubscribedHistory: true,
            lockedReferralCredits: 0,
            ...(lockedClerk > 0 && unlockedOwnBonusCredits === 0
              ? { creditsBalance: currentBal + lockedClerk }
              : {}),
            usableReferralCredits:
              Math.max(0, Number(buyerPub.usableReferralCredits ?? 0) || 0) +
              toUnlock,
            ...(updatedEvents ? { referralEvents: updatedEvents } : {}),
          },
        });
        if (toUnlock > unlockedOwnBonusCredits) {
          unlockedOwnBonusCredits = toUnlock;
        }
      }
    } catch {
      // Non-fatal
    }
  }

  // --------------------------------------------------------------------------
  // STEP 2: Reward the referrer ONLY on this buyer's FIRST paid subscription!
  // --------------------------------------------------------------------------
  const { config } = await getReferralConfig();
  if (!config.enabled || config.rewardPercent <= 0 || params.planCredits <= 0) {
    return {
      unlockedOwnBonusCredits,
      awardedReferrerCredits: 0,
      awardedReferrerUnlocked: false,
    };
  }

  // Enforce "friend's first paid subscription only"
  if ((params.priorSubscriptionsCount ?? 0) > 0) {
    return {
      unlockedOwnBonusCredits,
      awardedReferrerCredits: 0,
      awardedReferrerUnlocked: false,
    };
  }

  let referrerClerkUserId: string | null = null;
  let referrerProfileId: string | null = null;
  let referralRowId: string | null = null;
  let dbRewardTransitioned = false;

  const rewardCredits = Math.max(
    0,
    Math.round((params.planCredits * config.rewardPercent) / 100)
  );
  if (rewardCredits <= 0) {
    return {
      unlockedOwnBonusCredits,
      awardedReferrerCredits: 0,
      awardedReferrerUnlocked: false,
    };
  }

  if (isSupabaseConfigured() && params.buyerProfileId) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        // Count subscriptions created prior to or alongside this payment; > 1 means not first subscription
        const { count: totalSubs } = await supabase
          .from("subscriptions")
          .select("id", { count: "exact", head: true })
          .eq("user_id", params.buyerProfileId);

        if ((totalSubs ?? 0) <= 1) {
          const { data: pendingRef } = await supabase
            .from("referrals")
            .select("id, referrer_user_id, status")
            .eq("referred_user_id", params.buyerProfileId)
            .eq("status", "signed_up")
            .maybeSingle();

          if (pendingRef?.id && pendingRef.referrer_user_id) {
            const { data: refProfile } = await supabase
              .from("profiles")
              .select("id, clerk_user_id")
              .eq("id", pendingRef.referrer_user_id)
              .maybeSingle();

            if (refProfile?.clerk_user_id) {
              referrerProfileId = String(refProfile.id);
              referrerClerkUserId = String(refProfile.clerk_user_id);
              referralRowId = String(pendingRef.id);
            }
          }
        } else {
          return {
            unlockedOwnBonusCredits,
            awardedReferrerCredits: 0,
            awardedReferrerUnlocked: false,
          };
        }
      }
    } catch {
      // Fall through to Clerk metadata check
    }
  }

  if (!referrerClerkUserId && isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const buyerUser = await clerk.users.getUser(params.buyerClerkUserId);
      const buyerPub = (buyerUser.publicMetadata || {}) as Record<
        string,
        unknown
      >;
      if (
        buyerPub.referralFirstRewardProcessed === true ||
        !buyerPub.referredByClerkUserId
      ) {
        return {
          unlockedOwnBonusCredits,
          awardedReferrerCredits: 0,
          awardedReferrerUnlocked: false,
        };
      }
      referrerClerkUserId = String(buyerPub.referredByClerkUserId);
    } catch {
      return {
        unlockedOwnBonusCredits,
        awardedReferrerCredits: 0,
        awardedReferrerUnlocked: false,
      };
    }
  }

  if (!referrerClerkUserId || referrerClerkUserId === params.buyerClerkUserId) {
    return {
      unlockedOwnBonusCredits,
      awardedReferrerCredits: 0,
      awardedReferrerUnlocked: false,
    };
  }

  // Check Rule 1: Does the referrer have AT LEAST ONE subscription in their history?
  const referrerHasSubscribed = await checkHasSubscribedHistory({
    clerkUserId: referrerClerkUserId,
    profileId: referrerProfileId,
  });

  const nowIso = new Date().toISOString();

  // Atomically claim the referral row in Postgres ('signed_up' -> 'rewarded') so webhooks never double-pay
  if (isSupabaseConfigured() && referralRowId && referrerProfileId) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data: transitioned, error: transErr } = await supabase
          .from("referrals")
          .update({
            status: "rewarded",
            plan_id: params.planId,
            reward_percent: config.rewardPercent,
            reward_credits: rewardCredits,
            unlocked: referrerHasSubscribed,
            qualifying_payment_ref: params.paymentRef || null,
            rewarded_at: nowIso,
            unlocked_at: referrerHasSubscribed ? nowIso : null,
          })
          .eq("id", referralRowId)
          .eq("status", "signed_up")
          .select("id")
          .maybeSingle();

        if (transErr || !transitioned) {
          return {
            unlockedOwnBonusCredits,
            awardedReferrerCredits: 0,
            awardedReferrerUnlocked: false,
          };
        }
        dbRewardTransitioned = true;

        if (referrerHasSubscribed) {
          await supabase.rpc("apply_credit_adjustment", {
            p_user_id: referrerProfileId,
            p_delta: rewardCredits,
            p_reason: "referral_bonus",
            p_notes: `Referral ${config.rewardPercent}% on friend's 1st ${params.planId} plan`,
          });
        } else {
          const { data: rp } = await supabase
            .from("profiles")
            .select("referral_credits_locked")
            .eq("id", referrerProfileId)
            .maybeSingle();
          const currentLocked = Math.max(
            0,
            Number(rp?.referral_credits_locked ?? 0) || 0
          );
          await supabase
            .from("profiles")
            .update({ referral_credits_locked: currentLocked + rewardCredits })
            .eq("id", referrerProfileId);
        }
      }
    } catch {
      // Continue with Clerk metadata
    }
  }

  // Sync Clerk metadata for both buyer & referrer (and enforce idempotency when DB wasn't transitioned)
  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const buyerUser = await clerk.users.getUser(params.buyerClerkUserId);
      const buyerPub = (buyerUser.publicMetadata || {}) as Record<
        string,
        unknown
      >;
      if (buyerPub.referralFirstRewardProcessed === true && !dbRewardTransitioned) {
        return {
          unlockedOwnBonusCredits,
          awardedReferrerCredits: 0,
          awardedReferrerUnlocked: false,
        };
      }

      await clerk.users.updateUserMetadata(params.buyerClerkUserId, {
        publicMetadata: {
          ...buyerPub,
          referralFirstRewardProcessed: true,
        },
      });

      const refUser = await clerk.users.getUser(referrerClerkUserId);
      const refPub = (refUser.publicMetadata || {}) as Record<string, unknown>;
      const refBal = Math.max(0, Number(refPub.creditsBalance ?? 0) || 0);
      const refLocked = Math.max(
        0,
        Number(refPub.lockedReferralCredits ?? 0) || 0
      );
      const refUsable = Math.max(
        0,
        Number(refPub.usableReferralCredits ?? 0) || 0
      );

      const events = Array.isArray(refPub.referralEvents)
        ? (refPub.referralEvents as Array<Record<string, unknown>>)
        : [];
      let matched = false;
      const nextEvents = events.map((ev) => {
        if (ev.referredClerkUserId === params.buyerClerkUserId) {
          matched = true;
          return {
            ...ev,
            status: "rewarded",
            planId: params.planId,
            rewardPercent: config.rewardPercent,
            rewardCredits,
            unlocked: referrerHasSubscribed,
            rewardedAt: nowIso,
          };
        }
        return ev;
      });
      if (!matched) {
        nextEvents.unshift({
          id: `ref_${Date.now()}`,
          referredClerkUserId: params.buyerClerkUserId,
          referredEmailMasked: maskEmailForReferralUi(
            buyerUser.emailAddresses?.[0]?.emailAddress
          ),
          status: "rewarded",
          planId: params.planId,
          rewardPercent: config.rewardPercent,
          rewardCredits,
          unlocked: referrerHasSubscribed,
          createdAt: nowIso,
          rewardedAt: nowIso,
        });
      }

      await clerk.users.updateUserMetadata(referrerClerkUserId, {
        publicMetadata: {
          ...refPub,
          ...(referrerHasSubscribed
            ? {
                creditsBalance: refBal + rewardCredits,
                usableReferralCredits: refUsable + rewardCredits,
              }
            : {
                lockedReferralCredits: refLocked + rewardCredits,
              }),
          referralEvents: nextEvents.slice(0, 50),
        },
      });

      const refEmail =
        refUser.emailAddresses.find((e) => e.id === refUser.primaryEmailAddressId)
          ?.emailAddress ||
        refUser.emailAddresses[0]?.emailAddress;

      if (isResendConfigured() && refEmail) {
        void sendGoldstreamEmail({
          to: refEmail,
          template: "referral_reward",
          userId: referrerProfileId ?? undefined,
          meta: {
            credits: rewardCredits,
            unlocked: referrerHasSubscribed ? "true" : "false",
          },
        });
      }
    } catch {
      // Non-fatal
    }
  }

  awardedReferrerCredits = rewardCredits;
  awardedReferrerUnlocked = referrerHasSubscribed;

  return {
    unlockedOwnBonusCredits,
    awardedReferrerCredits,
    awardedReferrerUnlocked,
  };
}

export async function getUserReferralSummary(params: {
  clerkUserId: string;
  profileId?: string | null;
}): Promise<UserReferralSummary> {
  const referralCode = await ensureUserReferralCode(params.clerkUserId);
  const { config } = await getReferralConfig();
  const hasSubscribedHistory = await checkHasSubscribedHistory(params);

  if (isSupabaseConfigured() && params.profileId) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data: profile } = await supabase
          .from("profiles")
          .select("referral_credits_locked")
          .eq("id", params.profileId)
          .maybeSingle();

        const { data: rows, error } = await supabase
          .from("referrals")
          .select(
            "id, status, plan_id, reward_percent, reward_credits, unlocked, created_at, rewarded_at, referred:profiles!referrals_referred_user_id_fkey(email)"
          )
          .eq("referrer_user_id", params.profileId)
          .order("created_at", { ascending: false })
          .limit(50);

        if (!error && rows) {
          const items: ReferralActivityItem[] = rows.map((row) => {
            const rel = row.referred as unknown as
              | { email?: string }
              | Array<{ email?: string }>
              | null;
            const email = Array.isArray(rel) ? rel[0]?.email : rel?.email;
            return {
              id: String(row.id),
              referredEmailMasked: maskEmailForReferralUi(email),
              status: row.status as ReferralActivityItem["status"],
              planId: row.plan_id ? String(row.plan_id) : null,
              rewardPercent: Number(row.reward_percent ?? 0),
              rewardCredits: Number(row.reward_credits ?? 0),
              unlocked: Boolean(row.unlocked),
              createdAt: String(row.created_at),
              rewardedAt: row.rewarded_at ? String(row.rewarded_at) : null,
            };
          });

          const usableReferralCredits = items
            .filter((r) => r.status === "rewarded" && r.unlocked)
            .reduce((acc, r) => acc + r.rewardCredits, 0);

          const lockedFromRows = items
            .filter((r) => r.status === "rewarded" && !r.unlocked)
            .reduce((acc, r) => acc + r.rewardCredits, 0);

          const lockedReferralCredits = Math.max(
            lockedFromRows,
            Number(profile?.referral_credits_locked ?? 0) || 0
          );

          return {
            referralCode,
            config,
            hasSubscribedHistory,
            usableReferralCredits,
            lockedReferralCredits,
            totalInvited: items.length,
            totalConverted: items.filter((r) => r.status === "rewarded").length,
            referrals: items,
            source: "supabase",
          };
        }
      }
    } catch {
      // Fall back to Clerk metadata
    }
  }

  let usableReferralCredits = 0;
  let lockedReferralCredits = 0;
  let items: ReferralActivityItem[] = [];

  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const user = await clerk.users.getUser(params.clerkUserId);
      const pub = (user.publicMetadata || {}) as Record<string, unknown>;
      usableReferralCredits = Math.max(
        0,
        Number(pub.usableReferralCredits ?? 0) || 0
      );
      lockedReferralCredits = Math.max(
        0,
        Number(pub.lockedReferralCredits ?? 0) || 0
      );
      const rawEvents = Array.isArray(pub.referralEvents)
        ? (pub.referralEvents as Array<Record<string, unknown>>)
        : [];
      items = rawEvents.map((ev, idx) => ({
        id: String(ev.id || `ev_${idx}`),
        referredEmailMasked: String(ev.referredEmailMasked || "Invited user"),
        status: (ev.status as ReferralActivityItem["status"]) || "signed_up",
        planId: ev.planId ? String(ev.planId) : null,
        rewardPercent: Number(ev.rewardPercent ?? 0),
        rewardCredits: Number(ev.rewardCredits ?? 0),
        unlocked: Boolean(ev.unlocked),
        createdAt: String(ev.createdAt || new Date().toISOString()),
        rewardedAt: ev.rewardedAt ? String(ev.rewardedAt) : null,
      }));
    } catch {
      // Ignore
    }
  }

  return {
    referralCode,
    config,
    hasSubscribedHistory,
    usableReferralCredits,
    lockedReferralCredits,
    totalInvited: items.length,
    totalConverted: items.filter((r) => r.status === "rewarded").length,
    referrals: items,
    source: "clerk_fallback",
  };
}

export async function getAdminReferralOverview(): Promise<{
  config: ReferralConfig;
  source: ReferralConfigSource;
  totals: {
    totalReferrals: number;
    convertedReferrals: number;
    unlockedCredits: number;
    lockedCredits: number;
  };
  recentReferrals: AdminReferralAuditRow[];
}> {
  const { config, source } = await getReferralConfig();

  if (isSupabaseConfigured()) {
    try {
      const supabase = getSupabaseAdmin();
      if (supabase) {
        const { data: rows, error } = await supabase
          .from("referrals")
          .select(
            "id, referral_code, status, plan_id, reward_percent, reward_credits, unlocked, created_at, rewarded_at, referrer:profiles!referrals_referrer_user_id_fkey(email, clerk_user_id), referred:profiles!referrals_referred_user_id_fkey(email, clerk_user_id)"
          )
          .order("created_at", { ascending: false })
          .limit(50);

        if (!error && rows) {
          const auditRows: AdminReferralAuditRow[] = rows.map((row) => {
            const refRel = row.referrer as unknown as
              | { email?: string; clerk_user_id?: string }
              | Array<{ email?: string; clerk_user_id?: string }>
              | null;
            const recRel = row.referred as unknown as
              | { email?: string; clerk_user_id?: string }
              | Array<{ email?: string; clerk_user_id?: string }>
              | null;
            const refObj = Array.isArray(refRel) ? refRel[0] : refRel;
            const recObj = Array.isArray(recRel) ? recRel[0] : recRel;
            return {
              id: String(row.id),
              referralCode: String(row.referral_code || ""),
              referrerEmail: String(refObj?.email || "Unknown"),
              referrerClerkUserId: String(refObj?.clerk_user_id || ""),
              referredClerkUserId: String(recObj?.clerk_user_id || ""),
              referredEmailMasked: maskEmailForReferralUi(recObj?.email),
              status: row.status as ReferralActivityItem["status"],
              planId: row.plan_id ? String(row.plan_id) : null,
              rewardPercent: Number(row.reward_percent ?? 0),
              rewardCredits: Number(row.reward_credits ?? 0),
              unlocked: Boolean(row.unlocked),
              createdAt: String(row.created_at),
              rewardedAt: row.rewarded_at ? String(row.rewarded_at) : null,
            };
          });

          return {
            config,
            source,
            totals: {
              totalReferrals: auditRows.length,
              convertedReferrals: auditRows.filter(
                (r) => r.status === "rewarded"
              ).length,
              unlockedCredits: auditRows
                .filter((r) => r.status === "rewarded" && r.unlocked)
                .reduce((a, r) => a + r.rewardCredits, 0),
              lockedCredits: auditRows
                .filter((r) => r.status === "rewarded" && !r.unlocked)
                .reduce((a, r) => a + r.rewardCredits, 0),
            },
            recentReferrals: auditRows,
          };
        }
      }
    } catch {
      // Fall through to Clerk aggregation
    }
  }

  // Clerk fallback aggregation
  const auditRows: AdminReferralAuditRow[] = [];
  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const list = await clerk.users.getUserList({ limit: 100 });
      for (const u of list.data) {
        const pub = (u.publicMetadata || {}) as Record<string, unknown>;
        const refEmail =
          u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId)
            ?.emailAddress ||
          u.emailAddresses[0]?.emailAddress ||
          "";
        const events = Array.isArray(pub.referralEvents)
          ? (pub.referralEvents as Array<Record<string, unknown>>)
          : [];
        for (const ev of events) {
          auditRows.push({
            id: String(ev.id || `${u.id}_${ev.referredClerkUserId || ""}`),
            referralCode: String(
              pub.referralCode || buildDeterministicReferralCode(u.id)
            ),
            referrerEmail: refEmail,
            referrerClerkUserId: u.id,
            referredClerkUserId: String(ev.referredClerkUserId || ""),
            referredEmailMasked: String(
              ev.referredEmailMasked || "Invited user"
            ),
            status: (ev.status as ReferralActivityItem["status"]) || "signed_up",
            planId: ev.planId ? String(ev.planId) : null,
            rewardPercent: Number(ev.rewardPercent ?? 0),
            rewardCredits: Number(ev.rewardCredits ?? 0),
            unlocked: Boolean(ev.unlocked),
            createdAt: String(ev.createdAt || new Date().toISOString()),
            rewardedAt: ev.rewardedAt ? String(ev.rewardedAt) : null,
          });
        }
      }
      auditRows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch {
      // Ignore
    }
  }

  return {
    config,
    source,
    totals: {
      totalReferrals: auditRows.length,
      convertedReferrals: auditRows.filter((r) => r.status === "rewarded")
        .length,
      unlockedCredits: auditRows
        .filter((r) => r.status === "rewarded" && r.unlocked)
        .reduce((a, r) => a + r.rewardCredits, 0),
      lockedCredits: auditRows
        .filter((r) => r.status === "rewarded" && !r.unlocked)
        .reduce((a, r) => a + r.rewardCredits, 0),
    },
    recentReferrals: auditRows.slice(0, 50),
  };
}
