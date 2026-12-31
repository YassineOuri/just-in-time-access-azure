import { findPendingRequests, saveRequest } from "../azure/requestStore.js";
import { isSameRequest, newAccessRequest } from "./accessRequest.js";
import { isProtectedScope, loadProtectedScopes, misconfigured, scopeNotRequestable } from "./protectedScopes.js";
import { validateRequest } from "./validateRequest.js";

const toResponse = (request, existing) => ({
  id: request.id,
  resource: request.resource,
  roleName: request.roleName,
  hours: request.hours,
  status: request.status,
  createdAt: request.createdAt,
  requestExpiresAt: request.requestExpiresAt,
  existing,
});

export async function handleAccessRequest({
  body,
  claims,
  context,
  findPending = findPendingRequests,
  save = saveRequest,
  now = () => new Date(),
  protectedScopes = loadProtectedScopes(),
}) {
  if (!protectedScopes) return misconfigured(context);

  const { errors, value } = validateRequest(body);
  if (errors) return { status: 400, jsonBody: { error: "invalid_request", fields: errors } };

  if (isProtectedScope(value.scope, protectedScopes)) {
    context.warn(`Request on protected scope refused: ${value.scope} by ${claims.oid}`);
    return scopeNotRequestable;
  }

  const requestedAt = now();
  const request = newAccessRequest({ subscriptionId: body.subscriptionId, value, requesterId: claims.oid, now: requestedAt });

  try {
    const existing = (await findPending(claims.oid)).find(
      (pending) => isSameRequest(pending, request) && new Date(pending.requestExpiresAt) > requestedAt
    );
    if (existing) return { status: 200, jsonBody: toResponse(existing, true) };

    await save(request);
  } catch (e) {
    context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "request_store_unavailable" } };
  }

  context.info(`JIT requested ${request.roleName} on ${request.resource} by ${request.requesterId} (request ${request.id}): ${request.justification}`);
  return { status: 201, jsonBody: toResponse(request, false) };
}
