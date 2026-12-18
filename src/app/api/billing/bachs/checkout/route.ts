import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import { getGoldstreamPricingTiers, type PlanId } from "@/lib/pricing";
import { createBachsCheckoutSession } from "@/lib/bachs";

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

  const origin =
    process.env.NEXT_PUBLIC_APP_URL?.trim().replace(/\/+$/, "") ||
    req.nextUrl.origin;

  try {
    const session = await createBachsCheckoutSession({
      tier,
      customerEmail: ctx.user.email,
      clerkUserId: ctx.user.clerkUserId,
      successUrl: `${origin}/dashboard?payment=success&plan=${tier.id}`,
      cancelUrl: `${origin}/dashboard?tab=pricing&payment=cancelled`,
    });

    return NextResponse.json({
      ok: true,
      checkoutUrl: session.checkoutUrl,
      sessionId: session.sessionId,
      sandbox: session.sandbox,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? err.message
            : "Failed to initialize Bachs.io checkout session.",
      },
      { status: 503 }
    );
  }
}
