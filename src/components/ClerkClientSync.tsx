"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth, useUser } from "@clerk/nextjs";
import { setClerkTokenGetter } from "@/lib/clerk-client-auth";

interface ClerkClientSyncProps {
  onSync: (state: {
    isLoaded: boolean;
    isSignedIn: boolean;
    isAdmin: boolean;
  }) => void;
}

export function ClerkClientSync({ onSync }: ClerkClientSyncProps) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const { user } = useUser();

  useEffect(() => {
    setClerkTokenGetter(() => getToken());
    return () => {
      setClerkTokenGetter(null);
    };
  }, [getToken]);

  useEffect(() => {
    if (!isLoaded) return;
    const role = (user?.publicMetadata as { role?: string } | undefined)?.role;
    onSync({
      isLoaded: true,
      isSignedIn: Boolean(isSignedIn),
      isAdmin: Boolean(isSignedIn && role === "admin"),
    });
  }, [isLoaded, isSignedIn, user, onSync]);

  return null;
}

export function ClerkSignedInRedirect({ to = "/dashboard" }: { to?: string }) {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useAuth();

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      router.replace(to);
    }
  }, [isLoaded, isSignedIn, router, to]);

  return null;
}
