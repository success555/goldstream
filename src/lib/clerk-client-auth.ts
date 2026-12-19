"use client";

type TokenGetter = () => Promise<string | null>;
type LogoutAction = () => Promise<void>;

let activeTokenGetter: TokenGetter | null = null;
let activeLogoutAction: LogoutAction | null = null;
const activeLiveIds = new Set<string>();

export function setClerkTokenGetter(getter: TokenGetter | null) {
  activeTokenGetter = getter;
}

export function setClerkLogoutAction(action: LogoutAction | null) {
  activeLogoutAction = action;
}

export function registerActiveLiveId(liveId: string) {
  if (liveId) activeLiveIds.add(liveId);
}

export function unregisterActiveLiveId(liveId: string) {
  if (liveId) activeLiveIds.delete(liveId);
}

export function getRegisteredActiveLiveIds(): string[] {
  return [...activeLiveIds];
}

export function dispatchGoldstreamLogoutEvent() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("goldstream:logout"));
  }
}

export async function getClerkBearerToken(): Promise<string | null> {
  if (!activeTokenGetter) return null;
  try {
    return await activeTokenGetter();
  } catch {
    return null;
  }
}

export async function authFetch(
  input: RequestInfo | URL,
  init: RequestInit = {}
): Promise<Response> {
  const headers = new Headers(init.headers || {});
  const token = await getClerkBearerToken();
  if (token && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  return fetch(input, {
    ...init,
    credentials: init.credentials ?? "include",
    headers,
  });
}

export async function performFullGoldstreamLogout(): Promise<void> {
  const liveIds = getRegisteredActiveLiveIds();
  dispatchGoldstreamLogoutEvent();

  try {
    await authFetch("/api/auth/logout-cleanup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        liveIds,
        revokeAllClerkSessions: true,
      }),
      keepalive: true,
    });
  } catch {
    // Continue signOut even if cleanup request fails
  }

  activeLiveIds.clear();

  if (activeLogoutAction) {
    await activeLogoutAction();
  } else if (typeof window !== "undefined") {
    window.location.assign("/");
  }
}
