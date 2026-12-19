import crypto from "crypto";
import type { PricingTier } from "@/lib/pricing";

export interface BachsConfig {
  apiKey: string;
  webhookSecret: string;
  baseUrl: string;
  currency: string;
  configured: boolean;
  sandbox: boolean;
}

export function getBachsConfig(): BachsConfig {
  const apiKey = (process.env.BACHS_API_KEY || "").trim();
  const webhookSecret = (process.env.BACHS_WEBHOOK_SECRET || "").trim();
  const overrideUrl = (process.env.BACHS_API_BASE_URL || "").trim().replace(/\/+$/, "");
  const currency = (process.env.BACHS_CURRENCY || "USD").trim().toUpperCase();
  const sandbox = apiKey.startsWith("sk_sandbox_");
  const baseUrl =
    overrideUrl ||
    (sandbox ? "https://sandbox-api.bachs.io" : "https://api.bachs.io");

  return {
    apiKey,
    webhookSecret,
    baseUrl,
    currency: currency || "USD",
    configured: apiKey.length > 0 && !apiKey.includes("replace_me"),
    sandbox,
  };
}

export async function createBachsCheckoutSession(params: {
  tier: PricingTier;
  customerEmail?: string | null;
  clerkUserId: string;
  successUrl: string;
  cancelUrl: string;
}) {
  const cfg = getBachsConfig();
  if (!cfg.configured) {
    throw new Error(
      "Bachs.io checkout is not configured yet. Add BACHS_API_KEY and BACHS_WEBHOOK_SECRET in .env.local (or Vercel Environment Variables)."
    );
  }

  const payload: Record<string, unknown> = {
    success_url: params.successUrl,
    cancel_url: params.cancelUrl,
    metadata: {
      clerk_user_id: params.clerkUserId,
      plan_id: params.tier.id,
      plan_name: params.tier.name,
      credits: String(params.tier.credits),
      price_monthly: String(params.tier.priceMonthly),
    },
  };

  if (params.tier.bachsProductId) {
    payload.product_cart = [
      {
        product_id: params.tier.bachsProductId,
        quantity: 1,
      },
    ];
  } else {
    payload.pricing = {
      currency: cfg.currency,
      amount: params.tier.priceMonthly.toFixed(2),
    };
  }

  if (params.customerEmail) {
    payload.customer = {
      email: params.customerEmail,
    };
  }

  const res = await fetch(`${cfg.baseUrl}/v1/checkout-sessions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const message =
      (typeof data.detail === "string" && data.detail) ||
      (typeof data.message === "string" && data.message) ||
      (typeof data.error === "string" && data.error) ||
      `Bachs API returned HTTP ${res.status}`;
    throw new Error(message);
  }

  const inner =
    (data.data as Record<string, unknown> | undefined) ?? data;
  const checkoutUrl =
    (typeof inner.checkout_url === "string" && inner.checkout_url) ||
    (typeof inner.url === "string" && inner.url) ||
    (typeof data.checkout_url === "string" && data.checkout_url) ||
    "";

  if (!checkoutUrl) {
    throw new Error("Bachs API response did not include a checkout_url.");
  }

  return {
    checkoutUrl,
    sessionId:
      (typeof inner.id === "string" && inner.id) ||
      (typeof data.id === "string" && data.id) ||
      null,
    sandbox: cfg.sandbox,
  };
}

export function verifyBachsWebhookSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string
): boolean {
  if (!signatureHeader || !secret) return false;

  const trimmed = signatureHeader.trim();
  let timestampPart = "";
  let sigCandidate = trimmed;

  if (trimmed.includes(",") && trimmed.includes("=")) {
    const parts = trimmed.split(",").map((p) => p.trim());
    for (const part of parts) {
      if (part.startsWith("t=")) timestampPart = part.slice(2);
      if (part.startsWith("v1=")) sigCandidate = part.slice(3);
    }
  } else if (trimmed.startsWith("sha256=")) {
    sigCandidate = trimmed.slice(7);
  }

  const payloadsToTry = timestampPart
    ? [`${timestampPart}.${rawBody}`, rawBody]
    : [rawBody];

  if (timestampPart) {
    const tsNum = Number(timestampPart);
    if (!Number.isFinite(tsNum)) {
      return false;
    }
    const tsMs = tsNum > 1e12 ? tsNum : tsNum * 1000;
    if (Math.abs(Date.now() - tsMs) > 5 * 60 * 1000) {
      return false;
    }
  }

  const normalizedSig = sigCandidate.toLowerCase();
  for (const candidatePayload of payloadsToTry) {
    const expectedHex = crypto
      .createHmac("sha256", secret)
      .update(candidatePayload, "utf8")
      .digest("hex")
      .toLowerCase();

    const a = Buffer.from(normalizedSig, "utf8");
    const b = Buffer.from(expectedHex, "utf8");
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }

  return false;
}
