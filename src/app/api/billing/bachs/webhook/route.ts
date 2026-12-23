import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamClerkClient } from "@/lib/auth";
import { getSupabaseAdmin } from "@/lib/supabase";
import { getBachsConfig, verifyBachsWebhookSignature } from "@/lib/bachs";
import { getGoldstreamPricingTiers, type PlanId } from "@/lib/pricing";
import { isResendConfigured, sendGoldstreamEmail } from "@/lib/resend";
import { processReferralOnPaidSubscription } from "@/lib/referrals";
import { recordPaymentTransaction } from "@/lib/payments";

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
  const SUCCESS_EVENTS = new Set([
    "collection.succeeded",
    "checkout.completed",
    "customer.subscription.created",
  ]);
  const FAILED_EVENTS = new Set([
    "collection.failed",
    "payment.failed",
    "checkout.failed",
    "checkout.expired",
    "customer.subscription.payment_failed",
    "invoice.payment_failed",
  ]);

  const isSuccessEvent = SUCCESS_EVENTS.has(eventType);
  const isFailedEvent = FAILED_EVENTS.has(eventType);

  if (!isSuccessEvent && !isFailedEvent) {
    return NextResponse.json({ received: true, ignored: eventType });
  }

  const data = (event.data as Record<string, unknown> | undefined) ?? event;
  const metadata = (data.metadata as Record<string, unknown> | undefined) ?? {};
  const clerkUserId =
    typeof metadata.clerk_user_id === "string" ? metadata.clerk_user_id : null;
  const planId = (
    typeof metadata.plan_id === "string" ? metadata.plan_id : "standard"
  ) as PlanId;

  const { tiers } = await getGoldstreamPricingTiers();
  const tier = tiers.find((t) => t.id === planId) ?? tiers[0];
  const creditsToAdd = Number(metadata.credits) || tier.credits;
  const paymentRef = String(
    data.checkout_session_id ||
      data.session_id ||
      data.id ||
      event.id ||
      ""
  );
  const customerObj = (data.customer as Record<string, unknown> | undefined) ?? {};
  const customerEmail =
    (typeof customerObj.email === "string" && customerObj.email) ||
    (typeof data.customer_email === "string" && data.customer_email) ||
    (typeof metadata.customer_email === "string" && metadata.customer_email) ||
    null;

  const rawAmountNum = Number(data.amount ?? metadata.price_monthly ?? tier.priceMonthly);
  const amountCents = Number.isFinite(rawAmountNum) && rawAmountNum > 0
    ? Math.round(rawAmountNum * 100)
    : Math.round(tier.priceMonthly * 100);
  const currency =
    (typeof data.currency === "string" && data.currency) || cfg.currency || "USD";

  if (isFailedEvent) {
    const failureReason =
      (typeof data.failure_reason === "string" && data.failure_reason) ||
      (typeof data.decline_reason === "string" && data.decline_reason) ||
      (typeof data.error_message === "string" && data.error_message) ||
      (typeof data.message === "string" && data.message) ||
      (typeof data.reason === "string" && data.reason) ||
      `Payment ${eventType.replace(".", " ")}`;

    await recordPaymentTransaction({
      clerkUserId,
      userEmail: customerEmail,
      planId: tier.id,
      amountCents,
      currency,
      credits: creditsToAdd,
      status: "failed",
      eventType,
      externalPaymentId: paymentRef || null,
      failureReason,
    });

    return NextResponse.json({
      received: true,
      recorded: "failed",
      eventType,
    });
  }

  if (!clerkUserId) {
    await recordPaymentTransaction({
      clerkUserId: null,
      userEmail: customerEmail,
      planId: tier.id,
      amountCents,
      currency,
      credits: creditsToAdd,
      status: "succeeded",
      eventType,
      externalPaymentId: paymentRef || null,
    });
    return NextResponse.json({ received: true, skipped: "missing_clerk_user_id" });
  }

  let newBalance = creditsToAdd;
  let credited = false;
  let buyerProfileId: string | null = null;
  let priorSubsCount = 0;

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("id, credits_balance")
      .eq("clerk_user_id", clerkUserId)
      .maybeSingle();

    if (profile) {
      buyerProfileId = String(profile.id);
      if (paymentRef) {
        const { data: existingLedger } = await supabase
          .from("credit_ledger")
          .select("id")
          .eq("notes", `bachs:${paymentRef}`)
          .maybeSingle();

        if (existingLedger) {
          return NextResponse.json({ received: true, duplicate: true });
        }
      }

      const { count: existingSubCount } = await supabase
        .from("subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", profile.id);
      priorSubsCount = existingSubCount ?? 0;

      const noteKey = paymentRef
        ? `bachs:${paymentRef}`
        : `Bachs checkout (${tier.id})`;

      const rpcRes = await supabase.rpc("apply_credit_adjustment", {
        p_user_id: profile.id,
        p_delta: creditsToAdd,
        p_reason: "subscription_grant",
        p_notes: noteKey,
        p_active_plan: tier.id,
        p_monthly_allowance: tier.credits,
      });

      if (!rpcRes.error && typeof rpcRes.data === "number") {
        newBalance = rpcRes.data;
        credited = true;
      } else {
        const currentBalance = Number(profile.credits_balance ?? 0);
        newBalance = currentBalance + creditsToAdd;

        const { error: updErr } = await supabase
          .from("profiles")
          .update({
            active_plan: tier.id,
            monthly_credit_allowance: tier.credits,
            credits_balance: newBalance,
          })
          .eq("id", profile.id);

        if (!updErr) {
          credited = true;
          await supabase.from("credit_ledger").insert({
            user_id: profile.id,
            delta_credits: creditsToAdd,
            reason: "subscription_grant",
            notes: noteKey,
          });
        }
      }

      if (credited) {
        const periodEnd = new Date(
          Date.now() + 30 * 24 * 60 * 60 * 1000
        ).toISOString();

        await supabase.from("subscriptions").insert({
          user_id: profile.id,
          tier: tier.id,
          price_usd_cents: Math.round(tier.priceMonthly * 100),
          credits_per_month: tier.credits,
          status: "active",
          external_subscription_id: paymentRef || null,
          current_period_end: periodEnd,
        });
      }
    }
  }

  // Keep Clerk metadata updated & prevent duplicate processing in Clerk fallback
  let priorClerkSubscribed = false;
  try {
    const clerk = getGoldstreamClerkClient();
    const clerkUser = await clerk.users.getUser(clerkUserId);
    const pub = (clerkUser.publicMetadata ?? {}) as Record<string, unknown>;
    const processedRefs = Array.isArray(pub.processedPaymentRefs)
      ? (pub.processedPaymentRefs as string[])
      : [];
    priorClerkSubscribed = Boolean(pub.hasSubscribedHistory === true);
    if (paymentRef && processedRefs.includes(paymentRef) && !credited) {
      return NextResponse.json({ received: true, duplicate: true });
    }
    if (!credited) {
      newBalance =
        Math.max(0, Number(pub.creditsBalance ?? 0) || 0) + creditsToAdd;
    }
    await clerk.users.updateUserMetadata(clerkUserId, {
      publicMetadata: {
        ...pub,
        activePlan: tier.id,
        hasSubscribedHistory: true,
        creditsBalance: newBalance,
        monthlyAllowance: tier.credits,
        processedPaymentRefs: paymentRef
          ? [...processedRefs.slice(-24), paymentRef]
          : processedRefs,
      },
    });

    const primaryEmail = clerkUser.emailAddresses?.[0]?.emailAddress;
    if (isResendConfigured() && primaryEmail) {
      void sendGoldstreamEmail({
        to: primaryEmail,
        template: "plan_activated",
        meta: { plan: tier.name, credits: creditsToAdd },
      });
    }
  } catch {
    // Non-fatal
  }

  // Process referral bonus (friend's 1st paid subscription only + unlock buyer's locked bonuses)
  let referralOutcome = {
    unlockedOwnBonusCredits: 0,
    awardedReferrerCredits: 0,
    awardedReferrerUnlocked: false,
  };
  try {
    referralOutcome = await processReferralOnPaidSubscription({
      buyerClerkUserId: clerkUserId,
      buyerProfileId,
      planId: tier.id,
      planCredits: creditsToAdd,
      paymentRef,
      priorSubscriptionsCount: Math.max(
        priorSubsCount,
        priorClerkSubscribed ? 1 : 0
      ),
    });
    if (referralOutcome.unlockedOwnBonusCredits > 0) {
      newBalance += referralOutcome.unlockedOwnBonusCredits;
    }
  } catch {
    // Non-fatal; subscription credit already succeeded
  }

  await recordPaymentTransaction({
    userId: buyerProfileId,
    clerkUserId,
    userEmail: customerEmail,
    planId: tier.id,
    amountCents,
    currency,
    credits: creditsToAdd,
    status: "succeeded",
    eventType,
    externalPaymentId: paymentRef || null,
  });

  return NextResponse.json({
    received: true,
    credited: creditsToAdd,
    newBalance,
    referralOutcome,
  });
}
