import { createJitAssignment } from "../azure/roleAssignments.js";
import { isProtectedScope, loadProtectedScopes, misconfigured, scopeNotRequestable } from "./protectedScopes.js";
import { validateRequest } from "./validateRequest.js";

const HOUR_MS = 60 * 60 * 1000;

export async function handleAccessRequest({
  body,
  claims,
  context,
  create = createJitAssignment,
  now = () => new Date(),
  protectedScopes = loadProtectedScopes(),
}) {
  if (!protectedScopes) return misconfigured(context);

  const { errors, value } = validateRequest(body);
  if (errors) return { status: 400, jsonBody: { error: "invalid_request", fields: errors } };

  if (isProtectedScope(value.scope, protectedScopes)) {
    context.warn(`Request on protected scope refused: ${value.scope} by ${claims.oid}`);
    return scopeNotRequestable;
  }

  const expiresAt = new Date(now().getTime() + value.hours * HOUR_MS);

  try {
    const assignment = await create({
      subscriptionId: body.subscriptionId,
      scope: value.scope,
      roleId: value.role.id,
      principalId: claims.oid,
      expiresAt,
    });
    context.info(`JIT assigned ${value.role.name} on ${value.scope} to ${claims.oid} until ${expiresAt.toISOString()}: ${value.justification}`);
    return {
      status: 201,
      jsonBody: { assignmentId: assignment.id, scope: value.scope, roleName: value.role.name, expiresAt: expiresAt.toISOString() },
    };
  } catch (e) {
    if (e.statusCode === 409) {
      return { status: 409, jsonBody: { error: "already_assigned" } };
    }
    if (e.statusCode === 404) {
      context.warn(`Scope not found: ${value.scope}`);
      return { status: 404, jsonBody: { error: "not_found" } };
    }
    context.error(`Role assignment failed (${e.statusCode ?? "no status"}): ${e.message}`);
    return { status: 502, jsonBody: { error: "assignment_failed" } };
  }
}
