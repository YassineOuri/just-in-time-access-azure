import { listExtensions, listRequestsByRequester } from "../azure/requestStore.js";
import { isContinuationToken } from "../http/validate.js";
import { STATUS, isExtension, publicRequest } from "./accessRequest.js";
import { extensionAllowance } from "./extensions.js";

export const PAGE_SIZE = 20;

const isExtendable = (request) => request.status === STATUS.ACTIVE && !isExtension(request);

export async function listMyRequests({
  claims,
  continuationToken,
  context,
  list = listRequestsByRequester,
  listExtensionsOf = listExtensions,
  now = () => new Date(),
}) {
  if (!isContinuationToken(continuationToken)) {
    return { status: 400, jsonBody: { error: "invalid_continuation_token" } };
  }

  try {
    const page = await list(claims.oid, { pageSize: PAGE_SIZE, continuationToken: continuationToken ?? undefined });
    const at = now();
    const items = await Promise.all(
      page.items.map(async (request) => {
        const item = publicRequest(request, at);
        if (!isExtendable(request)) return item;
        const extensions = await listExtensionsOf(claims.oid, request.id);
        return { ...item, extension: extensionAllowance({ original: request, extensions, now: at }) };
      })
    );
    return {
      jsonBody: {
        items,
        continuationToken: page.continuationToken,
      },
    };
  } catch (e) {
    if (e.code === 400) return { status: 400, jsonBody: { error: "invalid_continuation_token" } };
    context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "request_store_unavailable" } };
  }
}
