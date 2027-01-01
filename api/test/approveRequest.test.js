import { test } from "node:test";
import assert from "node:assert/strict";
import { approveRequest } from "../src/jit/reviewRequests.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const reviewer = { oid: "aaaaaaaa-0000-4000-8000-000000000001", name: "Sam Reviewer" };
const requesterId = "bbbbbbbb-0000-4000-8000-000000000002";
const id = "cccccccc-0000-4000-8000-000000000003";
const scope = "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/rg-dev";
const now = () => new Date("2026-12-31T10:00:00Z");
const stored = (overrides = {}) => ({
  id,
  requesterId,
  requesterName: "Alex Martin",
  subscriptionId: "0b1f6471-1bf0-4dda-aec3-cb9272f09590",
  resource: scope,
  roleId: "acdd72a7-3385-48ef-bd42-f606fba81ae7",
  roleName: "Reader",
  hours: 2,
  justification: "Investigate incident #123",
  status: "pending",
  createdAt: "2026-12-31T09:00:00.000Z",
  requestExpiresAt: "2027-01-01T09:00:00.000Z",
  reviewerId: null,
  reviewerName: null,
  reviewedAt: null,
  rejectionReason: null,
  accessExpiresAt: null,
  assignmentId: null,
  ...overrides,
});

function harness({ request = stored(), create, replace } = {}) {
  const writes = [];
  let version = 1;
  const calls = [];
  return {
    writes,
    calls,
    deps: {
      get: async () => (request ? { request, etag: `etag-${version}` } : null),
      replace:
        replace ??
        (async (doc, etag) => {
          writes.push({ status: doc.status, etag, doc });
          version += 1;
          return { request: doc, etag: `etag-${version}` };
        }),
      create:
        create ??
        (async (args) => {
          calls.push(args);
          return { id: `${args.scope}/providers/Microsoft.Authorization/roleAssignments/${args.name}` };
        }),
    },
  };
}

const approve = (h, overrides = {}) =>
  approveRequest({ claims: reviewer, params: { requesterId, id }, context, now, protectedScopes: [], ...h.deps, ...overrides });

test("records approving, creates the role named after the request, then marks it active", async () => {
  const h = harness();
  const response = await approve(h);

  assert.deepEqual(h.writes.map((w) => `${w.status}@${w.etag}`), ["approving@etag-1", "active@etag-2"]);
  assert.equal(h.calls[0].name, id);
  assert.equal(h.calls[0].principalId, requesterId);
  assert.equal(h.calls[0].scope, scope);
  assert.equal(h.calls[0].expiresAt.toISOString(), "2026-12-31T12:00:00.000Z");
  assert.equal(h.writes[1].doc.assignmentId, `${scope}/providers/Microsoft.Authorization/roleAssignments/${id}`);
  assert.equal(h.writes[1].doc.reviewerId, reviewer.oid);
  assert.equal(response.jsonBody.outcome, "approved");
  assert.equal(response.jsonBody.status, "active");
  assert.equal(response.jsonBody.accessExpiresAt, "2026-12-31T12:00:00.000Z");
});

test("rolls back to pending when Azure fails", async () => {
  const h = harness({
    create: async () => {
      throw Object.assign(new Error("forbidden"), { statusCode: 403 });
    },
  });
  const response = await approve(h);

  assert.deepEqual(response, { status: 502, jsonBody: { error: "assignment_failed" } });
  assert.deepEqual(h.writes.map((w) => w.status), ["approving", "pending"]);
  assert.equal(h.writes[1].doc.reviewerId, null);
});

test("auto-rejects when the requester already holds the role", async () => {
  const h = harness({
    create: async () => {
      throw Object.assign(new Error("exists"), { statusCode: 409, code: "RoleAssignmentExists" });
    },
  });
  const response = await approve(h);

  assert.equal(response.jsonBody.outcome, "rejected");
  assert.match(response.jsonBody.rejectionReason, /already holds this role/);
  assert.deepEqual(h.writes.map((w) => w.status), ["approving", "rejected"]);
});

test("auto-rejects without calling Azure when today's configuration forbids the grant", async () => {
  const cases = [
    [{ protectedScopes: [scope.toLowerCase()] }, stored(), /can no longer be requested/],
    [{}, stored({ roleId: "8e3af657-a8ff-443c-a75c-2fe8c4bcb635" }), /role can no longer be requested/],
    [{}, stored({ hours: 9 }), /duration is now above/],
  ];
  for (const [overrides, request, reason] of cases) {
    const h = harness({ request });
    const response = await approve(h, overrides);
    assert.equal(response.jsonBody.outcome, "rejected");
    assert.match(response.jsonBody.rejectionReason, reason);
    assert.equal(h.calls.length, 0);
    assert.deepEqual(h.writes.map((w) => w.status), ["rejected"]);
  }
});

test("never touches Azure for the requester's own request", async () => {
  const h = harness();
  const response = await approve(h, { claims: { oid: requesterId, name: "Alex Martin" } });
  assert.deepEqual(response, { status: 403, jsonBody: { error: "self_review_forbidden" } });
  assert.equal(h.calls.length, 0);
  assert.equal(h.writes.length, 0);
});

test("409 when another reviewer got there first", async () => {
  const h = harness({
    replace: async () => {
      throw Object.assign(new Error("precondition failed"), { code: 412 });
    },
  });
  assert.deepEqual(await approve(h), { status: 409, jsonBody: { error: "already_reviewed" } });
  assert.equal(h.calls.length, 0);
});

test("still reports approved when the role exists but the final write fails", async () => {
  let writes = 0;
  const h = harness({
    replace: async (doc) => {
      writes += 1;
      if (writes === 2) throw new Error("cosmos down");
      return { request: doc, etag: "etag-2" };
    },
  });
  const response = await approve(h);
  assert.equal(response.jsonBody.outcome, "approved");
  assert.equal(h.calls.length, 1);
});

test("500 misconfigured when protected scopes are not configured", async () => {
  const h = harness();
  const response = await approve(h, { protectedScopes: null });
  assert.equal(response.status, 500);
  assert.equal(h.calls.length, 0);
});
