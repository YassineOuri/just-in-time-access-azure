import { randomUUID } from "node:crypto";

export const REQUEST_TTL_HOURS = 24;
export const STATUS = {
  PENDING: "pending",
  APPROVING: "approving",
  ACTIVE: "active",
  REJECTED: "rejected",
  EXPIRED: "expired",
};

const HOUR_MS = 60 * 60 * 1000;

export function newAccessRequest({ subscriptionId, value, requesterId, requesterName, now, id = randomUUID() }) {
  return {
    id,
    requesterId,
    requesterName: requesterName ?? null,
    subscriptionId,
    resource: value.scope,
    roleId: value.role.id,
    roleName: value.role.name,
    hours: value.hours,
    justification: value.justification,
    status: STATUS.PENDING,
    reviewerId: null,
    reviewerName: null,
    reviewedAt: null,
    rejectionReason: null,
    isNotificationSent: false,
    createdAt: now.toISOString(),
    requestExpiresAt: new Date(now.getTime() + REQUEST_TTL_HOURS * HOUR_MS).toISOString(),
    accessExpiresAt: null,
    assignmentId: null,
  };
}

export function isSameRequest(a, b) {
  return a.resource.toLowerCase() === b.resource.toLowerCase() && a.roleId.toLowerCase() === b.roleId.toLowerCase();
}

export function effectiveStatus(request, now) {
  if (request.status === STATUS.PENDING && new Date(request.requestExpiresAt) <= now) return STATUS.EXPIRED;
  return request.status;
}

export function publicRequest(request, now) {
  return {
    id: request.id,
    resource: request.resource,
    roleName: request.roleName,
    hours: request.hours,
    status: effectiveStatus(request, now),
    createdAt: request.createdAt,
    requestExpiresAt: request.requestExpiresAt,
    accessExpiresAt: request.accessExpiresAt ?? null,
    reviewerName: request.reviewerName ?? null,
    reviewedAt: request.reviewedAt ?? null,
    rejectionReason: request.rejectionReason ?? null,
  };
}

export function reviewerView(request, now) {
  return {
    ...publicRequest(request, now),
    requesterId: request.requesterId,
    requesterName: request.requesterName ?? null,
    subscriptionId: request.subscriptionId,
    justification: request.justification,
  };
}
