// @vitest-environment node
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { signHmacPayload, verifyHmacRequest } from "../convex/lib/hmac";

const ROOT = path.resolve(__dirname, "..");
const OUT_SECRET = "out-secret-0123456789abcdef0123456789";
const IN_SECRET = "in-secret-9876543210fedcba9876543210";

function loadJson(relPath: string) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), "utf8"));
}

async function runCodeNode(
  jsCode: string,
  env: Record<string, string>,
  inputItem: { json: Record<string, unknown>; rawBody?: string },
  nodeRuns: Record<
    string,
    { runs: Array<Record<string, unknown>>; currentRunIndex?: number }
  > = {}
) {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  const fn = new AsyncFunction(
    "require",
    "$env",
    "$input",
    "$execution",
    "$",
    "URL",
    "URLSearchParams",
    jsCode
  );
  const helpers = {
    getBinaryDataBuffer: async () => Buffer.from(inputItem.rawBody ?? "", "utf8"),
  };
  const ctx = { helpers };
  return await fn.call(
    ctx,
    (mod: string) => {
      if (mod === "crypto") return crypto;
      throw new Error(`Unexpected require: ${mod}`);
    },
    env,
    { first: () => ({ json: inputItem.json }) },
    { id: "exec_test_42" },
    (nodeName: string) => {
      const entry = nodeRuns[nodeName] ?? { runs: [{}] };
      return {
        context: { currentRunIndex: entry.currentRunIndex ?? 0 },
        // Models n8n behavior where .first() defaults runIndex to 0.
        first: (...args: number[]) => ({
          json: entry.runs[args[1] ?? 0] ?? {},
        }),
      };
    },
    undefined,
    undefined
  );
}

describe("n8n workflow JSONs, multi-loan loop, & byte-for-byte HMAC interop", () => {
  it("validates deterministic IDs, errorWorkflow wiring, smtp options, if v2.2 options, and zero secrets", () => {
    const wf1 = loadJson("n8n/workflows/01-request-notifications.json");
    const wf2 = loadJson("n8n/workflows/02-overdue-reminders.json");
    const wf3 = loadJson("n8n/workflows/03-error-handler.json");
    const creds = loadJson("n8n/credentials/mailpit-smtp.json");

    expect(wf1.id).toBe("lendloopReqNotif");
    expect(wf2.id).toBe("lendloopOverdueR");
    expect(wf3.id).toBe("lendloopErrHndlr");
    expect(wf1.settings.errorWorkflow).toBe("lendloopErrHndlr");
    expect(wf2.settings.errorWorkflow).toBe("lendloopErrHndlr");
    expect(wf3.settings.errorWorkflow).toBeUndefined();
    expect(creds[0].id).toBe("lendloopMailpitSmtp");
    expect(creds[0].data.secure).toBe(false);
    expect(creds[0].data.disableStartTls).toBe(true);

    const combined = JSON.stringify([wf1, wf2, wf3, creds]);
    expect(combined).not.toMatch(/sk_live_|sk_test_|pk_live_|whsec_/);

    // Every IF v2.2 node declares conditions.options.version === 2 and emailSend sets appendAttribution: false
    for (const wf of [wf1, wf2, wf3]) {
      for (const node of wf.nodes) {
        if (node.type === "n8n-nodes-base.if") {
          expect(node.parameters.conditions.options.version).toBe(2);
        }
        if (node.type === "n8n-nodes-base.emailSend") {
          expect(node.parameters.options.appendAttribution).toBe(false);
        }
        // n8n 1.88.0 Code node VM sandbox does not expose URL or URLSearchParams
        if (node.type === "n8n-nodes-base.code") {
          expect(node.parameters.jsCode).not.toMatch(/\bURLSearchParams\b|\bnew URL\s*\(/);
        }
      }
    }

    // Workflow 02 loop wiring: main[0] is done, main[1] enters loop
    expect(wf2.connections["Loop One Loan at a Time"].main[0]).toEqual([]);
    expect(wf2.connections["Loop One Loan at a Time"].main[1][0].node).toBe(
      "Sign Claim Before Send"
    );
    // POST Reminder Claim and Status should propagate errors to Workflow 03.
    for (const name of ["POST Reminder Claim", "POST Reminder Status"]) {
      const n = wf2.nodes.find((x: { name: string }) => x.name === name);
      expect(n.onError).toBeUndefined();
      expect(n.retryOnFail).toBe(true);
    }

    // Workflow 03 fans out in parallel
    expect(wf3.connections["Sanitize & Sign Error"].main[0]).toHaveLength(2);
  });

  it("Workflow 01: Verify HMAC, Sign Claim, Compose Email (all 4 events), Delivered & Failed callbacks", async () => {
    const wf1 = loadJson("n8n/workflows/01-request-notifications.json");
    const byName = (name: string) =>
      wf1.nodes.find((n: { name: string }) => n.name === name).parameters.jsCode;

    const nowSec = String(Math.floor(Date.now() / 1000));
    const payload = {
      eventType: "request_created",
      idempotencyKey: "request_created:loan_1",
      toolName: "Drill\r\nInjected",
      startDate: "2026-06-16",
      endDate: "2026-06-18",
      recipientEmail: "owner@example.com",
      recipientFirstName: "Maya",
      counterpartyFirstName: "Sam",
    };
    const rawBody = JSON.stringify(payload);
    const sig = await signHmacPayload({
      secret: OUT_SECRET,
      direction: "outbound_to_n8n",
      timestamp: nowSec,
      method: "POST",
      pathWithQuery: "/webhook/lendloop-request-event",
      idempotencyKey: payload.idempotencyKey,
      rawBody,
    });

    const okRes = await runCodeNode(
      byName("Verify HMAC Signature"),
      { LENDLOOP_OUTBOUND_HMAC_SECRET: OUT_SECRET },
      {
        rawBody,
        json: {
          webhookUrl: "http://localhost:5678/webhook/lendloop-request-event",
          headers: {
            "x-lendloop-timestamp": nowSec,
            "x-lendloop-signature": sig,
            "x-lendloop-idempotency-key": payload.idempotencyKey,
          },
        },
      }
    );
    expect(okRes[0].json.valid).toBe(true);

    // Mismatched payload idempotencyKey fails
    const mismatchBody = JSON.stringify({ ...payload, idempotencyKey: "other" });
    const mismatchSig = await signHmacPayload({
      secret: OUT_SECRET,
      direction: "outbound_to_n8n",
      timestamp: nowSec,
      method: "POST",
      pathWithQuery: "/webhook/lendloop-request-event",
      idempotencyKey: payload.idempotencyKey,
      rawBody: mismatchBody,
    });
    const badRes = await runCodeNode(
      byName("Verify HMAC Signature"),
      { LENDLOOP_OUTBOUND_HMAC_SECRET: OUT_SECRET },
      {
        rawBody: mismatchBody,
        json: {
          webhookUrl: "http://localhost:5678/webhook/lendloop-request-event",
          headers: {
            "x-lendloop-timestamp": nowSec,
            "x-lendloop-signature": mismatchSig,
            "x-lendloop-idempotency-key": payload.idempotencyKey,
          },
        },
      }
    );
    expect(badRes[0].json.valid).toBe(false);

    // Sign Notification Claim passes Convex verifyHmacRequest
    const claimOut = await runCodeNode(
      byName("Sign Notification Claim"),
      { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET, CONVEX_SITE_URL: "http://host.docker.internal:3211" },
      { json: { idempotencyKey: payload.idempotencyKey } }
    );
    expect(
      await verifyHmacRequest({
        secret: IN_SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: claimOut[0].json.timestamp,
        signatureHeader: claimOut[0].json.signature,
        idempotencyKeyHeader: claimOut[0].json.idempotencyKey,
        method: "POST",
        pathWithQuery: "/api/n8n/notification-claim",
        rawBody: claimOut[0].json.signedRawBody,
      })
    ).toEqual({ ok: true });

    // Compose Minimal Email strips CRLF from subject and supports all 4 event types
    for (const eventType of [
      "request_created",
      "request_approved",
      "request_declined",
      "loan_returned",
    ]) {
      const emailOut = await runCodeNode(
        byName("Compose Minimal Email"),
        {},
        { json: {} },
        { "Verify HMAC Signature": { runs: [{ payload: { ...payload, eventType } }] } }
      );
      expect(emailOut[0].json.subject).not.toMatch(/[\r\n]/);
      expect(emailOut[0].json.textBody.length).toBeGreaterThan(10);
    }

    // Both Delivered & Failed callbacks sign validly
    for (const nodeName of ["Sign Status Delivered", "Sign Status Failed"]) {
      const out = await runCodeNode(
        byName(nodeName),
        { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET, CONVEX_SITE_URL: "http://host.docker.internal:3211" },
        { json: { error: { message: "SMTP refused" } } },
        { "Compose Minimal Email": { runs: [{ idempotencyKey: payload.idempotencyKey }] } }
      );
      expect(
        await verifyHmacRequest({
          secret: IN_SECRET,
          direction: "inbound_from_n8n",
          timestampHeader: out[0].json.timestamp,
          signatureHeader: out[0].json.signature,
          idempotencyKeyHeader: out[0].json.idempotencyKey,
          method: "POST",
          pathWithQuery: "/api/n8n/notification-status",
          rawBody: out[0].json.signedRawBody,
        })
      ).toEqual({ ok: true });
    }
  });

  it("Workflow 02: 2-loan loop iteration #2 emails & signs status for Loan B (NOT Loan A)", async () => {
    const wf2 = loadJson("n8n/workflows/02-overdue-reminders.json");
    const byName = (name: string) =>
      wf2.nodes.find((n: { name: string }) => n.name === name).parameters.jsCode;

    const loanA = {
      loanId: "loan_A",
      idempotencyKey: "overdue:loan_A:2026-06-15",
      reminderDate: "2026-06-15",
      toolName: "Drill A",
      endDate: "2026-06-12",
      daysOverdue: 3,
      borrowerEmail: "alice@example.com",
      borrowerFirstName: "Alice",
      ownerFirstName: "Maya",
    };
    const loanB = {
      loanId: "loan_B",
      idempotencyKey: "overdue:loan_B:2026-06-15",
      reminderDate: "2026-06-15",
      toolName: "Saw B",
      endDate: "2026-06-10",
      daysOverdue: 5,
      borrowerEmail: "bob@example.com",
      borrowerFirstName: "Bob",
      ownerFirstName: "Elena",
    };

    // Sign Fetch Overdue produces valid unique GET HMAC headers
    const fetch1 = await runCodeNode(
      byName("Sign Fetch Overdue"),
      { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET, CONVEX_SITE_URL: "http://host.docker.internal:3211" },
      { json: {} }
    );
    const fetch2 = await runCodeNode(
      byName("Sign Fetch Overdue"),
      { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET, CONVEX_SITE_URL: "http://host.docker.internal:3211" },
      { json: {} }
    );
    expect(fetch1[0].json.idempotencyKey).not.toBe(fetch2[0].json.idempotencyKey);
    expect(
      await verifyHmacRequest({
        secret: IN_SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: fetch1[0].json.timestamp,
        signatureHeader: fetch1[0].json.signature,
        idempotencyKeyHeader: fetch1[0].json.idempotencyKey,
        method: "GET",
        pathWithQuery: "/api/n8n/overdue-loans",
        rawBody: "",
      })
    ).toEqual({ ok: true });

    const claimRuns = [
      (await runCodeNode(byName("Sign Claim Before Send"), { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET }, { json: loanA }))[0].json,
      (await runCodeNode(byName("Sign Claim Before Send"), { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET }, { json: loanB }))[0].json,
    ];

    // Simulate iteration 2 (currentRunIndex = 1)
    const loopState = {
      "Loop One Loan at a Time": { runs: [{}, {}], currentRunIndex: 1 },
      "Sign Claim Before Send": { runs: claimRuns },
    };

    const emailB = await runCodeNode(byName("Compose Reminder Email"), {}, { json: {} }, loopState);
    expect(emailB[0].json.toEmail).toBe("bob@example.com");
    expect(emailB[0].json.subject).toContain("Saw B");

    const deliveredB = await runCodeNode(
      byName("Sign Status Delivered"),
      { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET, CONVEX_SITE_URL: "http://host.docker.internal:3211" },
      { json: {} },
      loopState
    );
    expect(JSON.parse(deliveredB[0].json.signedRawBody)).toMatchObject({
      loanId: "loan_B",
      reminderDate: "2026-06-15",
      idempotencyKey: loanB.idempotencyKey,
      status: "delivered",
    });
    expect(
      await verifyHmacRequest({
        secret: IN_SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: deliveredB[0].json.timestamp,
        signatureHeader: deliveredB[0].json.signature,
        idempotencyKeyHeader: deliveredB[0].json.idempotencyKey,
        method: "POST",
        pathWithQuery: "/api/n8n/reminder-status",
        rawBody: deliveredB[0].json.signedRawBody,
      })
    ).toEqual({ ok: true });

    const failedB = await runCodeNode(
      byName("Sign Status Failed"),
      { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET, CONVEX_SITE_URL: "http://host.docker.internal:3211" },
      { json: { error: { message: "SMTP down" } } },
      loopState
    );
    expect(JSON.parse(failedB[0].json.signedRawBody)).toMatchObject({
      loanId: "loan_B",
      status: "failed",
      error: "SMTP down",
    });

    // Fail closed if secret missing
    await expect(
      runCodeNode(byName("Sign Status Delivered"), { LENDLOOP_INBOUND_HMAC_SECRET: "short" }, { json: {} }, loopState)
    ).rejects.toThrow();
  });

  it("Workflow 03: sanitizes secrets/PII & handles trigger.error fallback", async () => {
    const wf3 = loadJson("n8n/workflows/03-error-handler.json");
    const errNode = wf3.nodes.find((n: { name: string }) => n.name === "Sanitize & Sign Error");

    const out = await runCodeNode(
      errNode.parameters.jsCode,
      { LENDLOOP_INBOUND_HMAC_SECRET: IN_SECRET, CONVEX_SITE_URL: "http://host.docker.internal:3211" },
      {
        json: {
          workflow: { name: "02 Overdue" },
          execution: { id: "777", lastNodeExecuted: "GET Overdue Loans" },
          trigger: { error: { message: "user@x.com Basic abc+123= https://u:p@h/p?k=v" } },
        },
      }
    );
    const body = out[0].json.signedRawBody;
    expect(body).toContain("[redacted-email]");
    expect(body).toContain("Basic [redacted]");
    expect(body).toContain("://[redacted]@");
    expect(body).toContain("?[redacted]");
    expect(
      await verifyHmacRequest({
        secret: IN_SECRET,
        direction: "inbound_from_n8n",
        timestampHeader: out[0].json.timestamp,
        signatureHeader: out[0].json.signature,
        idempotencyKeyHeader: out[0].json.idempotencyKey,
        method: "POST",
        pathWithQuery: "/api/n8n/workflow-error",
        rawBody: body,
      })
    ).toEqual({ ok: true });
  });
});
