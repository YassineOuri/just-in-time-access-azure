import { test } from "node:test";
import assert from "node:assert/strict";
import { parseJitDescription, selectAssignmentsToRemove } from "../src/jit/expiry.js";
import { jitDescription } from "../src/azure/roleAssignments.js";

const now = new Date("2026-12-25T12:00:00Z");
const jit = (expiresAt) => ({ id: expiresAt, description: jitDescription({ expiresAt: new Date(expiresAt), requestedBy: "u1" }) });

test("parses what jitDescription writes", () => {
  const parsed = parseJitDescription(jitDescription({ expiresAt: now, requestedBy: "u1" }));
  assert.deepEqual(parsed, { expiresAt: now, requestedBy: "u1" });
});

test("ignores assignments without the jit: prefix", () => {
  for (const description of [undefined, null, "", "Permanent access for ops", "xjit:v1;expiresAt=2000-01-01T00:00:00Z", "JIT:v1;expiresAt=2000-01-01T00:00:00Z"]) {
    assert.equal(parseJitDescription(description), null, String(description));
  }
});

test("selects expired assignments, keeps future ones", () => {
  const expired = jit("2026-12-25T11:59:00Z");
  const exactlyNow = jit("2026-12-25T12:00:00Z");
  const future = jit("2026-12-25T12:05:00Z");
  const result = selectAssignmentsToRemove([expired, exactlyNow, future], now);
  assert.deepEqual(result.map((r) => [r.assignment.id, r.reason]), [
    [expired.id, "expired"],
    [exactlyNow.id, "expired"],
  ]);
});

test("removes jit assignments whose expiry cannot be trusted", () => {
  for (const expiresAt of ["garbage", "2026-12-25", "2026-12-25T12:00:00+02:00", "2026-13-45T99:99:99Z", ""]) {
    const assignment = { id: expiresAt, description: `jit:v1;expiresAt=${expiresAt};requestedBy=u1` };
    assert.deepEqual(selectAssignmentsToRemove([assignment], now).map((r) => r.reason), ["invalid_expiry"], expiresAt);
  }
  assert.equal(selectAssignmentsToRemove([{ description: "jit:v1;requestedBy=u1" }], now)[0].reason, "invalid_expiry");
});

test("never selects non-jit assignments, even with an old date in the text", () => {
  const permanent = { id: "p", description: "expiresAt=2000-01-01T00:00:00Z" };
  assert.deepEqual(selectAssignmentsToRemove([permanent, { id: "n" }], now), []);
});

test("handles any jit version: readable expiry is honoured, unreadable is removed", () => {
  const readable = { id: "v2", description: "jit:v2;expiresAt=2026-12-25T11:00:00Z;requestedBy=u1;approvedBy=u2" };
  const unreadable = { id: "v3", description: "jit:v3;until=1766664000" };
  assert.deepEqual(selectAssignmentsToRemove([readable, unreadable], now).map((r) => [r.assignment.id, r.reason]), [
    ["v2", "expired"],
    ["v3", "invalid_expiry"],
  ]);
});
