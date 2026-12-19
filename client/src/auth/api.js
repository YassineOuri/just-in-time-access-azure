import { msal } from "./msal";
import { apiRequest } from "./msalConfig";

export async function callApi(path, account, init = {}) {
  const { accessToken } = await msal.acquireTokenSilent({ ...apiRequest, account });
  const response = await fetch(path, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json();
}
