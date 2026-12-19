import { test } from "node:test";
import assert from "node:assert/strict";
import { authorized } from "../src/auth/authorized.js";

const context = { warn: () => {} };
const ok = async (request, context, claims) => ({ status: 200, jsonBody: { oid: claims.oid } });
const verifyAs = (claims) => async () => claims;
const rejectToken = async () => {
  throw new Error("bad token");
};

test("401 when the token is invalid", async () => {
  const response = await authorized(ok, { verify: rejectToken })({}, context);
  assert.equal(response.status, 401);
});

test("200 without role requirement for any valid token", async () => {
  const response = await authorized(ok, { verify: verifyAs({ oid: "u1" }) })({}, context);
  assert.equal(response.status, 200);
});

test("403 when the required role is missing", async () => {
  const handler = authorized(ok, { role: "JIT.Requester", verify: verifyAs({ oid: "u1", roles: ["Other"] }) });
  assert.equal((await handler({}, context)).status, 403);
});

test("403 when the token has no roles claim", async () => {
  const handler = authorized(ok, { role: "JIT.Requester", verify: verifyAs({ oid: "u1" }) });
  assert.equal((await handler({}, context)).status, 403);
});

test("calls the handler with claims when the role is present", async () => {
  const handler = authorized(ok, { role: "JIT.Requester", verify: verifyAs({ oid: "u1", roles: ["JIT.Requester"] }) });
  const response = await handler({}, context);
  assert.deepEqual(response, { status: 200, jsonBody: { oid: "u1" } });
});
