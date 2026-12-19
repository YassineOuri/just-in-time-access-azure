import { app } from "@azure/functions";
import { verifyRequest } from "../auth/verifyToken.js";

app.http("me", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: async (request, context) => {
    let claims;
    try {
      claims = await verifyRequest(request);
    } catch (e) {
      context.warn(`Unauthorized: ${e.message}`);
      return { status: 401, jsonBody: { error: "unauthorized" } };
    }

    return {
      jsonBody: {
        oid: claims.oid,
        tid: claims.tid,
        name: claims.name,
        username: claims.preferred_username,
        roles: claims.roles ?? [],
        scopes: claims.scp.split(" "),
      },
    };
  },
});
