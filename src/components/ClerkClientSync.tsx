"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAuth, useClerk, useUser } from "@clerk/nextjs";
import {
  authFetch,
  dispatchGoldstreamLogoutEvent,
  getRegisteredActiveLiveIds,
  setClerkLogoutAction,
  setClerkTokenGetter,
} from "@/lib/clerk-client-auth";

interface ClerkClientSyncProps {
  onSync: (state: {
    isLoaded: boolean;
    isSignedIn: boolean;
    isAdmin: boolean;
    userId?: string | null;
    emailVerificationRequired?: boolean;
    pendingEmail?: string | null;
  }) => void;
  onLoggedOut?: () => void;
}

export function ClerkClientSync({ onSync, onLoggedOut }: ClerkClientSyncProps) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { signOut } = useClerk();
  const { user } = useUser();
  const wasSignedInRef = useRef<boolean | null>(null);

  useEffect(() => {
    setClerkTokenGetter(() => getToken());
    setClerkLogoutAction(async () => {
      await signOut({ redirectUrl: "/" });
    });
    return () => {
      setClerkTokenGetter(null);
      setClerkLogoutAction(null);
    };
  }, [getToken, signOut]);

  useEffect(() => {
    if (!isLoaded) return;

    const nowSignedIn = Boolean(isSignedIn);
    if (wasSignedInRef.current === true && !nowSignedIn) {
      const liveIds = getRegisteredActiveLiveIds();
      dispatchGoldstreamLogoutEvent();
      if (liveIds.length > 0) {
        void authFetch("/api/auth/logout-cleanup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            liveIds,
            revokeAllClerkSessions: false,
          }),
          keepalive: true,
        }).catch(() => {});
      }
      onLoggedOut?.();
    }
    wasSignedInRef.current = nowSignedIn;

    const primaryEmailObj =
      user?.emailAddresses?.find((e) => e.id === user.primaryEmailAddressId) ??
      user?.emailAddresses?.[0];
    const isEmailVerified =
      primaryEmailObj?.verification?.status === "verified";
    const emailVerificationRequired = Boolean(
      nowSignedIn && user && !isEmailVerified
    );
    const verifiedSignedIn = Boolean(nowSignedIn && isEmailVerified);

    const role = (user?.publicMetadata as { role?: string } | undefined)?.role;
    onSync({
      isLoaded: true,
      isSignedIn: verifiedSignedIn,
      isAdmin: Boolean(verifiedSignedIn && role === "admin"),
      userId: verifiedSignedIn ? (user?.id ?? null) : null,
      emailVerificationRequired,
      pendingEmail: primaryEmailObj?.emailAddress ?? null,
    });
  }, [isLoaded, isSignedIn, user, onSync, onLoggedOut]);

  return null;
}

export function ClerkSignedInRedirect({ to = "/dashboard" }: { to?: string }) {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();
  const { user } = useUser();

  useEffect(() => {
    const primaryEmailObj =
      user?.emailAddresses?.find((e) => e.id === user.primaryEmailAddressId) ??
      user?.emailAddresses?.[0];
    const isEmailVerified =
      primaryEmailObj?.verification?.status === "verified";
    if (isLoaded && isSignedIn && isEmailVerified) {
      router.replace(to);
    }
  }, [isLoaded, isSignedIn, user, router, to]);

  return null;
}
