import { getRequest, listRequestsDue, listUnnotifiedPending, replaceRequest } from "../azure/requestStore.js";
import { findRoleAssignment } from "../azure/roleAssignments.js";
import { notificationsConfigured, publishPendingRequest } from "../azure/serviceBus.js";
import { STATUS, isExtension } from "./accessRequest.js";
import { parseJitDescription } from "./expiry.js";
import { NOTIFY_RETRY_AFTER_MINUTES } from "./notifications.js";
import { completeApproval, expire, rollbackApproval } from "./review.js";

export const STUCK_APPROVAL_MINUTES = 5;
const MINUTE_MS = 60 * 1000;

const defaults = {
  listDue: listRequestsDue,
  replace: replaceRequest,
  findAssignment: findRoleAssignment,
  get: getRequest,
  listUnnotified: listUnnotifiedPending,
  publish: publishPendingRequest,
  notificationsConfigured,
  now: () => new Date(),
};

export const assignmentIdFor = (request) =>
  `${request.resource}/providers/Microsoft.Authorization/roleAssignments/${isExtension(request) ? request.extendsRequestId : request.id}`;

const assignmentEnd = (assignment) => parseJitDescription(assignment?.description)?.expiresAt?.toISOString() ?? null;

export async function sweepRequests(context, overrides = {}) {
  const deps = { ...defaults, ...overrides };
  const now = deps.now();
  const summary = { activated: 0, reopened: 0, expired: 0, notified: 0, skipped: 0, failed: 0 };

  const save = async (request, next, outcome, message) => {
    try {
      await deps.replace(next, request._etag);
      summary[outcome]++;
      context.info(message);
    } catch (e) {
      if (e.code === 412) {
        summary.skipped++;
        return;
      }
      summary.failed++;
      context.error(`Sweep could not update request ${request.id}: ${e.message}`);
    }
  };

  const phase = async (status, field, before, handle) => {
    let due;
    try {
      due = await deps.listDue(status, field, before);
    } catch (e) {
      summary.failed++;
      context.error(`Sweep could not list ${status} requests: ${e.message}`);
      return;
    }
    for (const request of due) {
      try {
        await handle(request);
      } catch (e) {
        summary.failed++;
        context.error(`Sweep could not check request ${request.id}: ${e.statusCode ?? ""} ${e.message}`);
      }
    }
  };

  await phase(STATUS.APPROVING, "reviewedAt", new Date(now.getTime() - STUCK_APPROVAL_MINUTES * MINUTE_MS), async (request) => {
    const assignment = await deps.findAssignment(assignmentIdFor(request));
    const applied = isExtension(request) ? assignmentEnd(assignment) === request.accessExpiresAt : Boolean(assignment);
    if (!applied) {
      await save(request, rollbackApproval(request), "reopened", `Sweep reopened request ${request.id}: no matching role assignment found`);
      return;
    }
    if (assignment.principalId !== request.requesterId) {
      summary.failed++;
      context.error(`Sweep found assignment ${assignment.id} for request ${request.id} with unexpected principal ${assignment.principalId}`);
      return;
    }
    if (isExtension(request)) {
      const extension = { ...request, status: STATUS.ACTIVE, extendedAt: request.reviewedAt, assignmentId: assignment.id };
      await save(request, extension, "activated", `Sweep activated extension ${request.id} until ${request.accessExpiresAt}`);
      const original = await deps.get(request.extendsRequestId, request.requesterId);
      if (original) {
        const extended = { ...original.request, status: STATUS.ACTIVE, accessExpiresAt: request.accessExpiresAt, assignmentId: assignment.id };
        await save({ ...original.request, _etag: original.etag }, extended, "activated", `Sweep moved the end of request ${original.request.id} to ${request.accessExpiresAt}`);
      }
      return;
    }
    const active = completeApproval(request, assignment.id, new Date(request.reviewedAt));
    await save(request, active, "activated", `Sweep activated request ${request.id} until ${active.accessExpiresAt}`);
  });

  await phase(STATUS.ACTIVE, "accessExpiresAt", now, async (request) => {
    const assignment = await deps.findAssignment(request.assignmentId ?? assignmentIdFor(request));
    const extendedBeyond = assignment && assignmentEnd(assignment) > request.accessExpiresAt;
    if (assignment && !extendedBeyond) {
      summary.skipped++;
      context.warn(`Request ${request.id} is past its expiry but its role assignment still exists`);
      return;
    }
    await save(request, expire(request), "expired", `Sweep expired active request ${request.id}`);
  });

  await phase(STATUS.PENDING, "requestExpiresAt", now, (request) =>
    save(request, expire(request), "expired", `Sweep expired unreviewed request ${request.id}`)
  );

  if (!deps.notificationsConfigured()) {
    context.warn("Sweep skipped notifications: Service Bus is not configured");
  } else {
    let unnotified = [];
    try {
      unnotified = await deps.listUnnotified(new Date(now.getTime() - NOTIFY_RETRY_AFTER_MINUTES * MINUTE_MS), now);
    } catch (e) {
      summary.failed++;
      context.error(`Sweep could not list unnotified requests: ${e.message}`);
    }
    for (const request of unnotified) {
      try {
        await deps.publish(request);
      } catch (e) {
        summary.failed++;
        context.error(`Sweep could not queue the notification for request ${request.id}: ${e.message}`);
        continue;
      }
      await save(request, { ...request, isNotificationSent: true }, "notified", `Sweep queued the notification for request ${request.id}`);
    }
  }

  context.info(`JIT sweep: ${JSON.stringify(summary)}`);
  return summary;
}
