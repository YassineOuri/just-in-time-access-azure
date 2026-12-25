import { randomUUID } from "node:crypto";
import { AuthorizationManagementClient } from "@azure/arm-authorization";
import { getCredential } from "./arm.js";

export const JIT_MARKER = "jit:v1";

export function jitDescription({ expiresAt, requestedBy }) {
  return `${JIT_MARKER};expiresAt=${expiresAt.toISOString()};requestedBy=${requestedBy}`;
}

export async function createJitAssignment({ subscriptionId, scope, roleId, principalId, expiresAt }) {
  const client = new AuthorizationManagementClient(getCredential(), subscriptionId);
  const assignment = await client.roleAssignments.create(scope, randomUUID(), {
    roleDefinitionId: `/subscriptions/${subscriptionId}/providers/Microsoft.Authorization/roleDefinitions/${roleId}`,
    principalId,
    principalType: "User",
    description: jitDescription({ expiresAt, requestedBy: principalId }),
  });
  return { id: assignment.id, scope: assignment.scope ?? scope, expiresAt };
}
