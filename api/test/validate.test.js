import { test } from "node:test";
import assert from "node:assert/strict";
import { isResourceGroupName, isSubscriptionId } from "../src/http/validate.js";

test("subscription id must be a GUID", () => {
  assert.equal(isSubscriptionId("0b1f6471-1bf0-4dda-aec3-cb9272f09590"), true);
  assert.equal(isSubscriptionId("../../providers"), false);
  assert.equal(isSubscriptionId(undefined), false);
});

test("resource group names follow Azure rules", () => {
  for (const name of ["rg-dev", "RG_prod.eu", "rg(1)", "a"]) assert.equal(isResourceGroupName(name), true, name);
  for (const name of ["", "ends.", "has space", "a/b", "x".repeat(91), "../secret"]) {
    assert.equal(isResourceGroupName(name), false, name);
  }
});
