import { test } from "node:test";
import assert from "node:assert/strict";
import { listForReview, rejectRequest } from "../src/jit/reviewRequests.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const reviewer = { oid: "aaaaaaaa-0000-4000-8000-000000000001", name: "Sam Reviewer" };
const requesterId = "bbbbbbbb-0000-4000-8000-000000000002";
const id = "cccccccc-0000-4000-8000-000000000003";
const now = () => new Date("2026-12-31T10:00:00Z");
const stored = (overrides = {}) => ({
  id,
  requesterId,
  requesterName: "Alex Martin",
  subscriptionId: "0b1f6471-1bf0-4dda-aec3-cb9272f09590",
  resource: "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/rg-dev",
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
  _etag: "internal",
  ...overrides,
});

function store(found) {
  const writes = [];
  return {
    writes,
    get: async () => found,
    replace: async (request, etag) => writes.push({ request, etag }),
  };
}

const rejectWith = ({ s, claims = reviewer, params = { requesterId, id }, body = {} }) =>
  rejectRequest({ claims, params, body, context, now, get: s.get, replace: s.replace });

test("review list shows who asked and why, for the reviewer only", async () => {
  let received;
  const list = async (reviewerId, at, options) => {
    received = { reviewerId, at, options };
    return { items: [stored()], continuationToken: null };
  };
  const { jsonBody } = await listForReview({ claims: reviewer, context, now, list, continuationToken: null });

  assert.equal(received.reviewerId, reviewer.oid);
  assert.equal(received.options.pageSize, 20);
  assert.equal(jsonBody.items[0].requesterId, requesterId);
  assert.equal(jsonBody.items[0].requesterName, "Alex Martin");
  assert.equal(jsonBody.items[0].justification, "Investigate incident #123");
  assert.equal(jsonBody.items[0]._etag, undefined);
});

test("rejects with the reviewer, an optional reason and the ETag read", async () => {
  const s = store({ request: stored(), etag: "etag-1" });
  const response = await rejectWith({ s, body: { reason: "  Not needed  " } });

  assert.equal(response.jsonBody.status, "rejected");
  assert.equal(response.jsonBody.rejectionReason, "Not needed");
  assert.equal(s.writes[0].etag, "etag-1");
  assert.equal(s.writes[0].request.reviewerId, reviewer.oid);
  assert.equal(s.writes[0].request.reviewerName, "Sam Reviewer");
});

test("a reason is optional", async () => {
  const s = store({ request: stored(), etag: "etag-1" });
  const response = await rejectWith({ s });
  assert.equal(response.jsonBody.status, "rejected");
  assert.equal(response.jsonBody.rejectionReason, null);
});

test("never writes when the reviewer is the requester", async () => {
  const s = store({ request: stored(), etag: "etag-1" });
  const response = await rejectWith({ s, claims: { oid: requesterId, name: "Alex Martin" } });
  assert.deepEqual(response, { status: 403, jsonBody: { error: "self_review_forbidden" } });
  assert.equal(s.writes.length, 0);
});

test("404 for malformed ids or an unknown request, 409 when already reviewed", async () => {
  assert.equal((await rejectWith({ s: store(null), params: { requesterId: "x", id } })).status, 404);
  assert.equal((await rejectWith({ s: store(null) })).status, 404);
  const reviewed = store({ request: stored({ status: "active" }), etag: "etag-1" });
  assert.deepEqual(await rejectWith({ s: reviewed }), { status: 409, jsonBody: { error: "already_reviewed" } });
});

test("409 already_reviewed when another reviewer wrote first (stale ETag)", async () => {
  const s = {
    get: async () => ({ request: stored(), etag: "etag-1" }),
    replace: async () => {
      throw Object.assign(new Error("precondition failed"), { code: 412 });
    },
  };
  assert.deepEqual(await rejectWith({ s }), { status: 409, jsonBody: { error: "already_reviewed" } });
});

test("400 on an invalid reason", async () => {
  const response = await rejectWith({ s: store({ request: stored(), etag: "e" }), body: { reason: 42 } });
  assert.deepEqual(response, { status: 400, jsonBody: { error: "invalid_request", fields: ["reason"] } });
});
