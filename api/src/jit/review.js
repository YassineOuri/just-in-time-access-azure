import { STATUS } from "./accessRequest.js";
import { findAssignableRole } from "./assignableRoles.js";
import { isProtectedScope } from "./protectedScopes.js";

const HOUR_MS = 60 * 60 * 1000;
export const REJECTION_REASON_MAX = 500;
export const ALREADY_ASSIGNED_REASON = "Already assigned: the requester already holds this role on this scope.";
export const AUTO_REJECTION_REASONS = {
  scope_not_requestable: "This resource group can no longer be requested.",
  role_not_allowed: "This role can no longer be requested.",
  duration_not_allowed: "The requested duration is now above this role's maximum. Submit a shorter request.",
};

const refuse = (status, error) => ({ status, jsonBody: { error } });

export function reviewRefusal({ request, reviewerId, now }) {
  if (!request) return refuse(404, "not_found");
  if (request.requesterId === reviewerId) return refuse(403, "self_review_forbidden");
  if (request.status !== STATUS.PENDING) return refuse(409, "already_reviewed");
  if (new Date(request.requestExpiresAt) <= now) return refuse(409, "request_expired");
  return null;
}

export function grantRefusal({ request, protectedScopes }) {
  if (isProtectedScope(request.resource, protectedScopes)) return refuse(403, "scope_not_requestable");
  const role = findAssignableRole(request.roleId);
  if (!role) return refuse(409, "role_not_allowed");
  if (request.hours > role.maxHours) return refuse(409, "duration_not_allowed");
  return null;
}

export function parseRejectionReason(value) {
  if (value === undefined || value === null) return { reason: null };
  if (typeof value !== "string") return { error: "reason" };
  const reason = value.trim();
  if (reason.length > REJECTION_REASON_MAX) return { error: "reason" };
  return { reason: reason || null };
}

const reviewed = (request, reviewer, now) => ({
  ...request,
  reviewerId: reviewer.id,
  reviewerName: reviewer.name ?? null,
  reviewedAt: now.toISOString(),
});

export function startApproval(request, reviewer, now) {
  return { ...reviewed(request, reviewer, now), status: STATUS.APPROVING };
}

export function completeApproval(request, assignmentId, now) {
  return {
    ...request,
    status: STATUS.ACTIVE,
    assignmentId,
    accessExpiresAt: new Date(now.getTime() + request.hours * HOUR_MS).toISOString(),
  };
}

export function rollbackApproval(request) {
  return {
    ...request,
    status: STATUS.PENDING,
    reviewerId: null,
    reviewerName: null,
    reviewedAt: null,
    ...(request.kind && { accessExpiresAt: null, isAutomatic: false }),
  };
}

export function reject(request, reviewer, reason, now) {
  return { ...reviewed(request, reviewer, now), status: STATUS.REJECTED, rejectionReason: reason };
}

export function expire(request) {
  return { ...request, status: STATUS.EXPIRED };
}
