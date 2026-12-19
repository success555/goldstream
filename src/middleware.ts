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
          console.error("Clerk middleware error:", err);
          return NextResponse.next();
        }
      })();

  if (rateHeaders && response instanceof NextResponse) {
    for (const [k, v] of Object.entries(rateHeaders)) {
      response.headers.set(k, v);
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
