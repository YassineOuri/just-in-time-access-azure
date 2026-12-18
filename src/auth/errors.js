const AADSTS = {
  50011: "Redirect URI not registered: add http://localhost:5173/redirect.html to the app registration (SPA platform).",
  9002326: "Redirect URI registered under the Web platform: move it to Single-page application.",
  50020: "This account is not part of the tenant: the app only accepts accounts of your organisation.",
  700016: "Client ID not found in this tenant: check VITE_MSAL_CLIENT_ID and VITE_MSAL_TENANT_ID.",
  90002: "Tenant not found: check VITE_MSAL_TENANT_ID.",
  65001: "Consent missing: an admin must grant the requested permissions.",
  50105: "The user is not assigned to this application.",
};

const MSAL = {
  user_cancelled: "Sign-in cancelled (popup closed).",
  popup_window_error: "Popup blocked by the browser: allow popups for localhost:5173.",
  interaction_in_progress: "A sign-in is already in progress.",
  timed_out: "No answer from the sign-in popup: check that redirect.html is served.",
  uninitialized_public_client_application: "MSAL used before initialize().",
};

export function describeError(e) {
  if (e?.errorNo) {
    const code = `AADSTS${e.errorNo}`;
    return { code, text: AADSTS[e.errorNo] ?? e.errorMessage };
  }
  if (e?.errorCode) {
    return { code: e.errorCode, text: MSAL[e.errorCode] ?? e.errorMessage };
  }
  return { code: "unknown", text: e?.message ?? String(e) };
}
