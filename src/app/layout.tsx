import type { Metadata, Viewport } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { isClerkConfigured } from "@/lib/auth";
import { GOLDSTREAM_CLERK_APPEARANCE } from "@/lib/clerk-theme";
import { PwaServiceWorkerRegistrar } from "@/components/PwaManager";
import "./globals.css";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Goldstream — Real-Time Camera-to-Image Stream Studio",
  description:
    "Responsive web and mobile Camera-to-Image real-time stream editing studio powered by Gold stream Ai, Clerk, Supabase, and Resend.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "Goldstream",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#09090b",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const clerkReady = isClerkConfigured();

  const body = (
    <html lang="en">
      <body className="min-h-screen bg-[#09090b] font-sans text-zinc-100 antialiased selection:bg-amber-500/30 selection:text-amber-200">
        <PwaServiceWorkerRegistrar />
        {children}
      </body>
    </html>
  );

  if (clerkReady) {
    return (
      <ClerkProvider
        appearance={GOLDSTREAM_CLERK_APPEARANCE}
        signInUrl="/sign-in"
        signUpUrl="/sign-up"
        signInForceRedirectUrl="/dashboard"
        signUpForceRedirectUrl="/dashboard"
        signInFallbackRedirectUrl="/dashboard"
        signUpFallbackRedirectUrl="/dashboard"
      >
        {body}
      </ClerkProvider>
    );
  }

  return body;
}
