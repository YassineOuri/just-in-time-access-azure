import { test } from "node:test";
import assert from "node:assert/strict";
import { handleAccessRequest } from "../src/jit/handleAccessRequest.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const claims = { oid: "user-oid" };
const now = () => new Date("2026-12-25T10:00:00Z");
const body = {
  subscriptionId: "0b1f6471-1bf0-4dda-aec3-cb9272f09590",
  resourceGroup: "rg-dev",
  roleId: "acdd72a7-3385-48ef-bd42-f606fba81ae7",
  hours: 2,
  justification: "Investigate incident #123",
};
const failWith = (statusCode) => async () => {
  throw Object.assign(new Error("arm"), { statusCode });
};

test("assigns the role to the token's user with the computed expiry", async () => {
  let received;
  const create = async (args) => {
    received = args;
    return { id: "assignment-id" };
  };

  const response = await handleAccessRequest({ body, claims, context, create, now, protectedScopes: [] });

  assert.equal(response.status, 201);
  assert.equal(received.principalId, "user-oid");
  assert.equal(received.scope, "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/rg-dev");
  assert.equal(response.jsonBody.expiresAt, "2026-12-25T12:00:00.000Z");
  assert.equal(response.jsonBody.roleName, "Reader");
});

test("400 without calling Azure when the body is invalid", async () => {
  let called = false;
  const create = async () => {
    called = true;
  };
  const response = await handleAccessRequest({ body: { ...body, roleId: "8e3af657-a8ff-443c-a75c-2fe8c4bcb635" }, claims, context, create, now, protectedScopes: [] });
  assert.equal(response.status, 400);
  assert.deepEqual(response.jsonBody.fields, ["roleId"]);
  assert.equal(called, false);
});

test("409 when the user already holds the role", async () => {
  const response = await handleAccessRequest({ body, claims, context, create: failWith(409), now, protectedScopes: [] });
  assert.deepEqual(response, { status: 409, jsonBody: { error: "already_assigned" } });
});

test("404 when the scope does not exist, 502 for other Azure errors", async () => {
  assert.equal((await handleAccessRequest({ body, claims, context, create: failWith(404), now, protectedScopes: [] })).status, 404);
  assert.equal((await handleAccessRequest({ body, claims, context, create: failWith(403), now, protectedScopes: [] })).status, 502);
});

test("403 without calling Azure on a protected resource group or a resource inside it", async () => {
  let called = false;
  const create = async () => {
    called = true;
  };
  const protectedScopes = ["/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourcegroups/rg-dev"];
  const resourceId = "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590/resourceGroups/RG-DEV/providers/Microsoft.Web/sites/app1";

  for (const request of [body, { ...body, resourceGroup: "RG-DEV", resourceId }]) {
    const response = await handleAccessRequest({ body: request, claims, context, create, now, protectedScopes });
    assert.equal(response.status, 403);
    assert.equal(response.jsonBody.error, "scope_not_requestable");
  }
  assert.equal(called, false);
});

test("500 misconfigured without calling Azure when protected scopes are not configured", async () => {
  let called = false;
  const create = async () => {
    called = true;
  };
  const response = await handleAccessRequest({ body, claims, context, create, now, protectedScopes: null });
  assert.equal(response.status, 500);
  assert.equal(response.jsonBody.error, "misconfigured");
  assert.equal(called, false);
});
