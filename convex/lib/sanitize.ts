import type { Id } from "../_generated/dataModel";

const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]/g;
const CONTROL_CHARS_KEEP_NEWLINES_RE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const SIG_RE = /sha256=[0-9a-fA-F]{16,}/g;
const BEARER_RE = /Bearer\s+\S+/gi;
const BASIC_RE = /Basic\s+\S+/gi;
const URL_CRED_RE = /:\/\/[^/\s@]+@/g;
const URL_QUERY_RE = /\?[^\s"']+/g;

export function stripControlCharsNoTruncate(input: string): string {
  return input
    .replace(CONTROL_CHARS_RE, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function stripControlCharsKeepNewlines(input: string): string {
  return input.replace(CONTROL_CHARS_KEEP_NEWLINES_RE, "").trim();
}

export function stripControlChars(input: string, maxLen: number): string {
  return stripControlCharsNoTruncate(input).slice(0, maxLen);
}

export function sanitizeErrorMessage(input: unknown, maxLen = 300): string {
  const raw =
    input instanceof Error
      ? input.message
      : typeof input === "string"
        ? input
        : "Unexpected automation error";
  return raw
    .replace(EMAIL_RE, "[redacted-email]")
    .replace(SIG_RE, "sha256=[redacted]")
    .replace(BEARER_RE, "Bearer [redacted]")
    .replace(BASIC_RE, "Basic [redacted]")
    .replace(URL_CRED_RE, "://[redacted]@")
    .replace(URL_QUERY_RE, "?[redacted]")
    .replace(CONTROL_CHARS_RE, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function toPublicNeighbor(user: {
  _id: Id<"users">;
  displayName: string;
  isTrustedLender: boolean;
}): { _id: Id<"users">; displayName: string; isTrustedLender: boolean } {
  return {
    _id: user._id,
    displayName: user.displayName,
    isTrustedLender: user.isTrustedLender,
  };
}

export function firstNameOf(displayName: string): string {
  const clean = stripControlChars(displayName, 60);
  const first = clean.split(" ")[0];
  return first || "Neighbor";
}

export function generateRandomNeighborAlias(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  let suffix = "";
  for (let i = 0; i < bytes.length; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `Neighbor ${suffix}`;
}
