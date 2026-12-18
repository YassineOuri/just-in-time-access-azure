<script setup>
import { onMounted, ref } from "vue";
import { InteractionRequiredAuthError } from "@azure/msal-browser";
import { msal } from "./auth/msal";
import { loginRequest } from "./auth/msalConfig";
import { describeError } from "./auth/errors";
import ResultView from "./ResultView.vue";

const result = ref(null);
const error = ref(null);
const pending = ref(false);

async function signIn() {
  pending.value = true;
  error.value = null;
  try {
    result.value = await msal.loginPopup(loginRequest);
    msal.setActiveAccount(result.value.account);
  } catch (e) {
    error.value = describeError(e);
  } finally {
    pending.value = false;
  }
}

async function signOut() {
  pending.value = true;
  error.value = null;
  try {
    await msal.clearCache({ account: msal.getActiveAccount() });
    result.value = null;
  } catch (e) {
    error.value = describeError(e);
  } finally {
    pending.value = false;
  }
}

onMounted(async () => {
  const account = msal.getActiveAccount();
  if (!account) return;
  pending.value = true;
  try {
    result.value = await msal.acquireTokenSilent({ ...loginRequest, account });
  } catch (e) {
    error.value = e instanceof InteractionRequiredAuthError
      ? { code: e.errorCode, text: "Session expired, sign in again." }
      : describeError(e);
  } finally {
    pending.value = false;
  }
});
</script>

<template>
  <h1>Just-in-time access</h1>
  <button v-if="result" :disabled="pending" @click="signOut">Sign out</button>
  <button v-else :disabled="pending" @click="signIn">Sign in</button>
  <p v-if="error"><strong>{{ error.code }}</strong> — {{ error.text }}</p>
  <ResultView v-if="result" :result="result" />
</template>
