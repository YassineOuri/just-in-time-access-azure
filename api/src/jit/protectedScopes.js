const NONE = "none";
const RESOURCE_GROUP_ID = /^\/subscriptions\/[0-9a-f-]{36}\/resourcegroups\/[^/]+$/;

export function parseProtectedScopes(setting) {
  if (typeof setting !== "string") return null;
  if (setting.trim().toLowerCase() === NONE) return [];
  const scopes = setting
    .split(",")
    .map((scope) => scope.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean);
  if (scopes.length === 0 || !scopes.every((scope) => RESOURCE_GROUP_ID.test(scope))) return null;
  return scopes;
}

export function isProtectedScope(scope, protectedScopes) {
  const target = scope.toLowerCase();
  return protectedScopes.some((protectedScope) => target === protectedScope || target.startsWith(`${protectedScope}/`));
}

export function loadProtectedScopes() {
  return parseProtectedScopes(process.env.PROTECTED_RESOURCE_GROUP_IDS);
}

export function misconfigured(context) {
  context.error("PROTECTED_RESOURCE_GROUP_IDS is missing or invalid: set resource group IDs, or none");
  return { status: 500, jsonBody: { error: "misconfigured" } };
}

export const scopeNotRequestable = { status: 403, jsonBody: { error: "scope_not_requestable" } };

export function withoutProtected(resourceGroups, protectedScopes) {
  return resourceGroups.filter((group) => !isProtectedScope(group.id, protectedScopes));
}
