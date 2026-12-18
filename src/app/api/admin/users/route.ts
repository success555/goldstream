import { NextRequest, NextResponse } from "next/server";
import {
  getGoldstreamClerkClient,
  getGoldstreamSessionContext,
  isClerkConfigured,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { getGoldstreamPricingTiers } from "@/lib/pricing";

export interface AdminUserItem {
  id: string;
  clerkUserId: string;
  email: string;
  fullName: string | null;
  role: "admin" | "user";
  activePlan: "none" | "standard" | "premium" | "ultimate";
  creditsBalance: number;
  createdAt: string;
  source: "supabase+clerk" | "clerk" | "supabase";
}

const PLAN_CREDITS: Record<"standard" | "premium" | "ultimate", { priceCents: number; credits: number }> = {
  standard: { priceCents: 1500, credits: 700 },
  premium: { priceCents: 4900, credits: 3500 },
  ultimate: { priceCents: 15000, credits: 10000 },
};

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.isAdmin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }

  const supabase = getSupabaseAdmin();
  const profileByClerkId = new Map<string, Record<string, unknown>>();
  let supabaseError: string | null = null;

  if (supabase) {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    if (error) {
      supabaseError = error.message;
    } else if (data) {
      for (const row of data) {
        profileByClerkId.set(String(row.clerk_user_id), row);
      }
    }
  }

  const users: AdminUserItem[] = [];
  const seenClerkIds = new Set<string>();

  if (isClerkConfigured()) {
    try {
      const client = getGoldstreamClerkClient();
      const clerkRes = await client.users.getUserList({
        limit: 100,
        orderBy: "-created_at",
      });
      for (const u of clerkRes.data) {
        const email =
          u.emailAddresses?.find((e) => e.id === u.primaryEmailAddressId)
            ?.emailAddress ||
          u.emailAddresses?.[0]?.emailAddress ||
          "";
        const fullName =
          [u.firstName, u.lastName].filter(Boolean).join(" ") ||
          u.username ||
          null;
        const metaRole = (u.publicMetadata as { role?: string } | undefined)?.role;
        const role: "admin" | "user" = metaRole === "admin" ? "admin" : "user";

        const sbRow = profileByClerkId.get(u.id);
        seenClerkIds.add(u.id);

        users.push({
          id: sbRow ? String(sbRow.id) : u.id,
          clerkUserId: u.id,
          email,
          fullName,
          role,
          activePlan: (sbRow?.active_plan as AdminUserItem["activePlan"]) || "none",
          creditsBalance: Number(sbRow?.credits_balance ?? 0),
          createdAt: new Date(u.createdAt).toISOString(),
          source: sbRow ? "supabase+clerk" : "clerk",
        });
      }
    } catch (err) {
      return NextResponse.json(
        {
          error: err instanceof Error ? err.message : "Failed to load Clerk users",
        },
        { status: 500 }
      );
    }
  }

  for (const [clerkId, row] of profileByClerkId.entries()) {
    if (seenClerkIds.has(clerkId)) continue;
    users.push({
      id: String(row.id),
      clerkUserId: clerkId,
      email: String(row.email),
      fullName: (row.full_name as string | null) ?? null,
      role: row.role === "admin" ? "admin" : "user",
      activePlan: (row.active_plan as AdminUserItem["activePlan"]) || "none",
      creditsBalance: Number(row.credits_balance ?? 0),
      createdAt: String(row.created_at),
      source: "supabase",
    });
  }

  return NextResponse.json({
    users,
    clerkConfigured: isClerkConfigured(),
    supabaseConfigured: isSupabaseConfigured(),
    supabaseError,
  });
}

interface PatchUserBody {
  clerkUserId: string;
  role?: "admin" | "user";
  plan?: "standard" | "premium" | "ultimate";
  addCredits?: number;
  creditAction?: "fund" | "deduct";
  amount?: number;
  notes?: string;
}

export async function PATCH(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.isAdmin) {
    return NextResponse.json({ error: "Admin access required" }, { status: 403 });
  }

  let body: PatchUserBody;
  try {
    body = (await req.json()) as PatchUserBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (!body.clerkUserId) {
    return NextResponse.json({ error: "clerkUserId is required" }, { status: 400 });
  }

  if (body.role && isClerkConfigured()) {
    const client = getGoldstreamClerkClient();
    await client.users.updateUserMetadata(body.clerkUserId, {
      publicMetadata: { role: body.role },
    });
  }

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    if (body.plan || body.creditAction || typeof body.addCredits === "number") {
      return NextResponse.json(
        {
          error:
            "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to fund or deduct credits.",
        },
        { status: 503 }
      );
    }
    return NextResponse.json({ ok: true });
  }

  let { data: existing, error: fetchError } = await supabase
    .from("profiles")
    .select("*")
    .eq("clerk_user_id", body.clerkUserId)
    .maybeSingle();

  if (fetchError) {
    const missingTable =
      fetchError.message.includes("profiles") ||
      fetchError.message.toLowerCase().includes("does not exist");
    return NextResponse.json(
      {
        error: missingTable
          ? "Supabase table 'profiles' was not found. Run supabase/schema.sql in Supabase SQL Editor first."
          : fetchError.message,
      },
      { status: 500 }
    );
  }

  // Ensure a profile row exists in Supabase if the user signed up via Clerk
  if (!existing && isClerkConfigured()) {
    try {
      const client = getGoldstreamClerkClient();
      const clerkUser = await client.users.getUser(body.clerkUserId);
      const email =
        clerkUser.emailAddresses?.find(
          (e) => e.id === clerkUser.primaryEmailAddressId
        )?.emailAddress ||
        clerkUser.emailAddresses?.[0]?.emailAddress ||
        `${body.clerkUserId}@goldstream.local`;
      const fullName =
        [clerkUser.firstName, clerkUser.lastName].filter(Boolean).join(" ") ||
        clerkUser.username ||
        null;
      const metaRole = (clerkUser.publicMetadata as { role?: string } | undefined)
        ?.role;

      const { data: created, error: createError } = await supabase
        .from("profiles")
        .upsert(
          {
            clerk_user_id: clerkUser.id,
            email,
            full_name: fullName,
            avatar_url: clerkUser.imageUrl || null,
            role: metaRole === "admin" ? "admin" : "user",
          },
          { onConflict: "clerk_user_id" }
        )
        .select("*")
        .single();

      if (createError) {
        return NextResponse.json({ error: createError.message }, { status: 500 });
      }
      existing = created;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Could not locate user profile in Clerk/Supabase",
        },
        { status: 404 }
      );
    }
  }

  if (!existing) {
    return NextResponse.json(
      { error: "User profile not found in Supabase." },
      { status: 404 }
    );
  }

  const updates: Record<string, unknown> = {};
  if (body.role) updates.role = body.role;

  const currentBalance = Number(existing.credits_balance ?? 0);
  let nextBalance = currentBalance;
  let deltaCredits = 0;
  let ledgerReason: "subscription_grant" | "admin_adjustment" = "admin_adjustment";
  let ledgerNote = body.notes?.trim() || "Admin credit adjustment";

  if (body.plan && ["standard", "premium", "ultimate"].includes(body.plan)) {
    const { tiers } = await getGoldstreamPricingTiers();
    const matchedTier = tiers.find((t) => t.id === body.plan);
    const creditsForPlan = matchedTier?.credits ?? PLAN_CREDITS[body.plan].credits;
    updates.active_plan = body.plan;
    updates.monthly_credit_allowance = creditsForPlan;
    nextBalance += creditsForPlan;
    deltaCredits += creditsForPlan;
    ledgerReason = "subscription_grant";
    ledgerNote = `Admin assigned ${body.plan} plan (+${creditsForPlan} credits)`;
  }

  let requestedDelta = 0;
  if (body.creditAction === "fund" || body.creditAction === "deduct") {
    const amt = Math.trunc(Number(body.amount));
    if (!Number.isFinite(amt) || amt <= 0) {
      return NextResponse.json(
        { error: "Enter a valid credit amount greater than 0." },
        { status: 400 }
      );
    }
    requestedDelta = body.creditAction === "fund" ? amt : -amt;
    ledgerNote =
      body.notes?.trim() ||
      (body.creditAction === "fund"
        ? `Admin funded +${amt} credits`
        : `Admin deducted -${amt} credits`);
  } else if (typeof body.addCredits === "number" && Number.isFinite(body.addCredits)) {
    requestedDelta = Math.trunc(body.addCredits);
    ledgerNote =
      body.notes?.trim() ||
      (requestedDelta >= 0
        ? `Admin funded +${requestedDelta} credits`
        : `Admin deducted ${requestedDelta} credits`);
  }

  if (requestedDelta !== 0) {
    if (requestedDelta < 0 && nextBalance + requestedDelta < 0) {
      return NextResponse.json(
        {
          error: `Cannot deduct ${Math.abs(requestedDelta).toLocaleString()} credits because this account only has ${nextBalance.toLocaleString()} credits.`,
        },
        { status: 400 }
      );
    }
    nextBalance += requestedDelta;
    deltaCredits += requestedDelta;
  }

  if (deltaCredits !== 0 || body.plan) {
    updates.credits_balance = nextBalance;
  }

  if (Object.keys(updates).length > 0) {
    const { error: updateError } = await supabase
      .from("profiles")
      .update(updates)
      .eq("id", existing.id);

    if (updateError) {
      return NextResponse.json({ error: updateError.message }, { status: 500 });
    }
  }

  if (deltaCredits !== 0) {
    const { error: ledgerError } = await supabase.from("credit_ledger").insert({
      user_id: existing.id,
      delta_credits: deltaCredits,
      reason: ledgerReason,
      notes: ledgerNote,
    });
    if (ledgerError) {
      return NextResponse.json({ error: ledgerError.message }, { status: 500 });
    }
  }

  return NextResponse.json({
    ok: true,
    clerkUserId: body.clerkUserId,
    creditsBalance: nextBalance,
    appliedDelta: deltaCredits,
    activePlan: (updates.active_plan as string | undefined) ?? existing.active_plan,
  });
}
