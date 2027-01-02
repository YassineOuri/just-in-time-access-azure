# 6. Reviewer notifications through a Service Bus queue

- Status: accepted for the queue, publishing and recipients; email delivery to be decided
- Date: 2027-01-02
- Builds on: [4. Approver role, separation of duties and approval flow](0004-approver-role-and-separation-of-duties.md)

## Context

Approvers only learn about a request by opening the app, and a request expires after 24 hours without review. They need to be told, by email or a similar channel, without the app being open.

Sending an email is slow and can fail; the requester should not wait for it, and a failed email must not fail the request. The work is therefore asynchronous: the API records the request, hands a message to a queue, and a separate function sends the notification.

## Options

Prices are pay-as-you-go retail prices for France Central, taken from the Azure retail prices API.

| | Service Bus queue, Basic tier | Redis Pub/Sub |
|---|---|---|
| Cost | $0.05 per million operations, no fixed charge; a notification is about 3 operations (send, receive, complete) | Billed per hour even when idle: Azure Cache for Redis C0 ≈ $20/month, Azure Managed Redis B0 ≈ $13/month |
| Functions trigger on Flex Consumption | Native Service Bus trigger | Not supported: Redis triggers need an Elastic Premium or dedicated App Service plan |
| Delivery | Persistent: a message waits until it is processed, is retried up to the maximum delivery count, then moves to the dead-letter queue | Fire-and-forget: a message published while no subscriber is connected is lost; no retry, no dead-letter |
| Keyless access | Managed identity with *Azure Service Bus Data Sender / Data Receiver* | Microsoft Entra ID supported |
| Lifecycle | Stable | Azure Cache for Redis retires on 30 September 2028 |

Not in the comparison but considered: a Storage queue on the existing storage account (cheapest, native trigger, weaker dead-letter handling, no path to topics) and the Cosmos DB change feed (no queue at all, needs a leases container, reacts to every document change rather than to a decision of the API).

## Decision

**A Service Bus queue on the Basic tier.**

- **Cost**: it is serverless in practice. A test sandbox stays far below 1,000 operations a month, a fraction of a cent, while Redis would cost $13–20 a month with no traffic at all.
- **Hosting**: changing the Function App's plan is not an option, and Redis triggers are not available on Flex Consumption.
- **Persistent delivery is critical**: a notification must not disappear because the consumer was restarting. The queue keeps the message, retries it and dead-letters what keeps failing, where it can be inspected and replayed.

Basic has no topics, sessions or duplicate detection, none of which "one request, one notification" needs. Fanning one event out to several consumers (email, Teams, audit) would need topics, i.e. the Standard tier (about $10 a month); moving up a tier does not change the sending or receiving code.

## Two places a notification can fail

```
API ──① send──► [ Service Bus queue ] ──② receive──► notification function ──► email
                          │
                     dead-letter queue
```

- **② Processing fails** (the email service is down, a bug in the function): the message is already in Service Bus, which redelivers it up to the queue's maximum delivery count and then moves it to the **dead-letter queue**.
- **① Sending fails** (Service Bus unreachable, throttled, missing permission): the Service Bus client already retries with exponential backoff, but if every attempt fails the message never reached Service Bus, so it cannot be dead-lettered. It would be lost with the HTTP call.

### Decision: resend from the sweep (outbox)

| Option | Effect |
|---|---|
| **Resend from the sweep** | The request is saved with `isNotificationSent: false`, set to `true` once the message is accepted by Service Bus; every timer run sends again for `pending` requests still at `false`. Nothing is lost; at worst a delay of one run, or a duplicate if the send worked and the flag write failed |
| Accept the loss | An error log and an alert; the request is still visible in the approval queue, only the email is missing |

Chosen: **resend from the sweep**, for reliability: the flag is checked on every run. Cosmos DB acts as the outbox, the queue as the delivery channel. Pending extensions are notified the same way; automatic extensions never wait for anyone, so they are not.

### Decision: recipients are the users who hold `JIT.approver`

| Option | How | Trade-offs |
|---|---|---|
| Fixed distribution list | One address in the app settings, an Exchange group managed outside the app | No extra permissions, but two lists to keep in sync, and an approver who is also the requester receives their own request |
| **Dynamic** | The notification function asks Microsoft Graph who is assigned `JIT.approver` on the API's enterprise application, then reads their email addresses | Always the people who can actually approve, and the requester can be left out; the managed identity needs Graph application permissions with admin consent |

Chosen: **dynamic**.

### Decision: read the approvers from Graph for every message

The notification function needs two Graph calls: who is assigned `JIT.approver` on the API's enterprise application (`GET /servicePrincipals/{api}/appRoleAssignedTo`), then their email addresses (`GET /users`). The least privileged application permissions are `Application.Read.All` and `User.ReadBasic.All` (display name, names, email address, photo), both with admin consent, granted to the Function App's managed identity.

| Option | Effect |
|---|---|
| **For every message** | Always current: someone who loses the role gets no more emails from the next request; no state to keep; two Graph calls per notification |
| Cache per instance (e.g. 10 minutes) | Far fewer calls; role changes take up to the cache lifetime to apply, and Flex instances come and go, so the cache is often cold anyway |
| List kept in Cosmos DB, refreshed by the timer | No Graph call while sending and an auditable list; a new document type to keep in sync, with the same delay |

Chosen: **for every message**. At this volume freshness matters more than the calls saved; a cache can be added in front of the same function if the number of requests grows.

Rules applied to the list: only assignments to users count (the free tier cannot assign app roles to groups), the requester is left out, and approvers without an email address are skipped with a warning. When nobody is left, the message is completed with a warning instead of being retried, since a retry would find the same list.

## Still open

- **Email delivery**: Azure Communication Services Email or Microsoft Graph `sendMail`.
