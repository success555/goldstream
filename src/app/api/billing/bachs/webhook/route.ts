import { NextRequest, NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getBachsConfig, verifyBachsWebhookSignature } from "@/lib/bachs";
import { getGoldstreamPricingTiers, type PlanId } from "@/lib/pricing";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const cfg = getBachsConfig();
  if (!cfg.webhookSecret) {
    return NextResponse.json(
      { error: "BACHS_WEBHOOK_SECRET is not configured." },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const sigHeader =
    req.headers.get("bachs-signature") ||
    req.headers.get("x-bachs-signature") ||
    req.headers.get("x-webhook-signature");

  if (!verifyBachsWebhookSignature(rawBody, sigHeader, cfg.webhookSecret)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  let event: Record<string, unknown> = {};
  try {
    event = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const eventType = String(event.type || event.event || "");
  if (
    !["collection.succeeded", "checkout.completed", "customer.subscription.created"].includes(
      eventType
    )
  ) {
    return NextResponse.json({ received: true, ignored: eventType });
  }

  const data = (event.data as Record<string, unknown> | undefined) ?? event;
  const metadata = (data.metadata as Record<string, unknown> | undefined) ?? {};
  const clerkUserId =
    typeof metadata.clerk_user_id === "string" ? metadata.clerk_user_id : null;
  const planId = (
    typeof metadata.plan_id === "string" ? metadata.plan_id : "standard"
  ) as PlanId;

  if (!clerkUserId) {
    return NextResponse.json({ received: true, skipped: "missing_clerk_user_id" });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return NextResponse.json(
      { error: "Supabase admin client unavailable." },
      { status: 500 }
    );
  }

  const { tiers } = await getGoldstreamPricingTiers();
  const tier = tiers.find((t) => t.id === planId) ?? tiers[0];
  const creditsToAdd = Number(metadata.credits) || tier.credits;
  const paymentRef = String(data.id || event.id || "");

  const { data: profile } = await supabase
    .from("profiles")
    .select("id, credits_balance")
    .eq("clerk_user_id", clerkUserId)
    .maybeSingle();

  if (!profile) {
    return NextResponse.json({ received: true, skipped: "profile_not_found" });
  }

  // Idempotency check if paymentRef is present
  if (paymentRef) {
    const { data: existingLedger } = await supabase
      .from("credit_ledger")
      .select("id")
      .eq("reference_id", `bachs:${paymentRef}`)
      .maybeSingle();

    if (existingLedger) {
      return NextResponse.json({ received: true, duplicate: true });
    }
  }

  const currentBalance = Number(profile.credits_balance ?? 0);
  const newBalance = currentBalance + creditsToAdd;

  await supabase
    .from("profiles")
    .update({
      active_plan: tier.id,
      credits_balance: newBalance,
    })
    .eq("id", profile.id);

  await supabase.from("subscriptions").insert({
    user_id: profile.id,
    plan_id: tier.id,
    price_cents: Math.round(tier.priceMonthly * 100),
    monthly_credits: tier.credits,
    status: "active",
    billing_provider: "bachs",
    provider_subscription_id: paymentRef || null,
  });

  await supabase.from("credit_ledger").insert({
    user_id: profile.id,
    delta: creditsToAdd,
    reason: "subscription_grant",
    reference_id: paymentRef ? `bachs:${paymentRef}` : null,
  });

  return NextResponse.json({
    received: true,
    credited: creditsToAdd,
    newBalance,
  });
}
