import { test } from "node:test";
import assert from "node:assert/strict";
import { JIT_MARKER, jitDescription } from "../src/azure/roleAssignments.js";

test("description carries the jit marker, expiry and requester", () => {
  const description = jitDescription({ expiresAt: new Date("2026-12-25T16:00:00Z"), requestedBy: "user-oid" });
  assert.equal(description, "jit:v1;expiresAt=2026-12-25T16:00:00.000Z;requestedBy=user-oid");
  assert.ok(description.startsWith(JIT_MARKER));
});
