import { getRequestsContainer } from "./cosmos.js";
import { STATUS } from "../jit/accessRequest.js";

export async function saveRequest(request, container = getRequestsContainer()) {
  await container.items.create(request);
  return request;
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
  const { resources, continuationToken: next } = await container.items
    .query(
      {
        query: "SELECT * FROM c WHERE c.requesterId = @requesterId ORDER BY c.createdAt DESC",
        parameters: [{ name: "@requesterId", value: requesterId }],
      },
      { partitionKey: requesterId, maxItemCount: pageSize, continuationToken }
    )
    .fetchNext();
  return { items: resources, continuationToken: next ?? null };
}
