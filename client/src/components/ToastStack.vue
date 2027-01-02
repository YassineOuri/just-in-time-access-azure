<script setup>
import { dismissToast, toasts } from "../ui/toasts";

const ICONS = {
  success: "M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4L9 16.2Z",
  info: "M11 7h2v2h-2V7Zm0 4h2v6h-2v-6Zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z",
  error: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm1 15h-2v-2h2v2Zm0-4h-2V7h2v6Z",
};
</script>

<template>
  <div class="toasts" aria-live="polite">
    <TransitionGroup name="toast">
      <div
        v-for="toast in toasts"
        :key="toast.id"
        class="toast"
        :class="`toast-${toast.type}`"
        :role="toast.type === 'error' ? 'alert' : 'status'"
      >
        <svg class="toast-icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICONS[toast.type]" /></svg>
        <div class="toast-body">
          <p class="toast-title">{{ toast.title }}</p>
          <p v-if="toast.message" class="toast-message">{{ toast.message }}</p>
          <button
            v-if="toast.action"
            class="btn btn-secondary btn-small toast-action"
            @click="
              toast.action.run();
              dismissToast(toast.id);
            "
          >
            {{ toast.action.label }}
          </button>
        </div>
        <button class="toast-close" aria-label="Dismiss" @click="dismissToast(toast.id)">×</button>
      </div>
    </TransitionGroup>
  </div>
</template>
