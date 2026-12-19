import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  DEFAULT_GOLDSTREAM_TUTORIAL,
  getGoldstreamTutorial,
  saveGoldstreamTutorial,
  type GoldstreamTutorial,
  type TutorialStep,
} from "@/lib/tutorial";
import { validateSafeText, validateSafeUrl } from "@/lib/validation";

function validateStepListInput(
  raw: unknown,
  label: string
): { ok: true; value: TutorialStep[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 12) {
    return { ok: false, error: `${label} must contain 1 to 12 steps.` };
  }
  const steps: TutorialStep[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") {
      return { ok: false, error: `Invalid step object in ${label}.` };
    }
    const obj = item as Record<string, unknown>;
    const titleRes = validateSafeText(obj.title, `${label} step title`, {
      required: true,
      maxLength: 140,
    });
    if (!titleRes.ok) return titleRes;

    const descRes = validateSafeText(obj.description, `${label} step description`, {
      required: true,
      maxLength: 600,
    });
    if (!descRes.ok) return descRes;

    const highlightRes = validateSafeText(obj.highlight ?? "", `${label} step highlight`, {
      maxLength: 140,
    });
    if (!highlightRes.ok) return highlightRes;

    steps.push({
      title: titleRes.value,
      description: descRes.value,
      ...(highlightRes.value ? { highlight: highlightRes.value } : {}),
    });
  }
  return { ok: true, value: steps };
}

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  const { tutorial, source } = await getGoldstreamTutorial();

  return NextResponse.json(
    {
      tutorial,
      source,
      canEdit: Boolean(ctx.signedIn && ctx.isAdmin),
    },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}

export async function PUT(req: NextRequest) {
  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.isAdmin) {
    return NextResponse.json(
      { error: "Only admins can update the Goldstream tutorial." },
      { status: ctx.signedIn ? 403 : 401 }
    );
  }

  let body: { tutorial?: Partial<GoldstreamTutorial>; reset?: boolean } = {};
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  let nextInput: GoldstreamTutorial;
  if (body.reset) {
    nextInput = DEFAULT_GOLDSTREAM_TUTORIAL;
  } else {
    const raw = body.tutorial;
    if (!raw || typeof raw !== "object") {
      return NextResponse.json(
        { error: "Expected a tutorial object." },
        { status: 400 }
      );
    }
    const heroTitleRes = validateSafeText(raw.heroTitle, "heroTitle", {
      required: true,
      maxLength: 140,
    });
    if (!heroTitleRes.ok) return NextResponse.json({ error: heroTitleRes.error }, { status: 400 });

    const heroSubRes = validateSafeText(raw.heroSubtitle, "heroSubtitle", {
      required: true,
      maxLength: 400,
    });
    if (!heroSubRes.ok) return NextResponse.json({ error: heroSubRes.error }, { status: 400 });

    const videoRes = validateSafeUrl(raw.videoUrl ?? "", "videoUrl", {
      allowHttp: false,
    });
    if (!videoRes.ok) return NextResponse.json({ error: videoRes.error }, { status: 400 });

    const usageTitleRes = validateSafeText(raw.usageTitle, "usageTitle", {
      required: true,
      maxLength: 120,
    });
    if (!usageTitleRes.ok) return NextResponse.json({ error: usageTitleRes.error }, { status: 400 });

    const usageStepsRes = validateStepListInput(raw.usageSteps, "usageSteps");
    if (!usageStepsRes.ok) return NextResponse.json({ error: usageStepsRes.error }, { status: 400 });

    const obsTitleRes = validateSafeText(raw.obsTitle, "obsTitle", {
      required: true,
      maxLength: 120,
    });
    if (!obsTitleRes.ok) return NextResponse.json({ error: obsTitleRes.error }, { status: 400 });

    const obsSubRes = validateSafeText(raw.obsSubtitle, "obsSubtitle", {
      required: true,
      maxLength: 400,
    });
    if (!obsSubRes.ok) return NextResponse.json({ error: obsSubRes.error }, { status: 400 });

    const obsStepsRes = validateStepListInput(raw.obsSteps, "obsSteps");
    if (!obsStepsRes.ok) return NextResponse.json({ error: obsStepsRes.error }, { status: 400 });

    if (!Array.isArray(raw.troubleshootingTips) || raw.troubleshootingTips.length > 15) {
      return NextResponse.json(
        { error: "troubleshootingTips must be an array of at most 15 items." },
        { status: 400 }
      );
    }
    const safeTips: string[] = [];
    for (const tip of raw.troubleshootingTips) {
      const tipRes = validateSafeText(tip, "troubleshootingTip", { maxLength: 400 });
      if (!tipRes.ok) return NextResponse.json({ error: tipRes.error }, { status: 400 });
      if (tipRes.value) safeTips.push(tipRes.value);
    }
    if (safeTips.length === 0) {
      return NextResponse.json(
        { error: "At least one troubleshooting tip is required." },
        { status: 400 }
      );
    }

    nextInput = {
      heroTitle: heroTitleRes.value,
      heroSubtitle: heroSubRes.value,
      videoUrl: videoRes.value,
      usageTitle: usageTitleRes.value,
      usageSteps: usageStepsRes.value,
      obsTitle: obsTitleRes.value,
      obsSubtitle: obsSubRes.value,
      obsSteps: obsStepsRes.value,
      troubleshootingTips: safeTips,
    };
  }

  const saved = await saveGoldstreamTutorial(nextInput);
  if (!saved.ok) {
    return NextResponse.json({ error: saved.error }, { status: 500 });
  }

  return NextResponse.json(
    { ok: true, tutorial: saved.tutorial, source: "supabase" },
    { headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
