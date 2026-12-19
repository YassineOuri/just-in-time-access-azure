import { createRemoteJWKSet, jwtVerify } from "jose";

const REQUIRED_SCOPE = "access_as_user";

export function createTokenVerifier({ tenantId, audience, jwks }) {
  const keys =
    jwks ?? createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${tenantId}/discovery/v2.0/keys`));

  return async function verify(token) {
    const { payload } = await jwtVerify(token, keys, {
      issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
      audience,
      algorithms: ["RS256"],
    });
    if (!payload.scp?.split(" ").includes(REQUIRED_SCOPE)) {
      throw new Error(`missing scope ${REQUIRED_SCOPE}`);
    }
    return payload;
  };
}

let verifier;

export async function verifyRequest(request) {
  const match = request.headers.get("authorization")?.match(/^Bearer (.+)$/i);
  if (!match) throw new Error("missing bearer token");
  verifier ??= createTokenVerifier({
    tenantId: process.env.TENANT_ID,
    audience: process.env.API_CLIENT_ID,
  });
  return verifier(match[1]);
}
