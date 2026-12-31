import { test } from "node:test";
import assert from "node:assert/strict";
import { isProtectedScope, parseProtectedScopes, withoutProtected } from "../src/jit/protectedScopes.js";

const sub = "0b1f6471-1bf0-4dda-aec3-cb9272f09590";
const appRg = `/subscriptions/${sub}/resourceGroups/just-in-time-access-rg`;
const protectedScopes = parseProtectedScopes(appRg);

test("parses a comma-separated setting, trims, drops empty entries and trailing slashes", () => {
  assert.deepEqual(parseProtectedScopes(` ${appRg}/ , ,/subscriptions/${sub}/resourceGroups/OTHER `), [
    appRg.toLowerCase(),
    `/subscriptions/${sub}/resourcegroups/other`,
  ]);
});

test("none means nothing is protected, on purpose", () => {
  assert.deepEqual(parseProtectedScopes("none"), []);
  assert.deepEqual(parseProtectedScopes(" NONE "), []);
});

test("missing, empty or malformed settings are misconfigured", () => {
  for (const setting of [undefined, "", " , ", "just-in-time-access-rg", `${appRg},none`, `/subscriptions/${sub}`]) {
    assert.equal(parseProtectedScopes(setting), null, `${setting}`);
  }
});

test("protects the resource group itself, whatever the case", () => {
  assert.equal(isProtectedScope(appRg, protectedScopes), true);
  assert.equal(isProtectedScope(appRg.toUpperCase(), protectedScopes), true);
});

test("protects every resource inside the resource group", () => {
  assert.equal(isProtectedScope(`${appRg}/providers/Microsoft.Web/sites/func-jit-api-youri`, protectedScopes), true);
  assert.equal(isProtectedScope(`${appRg}/providers/Microsoft.Storage/storageAccounts/stjityouri`, protectedScopes), true);
});

test("does not protect a resource group whose name only starts the same", () => {
  assert.equal(isProtectedScope(`${appRg}-dev`, protectedScopes), false);
  assert.equal(isProtectedScope(`/subscriptions/${sub}/resourceGroups/rg-dev`, protectedScopes), false);
});

test("protects nothing when no scope is configured", () => {
  assert.equal(isProtectedScope(appRg, []), false);
});

test("removes protected resource groups from a listing, whatever the case", () => {
  const groups = [
    { id: appRg.toUpperCase(), name: "JUST-IN-TIME-ACCESS-RG" },
    { id: `${appRg}-dev`, name: "just-in-time-access-rg-dev" },
    { id: `/subscriptions/${sub}/resourceGroups/rg-dev`, name: "rg-dev" },
  ];
  assert.deepEqual(
    withoutProtected(groups, protectedScopes).map((group) => group.name),
    ["just-in-time-access-rg-dev", "rg-dev"]
  );
});
