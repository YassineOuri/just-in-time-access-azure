import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";
import { ROLES } from "../auth/roles.js";
import { listResourceGroups, listResources, listSubscriptions } from "../azure/arm.js";
import { armResponse } from "../http/armResponse.js";
import { isResourceGroupName, isSubscriptionId } from "../http/validate.js";
import { isProtectedScope, loadProtectedScopes, misconfigured, scopeNotRequestable, withoutProtected } from "../jit/protectedScopes.js";

const badRequest = (error) => ({ status: 400, jsonBody: { error } });

app.http("subscriptions", {
  route: "subscriptions",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(
    (request, context) => {
      if (!loadProtectedScopes()) return misconfigured(context);
      return armResponse(context, listSubscriptions);
    },
    { role: ROLES.REQUESTER }
  ),
});

app.http("resourceGroups", {
  route: "subscriptions/{subscriptionId}/resource-groups",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(
    (request, context) => {
      const protectedScopes = loadProtectedScopes();
      if (!protectedScopes) return misconfigured(context);
      const { subscriptionId } = request.params;
      if (!isSubscriptionId(subscriptionId)) return badRequest("invalid_subscription_id");
      return armResponse(context, async () => withoutProtected(await listResourceGroups(subscriptionId), protectedScopes));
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
      const protectedScopes = loadProtectedScopes();
      if (!protectedScopes) return misconfigured(context);
      const { subscriptionId, resourceGroup } = request.params;
      if (!isSubscriptionId(subscriptionId)) return badRequest("invalid_subscription_id");
      if (!isResourceGroupName(resourceGroup)) return badRequest("invalid_resource_group");
      if (isProtectedScope(`/subscriptions/${subscriptionId}/resourceGroups/${resourceGroup}`, protectedScopes)) {
        return scopeNotRequestable;
      }
      return armResponse(context, () => listResources(subscriptionId, resourceGroup));
    },
    { role: ROLES.REQUESTER }
  ),
});
