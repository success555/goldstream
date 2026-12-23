import { NextRequest, NextResponse } from "next/server";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_RULES,
} from "@/lib/rate-limit";
import {
  normalizeReferralCode,
  REFERRAL_COOKIE_NAME,
  signReferralCookieValue,
} from "@/lib/referrals";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  const rl = checkRateLimit(`ref-capture:${ip}`, RATE_LIMIT_RULES.PUBLIC_API);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many referral requests. Please try again shortly." },
      { status: 429 }
    );
  }

  let body: { code?: unknown };
  try {
    body = (await req.json()) as { code?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const code = normalizeReferralCode(body?.code);
  if (!code) {
    return NextResponse.json(
      { error: "Invalid referral code format." },
      { status: 400 }
    );
  }

  const signedValue = signReferralCookieValue(code);
  const res = NextResponse.json({ captured: true, code });
  res.cookies.set(REFERRAL_COOKIE_NAME, signedValue, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
  return res;
}
