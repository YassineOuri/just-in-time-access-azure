import { verifyRequest } from "./verifyToken.js";

export function authorized(handler, { role, verify = verifyRequest } = {}) {
  return async (request, context) => {
    let claims;
    try {
      claims = await verify(request);
    } catch (e) {
      context.warn(`Unauthorized: ${e.message}`);
      return { status: 401, jsonBody: { error: "unauthorized" } };
    }

    if (role && !claims.roles?.includes(role)) {
      context.warn(`Forbidden: ${claims.oid} lacks role ${role}`);
      return { status: 403, jsonBody: { error: "forbidden" } };
    }

    return handler(request, context, claims);
  };
}
