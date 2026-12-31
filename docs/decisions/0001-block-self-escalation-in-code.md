# 1. Block requests on the app's own resource group in code

- Status: accepted
- Date: 2026-12-31
- Revisit: when a second subscription is available

## Context

The API's managed identity holds two roles on every subscription listed in `requestable_subscription_ids`:

- **Reader**, to list subscriptions, resource groups, resources and role assignments
- **Role Based Access Control Administrator**, with an ABAC condition that limits it to the JIT allow-list (Reader, Website Contributor, Contributor) and to users

The roles sit on subscriptions rather than resource groups so that new resource groups are covered without a deployment, and so that more subscriptions can be added later.

The JIT app itself (Function App, storage account holding the deployment package, Application Insights) lives in one of those subscriptions. That opens an escalation path:

1. A user requests **Contributor** on the app's resource group through JIT. Nothing prevents it: it is an allowed role on a requestable scope.
2. With Contributor, they deploy their own code to the Function App, or replace the package in the storage account.
3. That code runs **as the managed identity**, which can grant any allowed role, including Contributor, on every requestable subscription, to any user.

A time-limited, self-service Contributor on one resource group becomes Contributor anywhere.

Azure RBAC cannot express "everything in this subscription except this resource group": a role on a scope always applies to everything below it. Removing the app's resource group from the managed identity's reach therefore needs either a different structure or a check outside RBAC.

## Options

| | Fix in code | Separate subscription |
|---|---|---|
| How | The API refuses requests on the app's resource group | The app lives in a subscription that is not requestable; the managed identity has no role there |
| Enforced by | Our validation code | Azure RBAC |
| Failure modes | A bug or refactor removes the check; case-insensitive names; the protected list drifts when app resources move or are added | None in code |
| Cost | Small change + tests, free | A second subscription, Terraform across two subscriptions |
| Compromised API | Bypassed | Also bypassed (the identity still controls the requestable subscriptions) |

## Decision

Fix it in code for now. The API rejects any request whose scope is, or sits inside, the app's resource group.

Accepted trade-offs:

- The protection is only as good as the check and its tests; Azure would still allow the assignment if the code let it through.
- Anyone who already holds write access on the app's resource group outside JIT (subscription Owners, Contributors) can still take over the identity. JIT does not create that risk, but it does not remove it either.

## Consequences

- The protected resource group must stay in sync with where the app lives. Every resource that can change the code the identity runs must be inside it.
- The real fix is the landing-zone model: put the app (the control plane) in a subscription or management group that is not requestable. When that happens, keep the code check as defense in depth.
