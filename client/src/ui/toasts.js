import { reactive } from "vue";

const SUCCESS_TIMEOUT_MS = 6000;

export const toasts = reactive([]);
let nextId = 1;

export function dismissToast(id) {
  const index = toasts.findIndex((toast) => toast.id === id);
  if (index !== -1) toasts.splice(index, 1);
}

export function showToast({ type = "info", title, message }) {
  const id = nextId++;
  toasts.push({ id, type, title, message });
  if (type !== "error") setTimeout(() => dismissToast(id), SUCCESS_TIMEOUT_MS);
  return id;
}
