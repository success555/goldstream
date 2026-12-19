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

const PLAN_CREDITS: Record<
  "standard" | "premium" | "ultimate",
  { priceCents: number; credits: number }
> = {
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
        const pub = (u.publicMetadata ?? {}) as Record<string, unknown>;
        const role: "admin" | "user" = pub.role === "admin" ? "admin" : "user";

        const sbRow = profileByClerkId.get(u.id);
        seenClerkIds.add(u.id);

        const metaPlan =
          typeof pub.activePlan === "string" &&
          ["standard", "premium", "ultimate"].includes(pub.activePlan)
            ? (pub.activePlan as AdminUserItem["activePlan"])
            : "none";
        const metaCredits = Math.max(0, Number(pub.creditsBalance ?? 0) || 0);

        users.push({
          id: sbRow ? String(sbRow.id) : u.id,
          clerkUserId: u.id,
          email,
          fullName,
          role,
          activePlan: sbRow
            ? (sbRow.active_plan as AdminUserItem["activePlan"]) || metaPlan
            : metaPlan,
          creditsBalance: sbRow
            ? Number(sbRow.credits_balance ?? metaCredits)
            : metaCredits,
          createdAt: new Date(u.createdAt).toISOString(),
          source: sbRow ? "supabase+clerk" : "clerk",
        });
      }
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error ? err.message : "Failed to load Clerk users",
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
    return NextResponse.json(
      { error: "clerkUserId is required" },
      { status: 400 }
    );
  }

  // Validate requested credit delta before writing
  let requestedDelta = 0;
  let ledgerNote = body.notes?.trim() || "Admin credit adjustment";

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
  } else if (
    typeof body.addCredits === "number" &&
    Number.isFinite(body.addCredits)
  ) {
    requestedDelta = Math.trunc(body.addCredits);
    ledgerNote =
      body.notes?.trim() ||
      (requestedDelta >= 0
        ? `Admin funded +${requestedDelta} credits`
        : `Admin deducted ${requestedDelta} credits`);
  }

  let planCreditsToAdd = 0;
  if (body.plan && ["standard", "premium", "ultimate"].includes(body.plan)) {
    const { tiers } = await getGoldstreamPricingTiers();
    const matchedTier = tiers.find((t) => t.id === body.plan);
    planCreditsToAdd = matchedTier?.credits ?? PLAN_CREDITS[body.plan].credits;
    ledgerNote = `Admin assigned ${body.plan} plan (+${planCreditsToAdd} credits)`;
  }

  // Fetch Clerk user so we can read/sync publicMetadata (role + fallback wallet)
  const clerk = isClerkConfigured() ? getGoldstreamClerkClient() : null;
  let clerkUser: Awaited<
    ReturnType<ReturnType<typeof getGoldstreamClerkClient>["users"]["getUser"]>
  > | null = null;
  if (clerk) {
    try {
      clerkUser = await clerk.users.getUser(body.clerkUserId);
    } catch {
      clerkUser = null;
    }
  }

  const clerkPub = ((clerkUser?.publicMetadata ?? {}) as Record<string, unknown>);
  const clerkBalance = Math.max(0, Number(clerkPub.creditsBalance ?? 0) || 0);
  const clerkPlan =
    typeof clerkPub.activePlan === "string" &&
    ["standard", "premium", "ultimate"].includes(clerkPub.activePlan)
      ? clerkPub.activePlan
      : "none";

  // Try primary Supabase Postgres first
  const supabase = getSupabaseAdmin();
  let supabaseNotice: string | null = null;
  let finalBalance = clerkBalance;
  let finalPlan = body.plan ?? clerkPlan;
  let finalAllowance = Number(clerkPub.monthlyAllowance ?? 0) || 0;
  let finalDelta = 0;
  let storageMode: "supabase" | "clerk_fallback" = "clerk_fallback";

  if (supabase) {
    const { data: initialExisting, error: fetchError } = await supabase
      .from("profiles")
      .select("*")
      .eq("clerk_user_id", body.clerkUserId)
      .maybeSingle();

    let existing = initialExisting;

    if (fetchError) {
      supabaseNotice = fetchError.message;
    } else if (!existing && clerkUser) {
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
      const metaRole = clerkPub.role === "admin" ? "admin" : "user";

      const { data: created, error: createError } = await supabase
        .from("profiles")
        .upsert(
          {
            clerk_user_id: clerkUser.id,
            email,
            full_name: fullName,
            avatar_url: clerkUser.imageUrl || null,
            role: metaRole,
            active_plan: clerkPlan,
            credits_balance: clerkBalance,
            monthly_credit_allowance: finalAllowance,
          },
          { onConflict: "clerk_user_id" }
        )
        .select("*")
        .single();

      if (createError) {
        supabaseNotice = createError.message;
      } else {
        existing = created;
      }
    }

    if (existing && !supabaseNotice) {
      const sbBalance = Number(existing.credits_balance ?? 0);
      let sbNextBalance = sbBalance + planCreditsToAdd;
      if (requestedDelta < 0 && sbNextBalance + requestedDelta < 0) {
        return NextResponse.json(
          {
            error: `Cannot deduct ${Math.abs(requestedDelta).toLocaleString()} credits because this account only has ${sbNextBalance.toLocaleString()} credits.`,
          },
          { status: 400 }
        );
      }
      sbNextBalance += requestedDelta;
      const sbTotalDelta = planCreditsToAdd + requestedDelta;

      const updates: Record<string, unknown> = {};
      if (body.role) updates.role = body.role;
      if (body.plan) {
        updates.active_plan = body.plan;
        updates.monthly_credit_allowance = planCreditsToAdd;
        finalAllowance = planCreditsToAdd;
      }
      if (sbTotalDelta !== 0 || body.plan) {
        updates.credits_balance = sbNextBalance;
      }

      if (Object.keys(updates).length > 0) {
        // Attempt atomic balance update via Postgres RPC when changing credits
        if (sbTotalDelta !== 0) {
          const rpcRes = await supabase.rpc("apply_credit_adjustment", {
            p_user_id: existing.id,
            p_delta: sbTotalDelta,
            p_reason: body.plan ? "subscription_grant" : "admin_adjustment",
            p_notes: ledgerNote,
            p_active_plan: body.plan ?? null,
            p_monthly_allowance: body.plan ? planCreditsToAdd : null,
          });

          if (!rpcRes.error && typeof rpcRes.data === "number") {
            if (body.role) {
              await supabase
                .from("profiles")
                .update({ role: body.role })
                .eq("id", existing.id);
            }
            storageMode = "supabase";
            finalBalance = rpcRes.data;
            finalPlan = body.plan ?? String(existing.active_plan || "none");
            finalDelta = sbTotalDelta;
          } else {
            const { error: updateError } = await supabase
              .from("profiles")
              .update(updates)
              .eq("id", existing.id);

            if (updateError) {
              supabaseNotice = updateError.message;
            } else {
              storageMode = "supabase";
              finalBalance = sbNextBalance;
              finalPlan = body.plan ?? String(existing.active_plan || "none");
              finalDelta = sbTotalDelta;

              const { error: ledgerError } = await supabase
                .from("credit_ledger")
                .insert({
                  user_id: existing.id,
                  delta_credits: sbTotalDelta,
                  reason: body.plan ? "subscription_grant" : "admin_adjustment",
                  notes: ledgerNote,
                });
              if (ledgerError) {
                supabaseNotice = ledgerError.message;
              }
            }
          }
        } else {
          const { error: updateError } = await supabase
            .from("profiles")
            .update(updates)
            .eq("id", existing.id);

          if (updateError) {
            supabaseNotice = updateError.message;
          } else {
            storageMode = "supabase";
            finalBalance = sbNextBalance;
            finalPlan = body.plan ?? String(existing.active_plan || "none");
          }
        }
      } else {
        storageMode = "supabase";
        finalBalance = sbBalance;
        finalPlan = String(existing.active_plan || "none");
      }
    }
  }

  // Apply to Clerk metadata (either as fallback when Supabase isn't granted/created yet, or to keep synced)
  if (storageMode === "clerk_fallback") {
    let nextBalance = clerkBalance + planCreditsToAdd;
    if (requestedDelta < 0 && nextBalance + requestedDelta < 0) {
      return NextResponse.json(
        {
          error: `Cannot deduct ${Math.abs(requestedDelta).toLocaleString()} credits because this account only has ${nextBalance.toLocaleString()} credits.`,
        },
        { status: 400 }
      );
    }
    nextBalance += requestedDelta;
    finalBalance = nextBalance;
    finalDelta = planCreditsToAdd + requestedDelta;
    if (body.plan) {
      finalPlan = body.plan;
      finalAllowance = planCreditsToAdd;
    }
  }

  if (clerk && clerkUser) {
    await clerk.users.updateUserMetadata(body.clerkUserId, {
      publicMetadata: {
        ...clerkPub,
        role: body.role ?? clerkPub.role ?? "user",
        activePlan: finalPlan,
        creditsBalance: finalBalance,
        monthlyAllowance: finalAllowance,
      },
    });
  }

  return NextResponse.json({
    ok: true,
    clerkUserId: body.clerkUserId,
    creditsBalance: finalBalance,
    appliedDelta: finalDelta,
    activePlan: finalPlan,
    storage: storageMode,
    supabaseNotice,
  });
}
