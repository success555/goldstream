import {
  NextResponse,
  type NextMiddleware,
  type NextRequest,
  type NextFetchEvent,
} from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isPublicRoute = createRouteMatcher([
  "/",
  "/privacy",
  "/disclaimer",
  "/sign-in(.*)",
  "/sign-up(.*)",
  "/obs/(.*)",
  "/api/auth/me",
  "/api/pricing",
  "/api/billing/bachs/webhook",
  "/api/webhooks/clerk",
  "/api/vidu/status",
  "/api/vidu/obs/(.*)",
]);

let cachedClerkHandler: NextMiddleware | null = null;
let cachedKeySignature = "";

function getClerkHandler(publishableKey: string, secretKey: string): NextMiddleware {
  const sig = `${publishableKey}:${secretKey.slice(0, 12)}`;
  if (!cachedClerkHandler || cachedKeySignature !== sig) {
    cachedKeySignature = sig;
    cachedClerkHandler = clerkMiddleware(
      async (auth, req) => {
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
              req.nextUrl.pathname.startsWith("/api/admin"))
          ) {
            return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
          }
        }
        return NextResponse.next();
      },
      {
        publishableKey,
        secretKey,
      }
    );
  }
  return cachedClerkHandler;
}

export default async function middleware(
  req: NextRequest,
  event: NextFetchEvent
) {
  const pk = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY?.trim() || "";
  const sk = process.env.CLERK_SECRET_KEY?.trim() || "";
  const clerkReady = /^pk_(test|live)_/.test(pk) && /^sk_(test|live)_/.test(sk);

  if (!clerkReady) {
    return NextResponse.next();
  }

  try {
    const handler = getClerkHandler(pk, sk);
    return await handler(req, event);
  } catch (err) {
    console.error("Clerk middleware error:", err);
    return NextResponse.next();
  }
}

export const config = {
  matcher: [
    "/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)",
    "/(api|trpc)(.*)",
  ],
};
