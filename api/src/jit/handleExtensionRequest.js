import { getRequest, listExtensions, replaceRequest, saveRequest } from "../azure/requestStore.js";
import { createJitAssignment } from "../azure/roleAssignments.js";
import { publishPendingRequest } from "../azure/serviceBus.js";
import { isGuid } from "../http/validate.js";
import { STATUS, isExtension, newExtensionRequest, publicRequest } from "./accessRequest.js";
import { applyExtension } from "./extendAccess.js";
import { AUTOMATIC_REVIEWER, extensionEnd, extensionId, parseExtensionBody, planExtension } from "./extensions.js";
import { queueNotification } from "./notifications.js";
import { loadProtectedScopes, misconfigured } from "./protectedScopes.js";
import { grantRefusal, startApproval } from "./review.js";

const storeUnavailable = (context, e) => {
  context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
  return { status: 502, jsonBody: { error: "request_store_unavailable" } };
};

export async function handleExtensionRequest({
  params,
  body,
  claims,
  context,
  get = getRequest,
  list = listExtensions,
  save = saveRequest,
  replace = replaceRequest,
  create = createJitAssignment,
  publish = publishPendingRequest,
  now = () => new Date(),
  protectedScopes = loadProtectedScopes(),
}) {
  if (!protectedScopes) return misconfigured(context);
  if (!isGuid(params.id)) return { status: 404, jsonBody: { error: "not_found" } };

  const { errors, value } = parseExtensionBody(body);
  if (errors) return { status: 400, jsonBody: { error: "invalid_request", fields: errors } };

  const at = now();
  let original;
  let plan;
  let sequence;
  try {
    original = await get(params.id, claims.oid);
    if (!original || isExtension(original.request)) return { status: 404, jsonBody: { error: "not_found" } };
    if (original.request.status !== STATUS.ACTIVE) return { status: 409, jsonBody: { error: "grant_not_active" } };

    const refusal = grantRefusal({ request: { ...original.request, hours: value.hours }, protectedScopes });
    if (refusal) return refusal;

    const extensions = await list(claims.oid, params.id);
    sequence = extensions.length + 1;
    plan = planExtension({ original: original.request, extensions, hours: value.hours, now: at });
    if (plan.open) return { status: 200, jsonBody: { ...publicRequest(plan.open, at), existing: true, outcome: "pending" } };
    if (plan.limitReached) return { status: 409, jsonBody: { error: "extension_limit_reached" } };
  } catch (e) {
    return storeUnavailable(context, e);
  }

  const extension = newExtensionRequest({
    original: original.request,
    ...value,
    requesterName: claims.name,
    now: at,
    id: extensionId(params.id, sequence),
  });
  const concurrent = async () => {
    const winner = await get(extension.id, claims.oid);
    context.warn(`Concurrent extension of request ${params.id} refused, ${extension.id} already exists`);
    return { status: 200, jsonBody: { ...publicRequest(winner.request, at), existing: true, outcome: "pending" } };
  };

  if (!plan.automatic) {
    let etag;
    try {
      ({ etag } = await save(extension));
    } catch (e) {
      if (e.code === 409) return concurrent().catch((err) => storeUnavailable(context, err));
      return storeUnavailable(context, e);
    }
    context.info(`JIT extension requested for request ${params.id} by ${claims.oid} (extension ${extension.id}): ${extension.justification}`);
    await queueNotification({ request: extension, etag, publish, replace, context });
    return { status: 201, jsonBody: { ...publicRequest(extension, at), existing: false, outcome: "pending" } };
  }

  const approving = {
    ...startApproval(extension, AUTOMATIC_REVIEWER, at),
    isAutomatic: true,
    accessExpiresAt: extensionEnd(original.request.accessExpiresAt, value.hours, at),
  };
  let etag;
  try {
    ({ etag } = await save(approving));
  } catch (e) {
    if (e.code === 409) return concurrent().catch((err) => storeUnavailable(context, err));
    return storeUnavailable(context, e);
  }

  const result = await applyExtension({ extension: approving, etag, original, create, replace, context, at });
  const outcome = result.failed ? "pending" : result.outcome;
  return { status: 201, jsonBody: { ...publicRequest(result.request, at), existing: false, outcome } };
}
