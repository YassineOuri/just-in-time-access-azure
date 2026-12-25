import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";
import { ROLES } from "../auth/roles.js";
import { handleAccessRequest } from "../jit/handleAccessRequest.js";

app.http("requests", {
  methods: ["POST"],
  authLevel: "anonymous",
  handler: authorized(
    async (request, context, claims) => {
      let body;
      try {
        body = await request.json();
      } catch {
        return { status: 400, jsonBody: { error: "invalid_json" } };
      }
      return handleAccessRequest({ body, claims, context });
    },
    { role: ROLES.REQUESTER }
  ),
});
