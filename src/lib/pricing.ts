import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

export type PlanId = "standard" | "premium" | "ultimate";

export interface PricingTier {
  id: PlanId;
  name: string;
  priceMonthly: number;
  credits: number;
  popular?: boolean;
  tagline: string;
  features: string[];
  bachsProductId?: string | null;
}

/** Format 1-credit-per-second balances into exact clock hours, minutes, and seconds. */
export function formatCreditDuration(credits: number): string {
  const totalSec = Math.max(0, Math.floor(Number(credits) || 0));
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  if (hours > 0) {
    const parts = [`${hours}h`, `${mins}m`];
    if (secs > 0) parts.push(`${secs}s`);
    return parts.join(" ");
  }
  return secs > 0 || mins === 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

export const DEFAULT_GOLDSTREAM_TIERS: PricingTier[] = [
  {
    id: "standard",
    name: "Standard",
    priceMonthly: 15,
    credits: 700,
    popular: false,
    tagline: "For creators starting with live camera-to-image transformation.",
    features: [
      "700 credits / month (11m 40s live)",
      "1 credit = 1 second of live Gold stream Ai",
      "Device default camera & mic capture",
      "Up to 1080p real-time stream output",
      "Desktop Virtual Camera compatible (OBS)",
    ],
  },
  {
    id: "premium",
    name: "Premium",
    priceMonthly: 49,
    credits: 3500,
    popular: true,
    tagline: "Balanced monthly allowance for regular live streams and calls.",
    features: [
      "3,500 credits / month (58m 20s live)",
      "1 credit = 1 second of live Gold stream Ai",
      "Zero-downtime target image & prompt swaps",
      "Full WebSocket control & API Docs access",
      "Desktop Virtual Camera compatible (OBS)",
    ],
  },
  {
    id: "ultimate",
    name: "Ultimate",
    priceMonthly: 150,
    credits: 10000,
    popular: false,
    tagline: "High-volume monthly capacity for heavy daily broadcasting.",
    features: [
      "10,000 credits / month (2h 46m 40s live)",
      "1 credit = 1 second of live Gold stream Ai",
      "Live session usage & duration telemetry",
      "Priority studio configuration & WSS lab",
      "Desktop Virtual Camera compatible (OBS)",
    ],
  },
];

const PLAN_ORDER: Record<PlanId, number> = {
  standard: 1,
  premium: 2,
  ultimate: 3,
};

function sanitizeTier(raw: Partial<PricingTier>, fallback: PricingTier): PricingTier {
  const priceNum = Number(raw.priceMonthly);
  const creditsNum = Number(raw.credits);
  const features = Array.isArray(raw.features)
    ? raw.features
        .map((f) => String(f).trim().replace(/Vidu S3-Editing|Vidu S3/gi, "Gold stream Ai"))
        .filter(Boolean)
    : fallback.features;

  return {
    id: fallback.id,
    name: String(raw.name || fallback.name).trim() || fallback.name,
    priceMonthly:
      Number.isFinite(priceNum) && priceNum > 0
        ? Math.round(priceNum * 100) / 100
        : fallback.priceMonthly,
    credits:
      Number.isFinite(creditsNum) && creditsNum > 0
        ? Math.round(creditsNum)
        : fallback.credits,
    popular:
      typeof raw.popular === "boolean" ? raw.popular : Boolean(fallback.popular),
    tagline: String(raw.tagline || fallback.tagline).trim() || fallback.tagline,
    features: features.length > 0 ? features : fallback.features,
    bachsProductId:
      typeof raw.bachsProductId === "string" && raw.bachsProductId.trim()
        ? raw.bachsProductId.trim()
        : null,
  };
}

export async function getGoldstreamPricingTiers(): Promise<{
  tiers: PricingTier[];
  source: "supabase" | "default";
}> {
  if (!isSupabaseConfigured()) {
    return { tiers: DEFAULT_GOLDSTREAM_TIERS, source: "default" };
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return { tiers: DEFAULT_GOLDSTREAM_TIERS, source: "default" };
  }

  const { data, error } = await supabase
    .from("pricing_plans")
    .select("*")
    .order("sort_order", { ascending: true });

  if (error || !data || data.length === 0) {
    return { tiers: DEFAULT_GOLDSTREAM_TIERS, source: "default" };
  }

  const byId = new Map<string, Record<string, unknown>>();
  for (const row of data) {
    byId.set(String(row.id), row);
  }

  const tiers = DEFAULT_GOLDSTREAM_TIERS.map((fallback) => {
    const row = byId.get(fallback.id);
    if (!row) return fallback;
    return sanitizeTier(
      {
        id: fallback.id,
        name: String(row.name ?? fallback.name),
        priceMonthly: Number(row.price_monthly ?? fallback.priceMonthly),
        credits: Number(row.credits ?? fallback.credits),
        popular: Boolean(row.popular),
        tagline: String(row.tagline ?? fallback.tagline),
        features: Array.isArray(row.features)
          ? (row.features as string[])
          : fallback.features,
        bachsProductId:
          typeof row.bachs_product_id === "string" ? row.bachs_product_id : null,
      },
      fallback
    );
  });

  return { tiers, source: "supabase" };
}

export async function saveGoldstreamPricingTiers(
  inputTiers: PricingTier[]
): Promise<{ ok: true; tiers: PricingTier[] } | { ok: false; error: string }> {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      ok: false,
      error: "Supabase service role is not configured in environment variables.",
    };
  }

  const normalized = DEFAULT_GOLDSTREAM_TIERS.map((fallback) => {
    const match = inputTiers.find((t) => t.id === fallback.id) ?? fallback;
    return sanitizeTier(match, fallback);
  });

  const rows = normalized.map((tier) => ({
    id: tier.id,
    sort_order: PLAN_ORDER[tier.id],
    name: tier.name,
    price_monthly: tier.priceMonthly,
    credits: tier.credits,
    popular: Boolean(tier.popular),
    tagline: tier.tagline,
    features: tier.features,
    bachs_product_id: tier.bachsProductId ?? null,
    updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase
    .from("pricing_plans")
    .upsert(rows, { onConflict: "id" });

  if (error) {
    const needsSchema =
      error.message.includes("pricing_plans") ||
      error.message.toLowerCase().includes("does not exist");
    return {
      ok: false,
      error: needsSchema
        ? "Supabase table 'pricing_plans' was not found. Run the updated supabase/schema.sql in Supabase SQL Editor first."
        : error.message,
    };
  }

  return { ok: true, tiers: normalized };
}
