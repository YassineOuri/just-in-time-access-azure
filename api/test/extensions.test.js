import { test } from "node:test";
import assert from "node:assert/strict";
import { extensionEnd, parseExtensionBody, planExtension } from "../src/jit/extensions.js";

const now = new Date("2027-01-02T10:00:00Z");
const original = { accessExpiresAt: "2027-01-02T10:20:00.000Z" };
const applied = (overrides) => ({ status: "active", extendedAt: "2027-01-02T09:00:00.000Z", isAutomatic: false, ...overrides });

test("the new end starts from the current end, or from now once access has ended", () => {
  assert.equal(extensionEnd("2027-01-02T10:20:00.000Z", 2, now), "2027-01-02T12:20:00.000Z");
  assert.equal(extensionEnd("2027-01-02T09:00:00.000Z", 2, now), "2027-01-02T12:00:00.000Z");
  assert.equal(extensionEnd(null, 1, now), "2027-01-02T11:00:00.000Z");
});

test("body accepts only hours and a justification", () => {
  assert.deepEqual(parseExtensionBody({ hours: "2", justification: "  Migration still running  " }), {
    value: { hours: 2, justification: "Migration still running" },
  });
  assert.deepEqual(parseExtensionBody({ hours: 0, justification: "short", extra: 1 }).errors, ["extra", "hours", "justification"]);
  assert.deepEqual(parseExtensionBody(null).errors, ["body"]);
});

test("one hour or less, first automatic one, access still running: automatic", () => {
  assert.deepEqual(planExtension({ original, extensions: [], hours: 1, now }), { automatic: true });
});

test("longer than one hour needs approval", () => {
  assert.deepEqual(planExtension({ original, extensions: [], hours: 2, now }), { automatic: false });
});

test("only one automatic extension per grant", () => {
  assert.deepEqual(planExtension({ original, extensions: [applied({ isAutomatic: true })], hours: 1, now }), { automatic: false });
});

test("never automatic once access has ended", () => {
  const ended = { accessExpiresAt: "2027-01-02T09:59:00.000Z" };
  assert.deepEqual(planExtension({ original: ended, extensions: [], hours: 1, now }), { automatic: false });
});

test("two applied extensions is the limit, rejected and unreviewed ones do not count", () => {
  assert.deepEqual(planExtension({ original, extensions: [applied(), applied()], hours: 1, now }), { limitReached: true });
  const notApplied = [
    { status: "rejected", extendedAt: null },
    { status: "pending", extendedAt: null, requestExpiresAt: "2027-01-02T09:00:00.000Z" },
  ];
  assert.deepEqual(planExtension({ original, extensions: [applied(), ...notApplied], hours: 2, now }), { automatic: false });
});

test("an open extension is returned instead of a second one", () => {
  const open = { id: "e1", status: "pending", requestExpiresAt: "2027-01-03T09:00:00.000Z" };
  assert.equal(planExtension({ original, extensions: [open], hours: 1, now }).open, open);
  assert.equal(planExtension({ original, extensions: [{ id: "e2", status: "approving" }], hours: 1, now }).open.id, "e2");
});

test("allowance mirrors the rules used on submission", async () => {
  const { extensionAllowance } = await import("../src/jit/extensions.js");
  const grant = { roleId: "acdd72a7-3385-48ef-bd42-f606fba81ae7", accessExpiresAt: "2027-01-02T10:20:00.000Z" };
  assert.deepEqual(extensionAllowance({ original: grant, extensions: [], now }), {
    left: 2,
    open: false,
    automaticAvailable: true,
    automaticMaxHours: 1,
    maxHours: 8,
  });
  const full = extensionAllowance({ original: grant, extensions: [applied(), applied()], now });
  assert.equal(full.left, 0);
  assert.equal(full.automaticAvailable, false);
  const waiting = extensionAllowance({ original: grant, extensions: [{ status: "pending", requestExpiresAt: "2027-01-03T00:00:00.000Z" }], now });
  assert.equal(waiting.open, true);
});

test("extension ids are GUIDs derived from the grant and the sequence number", async () => {
  const { extensionId } = await import("../src/jit/extensions.js");
  const grant = "cccccccc-0000-4000-8000-000000000003";
  assert.equal(extensionId(grant, 1), extensionId(grant, 1));
  assert.notEqual(extensionId(grant, 1), extensionId(grant, 2));
  assert.notEqual(extensionId(grant, 1), extensionId("dddddddd-0000-4000-8000-000000000003", 1));
  assert.match(extensionId(grant, 1), /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
