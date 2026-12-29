import { httpRouter } from "convex/server";
import { internal } from "./_generated/api";
import { httpAction } from "./_generated/server";
import { getUtcTodayString, isValidIsoDate } from "./lib/dates";
import { IDEMPOTENCY_KEY_RE, verifyHmacRequest } from "./lib/hmac";

const MAX_BODY_BYTES = 32_768;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}

async function verifyAndParsePost(
  request: Request
): Promise<
  | { ok: true; body: Record<string, unknown>; idempotencyKey: string }
  | { ok: false; response: Response }
> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      ok: false,
      response: jsonResponse({ error: "Expected application/json" }, 415),
    };
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength && Number(contentLength) > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: "Payload too large" }, 413),
    };
  }

  const rawBody = await request.text();
  if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: jsonResponse({ error: "Payload too large" }, 413),
    };
  }

  const idempotencyKey = request.headers.get("x-lendloop-idempotency-key");
  if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
    return {
      ok: false,
      response: jsonResponse({ error: "Invalid or missing idempotency key" }, 401),
    };
  }

  const url = new URL(request.url);
  const verification = await verifyHmacRequest({
    secret: process.env.LENDLOOP_INBOUND_HMAC_SECRET,
    direction: "inbound_from_n8n",
    timestampHeader: request.headers.get("x-lendloop-timestamp"),
    signatureHeader: request.headers.get("x-lendloop-signature"),
    idempotencyKeyHeader: idempotencyKey,
    method: request.method,
    pathWithQuery: `${url.pathname}${url.search}`,
    rawBody,
  });

  if (!verification.ok) {
    return {
      ok: false,
      response: jsonResponse({ error: "Unauthorized" }, 401),
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return {
      ok: false,
      response: jsonResponse({ error: "Invalid JSON body" }, 400),
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      response: jsonResponse({ error: "Body must be a JSON object" }, 400),
    };
  }

  const body = parsed as Record<string, unknown>;
  if (body.idempotencyKey !== idempotencyKey) {
    return {
      ok: false,
      response: jsonResponse({ error: "Idempotency key mismatch" }, 400),
    };
  }

  return { ok: true, body, idempotencyKey };
}

const http = httpRouter();

http.route({
  path: "/api/health",
  method: "GET",
  handler: httpAction(async () => {
    return jsonResponse({ ok: true });
  }),
});

http.route({
  path: "/api/n8n/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const idempotencyKey = request.headers.get("x-lendloop-idempotency-key");
    if (!idempotencyKey || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    const url = new URL(request.url);
    const verification = await verifyHmacRequest({
      secret: process.env.LENDLOOP_INBOUND_HMAC_SECRET,
      direction: "inbound_from_n8n",
      timestampHeader: request.headers.get("x-lendloop-timestamp"),
      signatureHeader: request.headers.get("x-lendloop-signature"),
      idempotencyKeyHeader: idempotencyKey,
      method: "GET",
      pathWithQuery: `${url.pathname}${url.search}`,
      rawBody: "",
    });
    if (!verification.ok) {
      return jsonResponse({ error: "Unauthorized" }, 401);
    }

    // Reject replayed GET nonces within the active window.
    const nonce = await ctx.runMutation(internal.automation.recordHttpNonce, {
      key: `get-overdue:${idempotencyKey}`,
    });
    if (!nonce.fresh) {
      return jsonResponse({ error: "Replayed request rejected" }, 401);
    }

    let asOf = getUtcTodayString();
    const requestedAsOf = url.searchParams.get("asOf");
    if (requestedAsOf !== null) {
      if (process.env.ALLOW_ASOF_OVERRIDE !== "true") {
        return jsonResponse(
          { error: "asOf override is disabled in this environment" },
          403
        );
      }
      if (!isValidIsoDate(requestedAsOf)) {
        return jsonResponse({ error: "Invalid asOf date" }, 400);
      }
      asOf = requestedAsOf;
    }

    const loans = await ctx.runQuery(internal.automation.getOverdueLoansForN8n, {
      asOfDate: asOf,
    });
    return jsonResponse({ asOf, loans });
  }),
});

http.route({
  path: "/api/n8n/notification-claim",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const parsed = await verifyAndParsePost(request);
    if (!parsed.ok) return parsed.response;

    const result = await ctx.runMutation(
      internal.automation.claimOutboundNotification,
      { idempotencyKey: parsed.idempotencyKey }
    );
    return jsonResponse(result);
  }),
});

http.route({
  path: "/api/n8n/reminder-claim",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const parsed = await verifyAndParsePost(request);
    if (!parsed.ok) return parsed.response;

    const { loanId, reminderDate } = parsed.body;
    if (typeof loanId !== "string" || typeof reminderDate !== "string") {
      return jsonResponse({ error: "Invalid claim fields" }, 400);
    }
    if (!isValidIsoDate(reminderDate)) {
      return jsonResponse({ error: "Invalid reminderDate" }, 400);
    }

    const result = await ctx.runMutation(
      internal.automation.claimOverdueReminder,
      {
        idempotencyKey: parsed.idempotencyKey,
        loanId,
        reminderDate,
      }
    );
    if (result.invalidLoanId) {
      return jsonResponse({ error: result.reason ?? "Invalid claim request" }, 400);
    }
    return jsonResponse({
      claimed: result.claimed,
      alreadyClaimed: result.alreadyClaimed,
      reason: result.reason,
    });
  }),
});

http.route({
  path: "/api/n8n/reminder-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const parsed = await verifyAndParsePost(request);
    if (!parsed.ok) return parsed.response;

    const { loanId, reminderDate, status, executionId, error } = parsed.body;
    if (
      typeof loanId !== "string" ||
      (status !== "delivered" && status !== "failed")
    ) {
      return jsonResponse({ error: "Invalid reminder status payload" }, 400);
    }
    if (
      reminderDate !== undefined &&
      (typeof reminderDate !== "string" || !isValidIsoDate(reminderDate))
    ) {
      return jsonResponse({ error: "Invalid reminderDate" }, 400);
    }

    const result = await ctx.runMutation(
      internal.automation.recordReminderStatus,
      {
        idempotencyKey: parsed.idempotencyKey,
        loanId,
        reminderDate: typeof reminderDate === "string" ? reminderDate : undefined,
        status,
        executionId: typeof executionId === "string" ? executionId : undefined,
        error: typeof error === "string" ? error : undefined,
      }
    );
    if (result.invalidInput) {
      return jsonResponse({ error: result.reason ?? "Invalid reminder status" }, 400);
    }
    return jsonResponse({ ok: result.ok, deduplicated: result.deduplicated, reason: result.reason });
  }),
});

http.route({
  path: "/api/n8n/notification-status",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const parsed = await verifyAndParsePost(request);
    if (!parsed.ok) return parsed.response;

    const { status, executionId, error } = parsed.body;
    if (status !== "delivered" && status !== "failed") {
      return jsonResponse({ error: "Invalid notification status" }, 400);
    }

    const result = await ctx.runMutation(
      internal.automation.recordNotificationStatus,
      {
        idempotencyKey: parsed.idempotencyKey,
        status,
        executionId: typeof executionId === "string" ? executionId : undefined,
        error: typeof error === "string" ? error : undefined,
      }
    );
    return jsonResponse(result);
  }),
});

http.route({
  path: "/api/n8n/workflow-error",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const parsed = await verifyAndParsePost(request);
    if (!parsed.ok) return parsed.response;

    const { workflowName, lastNodeExecuted, executionId, message } = parsed.body;
    if (typeof workflowName !== "string" || typeof message !== "string") {
      return jsonResponse({ error: "Invalid workflow error payload" }, 400);
    }

    const result = await ctx.runMutation(
      internal.automation.recordWorkflowError,
      {
        idempotencyKey: parsed.idempotencyKey,
        workflowName,
        lastNodeExecuted:
          typeof lastNodeExecuted === "string" ? lastNodeExecuted : undefined,
        executionId: typeof executionId === "string" ? executionId : undefined,
        message,
      }
    );
    return jsonResponse(result);
  }),
});

export default http;
