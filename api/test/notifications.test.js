import { test } from "node:test";
import assert from "node:assert/strict";
import { queueNotification } from "../src/jit/notifications.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const request = { id: "r1", requesterId: "u1", isNotificationSent: false };

test("publishes, then records the notification with the saved ETag", async () => {
  const calls = [];
  const queued = await queueNotification({
    request,
    etag: "etag-1",
    context,
    publish: async (r) => calls.push(`publish:${r.id}`),
    replace: async (doc, etag) => calls.push(`replace:${doc.isNotificationSent}@${etag}`),
  });
  assert.equal(queued, true);
  assert.deepEqual(calls, ["publish:r1", "replace:true@etag-1"]);
});

test("leaves the flag unset when Service Bus refuses, so the sweep retries", async () => {
  const queued = await queueNotification({
    request,
    etag: "etag-1",
    context,
    publish: async () => {
      throw new Error("unreachable");
    },
    replace: async () => assert.fail("must not record"),
  });
  assert.equal(queued, false);
});

test("a message queued but not recorded still counts as queued", async () => {
  const queued = await queueNotification({
    request,
    etag: "etag-1",
    context,
    publish: async () => {},
    replace: async () => {
      throw Object.assign(new Error("precondition failed"), { code: 412 });
    },
  });
  assert.equal(queued, true);
});
