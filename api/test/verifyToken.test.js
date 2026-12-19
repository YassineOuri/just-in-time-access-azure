import { test } from "node:test";
import assert from "node:assert/strict";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair } from "jose";
import { createTokenVerifier } from "../src/auth/verifyToken.js";

const tenantId = "11111111-1111-1111-1111-111111111111";
const apiClientId = "22222222-2222-2222-2222-222222222222";
const issuer = `https://login.microsoftonline.com/${tenantId}/v2.0`;

const entraKey = await generateKeyPair("RS256");
const attackerKey = await generateKeyPair("RS256");
const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(entraKey.publicKey)), kid: "entra", alg: "RS256" }] });
const verify = createTokenVerifier({ tenantId, audience: apiClientId, jwks });

function sign(claims = {}, { key = entraKey.privateKey, aud = apiClientId, iss = issuer, exp = "1h" } = {}) {
  return new SignJWT({ scp: "access_as_user", oid: "user-oid", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "entra" })
    .setIssuer(iss)
    .setAudience(aud)
    .setIssuedAt()
    .setExpirationTime(exp)
    .sign(key);
}

test("accepts a valid token for this API", async () => {
  const payload = await verify(await sign());
  assert.equal(payload.oid, "user-oid");
});

test("rejects a Graph token (wrong audience)", async () => {
  await assert.rejects(verify(await sign({}, { aud: "00000003-0000-0000-c000-000000000000" })), /aud/);
});

test("rejects a token from another tenant (wrong issuer)", async () => {
  await assert.rejects(verify(await sign({}, { iss: "https://login.microsoftonline.com/other/v2.0" })), /iss/);
});

test("rejects an expired token", async () => {
  await assert.rejects(verify(await sign({}, { exp: Math.floor(Date.now() / 1000) - 60 })), /exp/);
});

test("rejects a token without the access_as_user scope", async () => {
  await assert.rejects(verify(await sign({ scp: "User.Read" })), /missing scope/);
});

test("rejects a token signed with another key", async () => {
  await assert.rejects(verify(await sign({}, { key: attackerKey.privateKey })), /signature/);
});
