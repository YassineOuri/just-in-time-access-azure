# MSAL Login (Entra ID) — Todo

- [x] 1. Entra app registration (user, guided): single tenant, SPA, redirect `http://localhost:5173`
- [x] 2. Scaffold Vite + Vue 3, strip demo, file tour; decide git repo + LEARNING.md gitignore
- [x] 3. Install msal-browser, `.env.example`/`.env`, `src/auth/msalConfig.js`
- [x] 4. `src/auth/msal.js` PublicClientApplication + `initialize()` before mount
- [x] 5. Sign in button → `loginPopup` → store result, `setActiveAccount`
- [x] 6. `jwt.js` decoder + `ResultView.vue` (raw result, account, ID/access token claims explained)
- [x] 7. Restore on reload: `getAllAccounts` + `acquireTokenSilent`, popup fallback
- [x] 8. Sign out → `clearCache` (app only)
- [x] 9. Error display (MSAL errorCode, AADSTS codes)
- [x] 10. README (run + app registration steps)
- [x] 11. Playwright smoke check + manual sign-in test; LEARNING.md wrap-up
