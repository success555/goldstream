import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { getGoldstreamPricingTiers, type PlanId } from "@/lib/pricing";
import { createBachsCheckoutSession, getBachsConfig } from "@/lib/bachs";
import { recordPaymentTransaction } from "@/lib/payments";
import { safePublicErrorMessage } from "@/lib/log-redaction";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user?.clerkUserId) {
    return NextResponse.json(
      { error: "Please sign in before checking out a plan." },
      { status: 401 }
    );
  }

  let body: { planId?: PlanId } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const planId = body.planId;
  if (!planId || !["standard", "premium", "ultimate"].includes(planId)) {
    return NextResponse.json(
      { error: "Invalid planId. Choose standard, premium, or ultimate." },
      { status: 400 }
    );
  }

  const { tiers } = await getGoldstreamPricingTiers();
  const tier = tiers.find((t) => t.id === planId);
  if (!tier) {
    return NextResponse.json({ error: "Plan not found." }, { status: 404 });
  }

  const forwardedHost = req.headers.get("x-forwarded-host")?.trim();
  const forwardedProto = req.headers.get("x-forwarded-proto")?.trim() || "https";
  const reqOrigin = forwardedHost
    ? `${forwardedProto}://${forwardedHost}`
    : req.headers.get("origin")?.trim() || req.nextUrl.origin;

  const envAppUrl = process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "");
  const isLocalOrigin = (u: string) =>
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(u);

  const bachs = getBachsConfig();
  let origin =
    reqOrigin && !isLocalOrigin(reqOrigin)
      ? reqOrigin
      : envAppUrl && !isLocalOrigin(envAppUrl)
      ? envAppUrl
      : reqOrigin || envAppUrl || "https://goldstream-peach.vercel.app";

  // Live Bachs keys reject localhost success_url/cancel_url
  if (!bachs.sandbox && isLocalOrigin(origin)) {
    origin =
      (process.env.VERCEL_PROJECT_PRODUCTION_URL
        ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
        : null) || "https://goldstream-peach.vercel.app";
  }

  try {
    const session = await createBachsCheckoutSession({
      tier,
      customerEmail: ctx.user.email,
      clerkUserId: ctx.user.clerkUserId,
      successUrl: `${origin}/dashboard?payment=success&plan=${tier.id}`,
      cancelUrl: `${origin}/dashboard?tab=pricing&payment=cancelled`,
    });

    await recordPaymentTransaction({
      userId: ctx.profile?.id ?? null,
      clerkUserId: ctx.user.clerkUserId,
      userEmail: ctx.user.email,
      planId: tier.id,
      amountCents: Math.round(tier.priceMonthly * 100),
      currency: bachs.currency,
      credits: tier.credits,
      status: "pending",
      eventType: "checkout.created",
      externalPaymentId: session.sessionId,
    });

    return NextResponse.json({
      ok: true,
      checkoutUrl: session.checkoutUrl,
      sessionId: session.sessionId,
      sandbox: session.sandbox,
    });
  } catch (err) {
    await recordPaymentTransaction({
      userId: ctx.profile?.id ?? null,
      clerkUserId: ctx.user.clerkUserId,
      userEmail: ctx.user.email,
      planId: tier.id,
      amountCents: Math.round(tier.priceMonthly * 100),
      currency: bachs.currency,
      credits: tier.credits,
      status: "failed",
      eventType: "checkout.init_failed",
      failureReason:
        err instanceof Error ? err.message : "Failed to initialize checkout.",
    });

    return NextResponse.json(
      {
        error: safePublicErrorMessage(
          err,
          "Failed to initialize Bachs.io checkout session."
        ),
      },
      { status: 503 }
    );
  }
}
