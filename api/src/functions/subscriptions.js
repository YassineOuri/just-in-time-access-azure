import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";
import { ROLES } from "../auth/roles.js";
import { listResourceGroups, listResources, listSubscriptions } from "../azure/arm.js";
import { armResponse } from "../http/armResponse.js";
import { isResourceGroupName, isSubscriptionId } from "../http/validate.js";

const badRequest = (error) => ({ status: 400, jsonBody: { error } });

app.http("subscriptions", {
  route: "subscriptions",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized((request, context) => armResponse(context, listSubscriptions), { role: ROLES.REQUESTER }),
});

app.http("resourceGroups", {
  route: "subscriptions/{subscriptionId}/resource-groups",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(
    (request, context) => {
      const { subscriptionId } = request.params;
      if (!isSubscriptionId(subscriptionId)) return badRequest("invalid_subscription_id");
      return armResponse(context, () => listResourceGroups(subscriptionId));
    },
    { role: ROLES.REQUESTER }
  ),
});

app.http("resources", {
  route: "subscriptions/{subscriptionId}/resource-groups/{resourceGroup}/resources",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(
    (request, context) => {
      const { subscriptionId, resourceGroup } = request.params;
      if (!isSubscriptionId(subscriptionId)) return badRequest("invalid_subscription_id");
      if (!isResourceGroupName(resourceGroup)) return badRequest("invalid_resource_group");
      return armResponse(context, () => listResources(subscriptionId, resourceGroup));
    },
    { role: ROLES.REQUESTER }
  ),
});
