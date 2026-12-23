import { NextRequest, NextResponse } from "next/server";
import {
  getGoldstreamClerkClient,
  getGoldstreamSessionContext,
  isClerkConfigured,
} from "@/lib/auth";
import { getSupabaseAdmin, isSupabaseConfigured } from "@/lib/supabase";
import { getGoldstreamPricingTiers } from "@/lib/pricing";
import { deactivateObsSessionsForUser } from "@/lib/obs-session-store";
import { safePublicErrorMessage } from "@/lib/log-redaction";
import {
  ALLOWED_PLANS,
  validateEnum,
  validateIdentifier,
  validateIntegerRange,
  validateSafeText,
} from "@/lib/validation";

export interface AdminUserItem {
  id: string;
  clerkUserId: string;
  email: string;
  fullName: string | null;
  role: "admin" | "user";
  locked?: boolean;
  balanceFrozen?: boolean;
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
    return NextResponse.json(
      { error: "Admin access required" },
      { status: ctx.signedIn ? 403 : 401 }
    );
  }

  const supabase = getSupabaseAdmin();
  const profileByClerkId = new Map<string, Record<string, unknown>>();
  let supabaseError: string | null = null;
  let supabaseTotalCount = 0;

  if (supabase) {
    const pageSize = 1000;
    let offset = 0;
    const countRes = await supabase
      .from("profiles")
      .select("id", { count: "exact", head: true });
    if (countRes.error) {
      supabaseError = countRes.error.message;
    } else {
      supabaseTotalCount = countRes.count ?? 0;
      while (offset < 10000) {
        const listRes = await supabase
          .from("profiles")
          .select("*")
          .order("created_at", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (listRes.error) {
          supabaseError = listRes.error.message;
          break;
        }
        const rows = listRes.data ?? [];
        for (const row of rows) {
          profileByClerkId.set(String(row.clerk_user_id), row);
        }
        if (rows.length < pageSize) break;
        offset += pageSize;
      }
    }
  }

  const users: AdminUserItem[] = [];
  const seenClerkIds = new Set<string>();
  let clerkTotalCount = 0;

  if (isClerkConfigured()) {
    try {
      const client = getGoldstreamClerkClient();
      const clerkPageSize = 100;
      let clerkOffset = 0;
      while (clerkOffset < 5000) {
        const clerkRes = await client.users.getUserList({
          limit: clerkPageSize,
          offset: clerkOffset,
          orderBy: "-created_at",
        });
        if (clerkOffset === 0) {
          clerkTotalCount =
            typeof clerkRes.totalCount === "number"
              ? clerkRes.totalCount
              : clerkRes.data.length;
        }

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
          const isBlocked = Boolean(u.locked || u.banned);
          const isFrozen = Boolean(
            sbRow?.balance_frozen === true || pub.balanceFrozen === true
          );

          users.push({
            id: sbRow ? String(sbRow.id) : u.id,
            clerkUserId: u.id,
            email,
            fullName,
            role,
            locked: isBlocked,
            balanceFrozen: isFrozen,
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

        if (clerkRes.data.length < clerkPageSize) break;
        clerkOffset += clerkPageSize;
      }
    } catch (err) {
      return NextResponse.json(
        {
          error: safePublicErrorMessage(err, "Failed to load users"),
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
      locked: false,
      balanceFrozen: Boolean(row.balance_frozen === true),
      activePlan: (row.active_plan as AdminUserItem["activePlan"]) || "none",
      creditsBalance: Number(row.credits_balance ?? 0),
      createdAt: String(row.created_at),
      source: "supabase",
    });
  }

  const totalUsers = Math.max(clerkTotalCount, supabaseTotalCount, users.length);
  const totalWalletCredits = users.reduce(
    (sum, u) => sum + Math.max(0, Number(u.creditsBalance ?? 0) || 0),
    0
  );

  return NextResponse.json({
    users,
    totalUsers,
    totalWalletCredits,
    totals: {
      totalUsers,
      totalWalletCredits,
      activePlansCount: users.filter((u) => u.activePlan !== "none").length,
      frozenCount: users.filter((u) => u.balanceFrozen).length,
      blockedCount: users.filter((u) => u.locked).length,
    },
    clerkConfigured: isClerkConfigured(),
    supabaseConfigured: isSupabaseConfigured(),
    supabaseError,
  });
}

interface PatchUserBody {
  clerkUserId: string;
  role?: "admin" | "user";
  lockAction?: "lock" | "unlock";
  freezeAction?: "freeze" | "unfreeze";
  plan?: "standard" | "premium" | "ultimate";
  addCredits?: number;
  creditAction?: "fund" | "deduct";
  amount?: number;
  notes?: string;
}

export async function PATCH(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.isAdmin) {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: ctx.signedIn ? 403 : 401 }
    );
  }

  let body: PatchUserBody;
  try {
    body = (await req.json()) as PatchUserBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.role !== undefined && !["admin", "user"].includes(body.role)) {
    return NextResponse.json(
      { error: "Invalid role. Must be 'admin' or 'user'." },
      { status: 400 }
    );
  }
  if (body.lockAction !== undefined && !["lock", "unlock"].includes(body.lockAction)) {
    return NextResponse.json(
      { error: "Invalid lockAction. Must be 'lock' or 'unlock'." },
      { status: 400 }
    );
  }
  if (
    body.freezeAction !== undefined &&
    !["freeze", "unfreeze"].includes(body.freezeAction)
  ) {
    return NextResponse.json(
      { error: "Invalid freezeAction. Must be 'freeze' or 'unfreeze'." },
      { status: 400 }
    );
  }

  const clerkIdCheck = validateIdentifier(
    body.clerkUserId,
    "clerkUserId",
    /^[a-zA-Z0-9_-]{4,128}$/
  );
  if (!clerkIdCheck.ok) {
    return NextResponse.json({ error: clerkIdCheck.error }, { status: 400 });
  }
  body.clerkUserId = clerkIdCheck.value;

  if (
    ctx.user?.clerkUserId &&
    body.clerkUserId === ctx.user.clerkUserId &&
    (body.lockAction === "lock" || body.freezeAction === "freeze")
  ) {
    return NextResponse.json(
      { error: "You cannot block or freeze your own active admin account." },
      { status: 400 }
    );
  }

  const notesCheck = validateSafeText(body.notes ?? "", "notes", {
    maxLength: 240,
  });
  if (!notesCheck.ok) {
    return NextResponse.json({ error: notesCheck.error }, { status: 400 });
  }

  // Validate requested credit delta before writing
  let requestedDelta = 0;
  let ledgerNote = notesCheck.value || "Admin credit adjustment";

  if (body.creditAction !== undefined && !["fund", "deduct"].includes(body.creditAction)) {
    return NextResponse.json(
      { error: "creditAction must be 'fund' or 'deduct'." },
      { status: 400 }
    );
  }

  if (body.creditAction === "fund" || body.creditAction === "deduct") {
    const amtRes = validateIntegerRange(body.amount, "amount", 1, 1_000_000);
    if (!amtRes.ok) {
      return NextResponse.json({ error: amtRes.error }, { status: 400 });
    }
    const amt = amtRes.value;
    requestedDelta = body.creditAction === "fund" ? amt : -amt;
    ledgerNote =
      notesCheck.value ||
      (body.creditAction === "fund"
        ? `Admin funded +${amt} credits`
        : `Admin deducted -${amt} credits`);
  } else if (body.addCredits !== undefined) {
    const deltaRes = validateIntegerRange(
      body.addCredits,
      "addCredits",
      -1_000_000,
      1_000_000
    );
    if (!deltaRes.ok) {
      return NextResponse.json({ error: deltaRes.error }, { status: 400 });
    }
    requestedDelta = deltaRes.value;
    ledgerNote =
      notesCheck.value ||
      (requestedDelta >= 0
        ? `Admin funded +${requestedDelta} credits`
        : `Admin deducted ${requestedDelta} credits`);
  }

  let planCreditsToAdd = 0;
  if (body.plan !== undefined) {
    const planRes = validateEnum(body.plan, "plan", ALLOWED_PLANS);
    if (!planRes.ok) {
      return NextResponse.json({ error: planRes.error }, { status: 400 });
    }
    const { tiers } = await getGoldstreamPricingTiers();
    const matchedTier = tiers.find((t) => t.id === planRes.value);
    planCreditsToAdd = matchedTier?.credits ?? PLAN_CREDITS[planRes.value].credits;
    ledgerNote = `Admin assigned ${planRes.value} plan (+${planCreditsToAdd} credits)`;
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
      if (body.freezeAction) {
        updates.balance_frozen = body.freezeAction === "freeze";
      }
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
            const extraUpdates: Record<string, unknown> = {};
            if (body.role) extraUpdates.role = body.role;
            if (body.freezeAction) {
              extraUpdates.balance_frozen = body.freezeAction === "freeze";
            }
            if (Object.keys(extraUpdates).length > 0) {
              await supabase
                .from("profiles")
                .update(extraUpdates)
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

  let nextBalanceFrozen =
    body.freezeAction !== undefined
      ? body.freezeAction === "freeze"
      : Boolean(clerkPub.balanceFrozen === true);

  if (clerk && clerkUser) {
    if (body.lockAction === "lock") {
      try {
        await clerk.users.banUser(body.clerkUserId);
      } catch {
        await clerk.users.lockUser(body.clerkUserId).catch(() => {});
      }
      try {
        const activeSessions = await clerk.sessions.getSessionList({
          userId: body.clerkUserId,
          status: "active",
          limit: 50,
        });
        for (const sess of activeSessions.data) {
          await clerk.sessions.revokeSession(sess.id).catch(() => {});
        }
      } catch {
        // Ignore session revocation failure
      }
      deactivateObsSessionsForUser(body.clerkUserId);
      if (supabase) {
        const { data: prof } = await supabase
          .from("profiles")
          .select("id")
          .eq("clerk_user_id", body.clerkUserId)
          .maybeSingle();
        if (prof?.id) {
          await supabase
            .from("stream_sessions")
            .update({ status: "ended", ended_at: new Date().toISOString() })
            .eq("user_id", prof.id)
            .in("status", ["waiting", "active"]);
        }
      }
    } else if (body.lockAction === "unlock") {
      await clerk.users.unbanUser(body.clerkUserId).catch(() => {});
      await clerk.users.unlockUser(body.clerkUserId).catch(() => {});
    }

    await clerk.users.updateUserMetadata(body.clerkUserId, {
      publicMetadata: {
        ...clerkPub,
        role: body.role ?? clerkPub.role ?? "user",
        activePlan: finalPlan,
        creditsBalance: finalBalance,
        monthlyAllowance: finalAllowance,
        balanceFrozen: nextBalanceFrozen,
      },
    });
  }

  return NextResponse.json({
    ok: true,
    clerkUserId: body.clerkUserId,
    creditsBalance: finalBalance,
    appliedDelta: finalDelta,
    activePlan: finalPlan,
    balanceFrozen: nextBalanceFrozen,
    locked:
      body.lockAction !== undefined
        ? body.lockAction === "lock"
        : Boolean(clerkUser?.locked || clerkUser?.banned),
    storage: storageMode,
    supabaseNotice,
  });
}

export async function DELETE(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.isAdmin) {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: ctx.signedIn ? 403 : 401 }
    );
  }

  let rawClerkUserId: unknown = req.nextUrl.searchParams.get("clerkUserId");
  if (!rawClerkUserId) {
    try {
      const body = (await req.json()) as { clerkUserId?: unknown };
      rawClerkUserId = body?.clerkUserId;
    } catch {
      rawClerkUserId = null;
    }
  }

  const clerkIdCheck = validateIdentifier(
    rawClerkUserId,
    "clerkUserId",
    /^[a-zA-Z0-9_-]{4,128}$/
  );
  if (!clerkIdCheck.ok) {
    return NextResponse.json({ error: clerkIdCheck.error }, { status: 400 });
  }
  const targetClerkUserId = clerkIdCheck.value;

  if (ctx.user?.clerkUserId && targetClerkUserId === ctx.user.clerkUserId) {
    return NextResponse.json(
      { error: "You cannot delete your own active admin account." },
      { status: 400 }
    );
  }

  // 1. Stop any active OBS relays and stream sessions for this user
  deactivateObsSessionsForUser(targetClerkUserId);

  const supabase = getSupabaseAdmin();
  let supabaseDeleted = false;
  let supabaseNotice: string | null = null;

  if (supabase) {
    try {
      const { data: prof } = await supabase
        .from("profiles")
        .select("id")
        .eq("clerk_user_id", targetClerkUserId)
        .maybeSingle();

      if (prof?.id) {
        await supabase
          .from("stream_sessions")
          .update({ status: "ended", ended_at: new Date().toISOString() })
          .eq("user_id", prof.id)
          .in("status", ["waiting", "active"]);

        const { error: delErr } = await supabase
          .from("profiles")
          .delete()
          .eq("id", prof.id);

        if (delErr) {
          supabaseNotice = delErr.message;
        } else {
          supabaseDeleted = true;
        }
      }
    } catch (err) {
      supabaseNotice =
        err instanceof Error ? err.message : "Supabase profile delete failed.";
    }
  }

  // 2. Revoke sessions & delete user in Clerk
  let clerkDeleted = false;
  if (isClerkConfigured()) {
    try {
      const clerk = getGoldstreamClerkClient();
      const activeSessions = await clerk.sessions
        .getSessionList({
          userId: targetClerkUserId,
          status: "active",
          limit: 50,
        })
        .catch(() => null);
      if (activeSessions?.data) {
        for (const sess of activeSessions.data) {
          await clerk.sessions.revokeSession(sess.id).catch(() => {});
        }
      }
      await clerk.users.deleteUser(targetClerkUserId);
      clerkDeleted = true;
    } catch (err) {
      if (!supabaseDeleted) {
        return NextResponse.json(
          {
            error: safePublicErrorMessage(
              err,
              "Failed to delete user account in Clerk."
            ),
          },
          { status: 500 }
        );
      }
    }
  }

  if (!clerkDeleted && !supabaseDeleted) {
    return NextResponse.json(
      { error: "User account could not be found or deleted." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    deletedClerkUserId: targetClerkUserId,
    clerkDeleted,
    supabaseDeleted,
    supabaseNotice,
  });
}
