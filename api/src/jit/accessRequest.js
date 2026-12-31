import { randomUUID } from "node:crypto";

export const REQUEST_TTL_HOURS = 24;
export const STATUS = { PENDING: "pending" };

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
