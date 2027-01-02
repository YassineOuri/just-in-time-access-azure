# Just-in-time access for Azure

Self-service, time-limited and approved Azure RBAC access, without Privileged Identity Management licences.

## The problem

Cloud teams tend to keep **standing privileged access**: developers and operators hold Contributor on resource groups or subscriptions permanently, because asking for access each time is slow and removing it afterwards is easy to forget. Every permanent role is attack surface (a stolen account keeps all its rights), a finding in access reviews (ISO 27001, SOC 2), and a break of the least-privilege principle.

Microsoft's answer is **Privileged Identity Management (PIM)**: eligible roles that users activate for a few hours, with approval and audit. PIM requires a **Microsoft Entra ID P2 licence for every user involved**, which small teams, startups and sandboxes on the free tier usually do not have. Without it, access is granted by hand, forever, with no record of who asked, why, or who agreed.

## The solution

A small web app that brings the core of PIM to the Entra ID free tier:

1. A user signs in with their organisation account and **requests** a role (Reader, Website Contributor or Contributor) on a subscription, resource group or single resource, for a limited number of hours, with a justification.
2. Another person holding the **approver** role reviews it and approves or rejects it. Nobody can approve their own request.
3. On approval, the app creates a normal Azure role assignment that carries its expiry.
4. Need more time? The user **extends** the grant: up to 1 h is applied at once (once per grant), longer goes to an approver, at most twice. The same role assignment gets a later end, so access never drops.
5. A scheduled job **removes expired assignments** automatically, every 5 minutes.
6. Every request, review, extension and removal is **recorded**: request documents in Cosmos DB, application logs in Application Insights, every role change in the Azure Activity Log.

Guard rails: only an allow-list of roles can be requested (never Owner or User Access Administrator), each with a maximum duration; a role the user already holds (directly, inherited from a parent scope or through a group) cannot be requested again; the app's own resource group can never be requested; the app's identity is limited by an ABAC condition to creating and deleting exactly those roles for users.

**Status:** deployed; the full lifecycle works end to end: sign-in, resource picker, request submission with the existing-access check, "My requests", extensions, the approver queue with approve and reject, the approver's review history, the role grant, expiry cleanup and the request sweep. Reviewer and expiry notifications, an audit view and a monitoring dashboard are next.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    SPA["Vue SPA<br/>MSAL"]
  end
  subgraph Entra["Microsoft Entra ID"]
    AppReg["just-in-time-app<br/>(SPA)"]
    ApiReg["just-in-time-api<br/>roles: JIT.requester, JIT.approver"]
  end
  subgraph Sub["Requestable subscription"]
    subgraph RG["just-in-time-access-rg (protected)"]
      Func["func-jit-api<br/>Azure Functions (Flex)<br/>managed identity"]
      Cosmos[("cosmos-jit<br/>Cosmos DB, pk /requesterId")]
      Storage["stjit<br/>code + timer lock"]
      SB[["sb-jit / jit-requests<br/>Service Bus queue (Basic)"]]
      AppI["appi-jit-api<br/>Application Insights"]
      LAW["log-jit-api<br/>Log Analytics"]
    end
    Targets["Requestable resource groups<br/>jit: role assignments"]
    Activity["Activity Log"]
  end

  SPA -- "sign-in" --> AppReg
  SPA -- "Bearer token" --> Func
  Func -. "verify token (JWKS)" .-> ApiReg
  Func == "requests, reviews" ==> Cosmos
  Func == "check, grant, extend, remove expired" ==> Targets
  Func --> Storage
  Func == "pending request IDs" ==> SB
  Func -- "logs" --> AppI --> LAW
  Targets -. "audit" .-> Activity
```

Thick arrows are calls made as the Function App's managed identity. A diagram with the Azure icons is kept alongside the project as an artifact.

| Component | Role |
|---|---|
| `client/` (Vue 3, Vite, MSAL browser v5) | Sign-in, resource picker, request form, "My requests" with extensions, approver queue and review history, toasts |
| `api/` (Azure Functions, Node 22, v4 model) | Validates Entra access tokens, lists resources, stores and reviews requests, grants and removes role assignments, cleanup timer |
| Cosmos DB for NoSQL (free tier) | One document per request, partitioned by requester |
| Service Bus (Basic tier) | Queue of pending request IDs waiting to be notified to approvers; keys disabled |
| Managed identity | The only Azure identity the API uses: no secrets stored anywhere |
| `infra/` (Terraform, azurerm 4) | Every Azure resource and role assignment above |

### Managed identity permissions

| Role | Scope | Used for |
|---|---|---|
| Reader | Each requestable subscription | Picker listings, cleanup scan |
| Role Based Access Control Administrator, with an ABAC condition | Each requestable subscription | Create and delete only the 3 allowed roles, for users only |
| Cosmos DB Built-in Data Contributor (data plane) | `cosmos-jit` account | Read and write request documents |
| Azure Service Bus Data Sender and Data Receiver | The `jit-requests` queue only | Queue notifications, and read them in the notification function |

### Decisions

| # | Decision |
|---|---|
| [1](docs/decisions/0001-block-self-escalation-in-code.md) | Block requests on the app's own resource group in code; move the app to its own subscription later |
| [2](docs/decisions/0002-store-requests-in-cosmos-db.md) | Cosmos DB for NoSQL, free tier, partition key `/requesterId`, keyless access |
| [3](docs/decisions/0003-access-request-document.md) | Request document; requests are stored `pending`, 24 h lifetime, duplicates return the existing request |
| [4](docs/decisions/0004-approver-role-and-separation-of-duties.md) | `JIT.approver` app role, no self-approval, approval recorded before acting, ETag concurrency |
| [5](docs/decisions/0005-existing-access-and-extensions.md) | Refuse requests for a role already held (direct, inherited, group) by asking Azure; extend a grant on the same assignment (automatic when short, at most 2); deterministic extension IDs instead of a lock; cleanup re-reads before deleting |
| [6](docs/decisions/0006-reviewer-notifications-service-bus.md) | Reviewer notifications go through a Service Bus queue (Basic tier): persistent delivery with retries and dead-lettering, native trigger on Flex Consumption, fractions of a cent per month; Redis Pub/Sub rejected (hourly cost, no trigger on Flex, messages lost without a listener) |

## How it works

### Request lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending: POST /api/requests
  pending --> approving: approve (ETag guard)
  approving --> active: role created
  approving --> pending: Azure fails
  pending --> rejected: reject, or auto-rejected on approval
  pending --> expired: 24 h without review
  active --> active: extension (same assignment, later end)
  active --> expired: cleanup removes the role
```

An extension is its own document (`kind: "extension"`) that follows the same `pending → approving → active` path, or goes straight to `approving` when it is at most 1 h, the grant's first automatic extension and the access is still running. Once applied, it moves the end date of the grant's existing role assignment.

### Authentication and authorisation

- The SPA signs in with a popup (`loginPopup`) and asks for a token for the API (`api://<api-client-id>/access_as_user`).
- Every API endpoint verifies the token itself (signature against Entra's JWKS, issuer, audience, expiry, scope), then checks the app role it needs: 401 without a valid token, 403 without the role. Functions use `authLevel: "anonymous"` because the Bearer token replaces function keys.
- The user's identity is always the token's `oid`, never a value from the request body or URL.

### Reviewer notifications

Approvers are told about new requests without opening the app ([decision 6](docs/decisions/0006-reviewer-notifications-service-bus.md)). The work is asynchronous so the requester never waits for an email:

1. The request (or a pending extension) is saved in Cosmos DB with `isNotificationSent: false`.
2. The API sends a message holding only its `id` and `requesterId` to the `jit-requests` Service Bus queue, then sets `isNotificationSent: true`. A failure here is logged and never fails the request.
3. Every sweep run sends again for `pending` requests created more than 2 minutes ago and still at `false`: Cosmos DB is the outbox, so a message the API could not send is not lost.
4. A queue-triggered function reads the request again from Cosmos DB, skips it if it is no longer `pending`, and notifies the users who hold `JIT.approver`, except the requester. Service Bus retries it up to 10 times, then moves it to the dead-letter queue. *(In progress; the email channel is still to be chosen.)*

### Access expiry

There is no PIM, so assignments are normal Azure role assignments whose description holds the expiry: `jit:v1;expiresAt=<UTC>;requestedBy=<oid>`. The `cleanupExpiredAssignments` timer (`0 */5 * * * *`) scans the role assignments of every subscription the API identity can read and deletes those whose description starts with `jit:` and whose expiry has passed or cannot be read, after reading each one again just before deleting it, so an assignment extended since the scan is kept. Other assignments are never touched. Access therefore ends up to 5 minutes after its expiry, and never ends while the job is down: watch for the `JIT cleanup: {...}` summary log.

Right after the cleanup, the same timer sweeps the stored requests (`jit/sweep.js`):

- `approving` for more than 5 minutes (the approval crashed midway): the role assignment is read by its predictable ID, then the request becomes `active` if it exists for the requester, or `pending` again if it does not. For an extension the assignment always exists, so its end date is compared with the planned end written before the Azure call;
- `active` past `accessExpiresAt`: `expired` once the role assignment is gone, otherwise left as is for the next run;
- `pending` past `requestExpiresAt`: `expired`.

Every write is conditional on the document's ETag, so a request changed meanwhile is skipped. The run ends with a `JIT sweep: {...}` summary log.

### API endpoints

| Endpoint | Role | What it does |
|---|---|---|
| `GET /api/me` | any signed-in user | The validated user's `oid`, `tid`, roles and scopes |
| `GET /api/subscriptions`, `…/{id}/resource-groups`, `…/resource-groups/{name}/resources` | `JIT.requester` | Picker listings; protected resource groups are hidden and their resources return 403 |
| `GET /api/assignable-roles` | `JIT.requester` | The role allow-list with maximum durations |
| `POST /api/requests` | `JIT.requester` | Stores a `pending` request; returns the existing one (200, `existing: true`) instead of a duplicate; 409 `already_assigned` with its `source` (`jit`, `direct`, `inherited`, `group`) when Azure shows the requester already holds the exact role on that scope or a parent, directly or through a group; 502 if that check cannot run |
| `POST /api/requests/{id}/extend` | `JIT.requester` | Extends one of your `active` grants by `{ hours, justification }`, counted from its current end. Applied at once when it is at most 1 h, the grant's first automatic extension and the access has not ended; otherwise stored `pending` for an approver. At most 2 applied extensions per grant (409 `extension_limit_reached`); the same role assignment is updated, so access never drops |
| `GET /api/me/requests?continuationToken=…` | `JIT.requester` | The caller's requests, newest first, 20 per page |
| `GET /api/approvals?continuationToken=…` | `JIT.approver` | Other users' pending requests, oldest first, with requester and justification |
| `GET /api/approvals/history?filter=all\|approved\|rejected&continuationToken=…` | `JIT.approver` | Requests and extensions the caller reviewed, most recent first, with their current status and rejection reason (automatic rejections included, since they carry the approver who clicked) |
| `POST /api/approvals/{requesterId}/{id}/reject` | `JIT.approver` | Rejects with an optional `{ reason }`; own requests 403, already reviewed 409 |
| `POST /api/approvals/{requesterId}/{id}/approve` | `JIT.approver` | Records the approval, creates the role assignment (named after the request), marks the request `active`; rolls back to `pending` if Azure fails (502). Auto-rejects with a reason when the requester already holds the role or today's configuration forbids the grant |

### Code map

**Client (`client/src/`)**

| File | Role |
|---|---|
| `auth/msalConfig.js`, `auth/msal.js`, `main.js` | MSAL configuration (single-tenant authority, `sessionStorage` cache, Graph and API scopes), the single `PublicClientApplication`, `await msal.initialize()` before mounting Vue |
| `../redirect.html` | MSAL v5 redirect bridge: receives the popup response and forwards it to the main window |
| `App.vue` | Sign in, session restore (`acquireTokenSilent`), app-only sign out (`clearCache`); sidebar layout with Request access, My requests, user and Sign out |
| `components/AccessPicker.vue` | Subscription → resource group → service selects, role, duration and justification, per-field errors |
| `components/MyRequests.vue` | The user's requests with status chips, Load more (continuation token), Refresh |
| `components/ReviewHistory.vue` | The approver's own decisions, filterable by All / Approved / Rejected |
| `components/Approvals.vue` | Approver queue: confirm-to-approve, inline reject reason, outcome toasts, pending count |
| `components/ToastStack.vue`, `ui/toasts.js` | Toasts: success and info close after 6 s, errors stay until dismissed |
| `auth/api.js`, `auth/graph.js` | API calls with an access token; group names from Microsoft Graph |
| `azure/resourceTypes.js`, `ui/format.js` | Readable resource type names (`Microsoft.Web/sites` + `kind`), scope and date formatting |
| `auth/errors.js`, `auth/jwt.js`, `auth/claims.js`, `auth/logResult.js` | Readable MSAL/AADSTS errors; dev-only console tables of the decoded tokens |

**API (`api/src/`)**

| File | Role |
|---|---|
| `auth/verifyToken.js`, `auth/authorized.js`, `auth/roles.js` | Token validation, 401/403 wrapper, app role names |
| `azure/arm.js`, `http/armResponse.js` | Azure Resource Manager listings with the managed identity; ARM 403/404 → 404 (no existence leak), others → 502 |
| `azure/roleAssignments.js` | Create, list and delete role assignments; `jit:` description format |
| `azure/cosmos.js`, `azure/requestStore.js` | Cosmos client (emulator key locally, managed identity in Azure); save, point read with ETag, conditional replace, per-requester and review listings |
| `http/validate.js` | GUID, resource group name and continuation token validation |
| `jit/assignableRoles.js` | Role allow-list with maximum durations (must match the Terraform locals) |
| `jit/protectedScopes.js` | `PROTECTED_RESOURCE_GROUP_IDS` parsing and matching; fail closed when misconfigured |
| `jit/validateRequest.js`, `jit/accessRequest.js`, `jit/handleAccessRequest.js` | Request validation, request document and statuses, `POST /api/requests` |
| `jit/extensions.js`, `jit/extendAccess.js`, `jit/handleExtensionRequest.js` | Extension rules (limits, automatic path, new end), applying an extension to the existing assignment, `POST /api/requests/{id}/extend` |
| `jit/existingAccess.js` | Decides whether an existing role assignment (direct, inherited from a parent scope or a management group, or through a group) already covers a request |
| `jit/listMyRequests.js`, `jit/review.js`, `jit/reviewRequests.js` | "My requests"; review rules (self-review, status, expiry, grant re-check) and transitions; review list and rejection |
| `jit/expiry.js`, `jit/cleanup.js` | Expiry parsing and the cleanup routine |
| `jit/sweep.js` | Status sweep: stuck approvals, expired access, unreviewed requests |
| `functions/*.js` | HTTP routes and the timer trigger |

`api/test/` holds the unit tests (`npm test`, Node's built-in test runner).

## What you get

- **Requesters**: pick a subscription, resource group or service from what the app can see, choose a role and a duration within its limit, explain why; follow the request in "My requests" (pending, approved, rejected with the reviewer's reason, expired). An active grant shows how many extensions are left and whether one would apply instantly; "Extend" opens an inline form (extra hours and a reason), and asking again for a role already held through the app offers "Extend" from the notification instead.
- **Approvers**: an "Approvals" view, shown only to `JIT.approver` and with a pending count in the sidebar, lists other people's pending requests oldest first with who asked, what, for how long and why. Approving takes a second confirmation click ("Grant Reader on rg-dev for 2 h to Alex?") because it creates real access; rejecting opens an inline reason field shown to the requester. The card leaves the queue after the action and a toast gives the outcome, including automatic rejections and requests another approver handled first. Extensions carry an "Extension +2 h" label with the current end and the expected new one. A "Review history" view lists every request and extension they approved or rejected, newest first, with the outcome, the current status (active, ended) and the reason for rejections.
- **Operators**: structured logs in Application Insights, for example every removal by the cleanup job:

  ```kusto
  traces
  | where message startswith "Removed jit assignment" or message startswith "JIT cleanup" or message startswith "JIT sweep"
  | project timestamp, severityLevel, message
  | order by timestamp desc
  ```

  and an independent record of every role change in the Activity Log (`Microsoft.Authorization/roleAssignments/write` and `/delete`).

### Known limitations

**Security model**
- **Self-escalation guard lives in code.** When the subscription that hosts the app is requestable, Contributor on the app's resource group would let a user deploy code that runs as the managed identity. The API refuses requests on that resource group; isolating the app in a non-requestable subscription is the stronger fix ([decision 1](docs/decisions/0001-block-self-escalation-in-code.md)).
- **Removing an app role is not instant.** `JIT.requester` and `JIT.approver` are read from the access token, so a role removed in Entra ID keeps working until the token expires (about an hour).
- **Roles are assigned person by person.** On the Entra ID free tier, app roles cannot be assigned to groups.

**Access timing**
- **Access ends up to 5 minutes late**, at the cleanup's next run, and **never ends while the cleanup is down**. An alert on the `JIT cleanup` log is planned.
- **The cleanup's re-read narrows a race, it does not close it.** ARM has no conditional delete, so an extension landing in the milliseconds between the re-read and the delete could still be cut.

**Existing access check**
- **Only the exact role is compared.** Holding Owner does not block a request for Reader: proving that one role includes another means comparing permissions, not IDs. The cost is a redundant grant that an approver still reviews and that expires on its own.
- **Every submission calls Azure.** If role assignments cannot be read (throttling, outage), requests are refused until Azure answers.
- **A grant approved in the last minutes may not be detected yet.** Listing role assignments in ARM is eventually consistent: observed in production, a developer re-requesting the same role 98 seconds after approval was accepted, and the same check refused it a few minutes later. The duplicate still cannot be granted (approval rejects it automatically with "Already assigned"), so the cost is a wasted review. Checking our own active grants in Cosmos DB first would close it; not done for now.

**Notifications**
- **A notification can be sent twice.** If the message reaches Service Bus but recording `isNotificationSent` fails, the sweep sends it again; the Basic tier has no duplicate detection. The notification function will skip requests that are no longer pending, but two emails for the same pending request remain possible.
- **Locally, the app and the deployed function share the same queue.** Both consume it; stop one while testing the other.
- **Approvers are looked up in Microsoft Graph for every notification**, two calls each, with no cache. Fine at this volume; a cache in front of the lookup is the next step if requests grow to hundreds a minute.
- **A role assigned or removed moments ago may be missed.** Graph's list of app role assignments is eventually consistent, like the ARM role assignment lists.
- **Approvers without an email address in Entra ID are skipped**, with a warning in the logs.

**History and audit**
- **A failed approval leaves no trace in the reviewer's history.** When Azure refuses the grant, the request goes back to `pending` and its reviewer is cleared; the attempt remains only in the logs (`Role assignment failed…`).
- **Automatic extensions belong to no approver.** They appear in the requester's "My requests" but in nobody's review history; the planned audit view will list them.
- **Reviewer lists cost more as data grows.** The approval queue and the review history query across every requester's partition; fine at this scale, a reviewer-partitioned copy fed by the change feed is the next step.

**Minor**
- **Double-clicking Extend** on a 1-hour extension shows "Already waiting for approval" on the second click even though the first one was applied at once; refreshing shows the real status.

**Still to verify on the real account**
- Updating the description of an existing role assignment through PUT, which extensions rely on. If Azure refused it, extensions would fail safely (502, or back to `pending`).
- Detection of a role held through a group.
- Page size with `ORDER BY` in Cosmos DB (the emulator ignores it).

## Setup and deployment

### Requirements

- Node.js 20.19+ or 22.12+
- Azure Functions Core Tools v4 (`npm i -g azure-functions-core-tools@4`)
- Docker (Cosmos DB emulator) and Azurite (`npm i -g azurite`) for local development
- Terraform and the Azure CLI for deployment
- An Entra ID tenant where you can create app registrations, and a subscription where you are Owner (or User Access Administrator)

### 1. App registrations (Entra ID)

Two registrations: one for the SPA, one for the API. The API registration is the API's identity: the SPA requests tokens for it, and the API only accepts tokens issued for it.

**API: `just-in-time-api`**

1. **New registration**, single tenant, **no redirect URI**
2. **Manifest**: `api.requestedAccessTokenVersion` → `2`
3. **Expose an API**: Application ID URI `api://<api-client-id>`, scope `access_as_user` (Admins and users)
4. **Expose an API** → **Authorized client applications**: add the SPA's client ID with the `access_as_user` scope
5. **App roles**: create `JIT.requester` (can request access) and `JIT.approver` (can approve or reject other people's requests). Allowed member types: Users/Groups; values are case-sensitive and must match `api/src/auth/roles.js`. Assign them in **Enterprise applications** → `just-in-time-api` → **Users and groups** (assigning groups needs Entra ID P1/P2; otherwise assign users). A user can hold both roles, but nobody can approve their own request
6. Copy the Application (client) ID → `API_CLIENT_ID` (api) and `VITE_API_CLIENT_ID` (client)

**SPA: `just-in-time-app`**

1. **New registration**, single tenant
2. Redirect URI: platform **Single-page application (SPA)**, URI `http://localhost:5173/redirect.html` (not **Web**, otherwise `AADSTS9002326`)
3. **API permissions**: add the permissions below, then **Grant admin consent for <tenant>**
4. Copy the Application (client) ID → `VITE_MSAL_CLIENT_ID`, and the Directory (tenant) ID → `VITE_MSAL_TENANT_ID` (client) and `TENANT_ID` (api)

No client secret is needed: a browser app is a public client.

| API | Permission (delegated) | Admin consent | Why |
|---|---|---|---|
| Microsoft Graph | `User.Read` | No | Sign in and read the signed-in user's profile |
| Microsoft Graph | `GroupMember.Read.All` | **Yes** | Read the user's group names (`GET /me/memberOf`); with `User.Read` only, groups come without `displayName` |
| `just-in-time-api` | `access_as_user` | No | Call the API on behalf of the signed-in user |

`openid`, `profile` and `offline_access` are added automatically by MSAL. `Group.Read.All` is a different, broader permission and does not satisfy a request for `GroupMember.Read.All`. Without admin consent, sign-in shows "Admin approval required" (`AADSTS65001`). Look up any Entra error at `https://login.microsoftonline.com/error?code=<number>`.

### 2. Run locally

Three background services and two terminals.

```bash
azurite --silent --location ~/.azurite
docker run --detach --name cosmos-emulator -p 8081:8081 -p 1234:1234 mcr.microsoft.com/cosmosdb/linux/azure-cosmos-emulator:vnext-preview

cd api
npm install
cp local.settings.example.json local.settings.json   # then fill TENANT_ID, API_CLIENT_ID, PROTECTED_RESOURCE_GROUP_IDS
npm run cosmos:init   # creates the jit database and requests container in the emulator, once per emulator container
npm start             # http://localhost:7071

cd client
npm install
cp .env.example .env  # then fill the three IDs
npm run dev           # http://localhost:5173
```

The client port is fixed (`strictPort`) because it is part of the registered redirect URI; restart `npm run dev` after editing `.env`. The client calls the local Functions host directly (`VITE_API_BASE_URL=http://localhost:7071`), allowed by `Host.CORS` in `local.settings.json`. The emulator's Data Explorer is at http://localhost:1234.

Locally the API runs as your `az login` identity (`DefaultAzureCredential`), so it sees and can do what you can, not what the managed identity can. The cleanup job can be run immediately with `curl -X POST http://localhost:7071/admin/functions/cleanupExpiredAssignments -H "Content-Type: application/json" -d "{}"`; it really deletes expired `jit:` assignments.

**API settings** (`api/local.settings.json` → `Values` locally; Function App app settings in Azure, written by Terraform)

| Setting | Value |
|---|---|
| `TENANT_ID` | Directory (tenant) ID |
| `API_CLIENT_ID` | Application (client) ID of `just-in-time-api` |
| `AzureWebJobsStorage` | `UseDevelopmentStorage=true` locally (Azurite), the storage account connection string in Azure. Timer triggers need it for their schedule and lock |
| `COSMOS_ENDPOINT` | `http://localhost:8081` locally (emulator), the account endpoint in Azure |
| `ServiceBusConnection__fullyQualifiedNamespace` | The Service Bus host, e.g. `sb-jit.servicebus.windows.net`. No key: the API and the queue trigger sign in with the managed identity in Azure and with your `az login` locally, which needs Azure Service Bus Data Sender and Data Receiver on the queue. If it is missing, requests still work and notifications are skipped with a warning |
| `SERVICE_BUS_QUEUE_NAME` | The queue name, `jit-requests` |
| `COSMOS_KEY` | Local only: the emulator's well-known key. When set, the API uses it; otherwise it signs in with `DefaultAzureCredential` (the Azure account rejects keys) |
| `PROTECTED_RESOURCE_GROUP_IDS` | Comma-separated full resource group IDs nobody can request access to, by default the app's own resource group. `none` to protect nothing on purpose. Missing, empty or malformed → listings and requests fail with `500 misconfigured` |

### 3. Deploy to Azure

`infra/` creates the resource group, storage account, Flex Consumption plan (`FC1`), Node 22 Function App with a system-assigned managed identity, Cosmos DB free-tier account with its database and container, Application Insights with a Log Analytics workspace (30-day retention, 0.1 GB/day cap), and the identity's role assignments on each subscription listed in `requestable_subscription_ids`.

```bash
cd infra
cp terraform.tfvars.example terraform.tfvars   # fill subscription_id, tenant_id, api_client_id, requestable_subscription_ids
terraform init
terraform plan
terraform apply

cd ../api
npm ci --omit=dev
func azure functionapp publish func-jit-api
npm install

cd ../client
npm run build   # client/dist/ (index.html + redirect.html)
```

- Names are fixed in `variables.tf` (`func-jit-api`, `stjit`, `cosmos-jit`), so the API URL never changes: `https://func-jit-api.azurewebsites.net`. The client reads it from `client/.env.production`.
- Add or remove a subscription in `requestable_subscription_ids` to open or close it. Reader only drives what the picker shows; RBAC Administrator is what lets the API create and delete assignments, so both always cover the same scopes.
- Keys are disabled on the Cosmos account. To read requests in the portal's Data Explorer, grant yourself the Data Reader role:

  ```bash
  az cosmosdb sql role assignment create --account-name cosmos-jit --resource-group just-in-time-access-rg \
    --role-definition-id 00000000-0000-0000-0000-000000000001 \
    --principal-id $(az ad signed-in-user show --query id -o tsv) --scope "/"
  ```

- `terraform.tfstate` and `terraform.tfvars` are gitignored: the state holds secrets (storage keys) in plain text.
- Application Insights creates an `Application Insights Smart Detection` action group that Terraform does not manage; delete it before `terraform destroy`:

  ```bash
  az monitor action-group delete -g just-in-time-access-rg -n "Application Insights Smart Detection"
  terraform destroy
  ```

### Tests

```bash
cd api && npm test
```

## Business value

- **Smaller attack surface**: privileged access exists only while someone needs it and disappears on its own; a compromised account holds no standing Contributor rights.
- **Least privilege by default**: a short allow-list of roles with maximum durations, scoped down to a single resource when needed; Owner and role-management roles can never be requested.
- **Accountability**: every access has a requester, a justification, an approver and an end date, backed by the Activity Log; this is the evidence access reviews and audits ask for.
- **Cost**: runs on the Entra ID free tier and near-zero Azure cost (Flex Consumption billed per execution, Cosmos DB free tier, capped log ingestion), instead of a P2 licence per user.
- **Self-service without bottlenecks**: requesters pick from what exists instead of writing tickets; approvers see a queue with everything they need to decide.
- **No secrets to manage**: the API authenticates to Azure and Cosmos DB with its managed identity only.

## What I learned

- **Entra ID and MSAL**: app registrations vs service principals, single-tenant authorities, SPA redirect URIs and the MSAL v5 redirect bridge, ID vs access tokens, v2 tokens (`aud`, `azp`, `iss`, `oid`), app roles, delegated permissions and admin consent.
- **Protecting an API**: validating JWTs myself (JWKS, issuer, audience, scope), 401 vs 403, identity always taken from the token, never from the request.
- **Azure RBAC**: scopes and inheritance, control plane vs data plane, allow-lists over deny-lists, ABAC conditions on role assignments, why hiding a resource is not restricting it, and self-escalation through a managed identity.
- **Managed identities**: keyless access to ARM and Cosmos DB, `DefaultAzureCredential`, and why local runs use my own rights instead of the app's.
- **Azure Functions**: the v4 Node programming model, Flex Consumption, timer triggers (NCRONTAB, singleton lock in storage, `isPastDue`), CORS, deployment.
- **Cosmos DB**: partition key design from access patterns, point reads vs cross-partition queries, RUs, free tier vs serverless, continuation tokens, optimistic concurrency with ETags, data-plane RBAC with keys disabled, the emulator's gaps.
- **Observability**: Application Insights and Log Analytics, KQL (`parse`, `extract`), daily caps, and the Activity Log as an independent audit trail.
- **Terraform**: providers, variables vs locals, data sources, `for_each`, drift and refresh, import, and resources Azure creates on its own.
- **Azure role assignments in depth**: the `assignedTo()` filter (inherited and group roles in one call), why "Owner includes Reader" is a permissions comparison and not an ID comparison, and updating an assignment in place by reusing its name.
- **Concurrency without locks**: naming things deterministically (role assignment = request ID, extension = UUID v5 of grant + sequence) so the platform refuses duplicates; a name must be unique per intention, so its counter only ever goes up, separate from the counter that enforces a limit.
- **Recovery needs evidence**: when a crash can leave "did it happen?" unanswered, write what you expect to see (the planned end) before acting, so a background job can compare and decide.
- **Design habits**: fail closed, record intent before acting, re-validate at the moment of acting, idempotent operations, and writing decisions down as ADRs.
