import { getRequestsContainer } from "./cosmos.js";
import { KIND, STATUS } from "../jit/accessRequest.js";

const MAX_EMPTY_PAGES = 10;

export async function nextPage(iterator) {
  for (let attempt = 1; ; attempt++) {
    const { resources = [], continuationToken } = await iterator.fetchNext();
    if (resources.length || !iterator.hasMoreResults() || attempt === MAX_EMPTY_PAGES) {
      return { items: resources, continuationToken: continuationToken ?? null };
    }
  }
}

export async function saveRequest(request, container = getRequestsContainer()) {
  const { resource, etag } = await container.items.create(request);
  return { request: resource, etag };
}

export async function listExtensions(requesterId, extendsRequestId, container = getRequestsContainer()) {
  const { resources } = await container.items
    .query(
      {
        query: "SELECT * FROM c WHERE c.requesterId = @requesterId AND c.kind = @kind AND c.extendsRequestId = @extendsRequestId",
        parameters: [
          { name: "@requesterId", value: requesterId },
          { name: "@kind", value: KIND.EXTENSION },
          { name: "@extendsRequestId", value: extendsRequestId },
        ],
      },
      { partitionKey: requesterId }
    )
    .fetchAll();
  return resources;
}

export async function findPendingRequests(requesterId, container = getRequestsContainer()) {
  const { resources } = await container.items
    .query(
      {
        query: "SELECT * FROM c WHERE c.requesterId = @requesterId AND c.status = @status",
        parameters: [
          { name: "@requesterId", value: requesterId },
          { name: "@status", value: STATUS.PENDING },
        ],
      },
      { partitionKey: requesterId }
    )
    .fetchAll();
  return resources;
}

export async function listRequestsByRequester(requesterId, { pageSize, continuationToken }, container = getRequestsContainer()) {
  return nextPage(
    container.items.query(
      {
        query: "SELECT * FROM c WHERE c.requesterId = @requesterId ORDER BY c.createdAt DESC",
        parameters: [{ name: "@requesterId", value: requesterId }],
      },
      { partitionKey: requesterId, maxItemCount: pageSize, continuationToken }
    )
  );
}

export async function getRequest(id, requesterId, container = getRequestsContainer()) {
  const { resource, etag } = await container.item(id, requesterId).read();
  return resource ? { request: resource, etag } : null;
}

export async function replaceRequest(request, etag, container = getRequestsContainer()) {
  const { resource, etag: newEtag } = await container
    .item(request.id, request.requesterId)
    .replace(request, { accessCondition: { type: "IfMatch", condition: etag } });
  return { request: resource, etag: newEtag };
}

export async function listPendingForReviewer(reviewerId, now, { pageSize, continuationToken }, container = getRequestsContainer()) {
  return nextPage(
    container.items.query(
      {
        query:
          "SELECT * FROM c WHERE c.status = @status AND c.requesterId != @reviewerId AND c.requestExpiresAt > @now ORDER BY c.createdAt ASC",
        parameters: [
          { name: "@status", value: STATUS.PENDING },
          { name: "@reviewerId", value: reviewerId },
          { name: "@now", value: now.toISOString() },
        ],
      },
      { maxItemCount: pageSize, continuationToken }
    )
  );
}

const DUE_FIELDS = new Set(["reviewedAt", "accessExpiresAt", "requestExpiresAt"]);

export async function listRequestsDue(status, field, before, container = getRequestsContainer()) {
  if (!DUE_FIELDS.has(field)) throw new Error(`Unsupported due field ${field}`);
  const { resources } = await container.items
    .query({
      query: `SELECT * FROM c WHERE c.status = @status AND c.${field} <= @before`,
      parameters: [
        { name: "@status", value: status },
        { name: "@before", value: before.toISOString() },
      ],
    })
    .fetchAll();
  return resources;
}

const OUTCOME_CONDITIONS = {
  all: "",
  approved: " AND c.status != @rejected",
  rejected: " AND c.status = @rejected",
};

export async function listReviewedBy(reviewerId, { outcome, pageSize, continuationToken }, container = getRequestsContainer()) {
  const condition = OUTCOME_CONDITIONS[outcome];
  if (condition === undefined) throw new Error(`Unsupported outcome ${outcome}`);
  return nextPage(
    container.items.query(
      {
        query: `SELECT * FROM c WHERE c.reviewerId = @reviewerId${condition} ORDER BY c.reviewedAt DESC`,
        parameters: [
          { name: "@reviewerId", value: reviewerId },
          { name: "@rejected", value: STATUS.REJECTED },
        ],
      },
      { maxItemCount: pageSize, continuationToken }
    )
  );
}

export async function listUnnotifiedPending(createdBefore, now, container = getRequestsContainer()) {
  const { resources } = await container.items
    .query({
      query:
        "SELECT * FROM c WHERE c.status = @pending AND c.isNotificationSent = false AND c.createdAt <= @createdBefore AND c.requestExpiresAt > @now",
      parameters: [
        { name: "@pending", value: STATUS.PENDING },
        { name: "@createdBefore", value: createdBefore.toISOString() },
        { name: "@now", value: now.toISOString() },
      ],
    })
    .fetchAll();
  return resources ?? [];
}
