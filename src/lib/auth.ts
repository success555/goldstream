import { headers } from "next/headers";
import {
  auth,
  createClerkClient,
  currentUser,
  verifyToken,
} from "@clerk/nextjs/server";
import { syncProfileToSupabase, type ProfileRecord } from "@/lib/supabase";
import { sendGoldstreamEmail } from "@/lib/resend";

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

export interface GoldstreamSessionContext {
  clerkConfigured: boolean;
  signedIn: boolean;
  isAdmin: boolean;
  user: {
    clerkUserId: string;
    email: string;
    fullName: string | null;
    imageUrl: string | null;
  } | null;
  profile: ProfileRecord | null;
}

export async function getGoldstreamSessionContext(
  req?: Request
): Promise<GoldstreamSessionContext> {
  if (!isClerkConfigured()) {
    return {
      clerkConfigured: false,
      signedIn: false,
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
      try {
        const verified = await verifyToken(bearerToken, {
          secretKey: process.env.CLERK_SECRET_KEY?.trim() || "",
          clockSkewInMs: 60_000,
        });
        if (verified?.sub) {
          userId = verified.sub;
          sessionClaims = verified as unknown as Record<string, unknown>;
        }
      } catch {
        // Invalid or expired token
      }
    }
  }

  if (!userId) {
    return {
      clerkConfigured: true,
      signedIn: false,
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

  if (user) {
    primaryEmail =
      user.emailAddresses?.find((e) => e.id === user.primaryEmailAddressId)
        ?.emailAddress ||
      user.emailAddresses?.[0]?.emailAddress ||
      "";
    fullName =
      [user.firstName, user.lastName].filter(Boolean).join(" ") ||
      user.username ||
      null;
    imageUrl = user.imageUrl ?? null;
    metaRole =
      (user.publicMetadata as { role?: string } | undefined)?.role ??
      metaRole;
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

  return {
    clerkConfigured: true,
    signedIn: true,
    isAdmin,
    user: {
      clerkUserId: userId,
      email: primaryEmail,
      fullName,
      imageUrl,
    },
    profile,
  };
}
