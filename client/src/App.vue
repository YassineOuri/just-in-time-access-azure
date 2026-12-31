<script setup>
import { computed, onMounted, ref } from "vue";
import { InteractionRequiredAuthError } from "@azure/msal-browser";
import { msal } from "./auth/msal";
import { loginRequest } from "./auth/msalConfig";
import { describeError } from "./auth/errors";
import { logResult } from "./auth/logResult";
import { getMyGroups } from "./auth/graph";
import { callApi } from "./auth/api";
import { ROLES } from "./auth/roles";
import AccessPicker from "./components/AccessPicker.vue";
import ToastStack from "./components/ToastStack.vue";

const result = ref(null);
const groups = ref([]);
const groupsError = ref(null);
const error = ref(null);
const pending = ref(false);
const signingIn = ref(false);
const apiRoles = ref([]);

const canRequest = computed(() => apiRoles.value.includes(ROLES.REQUESTER));

const name = computed(() => result.value?.account?.name ?? "");
const username = computed(() => result.value?.account?.username ?? "");
const initials = computed(() =>
  name.value.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("")
);

async function onSignedIn(authResult) {
  result.value = authResult;
  logResult(authResult);
  callApi("/api/me", authResult.account)
    .then((me) => {
      apiRoles.value = me.roles;
      console.info("GET /api/me", me);
    })
    .catch((e) => console.warn("GET /api/me failed:", e.message));
  groupsError.value = null;
  try {
    groups.value = await getMyGroups(authResult.account);
  } catch (e) {
    groups.value = [];
    groupsError.value = e.message;
  }
}

let signInAttempt = 0;

async function signIn() {
  const attempt = ++signInAttempt;
  signingIn.value = true;
  error.value = null;
  try {
    const authResult = await msal.loginPopup({ ...loginRequest, overrideInteractionInProgress: true });
    if (attempt !== signInAttempt) return;
    msal.setActiveAccount(authResult.account);
    await onSignedIn(authResult);
  } catch (e) {
    if (attempt !== signInAttempt) return;
    error.value = describeError(e);
  } finally {
    if (attempt === signInAttempt) signingIn.value = false;
  }
}

async function signOut() {
  pending.value = true;
  error.value = null;
  try {
    await msal.clearCache({ account: msal.getActiveAccount() });
    result.value = null;
    groups.value = [];
    apiRoles.value = [];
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
    await onSignedIn(await msal.acquireTokenSilent({ ...loginRequest, account }));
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
  <main class="page">
    <section class="card" :class="{ wide: result }">
      <header class="brand">
        <div class="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" /></svg>
        </div>
        <h1>Just-in-time access</h1>
      </header>

      <template v-if="result">
        <div class="status"><span class="dot" />Logged in</div>
        <div class="user">
          <div class="avatar">{{ initials }}</div>
          <div>
            <p class="name">{{ name }}</p>
            <p class="muted">{{ username }}</p>
          </div>
        </div>

        <div>
          <p class="label">Groups</p>
          <p v-if="groupsError" class="muted">Could not load groups: {{ groupsError }}</p>
          <ul v-else-if="groups.length" class="chips">
            <li v-for="group in groups" :key="group.id" :title="group.id">
              {{ group.displayName ?? group.id }}
            </li>
          </ul>
          <p v-else class="muted">No groups</p>
        </div>

        <AccessPicker v-if="canRequest" :account="result.account" />

        <button class="btn btn-secondary" :disabled="pending" @click="signOut">Sign out</button>
      </template>

      <template v-else>
        <p class="muted">Sign in with your organisation account to continue.</p>
        <button class="btn btn-primary" :disabled="pending" @click="signIn">
          <svg class="ms" viewBox="0 0 21 21" aria-hidden="true">
            <rect x="1" y="1" width="9" height="9" fill="#f25022" />
            <rect x="11" y="1" width="9" height="9" fill="#7fba00" />
            <rect x="1" y="11" width="9" height="9" fill="#00a4ef" />
            <rect x="11" y="11" width="9" height="9" fill="#ffb900" />
          </svg>
          {{ signingIn ? "Waiting for Microsoft…" : "Sign in with Microsoft" }}
        </button>
        <p v-if="signingIn" class="muted hint">Closed the popup? Click again to restart.</p>
      </template>

      <p v-if="error" class="alert" role="alert">
        <strong>{{ error.code }}</strong> {{ error.text }}
      </p>
    </section>
    <ToastStack />
  </main>
</template>
