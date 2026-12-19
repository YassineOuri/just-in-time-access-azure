const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESOURCE_GROUP = /^[-\w.()]{0,89}[-\w()]$/;

export const isSubscriptionId = (value) => GUID.test(value ?? "");
export const isResourceGroupName = (value) => RESOURCE_GROUP.test(value ?? "");
