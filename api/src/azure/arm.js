import { DefaultAzureCredential } from "@azure/identity";
import { ResourceManagementClient } from "@azure/arm-resources";
import { SubscriptionClient } from "@azure/arm-resources-subscriptions";

let credential;

export function getCredential() {
  credential ??= new DefaultAzureCredential();
  return credential;
}

async function toArray(pages) {
  const items = [];
  for await (const item of pages) items.push(item);
  return items;
}

const byName = (a, b) => a.name.localeCompare(b.name);

export async function listSubscriptions() {
  const subscriptions = await toArray(new SubscriptionClient(getCredential()).subscriptions.list());
  return subscriptions
    .filter((subscription) => subscription.state === "Enabled")
    .map((subscription) => ({ id: subscription.subscriptionId, name: subscription.displayName }))
    .sort(byName);
}

export async function listResourceGroups(subscriptionId) {
  const arm = new ResourceManagementClient(getCredential(), subscriptionId);
  const groups = await toArray(arm.resourceGroups.list());
  return groups.map((group) => ({ id: group.id, name: group.name, location: group.location })).sort(byName);
}

export async function listResources(subscriptionId, resourceGroup) {
  const arm = new ResourceManagementClient(getCredential(), subscriptionId);
  const resources = await toArray(arm.resources.listByResourceGroup(resourceGroup));
  return resources
    .map((resource) => ({
      id: resource.id,
      name: resource.name,
      type: resource.type,
      kind: resource.kind,
      location: resource.location,
    }))
    .sort(byName);
}
