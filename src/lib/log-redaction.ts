const SECRET_QUERY_PARAMS_RE =
  /([?&](?:client_secret|auth_key|key|token|secret|password|passwd|api_key|apikey)=)[^&\s"'`]+/gi;

const AUTH_HEADER_RE =
  /((?:Authorization|Bearer|Token|X-API-Key)\s*[:=]?\s*(?:Bearer|Token)?\s*)[A-Za-z0-9._~+/=-]{8,}/gi;

const JSON_SECRET_FIELD_RE =
  /("(?:password|passwd|token|client_secret|auth_key|secret|apiKey|api_key|authorization|email)"\s*:\s*")[^"]+(")/gi;

const TOKEN_PREFIX_RE =
  /\b(?:sk_(?:live|test|sandbox)|pk_(?:live|test)|vda|re|whsec|sb_secret|cs_edit|rtc_tok)_[A-Za-z0-9_-]{6,}/gi;

const JWT_RE = /\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;

const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

export function redactSensitiveLog(input: unknown): string {
  const raw =
    input instanceof Error
      ? `${input.name}: ${input.message}`
      : typeof input === "string"
      ? input
      : (() => {
          try {
            return JSON.stringify(input);
          } catch {
            return String(input);
          }
        })();

  return raw
    .replace(SECRET_QUERY_PARAMS_RE, "$1[redacted]")
    .replace(AUTH_HEADER_RE, "$1[redacted]")
    .replace(JSON_SECRET_FIELD_RE, "$1[redacted]$2")
    .replace(TOKEN_PREFIX_RE, "[redacted-token]")
    .replace(JWT_RE, "[redacted-jwt]")
    .replace(EMAIL_RE, "[redacted-email]");
}

export function safePublicErrorMessage(err: unknown, fallback: string): string {
  if (process.env.NODE_ENV === "production") {
    return fallback;
  }
  return err instanceof Error ? redactSensitiveLog(err.message) : fallback;
}
