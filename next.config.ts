import type { NextConfig } from "next";

function resolveClerkFrontendOrigin(): string | null {
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || "";
  const m = pk.match(/^pk_(?:test|live)_(.+)$/);
  if (!m) return null;
  try {
    const decoded = Buffer.from(m[1], "base64")
      .toString("utf8")
      .replace(/\$+$/, "")
      .trim();
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(decoded)) {
      return `https://${decoded}`;
    }
  } catch {
    return null;
  }
  return null;
}

function buildCsp(frameAncestors: string): string {
  const clerkFapi = resolveClerkFrontendOrigin();
  const extraClerk = clerkFapi ? ` ${clerkFapi}` : "";
  let extraClerkWildcard = "";
  if (clerkFapi) {
    try {
      const host = new URL(clerkFapi).hostname;
      const parts = host.split(".");
      if (parts.length >= 3 && parts[0] === "clerk") {
        extraClerkWildcard = ` https://*.${parts.slice(1).join(".")}`;
      }
    } catch {
      // ignore
    }
  }

  return [
    "default-src 'self'",
    "base-uri 'self'",
    `frame-ancestors ${frameAncestors}`,
    "object-src 'none'",
    `form-action 'self' https://*.clerk.accounts.dev https://*.clerk.com https://accounts.google.com https://checkout.bachs.io${extraClerk}${extraClerkWildcard}`,
    `script-src 'self' 'unsafe-inline' https://*.clerk.accounts.dev https://*.clerk.com https://*.protect.clerk.com https://challenges.cloudflare.com https://accounts.google.com https://apis.google.com https://g.alicdn.com${extraClerk}${extraClerkWildcard}`,
    "style-src 'self' 'unsafe-inline'",
    `worker-src 'self' blob: https://challenges.cloudflare.com`,
    "child-src 'self' blob:",
    `img-src 'self' data: blob: https://img.clerk.com https://*.googleusercontent.com https://*.supabase.co${extraClerk}${extraClerkWildcard}`,
    "media-src 'self' blob: mediastream: https://*.supabase.co",
    "font-src 'self' data:",
    `frame-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://*.protect.clerk.com https://challenges.cloudflare.com https://accounts.google.com https://www.youtube.com https://player.vimeo.com${extraClerk}${extraClerkWildcard}`,
    `connect-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://api.clerk.com https://clerk-telemetry.com https://*.clerk-telemetry.com https://img.clerk.com https://*.protect.clerk.com:* https://challenges.cloudflare.com https://accounts.google.com https://oauth2.googleapis.com https://www.googleapis.com https://*.supabase.co https://*.aliyuncs.com https://*.alicdn.com https://*.alivecdn.com${process.env.NODE_ENV !== "production" ? " http://*.alivecdn.com" : ""} https://time.akamai.com wss: wss://api.vidu.com wss://api.vidu.cn wss://*.aliyuncs.com wss://*.alivecdn.com${extraClerk}${extraClerkWildcard}`,
  ].join("; ");
}

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  compiler: {
    removeConsole:
      process.env.NODE_ENV === "production"
        ? { exclude: ["error", "warn"] }
        : false,
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(self), microphone=(self), geolocation=(), payment=()",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          {
            key: "X-DNS-Prefetch-Control",
            value: "off",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
          {
            key: "X-Permitted-Cross-Domain-Policies",
            value: "none",
          },
        ],
      },
      {
        source: "/((?!obs/).*)",
        headers: [
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Content-Security-Policy",
            value: buildCsp("'self'"),
          },
        ],
      },
      {
        source: "/obs/(.*)",
        headers: [
          {
            key: "Content-Security-Policy",
            value: buildCsp("*"),
          },
        ],
      },
      {
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
