"use client";

type TokenGetter = () => Promise<string | null>;

let activeTokenGetter: TokenGetter | null = null;

export function setClerkTokenGetter(getter: TokenGetter | null) {
  activeTokenGetter = getter;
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
