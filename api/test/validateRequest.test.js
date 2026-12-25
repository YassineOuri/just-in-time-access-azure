import { test } from "node:test";
import assert from "node:assert/strict";
import { validateRequest } from "../src/jit/validateRequest.js";

const sub = "0b1f6471-1bf0-4dda-aec3-cb9272f09590";
const reader = "acdd72a7-3385-48ef-bd42-f606fba81ae7";
const contributor = "b24988ac-6180-42a0-ab88-20f7382dd24c";
const owner = "8e3af657-a8ff-443c-a75c-2fe8c4bcb635";
const rgScope = `/subscriptions/${sub}/resourceGroups/rg-dev`;

const valid = (overrides = {}) => ({
  subscriptionId: sub,
  resourceGroup: "rg-dev",
  roleId: reader,
  hours: 2,
  justification: "Investigate incident #123",
  ...overrides,
});

const errorsOf = (body) => validateRequest(body).errors ?? [];

test("accepts a resource group request and builds the scope", () => {
  const { value } = validateRequest(valid());
  assert.equal(value.scope, rgScope);
  assert.equal(value.role.name, "Reader");
  assert.equal(value.hours, 2);
});

test("accepts a resource inside the resource group as scope", () => {
  const resourceId = `${rgScope}/providers/Microsoft.Web/sites/app1`;
  assert.equal(validateRequest(valid({ resourceId })).value.scope, resourceId);
});

test("rejects a role outside the allow-list (Owner)", () => {
  assert.deepEqual(errorsOf(valid({ roleId: owner })), ["roleId"]);
});

test("accepts hours as number or digit string, rejects the rest", () => {
  assert.equal(validateRequest(valid({ hours: "4" })).value.hours, 4);
  for (const hours of [4.5, "4.5", 0, -1, "", " 4", "4e0", "0x4", true, null, undefined, [4]]) {
    assert.deepEqual(errorsOf(valid({ hours })), ["hours"], String(hours));
  }
});

test("rejects hours above the role maximum", () => {
  assert.deepEqual(errorsOf(valid({ roleId: contributor, hours: 5 })), ["hours"]);
  assert.equal(validateRequest(valid({ roleId: reader, hours: 8 })).value.hours, 8);
});

test("trims the justification and requires 10 to 500 characters", () => {
  assert.equal(validateRequest(valid({ justification: "  Fix bug #42 now  " })).value.justification, "Fix bug #42 now");
  for (const justification of ["          ", "short", "x".repeat(501), 42, undefined]) {
    assert.deepEqual(errorsOf(valid({ justification })), ["justification"], String(justification));
  }
});

test("rejects a resource outside the selected resource group", () => {
  const other = `/subscriptions/${sub}/resourceGroups/rg-prod/providers/Microsoft.Web/sites/app1`;
  assert.deepEqual(errorsOf(valid({ resourceId: other })), ["resourceId"]);
});

test("rejects path tricks in the resource id", () => {
  for (const resourceId of [
    `${rgScope}/providers/../../rg-prod`,
    `${rgScope}/providers/Microsoft.Web/sites/`,
    `${rgScope}/providers/Microsoft.Web`,
    `${rgScope}/providers/Microsoft.Web/sites/app1/./x/y`,
  ]) {
    assert.deepEqual(errorsOf(valid({ resourceId })), ["resourceId"], resourceId);
  }
});

test("rejects unknown fields such as a principal id", () => {
  assert.deepEqual(errorsOf(valid({ principalId: "someone-else" })), ["principalId"]);
});

test("rejects a body that is not an object", () => {
  for (const body of [null, "text", 42, [valid()]]) assert.deepEqual(errorsOf(body), ["body"]);
});
