import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";

app.http("me", {
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(async (request, context, claims) => ({
    jsonBody: {
      oid: claims.oid,
      tid: claims.tid,
      roles: claims.roles ?? [],
      scopes: claims.scp.split(" "),
    },
  })),
});
