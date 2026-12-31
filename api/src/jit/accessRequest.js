import { randomUUID } from "node:crypto";

export const REQUEST_TTL_HOURS = 24;
export const STATUS = { PENDING: "pending", EXPIRED: "expired" };

const HOUR_MS = 60 * 60 * 1000;

export function newAccessRequest({ subscriptionId, value, requesterId, now, id = randomUUID() }) {
  return {
    id,
    requesterId,
    subscriptionId,
    resource: value.scope,
    roleId: value.role.id,
    roleName: value.role.name,
    hours: value.hours,
    justification: value.justification,
    status: STATUS.PENDING,
    reviewerId: null,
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
  };
}
