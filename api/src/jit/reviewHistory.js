import { listReviewedBy } from "../azure/requestStore.js";
import { isContinuationToken } from "../http/validate.js";
import { reviewerView } from "./accessRequest.js";

export const HISTORY_PAGE_SIZE = 20;
export const HISTORY_FILTERS = ["all", "approved", "rejected"];

export async function listReviewHistory({ claims, filter, continuationToken, context, list = listReviewedBy, now = () => new Date() }) {
  const outcome = filter ?? "all";
  if (!HISTORY_FILTERS.includes(outcome)) return { status: 400, jsonBody: { error: "invalid_filter" } };
  if (!isContinuationToken(continuationToken)) return { status: 400, jsonBody: { error: "invalid_continuation_token" } };

  const at = now();
  try {
    const page = await list(claims.oid, { outcome, pageSize: HISTORY_PAGE_SIZE, continuationToken: continuationToken ?? undefined });
    return { jsonBody: { items: page.items.map((request) => reviewerView(request, at)), continuationToken: page.continuationToken } };
  } catch (e) {
    if (e.code === 400) return { status: 400, jsonBody: { error: "invalid_continuation_token" } };
    context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "request_store_unavailable" } };
  }
}
