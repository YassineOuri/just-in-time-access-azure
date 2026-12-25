import { app } from "@azure/functions";
import { authorized } from "../auth/authorized.js";
import { ROLES } from "../auth/roles.js";
import { ASSIGNABLE_ROLES } from "../jit/assignableRoles.js";

app.http("assignableRoles", {
  route: "assignable-roles",
  methods: ["GET"],
  authLevel: "anonymous",
  handler: authorized(async () => ({ jsonBody: ASSIGNABLE_ROLES }), { role: ROLES.REQUESTER }),
});
