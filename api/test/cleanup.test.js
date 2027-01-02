import { test } from "node:test";
import assert from "node:assert/strict";
import { removeExpiredAssignments } from "../src/jit/cleanup.js";

const now = () => new Date("2026-12-25T12:00:00Z");
const context = () => {
  const logs = { info: [], warn: [], error: [] };
  return { logs, info: (m) => logs.info.push(m), warn: (m) => logs.warn.push(m), error: (m) => logs.error.push(m) };
};
const assignment = (id, description) => ({ id, principalId: "u1", scope: "/s", description });
const expired = (id) => assignment(id, `jit:v1;expiresAt=2026-12-25T11:00:00.000Z;requestedBy=u1`);
const future = (id) => assignment(id, `jit:v1;expiresAt=2026-12-25T13:00:00.000Z;requestedBy=u1`);

function run(ctx, overrides) {
  const listed = new Map();
  return removeExpiredAssignments(ctx, {
    findAssignment: async (id) => listed.get(id) ?? null,
    ...overrides,
    listAssignments: async (sub) => {
      const assignments = await overrides.listAssignments(sub);
      for (const item of assignments) listed.set(item.id, item);
      return assignments;
    },
  });
}

test("deletes expired jit assignments only, across subscriptions", async () => {
  const deleted = [];
  const summary = await run(context(), {
    now,
    listSubscriptions: async () => [{ id: "sub-a" }, { id: "sub-b" }],
    listAssignments: async (sub) =>
      sub === "sub-a" ? [expired("a1"), future("a2"), assignment("a3", "permanent")] : [expired("b1")],
    deleteAssignment: async (id) => deleted.push(id),
  });
  assert.deepEqual(deleted, ["a1", "b1"]);
  assert.deepEqual(summary, { subscriptions: 2, scanned: 4, removed: 2, failed: 0 });
});

test("continues after a failed deletion", async () => {
  const deleted = [];
  const ctx = context();
  const summary = await run(ctx, {
    now,
    listSubscriptions: async () => [{ id: "sub-a" }],
    listAssignments: async () => [expired("a1"), expired("a2"), expired("a3")],
    deleteAssignment: async (id) => {
      if (id === "a2") throw Object.assign(new Error("denied"), { statusCode: 403 });
      deleted.push(id);
    },
  });
  assert.deepEqual(deleted, ["a1", "a3"]);
  assert.equal(summary.failed, 1);
  assert.match(ctx.logs.error[0], /a2/);
});

test("continues after a subscription that cannot be listed", async () => {
  const deleted = [];
  const summary = await run(context(), {
    now,
    listSubscriptions: async () => [{ id: "broken" }, { id: "ok" }],
    listAssignments: async (sub) => {
      if (sub === "broken") throw new Error("403");
      return [expired("ok1")];
    },
    deleteAssignment: async (id) => deleted.push(id),
  });
  assert.deepEqual(deleted, ["ok1"]);
  assert.deepEqual(summary, { subscriptions: 1, scanned: 1, removed: 1, failed: 1 });
});

test("warns when removing an assignment with an unreadable expiry", async () => {
  const ctx = context();
  await run(ctx, {
    now,
    listSubscriptions: async () => [{ id: "sub-a" }],
    listAssignments: async () => [assignment("t1", "jit:v1;expiresAt=never")],
    deleteAssignment: async () => {},
  });
  assert.match(ctx.logs.warn[0], /tampering.*t1/);
});

test("re-reads each assignment before deleting and skips one extended or removed since the scan", async () => {
  const deleted = [];
  const summary = await removeExpiredAssignments(context(), {
    now,
    listSubscriptions: async () => [{ id: "sub-a" }],
    listAssignments: async () => [expired("a1"), expired("a2"), expired("a3")],
    findAssignment: async (id) => (id === "a1" ? future("a1") : id === "a2" ? null : expired("a3")),
    deleteAssignment: async (id) => deleted.push(id),
  });
  assert.deepEqual(deleted, ["a3"]);
  assert.equal(summary.removed, 1);
});
