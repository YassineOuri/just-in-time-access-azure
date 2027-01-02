import { listAppRoleUsers } from "../azure/graph.js";
import { getRequest } from "../azure/requestStore.js";
import { ROLES } from "../auth/roles.js";
import { isGuid } from "../http/validate.js";
import { STATUS, effectiveStatus } from "./accessRequest.js";

export function recipientsFor(approvers, requesterId) {
  const others = approvers.filter((approver) => approver.id !== requesterId);
  return {
    recipients: others.filter((approver) => approver.mail),
    withoutMail: others.filter((approver) => !approver.mail),
  };
}

export async function logOnlySend({ recipients, request, context }) {
  context.info(
    `JIT notification (no email channel yet) for request ${request.id} would go to ${recipients.map((r) => r.mail).join(", ")}`
  );
}

function parseMessage(message) {
  const body = typeof message === "string" ? JSON.parse(message) : message;
  return isGuid(body?.id) && isGuid(body?.requesterId) ? body : null;
}

export async function notifyApprovers({
  message,
  context,
  get = getRequest,
  findApprovers = () => listAppRoleUsers({ appId: process.env.API_CLIENT_ID, roleValue: ROLES.APPROVER }),
  send = logOnlySend,
  now = () => new Date(),
}) {
  let body;
  try {
    body = parseMessage(message);
  } catch {
    body = null;
  }
  if (!body) {
    context.error(`JIT notification message ignored, it is not { id, requesterId }: ${JSON.stringify(message)}`);
    return { outcome: "invalid" };
  }

  const found = await get(body.id, body.requesterId);
  if (!found) {
    context.warn(`JIT notification skipped, request ${body.id} does not exist`);
    return { outcome: "missing" };
  }
  const status = effectiveStatus(found.request, now());
  if (status !== STATUS.PENDING) {
    context.info(`JIT notification skipped, request ${body.id} is already ${status}`);
    return { outcome: "not_pending" };
  }

  const { recipients, withoutMail } = recipientsFor(await findApprovers(), body.requesterId);
  for (const approver of withoutMail) {
    context.warn(`JIT approver ${approver.id} (${approver.displayName ?? "no name"}) has no email address and is not notified`);
  }
  if (!recipients.length) {
    context.warn(`JIT notification for request ${body.id} has nobody to go to: no other approver with an email address`);
    return { outcome: "no_recipients" };
  }

  await send({ recipients, request: found.request, context });
  context.info(`JIT notification sent for request ${body.id} to ${recipients.length} approver(s)`);
  return { outcome: "sent", recipients: recipients.length };
}
