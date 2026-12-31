# just-in-time-access

Just-in-time access app on Microsoft Entra ID (single tenant), in two independently deployable parts:

| Folder | What | Stack |
|---|---|---|
| `client/` | SPA: sign-in, user name and groups | Vue 3 + Vite, `@azure/msal-browser` v5 |
| `api/` | Backend: validates the SPA's access token, then serves the endpoints | Azure Functions (Node.js, v4 programming model), `jose` |

In development, everything MSAL returns (the `AuthenticationResult`, the account, the decoded ID token and access token claims) is logged to the browser console.

## Requirements

- Node.js 20.19+ or 22.12+
- Azure Functions Core Tools v4 (`npm i -g azure-functions-core-tools@4`)
- An Entra ID tenant where you can create app registrations

## App registrations (Entra ID)

Two registrations: one for the SPA (client), one for the API. The API registration is the API's identity: the SPA requests tokens for it, and the API only accepts tokens issued for it.

### 1. API: `just-in-time-api`

1. **New registration**, single tenant, **no redirect URI**
2. **Manifest**: `api.requestedAccessTokenVersion` → `2`
3. **Expose an API**: Application ID URI `api://<api-client-id>`, scope `access_as_user` (Admins and users)
4. **Expose an API** → **Authorized client applications**: add the SPA's client ID with the `access_as_user` scope
5. **App roles**: create a role with **Value** `JIT.requester` (allowed member types: Users/Groups; the value is case-sensitive and must match `api/src/auth/roles.js`), then assign it in **Enterprise applications** → `just-in-time-api` → **Users and groups** (assigning groups needs Entra ID P1/P2; otherwise assign users)
6. Copy the Application (client) ID → `API_CLIENT_ID` (api) and `VITE_API_CLIENT_ID` (client)

### 2. SPA: `just-in-time-app`

1. **New registration**, single tenant
2. Redirect URI: platform **Single-page application (SPA)**, URI `http://localhost:5173/redirect.html`
3. **API permissions**: add the permissions below, then **Grant admin consent for <tenant>**
4. Copy:
   - Application (client) ID → `VITE_MSAL_CLIENT_ID`
   - Directory (tenant) ID → `VITE_MSAL_TENANT_ID` (client) and `TENANT_ID` (api)

The redirect URI must be registered under **SPA**, not **Web** (otherwise `AADSTS9002326`).
No client secret is needed: a browser app is a public client.

### SPA permissions (delegated)

| API | Permission | Admin consent | Why |
|---|---|---|---|
| Microsoft Graph | `User.Read` | No | Sign in and read the signed-in user's profile |
| Microsoft Graph | `GroupMember.Read.All` | **Yes** | Read the user's group names (`GET /me/memberOf`). With `User.Read` only, Graph returns groups without `displayName`, so only their IDs can be shown |
| `just-in-time-api` | `access_as_user` | No | Call the API on behalf of the signed-in user |

`openid`, `profile` and `offline_access` are added automatically by MSAL.

The permission name must match the scope requested in `client/src/auth/msalConfig.js`. `Group.Read.All` is a different, broader permission: granting it does not satisfy a request for `GroupMember.Read.All`. Without admin consent, sign-in shows an "Admin approval required" screen (`AADSTS65001`).

## Azure access for the API

The subscription / resource group / resource endpoints call Azure Resource Manager as the **app**, not as the user: users request access precisely because they cannot see these resources yet. The identity comes from `DefaultAzureCredential`:

- **Locally**: your Azure CLI login (`az login`), or a service principal through `AZURE_TENANT_ID` / `AZURE_CLIENT_ID` / `AZURE_CLIENT_SECRET` in `local.settings.json`
- **In Azure**: the Function App's managed identity

The API lists every **enabled subscription that identity can read**, then their resource groups and resources. No subscription is configured in settings: Azure RBAC is the configuration. Terraform gives the identity **Reader** and the conditional **RBAC Administrator** role on each subscription listed in `requestable_subscription_ids`: add or remove a subscription there to open or close it. Both roles must cover the same scopes: Reader only drives what the picker shows, RBAC Administrator is what lets the API create and delete assignments. Locally, the API runs as your `az login` identity, so it sees and can do what you can, not what the identity can.

### Known limitation: the app's own subscription

When the subscription that hosts the JIT app is requestable, Contributor on the app's resource group would let a user deploy code that runs as the managed identity. The API therefore refuses requests on that resource group. Isolating the app in a non-requestable subscription is the stronger fix: see [decision 1](docs/decisions/0001-block-self-escalation-in-code.md).

## Setup

Two terminals.

**API** (http://localhost:7071)

```bash
cd api
npm install
cp local.settings.example.json local.settings.json   # then fill TENANT_ID and API_CLIENT_ID
docker run --detach --name cosmos-emulator -p 8081:8081 -p 1234:1234 mcr.microsoft.com/cosmosdb/linux/azure-cosmos-emulator:vnext-preview
npm run cosmos:init   # creates the jit database and requests container in the emulator (once per emulator container)
npm start
```

API settings (`api/local.settings.json` → `Values` locally; Function App app settings in Azure, written by Terraform):

| Setting | Value |
|---|---|
| `TENANT_ID` | Directory (tenant) ID |
| `API_CLIENT_ID` | Application (client) ID of `just-in-time-api` |
| `AzureWebJobsStorage` | `UseDevelopmentStorage=true` locally (Azurite), the storage account connection string in Azure |
| `COSMOS_ENDPOINT` | `http://localhost:8081` locally (emulator), the account endpoint in Azure |
| `COSMOS_KEY` | Local only: the emulator's well-known key. When set, the API uses it; otherwise it signs in with `DefaultAzureCredential` (managed identity in Azure, where the account rejects keys) |
| `PROTECTED_RESOURCE_GROUP_IDS` | Comma-separated full resource group IDs (`/subscriptions/<id>/resourceGroups/<name>`) nobody can request access to, by default the app's own resource group. `none` to protect nothing on purpose. Missing, empty or malformed → the subscription / resource group / resource listings and every access request fail with `500 misconfigured` |

**Client** (http://localhost:5173)

```bash
cd client
npm install
cp .env.example .env   # then fill in the three IDs
npm run dev
```

The client port is fixed (`strictPort`) because it is part of the registered redirect URI. Restart `npm run dev` after editing `.env`. The client calls the local Functions host directly (`VITE_API_BASE_URL=http://localhost:7071`); `api/local.settings.json` allows that origin with `Host.CORS = http://localhost:5173`.

## How it works

### Client

| File | Role |
|---|---|
| `src/auth/msalConfig.js` | MSAL configuration: client ID, single-tenant authority, redirect URI, `sessionStorage` cache, Graph and API scopes |
| `src/auth/msal.js` | The single `PublicClientApplication` instance |
| `src/main.js` | Awaits `msal.initialize()` before mounting Vue |
| `redirect.html` | MSAL v5 redirect bridge: receives the popup response and forwards it to the main window |
| `src/App.vue` | Sign in (`loginPopup`), session restore on load (`acquireTokenSilent`), sign out of the app only (`clearCache`); signed-in layout: sidebar (Request access, My requests, user and Sign out at the bottom) and the current view (`#request`, `#my-requests`) |
| `src/components/MyRequests.vue` | The user's requests from `GET /api/me/requests`: status chip, dates, Load more (continuation token), Refresh |
| `src/auth/graph.js` | Reads the user's groups from Microsoft Graph (`GET /me/memberOf`) |
| `src/auth/api.js` | Gets a token for the API (`access_as_user`) and calls it |
| `src/azure/resourceTypes.js` | Readable names for Azure resource types (`Microsoft.Web/sites` + `kind` → Function App / Web App / Logic App) |
| `src/components/AccessPicker.vue` | Subscription → resource group → service selects, each loaded from the API when the previous one is chosen |
| `src/ui/toasts.js`, `src/components/ToastStack.vue` | Toast notifications (bottom right): success and info close after 6 s, errors stay until dismissed |
| `src/auth/roles.js` | API role names; the picker is shown only with `JIT.requester` (from `GET /api/me`); the API enforces it anyway |
| `src/auth/logResult.js` | Dev only: logs the result and decoded claims as console tables |
| `src/auth/jwt.js`, `src/auth/claims.js` | JWT payload decoding and claim descriptions |
| `src/auth/errors.js` | Readable messages for common MSAL and AADSTS errors |
| `src/style.css` | Page styles (light and dark) |

Sign out clears this app's token cache only; the Microsoft session stays active, so the next sign-in does not ask for a password.

### API

| File | Role |
|---|---|
| `src/auth/verifyToken.js` | Validates the Bearer token: Entra signature (JWKS), issuer (tenant, v2), audience (`API_CLIENT_ID`), expiry, `access_as_user` scope |
| `src/auth/authorized.js` | Wraps every handler: 401 if the token is invalid, 403 if the endpoint's required role is missing |
| `src/auth/roles.js` | App role names (defined on `just-in-time-api` → App roles) |
| `src/functions/me.js` | `GET /api/me`: returns the validated user's `oid`, `tid`, `roles` and scopes (any signed-in user) |
| `src/azure/arm.js` | Azure Resource Manager calls with the app's identity (`DefaultAzureCredential`): subscriptions, resource groups, resources |
| `src/functions/subscriptions.js` | `GET /api/subscriptions`, `GET /api/subscriptions/{id}/resource-groups`, `GET /api/subscriptions/{id}/resource-groups/{name}/resources`; require `JIT.requester`; protected resource groups are hidden from the list and their resources return 403 |
| `src/http/validate.js` | Route parameter validation (subscription GUID, resource group name rules) → 400 |
| `src/http/armResponse.js` | Maps Azure errors: 403/404 → 404 (no existence leak), others → 502 |
| `src/jit/assignableRoles.js` | Allow-list of Azure roles users may request, with a maximum duration each (must match `infra/role_assignments.tf` locals) |
| `src/functions/assignableRoles.js` | `GET /api/assignable-roles`: the allow-list, for the client form; requires `JIT.requester` |
| `src/jit/validateRequest.js` | Request body validation: allowed fields, scope inside the selected resource group, role in the allow-list, hours, justification |
| `src/jit/handleAccessRequest.js` | Stores a `pending` request for the token's user (no access granted yet); returns the existing pending request for the same resource and role (200) instead of a duplicate; 201 / 200 / 400 / 403 / 500 / 502 |
| `src/jit/accessRequest.js` | Builds the request document ([decision 3](docs/decisions/0003-access-request-document.md)): 24 h pending lifetime, duplicate rule |
| `src/azure/cosmos.js`, `src/azure/requestStore.js` | Cosmos DB client (emulator key locally, managed identity in Azure); save a request, list a requester's pending requests (single partition) |
| `src/azure/roleAssignments.js` | Creates the Azure role assignment, expiry stored in its description (`jit:v1;expiresAt=…;requestedBy=…`); used again once approval exists |
| `src/jit/protectedScopes.js` | Reads `PROTECTED_RESOURCE_GROUP_IDS`, matches scopes against it (case-insensitive, resource group and everything inside), `misconfigured` / `scope_not_requestable` responses |
| `src/functions/myRequests.js`, `src/jit/listMyRequests.js` | `GET /api/me/requests?continuationToken=…`: the caller's own requests (from the token's `oid`, single partition), newest first, 20 per page; a pending request past its 24 h is shown as `expired`; requires `JIT.requester` |
| `src/functions/requests.js` | `POST /api/requests`: requires `JIT.requester`; body `{ subscriptionId, resourceGroup, resourceId?, roleId, hours, justification }` |
| `src/jit/expiry.js` | Reads the expiry from a `jit:` description and selects the assignments to remove (expired or unreadable expiry) |
| `src/jit/cleanup.js` | Lists assignments per subscription, deletes the selected ones one by one, logs a summary |
| `src/functions/cleanupExpiredAssignments.js` | Timer trigger, every 5 minutes: runs the cleanup |
| `test/verifyToken.test.js` | Token validation tests with locally signed tokens (`npm test`) |
| `test/validate.test.js`, `test/armResponse.test.js` | Parameter validation and Azure error mapping |
| `test/validateRequest.test.js`, `test/handleAccessRequest.test.js`, `test/roleAssignments.test.js` | Request validation, assignment flow and error mapping, description format |
| `test/authorized.test.js` | 401 / 403 / allowed cases of the `authorized` wrapper |

Functions use `authLevel: "anonymous"` (no function keys): every endpoint authenticates with the Bearer token instead.

Look up any Entra error: `https://login.microsoftonline.com/error?code=<number>`.

## Infrastructure (Terraform)

`infra/` creates the API's Azure resources: resource group, storage account, Flex Consumption plan (`FC1`, pay per execution), Linux Node 22 Function App with a system-assigned managed identity, the identity's **Reader** and conditional **RBAC Administrator** roles on each requestable subscription, and Application Insights backed by a Log Analytics workspace (30-day retention, 0.1 GB/day cap) for the Function App's logs. The code is deployed separately.

```bash
cd infra
cp terraform.tfvars.example terraform.tfvars   # fill subscription_id, tenant_id, api_client_id
terraform init
terraform plan
terraform apply

cd ../api
npm ci --omit=dev
func azure functionapp publish $(terraform -chdir=../infra output -raw function_app_name)
```

The Function App and storage account names are fixed (`function_app_name`, `storage_account_name` in `variables.tf`), so the API URL never changes: `https://func-jit-api.azurewebsites.net`. The client reads the API URL from `VITE_API_BASE_URL`: `client/.env.production` for builds, `client/.env` (`http://localhost:7071`) in development.

`terraform.tfstate` and `terraform.tfvars` are gitignored: the state holds secrets (storage keys) in plain text.

Application Insights creates an `Application Insights Smart Detection` action group in the resource group by itself. Terraform does not manage it, and refuses to delete a resource group that still contains resources, so delete it before destroying:

```bash
az monitor action-group delete -g just-in-time-access-rg -n "Application Insights Smart Detection"
terraform destroy
```

## Build

```bash
cd client && npm run build   # outputs client/dist/ (index.html + redirect.html)
cd api && npm test
```

## Access expiry

There is no PIM (it requires Entra ID P2). Assignments are normal Azure role assignments whose description holds the expiry. The `cleanupExpiredAssignments` timer function runs every 5 minutes (`0 */5 * * * *`), scans the role assignments of every subscription the API identity can read, and deletes those whose description starts with `jit:` and whose expiry has passed or cannot be read. Other assignments are never touched. Access therefore ends up to 5 minutes after `expiresAt`, and never ends while the job is down: watch for the `JIT cleanup: {...}` summary log.

Timer triggers need `AzureWebJobsStorage` (schedule status and a lock so only one instance runs the job). Locally, run [Azurite](https://learn.microsoft.com/azure/storage/common/storage-use-azurite) in a third terminal:

```bash
npm install -g azurite
azurite --silent --location ~/.azurite
```

Run the job immediately instead of waiting: `curl -X POST http://localhost:7071/admin/functions/cleanupExpiredAssignments -H "Content-Type: application/json" -d "{}"`. Locally it runs as your `az login` identity and really deletes expired `jit:` assignments.
