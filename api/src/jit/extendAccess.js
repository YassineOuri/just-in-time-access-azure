import { STATUS } from "./accessRequest.js";
import { ALREADY_ASSIGNED_REASON, reject, rollbackApproval } from "./review.js";

const isAlreadyAssigned = (e) => e.statusCode === 409 && e.code === "RoleAssignmentExists";

export async function applyExtension({ extension, etag, original, create, replace, context, at }) {
  const reviewer = { id: extension.reviewerId, name: extension.reviewerName };
  let assignment;
  try {
    assignment = await create({
      subscriptionId: extension.subscriptionId,
      scope: extension.resource,
      roleId: extension.roleId,
      principalId: extension.requesterId,
      expiresAt: new Date(extension.accessExpiresAt),
      name: extension.extendsRequestId,
    });
  } catch (e) {
    if (isAlreadyAssigned(e)) {
      const rejected = reject(extension, reviewer, ALREADY_ASSIGNED_REASON, at);
      await replace(rejected, etag).catch((err) => context.error(`Extension ${extension.id} stuck in approving: ${err.message}`));
      context.warn(`JIT auto-rejected extension ${extension.id}: requester already holds the role through another assignment`);
      return { outcome: "rejected", request: rejected };
    }
    context.error(`Extension of request ${extension.extendsRequestId} failed (${e.statusCode ?? "no status"}): ${e.message}`);
    const reopened = rollbackApproval(extension);
    await replace(reopened, etag).catch((err) =>
      context.error(`Rollback of extension ${extension.id} failed, left in approving: ${err.message}`)
    );
    return { failed: true, request: reopened };
  }

  const applied = { ...extension, status: STATUS.ACTIVE, extendedAt: at.toISOString(), assignmentId: assignment.id };
  await replace(applied, etag).catch((e) => context.error(`Extension ${extension.id} applied but left in approving: ${e.message}`));

  const extended = { ...original.request, status: STATUS.ACTIVE, accessExpiresAt: extension.accessExpiresAt, assignmentId: assignment.id };
  await replace(extended, original.etag).catch((e) =>
    context.error(`Extension ${extension.id} applied but request ${original.request.id} keeps its old end: ${e.message}`)
  );

  context.info(
    `JIT extended request ${extension.extendsRequestId} until ${extension.accessExpiresAt} (extension ${extension.id}, ${
      extension.isAutomatic ? "automatic" : `by ${extension.reviewerId}`
    })`
  );
  return { outcome: "extended", request: applied };
}
