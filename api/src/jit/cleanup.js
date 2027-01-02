import { listSubscriptions } from "../azure/arm.js";
import { deleteRoleAssignment, findRoleAssignment, listRoleAssignments } from "../azure/roleAssignments.js";
import { selectAssignmentsToRemove } from "./expiry.js";

const defaults = {
  listSubscriptions,
  listAssignments: listRoleAssignments,
  deleteAssignment: deleteRoleAssignment,
  findAssignment: findRoleAssignment,
  now: () => new Date(),
};

export async function removeExpiredAssignments(context, overrides = {}) {
  const deps = { ...defaults, ...overrides };
  const now = deps.now();
  const summary = { subscriptions: 0, scanned: 0, removed: 0, failed: 0 };

  for (const subscription of await deps.listSubscriptions()) {
    let assignments;
    try {
      assignments = await deps.listAssignments(subscription.id);
    } catch (e) {
      summary.failed++;
      context.error(`Cannot list role assignments of subscription ${subscription.id}: ${e.message}`);
      continue;
    }
    summary.subscriptions++;
    summary.scanned += assignments.length;

    for (const { assignment, reason, expiresAt } of selectAssignmentsToRemove(assignments, now)) {
      const details = `${assignment.id} (principal ${assignment.principalId}, scope ${assignment.scope})`;
      if (reason === "invalid_expiry") {
        context.warn(`Removing jit assignment with unreadable expiry, possible tampering: ${details}`);
      }
      try {
        const current = await deps.findAssignment(assignment.id);
        if (!current || !selectAssignmentsToRemove([current], now).length) {
          context.info(`Skipped jit assignment ${assignment.id}: ${current ? "extended" : "already removed"} since the scan`);
          continue;
        }
        await deps.deleteAssignment(assignment.id);
        summary.removed++;
        context.info(`Removed jit assignment ${details}, reason ${reason}${expiresAt ? `, expired ${expiresAt.toISOString()}` : ""}`);
      } catch (e) {
        summary.failed++;
        context.error(`Failed to remove jit assignment ${details}: ${e.statusCode ?? ""} ${e.message}`);
      }
    }
  }

  context.info(`JIT cleanup: ${JSON.stringify(summary)}`);
  return summary;
}
