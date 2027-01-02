<script setup>
import { onMounted, ref, watch } from "vue";
import { callApi } from "../auth/api";
import { formatDate, scopeName } from "../ui/format";
import { showToast } from "../ui/toasts";

const REASON_MAX = 500;

const props = defineProps({ account: { type: Object, required: true } });
const emit = defineEmits(["count"]);

const vFocus = { mounted: (el) => el.focus() };

const items = ref([]);
const continuationToken = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref(null);

const confirmingId = ref(null);
const rejectingId = ref(null);
const reason = ref("");
const busyId = ref(null);

const GONE = {
  already_reviewed: { title: "Already handled", message: "Another approver handled this request first." },
  request_expired: { title: "Request expired", message: "This request was not reviewed within 24 hours." },
  not_found: { title: "Request not found", message: "This request no longer exists." },
};
const ACTION_ERRORS = {
  assignment_failed: "Azure could not create the role assignment. The request is still pending, try again later.",
  misconfigured: "Approvals are unavailable: the app is misconfigured. Contact an administrator.",
  request_store_unavailable: "The request store is unavailable, try again later.",
};

watch([items, continuationToken], () => emit("count", { count: items.value.length, more: Boolean(continuationToken.value) }), {
  deep: true,
});

const isExtension = (request) => request.kind === "extension";
const what = (request) =>
  isExtension(request)
    ? `${request.roleName} on ${scopeName(request.resource)} extended by ${request.hours} h`
    : `${request.roleName} on ${scopeName(request.resource)} for ${request.hours} h`;

const HOUR_MS = 60 * 60 * 1000;
const estimatedEnd = (request) =>
  new Date(Math.max(Date.now(), new Date(request.previousAccessExpiresAt).getTime()) + request.hours * HOUR_MS).toISOString();

async function fetchPage(token) {
  const query = token ? `?continuationToken=${encodeURIComponent(token)}` : "";
  return callApi(`/api/approvals${query}`, props.account);
}

async function load() {
  loading.value = true;
  error.value = null;
  closeForms();
  try {
    const page = await fetchPage(null);
    items.value = page.items;
    continuationToken.value = page.continuationToken;
  } catch (e) {
    error.value = "Pending requests could not be loaded.";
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

function closeForms() {
  confirmingId.value = null;
  rejectingId.value = null;
  reason.value = "";
}

function startApprove(request) {
  closeForms();
  confirmingId.value = request.id;
}

function startReject(request) {
  closeForms();
  rejectingId.value = request.id;
}

const remove = (request) => (items.value = items.value.filter((item) => item.id !== request.id));

async function act(request, action, body) {
  busyId.value = request.id;
  try {
    const result = await callApi(`/api/approvals/${request.requesterId}/${request.id}/${action}`, props.account, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    });
    remove(request);
    closeForms();
    return result;
  } catch (e) {
    const gone = GONE[e.body?.error];
    if (gone) {
      remove(request);
      closeForms();
      showToast({ type: "info", ...gone });
    } else {
      showToast({
        type: "error",
        title: action === "approve" ? "Approval failed" : "Rejection failed",
        message: ACTION_ERRORS[e.body?.error] ?? "The action failed, try again later.",
      });
    }
    console.warn(e.message);
    return null;
  } finally {
    busyId.value = null;
  }
}

async function approve(request) {
  const result = await act(request, "approve");
  if (!result) return;
  showToast(
    result.outcome === "approved"
      ? {
          type: "success",
          title: isExtension(request) ? "Access extended" : "Access granted",
          message: `${request.requesterName ?? "The requester"} has ${what(request)}, until ${formatDate(result.accessExpiresAt)}.`,
        }
      : { type: "info", title: "Rejected automatically", message: result.rejectionReason }
  );
}

async function reject(request) {
  const result = await act(request, "reject", { reason: reason.value.trim() || null });
  if (!result) return;
  showToast({ type: "success", title: "Request rejected", message: `${what(request)}, requested by ${request.requesterName ?? "unknown"}.` });
}

onMounted(load);
</script>

<template>
  <section class="requests">
    <div class="view-actions">
      <button class="btn btn-secondary btn-small" :disabled="loading || busyId !== null" @click="load">Refresh</button>
    </div>

    <div v-if="loading" class="picker-loading" role="status">
      <span class="spinner" aria-hidden="true" />
      Loading pending requests…
    </div>

    <div v-else-if="!items.length && !error" class="empty">
      <p class="empty-title">Nothing to review</p>
      <p class="muted">Requests from other people appear here, oldest first.</p>
    </div>

    <ul v-else class="request-list">
      <li v-for="request in items" :key="request.id" class="request-row review-row">
        <div class="request-main">
          <p class="request-title" :title="request.resource">
            <span v-if="isExtension(request)" class="kind-chip">Extension +{{ request.hours }} h</span>
            {{ request.roleName }} <span class="muted-inline">on</span> {{ scopeName(request.resource) }}
          </p>
          <p class="request-meta">
            {{ request.requesterName ?? request.requesterId }}<template v-if="!isExtension(request)"> · {{ request.hours }} h</template> · requested
            {{ formatDate(request.createdAt) }} · awaits approval until {{ formatDate(request.requestExpiresAt) }}
          </p>
          <p v-if="isExtension(request) && request.previousAccessExpiresAt" class="request-meta">
            Current end {{ formatDate(request.previousAccessExpiresAt) }} → about
            {{ formatDate(estimatedEnd(request)) }}
          </p>
          <blockquote class="request-justification">{{ request.justification }}</blockquote>
        </div>

        <div v-if="confirmingId === request.id" class="review-form" role="group" aria-label="Confirm approval">
          <p class="review-confirm">
            Grant <strong>{{ what(request) }}</strong> to {{ request.requesterName ?? "this requester" }}?
          </p>
          <div class="request-actions">
            <button v-focus class="btn btn-primary btn-small" :disabled="busyId === request.id" @click="approve(request)">
              {{ busyId === request.id ? "Granting…" : "Confirm approval" }}
            </button>
            <button class="btn btn-secondary btn-small" :disabled="busyId === request.id" @click="closeForms">Cancel</button>
          </div>
        </div>

        <div v-else-if="rejectingId === request.id" class="review-form">
          <label class="field">
            Reason (optional)
            <textarea
              v-model="reason"
              v-focus
              rows="2"
              :maxlength="REASON_MAX"
              placeholder="Shown to the requester"
              @keydown.esc="closeForms"
            />
            <small class="muted">{{ reason.length }}/{{ REASON_MAX }}</small>
          </label>
          <div class="request-actions">
            <button class="btn btn-danger btn-small" :disabled="busyId === request.id" @click="reject(request)">
              {{ busyId === request.id ? "Rejecting…" : "Confirm rejection" }}
            </button>
            <button class="btn btn-secondary btn-small" :disabled="busyId === request.id" @click="closeForms">Cancel</button>
          </div>
        </div>

        <div v-else class="request-actions">
          <button class="btn btn-primary btn-small" :disabled="busyId !== null" @click="startApprove(request)">Approve</button>
          <button class="btn btn-secondary btn-small" :disabled="busyId !== null" @click="startReject(request)">Reject</button>
        </div>
      </li>
    </ul>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>

    <button v-if="continuationToken && !loading" class="btn btn-secondary" :disabled="loadingMore" @click="loadMore">
      {{ loadingMore ? "Loading…" : "Load more" }}
    </button>
  </section>
</template>
