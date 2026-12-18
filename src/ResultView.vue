<script setup>
import { computed } from "vue";
import { decodeJwtPayload } from "./auth/jwt";
import { CLAIM_MEANINGS, TIMESTAMP_CLAIMS } from "./auth/claims";

const props = defineProps({ result: { type: Object, required: true } });

const summary = computed(() => {
  const { account, idToken, idTokenClaims, accessToken, ...rest } = props.result;
  return rest;
});

const accountFields = computed(() => {
  const { idTokenClaims, ...rest } = props.result.account ?? {};
  return rest;
});

const idClaims = computed(() => decodeJwtPayload(props.result.idToken) ?? {});
const accessClaims = computed(() => decodeJwtPayload(props.result.accessToken) ?? {});

function format(key, value) {
  if (TIMESTAMP_CLAIMS.includes(key) && typeof value === "number") {
    return `${value} (${new Date(value * 1000).toLocaleString()})`;
  }
  if (value instanceof Date) return value.toLocaleString();
  if (typeof value === "object" && value !== null) return JSON.stringify(value);
  return String(value);
}
</script>

<template>
  <section>
    <h2>AuthenticationResult</h2>
    <table>
      <tr v-for="(value, key) in summary" :key="key">
        <th>{{ key }}</th>
        <td>{{ format(key, value) }}</td>
      </tr>
    </table>
  </section>

  <section>
    <h2>account</h2>
    <table>
      <tr v-for="(value, key) in accountFields" :key="key">
        <th>{{ key }}</th>
        <td>{{ format(key, value) }}</td>
      </tr>
    </table>
  </section>

  <section v-for="token in [
    { title: 'ID token claims', claims: idClaims },
    { title: 'Access token claims', claims: accessClaims },
  ]" :key="token.title">
    <h2>{{ token.title }}</h2>
    <p v-if="!Object.keys(token.claims).length">Not a readable JWT.</p>
    <table v-else>
      <tr v-for="(value, key) in token.claims" :key="key">
        <th>{{ key }}</th>
        <td>{{ format(key, value) }}</td>
        <td class="meaning">{{ CLAIM_MEANINGS[key] ?? "" }}</td>
      </tr>
    </table>
  </section>

  <details>
    <summary>Raw result</summary>
    <pre>{{ result }}</pre>
  </details>
</template>

<style scoped>
table { border-collapse: collapse; margin-bottom: 1.5rem; }
th, td { border: 1px solid #ccc; padding: 0.25rem 0.5rem; text-align: left; vertical-align: top; }
td { word-break: break-all; max-width: 40rem; }
.meaning { color: #666; word-break: normal; }
</style>
