# just-in-time-access-frontend

Vue 3 + Vite SPA that signs users in with Microsoft Entra ID (single tenant) through `@azure/msal-browser` v5. Once signed in, it shows the user's name and groups. In development, everything MSAL returns (the `AuthenticationResult`, the account, the decoded ID token and access token claims) is logged to the browser console.

## Requirements

- Node.js 20.19+ or 22.12+
- An Entra ID tenant where you can create an app registration

## App registration (Entra ID)

1. Entra admin center → **App registrations** → **New registration**
2. Supported account types: **Accounts in this organizational directory only (single tenant)**
3. Redirect URI: platform **Single-page application (SPA)**, URI `http://localhost:5173/redirect.html`
4. **API permissions**: add the Microsoft Graph permissions below, then **Grant admin consent for <tenant>**
5. From the **Overview** page, copy:
   - Application (client) ID → `VITE_MSAL_CLIENT_ID`
   - Directory (tenant) ID → `VITE_MSAL_TENANT_ID`

The redirect URI must be registered under **SPA**, not **Web** (otherwise `AADSTS9002326`).
No client secret is needed: a browser app is a public client.

### Permissions (Microsoft Graph, delegated)

| Permission | Admin consent | Why |
|---|---|---|
| `User.Read` | No | Sign in and read the signed-in user's profile |
| `GroupMember.Read.All` | **Yes** | Read the user's group names (`GET /me/memberOf`). With `User.Read` only, Graph returns groups without `displayName`, so only their IDs can be shown |

`openid`, `profile` and `offline_access` are added automatically by MSAL.

The permission name must match the scope requested in `src/auth/msalConfig.js` (`loginRequest.scopes`). `Group.Read.All` is a different, broader permission: granting it does not satisfy a request for `GroupMember.Read.All`. Without admin consent, sign-in shows an "Admin approval required" screen (`AADSTS65001`).

## Setup

```bash
npm install
cp .env.example .env   # then fill in the two IDs
npm run dev
```

Open http://localhost:5173. The port is fixed (`strictPort`) because it is part of the registered redirect URI. Restart `npm run dev` after editing `.env`.

## How it works

| File | Role |
|---|---|
| `src/auth/msalConfig.js` | MSAL configuration: client ID, single-tenant authority, redirect URI, `sessionStorage` cache, login scopes |
| `src/auth/msal.js` | The single `PublicClientApplication` instance |
| `src/main.js` | Awaits `msal.initialize()` before mounting Vue |
| `redirect.html` | MSAL v5 redirect bridge: receives the popup response and forwards it to the main window |
| `src/App.vue` | Sign in (`loginPopup`), session restore on load (`acquireTokenSilent`), sign out of the app only (`clearCache`) |
| `src/auth/graph.js` | Reads the user's groups from Microsoft Graph (`GET /me/memberOf`) |
| `src/auth/logResult.js` | Dev only: logs the result and decoded claims as console tables |
| `src/auth/jwt.js`, `src/auth/claims.js` | JWT payload decoding and claim descriptions |
| `src/style.css` | Page styles (light and dark) |
| `src/auth/errors.js` | Readable messages for common MSAL and AADSTS errors |

Sign out clears this app's token cache only; the Microsoft session stays active, so the next sign-in does not ask for a password.

Look up any Entra error: `https://login.microsoftonline.com/error?code=<number>`.

## Build

```bash
npm run build     # outputs dist/ (index.html + redirect.html)
npm run preview
```
