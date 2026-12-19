import { test } from "node:test";
import assert from "node:assert/strict";
import { armResponse } from "../src/http/armResponse.js";

const context = { warn: () => {}, error: () => {} };
const failWith = (statusCode) => async () => {
  throw Object.assign(new Error("arm"), { statusCode });
};

test("returns the loaded data", async () => {
  assert.deepEqual(await armResponse(context, async () => [1]), { jsonBody: [1] });
});

test("hides 403 and 404 from Azure as 404", async () => {
  assert.equal((await armResponse(context, failWith(403))).status, 404);
  assert.equal((await armResponse(context, failWith(404))).status, 404);
});

test("maps other Azure failures to 502", async () => {
  assert.equal((await armResponse(context, failWith(500))).status, 502);
  assert.equal((await armResponse(context, failWith(undefined))).status, 502);
});
