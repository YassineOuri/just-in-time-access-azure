import { isResourceGroupName, isSubscriptionId } from "../http/validate.js";
import { findAssignableRole } from "./assignableRoles.js";

const ALLOWED_FIELDS = new Set(["subscriptionId", "resourceGroup", "resourceId", "roleId", "hours", "justification"]);
export const JUSTIFICATION_MIN = 10;
export const JUSTIFICATION_MAX = 500;
const RESOURCE_PATH = /^[^/]+\/[^/]+\/[^/]+(\/[^/]+\/[^/]+)*$/;

export function parseHours(value) {
  if (typeof value === "number") return value;
  if (typeof value === "string" && /^\d+$/.test(value)) return Number(value);
  return NaN;
}

function isResourceInGroup(resourceId, subscriptionId, resourceGroup) {
  if (typeof resourceId !== "string" || resourceId.length > 1024) return false;
  const prefix = `/subscriptions/${subscriptionId}/resourceGroups/${resourceGroup}/providers/`;
  if (!resourceId.toLowerCase().startsWith(prefix.toLowerCase())) return false;
  const rest = resourceId.slice(prefix.length);
  return RESOURCE_PATH.test(rest) && !rest.split("/").some((segment) => segment === "." || segment === "..");
}

export function validateRequest(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return { errors: ["body"] };
  }

  const errors = Object.keys(body).filter((key) => !ALLOWED_FIELDS.has(key));
  const { subscriptionId, resourceGroup, resourceId, roleId, hours, justification } = body;

  if (!isSubscriptionId(subscriptionId)) errors.push("subscriptionId");
  if (!isResourceGroupName(resourceGroup)) errors.push("resourceGroup");
  if (resourceId !== undefined && !isResourceInGroup(resourceId, subscriptionId, resourceGroup)) {
    errors.push("resourceId");
  }

  const role = findAssignableRole(roleId);
  if (!role) errors.push("roleId");

  const parsedHours = parseHours(hours);
  if (!Number.isInteger(parsedHours) || parsedHours < 1 || (role && parsedHours > role.maxHours)) {
    errors.push("hours");
  }

  const trimmedJustification = typeof justification === "string" ? justification.trim() : "";
  if (trimmedJustification.length < JUSTIFICATION_MIN || trimmedJustification.length > JUSTIFICATION_MAX) {
    errors.push("justification");
  }

  if (errors.length) return { errors };

  const scope = resourceId ?? `/subscriptions/${subscriptionId}/resourceGroups/${resourceGroup}`;
  return {
    value: { scope, role, hours: parsedHours, justification: trimmedJustification },
  };
}
