<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { InteractionRequiredAuthError } from "@azure/msal-browser";
import { msal } from "./auth/msal";
import { loginRequest } from "./auth/msalConfig";
import { describeError } from "./auth/errors";
import { logResult } from "./auth/logResult";
import { getMyGroups } from "./auth/graph";
import { callApi } from "./auth/api";
import { ROLES } from "./auth/roles";
import AccessPicker from "./components/AccessPicker.vue";
import Approvals from "./components/Approvals.vue";
import ReviewHistory from "./components/ReviewHistory.vue";
import MyRequests from "./components/MyRequests.vue";
import ToastStack from "./components/ToastStack.vue";

const result = ref(null);
const groups = ref([]);
const groupsError = ref(null);
const error = ref(null);
const pending = ref(false);
const signingIn = ref(false);
const apiRoles = ref([]);
const rolesLoaded = ref(false);

const approvalCount = ref(null);
const extendTarget = ref(null);

const VIEWS = [
  { id: "request", role: ROLES.REQUESTER, label: "Request access", icon: "M7 14a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm5.6-4A6 6 0 1 0 12.6 14H16v3h3v-3h2v-4h-8.4Z" },
  { id: "my-requests", role: ROLES.REQUESTER, label: "My requests", icon: "M4 6h2v2H4V6Zm4 0h12v2H8V6Zm-4 5h2v2H4v-2Zm4 0h12v2H8v-2Zm-4 5h2v2H4v-2Zm4 0h12v2H8v-2Z" },
  { id: "approvals", role: ROLES.APPROVER, label: "Approvals", icon: "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z" },
  { id: "history", role: ROLES.APPROVER, label: "Review history", icon: "M13 3a9 9 0 0 0-9 9H1l4 4 4-4H6a7 7 0 1 1 2.05 4.95l-1.42 1.42A9 9 0 1 0 13 3Zm-1 5v5l4.25 2.52.77-1.28-3.52-2.09V8H12Z" },
];
const visibleViews = computed(() => VIEWS.filter((view) => apiRoles.value.includes(view.role)));
const viewFromHash = () => window.location.hash.slice(1);
const currentView = ref(viewFromHash());
const activeView = computed(() => visibleViews.value.find((view) => view.id === currentView.value) ?? visibleViews.value[0] ?? null);

const approvalBadge = computed(() => {
  if (!approvalCount.value?.count) return null;
  return `${approvalCount.value.count}${approvalCount.value.more ? "+" : ""}`;
});

function loadApprovalCount(account) {
  callApi("/api/approvals", account)
    .then((page) => (approvalCount.value = { count: page.items.length, more: Boolean(page.continuationToken) }))
    .catch((e) => console.warn("GET /api/approvals failed:", e.message));
}

function navigate(id) {
  currentView.value = id;
}

function openExtend(requestId) {
  extendTarget.value = requestId;
  navigate("my-requests");
}

watch(
  () => activeView.value?.id,
  (id) => id && history.replaceState(null, "", `#${id}`)
);
window.addEventListener("hashchange", () => (currentView.value = viewFromHash()));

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
      if (me.roles.includes(ROLES.APPROVER)) loadApprovalCount(authResult.account);
      console.info("GET /api/me", me);
    })
    .catch((e) => console.warn("GET /api/me failed:", e.message))
    .finally(() => (rolesLoaded.value = true));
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
    approvalCount.value = null;
    rolesLoaded.value = false;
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
  <div v-if="result" class="shell">
    <aside class="sidebar">
      <header class="brand">
        <div class="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" /></svg>
        </div>
        <span class="brand-name">Just-in-time access</span>
      </header>

      <nav class="nav" aria-label="Main">
        <button
          v-for="view in visibleViews"
          :key="view.id"
          class="nav-item"
          :aria-current="activeView?.id === view.id ? 'page' : undefined"
          @click="navigate(view.id)"
        >
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="view.icon" /></svg>
          {{ view.label }}
          <span v-if="view.id === 'approvals' && approvalBadge" class="nav-badge" :aria-label="`${approvalBadge} pending`">{{ approvalBadge }}</span>
        </button>
      </nav>

      <div class="sidebar-user">
        <div class="user">
          <div class="avatar">{{ initials }}</div>
          <div>
            <p class="name">{{ name }}</p>
            <p class="muted small">{{ username }}</p>
          </div>
        </div>
        <ul v-if="groups.length" class="chips chips-small" aria-label="Groups">
          <li v-for="group in groups" :key="group.id" :title="group.id">{{ group.displayName ?? group.id }}</li>
        </ul>
        <p v-else-if="groupsError" class="muted small">Groups unavailable</p>
        <button class="btn btn-secondary btn-small" :disabled="pending" @click="signOut">
          <svg viewBox="0 0 24 24" aria-hidden="true" class="btn-icon"><path d="M10 17v-3H3v-4h7V7l5 5-5 5Zm9 4h-7v-2h7V5h-7V3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2Z" /></svg>
          Sign out
        </button>
      </div>
    </aside>

    <main class="content">
      <h1 v-if="activeView" class="view-title">{{ activeView.label }}</h1>
      <p v-if="error" class="alert" role="alert">
        <strong>{{ error.code }}</strong> {{ error.text }}
      </p>

      <div v-if="!rolesLoaded" class="picker-loading" role="status">
        <span class="spinner" aria-hidden="true" />
        Checking your access…
      </div>
      <p v-else-if="!activeView" class="notice">
        Your account has no role in this app. Ask an administrator to assign <strong>JIT.requester</strong> or <strong>JIT.approver</strong> in Entra ID (Enterprise applications → just-in-time-api).
      </p>
      <div v-else class="view">
        <AccessPicker v-if="activeView.id === 'request'" :account="result.account" @extend="openExtend" />
        <MyRequests
          v-else-if="activeView.id === 'my-requests'"
          :account="result.account"
          :extend-id="extendTarget"
          @navigate="navigate"
          @extend-opened="extendTarget = null"
        />
        <Approvals v-else-if="activeView.id === 'approvals'" :account="result.account" @count="approvalCount = $event" />
        <ReviewHistory v-else :account="result.account" />
      </div>
    </main>
    <ToastStack />
  </div>

  <main v-else class="page">
    <section class="card">
      <header class="brand">
        <div class="logo" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" /></svg>
        </div>
        <h1>Just-in-time access</h1>
      </header>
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
      <p v-if="error" class="alert" role="alert">
        <strong>{{ error.code }}</strong> {{ error.text }}
      </p>
    </section>
    <ToastStack />
  </main>
</template>
