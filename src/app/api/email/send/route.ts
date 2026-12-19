import { NextRequest, NextResponse } from "next/server";
import { getGoldstreamSessionContext } from "@/lib/auth";
import {
  isResendConfigured,
  sendGoldstreamEmail,
  type EmailTemplateType,
} from "@/lib/resend";

interface SendEmailBody {
  to?: string;
  template: EmailTemplateType;
  meta?: Record<string, string | number>;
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

  const recipient = ctx.isAdmin && body.to ? body.to : ctx.user?.email;
  if (!recipient) {
    return NextResponse.json(
      { error: "Recipient email is required" },
      { status: 400 }
    );
  }

  const result = await sendGoldstreamEmail({
    to: recipient,
    template: body.template || "welcome",
    userId: ctx.profile?.id,
    meta: body.meta,
  });

  if (!result.sent) {
    return NextResponse.json(result, { status: 502 });
  }
  return NextResponse.json(result);
}
