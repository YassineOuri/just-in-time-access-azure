import { test } from "node:test";
import assert from "node:assert/strict";
import {
  completeApproval,
  grantRefusal,
  parseRejectionReason,
  reject,
  reviewRefusal,
  rollbackApproval,
  startApproval,
} from "../src/jit/review.js";

const now = new Date("2026-12-31T10:00:00Z");
const reviewer = { id: "reviewer-oid", name: "Sam Reviewer" };
const scope = "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/rg-dev";
const pending = (overrides = {}) => ({
  id: "req-1",
  requesterId: "user-oid",
  resource: scope,
  roleId: "acdd72a7-3385-48ef-bd42-f606fba81ae7",
  roleName: "Reader",
  hours: 2,
  status: "pending",
  requestExpiresAt: "2027-01-01T09:00:00.000Z",
  reviewerId: null,
  reviewerName: null,
  reviewedAt: null,
  rejectionReason: null,
  accessExpiresAt: null,
  assignmentId: null,
  ...overrides,
});
const errorOf = (refusal) => refusal && `${refusal.status} ${refusal.jsonBody.error}`;

test("a pending, unexpired request from someone else can be reviewed", () => {
  assert.equal(reviewRefusal({ request: pending(), reviewerId: reviewer.id, now }), null);
});

test("refuses unknown, own, already reviewed and expired requests", () => {
  assert.equal(errorOf(reviewRefusal({ request: null, reviewerId: reviewer.id, now })), "404 not_found");
  assert.equal(errorOf(reviewRefusal({ request: pending(), reviewerId: "user-oid", now })), "403 self_review_forbidden");
  for (const status of ["approving", "active", "rejected", "expired"]) {
    assert.equal(errorOf(reviewRefusal({ request: pending({ status }), reviewerId: reviewer.id, now })), "409 already_reviewed");
  }
  const expired = pending({ requestExpiresAt: "2026-12-31T10:00:00.000Z" });
  assert.equal(errorOf(reviewRefusal({ request: expired, reviewerId: reviewer.id, now })), "409 request_expired");
});

test("self-review is refused before anything else, even on a reviewed request", () => {
  const own = pending({ status: "rejected" });
  assert.equal(errorOf(reviewRefusal({ request: own, reviewerId: "user-oid", now })), "403 self_review_forbidden");
});

test("re-checks the grant against today's configuration", () => {
  assert.equal(grantRefusal({ request: pending(), protectedScopes: [] }), null);
  assert.equal(errorOf(grantRefusal({ request: pending(), protectedScopes: [scope.toLowerCase()] })), "403 scope_not_requestable");
  const owner = pending({ roleId: "8e3af657-a8ff-443c-a75c-2fe8c4bcb635" });
  assert.equal(errorOf(grantRefusal({ request: owner, protectedScopes: [] })), "409 role_not_allowed");
  assert.equal(errorOf(grantRefusal({ request: pending({ hours: 9 }), protectedScopes: [] })), "409 duration_not_allowed");
});

test("rejection reason is optional, trimmed and at most 500 characters", () => {
  assert.deepEqual(parseRejectionReason(undefined), { reason: null });
  assert.deepEqual(parseRejectionReason("   "), { reason: null });
  assert.deepEqual(parseRejectionReason("  Not needed for this ticket "), { reason: "Not needed for this ticket" });
  assert.deepEqual(parseRejectionReason("x".repeat(501)), { error: "reason" });
  assert.deepEqual(parseRejectionReason(42), { error: "reason" });
});

test("approval goes pending → approving → active, with access counted from approval", () => {
  const approving = startApproval(pending(), reviewer, now);
  assert.equal(approving.status, "approving");
  assert.equal(approving.reviewerId, "reviewer-oid");
  assert.equal(approving.reviewerName, "Sam Reviewer");
  assert.equal(approving.reviewedAt, "2026-12-31T10:00:00.000Z");

  const active = completeApproval(approving, "/assignment/id", new Date("2026-12-31T10:00:05Z"));
  assert.equal(active.status, "active");
  assert.equal(active.assignmentId, "/assignment/id");
  assert.equal(active.accessExpiresAt, "2026-12-31T12:00:05.000Z");
});

test("rollback clears the reviewer and returns to pending", () => {
  const back = rollbackApproval(startApproval(pending(), reviewer, now));
  assert.deepEqual(back, pending());
});

test("rejection records the reviewer and the reason", () => {
  const rejected = reject(pending(), reviewer, "Not needed", now);
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.reviewerId, "reviewer-oid");
  assert.equal(rejected.rejectionReason, "Not needed");
  assert.equal(rejected.assignmentId, null);
});
