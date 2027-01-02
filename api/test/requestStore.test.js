import { test } from "node:test";
import assert from "node:assert/strict";
import { nextPage } from "../src/azure/requestStore.js";

const iterator = (pages) => {
  let index = 0;
  return {
    fetchNext: async () => pages[index++],
    hasMoreResults: () => index < pages.length,
  };
};

test("an empty result without resources is an empty page", async () => {
  assert.deepEqual(await nextPage(iterator([{}])), { items: [], continuationToken: null });
});

test("skips empty pages while Cosmos still has results", async () => {
  const page = await nextPage(iterator([{ resources: [] }, {}, { resources: [{ id: "a" }], continuationToken: "next" }]));
  assert.deepEqual(page, { items: [{ id: "a" }], continuationToken: "next" });
});

test("gives up after ten empty pages and hands back the token", async () => {
  const empty = Array.from({ length: 12 }, (_, i) => ({ resources: [], continuationToken: `t${i}` }));
  assert.deepEqual(await nextPage(iterator(empty)), { items: [], continuationToken: "t9" });
});
