# 5. Existing access check and access extensions

- Status: accepted
- Date: 2027-01-02
- Builds on: [4. Approver role, separation of duties and approval flow](0004-approver-role-and-separation-of-duties.md)

## Context

After the first deployment, a developer who had just been granted Reader on a resource group could request the same role again. Submission only looked for an identical `pending` request; an `active` grant, or a role given outside the app, did not stop it. Approval would then fail with `RoleAssignmentExists` and reject the request automatically, so there was no double grant, but an approver spent time on a request that could never succeed.

The same situation raised a real need: access that ends in the middle of a long operation (a migration, a restore, an incident) can leave work half done. "Wait for the end, then request again" leaves a gap of at least the approval time, possibly hours.

## Decision 1: check Azure, not only our own records, before accepting a request

| Option | Sees | Cost |
|---|---|---|
| Cosmos only: refuse when an identical request is `active` | Grants made through the app | One query in the requester's partition |
| **Azure: list the requester's role assignments covering the scope** | Everything: app grants, permanent roles, roles inherited from a parent scope, roles held through a group | One ARM call per submission |
| Both | Everything, with the JIT end date from Cosmos | Most code |

Chosen: **Azure**, because roles granted outside the app matter as much as our own.

- The call is `roleAssignments.listForScope(scope, { filter: "assignedTo('<oid>')" })`. The SDK only documents `atScope()` and `principalId eq`, neither of which includes groups; `assignedTo` is an ARM REST filter (the one `az role assignment list --include-groups` relies on) and returns assignments at, above and below the scope, group memberships included. Verified read-only on the real subscription: it returned the subscription, the root `/` and a management group.
- A role **covers** the request when it is the exact role (the role definition GUID, case-insensitive) on the same scope, a parent path, the root or a management group. A role on a single resource inside the resource group does not cover the resource group.
- **Inherited** roles block (a Reader on the subscription already reads every resource group). **Group** roles block too: leaving the group makes the request possible again.
- **Only the exact role is compared.** Knowing that Owner "includes" Reader would mean comparing `actions`, wildcards, `notActions` and `dataActions` (Owner has no data actions, so it does not include Storage Blob Data Reader). That is error-prone and could refuse legitimate requests. The accepted gap is a redundant grant that an approver still reviews and that expires on its own; it never escalates.
- **If Azure cannot be read, the request is refused** (502 `assignment_check_failed`), consistent with failing closed on misconfiguration.
- The 409 `already_assigned` says where the access comes from (`jit`, `direct`, `inherited`, `group`); for one of our own grants it also returns its end and its request ID, so the UI can offer to extend it. A permanent source wins over a JIT grant, since extending something that never ends is pointless.

### Observed after deployment: role assignment lists are eventually consistent

A developer re-requested the same Reader role 98 seconds after it was approved and the request was accepted; a few minutes later the same check, same code, refused it with `source: "jit"`. A direct read of an assignment by name sees it at once, but `listForScope` with `assignedTo()` catches up later.

| Option | Effect |
|---|---|
| Also check our own `active` grants in Cosmos DB first | Closes the gap for grants made by the app; Cosmos is already on the submission path, so no new failure mode |
| **Accept the gap** | A duplicate submitted in the first minutes after an approval reaches the queue; approval rejects it automatically (`RoleAssignmentExists`) |

Chosen: **accept the gap** for now, recorded under the README's known limitations. Roles granted outside the app are rarely minutes old, so the Azure check stays reliable for the cases only it can see.

## Decision 2: extend a grant instead of requesting it again

An extension moves the end date of the **same** Azure role assignment: a PUT on the name the grant already has (its request ID) with a new `expiresAt` in the description. Access never drops, and the cleanup job, which reads the description, follows the new date without any change. Creating a second assignment is impossible anyway (`RoleAssignmentExists`).

| Question | Options | Chosen |
|---|---|---|
| Where the developer asks | Button on the active grant / offer in the picker / both | **Both**: "Extend" on the card in "My requests", and an "Extend" action on the "Already granted" notification |
| Who approves | Always an approver / automatic when short | **Automatic when at most 1 h**, at most **once** per grant and only while the access is still running; otherwise an approver |
| Limit | New end within the role's maximum from now / total duration within the maximum / fixed count | **At most 2 applied extensions per grant**, each within the role's maximum |
| Start of the new end | From the current end / from now | **From the current end**: the developer gets exactly the time they asked for. Once access has ended, from now |
| Approved after the access ended | Reject / grant again | **Grant again**: the PUT recreates the assignment |
| Storage | New document / array inside the grant | **New document** `kind: "extension"` with `extendsRequestId`, so each extension has its own reviewer, reason and history |

Without the "only while still running" rule, an expired grant plus automatic extensions would become a chain of new grants that nobody reviews.

### Write order and recovery

The automatic path and the approval path share one routine:

1. The extension document is written `approving` with its **planned end** (`accessExpiresAt`), before Azure is called.
2. Azure PUT on the grant's assignment with that end.
3. The extension becomes `active`; the original grant's `accessExpiresAt` moves to the new end, each write guarded by its own ETag.

If Azure refuses, the extension goes back to `pending` (an automatic one then waits for an approver). If the function dies between steps, the sweep finds the extension `approving` after 5 minutes. For a normal request, the assignment existing proves the grant happened; for an extension it always exists, so the sweep compares the assignment's end with the planned end: equal means applied (`active`, and the original follows), different means not applied (`pending`). Writing the planned end before the call is what makes that decision possible.

An `active` document whose assignment now carries a later end (an earlier extension, or the grant itself once extended) is marked `expired` by the sweep, instead of being reported every run as "past its end but still assigned".

### Concurrent submissions: an idempotent name instead of a lock

"Read the open extensions, then create one" is not atomic: two simultaneous submissions both see none open and both create one, and two 1-hour submissions both qualify as automatic.

| Option | How | Cost |
|---|---|---|
| Lock on the grant document | Write `openExtensionId` on the grant with its ETag first; the loser gets 412 | One more write, and the field must be cleared on every outcome |
| **Deterministic ID** | The extension's ID is a UUID v5 of (grant ID, sequence number) | None at runtime; the ID scheme has to be understood |

Chosen: **deterministic ID**. Simultaneous submissions compute the same ID, Cosmos accepts the first `create` and answers 409 Conflict to the others, which then return the winner. Verified against the emulator: three simultaneous 1-hour submissions gave one automatic extension, two "existing" answers and a single Azure call.

The sequence number counts **every** extension ever created for the grant, including rejected and expired ones. Counting only applied extensions would reuse the ID of a rejected extension and block every later attempt with a false conflict. Two counters, two jobs: how many exist names the next one; how many were applied enforces the limit.

This is the same principle as naming each role assignment after its request: the platform refuses the duplicate, so there is no lock to take or release.

## Decision 3: the cleanup re-reads before deleting

An extension approved after the grant's end but before the cleanup removed the assignment updates the date; a cleanup run that had already listed the old date would then delete an assignment that was just extended. The cleanup now reads each assignment again just before deleting it and skips it when it has been extended or already removed. Azure has no conditional delete, so a window of a few milliseconds remains; the extra read per deletion is cheap.

## Consequences

- Every submission makes one ARM call; throttling or an outage refuses requests until Azure answers again.
- Extensions appear as their own cards in "My requests" and in the approver queue, with the current end and the expected new one.
- `GET /api/me/requests` reports for each active grant how many extensions are left and whether one would apply at once, using the same rules as submission.
- To validate on the real account: updating the description of an existing role assignment through PUT. If Azure refused it, extensions would fail safely (502, or back to `pending`) without touching the grant.
