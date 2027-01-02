import { test } from "node:test";
import assert from "node:assert/strict";
import { handleAccessRequest } from "../src/jit/handleAccessRequest.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const claims = { oid: "user-oid" };
const now = () => new Date("2026-12-31T10:00:00Z");
const scope = "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/rg-dev";
const reader = "acdd72a7-3385-48ef-bd42-f606fba81ae7";
const body = {
  subscriptionId: "0b1f6471-1bf0-4dda-aec3-cb9272f09590",
  resourceGroup: "rg-dev",
  roleId: reader,
  hours: 2,
  justification: "Investigate incident #123",
};

function store(pending = []) {
  const saved = [];
  return {
    saved,
    findPending: async () => pending,
    save: async (request) => saved.push(request),
  };
}

const handle = (overrides = {}) => {
  const s = overrides.store ?? store();
  return handleAccessRequest({
    body,
    claims,
    context,
    now,
    protectedScopes: [],
    findPending: s.findPending,
    save: s.save,
    listCovering: async () => [],
    publish: async () => {},
    replace: async () => {},
    ...overrides,
  });
};

const pending = (overrides = {}) => ({
  id: "existing",
  requesterId: "user-oid",
  resource: scope,
  roleId: reader,
  roleName: "Reader",
  hours: 2,
  status: "pending",
  createdAt: "2026-12-31T09:00:00.000Z",
  requestExpiresAt: "2027-01-01T09:00:00.000Z",
  ...overrides,
});

test("stores a pending request for the token's user and grants nothing", async () => {
  const s = store();
  const response = await handle({ store: s });

  assert.equal(response.status, 201);
  assert.equal(s.saved.length, 1);
  assert.equal(s.saved[0].requesterId, "user-oid");
  assert.equal(s.saved[0].status, "pending");
  assert.equal(s.saved[0].resource, scope);
  assert.equal(response.jsonBody.status, "pending");
  assert.equal(response.jsonBody.requestExpiresAt, "2027-01-01T10:00:00.000Z");
  assert.equal(response.jsonBody.requesterId, undefined);
  assert.equal(response.jsonBody.existing, false);
});

test("returns the existing pending request instead of creating a duplicate", async () => {
  const s = store([pending({ resource: scope.toUpperCase() })]);
  const response = await handle({ store: s });

  assert.equal(response.status, 200);
  assert.equal(response.jsonBody.id, "existing");
  assert.equal(response.jsonBody.existing, true);
  assert.equal(s.saved.length, 0);
});

test("creates a new request when the identical pending one has expired", async () => {
  const s = store([pending({ requestExpiresAt: "2026-12-31T09:59:59.000Z" })]);
  const response = await handle({ store: s });

  assert.equal(response.status, 201);
  assert.equal(s.saved.length, 1);
});

test("creates a new request when the pending one is for another role or resource", async () => {
  const s = store([pending({ roleId: "b24988ac-6180-42a0-ab88-20f7382dd24c" }), pending({ resource: `${scope}-2` })]);
  assert.equal((await handle({ store: s })).status, 201);
});

test("400 without touching the store when the body is invalid", async () => {
  const s = store();
  const response = await handle({ store: s, body: { ...body, roleId: "8e3af657-a8ff-443c-a75c-2fe8c4bcb635" } });
  assert.equal(response.status, 400);
  assert.deepEqual(response.jsonBody.fields, ["roleId"]);
  assert.equal(s.saved.length, 0);
});

test("502 when the request store fails", async () => {
  const failing = { findPending: async () => [], save: async () => { throw Object.assign(new Error("cosmos"), { code: 503 }); } };
  assert.deepEqual(await handle({ store: failing }), { status: 502, jsonBody: { error: "request_store_unavailable" } });
});

test("403 without storing on a protected resource group or a resource inside it", async () => {
  const s = store();
  const protectedScopes = ["/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourcegroups/rg-dev"];
  const resourceId = `${scope.replace("rg-dev", "RG-DEV")}/providers/Microsoft.Web/sites/app1`;

  for (const request of [body, { ...body, resourceGroup: "RG-DEV", resourceId }]) {
    const response = await handle({ store: s, body: request, protectedScopes });
    assert.equal(response.status, 403);
    assert.equal(response.jsonBody.error, "scope_not_requestable");
  }
  assert.equal(s.saved.length, 0);
});

test("500 misconfigured without storing when protected scopes are not configured", async () => {
  const s = store();
  const response = await handle({ store: s, protectedScopes: null });
  assert.equal(response.status, 500);
  assert.equal(response.jsonBody.error, "misconfigured");
  assert.equal(s.saved.length, 0);
});

test("409 already_assigned without storing when Azure shows the role is already held", async () => {
  const s = store();
  const listCovering = async (args) => {
    assert.deepEqual(args, { subscriptionId: body.subscriptionId, scope, principalId: "user-oid" });
    return [
      {
        name: "req-1",
        scope,
        principalId: "user-oid",
        roleDefinitionId: `/subscriptions/x/providers/Microsoft.Authorization/roleDefinitions/${reader}`,
        description: "jit:v1;expiresAt=2026-12-31T12:00:00.000Z;requestedBy=user-oid",
      },
    ];
  };
  const response = await handle({ store: s, listCovering });

  assert.equal(response.status, 409);
  assert.deepEqual(response.jsonBody, {
    error: "already_assigned",
    source: "jit",
    scope,
    expiresAt: "2026-12-31T12:00:00.000Z",
    requestId: "req-1",
  });
  assert.equal(s.saved.length, 0);
});

test("502 assignment_check_failed without storing when Azure cannot be read", async () => {
  const s = store();
  const listCovering = async () => {
    throw Object.assign(new Error("throttled"), { statusCode: 429 });
  };
  assert.deepEqual(await handle({ store: s, listCovering }), { status: 502, jsonBody: { error: "assignment_check_failed" } });
  assert.equal(s.saved.length, 0);
});

test("an identical pending request is returned before Azure is asked", async () => {
  const s = store([pending()]);
  const listCovering = async () => assert.fail("Azure must not be called");
  assert.equal((await handle({ store: s, listCovering })).status, 200);
});

test("queues the notification after saving and records it with the saved ETag", async () => {
  const calls = [];
  const s = {
    findPending: async () => [],
    save: async (request) => {
      calls.push(`save:${request.id}`);
      return { request, etag: "etag-1" };
    },
  };
  const response = await handle({
    store: s,
    publish: async (request) => calls.push(`publish:${request.id}`),
    replace: async (doc, etag) => calls.push(`replace:${doc.isNotificationSent}@${etag}`),
  });

  const id = response.jsonBody.id;
  assert.deepEqual(calls, [`save:${id}`, `publish:${id}`, "replace:true@etag-1"]);
});

test("a failed notification does not fail the request", async () => {
  const s = store();
  const response = await handle({
    store: s,
    publish: async () => {
      throw new Error("Service Bus unreachable");
    },
  });
  assert.equal(response.status, 201);
  assert.equal(s.saved[0].isNotificationSent, false);
});
