import { test } from "node:test";
import assert from "node:assert/strict";
import { findExistingAccess } from "../src/jit/existingAccess.js";

const sub = "/subscriptions/0b1f6471-1bf0-4dda-aec3-cb9272f09590";
const scope = `${sub}/resourceGroups/rg-dev`;
const reader = "acdd72a7-3385-48ef-bd42-f606fba81ae7";
const contributor = "b24988ac-6180-42a0-ab88-20f7382dd24c";
const me = "user-oid";
const role = (id) => `${sub}/providers/Microsoft.Authorization/roleDefinitions/${id}`;
const assignment = (overrides) => ({
  name: "a1",
  scope,
  principalId: me,
  roleDefinitionId: role(reader),
  description: null,
  ...overrides,
});
const find = (assignments) => findExistingAccess(assignments, { scope, roleId: reader, principalId: me });

test("null when nothing covers the requested role", () => {
  assert.equal(find([]), null);
  assert.equal(find([assignment({ roleDefinitionId: role(contributor) })]), null);
});

test("a role assigned below the requested scope does not cover it", () => {
  assert.equal(find([assignment({ scope: `${scope}/providers/Microsoft.Web/sites/app1` })]), null);
  assert.equal(find([assignment({ scope: `${scope}-2` })]), null);
});

test("direct permanent assignment on the exact scope", () => {
  assert.deepEqual(find([assignment({ scope: scope.toUpperCase() })]), {
    source: "direct",
    scope: scope.toUpperCase(),
    expiresAt: null,
    requestId: null,
  });
});

test("one of our JIT grants exposes its expiry and request id", () => {
  const access = find([assignment({ name: "req-1", description: "jit:v1;expiresAt=2027-01-02T12:00:00.000Z;requestedBy=user-oid" })]);
  assert.equal(access.source, "jit");
  assert.equal(access.expiresAt, "2027-01-02T12:00:00.000Z");
  assert.equal(access.requestId, "req-1");
});

test("inherited from the subscription, the root or a management group", () => {
  for (const parent of [sub, "/", "/providers/Microsoft.Management/managementGroups/dev"]) {
    assert.equal(find([assignment({ scope: parent })]).source, "inherited");
  }
});

test("held through a group", () => {
  const access = find([assignment({ principalId: "group-oid", description: "jit:v1;expiresAt=2027-01-02T12:00:00.000Z" })]);
  assert.equal(access.source, "group");
  assert.equal(access.expiresAt, null);
  assert.equal(access.requestId, null);
});

test("a permanent source wins over a JIT grant", () => {
  const jit = assignment({ name: "req-1", description: "jit:v1;expiresAt=2027-01-02T12:00:00.000Z" });
  assert.equal(find([jit, assignment({ scope: sub })]).source, "inherited");
});

test("role ids compare case-insensitively", () => {
  assert.equal(find([assignment({ roleDefinitionId: role(reader.toUpperCase()) })]).source, "direct");
});
