export const NOTIFY_RETRY_AFTER_MINUTES = 2;

export async function queueNotification({ request, etag, publish, replace, context }) {
  try {
    await publish(request);
  } catch (e) {
    context.warn(`JIT notification for request ${request.id} not queued, the sweep will retry: ${e.message}`);
    return false;
  }
  try {
    await replace({ ...request, isNotificationSent: true }, etag);
  } catch (e) {
    context.warn(`JIT notification for request ${request.id} queued but not recorded (${e.code ?? "no status"}): ${e.message}`);
  }
  context.info(`JIT notification queued for request ${request.id}`);
  return true;
}
