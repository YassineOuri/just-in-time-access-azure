import { decodeJwtPayload } from "./jwt";
import { CLAIM_MEANINGS, TIMESTAMP_CLAIMS } from "./claims";

function format(key, value) {
  if (TIMESTAMP_CLAIMS.includes(key) && typeof value === "number") {
    return `${value} (${new Date(value * 1000).toLocaleString()})`;
  }
  if (value instanceof Date) return value.toLocaleString();
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return String(value);
}

function rows(object) {
  return Object.fromEntries(
    Object.entries(object ?? {}).map(([key, value]) => [
      key,
      { value: format(key, value), meaning: CLAIM_MEANINGS[key] ?? "" },
    ])
  );
}

export function logResult(result) {
  if (!import.meta.env.DEV) return;
  const { account, idToken, idTokenClaims, accessToken, ...summary } = result;
  const { idTokenClaims: accountClaims, ...accountFields } = account ?? {};

  console.groupCollapsed("MSAL AuthenticationResult");
  console.log("AuthenticationResult");
  console.table(rows(summary));
  console.log("account");
  console.table(rows(accountFields));
  console.log("ID token claims");
  console.table(rows(decodeJwtPayload(idToken)));
  console.log("Access token claims");
  console.table(rows(decodeJwtPayload(accessToken)));
  console.log("Raw result", result);
  console.groupEnd();
}
