<script setup>
import { onMounted, ref } from "vue";
import { callApi } from "../auth/api";
import { formatDate, scopeName } from "../ui/format";

const props = defineProps({ account: { type: Object, required: true } });
const emit = defineEmits(["navigate"]);

const STATUS_LABELS = {
  pending: "Pending approval",
  approving: "Approving",
  expired: "Expired",
  approved: "Approved",
  active: "Active",
  rejected: "Rejected",
};

const items = ref([]);
const continuationToken = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref(null);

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

onMounted(load);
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
      <li v-for="request in items" :key="request.id" class="request-row">
        <div class="request-main">
          <p class="request-title">
            {{ request.roleName }} <span class="muted-inline">on</span> {{ scopeName(request.resource) }}
          </p>
          <p class="request-meta" :title="request.resource">
            {{ request.hours }} h · requested {{ formatDate(request.createdAt) }}
            <template v-if="request.status === 'pending'"> · awaits approval until {{ formatDate(request.requestExpiresAt) }}</template>
            <template v-else-if="request.accessExpiresAt"> · access until {{ formatDate(request.accessExpiresAt) }}</template>
          </p>
          <p v-if="request.status === 'rejected'" class="request-reason">
            Rejected<template v-if="request.reviewerName"> by {{ request.reviewerName }}</template><template v-if="request.reviewedAt">, {{ formatDate(request.reviewedAt) }}</template><template v-if="request.rejectionReason">: {{ request.rejectionReason }}</template>
          </p>
          <p v-else-if="request.status === 'active' && request.reviewerName" class="request-reason request-reason-ok">
            Approved by {{ request.reviewerName }}
          </p>
        </div>
        <span class="status-chip" :class="`status-${request.status}`">{{ STATUS_LABELS[request.status] ?? request.status }}</span>
      </li>
    </ul>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>

    <button v-if="continuationToken && !loading" class="btn btn-secondary" :disabled="loadingMore" @click="loadMore">
      {{ loadingMore ? "Loading…" : "Load more" }}
    </button>
  </section>
</template>
