import { msal } from "./msal";
import { apiRequest } from "./msalConfig";

export async function callApi(path, account) {
  const { accessToken } = await msal.acquireTokenSilent({ ...apiRequest, account });
  const response = await fetch(path, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}
