# 2. Store access requests in Azure Cosmos DB (NoSQL, free tier)

- Status: accepted
- Date: 2026-12-31
- Revisit: if request volume grows, if the main query becomes "pending requests for approvers", or when a second subscription is introduced

## Context

Access requests are only visible today as Azure role assignments (while active) and as log lines. The next features need a durable record of every request:

- an audit log of all requests, including rejected and expired ones
- an approval workflow (pending → approved / rejected → active → expired)
- reviewer notifications and a dashboard built on that data

Requests are self-contained documents (who, what scope, which role, how long, why, status, history). There are no joins between entities, and the shape is expected to grow (approver, decision comment, events). The project is a portfolio app for a small team, with a near-zero budget.

## Decisions

### Database: Cosmos DB for NoSQL

A document store fits self-contained, evolving request documents without schema migrations. A relational database (Azure SQL) would add a schema and migrations without a query pattern that needs them.

### Billing: provisioned throughput with the free tier

The account uses the free tier: the first 1000 RU/s of provisioned throughput and 25 GB of storage are free. The `jit` database gets 1000 RU/s of shared throughput, which every container in it shares, so the whole database stays within the free allowance at a cost of zero.

Constraints accepted:

- One free-tier account per subscription, and the free tier can only be enabled when the account is created.
- Anything provisioned beyond 1000 RU/s (more database throughput, dedicated container throughput, another region) is billed. New containers must share the database throughput.
- Throughput is reserved: requests beyond 1000 RU/s in a second are throttled (HTTP 429) rather than billed.

Considered: serverless (pay per RU consumed, nothing reserved). It costs a few cents per month at this volume but is never zero, and the free tier is not available with it.

### Partition key: `/requesterId`

The partition key cannot be changed once the container exists.

| Query | Cost with `/requesterId` |
|---|---|
| A user's own requests | Single partition, cheapest |
| A request by id (with its requester) | Point read, ~1 RU |
| Pending requests (approvers) | Cross-partition |
| Audit by date or scope | Cross-partition |

Rejected:

- `/status`: the status changes over a request's life, and an item's partition key cannot change (it would have to be deleted and recreated). Most items would end up `expired`, creating a hot partition.
- `/id`: even spread, but every query except point reads is cross-partition.
- `/subscriptionId`: little to spread with a single subscription.

Cross-partition queries cost a few extra RUs at this volume, which is acceptable. If approver queries dominate later, add a second container or change feed projection keyed for them rather than changing this one.

### Authentication: managed identity, keys disabled

The Function App's managed identity gets the built-in **Cosmos DB Built-in Data Contributor** data-plane role (`00000000-0000-0000-0000-000000000002`), scoped to the account. Key-based access is disabled on the account (`local_authentication_enabled = false`), so no connection string or key exists to leak.

The data-plane role is separate from Azure RBAC: Azure roles (Reader, Contributor) manage the account resource; the data-plane role grants reading and writing items. Account scope covers every database and container in the account; it can be narrowed to the database or container later.

### Local development: emulator first, then a real account

Functionality is built against the Cosmos DB emulator locally, then verified against the real account once deployed. The emulator uses a well-known key (no RBAC), so local and Azure authentication differ; the deployed test covers the managed identity path.

## Consequences

- One more resource and one more data-plane role assignment in Terraform (`infra/cosmos.tf`, `infra/role_assignments.tf`); `COSMOS_ENDPOINT` app setting.
- Approver and audit queries will be cross-partition; document that when they are written.
- The emulator path must not weaken production: key authentication only applies locally, and is impossible in Azure because the account rejects keys.
