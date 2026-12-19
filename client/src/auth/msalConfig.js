const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const clientId = import.meta.env.VITE_MSAL_CLIENT_ID;
const tenantId = import.meta.env.VITE_MSAL_TENANT_ID;
const apiClientId = import.meta.env.VITE_API_CLIENT_ID;

if (![clientId, tenantId, apiClientId].every((id) => GUID.test(id ?? ""))) {
  throw new Error(
    "VITE_MSAL_CLIENT_ID / VITE_MSAL_TENANT_ID / VITE_API_CLIENT_ID missing or not a GUID: fill .env (see .env.example), then restart `npm run dev`."
  );
}

const redirectUri = `${window.location.origin}/redirect.html`;

export const msalConfig = {
  auth: {
    clientId,
    authority: `https://login.microsoftonline.com/${tenantId}`,
    redirectUri,
  },
  cache: {
    cacheLocation: "sessionStorage",
  },
  system: {
    popupBridgeTimeout: 300000,
  },
};

export const loginRequest = {
  scopes: ["User.Read", "GroupMember.Read.All"],
};

export const apiRequest = {
  scopes: [`api://${apiClientId}/access_as_user`],
};
