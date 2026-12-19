import { msal } from "./msal";
import { loginRequest } from "./msalConfig";

export async function getMyGroups(account) {
  const { accessToken } = await msal.acquireTokenSilent({ ...loginRequest, account });
  const groups = [];
  let url = "https://graph.microsoft.com/v1.0/me/memberOf?$select=id,displayName";
  while (url) {
    const response = await fetch(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!response.ok) throw new Error(`Microsoft Graph returned ${response.status}`);
    const page = await response.json();
    groups.push(...page.value.filter((item) => item["@odata.type"] === "#microsoft.graph.group"));
    url = page["@odata.nextLink"];
  }
  return groups;
}
