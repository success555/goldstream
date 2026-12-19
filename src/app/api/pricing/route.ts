import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  getGoldstreamPricingTiers,
  saveGoldstreamPricingTiers,
  type PricingTier,
} from "@/lib/pricing";
import { getBachsConfig } from "@/lib/bachs";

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
      { status: 403 }
    );
  }

  let body: { tiers?: PricingTier[] } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!Array.isArray(body.tiers) || body.tiers.length === 0) {
    return NextResponse.json(
      { error: "Expected a non-empty tiers array." },
      { status: 400 }
    );
  }

  const saved = await saveGoldstreamPricingTiers(body.tiers);
  if (!saved.ok) {
    return NextResponse.json({ error: saved.error }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, tiers: saved.tiers, source: "supabase" },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
