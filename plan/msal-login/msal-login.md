# MSAL Login (Entra ID)

## Overview
Minimal Vue 3 SPA that signs a user in with Microsoft Entra ID through `@azure/msal-browser` and displays everything MSAL returns (`AuthenticationResult`, `account`, decoded ID token and access token claims). It is the foundation of the future just-in-time-access frontend and a learning sandbox: the user (new to MSAL, Entra ID and multi-tenancy) must understand each piece before the next one is added (learn mode).

## Approach
- Vite + Vue 3, `<script setup>`, plain JS, no router / Pinia / UI lib (Q6 = A).
- Project at `C:\Users\BestLab\Desktop\Projects\just-in-time-access-frontend\` (Q1, user's name).
- **Popup** flow: `loginPopup` / `logoutPopup` (Q2 = A). No redirect handling needed.
- **Single-tenant only** (authority `https://login.microsoftonline.com/{tenantId}`). Multi-tenant is out of scope for this plan (user decision); the authority stays in `.env` so a later switch is a config change.
- Config in `.env`: `VITE_MSAL_CLIENT_ID` (identifies the app, never changes per user/tenant) and `VITE_MSAL_TENANT_ID` (authority built from it; user's choice). `.env.example` committed, `.env` gitignored. Not secrets (SPA = public client, no client secret).
- No Microsoft Graph call (Q4 = A). Login requests scope `User.Read` only so an access token is present to inspect; it is decoded for learning, never validated by the frontend.
- Token cache in `sessionStorage` (Q6 = A): closes with the tab, smaller XSS window than `localStorage`.
- One MSAL instance in `src/auth/msal.js`, `await msal.initialize()` in `main.js` before `app.mount()` (required since msal-browser v3).
- App registration created by the user in the Entra portal (Q5 = A), guided step by step.
- Learn mode: one concept per step, predict/explain/run/check, `LEARNING.md` updated after each step.

## Implementation Steps
- [x] 1. Entra app registration (user, guided): single tenant, platform **SPA**, redirect URI `http://localhost:5173`; note Application (client) ID + Directory (tenant) ID. Concept: app registration, SPA platform, redirect URI
- [x] 2. Scaffold Vite + Vue 3 (JS) in `just-in-time-access-frontend/`, strip demo content, tour of generated files. Decide: own git repo or not, `LEARNING.md` gitignored or not
- [x] 3. `npm i @azure/msal-browser`; `.env.example` + `.env`; `src/auth/msalConfig.js` (`auth.clientId`, `auth.authority`, `auth.redirectUri`, `cache.cacheLocation: "sessionStorage"`, `loginRequest = { scopes: ["User.Read"] }`). Concept: authority, clientId, scopes
  ↳ adjusted: `.env` holds `VITE_MSAL_CLIENT_ID` + `VITE_MSAL_TENANT_ID` (user's choice), authority built from the tenant id. MSAL v5 requires a **redirect bridge**: `redirect.html` (2nd Vite entry) is `redirectUri` + `postLogoutRedirectUri` → register `http://localhost:5173/redirect.html` as SPA redirect URI. Vite `strictPort: true`
- [x] 4. `src/auth/msal.js` creates the `PublicClientApplication`; `main.js` awaits `initialize()` before mount. Concept: MSAL instance lifecycle
- [x] 5. `App.vue`: "Sign in" button → `loginPopup(loginRequest)` → keep the `AuthenticationResult`, `setActiveAccount`. Concept: interactive login, popup flow
- [x] 6. `src/auth/jwt.js` (`decodeJwtPayload`, base64url) + `ResultView.vue`: raw `AuthenticationResult` JSON, `account` fields, ID token claims table (with one-line meaning per known claim: `aud`, `iss`, `tid`, `oid`, `sub`, `preferred_username`, `name`, `iat`, `exp`…), access token claims (`aud`, `scp`). Concept: ID token vs access token, claims. **Answers the original question with real data from the user's tenant**
- [x] 7. Restore on reload: `getAllAccounts()` → `setActiveAccount` → `acquireTokenSilent(loginRequest)`; fallback to popup on `InteractionRequiredAuthError`. Concept: token cache, silent vs interactive
  ↳ adjusted: no automatic popup fallback on load (browsers block popups not started by a click) → show "Session expired, sign in again"; the user clicks Sign in
- [x] 8. "Sign out" button → `logoutPopup()`; clear state. Concept: local vs Entra session
  ↳ adjusted (user's choice): `clearCache({ account })` instead of `logoutPopup` → signs out of the app only, Entra session kept; `postLogoutRedirectUri` removed from config
- [x] 9. Error display: `BrowserAuthError` / `ServerError` `errorCode` + message (popup blocked, `user_cancelled`, `interaction_in_progress`, AADSTS codes). Concept: reading MSAL / AADSTS errors
- [x] 10. README: run instructions, app registration steps
- [x] 11. Playwright smoke check (page loads, Sign in button visible, no console errors); real sign-in tested manually by the user (Microsoft login cannot be automated). Wrap-up: recap + self-test in `LEARNING.md`
  ↳ adjusted: `check.mjs` imports Playwright directly (the toolkit's `open()` needs a saved session, none here); empty favicon added to `index.html` (404 caught by the check)

## Edge Cases
- Popup blocked by the browser → `popup_window_error`; show message
- User closes the popup → `user_cancelled`; silent, back to signed-out state
- Double click on Sign in → `interaction_in_progress`; disable button while pending
- Redirect URI not registered / wrong platform type (Web instead of SPA) → `AADSTS50011` / `AADSTS9002326`
- Account from another tenant → `AADSTS50020` (expected: single-tenant)
- Consent required (tenant blocks user consent) → `AADSTS65001` / admin consent needed
- `.env` missing → clear error at startup instead of an MSAL crash
- Expired tokens on reload → `acquireTokenSilent` refreshes; refresh token expired → interactive fallback

## Test Cases
No unit test framework (minimal project). Checks:
- Happy path (manual, user): sign in with a tenant account → result panel shows `account`, ID token claims (`tid` = your tenant id, `oid`, `preferred_username`), access token with `aud` = Graph, `scp` contains `User.Read`
- Reload page → still signed in, `fromCache: true`
- Sign out → panel cleared, reload stays signed out
- Cancel popup → no crash, error/neutral state
- Guest / other-tenant account → `AADSTS50020` displayed
- UI (Playwright, `plan/msal-login/screenshots/check.mjs`): app loads on `http://localhost:5173`, Sign in button visible, `errors` empty; screenshot `after/01-signed-out.png` (new UI, no "before"). Signed-in screenshot taken manually by the user if wanted
