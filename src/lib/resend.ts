import { Resend } from "resend";
import { getSupabaseAdmin } from "@/lib/supabase";

export type EmailTemplateType =
  | "welcome"
  | "session_receipt"
  | "low_credits"
  | "plan_activated"
  | "referral_reward";

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildEmailContent(
  template: EmailTemplateType,
  meta?: Record<string, string | number>
): { subject: string; html: string } {
  if (template === "welcome") {
    const name = meta?.name ? ` ${escapeHtml(meta.name)}` : "";
    return {
      subject: "Welcome to Goldstream — Your Live Studio is Ready",
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
        <h2 style="color:#fbbf24;">Welcome to Goldstream${name}</h2>
        <p>Your account is ready. Head directly into the <strong>Live Studio</strong> to capture your default camera, upload a target image &amp; background, and stream via OBS.</p>
      </div>`,
    };
  }

  if (template === "low_credits") {
    const credits = escapeHtml(meta?.credits ?? 0);
    return {
      subject: "Goldstream Alert: Low Streaming Credits Remaining",
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
        <h2 style="color:#fbbf24;">Low Credit Balance</h2>
        <p>You have <strong>${credits} credits</strong> left on your Goldstream account. Upgrade or renew your plan to keep streaming uninterrupted.</p>
      </div>`,
    };
  }

  if (template === "plan_activated") {
    const planLabel = escapeHtml(meta?.plan ?? "Goldstream");
    const credits = escapeHtml(meta?.credits ?? 0);
    return {
      subject: `Goldstream ${String(meta?.plan ?? "").replace(/[\r\n]/g, "")} Plan Activated`,
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
        <h2 style="color:#fbbf24;">Plan Activated: ${planLabel}</h2>
        <p><strong>${credits} monthly credits</strong> have been added to your account.</p>
      </div>`,
    };
  }

  if (template === "referral_reward") {
    const credits = escapeHtml(meta?.credits ?? 0);
    const unlocked = String(meta?.unlocked ?? "") === "true";
    return {
      subject: unlocked
        ? `You earned +${String(meta?.credits ?? 0).replace(/[\r\n]/g, "")} Goldstream referral credits!`
        : `You earned +${String(meta?.credits ?? 0).replace(/[\r\n]/g, "")} locked referral credits — subscribe to unlock`,
      html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
        <h2 style="color:#fbbf24;">Referral Bonus Earned: +${credits} Credits</h2>
        <p>${
          unlocked
            ? `Your invited friend just subscribed to their first plan, and <strong>+${credits} bonus credits</strong> have been added directly to your spendable balance.`
            : `Your invited friend just subscribed to their first plan, earning you <strong>+${credits} bonus credits</strong>. Subscribe to any pricing plan (Standard, Premium, or Ultimate) to unlock and spend your referral bonus.`
        }</p>
      </div>`,
    };
  }

  const liveId = escapeHtml(meta?.liveId ?? "N/A");
  const durationSeconds = escapeHtml(meta?.durationSeconds ?? 0);
  const creditsUsed = escapeHtml(meta?.creditsUsed ?? 0);
  return {
    subject: `Goldstream Session Summary (${String(meta?.liveId ?? "live").replace(/[\r\n]/g, "")})`,
    html: `<div style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:24px;border-radius:12px;">
      <h2 style="color:#fbbf24;">Live Stream Session Receipt</h2>
      <p>Session ID: <code>${liveId}</code></p>
      <p>Duration: <strong>${durationSeconds}s</strong> &bull; Credits used: <strong>${creditsUsed}</strong></p>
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
