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
    // Before Clerk keys are configured, preserve the Admin display locally.
    return {
      clerkConfigured: false,
      signedIn: false,
      isAdmin: true,
      user: null,
      profile: null,
    };
  }

  try {
    const { userId } = await auth();
    if (!userId) {
      return {
        clerkConfigured: true,
        signedIn: false,
        isAdmin: false,
        user: null,
        profile: null,
      };
    }

    const user = await currentUser();
    const primaryEmail =
      user?.emailAddresses?.find((e) => e.id === user.primaryEmailAddressId)
        ?.emailAddress ||
      user?.emailAddresses?.[0]?.emailAddress ||
      "";
    const fullName =
      [user?.firstName, user?.lastName].filter(Boolean).join(" ") ||
      user?.username ||
      null;

    const metaRole = (user?.publicMetadata as { role?: string } | undefined)
      ?.role;
    const isAdmin = metaRole === "admin" || isEmailAdmin(primaryEmail);

    let profile: ProfileRecord | null = null;
    if (primaryEmail) {
      const synced = await syncProfileToSupabase({
        clerkUserId: userId,
        email: primaryEmail,
        fullName,
        avatarUrl: user?.imageUrl ?? null,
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
    }

    return {
      clerkConfigured: true,
      signedIn: true,
      isAdmin,
      user: {
        clerkUserId: userId,
        email: primaryEmail,
        fullName,
        imageUrl: user?.imageUrl ?? null,
      },
      profile,
    };
  } catch {
    return {
      clerkConfigured: true,
      signedIn: false,
      isAdmin: false,
      user: null,
      profile: null,
    };
  }
}
