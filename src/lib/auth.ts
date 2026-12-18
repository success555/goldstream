import { auth, currentUser } from "@clerk/nextjs/server";
import { syncProfileToSupabase, type ProfileRecord } from "@/lib/supabase";
import { sendGoldstreamEmail } from "@/lib/resend";

export function isClerkConfigured(): boolean {
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || "";
  const sk = process.env.CLERK_SECRET_KEY?.trim() || "";
  return /^pk_(test|live)_/.test(pk) && /^sk_(test|live)_/.test(sk);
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

export async function getGoldstreamSessionContext(): Promise<GoldstreamSessionContext> {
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
    sessionClaims = (authRes.sessionClaims as Record<string, unknown> | null) ?? null;
  } catch {
    return {
      clerkConfigured: true,
      signedIn: false,
      isAdmin: false,
      user: null,
      profile: null,
    };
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

  try {
    const user = await currentUser();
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
  } catch {
    // Keep signedIn: true even if currentUser() lookup fails transiently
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
