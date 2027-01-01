const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RESOURCE_GROUP = /^[-\w.()]{0,89}[-\w()]$/;

export const isSubscriptionId = (value) => GUID.test(value ?? "");
export const isResourceGroupName = (value) => RESOURCE_GROUP.test(value ?? "");
export const isGuid = (value) => GUID.test(value ?? "");

const MAX_CONTINUATION_LENGTH = 4096;
export const isContinuationToken = (value) => value === null || (typeof value === "string" && value !== "" && value.length <= MAX_CONTINUATION_LENGTH);
