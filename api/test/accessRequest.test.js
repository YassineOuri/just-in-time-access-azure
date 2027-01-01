import { test } from "node:test";
import assert from "node:assert/strict";
import { isSameRequest, newAccessRequest } from "../src/jit/accessRequest.js";

const sub = "0b1f6471-1bf0-4dda-aec3-cb9272f09590";
const scope = `/subscriptions/${sub}/resourceGroups/rg-dev`;
const reader = { id: "acdd72a7-3385-48ef-bd42-f606fba81ae7", name: "Reader", maxHours: 8 };
const value = { scope, role: reader, hours: 2, justification: "Investigate incident #123" };
const now = new Date("2026-12-31T10:00:00Z");

test("builds a pending request owned by the token's user", () => {
  const request = newAccessRequest({ subscriptionId: sub, value, requesterId: "user-oid", requesterName: "Alex Martin", now, id: "req-1" });
  assert.deepEqual(request, {
    id: "req-1",
    requesterId: "user-oid",
    requesterName: "Alex Martin",
    subscriptionId: sub,
    resource: scope,
    roleId: reader.id,
    roleName: "Reader",
    hours: 2,
    justification: "Investigate incident #123",
    status: "pending",
    reviewerId: null,
    reviewerName: null,
    reviewedAt: null,
    rejectionReason: null,
    isNotificationSent: false,
    createdAt: "2026-12-31T10:00:00.000Z",
    requestExpiresAt: "2027-01-01T10:00:00.000Z",
    accessExpiresAt: null,
    assignmentId: null,
  });
});

test("generates a new id for each request", () => {
  const a = newAccessRequest({ subscriptionId: sub, value, requesterId: "u", now });
  const b = newAccessRequest({ subscriptionId: sub, value, requesterId: "u", now });
  assert.notEqual(a.id, b.id);
});

test("same request = same resource and role, whatever the case", () => {
  const request = newAccessRequest({ subscriptionId: sub, value, requesterId: "u", now });
  assert.equal(isSameRequest(request, { resource: scope.toUpperCase(), roleId: reader.id.toUpperCase() }), true);
  assert.equal(isSameRequest(request, { resource: `${scope}-2`, roleId: reader.id }), false);
  assert.equal(isSameRequest(request, { resource: scope, roleId: "b24988ac-6180-42a0-ab88-20f7382dd24c" }), false);
});
