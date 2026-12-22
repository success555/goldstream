"use client";

import React, { useEffect, useState } from "react";
import { MonitorDown } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const pwaGlobal = globalThis as unknown as {
  __goldstreamInstallPrompt?: BeforeInstallPromptEvent | null;
};

export function PwaServiceWorkerRegistrar() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Ignore service worker registration errors in unsupported contexts
      });
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      pwaGlobal.__goldstreamInstallPrompt = event as BeforeInstallPromptEvent;
      window.dispatchEvent(new Event("goldstream:pwa-installable"));
    };

    const onAppInstalled = () => {
      pwaGlobal.__goldstreamInstallPrompt = null;
      window.dispatchEvent(new Event("goldstream:pwa-installed"));
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  return null;
}

export function PwaInstallButton() {
  const [canInstall, setCanInstall] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const isStandalone =
      window.matchMedia?.("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;

    if (isStandalone) {
      setCanInstall(false);
      return;
    }

    if (pwaGlobal.__goldstreamInstallPrompt) {
      setCanInstall(true);
    }

    const onInstallable = () => setCanInstall(true);
    const onInstalled = () => setCanInstall(false);

    window.addEventListener("goldstream:pwa-installable", onInstallable);
    window.addEventListener("goldstream:pwa-installed", onInstalled);

    return () => {
      window.removeEventListener("goldstream:pwa-installable", onInstallable);
      window.removeEventListener("goldstream:pwa-installed", onInstalled);
    };
  }, []);

  if (!canInstall) return null;

  const handleInstall = async () => {
    const promptEvent = pwaGlobal.__goldstreamInstallPrompt;
    if (!promptEvent) return;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === "accepted") {
        pwaGlobal.__goldstreamInstallPrompt = null;
        setCanInstall(false);
      }
    } catch {
      // Ignore user-cancelled install prompt
    }
  };

  return (
    <button
      type="button"
      onClick={() => void handleInstall()}
      title="Install Goldstream as a desktop or mobile app"
      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition hover:bg-amber-500/25"
    >
      <MonitorDown className="h-3.5 w-3.5 text-amber-400" />
      <span className="hidden sm:inline">Install App</span>
    </button>
  );
}
