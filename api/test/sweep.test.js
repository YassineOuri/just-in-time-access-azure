import { test } from "node:test";
import assert from "node:assert/strict";
import { assignmentIdFor, sweepRequests } from "../src/jit/sweep.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const now = () => new Date("2027-01-01T12:00:00Z");
const requesterId = "bbbbbbbb-0000-4000-8000-000000000002";
const scope = "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/rg-dev";

const doc = (overrides) => ({
  id: "cccccccc-0000-4000-8000-000000000003",
  requesterId,
  resource: scope,
  hours: 2,
  reviewerId: "aaaaaaaa-0000-4000-8000-000000000001",
  reviewerName: "Sam Reviewer",
  reviewedAt: "2027-01-01T11:00:00.000Z",
  accessExpiresAt: null,
  assignmentId: null,
  _etag: "etag-1",
  ...overrides,
});

function harness({ due = {}, assignments = {}, replace } = {}) {
  const writes = [];
  const listed = [];
  return {
    writes,
    listed,
    deps: {
      now,
      listDue: async (status, field, before) => {
        listed.push([status, field, before.toISOString()]);
        return due[status] ?? [];
      },
      findAssignment: async (id) => {
        const found = assignments[id];
        if (found instanceof Error) throw found;
        return found ?? null;
      },
      replace:
        replace ??
        (async (next, etag) => {
          writes.push({ next, etag });
          return { request: next, etag: "etag-2" };
        }),
    },
  };
}

test("lists stuck approvals older than five minutes, then due active and pending requests", async () => {
  const h = harness();
  await sweepRequests(context, h.deps);
  assert.deepEqual(h.listed, [
    ["approving", "reviewedAt", "2027-01-01T11:55:00.000Z"],
    ["active", "accessExpiresAt", "2027-01-01T12:00:00.000Z"],
    ["pending", "requestExpiresAt", "2027-01-01T12:00:00.000Z"],
  ]);
});

test("activates a stuck approval whose role assignment exists, with the expiry computed at approval", async () => {
  const request = doc({ status: "approving" });
  const id = assignmentIdFor(request);
  const h = harness({ due: { approving: [request] }, assignments: { [id]: { id, principalId: requesterId } } });
  const summary = await sweepRequests(context, h.deps);

  assert.equal(summary.activated, 1);
  assert.equal(h.writes[0].etag, "etag-1");
  assert.equal(h.writes[0].next.status, "active");
  assert.equal(h.writes[0].next.assignmentId, id);
  assert.equal(h.writes[0].next.accessExpiresAt, "2027-01-01T13:00:00.000Z");
});

test("reopens a stuck approval when Azure has no role assignment", async () => {
  const h = harness({ due: { approving: [doc({ status: "approving" })] } });
  const summary = await sweepRequests(context, h.deps);

  assert.equal(summary.reopened, 1);
  assert.equal(h.writes[0].next.status, "pending");
  assert.equal(h.writes[0].next.reviewerId, null);
});

test("leaves a stuck approval alone when the assignment belongs to another principal", async () => {
  const request = doc({ status: "approving" });
  const id = assignmentIdFor(request);
  const h = harness({ due: { approving: [request] }, assignments: { [id]: { id, principalId: "someone-else" } } });
  const summary = await sweepRequests(context, h.deps);

  assert.equal(summary.failed, 1);
  assert.equal(h.writes.length, 0);
});

test("expires an active request only once its role assignment is gone", async () => {
  const gone = doc({ id: "gone", status: "active", assignmentId: `${scope}/x/gone` });
  const lingering = doc({ id: "lingering", status: "active", assignmentId: `${scope}/x/lingering` });
  const h = harness({ due: { active: [gone, lingering] }, assignments: { [lingering.assignmentId]: { id: lingering.assignmentId } } });
  const summary = await sweepRequests(context, h.deps);

  assert.deepEqual(h.writes.map((w) => `${w.next.id}:${w.next.status}`), ["gone:expired"]);
  assert.equal(summary.skipped, 1);
});

test("expires unreviewed pending requests without calling Azure", async () => {
  const h = harness({ due: { pending: [doc({ status: "pending", reviewerId: null })] } });
  h.deps.findAssignment = async () => assert.fail("Azure must not be called");
  const summary = await sweepRequests(context, h.deps);

  assert.equal(summary.expired, 1);
  assert.equal(h.writes[0].next.status, "expired");
});

test("skips a request changed by someone else and keeps going after errors", async () => {
  const first = doc({ id: "first", status: "pending" });
  const second = doc({ id: "second", status: "pending" });
  const broken = doc({ id: "broken", status: "approving" });
  let calls = 0;
  const h = harness({
    due: { approving: [broken], pending: [first, second] },
    assignments: { [assignmentIdFor(broken)]: Object.assign(new Error("throttled"), { statusCode: 429 }) },
    replace: async (next) => {
      calls += 1;
      if (calls === 1) throw Object.assign(new Error("precondition failed"), { code: 412 });
      return { request: next, etag: "etag-2" };
    },
  });
  const summary = await sweepRequests(context, h.deps);

  assert.deepEqual(summary, { activated: 0, reopened: 0, expired: 1, notified: 0, skipped: 1, failed: 1 });
});

test("a failing listing does not stop the other phases", async () => {
  const h = harness({ due: { pending: [doc({ status: "pending" })] } });
  const list = h.deps.listDue;
  h.deps.listDue = async (status, ...rest) => {
    if (status === "approving") throw new Error("cosmos down");
    return list(status, ...rest);
  };
  const summary = await sweepRequests(context, h.deps);

  assert.equal(summary.failed, 1);
  assert.equal(summary.expired, 1);
});

const extension = (overrides) =>
  doc({ id: "ext-1", kind: "extension", extendsRequestId: "orig-1", status: "approving", accessExpiresAt: "2027-01-01T14:00:00.000Z", ...overrides });
const jitEnd = (end) => `jit:v1;expiresAt=${end};requestedBy=${requesterId}`;

test("a stuck extension is activated only when the assignment carries its new end, and the original follows", async () => {
  const request = extension();
  const id = assignmentIdFor(request);
  assert.ok(id.endsWith("/roleAssignments/orig-1"));
  const h = harness({ due: { approving: [request] }, assignments: { [id]: { id, principalId: requesterId, description: jitEnd("2027-01-01T14:00:00.000Z") } } });
  h.deps.get = async (docId) => ({ request: doc({ id: docId, status: "active", accessExpiresAt: "2027-01-01T12:30:00.000Z" }), etag: "orig-etag" });
  await sweepRequests(context, h.deps);

  assert.deepEqual(h.writes.map((w) => `${w.next.id}:${w.next.status}@${w.etag}`), ["ext-1:active@etag-1", "orig-1:active@orig-etag"]);
  assert.equal(h.writes[1].next.accessExpiresAt, "2027-01-01T14:00:00.000Z");
});

test("a stuck extension is reopened when the assignment still has the old end", async () => {
  const request = extension();
  const id = assignmentIdFor(request);
  const h = harness({ due: { approving: [request] }, assignments: { [id]: { id, principalId: requesterId, description: jitEnd("2027-01-01T12:30:00.000Z") } } });
  const summary = await sweepRequests(context, h.deps);

  assert.equal(summary.reopened, 1);
  assert.equal(h.writes[0].next.status, "pending");
  assert.equal(h.writes[0].next.accessExpiresAt, null);
});

test("an active request whose assignment was extended beyond it is expired", async () => {
  const superseded = doc({ id: "ext-0", status: "active", accessExpiresAt: "2027-01-01T11:00:00.000Z", assignmentId: `${scope}/x/orig-1` });
  const h = harness({
    due: { active: [superseded] },
    assignments: { [superseded.assignmentId]: { id: superseded.assignmentId, description: jitEnd("2027-01-01T14:00:00.000Z") } },
  });
  await sweepRequests(context, h.deps);
  assert.deepEqual(h.writes.map((w) => `${w.next.id}:${w.next.status}`), ["ext-0:expired"]);
});

test("queues the notification of pending requests created more than two minutes ago and still unnotified", async () => {
  const h = harness();
  const waiting = doc({ id: "n1", status: "pending", isNotificationSent: false });
  const published = [];
  let listedWith;
  h.deps.notificationsConfigured = () => true;
  h.deps.listUnnotified = async (createdBefore, at) => {
    listedWith = [createdBefore.toISOString(), at.toISOString()];
    return [waiting];
  };
  h.deps.publish = async (request) => published.push(request.id);
  const summary = await sweepRequests(context, h.deps);

  assert.deepEqual(listedWith, ["2027-01-01T11:58:00.000Z", "2027-01-01T12:00:00.000Z"]);
  assert.deepEqual(published, ["n1"]);
  assert.equal(h.writes[0].next.isNotificationSent, true);
  assert.equal(h.writes[0].etag, "etag-1");
  assert.equal(summary.notified, 1);
});

test("a notification Service Bus refuses stays unsent for the next run", async () => {
  const h = harness();
  h.deps.notificationsConfigured = () => true;
  h.deps.listUnnotified = async () => [doc({ id: "n1", status: "pending", isNotificationSent: false })];
  h.deps.publish = async () => {
    throw new Error("unauthorized");
  };
  const summary = await sweepRequests(context, h.deps);

  assert.equal(h.writes.length, 0);
  assert.equal(summary.failed, 1);
});

test("skips notifications entirely when Service Bus is not configured", async () => {
  const h = harness();
  h.deps.notificationsConfigured = () => false;
  h.deps.listUnnotified = async () => assert.fail("must not list");
  assert.equal((await sweepRequests(context, h.deps)).notified, 0);
});
