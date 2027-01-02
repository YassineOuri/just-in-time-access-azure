import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";
import { ROLES } from "../auth/roles.js";
import { listReviewHistory } from "../jit/reviewHistory.js";
import { approveRequest, listForReview, rejectRequest } from "../jit/reviewRequests.js";

async function readOptionalJson(request) {
  const text = await request.text();
  if (!text.trim()) return { body: {} };
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { error: { status: 400, jsonBody: { error: "invalid_json" } } };
  }
}

app.http("approvals", {
  route: "approvals",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(
    (request, context, claims) =>
      listForReview({ claims, context, continuationToken: request.query.get("continuationToken") }),
    { role: ROLES.APPROVER }
  ),
});

app.http("reviewHistory", {
  route: "approvals/history",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(
    (request, context, claims) =>
      listReviewHistory({
        claims,
        context,
        filter: request.query.get("filter") ?? undefined,
        continuationToken: request.query.get("continuationToken"),
      }),
    { role: ROLES.APPROVER }
  ),
});

app.http("rejectRequest", {
  route: "approvals/{requesterId}/{id}/reject",
  methods: ["POST"],
  authLevel: "anonymous",
  handler: authorized(
    async (request, context, claims) => {
      const { body, error } = await readOptionalJson(request);
      if (error) return error;
      return rejectRequest({ claims, context, body, params: request.params });
    },
    { role: ROLES.APPROVER }
  ),
});

app.http("approveRequest", {
  route: "approvals/{requesterId}/{id}/approve",
  methods: ["POST"],
  authLevel: "anonymous",
  handler: authorized((request, context, claims) => approveRequest({ claims, context, params: request.params }), {
    role: ROLES.APPROVER,
  }),
});
