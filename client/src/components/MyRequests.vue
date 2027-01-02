<script setup>
import { computed, onMounted, ref } from "vue";
import { callApi } from "../auth/api";
import { formatDate, scopeName } from "../ui/format";
import { showToast } from "../ui/toasts";

const JUSTIFICATION_MIN = 10;
const JUSTIFICATION_MAX = 500;

const props = defineProps({
  account: { type: Object, required: true },
  extendId: { type: String, default: null },
});
const emit = defineEmits(["navigate", "extend-opened"]);

const vFocus = { mounted: (el) => el.focus() };

const STATUS_LABELS = {
  pending: "Pending approval",
  approving: "Approving",
  expired: "Expired",
  approved: "Approved",
  active: "Active",
  rejected: "Rejected",
};
const EXTEND_ERRORS = {
  extension_limit_reached: "This access has already been extended twice. Submit a new request once it ends.",
  grant_not_active: "This access is no longer active. Submit a new request.",
  duration_not_allowed: "The duration is above this role's maximum.",
  scope_not_requestable: "This resource group can no longer be requested.",
  role_not_allowed: "This role can no longer be requested.",
  misconfigured: "Extensions are unavailable: the app is misconfigured. Contact an administrator.",
};

const items = ref([]);
const continuationToken = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref(null);

const extendingId = ref(null);
const extendHours = ref(1);
const extendJustification = ref("");
const extendSubmitting = ref(false);
const extendTried = ref(false);

const extending = computed(() => items.value.find((item) => item.id === extendingId.value) ?? null);
const justificationInvalid = computed(() => {
  const length = extendJustification.value.trim().length;
  return length < JUSTIFICATION_MIN || length > JUSTIFICATION_MAX;
});
const isInstant = computed(() => {
  const allowance = extending.value?.extension;
  return Boolean(allowance?.automaticAvailable && extendHours.value <= allowance.automaticMaxHours);
});

const canExtend = (request) => request.extension && request.extension.left > 0 && !request.extension.open;
const what = (request) => `${request.roleName} on ${scopeName(request.resource)}`;

function allowanceText({ left, open, automaticAvailable, automaticMaxHours }) {
  if (open) return "An extension is waiting for approval";
  if (!left) return "No extension left";
  const count = `${left} extension${left > 1 ? "s" : ""} left`;
  return automaticAvailable ? `${count} · up to ${automaticMaxHours} h applied instantly` : `${count} · needs approval`;
}

async function fetchPage(token) {
  const query = token ? `?continuationToken=${encodeURIComponent(token)}` : "";
  return callApi(`/api/me/requests${query}`, props.account);
}

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const page = await fetchPage(null);
    items.value = page.items;
    continuationToken.value = page.continuationToken;
  } catch (e) {
    error.value = "Your requests could not be loaded.";
    console.warn(e.message);
  } finally {
    loading.value = false;
  }
}

async function loadMore() {
  loadingMore.value = true;
  error.value = null;
  try {
    const page = await fetchPage(continuationToken.value);
    items.value.push(...page.items);
    continuationToken.value = page.continuationToken;
  } catch (e) {
    error.value = "More requests could not be loaded.";
    console.warn(e.message);
  } finally {
    loadingMore.value = false;
  }
}

function openExtend(request) {
  extendingId.value = request.id;
  extendHours.value = 1;
  extendJustification.value = "";
  extendTried.value = false;
}

function closeExtend() {
  extendingId.value = null;
}

function extendToast(result, request) {
  if (result.existing) {
    return { type: "info", title: "Already waiting", message: `An extension of ${what(request)} is already waiting for approval.` };
  }
  if (result.outcome === "extended") {
    return { type: "success", title: "Access extended", message: `${what(request)}, until ${formatDate(result.accessExpiresAt)}.` };
  }
  if (result.outcome === "rejected") {
    return { type: "info", title: "Extension rejected automatically", message: result.rejectionReason };
  }
  return { type: "success", title: "Extension sent for approval", message: `${what(request)}, +${result.hours} h once approved.` };
}

async function submitExtend() {
  extendTried.value = true;
  if (justificationInvalid.value) return;
  const request = extending.value;
  extendSubmitting.value = true;
  try {
    const result = await callApi(`/api/requests/${request.id}/extend`, props.account, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hours: extendHours.value, justification: extendJustification.value.trim() }),
    });
    showToast(extendToast(result, request));
    closeExtend();
    await load();
  } catch (e) {
    showToast({
      type: "error",
      title: "Extension not submitted",
      message: EXTEND_ERRORS[e.body?.error] ?? "The extension failed, try again later.",
    });
    console.warn(e.message);
  } finally {
    extendSubmitting.value = false;
  }
}

onMounted(async () => {
  await load();
  if (!props.extendId) return;
  const target = items.value.find((item) => item.id === props.extendId);
  if (target && canExtend(target)) openExtend(target);
  emit("extend-opened");
});
</script>

<template>
  <section class="requests">
    <div class="view-actions">
      <button class="btn btn-secondary btn-small" :disabled="loading" @click="load">Refresh</button>
    </div>

    <div v-if="loading" class="picker-loading" role="status">
      <span class="spinner" aria-hidden="true" />
      Loading your requests…
    </div>

    <div v-else-if="!items.length && !error" class="empty">
      <p class="empty-title">No requests yet</p>
      <p class="muted">Requests you submit appear here with their status.</p>
      <button class="btn btn-primary btn-small" @click="emit('navigate', 'request')">Request access</button>
    </div>

    <ul v-else class="request-list">
      <li v-for="request in items" :key="request.id" class="request-row review-row">
        <div class="request-top">
          <div class="request-main">
            <p class="request-title" :title="request.resource">
              <span v-if="request.kind === 'extension'" class="kind-chip">Extension +{{ request.hours }} h</span>
              {{ request.roleName }} <span class="muted-inline">on</span> {{ scopeName(request.resource) }}
            </p>
            <p class="request-meta">
              <template v-if="request.kind !== 'extension'">{{ request.hours }} h · </template>requested {{ formatDate(request.createdAt) }}
              <template v-if="request.status === 'pending'"> · awaits approval until {{ formatDate(request.requestExpiresAt) }}</template>
              <template v-else-if="request.accessExpiresAt"> · access until {{ formatDate(request.accessExpiresAt) }}</template>
            </p>
            <p v-if="request.status === 'rejected'" class="request-reason">
              Rejected<template v-if="request.reviewerName && !request.isAutomatic"> by {{ request.reviewerName }}</template><template v-if="request.reviewedAt">, {{ formatDate(request.reviewedAt) }}</template><template v-if="request.rejectionReason">: {{ request.rejectionReason }}</template>
            </p>
            <p v-else-if="request.status === 'active' && request.isAutomatic" class="request-reason request-reason-ok">Applied automatically</p>
            <p v-else-if="request.status === 'active' && request.reviewerName" class="request-reason request-reason-ok">
              Approved by {{ request.reviewerName }}
            </p>
            <p v-if="request.extension" class="request-meta">{{ allowanceText(request.extension) }}</p>
          </div>
          <div class="request-side">
            <span class="status-chip" :class="`status-${request.status}`">{{ STATUS_LABELS[request.status] ?? request.status }}</span>
            <button
              v-if="canExtend(request) && extendingId !== request.id"
              class="btn btn-secondary btn-small"
              @click="openExtend(request)"
            >
              Extend
            </button>
          </div>
        </div>

        <form v-if="extendingId === request.id" class="review-form" @submit.prevent="submitExtend">
          <label class="field" :for="`extend-hours-${request.id}`">
            Extra time
            <select :id="`extend-hours-${request.id}`" v-model.number="extendHours" v-focus>
              <option v-for="h in request.extension.maxHours" :key="h" :value="h">{{ h }} h</option>
            </select>
            <small class="muted">
              {{ isInstant ? "Applied instantly" : "Needs approval" }}, counted from the current end ({{ formatDate(request.accessExpiresAt) }}).
            </small>
          </label>
          <label class="field" :for="`extend-why-${request.id}`">
            Justification
            <textarea
              :id="`extend-why-${request.id}`"
              v-model="extendJustification"
              rows="2"
              :maxlength="JUSTIFICATION_MAX"
              placeholder="Why do you need more time?"
              :aria-invalid="extendTried && justificationInvalid"
              @keydown.esc="closeExtend"
            />
            <small v-if="extendTried && justificationInvalid" class="field-error">Between {{ JUSTIFICATION_MIN }} and {{ JUSTIFICATION_MAX }} characters.</small>
          </label>
          <div class="request-actions">
            <button type="submit" class="btn btn-primary btn-small" :disabled="extendSubmitting">
              {{ extendSubmitting ? "Sending…" : isInstant ? "Extend now" : "Send for approval" }}
            </button>
            <button type="button" class="btn btn-secondary btn-small" :disabled="extendSubmitting" @click="closeExtend">Cancel</button>
          </div>
        </form>
      </li>
    </ul>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>

    <button v-if="continuationToken && !loading" class="btn btn-secondary" :disabled="loadingMore" @click="loadMore">
      {{ loadingMore ? "Loading…" : "Load more" }}
    </button>
  </section>
</template>
