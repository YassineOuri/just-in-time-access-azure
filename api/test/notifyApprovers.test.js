import { test } from "node:test";
import assert from "node:assert/strict";
import { notifyApprovers, recipientsFor } from "../src/jit/notifyApprovers.js";

const requesterId = "bbbbbbbb-0000-4000-8000-000000000002";
const id = "cccccccc-0000-4000-8000-000000000003";
const now = () => new Date("2027-01-02T12:00:00Z");
const message = { id, requesterId };
const approvers = [
  { id: "a1", displayName: "Sam Reviewer", mail: "sam@example.com" },
  { id: "a2", displayName: "No Mail", mail: null },
  { id: requesterId, displayName: "Alex Martin", mail: "alex@example.com" },
];
const pending = (overrides = {}) => ({
  request: { id, requesterId, status: "pending", requestExpiresAt: "2027-01-03T09:00:00.000Z", ...overrides },
  etag: "e",
});

function logs() {
  const lines = { info: [], warn: [], error: [] };
  return { lines, info: (m) => lines.info.push(m), warn: (m) => lines.warn.push(m), error: (m) => lines.error.push(m) };
}

const run = (overrides = {}) => {
  const sent = [];
  const context = logs();
  const result = notifyApprovers({
    message,
    context,
    now,
    get: async () => pending(),
    findApprovers: async () => approvers,
    send: async ({ recipients }) => sent.push(...recipients.map((r) => r.mail)),
    ...overrides,
  });
  return result.then((outcome) => ({ outcome, sent, context }));
};

test("recipients exclude the requester and approvers without an email address", () => {
  const { recipients, withoutMail } = recipientsFor(approvers, requesterId);
  assert.deepEqual(recipients.map((r) => r.id), ["a1"]);
  assert.deepEqual(withoutMail.map((r) => r.id), ["a2"]);
});

test("notifies the other approvers of a pending request", async () => {
  const { outcome, sent, context } = await run();
  assert.deepEqual(outcome, { outcome: "sent", recipients: 1 });
  assert.deepEqual(sent, ["sam@example.com"]);
  assert.match(context.lines.warn[0], /a2 \(No Mail\) has no email address/);
});

test("accepts the body as a JSON string", async () => {
  const { outcome } = await run({ message: JSON.stringify(message) });
  assert.equal(outcome.outcome, "sent");
});

test("skips requests that are gone, reviewed or past their 24 hours, without calling Graph", async () => {
  const findApprovers = async () => assert.fail("Graph must not be called");
  assert.equal((await run({ get: async () => null, findApprovers })).outcome.outcome, "missing");
  assert.equal((await run({ get: async () => pending({ status: "active" }), findApprovers })).outcome.outcome, "not_pending");
  const expired = pending({ requestExpiresAt: "2027-01-02T11:00:00.000Z" });
  assert.equal((await run({ get: async () => expired, findApprovers })).outcome.outcome, "not_pending");
});

test("completes with a warning when nobody else can approve", async () => {
  const { outcome, sent, context } = await run({ findApprovers: async () => [approvers[2]] });
  assert.equal(outcome.outcome, "no_recipients");
  assert.equal(sent.length, 0);
  assert.match(context.lines.warn.at(-1), /nobody to go to/);
});

test("a malformed message is logged and completed, never retried", async () => {
  for (const bad of ["not json", { id: "x" }, null]) {
    const { outcome, context } = await run({ message: bad, get: async () => assert.fail("must not read") });
    assert.equal(outcome.outcome, "invalid");
    assert.equal(context.lines.error.length, 1);
  }
});

test("Cosmos, Graph or send failures are thrown so Service Bus retries the message", async () => {
  const boom = async () => {
    throw new Error("down");
  };
  await assert.rejects(run({ get: boom }), /down/);
  await assert.rejects(run({ findApprovers: boom }), /down/);
  await assert.rejects(run({ send: boom }), /down/);
});
