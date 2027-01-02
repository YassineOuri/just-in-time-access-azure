import { test } from "node:test";
import assert from "node:assert/strict";
import { handleExtensionRequest } from "../src/jit/handleExtensionRequest.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const me = "bbbbbbbb-0000-4000-8000-000000000002";
const id = "cccccccc-0000-4000-8000-000000000003";
const scope = "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/rg-dev";
const now = () => new Date("2027-01-02T10:00:00Z");
const body = { hours: 1, justification: "Migration still running" };

const grant = (overrides = {}) => ({
  id,
  requesterId: me,
  requesterName: "Alex Martin",
  subscriptionId: "0b1f6471-1bf0-4dda-aec3-cb9272f09590",
  resource: scope,
  roleId: "acdd72a7-3385-48ef-bd42-f606fba81ae7",
  roleName: "Reader",
  hours: 2,
  status: "active",
  accessExpiresAt: "2027-01-02T10:20:00.000Z",
  assignmentId: `${scope}/providers/Microsoft.Authorization/roleAssignments/${id}`,
  ...overrides,
});

function harness({ original = grant(), extensions = [], create } = {}) {
  const saved = [];
  const writes = [];
  const calls = [];
  return {
    saved,
    writes,
    calls,
    deps: {
      get: async () => (original ? { request: original, etag: "orig-1" } : null),
      list: async () => extensions,
      save: async (doc) => {
        saved.push(doc);
        return { request: doc, etag: "ext-1" };
      },
      replace: async (doc, etag) => {
        writes.push({ id: doc.id, status: doc.status, etag, doc });
        return { request: doc, etag: "next" };
      },
      publish: async () => {},
      create:
        create ??
        (async (args) => {
          calls.push(args);
          return { id: `${args.scope}/providers/Microsoft.Authorization/roleAssignments/${args.name}` };
        }),
    },
  };
}

const extend = (h, overrides = {}) =>
  handleExtensionRequest({ params: { id }, body, claims: { oid: me, name: "Alex Martin" }, context, now, protectedScopes: [], ...h.deps, ...overrides });

test("a first extension of one hour is applied at once on the same assignment, from the current end", async () => {
  const h = harness();
  const response = await extend(h);

  assert.equal(response.status, 201);
  assert.equal(response.jsonBody.outcome, "extended");
  assert.equal(response.jsonBody.isAutomatic, true);
  assert.equal(h.saved[0].status, "approving");
  assert.equal(h.calls[0].name, id);
  assert.equal(h.calls[0].expiresAt.toISOString(), "2027-01-02T11:20:00.000Z");
  assert.deepEqual(h.writes.map((w) => `${w.id === id ? "original" : "extension"}:${w.status}@${w.etag}`), [
    "extension:active@ext-1",
    "original:active@orig-1",
  ]);
  assert.equal(h.writes[1].doc.accessExpiresAt, "2027-01-02T11:20:00.000Z");
});

test("a longer extension is stored pending for an approver", async () => {
  const h = harness();
  const response = await extend(h, { body: { ...body, hours: 2 } });

  assert.equal(response.status, 201);
  assert.equal(response.jsonBody.outcome, "pending");
  assert.equal(h.saved[0].status, "pending");
  assert.equal(h.saved[0].kind, "extension");
  assert.equal(h.saved[0].extendsRequestId, id);
  assert.equal(h.saved[0].previousAccessExpiresAt, "2027-01-02T10:20:00.000Z");
  assert.equal(h.calls.length, 0);
});

test("an automatic extension Azure refuses falls back to the approval queue", async () => {
  const h = harness({
    create: async () => {
      throw Object.assign(new Error("denied"), { statusCode: 403 });
    },
  });
  const response = await extend(h);

  assert.equal(response.jsonBody.outcome, "pending");
  assert.equal(h.writes[0].status, "pending");
  assert.equal(h.writes[0].doc.isAutomatic, false);
  assert.equal(h.writes[0].doc.accessExpiresAt, null);
});

test("refuses what cannot be extended", async () => {
  const cases = [
    [harness({ original: null }), {}, 404, "not_found"],
    [harness({ original: grant({ kind: "extension" }) }), {}, 404, "not_found"],
    [harness({ original: grant({ status: "expired" }) }), {}, 409, "grant_not_active"],
    [harness(), { body: { ...body, hours: 9 } }, 409, "duration_not_allowed"],
    [harness(), { protectedScopes: [scope.toLowerCase()] }, 403, "scope_not_requestable"],
    [harness({ extensions: [{ extendedAt: "x" }, { extendedAt: "y" }] }), {}, 409, "extension_limit_reached"],
  ];
  for (const [h, overrides, status, error] of cases) {
    const response = await extend(h, overrides);
    assert.equal(response.status, status, error);
    assert.equal(response.jsonBody.error, error);
    assert.equal(h.saved.length + h.calls.length, 0);
  }
});

test("returns the open extension instead of a second one", async () => {
  const open = { id: "e1", kind: "extension", status: "pending", requestExpiresAt: "2027-01-03T09:00:00.000Z", resource: scope };
  const h = harness({ extensions: [open] });
  const response = await extend(h);
  assert.equal(response.status, 200);
  assert.equal(response.jsonBody.existing, true);
  assert.equal(h.saved.length, 0);
});

test("400 on an invalid body and 404 on an invalid id, before any read", async () => {
  const h = harness();
  h.deps.get = async () => assert.fail("must not read");
  assert.equal((await extend(h, { body: { hours: "x" } })).status, 400);
  assert.equal((await extend(h, { params: { id: "nope" } })).status, 404);
});

test("two extensions submitted at once get the same id, the second returns the first", async () => {
  const { extensionId } = await import("../src/jit/extensions.js");
  const stored = new Map();
  const h = harness();
  h.deps.save = async (doc) => {
    if (stored.has(doc.id)) throw Object.assign(new Error("conflict"), { code: 409 });
    stored.set(doc.id, doc);
    return { request: doc, etag: "ext-1" };
  };
  const readOriginal = h.deps.get;
  h.deps.get = async (docId, pk) => (stored.has(docId) ? { request: stored.get(docId), etag: "ext-1" } : readOriginal(docId, pk));

  const [first, second] = await Promise.all([extend(h, { body: { ...body, hours: 2 } }), extend(h, { body: { ...body, hours: 2 } })]);

  assert.equal(stored.size, 1);
  assert.deepEqual([first.status, second.status].sort(), [200, 201]);
  assert.equal(first.jsonBody.id, second.jsonBody.id);
  assert.equal(first.jsonBody.id, extensionId(id, 1));
});

test("two automatic extensions at once: only one reaches Azure", async () => {
  const stored = new Map();
  const h = harness();
  h.deps.save = async (doc) => {
    if (stored.has(doc.id)) throw Object.assign(new Error("conflict"), { code: 409 });
    stored.set(doc.id, doc);
    return { request: doc, etag: "ext-1" };
  };
  const readOriginal = h.deps.get;
  h.deps.get = async (docId, pk) => (stored.has(docId) ? { request: stored.get(docId), etag: "ext-1" } : readOriginal(docId, pk));

  const responses = await Promise.all([extend(h), extend(h)]);

  assert.equal(h.calls.length, 1);
  assert.deepEqual(responses.map((r) => r.jsonBody.existing).sort(), [false, true]);
});

test("a pending extension is queued for notification, an automatic one is not", async () => {
  const published = [];
  const pending = harness();
  pending.deps.publish = async (request) => published.push(request.status);
  await extend(pending, { body: { ...body, hours: 2 } });

  const automatic = harness();
  automatic.deps.publish = async (request) => published.push(request.status);
  await extend(automatic);

  assert.deepEqual(published, ["pending"]);
  assert.equal(pending.writes.at(-1).doc.isNotificationSent, true);
});
