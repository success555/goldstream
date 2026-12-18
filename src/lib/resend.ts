import { Resend } from "resend";
import { getSupabaseAdmin } from "@/lib/supabase";

export type EmailTemplateType =
  | "welcome"
  | "session_receipt"
  | "low_credits"
  | "plan_activated";

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function buildEmailContent(
  template: EmailTemplateType,
  meta?: Record<string, string | number>
): { subject: string; html: string } {
  if (template === "welcome") {
    const name = meta?.name ? ` ${meta.name}` : "";
    return {
      subject: "Welcome to Goldstream — Your Live Studio is Ready",
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
        <h2 style="color:#fbbf24;">Welcome to Goldstream${name}</h2>
        <p>Your account is ready. Head directly into the <strong>Live Studio</strong> to capture your default camera, upload a target image &amp; background, and stream via OBS.</p>
      </div>`,
    };
  }

  if (template === "low_credits") {
    return {
      subject: "Goldstream Alert: Low Streaming Credits Remaining",
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
        <h2 style="color:#fbbf24;">Low Credit Balance</h2>
        <p>You have <strong>${meta?.credits ?? 0} credits</strong> left on your Goldstream account. Upgrade or renew your plan to keep streaming uninterrupted.</p>
      </div>`,
    };
  }

  if (template === "plan_activated") {
    return {
      subject: `Goldstream ${meta?.plan ?? ""} Plan Activated`,
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
        <h2 style="color:#fbbf24;">Plan Activated: ${meta?.plan ?? "Goldstream"}</h2>
        <p><strong>${meta?.credits ?? 0} monthly credits</strong> have been added to your account.</p>
      </div>`,
    };
  }

  return {
    subject: `Goldstream Session Summary (${meta?.liveId ?? "live"})`,
    html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
      <h2 style="color:#fbbf24;">Live Stream Session Receipt</h2>
      <p>Session ID: <code>${meta?.liveId ?? "N/A"}</code></p>
      <p>Duration: <strong>${meta?.durationSeconds ?? 0}s</strong> &bull; Credits used: <strong>${meta?.creditsUsed ?? 0}</strong></p>
    </div>`,
  };
}

export async function sendGoldstreamEmail(params: {
  to: string;
  template: EmailTemplateType;
  userId?: string;
  meta?: Record<string, string | number>;
}): Promise<{ sent: boolean; id?: string; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from =
    process.env.RESEND_FROM_EMAIL?.trim() || "Goldstream <onboarding@resend.dev>";

  if (!apiKey) {
    return { sent: false, error: "RESEND_API_KEY not configured" };
  }

  const resend = new Resend(apiKey);
  const { subject, html } = buildEmailContent(params.template, params.meta);

  try {
    const { data, error } = await resend.emails.send({
      from,
      to: [params.to],
      subject,
      html,
    });

    const supabase = getSupabaseAdmin();
    if (supabase) {
      await supabase.from("email_logs").insert({
        user_id: params.userId ?? null,
        recipient_email: params.to,
        template: params.template,
        resend_message_id: data?.id ?? null,
        status: error ? "failed" : "sent",
        error_message: error?.message ?? null,
      });
    }

    if (error) {
      return { sent: false, error: error.message };
    }
    return { sent: true, id: data?.id };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : "Failed to send email",
    };
  }
}
