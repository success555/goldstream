import { headers } from "next/headers";
import {
  auth,
  createClerkClient,
  currentUser,
  verifyToken,
} from "@clerk/nextjs/server";
import { syncProfileToSupabase, type ProfileRecord } from "@/lib/supabase";
import { sendGoldstreamEmail } from "@/lib/resend";
import {
  clearFailedAuthAttempts,
  getClientIp,
  isAuthLocked,
  recordFailedAuthAttempt,
} from "@/lib/rate-limit";

export function isClerkConfigured(): boolean {
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || "";
  const sk = process.env.CLERK_SECRET_KEY?.trim() || "";
  return /^pk_(test|live)_/.test(pk) && /^sk_(test|live)_/.test(sk);
}

export function getGoldstreamClerkClient() {
  const secretKey = process.env.CLERK_SECRET_KEY?.trim() || "";
  return createClerkClient({ secretKey });
}

export function isEmailAdmin(email: string | null | undefined): boolean {
  if (!email) return false;
  const list = (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  return list.includes(email.toLowerCase());
}

export interface FallbackBillingSnapshot {
  activePlan: "none" | "standard" | "premium" | "ultimate";
  creditsBalance: number;
  monthlyAllowance: number;
  balanceFrozen?: boolean;
  creditsUsedAllTime: number;
  creditsStreamedThisWeek: number;
  previousStreamCredits: number;
  previousStreamDurationSec: number;
  previousStreamAt: string | null;
}

export interface GoldstreamSessionContext {
  clerkConfigured: boolean;
  signedIn: boolean;
  emailVerified?: boolean;
  emailVerificationRequired?: boolean;
  accountLocked?: boolean;
  balanceFrozen?: boolean;
  isAdmin: boolean;
  user: {
    clerkUserId: string;
    email: string;
    fullName: string | null;
    imageUrl: string | null;
  } | null;
  profile: ProfileRecord | null;
  fallbackBilling?: FallbackBillingSnapshot;
}

export async function getGoldstreamSessionContext(
  req?: Request
): Promise<GoldstreamSessionContext> {
  if (!isClerkConfigured()) {
    return {
      clerkConfigured: false,
      signedIn: false,
      emailVerified: false,
      isAdmin: false,
      user: null,
      profile: null,
    };
  }

  let userId: string | null = null;
  let sessionClaims: Record<string, unknown> | null = null;

  try {
    const authRes = await auth();
    userId = authRes.userId;
    sessionClaims =
      (authRes.sessionClaims as Record<string, unknown> | null) ?? null;
  } catch {
    // Fall through to Bearer token verification
  }

  // Fallback: verify Authorization: Bearer <Clerk JWT> when cookie auth() is absent or stale
  if (!userId) {
    let authHeader = req?.headers.get("authorization") || null;
    if (!authHeader) {
      try {
        const hdrs = await headers();
        authHeader = hdrs.get("authorization");
      } catch {
        // headers() not available outside request scope
      }
    }

    const match = authHeader?.match(/^Bearer\s+(.+)$/i);
    const bearerToken = match?.[1]?.trim();
    if (bearerToken) {
      const lockKey = `bearer:${req ? getClientIp(req) : "local"}`;
      const lockState = isAuthLocked(lockKey);
      if (lockState.locked) {
        return {
          clerkConfigured: true,
          signedIn: false,
          emailVerified: false,
          accountLocked: true,
          isAdmin: false,
          user: null,
          profile: null,
        };
      }
      try {
        const verified = await verifyToken(bearerToken, {
          secretKey: process.env.CLERK_SECRET_KEY?.trim() || "",
          clockSkewInMs: 60_000,
        });
        if (verified?.sub) {
          clearFailedAuthAttempts(lockKey);
          userId = verified.sub;
          sessionClaims = verified as unknown as Record<string, unknown>;
        } else {
          recordFailedAuthAttempt(lockKey);
        }
      } catch {
        // Invalid or expired token: count failed auth attempts toward lockout
        recordFailedAuthAttempt(lockKey);
      }
    }
  }

  if (!userId) {
    return {
      clerkConfigured: true,
      signedIn: false,
      emailVerified: false,
      isAdmin: false,
      user: null,
      profile: null,
    };
  }

  let primaryEmail = "";
  let fullName: string | null = null;
  let imageUrl: string | null = null;
  let metaRole: string | undefined = (
    sessionClaims?.metadata as { role?: string } | undefined
  )?.role;
  let fallbackBilling: FallbackBillingSnapshot = {
    activePlan: "none",
    creditsBalance: 0,
    monthlyAllowance: 0,
    balanceFrozen: false,
    creditsUsedAllTime: 0,
    creditsStreamedThisWeek: 0,
    previousStreamCredits: 0,
    previousStreamDurationSec: 0,
    previousStreamAt: null,
  };

  let user: Awaited<ReturnType<typeof currentUser>> = null;
  try {
    user = await currentUser();
  } catch {
    user = null;
  }

  if (!user) {
    try {
      const client = getGoldstreamClerkClient();
      user = await client.users.getUser(userId);
    } catch {
      user = null;
    }
  }

  if (user?.locked || user?.banned) {
    return {
      clerkConfigured: true,
      signedIn: false,
      emailVerified: false,
      accountLocked: true,
      balanceFrozen: false,
      isAdmin: false,
      user: null,
      profile: null,
    };
  }

  let emailVerified = sessionClaims?.email_verified === true;

  if (user) {
    const primaryEmailObj =
      user.emailAddresses?.find((e) => e.id === user.primaryEmailAddressId) ??
      user.emailAddresses?.[0];
    primaryEmail = primaryEmailObj?.emailAddress || "";
    emailVerified = primaryEmailObj?.verification?.status === "verified";
    fullName =
      [user.firstName, user.lastName].filter(Boolean).join(" ") ||
      user.username ||
      null;
    imageUrl = user.imageUrl ?? null;
    const pub = (user.publicMetadata ?? {}) as Record<string, unknown>;
    metaRole = (typeof pub.role === "string" ? pub.role : undefined) ?? metaRole;
    const planRaw = typeof pub.activePlan === "string" ? pub.activePlan : "none";
    fallbackBilling = {
      activePlan: ["standard", "premium", "ultimate"].includes(planRaw)
        ? (planRaw as FallbackBillingSnapshot["activePlan"])
        : "none",
      creditsBalance: Math.max(0, Number(pub.creditsBalance ?? 0) || 0),
      monthlyAllowance: Math.max(0, Number(pub.monthlyAllowance ?? 0) || 0),
      balanceFrozen: Boolean(pub.balanceFrozen === true),
      creditsUsedAllTime: Math.max(0, Number(pub.creditsUsedAllTime ?? 0) || 0),
      creditsStreamedThisWeek: Math.max(
        0,
        Number(pub.creditsStreamedThisWeek ?? 0) || 0
      ),
      previousStreamCredits: Math.max(
        0,
        Number(pub.previousStreamCredits ?? 0) || 0
      ),
      previousStreamDurationSec: Math.max(
        0,
        Number(pub.previousStreamDurationSec ?? 0) || 0
      ),
      previousStreamAt:
        typeof pub.previousStreamAt === "string" ? pub.previousStreamAt : null,
    };
  }

  if (!emailVerified) {
    return {
      clerkConfigured: true,
      signedIn: false,
      emailVerified: false,
      emailVerificationRequired: true,
      isAdmin: false,
      user: null,
      profile: null,
    };
  }

  const isAdmin = metaRole === "admin";
  let profile: ProfileRecord | null = null;

  if (primaryEmail) {
    try {
      const synced = await syncProfileToSupabase({
        clerkUserId: userId,
        email: primaryEmail,
        fullName,
        avatarUrl: imageUrl,
        role: isAdmin ? "admin" : "user",
      });
      profile = synced.profile;

      if (synced.isNewUser) {
        void sendGoldstreamEmail({
          to: primaryEmail,
          template: "welcome",
          userId: profile?.id,
          meta: { name: fullName || "" },
        });
      }
    } catch {
      // Never block sign-in if Supabase tables are not created yet
    }
  }

  const balanceFrozen = Boolean(
    !isAdmin &&
      (profile?.balance_frozen === true || fallbackBilling.balanceFrozen === true)
  );

  return {
    clerkConfigured: true,
    signedIn: true,
    emailVerified: true,
    emailVerificationRequired: false,
    balanceFrozen,
    isAdmin,
    user: {
      clerkUserId: userId,
      email: primaryEmail,
      fullName,
      imageUrl,
    },
    profile,
    fallbackBilling,
  };
}
