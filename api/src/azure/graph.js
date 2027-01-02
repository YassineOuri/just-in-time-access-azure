import { isGuid } from "../http/validate.js";
import { getCredential } from "./arm.js";

const GRAPH = "https://graph.microsoft.com/v1.0";
const USERS_PER_FILTER = 15;

async function graphGet(path) {
  const { token } = await getCredential().getToken("https://graph.microsoft.com/.default");
  const response = await fetch(path.startsWith("https://") ? path : `${GRAPH}${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw Object.assign(new Error(`Graph returned ${response.status} for ${path}`), {
      statusCode: response.status,
      body: await response.text().catch(() => null),
    });
  }
  return response.json();
}

async function graphList(path) {
  const items = [];
  for (let next = path; next; ) {
    const page = await graphGet(next);
    items.push(...page.value);
    next = page["@odata.nextLink"];
  }
  return items;
}

export async function listAppRoleUsers({ appId, roleValue }) {
  if (!isGuid(appId)) throw new Error("API_CLIENT_ID is not a GUID");
  const servicePrincipal = await graphGet(`/servicePrincipals(appId='${appId}')?$select=id,appRoles`);
  const role = servicePrincipal.appRoles.find((appRole) => appRole.value === roleValue);
  if (!role) throw new Error(`App role ${roleValue} is not defined on ${appId}`);

  const assignments = await graphList(`/servicePrincipals/${servicePrincipal.id}/appRoleAssignedTo?$select=appRoleId,principalId,principalType`);
  const userIds = [
    ...new Set(assignments.filter((a) => a.appRoleId === role.id && a.principalType === "User").map((a) => a.principalId)),
  ];

  const users = [];
  for (let i = 0; i < userIds.length; i += USERS_PER_FILTER) {
    const ids = userIds.slice(i, i + USERS_PER_FILTER).map((id) => `'${id}'`).join(",");
    users.push(...(await graphList(`/users?$filter=id in (${ids})&$select=id,displayName,mail`)));
  }
  return users.map(({ id, displayName, mail }) => ({ id, displayName: displayName ?? null, mail: mail ?? null }));
}
