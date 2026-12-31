# 3. Access request document and pending-first flow

- Status: accepted
- Date: 2026-12-31
- Builds on: [2. Store access requests in Cosmos DB](0002-store-requests-in-cosmos-db.md)

## Context

`POST /api/requests` used to create the Azure role assignment immediately. With an approval workflow coming, a request must exist on its own, before any access is granted, and keep its full history for the audit log.

## Decision

### Flow

`POST /api/requests` validates the request, refuses protected scopes, and stores it with status `pending`. It no longer grants anything: the role assignment will be created when a reviewer approves the request. Until the approval workflow exists, no access is granted through the app.

### Document

One document per request in the `requests` container, camelCase like the rest of the code, so the property matches the partition key path `/requesterId` exactly (a document without that exact property would land in an empty partition key value without any error).

| Field | Set when | Meaning |
|---|---|---|
| `id` | Request | Request ID (random UUID); Cosmos requires `id`, so there is no separate `requestId` |
| `requesterId` | Request | Requester's `oid` from the token; partition key |
| `subscriptionId` | Request | Subscription of the scope, for filtering |
| `resource` | Request | Full scope requested: resource group ID or resource ID |
| `roleId`, `roleName` | Request | Requested role from the allow-list |
| `hours` | Request | Requested duration; the access expiry is computed when access is granted, not when it is requested |
| `justification` | Request | Trimmed justification |
| `status` | Request, then each transition | `pending` on creation; later transitions are defined with the approval workflow |
| `reviewerId` | Review | Reviewer's `oid`, `null` until reviewed |
| `isNotificationSent` | Notification | `false` until reviewers are notified |
| `createdAt` | Request | UTC ISO timestamp |
| `requestExpiresAt` | Request | `createdAt` + 24 h: when a pending request that nobody reviewed stops being valid |
| `accessExpiresAt` | Grant | Grant time + `hours`, `null` until granted |
| `assignmentId` | Grant | Azure role assignment ID, `null` until granted; links the request to the real access, the cleanup job and the Activity Log |

### Pending request lifetime: 24 hours

Access is usually needed the same day; a request that waited longer is likely stale. Fixed in code (`REQUEST_TTL_HOURS`).

### Duplicate requests: return the existing one

If the requester already has a `pending`, unexpired request for the same `resource` and role (case-insensitive), `POST` returns that request with `200` instead of creating a new one (`201`). Submitting twice is idempotent. The lookup stays inside the requester's partition. Two simultaneous submissions can both pass the check and create two requests; that race is accepted at this scale.

## Consequences

- The UI must stop saying "granted" after a request and show "pending" instead.
- No 409 `already_assigned` at request time any more: that check moves to the grant step.
- The order of writes between Cosmos and Azure (grant the role, update the document) is decided with the approval workflow, where both writes happen.
