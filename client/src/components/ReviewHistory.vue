<script setup>
import { onMounted, ref } from "vue";
import { callApi } from "../auth/api";
import { formatDate, scopeName } from "../ui/format";

const props = defineProps({ account: { type: Object, required: true } });

const FILTERS = [
  { id: "all", label: "All" },
  { id: "approved", label: "Approved" },
  { id: "rejected", label: "Rejected" },
];
const STATUS_LABELS = {
  approving: "Approving",
  active: "Active",
  expired: "Ended",
  rejected: "Rejected",
};

const filter = ref("all");
const items = ref([]);
const continuationToken = ref(null);
const loading = ref(true);
const loadingMore = ref(false);
const error = ref(null);

async function fetchPage(token) {
  const query = new URLSearchParams({ filter: filter.value });
  if (token) query.set("continuationToken", token);
  return callApi(`/api/approvals/history?${query}`, props.account);
}

async function load() {
  loading.value = true;
  error.value = null;
  try {
    const page = await fetchPage(null);
    items.value = page.items;
    continuationToken.value = page.continuationToken;
  } catch (e) {
    error.value = "Your review history could not be loaded.";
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
    error.value = "More of your history could not be loaded.";
    console.warn(e.message);
  } finally {
    loadingMore.value = false;
  }
}

function selectFilter(id) {
  if (filter.value === id) return;
  filter.value = id;
  load();
}

onMounted(load);
</script>

<template>
  <section class="requests">
    <div class="view-actions view-actions-split">
      <div class="filter-chips" role="group" aria-label="Filter by decision">
        <button
          v-for="option in FILTERS"
          :key="option.id"
          class="filter-chip"
          :aria-pressed="filter === option.id"
          :disabled="loading"
          @click="selectFilter(option.id)"
        >
          {{ option.label }}
        </button>
      </div>
      <button class="btn btn-secondary btn-small" :disabled="loading" @click="load">Refresh</button>
    </div>

    <div v-if="loading" class="picker-loading" role="status">
      <span class="spinner" aria-hidden="true" />
      Loading your review history…
    </div>

    <div v-else-if="!items.length && !error" class="empty">
      <p class="empty-title">No decisions yet</p>
      <p class="muted">Requests and extensions you approve or reject appear here, most recent first.</p>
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
              {{ request.requesterName ?? request.requesterId }}<template v-if="request.kind !== 'extension'"> · {{ request.hours }} h</template>
              · reviewed {{ formatDate(request.reviewedAt) }}
              <template v-if="request.accessExpiresAt && request.status !== 'rejected'"> · access until {{ formatDate(request.accessExpiresAt) }}</template>
            </p>
            <blockquote class="request-justification">{{ request.justification }}</blockquote>
            <p v-if="request.status === 'rejected' && request.rejectionReason" class="request-reason">{{ request.rejectionReason }}</p>
          </div>
          <div class="request-side">
            <span class="status-chip" :class="`status-${request.status}`">{{ STATUS_LABELS[request.status] ?? request.status }}</span>
          </div>
        </div>
      </li>
    </ul>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>

    <button v-if="continuationToken && !loading" class="btn btn-secondary" :disabled="loadingMore" @click="loadMore">
      {{ loadingMore ? "Loading…" : "Load more" }}
    </button>
  </section>
</template>
