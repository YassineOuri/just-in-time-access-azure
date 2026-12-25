import { msal } from "./msal";
import { apiRequest } from "./msalConfig";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL;

export async function callApi(path, account, init = {}) {
  const { accessToken } = await msal.acquireTokenSilent({ ...apiRequest, account });
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: { ...init.headers, Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw Object.assign(new Error(`${path} returned ${response.status}`), { status: response.status, body });
  }
  return response.json();
}
