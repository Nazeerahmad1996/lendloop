import { describe, expect, it } from "vitest";
import { signHmacPayload, verifyHmacRequest } from "./hmac";

const SECRET = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8";
const NOW_MS = 1_750_000_000_000;
const NOW_SEC = String(Math.floor(NOW_MS / 1000));

describe("directional HMAC-SHA256 helper", () => {
  it("signs and verifies a valid request including exact skew boundaries", async () => {
    const rawBody = JSON.stringify({ loanId: "loan_123", status: "delivered" });
    const sig = await signHmacPayload({
      secret: SECRET,
      direction: "inbound_from_n8n",
      timestamp: NOW_SEC,
      method: "POST",
      pathWithQuery: "/api/n8n/notification-status",
      idempotencyKey: "request_created:loan_123",
      rawBody,
    });

    expect(
      await verifyHmacRequest({
        secret: SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: NOW_SEC,
        signatureHeader: sig,
        idempotencyKeyHeader: "request_created:loan_123",
        method: "POST",
        pathWithQuery: "/api/n8n/notification-status",
        rawBody,
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: true });

    // Exactly -300s (allowed)
    const ts300 = String(Math.floor(NOW_MS / 1000) - 300);
    const sig300 = await signHmacPayload({
      secret: SECRET,
      direction: "inbound_from_n8n",
      timestamp: ts300,
      method: "POST",
      pathWithQuery: "/api/n8n/notification-status",
      idempotencyKey: "k-1",
      rawBody,
    });
    expect(
      (
        await verifyHmacRequest({
          secret: SECRET,
          direction: "inbound_from_n8n",
          timestampHeader: ts300,
          signatureHeader: sig300,
          idempotencyKeyHeader: "k-1",
          method: "POST",
          pathWithQuery: "/api/n8n/notification-status",
          rawBody,
          nowMs: NOW_MS,
        })
      ).ok
    ).toBe(true);

    // Exactly +30s (allowed)
    const tsPlus30 = String(Math.floor(NOW_MS / 1000) + 30);
    const sigPlus30 = await signHmacPayload({
      secret: SECRET,
      direction: "inbound_from_n8n",
      timestamp: tsPlus30,
      method: "POST",
      pathWithQuery: "/api/n8n/notification-status",
      idempotencyKey: "k-2",
      rawBody,
    });
    expect(
      (
        await verifyHmacRequest({
          secret: SECRET,
          direction: "inbound_from_n8n",
          timestampHeader: tsPlus30,
          signatureHeader: sigPlus30,
          idempotencyKeyHeader: "k-2",
          method: "POST",
          pathWithQuery: "/api/n8n/notification-status",
          rawBody,
          nowMs: NOW_MS,
        })
      ).ok
    ).toBe(true);
  });

  it("rejects tampered body, method, direction, path, or idempotency key (including dots)", async () => {
    const rawBody = JSON.stringify({ a: 1 });
    const sig = await signHmacPayload({
      secret: SECRET,
      direction: "inbound_from_n8n",
      timestamp: NOW_SEC,
      method: "POST",
      pathWithQuery: "/api/n8n/reminder-status",
      idempotencyKey: "key-1",
      rawBody,
    });

    const base = {
      secret: SECRET,
      direction: "inbound_from_n8n" as const,
      timestampHeader: NOW_SEC,
      signatureHeader: sig,
      idempotencyKeyHeader: "key-1",
      method: "POST",
      pathWithQuery: "/api/n8n/reminder-status",
      rawBody,
      nowMs: NOW_MS,
    };

    expect((await verifyHmacRequest({ ...base, rawBody: JSON.stringify({ a: 2 }) })).ok).toBe(false);
    expect((await verifyHmacRequest({ ...base, method: "GET" })).ok).toBe(false);
    expect((await verifyHmacRequest({ ...base, direction: "outbound_to_n8n" })).ok).toBe(false);
    expect((await verifyHmacRequest({ ...base, idempotencyKeyHeader: "key-2" })).ok).toBe(false);
    expect((await verifyHmacRequest({ ...base, pathWithQuery: "/api/n8n/other" })).ok).toBe(false);

    // Dots are rejected in idempotencyKey to prevent delimiter collisions.
    expect(
      await verifyHmacRequest({ ...base, idempotencyKeyHeader: "bad.key" })
    ).toEqual({ ok: false, reason: "invalid_idempotency_key" });
    await expect(
      signHmacPayload({
        secret: SECRET,
        direction: "inbound_from_n8n",
        timestamp: NOW_SEC,
        method: "POST",
        pathWithQuery: "/api/n8n/x",
        idempotencyKey: "bad.key",
        rawBody: "{}",
      })
    ).rejects.toThrow();
  });

  it("enforces [-300s, +30s] skew window and strict formatting", async () => {
    const rawBody = "{}";
    const oldTs = String(Math.floor(NOW_MS / 1000) - 301);
    const oldSig = await signHmacPayload({
      secret: SECRET,
      direction: "inbound_from_n8n",
      timestamp: oldTs,
      method: "POST",
      pathWithQuery: "/api/n8n/workflow-error",
      idempotencyKey: "k",
      rawBody,
    });
    expect(
      await verifyHmacRequest({
        secret: SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: oldTs,
        signatureHeader: oldSig,
        idempotencyKeyHeader: "k",
        method: "POST",
        pathWithQuery: "/api/n8n/workflow-error",
        rawBody,
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: "timestamp_expired" });

    const futureTs = String(Math.floor(NOW_MS / 1000) + 31);
    const futureSig = await signHmacPayload({
      secret: SECRET,
      direction: "inbound_from_n8n",
      timestamp: futureTs,
      method: "POST",
      pathWithQuery: "/api/n8n/workflow-error",
      idempotencyKey: "k",
      rawBody,
    });
    expect(
      await verifyHmacRequest({
        secret: SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: futureTs,
        signatureHeader: futureSig,
        idempotencyKeyHeader: "k",
        method: "POST",
        pathWithQuery: "/api/n8n/workflow-error",
        rawBody,
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: "timestamp_in_future" });

    expect(
      await verifyHmacRequest({
        secret: SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: NOW_SEC,
        signatureHeader: "sha256=" + "A".repeat(64),
        idempotencyKeyHeader: "k",
        method: "POST",
        pathWithQuery: "/api/n8n/workflow-error",
        rawBody,
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: "invalid_signature_format" });

    expect(
      await verifyHmacRequest({
        secret: SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: NOW_SEC,
        signatureHeader: null,
        idempotencyKeyHeader: "k",
        method: "POST",
        pathWithQuery: "/api/n8n/workflow-error",
        rawBody,
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: "missing_signature" });
  });

  it("fails closed when secret is missing or too short", async () => {
    await expect(
      signHmacPayload({
        secret: "short",
        direction: "outbound_to_n8n",
        timestamp: NOW_SEC,
        method: "POST",
        pathWithQuery: "/webhook/test",
        idempotencyKey: "k",
        rawBody: "{}",
      })
    ).rejects.toThrow();

    expect(
      await verifyHmacRequest({
        secret: undefined,
        direction: "inbound_from_n8n",
        timestampHeader: NOW_SEC,
        signatureHeader: "sha256=" + "0".repeat(64),
        idempotencyKeyHeader: "k",
        method: "POST",
        pathWithQuery: "/api/n8n/test",
        rawBody: "{}",
        nowMs: NOW_MS,
      })
    ).toEqual({ ok: false, reason: "server_secret_not_configured" });
  });
});
