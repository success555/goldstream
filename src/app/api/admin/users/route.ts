import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { getGoldstreamSessionContext, isClerkConfigured, isEmailAdmin } from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";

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

export async function GET() {
  const ctx = await getGoldstreamSessionContext();
  if (!ctx.isAdmin || (ctx.clerkConfigured && !ctx.signedIn)) {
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
      const client = await clerkClient();
      const clerkRes = await client.users.getUserList({ limit: 50 });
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
        const role: "admin" | "user" =
          metaRole === "admin" || isEmailAdmin(email) ? "admin" : "user";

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
}

export async function PATCH(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext();
  if (!ctx.isAdmin || (ctx.clerkConfigured && !ctx.signedIn)) {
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
    const client = await clerkClient();
    await client.users.updateUserMetadata(body.clerkUserId, {
      publicMetadata: { role: body.role },
    });
  }

  const supabase = getSupabaseAdmin();
  if (supabase) {
    const { data: existing } = await supabase
      .from("profiles")
      .select("*")
      .eq("clerk_user_id", body.clerkUserId)
      .maybeSingle();

    if (existing) {
      const updates: Record<string, unknown> = {};
      if (body.role) updates.role = body.role;

      let deltaCredits = 0;
      if (body.plan && PLAN_CREDITS[body.plan]) {
        const spec = PLAN_CREDITS[body.plan];
        updates.active_plan = body.plan;
        updates.monthly_credit_allowance = spec.credits;
        updates.credits_balance = Number(existing.credits_balance ?? 0) + spec.credits;
        deltaCredits += spec.credits;
      }

      if (typeof body.addCredits === "number" && Number.isFinite(body.addCredits)) {
        const current = Number(updates.credits_balance ?? existing.credits_balance ?? 0);
        updates.credits_balance = Math.max(0, current + Math.trunc(body.addCredits));
        deltaCredits += Math.trunc(body.addCredits);
      }

      if (Object.keys(updates).length > 0) {
        await supabase.from("profiles").update(updates).eq("id", existing.id);
      }

      if (deltaCredits !== 0) {
        await supabase.from("credit_ledger").insert({
          user_id: existing.id,
          delta_credits: deltaCredits,
          reason: body.plan ? "subscription_grant" : "admin_adjustment",
          notes: body.plan ? `Admin assigned ${body.plan} plan` : "Admin credit adjustment",
        });
      }
    }
  }

  return NextResponse.json({ ok: true });
}
