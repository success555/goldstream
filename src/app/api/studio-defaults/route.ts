import { NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  checkRateLimit,
  getClientIp,
  RATE_LIMIT_RULES,
} from "@/lib/rate-limit";
import {
  getFactoryStudioDefaults,
  getGlobalStudioDefaults,
  saveGlobalStudioDefaults,
  type StudioDefaults,
} from "@/lib/studio-defaults";
import {
  ALLOWED_MODELS,
  ALLOWED_RESOLUTIONS,
  validateEnum,
  validateSafeText,
} from "@/lib/validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const ctx = await getGoldstreamSessionContext(req);
  const { defaults, source } = await getGlobalStudioDefaults();

  return NextResponse.json(
    {
      defaults,
      source,
      canEdit: Boolean(ctx.signedIn && ctx.isAdmin),
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

export async function PUT(req: Request) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 }
    );
  }
  if (!ctx.isAdmin) {
    return NextResponse.json(
      { error: "Admin role required to update global studio defaults." },
      { status: 403 }
    );
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(
    `admin-studio-defaults:${ctx.user.clerkUserId}:${ip}`,
    RATE_LIMIT_RULES.PUBLIC_API
  );
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: "Rate limit exceeded updating studio defaults.",
        retryAfterSec: rl.retryAfterSec,
      },
      { status: 429 }
    );
  }

  let body: {
    model?: unknown;
    resolution?: unknown;
    demoMode?: unknown;
    enhancePrompt?: unknown;
    customPrompt?: unknown;
    reset?: unknown;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Body must be a JSON object." },
      { status: 400 }
    );
  }

  if (body.reset === true) {
    const factory = getFactoryStudioDefaults();
    const result = await saveGlobalStudioDefaults(
      factory,
      ctx.user.clerkUserId
    );
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }
    return NextResponse.json({
      ok: true,
      defaults: result.defaults,
      source: result.source,
      warning: result.warning,
    });
  }

  const patch: Partial<StudioDefaults> = {};

  if (body.model !== undefined) {
    const mRes = validateEnum(body.model, "model", ALLOWED_MODELS);
    if (!mRes.ok) {
      return NextResponse.json({ error: mRes.error }, { status: 400 });
    }
    patch.model = mRes.value;
  }

  if (body.resolution !== undefined) {
    const rRes = validateEnum(
      body.resolution,
      "resolution",
      ALLOWED_RESOLUTIONS
    );
    if (!rRes.ok) {
      return NextResponse.json({ error: rRes.error }, { status: 400 });
    }
    patch.resolution = rRes.value;
  }

  if (body.demoMode !== undefined) {
    if (typeof body.demoMode !== "boolean") {
      return NextResponse.json(
        { error: "demoMode must be a boolean." },
        { status: 400 }
      );
    }
    patch.demoMode = body.demoMode;
  }

  if (body.enhancePrompt !== undefined) {
    if (typeof body.enhancePrompt !== "boolean") {
      return NextResponse.json(
        { error: "enhancePrompt must be a boolean." },
        { status: 400 }
      );
    }
    patch.enhancePrompt = body.enhancePrompt;
  }

  if (body.customPrompt !== undefined) {
    const pRes = validateSafeText(body.customPrompt, "customPrompt", {
      maxLength: 2000,
    });
    if (!pRes.ok) {
      return NextResponse.json({ error: pRes.error }, { status: 400 });
    }
    patch.customPrompt = pRes.value;
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json(
      {
        error:
          "Provide at least one setting (model, resolution, demoMode, enhancePrompt, or customPrompt).",
      },
      { status: 400 }
    );
  }

  const result = await saveGlobalStudioDefaults(patch, ctx.user.clerkUserId);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    defaults: result.defaults,
    source: result.source,
    warning: result.warning,
  });
}
