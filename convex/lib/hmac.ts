export type HmacDirection = "outbound_to_n8n" | "inbound_from_n8n";

export interface CanonicalHmacInput {
  direction: HmacDirection;
  timestamp: string;
  method: string;
  pathWithQuery: string;
  idempotencyKey: string;
  rawBody: string;
}

export interface SignHmacInput extends CanonicalHmacInput {
  secret: string;
}

export interface VerifyHmacInput {
  secret: string | undefined;
  direction: HmacDirection;
  timestampHeader: string | null;
  signatureHeader: string | null;
  idempotencyKeyHeader: string | null;
  method: string;
  pathWithQuery: string;
  rawBody: string;
  nowMs?: number;
}

export const IDEMPOTENCY_KEY_RE = /^[A-Za-z0-9:;_-]{1,200}$/;

const TIMESTAMP_RE = /^\d{10}$/;
const SIGNATURE_RE = /^sha256=([0-9a-f]{64})$/;
const MAX_PAST_SKEW_SECONDS = 300;
const MAX_FUTURE_SKEW_SECONDS = 30;
const MIN_SECRET_LENGTH = 32;

const encoder = new TextEncoder();

export function buildCanonicalString(input: CanonicalHmacInput): string {
  return `v1.${input.direction}.${input.timestamp}.${input.method.toUpperCase()}.${input.pathWithQuery}.${input.idempotencyKey}.${input.rawBody}`;
}

function bytesToHex(bytes: ArrayBuffer): string {
  const arr = new Uint8Array(bytes);
  let hex = "";
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i].toString(16).padStart(2, "0");
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const buffer = new ArrayBuffer(hex.length / 2);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

async function importHmacKey(
  secret: string,
  usages: KeyUsage[]
): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usages
  );
}

export async function signHmacPayload(input: SignHmacInput): Promise<string> {
  if (!input.secret || input.secret.length < MIN_SECRET_LENGTH) {
    throw new Error("HMAC secret must be configured and at least 32 characters");
  }
  if (input.idempotencyKey && !IDEMPOTENCY_KEY_RE.test(input.idempotencyKey)) {
    throw new Error("Invalid idempotencyKey format");
  }
  const canonical = buildCanonicalString(input);
  const key = await importHmacKey(input.secret, ["sign"]);
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(canonical)
  );
  return `sha256=${bytesToHex(signature)}`;
}

export async function verifyHmacRequest(
  input: VerifyHmacInput
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!input.secret || input.secret.length < MIN_SECRET_LENGTH) {
    return { ok: false, reason: "server_secret_not_configured" };
  }
  if (!input.timestampHeader || !TIMESTAMP_RE.test(input.timestampHeader)) {
    return { ok: false, reason: "invalid_timestamp_format" };
  }
  if (!input.signatureHeader) {
    return { ok: false, reason: "missing_signature" };
  }
  const sigMatch = SIGNATURE_RE.exec(input.signatureHeader);
  if (!sigMatch) {
    return { ok: false, reason: "invalid_signature_format" };
  }

  const nowSec = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const reqSec = Number(input.timestampHeader);
  const ageSec = nowSec - reqSec;
  if (ageSec > MAX_PAST_SKEW_SECONDS) {
    return { ok: false, reason: "timestamp_expired" };
  }
  if (ageSec < -MAX_FUTURE_SKEW_SECONDS) {
    return { ok: false, reason: "timestamp_in_future" };
  }

  const idempotencyKey = input.idempotencyKeyHeader ?? "";
  if (idempotencyKey && !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    return { ok: false, reason: "invalid_idempotency_key" };
  }
  const canonical = buildCanonicalString({
    direction: input.direction,
    timestamp: input.timestampHeader,
    method: input.method,
    pathWithQuery: input.pathWithQuery,
    idempotencyKey,
    rawBody: input.rawBody,
  });

  const key = await importHmacKey(input.secret, ["verify"]);
  const sigBytes = hexToBytes(sigMatch[1]);
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    sigBytes,
    encoder.encode(canonical)
  );
  if (!valid) {
    return { ok: false, reason: "signature_mismatch" };
  }
  return { ok: true };
}
