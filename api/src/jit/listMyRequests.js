import { listRequestsByRequester } from "../azure/requestStore.js";
import { publicRequest } from "./accessRequest.js";

export const PAGE_SIZE = 20;
const MAX_CONTINUATION_LENGTH = 4096;

export async function listMyRequests({ claims, continuationToken, context, list = listRequestsByRequester, now = () => new Date() }) {
  if (continuationToken !== null && (continuationToken === "" || continuationToken.length > MAX_CONTINUATION_LENGTH)) {
    return { status: 400, jsonBody: { error: "invalid_continuation_token" } };
  }

  try {
    const page = await list(claims.oid, { pageSize: PAGE_SIZE, continuationToken: continuationToken ?? undefined });
    const at = now();
    return {
      jsonBody: {
        items: page.items.map((request) => publicRequest(request, at)),
        continuationToken: page.continuationToken,
      },
    };
  } catch (e) {
    if (e.code === 400) return { status: 400, jsonBody: { error: "invalid_continuation_token" } };
    context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "request_store_unavailable" } };
  }
}
