import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  isResendConfigured,
  sendGoldstreamEmail,
  type EmailTemplateType,
} from "@/lib/resend";
import {
  ALLOWED_EMAIL_TEMPLATES,
  validateEmailAddress,
  validateEnum,
  validateNumberRange,
  validateSafeText,
} from "@/lib/validation";

interface SendEmailBody {
  to?: unknown;
  template?: unknown;
  meta?: Record<string, unknown>;
}

export async function POST(req: NextRequest) {
  if (!isResendConfigured()) {
    return NextResponse.json(
      { sent: false, configured: false, error: "RESEND_API_KEY not configured" },
      { status: 503 }
    );
  }

  const ctx = await getGoldstreamSessionContext(req);
  if (!ctx.signedIn || !ctx.isAdmin) {
    return NextResponse.json(
      { error: "Admin access required" },
      { status: ctx.signedIn ? 403 : 401 }
    );
  }

  let body: SendEmailBody;
  try {
    body = (await req.json()) as SendEmailBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const recipientCheck = validateEmailAddress(
    body.to ?? ctx.user?.email,
    "Recipient email"
  );
  if (!recipientCheck.ok) {
    return NextResponse.json(
      { error: recipientCheck.error },
      { status: 400 }
    );
  }

  const templateCheck = validateEnum(
    body.template ?? "welcome",
    "template",
    ALLOWED_EMAIL_TEMPLATES
  );
  if (!templateCheck.ok) {
    return NextResponse.json({ error: templateCheck.error }, { status: 400 });
  }

  const safeMeta: Record<string, string | number> = {};
  if (body.meta !== undefined) {
    if (!body.meta || typeof body.meta !== "object" || Array.isArray(body.meta)) {
      return NextResponse.json({ error: "meta must be an object." }, { status: 400 });
    }
    const entries = Object.entries(body.meta).slice(0, 10);
    for (const [k, v] of entries) {
      const kCheck = validateSafeText(k, "meta key", { required: true, maxLength: 50 });
      if (!kCheck.ok) {
        return NextResponse.json({ error: kCheck.error }, { status: 400 });
      }
      if (typeof v === "number") {
        const nCheck = validateNumberRange(v, `meta.${kCheck.value}`, -1e9, 1e9);
        if (!nCheck.ok) {
          return NextResponse.json({ error: nCheck.error }, { status: 400 });
        }
        safeMeta[kCheck.value] = nCheck.value;
      } else {
        const vCheck = validateSafeText(v, `meta.${kCheck.value}`, { maxLength: 200 });
        if (!vCheck.ok) {
          return NextResponse.json({ error: vCheck.error }, { status: 400 });
        }
        safeMeta[kCheck.value] = vCheck.value;
      }
    }
  }

  const result = await sendGoldstreamEmail({
    to: recipientCheck.value,
    template: templateCheck.value as EmailTemplateType,
    userId: ctx.profile?.id,
    meta: safeMeta,
  });

  if (!result.sent) {
    return NextResponse.json(result, { status: 502 });
  }
  return NextResponse.json(result);
}
