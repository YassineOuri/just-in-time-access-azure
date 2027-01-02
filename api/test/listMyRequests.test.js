import { test } from "node:test";
import assert from "node:assert/strict";
import { listMyRequests } from "../src/jit/listMyRequests.js";

const context = { info: () => {}, warn: () => {}, error: () => {} };
const claims = { oid: "user-oid" };
const now = () => new Date("2026-12-31T10:00:00Z");
const stored = (overrides = {}) => ({
  id: "r1",
  requesterId: "user-oid",
  resource: "/subscriptions/s/resourceGroups/rg-dev",
  roleName: "Reader",
  hours: 2,
  status: "pending",
  justification: "Investigate incident #123",
  createdAt: "2026-12-31T09:00:00.000Z",
  requestExpiresAt: "2027-01-01T09:00:00.000Z",
  accessExpiresAt: null,
  _etag: "x",
  ...overrides,
});

test("lists the caller's own requests only, one page at a time", async () => {
  let received;
  const list = async (requesterId, options) => {
    received = { requesterId, options };
    return { items: [stored()], continuationToken: "next-page" };
  };

  const response = await listMyRequests({ claims, context, now, list, continuationToken: null });

  assert.equal(received.requesterId, "user-oid");
  assert.deepEqual(received.options, { pageSize: 20, continuationToken: undefined });
  assert.equal(response.jsonBody.items.length, 1);
  assert.equal(response.jsonBody.continuationToken, "next-page");
  assert.equal(response.jsonBody.items[0]._etag, undefined);
  assert.equal(response.jsonBody.items[0].justification, undefined);
});

test("passes the continuation token through", async () => {
  let received;
  const list = async (requesterId, options) => {
    received = options.continuationToken;
    return { items: [], continuationToken: null };
  };
  await listMyRequests({ claims, context, now, list, continuationToken: "page-2" });
  assert.equal(received, "page-2");
});

test("shows an unreviewed pending request past its 24 h as expired, without writing", async () => {
  const list = async () => ({ items: [stored({ requestExpiresAt: "2026-12-31T09:59:59.000Z" }), stored({ id: "r2" })], continuationToken: null });
  const { jsonBody } = await listMyRequests({ claims, context, now, list, continuationToken: null });
  assert.deepEqual(jsonBody.items.map((item) => item.status), ["expired", "pending"]);
});

test("400 on an empty, oversized or rejected continuation token", async () => {
  const list = async () => {
    throw Object.assign(new Error("bad token"), { code: 400 });
  };
  for (const continuationToken of ["", "x".repeat(4097), "garbage"]) {
    const response = await listMyRequests({ claims, context, now, list, continuationToken });
    assert.equal(response.status, 400);
  }
});

test("502 when the request store fails", async () => {
  const list = async () => {
    throw Object.assign(new Error("down"), { code: 503 });
  };
  const response = await listMyRequests({ claims, context, now, list, continuationToken: null });
  assert.deepEqual(response, { status: 502, jsonBody: { error: "request_store_unavailable" } });
});

test("active grants carry what is left to extend them, other requests do not", async () => {
  const active = stored({ id: "g1", status: "active", roleId: "acdd72a7-3385-48ef-bd42-f606fba81ae7", accessExpiresAt: "2026-12-31T11:00:00.000Z" });
  const extension = stored({ id: "e1", kind: "extension", extendsRequestId: "g1", status: "active", extendedAt: "x", isAutomatic: true });
  const asked = [];
  const response = await listMyRequests({
    claims,
    context,
    now,
    continuationToken: null,
    list: async () => ({ items: [active, extension, stored()], continuationToken: null }),
    listExtensionsOf: async (requesterId, id) => {
      asked.push(`${requesterId}/${id}`);
      return [extension];
    },
  });

  assert.deepEqual(asked, ["user-oid/g1"]);
  assert.deepEqual(response.jsonBody.items[0].extension, {
    left: 1,
    open: false,
    automaticAvailable: false,
    automaticMaxHours: 1,
    maxHours: 8,
  });
  assert.equal(response.jsonBody.items[1].extension, undefined);
  assert.equal(response.jsonBody.items[1].kind, "extension");
  assert.equal(response.jsonBody.items[2].extension, undefined);
});
