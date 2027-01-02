import { findPendingRequests, replaceRequest, saveRequest } from "../azure/requestStore.js";
import { listAssignmentsCovering } from "../azure/roleAssignments.js";
import { publishPendingRequest } from "../azure/serviceBus.js";
import { isSameRequest, newAccessRequest, publicRequest } from "./accessRequest.js";
import { findExistingAccess } from "./existingAccess.js";
import { queueNotification } from "./notifications.js";
import { isProtectedScope, loadProtectedScopes, misconfigured, scopeNotRequestable } from "./protectedScopes.js";
import { validateRequest } from "./validateRequest.js";


export async function handleAccessRequest({
  body,
  claims,
  context,
  findPending = findPendingRequests,
  save = saveRequest,
  listCovering = listAssignmentsCovering,
  publish = publishPendingRequest,
  replace = replaceRequest,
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
  const request = newAccessRequest({
    subscriptionId: body.subscriptionId,
    value,
    requesterId: claims.oid,
    requesterName: claims.name,
    now: requestedAt,
  });

  try {
    const existing = (await findPending(claims.oid)).find(
      (pending) => isSameRequest(pending, request) && new Date(pending.requestExpiresAt) > requestedAt
    );
    if (existing) return { status: 200, jsonBody: { ...publicRequest(existing, requestedAt), existing: true } };
  } catch (e) {
    context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "request_store_unavailable" } };
  }

  let access;
  try {
    const assignments = await listCovering({ subscriptionId: request.subscriptionId, scope: request.resource, principalId: claims.oid });
    access = findExistingAccess(assignments, { scope: request.resource, roleId: request.roleId, principalId: claims.oid });
  } catch (e) {
    context.error(`Existing access check failed for ${claims.oid} on ${request.resource} (${e.statusCode ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "assignment_check_failed" } };
  }
  if (access) {
    context.info(`JIT request refused, ${claims.oid} already holds ${request.roleName} on ${request.resource} (${access.source} at ${access.scope})`);
    return { status: 409, jsonBody: { error: "already_assigned", ...access } };
  }

  let etag;
  try {
    ({ etag } = (await save(request)) ?? {});
  } catch (e) {
    context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "request_store_unavailable" } };
  }

  context.info(`JIT requested ${request.roleName} on ${request.resource} by ${request.requesterId} (request ${request.id}): ${request.justification}`);
  await queueNotification({ request, etag, publish, replace, context });
  return { status: 201, jsonBody: { ...publicRequest(request, requestedAt), existing: false } };
}
