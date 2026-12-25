<script setup>
import { onMounted, ref, watch } from "vue";
import { callApi } from "../auth/api";
import { resourceTypeLabel } from "../azure/resourceTypes";

const props = defineProps({ account: { type: Object, required: true } });

const subscriptions = ref([]);
const resourceGroups = ref([]);
const resources = ref([]);
const subscriptionId = ref("");
const resourceGroup = ref("");
const resourceId = ref("");
const loading = ref("");
const error = ref(null);

async function fetchList(what, path) {
  loading.value = what;
  error.value = null;
  try {
    return await callApi(path, props.account);
  } catch (e) {
    error.value = `Could not load ${what}.`;
    console.warn(e.message);
    return [];
  } finally {
    if (loading.value === what) loading.value = "";
  }
}

const segment = encodeURIComponent;

function placeholder(what, parentSelected, items) {
  if (loading.value === what) return "Loading…";
  if (!parentSelected) return "—";
  return items.length ? `Select ${what === "resources" ? "a service" : `a ${what.slice(0, -1)}`}` : `No ${what}`;
}

onMounted(async () => {
  subscriptions.value = await fetchList("subscriptions", "/api/subscriptions");
});

watch(subscriptionId, async (id) => {
  resourceGroup.value = "";
  resourceGroups.value = [];
  if (!id) return;
  const groups = await fetchList("resource groups", `/api/subscriptions/${segment(id)}/resource-groups`);
  if (subscriptionId.value === id) resourceGroups.value = groups;
});

watch(resourceGroup, async (name) => {
  resourceId.value = "";
  resources.value = [];
  if (!name) return;
  const id = subscriptionId.value;
  const items = await fetchList(
    "resources",
    `/api/subscriptions/${segment(id)}/resource-groups/${segment(name)}/resources`
  );
  if (subscriptionId.value === id && resourceGroup.value === name) resources.value = items;
});
</script>

<template>
  <section class="picker">
    <p class="label">Request access</p>

    <label class="field">
      <span>Subscription</span>
      <select v-model="subscriptionId" :disabled="!subscriptions.length">
        <option value="">{{ placeholder("subscriptions", true, subscriptions) }}</option>
        <option v-for="subscription in subscriptions" :key="subscription.id" :value="subscription.id">
          {{ subscription.name }}
        </option>
      </select>
    </label>

    <label class="field">
      <span>Resource group</span>
      <select v-model="resourceGroup" :disabled="!resourceGroups.length">
        <option value="">{{ placeholder("resource groups", subscriptionId, resourceGroups) }}</option>
        <option v-for="group in resourceGroups" :key="group.id" :value="group.name">
          {{ group.name }} · {{ group.location }}
        </option>
      </select>
    </label>

    <label class="field">
      <span>Service</span>
      <select v-model="resourceId" :disabled="!resources.length">
        <option value="">{{ placeholder("resources", resourceGroup, resources) }}</option>
        <option v-for="resource in resources" :key="resource.id" :value="resource.id">
          {{ resource.name }} · {{ resourceTypeLabel(resource.type, resource.kind) }}
        </option>
      </select>
    </label>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>
  </section>
</template>
