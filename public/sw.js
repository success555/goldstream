const CACHE_NAME = "goldstream-pwa-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

// Keep auth, APIs, and live streams strictly network-only to protect Clerk sessions & real-time state.
self.addEventListener("fetch", () => {
  // Default browser network handling satisfies PWA installability without risking stale auth responses.
});
