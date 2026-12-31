import { CosmosClient } from "@azure/cosmos";
import { getCredential } from "./arm.js";

export const DATABASE = "jit";
export const REQUESTS_CONTAINER = "requests";

let client;

export function getCosmosClient() {
  client ??= createClient(process.env);
  return client;
}

export function createClient({ COSMOS_ENDPOINT: endpoint, COSMOS_KEY: key }) {
  if (!endpoint) throw new Error("COSMOS_ENDPOINT is not set");
  return key ? new CosmosClient({ endpoint, key }) : new CosmosClient({ endpoint, aadCredentials: getCredential() });
}

export function getRequestsContainer() {
  return getCosmosClient().database(DATABASE).container(REQUESTS_CONTAINER);
}
