import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";
import { ROLES } from "../auth/roles.js";

app.http("requests", {
  methods: ["POST"],
  authLevel: "anonymous",
  handler: authorized(
    async (request, context, claims) => ({
      status: 202,
      jsonBody: { status: "received", requestedBy: claims.oid },
    }),
    { role: ROLES.REQUESTER }
  ),
});
