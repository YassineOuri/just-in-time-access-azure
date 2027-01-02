import { test } from "node:test";
import assert from "node:assert/strict";
import { listReviewHistory } from "../src/jit/reviewHistory.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const claims = { oid: "aaaaaaaa-0000-4000-8000-000000000001" };
const now = () => new Date("2027-01-02T10:00:00Z");
const reviewed = (overrides = {}) => ({
  id: "r1",
  kind: "extension",
  extendsRequestId: "g1",
  requesterId: "bbbbbbbb-0000-4000-8000-000000000002",
  requesterName: "Alex Martin",
  subscriptionId: "s",
  resource: "/subscriptions/s/resourceGroups/rg-dev",
  roleName: "Reader",
  hours: 2,
  justification: "Migration still running",
  status: "rejected",
  reviewerId: claims.oid,
  reviewerName: "Sam Reviewer",
  reviewedAt: "2027-01-02T09:00:00.000Z",
  rejectionReason: "Already assigned: the requester already holds this role on this scope.",
  createdAt: "2027-01-02T08:00:00.000Z",
  requestExpiresAt: "2027-01-03T08:00:00.000Z",
  _etag: "internal",
  ...overrides,
});

test("lists what the caller reviewed, filtered, one page at a time", async () => {
  let received;
  const list = async (reviewerId, options) => {
    received = { reviewerId, options };
    return { items: [reviewed()], continuationToken: "next" };
  };
  const response = await listReviewHistory({ claims, filter: "rejected", continuationToken: "token", context, now, list });

  assert.deepEqual(received, { reviewerId: claims.oid, options: { outcome: "rejected", pageSize: 20, continuationToken: "token" } });
  assert.equal(response.jsonBody.continuationToken, "next");
  const [item] = response.jsonBody.items;
  assert.equal(item.kind, "extension");
  assert.equal(item.requesterName, "Alex Martin");
  assert.match(item.rejectionReason, /Already assigned/);
  assert.equal(item._etag, undefined);
});

test("defaults to all and refuses unknown filters or tokens", async () => {
  let outcome;
  const list = async (reviewerId, options) => {
    outcome = options.outcome;
    return { items: [], continuationToken: null };
  };
  await listReviewHistory({ claims, context, now, list, continuationToken: null });
  assert.equal(outcome, "all");

  assert.equal((await listReviewHistory({ claims, filter: "pending", context, list })).jsonBody.error, "invalid_filter");
  assert.equal((await listReviewHistory({ claims, continuationToken: "", context, list })).jsonBody.error, "invalid_continuation_token");
});

test("a rejected token from Cosmos is a 400, anything else a 502", async () => {
  const failing = (code) => async () => {
    throw Object.assign(new Error("x"), { code });
  };
  assert.equal((await listReviewHistory({ claims, context, continuationToken: null, list: failing(400) })).status, 400);
  assert.equal((await listReviewHistory({ claims, context, continuationToken: null, list: failing(503) })).status, 502);
});
