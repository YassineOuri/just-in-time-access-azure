import { parseJitDescription } from "./expiry.js";

const roleGuid = (roleDefinitionId) => roleDefinitionId.split("/").pop().toLowerCase();
const MANAGEMENT_GROUP_PREFIX = "/providers/microsoft.management/managementgroups/";

function covers(assignmentScope, scope) {
  const parent = assignmentScope.toLowerCase();
  const child = scope.toLowerCase();
  return parent === child || parent === "/" || parent.startsWith(MANAGEMENT_GROUP_PREFIX) || child.startsWith(`${parent}/`);
}

function describe(assignment, { scope, principalId }) {
  const jit = parseJitDescription(assignment.description);
  const direct = assignment.principalId === principalId;
  const exact = assignment.scope.toLowerCase() === scope.toLowerCase();
  const source = !direct ? "group" : !exact ? "inherited" : jit ? "jit" : "direct";
  return {
    source,
    scope: assignment.scope,
    expiresAt: direct && jit?.expiresAt ? jit.expiresAt.toISOString() : null,
    requestId: source === "jit" ? assignment.name : null,
  };
}

export function findExistingAccess(assignments, { scope, roleId, principalId }) {
  const covering = assignments
    .filter((assignment) => roleGuid(assignment.roleDefinitionId) === roleId.toLowerCase() && covers(assignment.scope, scope))
    .map((assignment) => describe(assignment, { scope, principalId }));
  return covering.find((access) => access.source !== "jit") ?? covering[0] ?? null;
}
