import { getRequest, listPendingForReviewer, replaceRequest } from "../azure/requestStore.js";
import { createJitAssignment } from "../azure/roleAssignments.js";
import { isContinuationToken, isGuid } from "../http/validate.js";
import { isExtension, publicRequest, reviewerView } from "./accessRequest.js";
import { applyExtension } from "./extendAccess.js";
import { extensionEnd } from "./extensions.js";
import { loadProtectedScopes, misconfigured } from "./protectedScopes.js";
import {
  ALREADY_ASSIGNED_REASON,
  AUTO_REJECTION_REASONS,
  completeApproval,
  grantRefusal,
  parseRejectionReason,
  reject,
  reviewRefusal,
  rollbackApproval,
  startApproval,
} from "./review.js";

export const REVIEW_PAGE_SIZE = 20;
const ORIGINAL_MISSING_REASON = "The access to extend no longer exists.";

const storeUnavailable = (context, e) => {
  context.error(`Request store failed (${e.code ?? "no status"}): ${e.message}`);
  return { status: 502, jsonBody: { error: "request_store_unavailable" } };
};

export async function listForReview({ claims, continuationToken, context, list = listPendingForReviewer, now = () => new Date() }) {
  if (!isContinuationToken(continuationToken)) return { status: 400, jsonBody: { error: "invalid_continuation_token" } };

  const at = now();
  try {
    const page = await list(claims.oid, at, { pageSize: REVIEW_PAGE_SIZE, continuationToken: continuationToken ?? undefined });
    return { jsonBody: { items: page.items.map((request) => reviewerView(request, at)), continuationToken: page.continuationToken } };
  } catch (e) {
    if (e.code === 400) return { status: 400, jsonBody: { error: "invalid_continuation_token" } };
    return storeUnavailable(context, e);
  }
}

export async function rejectRequest({ claims, params, body, context, get = getRequest, replace = replaceRequest, now = () => new Date() }) {
  const { requesterId, id } = params;
  if (!isGuid(requesterId) || !isGuid(id)) return { status: 404, jsonBody: { error: "not_found" } };

  const { reason, error } = parseRejectionReason(body?.reason);
  if (error) return { status: 400, jsonBody: { error: "invalid_request", fields: [error] } };

  const at = now();
  try {
    const found = await get(id, requesterId);
    const refusal = reviewRefusal({ request: found?.request, reviewerId: claims.oid, now: at });
    if (refusal) return refusal;

    const rejected = reject(found.request, { id: claims.oid, name: claims.name }, reason, at);
    await replace(rejected, found.etag);
    context.info(`JIT rejected request ${id} of ${requesterId} by ${claims.oid}${reason ? `: ${reason}` : ""}`);
    return { jsonBody: publicRequest(rejected, at) };
  } catch (e) {
    if (e.code === 412) return { status: 409, jsonBody: { error: "already_reviewed" } };
    return storeUnavailable(context, e);
  }
}

const isAlreadyAssigned = (e) => e.statusCode === 409 && e.code === "RoleAssignmentExists";

export async function approveRequest({
  claims,
  params,
  context,
  get = getRequest,
  replace = replaceRequest,
  create = createJitAssignment,
  now = () => new Date(),
  protectedScopes = loadProtectedScopes(),
}) {
  if (!protectedScopes) return misconfigured(context);
  const { requesterId, id } = params;
  if (!isGuid(requesterId) || !isGuid(id)) return { status: 404, jsonBody: { error: "not_found" } };

  const at = now();
  const reviewer = { id: claims.oid, name: claims.name };
  let found;
  let original;
  let approving;
  let etag;

  try {
    found = await get(id, requesterId);
    const refusal = reviewRefusal({ request: found?.request, reviewerId: claims.oid, now: at });
    if (refusal) return refusal;

    const blocked = grantRefusal({ request: found.request, protectedScopes });
    if (blocked) {
      const rejected = reject(found.request, reviewer, AUTO_REJECTION_REASONS[blocked.jsonBody.error], at);
      await replace(rejected, found.etag);
      context.warn(`JIT auto-rejected request ${id} on approval (${blocked.jsonBody.error})`);
      return { jsonBody: { ...publicRequest(rejected, at), outcome: "rejected" } };
    }

    approving = startApproval(found.request, reviewer, at);
    if (isExtension(found.request)) {
      original = await get(found.request.extendsRequestId, requesterId);
      if (!original) {
        const rejected = reject(found.request, reviewer, ORIGINAL_MISSING_REASON, at);
        await replace(rejected, found.etag);
        return { jsonBody: { ...publicRequest(rejected, at), outcome: "rejected" } };
      }
      approving.accessExpiresAt = extensionEnd(original.request.accessExpiresAt, approving.hours, at);
    }
    ({ etag } = await replace(approving, found.etag));
  } catch (e) {
    if (e.code === 412) return { status: 409, jsonBody: { error: "already_reviewed" } };
    return storeUnavailable(context, e);
  }

  if (original) {
    const result = await applyExtension({ extension: approving, etag, original, create, replace, context, at });
    if (result.failed) return { status: 502, jsonBody: { error: "assignment_failed" } };
    return { jsonBody: { ...publicRequest(result.request, at), outcome: result.outcome === "extended" ? "approved" : result.outcome } };
  }

  const active = completeApproval(approving, null, at);
  let assignment;
  try {
    assignment = await create({
      subscriptionId: approving.subscriptionId,
      scope: approving.resource,
      roleId: approving.roleId,
      principalId: approving.requesterId,
      expiresAt: new Date(active.accessExpiresAt),
      name: approving.id,
    });
  } catch (e) {
    if (isAlreadyAssigned(e)) {
      const rejected = reject(found.request, reviewer, ALREADY_ASSIGNED_REASON, at);
      await replace(rejected, etag).catch((err) => context.error(`Request ${id} stuck in approving: ${err.message}`));
      context.warn(`JIT auto-rejected request ${id}: requester already holds the role`);
      return { jsonBody: { ...publicRequest(rejected, at), outcome: "rejected" } };
    }
    context.error(`Role assignment failed for request ${id} (${e.statusCode ?? "no status"}): ${e.message}`);
    await replace(rollbackApproval(approving), etag).catch((err) =>
      context.error(`Rollback of request ${id} failed, left in approving: ${err.message}`)
    );
    return { status: 502, jsonBody: { error: "assignment_failed" } };
  }

  const granted = { ...active, assignmentId: assignment.id };
  try {
    await replace(granted, etag);
  } catch (e) {
    context.error(`Role granted but request ${id} left in approving: ${e.message}`);
  }
  context.info(
    `JIT approved request ${id}: ${granted.roleName} on ${granted.resource} for ${requesterId} until ${granted.accessExpiresAt}, by ${claims.oid}`
  );
  return { jsonBody: { ...publicRequest(granted, at), outcome: "approved" } };
}
