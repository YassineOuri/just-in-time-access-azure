<script setup>
import { computed, onMounted, ref, watch } from "vue";
import { callApi } from "../auth/api";
import { resourceTypeLabel } from "../azure/resourceTypes";
import { formatDate, scopeName } from "../ui/format";
import { showToast } from "../ui/toasts";

const props = defineProps({ account: { type: Object, required: true } });
const emit = defineEmits(["extend"]);

const subscriptions = ref([]);
const resourceGroups = ref([]);
const resources = ref([]);
const subscriptionId = ref("");
const resourceGroup = ref("");
const resourceId = ref("");
const loading = ref("");
const error = ref(null);

const JUSTIFICATION_MIN = 10;
const JUSTIFICATION_MAX = 500;
const SUBMIT_ERRORS = {
  400: "The request was rejected: check the fields.",
  403: "You are not allowed to request access.",
  404: "This resource no longer exists.",
  409: "You already have this role on this scope.",
};
const ERROR_CODES = {
  misconfigured: "Access requests are unavailable: the app is misconfigured. Contact an administrator.",
  scope_not_requestable: "Access to this resource group cannot be requested.",
  assignment_check_failed: "Your current access could not be checked in Azure, try again later.",
};

function alreadyAssignedMessage({ source, scope, expiresAt }) {
  if (source === "jit") return `You already have this role through an approved request, until ${formatDate(expiresAt)}.`;
  if (source === "group") return "You already have this role through one of your groups.";
  if (source === "inherited") return `You already have this role on a parent scope (${scope === "/" ? "root" : scopeName(scope)}), which includes this one.`;
  return "You already have this role on this scope permanently.";
}
const messageFor = (e) => ERROR_CODES[e.body?.error];

const assignableRoles = ref([]);
const roleId = ref("");
const hours = ref(1);
const justification = ref("");
const submitting = ref(false);
const initializing = ref(true);

const selectedRole = computed(() => assignableRoles.value.find((role) => role.id === roleId.value));
const maxHours = computed(() => selectedRole.value?.maxHours ?? 1);
const justificationLength = computed(() => justification.value.trim().length);
const showErrors = ref(false);
const serverFieldErrors = ref([]);

const fieldErrors = computed(() => {
  const errors = {};
  if (!subscriptionId.value) errors.subscriptionId = "Select a subscription.";
  else if (!resourceGroup.value) errors.resourceGroup = "Select a resource group.";
  if (!selectedRole.value) errors.roleId = "Select a role.";
  if (!Number.isInteger(hours.value) || hours.value < 1) {
    errors.hours = "Enter a whole number of hours (1 or more).";
  } else if (selectedRole.value && hours.value > maxHours.value) {
    errors.hours = `${selectedRole.value.name} can be requested for ${maxHours.value} h at most.`;
  }
  if (justificationLength.value < JUSTIFICATION_MIN) {
    errors.justification = `At least ${JUSTIFICATION_MIN} characters (${justificationLength.value}/${JUSTIFICATION_MIN}).`;
  } else if (justificationLength.value > JUSTIFICATION_MAX) {
    errors.justification = `At most ${JUSTIFICATION_MAX} characters.`;
  }
  for (const field of serverFieldErrors.value) errors[field] ??= "Rejected by the server.";
  return errors;
});

const errorFor = (field) => (showErrors.value ? fieldErrors.value[field] : "");

async function fetchList(what, path) {
  loading.value = what;
  error.value = null;
  try {
    return await callApi(path, props.account);
  } catch (e) {
    error.value = messageFor(e) ?? `Could not load ${what}.`;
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
  if (what === "resources") return "Whole resource group";
  return items.length ? `Select a ${what.slice(0, -1)}` : `No ${what}`;
}

onMounted(async () => {
  try {
    const [subscriptionList, roles] = await Promise.all([
      fetchList("subscriptions", "/api/subscriptions"),
      fetchList("roles", "/api/assignable-roles"),
    ]);
    subscriptions.value = subscriptionList;
    assignableRoles.value = roles;
  } finally {
    initializing.value = false;
  }
});

watch(maxHours, (max) => {
  if (hours.value > max) hours.value = max;
});

watch([subscriptionId, resourceGroup, resourceId, roleId, hours, justification], () => {
  serverFieldErrors.value = [];
});


function showRequestToast(request) {
  const what = `${request.roleName} on ${scopeName(request.resource)} for ${request.hours} h`;
  showToast(
    request.existing
      ? { type: "info", title: "Already pending", message: `You already requested ${what}. It awaits approval until ${formatDate(request.requestExpiresAt)}.` }
      : { type: "success", title: "Request submitted", message: `${what}, pending approval until ${formatDate(request.requestExpiresAt)}.` }
  );
}

async function submit() {
  showErrors.value = true;
  if (Object.keys(fieldErrors.value).length) return;
  submitting.value = true;
  try {
    const request = await callApi("/api/requests", props.account, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        subscriptionId: subscriptionId.value,
        resourceGroup: resourceGroup.value,
        ...(resourceId.value && { resourceId: resourceId.value }),
        roleId: roleId.value,
        hours: hours.value,
        justification: justification.value.trim(),
      }),
    });
    justification.value = "";
    showErrors.value = false;
    showRequestToast(request);
  } catch (e) {
    if (e.body?.error === "already_assigned") {
      showToast({
        type: "info",
        title: "Already granted",
        message: alreadyAssignedMessage(e.body),
        ...(e.body.requestId && { action: { label: "Extend", run: () => emit("extend", e.body.requestId) } }),
      });
      return;
    }
    if (e.status === 400) serverFieldErrors.value = e.body?.fields ?? [];
    showToast({
      type: "error",
      title: "Request not submitted",
      message: messageFor(e) ?? SUBMIT_ERRORS[e.status] ?? "The request failed, try again later.",
    });
    console.warn(e.message);
  } finally {
    submitting.value = false;
  }
}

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
    <div v-if="initializing" class="picker-loading" role="status">
      <span class="spinner" aria-hidden="true" />
      Loading subscriptions…
    </div>

    <template v-else>
      <label class="field">
        <span>Subscription</span>
        <select v-model="subscriptionId" :disabled="!subscriptions.length" :aria-invalid="!!errorFor('subscriptionId')">
          <option value="">{{ placeholder("subscriptions", true, subscriptions) }}</option>
          <option v-for="subscription in subscriptions" :key="subscription.id" :value="subscription.id">
            {{ subscription.name }}
          </option>
        </select>
        <small v-if="errorFor('subscriptionId')" class="field-error">{{ errorFor("subscriptionId") }}</small>
      </label>

      <label class="field">
        <span>Resource group</span>
        <select v-model="resourceGroup" :disabled="!resourceGroups.length" :aria-invalid="!!errorFor('resourceGroup')">
          <option value="">{{ placeholder("resource groups", subscriptionId, resourceGroups) }}</option>
          <option v-for="group in resourceGroups" :key="group.id" :value="group.name">
            {{ group.name }} · {{ group.location }}
          </option>
        </select>
        <small v-if="errorFor('resourceGroup')" class="field-error">{{ errorFor("resourceGroup") }}</small>
      </label>

      <label class="field">
        <span>Service</span>
        <select v-model="resourceId" :disabled="!resourceGroup || loading === 'resources'">
          <option value="">{{ placeholder("resources", resourceGroup, resources) }}</option>
          <option v-for="resource in resources" :key="resource.id" :value="resource.id">
            {{ resource.name }} · {{ resourceTypeLabel(resource.type, resource.kind) }}
          </option>
        </select>
        <small v-if="errorFor('resourceId')" class="field-error">{{ errorFor("resourceId") }}</small>
      </label>

      <label class="field">
        <span>Role</span>
        <select v-model="roleId" :disabled="!assignableRoles.length" :aria-invalid="!!errorFor('roleId')">
          <option value="">Select a role</option>
          <option v-for="role in assignableRoles" :key="role.id" :value="role.id">
            {{ role.name }} · max {{ role.maxHours }} h
          </option>
        </select>
        <small v-if="errorFor('roleId')" class="field-error">{{ errorFor("roleId") }}</small>
      </label>

      <label class="field">
        <span>Duration (hours)</span>
        <input v-model.number="hours" type="number" min="1" :max="maxHours" step="1" :aria-invalid="!!errorFor('hours')" />
        <small v-if="errorFor('hours')" class="field-error">{{ errorFor("hours") }}</small>
      </label>

      <label class="field">
        <span>Justification</span>
        <textarea
          v-model="justification"
          rows="3"
          :maxlength="JUSTIFICATION_MAX"
          placeholder="Why do you need this access? (ticket, incident…)"
          :aria-invalid="!!errorFor('justification')"
        />
        <small v-if="errorFor('justification')" class="field-error">{{ errorFor("justification") }}</small>
        <small class="muted">{{ justificationLength }} / {{ JUSTIFICATION_MAX }} · at least {{ JUSTIFICATION_MIN }} characters</small>
      </label>

      <button class="btn btn-primary" :disabled="submitting" @click="submit">
        {{ submitting ? "Requesting…" : "Request access" }}
      </button>
    </template>

    <p v-if="error" class="alert" role="alert">{{ error }}</p>
  </section>
</template>
