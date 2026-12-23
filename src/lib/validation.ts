export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MiB

export const ALLOWED_IMAGE_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/jpg",
  "image/webp",
] as const;

export const ALLOWED_MODELS = ["vidu-s3", "vidu-s2"] as const;
export const ALLOWED_RESOLUTIONS = ["480p", "540p", "720p", "1080p"] as const;
export const ALLOWED_OUTPUT_MODES = [
  "subject_and_bg",
  "subject_only",
  "background_only",
] as const;
export const ALLOWED_PLANS = ["standard", "premium", "ultimate"] as const;
export const ALLOWED_EMAIL_TEMPLATES = [
  "welcome",
  "session_receipt",
  "low_credits",
  "plan_activated",
  "referral_reward",
] as const;

const SCRIPT_PATTERNS: RegExp[] = [
  /<\s*\/?\s*(?:script|iframe|object|embed|svg|math|style|link|meta|base|form)\b/i,
  /\b(?:javascript|vbscript)\s*:/i,
  /data\s*:\s*text\/html/i,
  /(?:^|[\s"'/;])on(?:abort|blur|change|click|dblclick|error|focus|input|keydown|keypress|keyup|load|mousedown|mousemove|mouseout|mouseover|mouseup|reset|resize|select|submit|unload|pointerdown|pointerup|toggle)\s*=/i,
  /expression\s*\(/i,
];

const CONTROL_CHARS_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export function containsScriptPayload(value: string): boolean {
  return SCRIPT_PATTERNS.some((re) => re.test(value));
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function validateSafeText(
  raw: unknown,
  fieldName: string,
  options: {
    required?: boolean;
    minLength?: number;
    maxLength?: number;
  } = {}
): ValidationResult<string> {
  const { required = false, minLength = 0, maxLength = 1000 } = options;

  if (raw === undefined || raw === null) {
    if (required) {
      return { ok: false, error: `${fieldName} is required.` };
    }
    return { ok: true, value: "" };
  }

  if (typeof raw !== "string") {
    return { ok: false, error: `${fieldName} must be a string.` };
  }

  const trimmed = raw.trim();
  if (!trimmed) {
    if (required) {
      return { ok: false, error: `${fieldName} cannot be empty.` };
    }
    return { ok: true, value: "" };
  }

  if (CONTROL_CHARS_RE.test(trimmed)) {
    return {
      ok: false,
      error: `${fieldName} contains unsupported control characters.`,
    };
  }

  if (containsScriptPayload(trimmed)) {
    return {
      ok: false,
      error: `${fieldName} contains disallowed script or HTML markup.`,
    };
  }

  if (trimmed.length < minLength) {
    return {
      ok: false,
      error: `${fieldName} must be at least ${minLength} characters.`,
    };
  }

  if (trimmed.length > maxLength) {
    return {
      ok: false,
      error: `${fieldName} must be at most ${maxLength} characters.`,
    };
  }

  return { ok: true, value: trimmed };
}

export function validateEmailAddress(
  raw: unknown,
  fieldName = "Email"
): ValidationResult<string> {
  const textRes = validateSafeText(raw, fieldName, {
    required: true,
    minLength: 5,
    maxLength: 254,
  });
  if (!textRes.ok) return textRes;

  if (/[\r\n<>]/.test(textRes.value)) {
    return { ok: false, error: `${fieldName} contains invalid characters.` };
  }

  if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(textRes.value)) {
    return { ok: false, error: `Enter a valid ${fieldName.toLowerCase()}.` };
  }

  return { ok: true, value: textRes.value.toLowerCase() };
}

export function validateSafeUrl(
  raw: unknown,
  fieldName: string,
  options: { required?: boolean; allowHttp?: boolean } = {}
): ValidationResult<string> {
  const { required = false, allowHttp = false } = options;

  if (raw === undefined || raw === null || String(raw).trim() === "") {
    if (required) {
      return { ok: false, error: `${fieldName} is required.` };
    }
    return { ok: true, value: "" };
  }

  if (typeof raw !== "string") {
    return { ok: false, error: `${fieldName} must be a URL string.` };
  }

  const trimmed = raw.trim();
  if (trimmed.length > 2048 || containsScriptPayload(trimmed)) {
    return { ok: false, error: `${fieldName} is invalid or contains unsafe content.` };
  }

  try {
    const parsed = new URL(trimmed);
    const allowedProtocols = allowHttp ? ["https:", "http:"] : ["https:"];
    if (!allowedProtocols.includes(parsed.protocol)) {
      return {
        ok: false,
        error: `${fieldName} must use ${allowedProtocols.join(" or ")}.`,
      };
    }
    return { ok: true, value: parsed.toString() };
  } catch {
    return { ok: false, error: `${fieldName} must be a valid URL.` };
  }
}

export function validateEnum<T extends string>(
  raw: unknown,
  fieldName: string,
  allowed: readonly T[]
): ValidationResult<T> {
  if (typeof raw !== "string" || !allowed.includes(raw as T)) {
    return {
      ok: false,
      error: `${fieldName} must be one of: ${allowed.join(", ")}.`,
    };
  }
  return { ok: true, value: raw as T };
}

export function validateIntegerRange(
  raw: unknown,
  fieldName: string,
  min: number,
  max: number
): ValidationResult<number> {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    return { ok: false, error: `${fieldName} must be a whole number.` };
  }
  if (num < min || num > max) {
    return {
      ok: false,
      error: `${fieldName} must be between ${min} and ${max}.`,
    };
  }
  return { ok: true, value: num };
}

export function validateNumberRange(
  raw: unknown,
  fieldName: string,
  min: number,
  max: number
): ValidationResult<number> {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    return { ok: false, error: `${fieldName} must be a valid number.` };
  }
  if (num < min || num > max) {
    return {
      ok: false,
      error: `${fieldName} must be between ${min} and ${max}.`,
    };
  }
  return { ok: true, value: num };
}

export function validateIdentifier(
  raw: unknown,
  fieldName: string,
  pattern = /^[a-zA-Z0-9_-]{4,64}$/
): ValidationResult<string> {
  if (typeof raw !== "string" || !pattern.test(raw.trim())) {
    return { ok: false, error: `${fieldName} has an invalid identifier format.` };
  }
  return { ok: true, value: raw.trim() };
}

export function validateImagePayloadSizeAndMime(
  dataUri: unknown,
  fieldName = "Image"
): ValidationResult<string> {
  if (typeof dataUri !== "string") {
    return { ok: false, error: `${fieldName} must be a data URI string.` };
  }
  const trimmed = dataUri.trim();
  const match = trimmed.match(
    /^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$/i
  );
  if (!match) {
    return {
      ok: false,
      error: `${fieldName} must be a PNG, JPEG, or WebP base64 image.`,
    };
  }
  const approxBytes = Math.floor((match[2].length * 3) / 4);
  if (approxBytes <= 0 || approxBytes > MAX_IMAGE_UPLOAD_BYTES + 4096) {
    return {
      ok: false,
      error: `${fieldName} must be between 1 byte and 10 MiB.`,
    };
  }
  return { ok: true, value: trimmed };
}
