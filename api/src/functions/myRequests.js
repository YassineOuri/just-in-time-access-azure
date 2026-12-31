import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";
import { ROLES } from "../auth/roles.js";
import { listMyRequests } from "../jit/listMyRequests.js";

app.http("myRequests", {
  route: "me/requests",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(
    (request, context, claims) =>
      listMyRequests({ claims, context, continuationToken: request.query.get("continuationToken") }),
    { role: ROLES.REQUESTER }
  ),
});
