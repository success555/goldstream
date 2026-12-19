import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  getGoldstreamPricingTiers,
  saveGoldstreamPricingTiers,
  type PricingTier,
} from "@/lib/pricing";
import { getBachsConfig } from "@/lib/bachs";
import {
  ALLOWED_PLANS,
  validateEnum,
  validateIntegerRange,
  validateNumberRange,
  validateSafeText,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  const { tiers, source } = await getGoldstreamPricingTiers();
  const bachs = getBachsConfig();

  return NextResponse.json(
    {
      tiers,
      source,
      canEdit: Boolean(ctx.signedIn && ctx.isAdmin),
      bachsConfigured: bachs.configured,
      bachsSandbox: ctx.isAdmin ? bachs.sandbox : undefined,
      currency: bachs.currency,
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function PUT(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.isAdmin) {
    return NextResponse.json(
      { error: "Only admins can update Goldstream pricing plans." },
      { status: ctx.signedIn ? 403 : 401 }
    );
  }

  let body: { tiers?: PricingTier[] } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!Array.isArray(body.tiers) || body.tiers.length === 0 || body.tiers.length > 3) {
    return NextResponse.json(
      { error: "Expected 1 to 3 pricing tiers." },
      { status: 400 }
    );
  }

  const validatedTiers: PricingTier[] = [];
  for (const rawTier of body.tiers) {
    if (!rawTier || typeof rawTier !== "object") {
      return NextResponse.json({ error: "Invalid tier object." }, { status: 400 });
    }
    const idRes = validateEnum(rawTier.id, "tier.id", ALLOWED_PLANS);
    if (!idRes.ok) return NextResponse.json({ error: idRes.error }, { status: 400 });

    const nameRes = validateSafeText(rawTier.name, `${idRes.value}.name`, {
      required: true,
      minLength: 1,
      maxLength: 60,
    });
    if (!nameRes.ok) return NextResponse.json({ error: nameRes.error }, { status: 400 });

    const taglineRes = validateSafeText(rawTier.tagline, `${idRes.value}.tagline`, {
      required: true,
      minLength: 1,
      maxLength: 240,
    });
    if (!taglineRes.ok) return NextResponse.json({ error: taglineRes.error }, { status: 400 });

    const priceRes = validateNumberRange(
      rawTier.priceMonthly,
      `${idRes.value}.priceMonthly`,
      0.01,
      100000
    );
    if (!priceRes.ok) return NextResponse.json({ error: priceRes.error }, { status: 400 });

    const creditsRes = validateIntegerRange(
      rawTier.credits,
      `${idRes.value}.credits`,
      1,
      10_000_000
    );
    if (!creditsRes.ok) return NextResponse.json({ error: creditsRes.error }, { status: 400 });

    if (!Array.isArray(rawTier.features) || rawTier.features.length === 0 || rawTier.features.length > 15) {
      return NextResponse.json(
        { error: `${idRes.value}.features must have 1 to 15 items.` },
        { status: 400 }
      );
    }
    const safeFeatures: string[] = [];
    for (const f of rawTier.features) {
      const fRes = validateSafeText(f, `${idRes.value}.feature`, {
        required: true,
        maxLength: 200,
      });
      if (!fRes.ok) return NextResponse.json({ error: fRes.error }, { status: 400 });
      safeFeatures.push(fRes.value);
    }

    const productRes = validateSafeText(
      rawTier.bachsProductId ?? "",
      `${idRes.value}.bachsProductId`,
      { maxLength: 120 }
    );
    if (!productRes.ok) return NextResponse.json({ error: productRes.error }, { status: 400 });

    validatedTiers.push({
      id: idRes.value,
      name: nameRes.value,
      priceMonthly: Math.round(priceRes.value * 100) / 100,
      credits: creditsRes.value,
      popular: Boolean(rawTier.popular),
      tagline: taglineRes.value,
      features: safeFeatures,
      bachsProductId: productRes.value || null,
    });
  }

  const saved = await saveGoldstreamPricingTiers(validatedTiers);
  if (!saved.ok) {
    return NextResponse.json({ error: saved.error }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, tiers: saved.tiers, source: "supabase" },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
