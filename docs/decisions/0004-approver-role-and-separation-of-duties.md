# 4. Approver role, separation of duties and approval flow

- Status: accepted
- Date: 2027-01-01
- Builds on: [3. Access request document](0003-access-request-document.md)

## Context

Requests are stored as `pending` and nothing grants access until someone reviews them. The API needs to know who may review, and must stop a reviewer from granting access to themselves.

The tenant is on the Entra ID free tier.

## Options for identifying approvers

| Option | How the API knows | Licence | Trade-offs |
|---|---|---|---|
| App role `JIT.approver` assigned to users | `roles` claim | Free | Same mechanism as `JIT.requester`, defined by the app, no tenant IDs in configuration; assigned person by person |
| App role assigned to a group | `roles` claim, expanded from group membership | Entra ID P1/P2 | Cleanest at scale, not available on the free tier |
| Groups claim | `groups` claim (group object IDs) checked against a setting | Free | Group-based without a licence, but ties the API to a tenant GUID, breaks past 200 groups (overage needs a Graph call), larger tokens |

## Decision

- Approvers are identified by the app role **`JIT.approver`**, assigned to users. The API checks it with the existing `authorized(handler, { role })` wrapper, like `JIT.requester`.
- **No self-approval**: a reviewer whose `oid` equals the request's `requesterId` is refused (403), whatever roles they hold.
- A user **may hold both roles**: people in a small team review each other's requests.

## Approval flow

### Statuses

```
pending ──approve──► approving ──► active ──cleanup──► expired
   │                    └── Azure fails ──► pending
   ├──reject──► rejected
   └──24 h without review──► expired
```

`approving` is transient: it normally lasts less than a second.

### Order of writes: record the approval before acting

1. Cosmos: `pending` → `approving`, with `reviewerId`, guarded by the document's ETag (`ifMatch`), so two reviewers acting at the same moment cannot both succeed; the second gets "already reviewed".
2. Azure: create the role assignment.
3. Cosmos: `approving` → `active`, with `assignmentId` and `accessExpiresAt` (approval time + requested hours).

If step 2 fails, the request goes straight back to `pending` and the reviewer sees the error. No access exists without a Cosmos record of who approved it.

Considered: Azure first, then Cosmos. Access starts slightly sooner, but a Cosmos failure after the grant leaves access with no record of the approval, which needs extra mechanisms (approval data in the role assignment description, reconciliation) to close. Rejected as more code for the same result.

### Requests stuck in `approving`

If the function dies between steps (instance recycled, timeout, network), the rollback never runs and the request stays `approving`, possibly with the role already created. The cleanup timer sweeps these: an `approving` request older than a few minutes is checked in Azure, then set to `active` if its role assignment exists, or back to `pending` if not. Elapsed time alone never decides.

The threshold is 5 minutes, the timer's own period. An HTTP-triggered function is cut off after about 230 seconds, so an approval still in flight can never be older than that and the sweeper cannot race it. The assignment found must also belong to the requester; any other principal is logged as an error and left for a human. The same sweep marks `active` requests `expired` only after their role assignment is gone, and unreviewed `pending` requests `expired` after 24 hours.

### Role assignment name = request id

The Azure role assignment is created with the request's `id` as its name (both are GUIDs), so its full ID is predictable: `<scope>/providers/Microsoft.Authorization/roleAssignments/<request id>`. The sweeper checks a stuck request with a single read of that ID, and a retried creation reuses the same name, so it can never produce a duplicate assignment.

### Requester already holds the role

If Azure refuses the creation because the requester already holds the same role on the same scope through another assignment (409 `RoleAssignmentExists`), the request is rejected automatically with the reason "already assigned". Leaving it pending would make every reviewer discover and reject it by hand.

### Configuration changed since the request

At approval, the grant is checked again against today's configuration. If the resource group has become protected, the role has left the allow-list, or the requested duration is now above the role's maximum, the request can never be approved: it is rejected automatically with a reason the requester sees in "My requests", and Azure is not called.

### Rejection

`pending` → `rejected` with `reviewerId` and an optional reason, under the same ETag guard.

### What reviewers see

Each request stores `requesterName` (the token's `name` claim) at creation, for display only; every permission check uses `requesterId` (`oid`). Reviewers see their own requests (like any requester) and, separately, every other user's pending, unexpired requests. Their own pending requests never appear in the review list. The review list is a cross-partition query, accepted in [decision 2](0002-store-requests-in-cosmos-db.md).

## Consequences

- New request fields: `requesterName` (at creation), `reviewerName`, `reviewedAt` and `rejectionReason` (at review), alongside `reviewerId`.

- Moving to group-based assignment later (with P1) needs no code change: the role stays `JIT.approver`, only how it is assigned changes.
- Testing the full workflow needs a second user holding `JIT.approver`.
- Revoking the approver role takes effect when the approver's current access token expires (about an hour), because roles are read from the token.
