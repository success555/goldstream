import {
  NextResponse,
  type NextMiddleware,
  type NextRequest,
  type NextFetchEvent,
} from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";
import {
  buildRateLimitHeaders,
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_RULES,
  rateLimitExceededResponse,
  type RateLimitRule,
} from "@/lib/rate-limit";
import { redactSensitiveLog } from "@/lib/log-redaction";

function getAllowedApiOrigins(req: NextRequest): Set<string> {
  const allowed = new Set<string>([req.nextUrl.origin]);
  const host = (
    req.headers.get("x-forwarded-host") ||
    req.headers.get("host") ||
    ""
  )
    .split(",")[0]
    ?.trim();
  if (host && /^[a-z0-9.-]+(:\d{1,5})?$/i.test(host)) {
    const proto =
      req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
      req.nextUrl.protocol.replace(":", "") ||
      "https";
    if (proto === "http" || proto === "https") {
      allowed.add(`${proto}://${host}`);
    }
  }
  const envOriginCandidates = [
    process.env.NEXT_PUBLIC_APP_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "",
    process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : "",
  ];
  for (const raw of envOriginCandidates) {
    const trimmed = raw?.trim();
    if (!trimmed) continue;
    try {
      allowed.add(new URL(trimmed).origin);
    } catch {
      // Ignore malformed optional URL
    }
  }
  return allowed;
}

function isWebhookRoute(pathname: string): boolean {
  return (
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/billing/bachs/webhook")
  );
}

const isPublicRoute = createRouteMatcher([
  "/",
  "/privacy",
  "/disclaimer",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/obs/(.*)",
  "/api/auth/me",
  "/api/pricing",
  "/api/tutorial",
  "/api/referrals/capture",
  "/api/billing/bachs/webhook",
  "/api/webhooks/clerk",
  "/api/vidu/status",
  "/api/vidu/obs/(.*)",
]);

function selectRateLimitRule(req: NextRequest): RateLimitRule | null {
  const path = req.nextUrl.pathname;
  if (path.startsWith("/sign-in") || path.startsWith("/sign-up")) {
    return RATE_LIMIT_RULES.AUTH_PAGES;
  }
  if (path.startsWith("/api/vidu/obs/")) {
    return RATE_LIMIT_RULES.OBS_SIGNALING;
  }
  if (
    path.startsWith("/api/billing/bachs/webhook") ||
    path.startsWith("/api/webhooks/clerk")
  ) {
    return RATE_LIMIT_RULES.WEBHOOK;
  }
  if (path.startsWith("/api/email")) {
    return RATE_LIMIT_RULES.EMAIL_SEND;
  }
  if (
    path.startsWith("/api/storage/upload") ||
    path.startsWith("/api/billing/bachs/checkout")
  ) {
    return RATE_LIMIT_RULES.CHECKOUT_UPLOAD;
  }
  if (path.startsWith("/api/admin")) {
    return RATE_LIMIT_RULES.ADMIN_API;
  }
  if (
    (path.startsWith("/api/pricing") || path.startsWith("/api/tutorial")) &&
    req.method !== "GET"
  ) {
    return RATE_LIMIT_RULES.ADMIN_API;
  }
  if (
    path.startsWith("/api/pricing") ||
    path.startsWith("/api/tutorial") ||
    path.startsWith("/api/vidu/status") ||
    path.startsWith("/api/auth/me")
  ) {
    return RATE_LIMIT_RULES.PUBLIC_API;
  }
  if (path.startsWith("/api/")) {
    return RATE_LIMIT_RULES.AUTH_API_WRITE;
  }
  return null;
}

let cachedClerkHandler: NextMiddleware | null = null;

function getClerkHandler(): NextMiddleware {
  if (!cachedClerkHandler) {
    cachedClerkHandler = clerkMiddleware(async (auth, req) => {
      if (!isPublicRoute(req)) {
        const { userId } = await auth();
        const hasBearer = Boolean(
          req.headers.get("authorization")?.match(/^Bearer\s+/i)
        );
        if (
          !userId &&
          !hasBearer &&
          (req.nextUrl.pathname.startsWith("/api/storage") ||
            req.nextUrl.pathname.startsWith("/api/email") ||
            req.nextUrl.pathname.startsWith("/api/vidu/proxy") ||
            req.nextUrl.pathname.startsWith("/api/admin") ||
            req.nextUrl.pathname.startsWith("/api/dashboard") ||
            req.nextUrl.pathname.startsWith("/api/billing/bachs/checkout") ||
            req.nextUrl.pathname.startsWith("/api/auth/logout-cleanup"))
        ) {
          return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
        }
      }
      return NextResponse.next();
    });
  }
  return cachedClerkHandler;
}

export default async function middleware(
  req: NextRequest,
  event: NextFetchEvent
) {
  const pathname = req.nextUrl.pathname;
  const isApi = pathname.startsWith("/api/");
  const reqOrigin = req.headers.get("origin")?.trim() || null;
  let corsOriginHeader: string | null = null;

  if (isApi && !isWebhookRoute(pathname)) {
    const allowedOrigins = getAllowedApiOrigins(req);
    if (reqOrigin) {
      if (!allowedOrigins.has(reqOrigin)) {
        return NextResponse.json(
          { error: "Cross-origin request blocked" },
          {
            status: 403,
            headers: { Vary: "Origin" },
          }
        );
      }
      corsOriginHeader = reqOrigin;
    }

    if (req.method === "OPTIONS") {
      return new NextResponse(null, {
        status: 204,
        headers: {
          ...(corsOriginHeader
            ? {
                "Access-Control-Allow-Origin": corsOriginHeader,
                "Access-Control-Allow-Credentials": "true",
              }
            : {}),
          "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Authorization",
          "Access-Control-Max-Age": "86400",
          Vary: "Origin",
        },
      });
    }
  }

  const rule = selectRateLimitRule(req);
  let rateHeaders: Record<string, string> | null = null;
  if (rule) {
    const ip = getClientIp(req);
    const result = checkRateLimit(ip, rule);
    if (!result.allowed) {
      return rateLimitExceededResponse(
        result,
        rule.id === "auth_pages"
          ? "Too many sign-in or sign-up attempts. Please wait before trying again."
          : "Too many API requests. Please slow down and try again shortly."
      );
    }
    rateHeaders = buildRateLimitHeaders(result);
  }

  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || "";
  const sk = process.env.CLERK_SECRET_KEY?.trim() || "";
  const clerkReady = /^pk_(test|live)_/.test(pk) && /^sk_(test|live)_/.test(sk);

  const response = !clerkReady
    ? NextResponse.next()
    : await (async () => {
        try {
          const handler = getClerkHandler();
          return await handler(req, event);
        } catch (err) {
          console.error("Clerk middleware error:", redactSensitiveLog(err));
          return NextResponse.next();
        }
      })();

  if (response instanceof NextResponse) {
    if (rateHeaders) {
      for (const [k, v] of Object.entries(rateHeaders)) {
        response.headers.set(k, v);
      }
    }
    if (isApi) {
      response.headers.set("Vary", "Origin");
      if (corsOriginHeader) {
        response.headers.set("Access-Control-Allow-Origin", corsOriginHeader);
        response.headers.set("Access-Control-Allow-Credentials", "true");
      }
    }
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
