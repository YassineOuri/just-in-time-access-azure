import { ServiceBusClient } from "@azure/service-bus";
import { getCredential } from "./arm.js";

const NAMESPACE_SETTING = "ServiceBusConnection__fullyQualifiedNamespace";
const QUEUE_SETTING = "SERVICE_BUS_QUEUE_NAME";

let sender;

export const notificationsConfigured = (env = process.env) => Boolean(env[NAMESPACE_SETTING] && env[QUEUE_SETTING]);

function getSender() {
  if (!notificationsConfigured()) throw new Error(`Service Bus is not configured (${NAMESPACE_SETTING}, ${QUEUE_SETTING})`);
  sender ??= new ServiceBusClient(process.env[NAMESPACE_SETTING], getCredential()).createSender(process.env[QUEUE_SETTING]);
  return sender;
}

export async function publishPendingRequest(request) {
  await getSender().sendMessages({
    body: { id: request.id, requesterId: request.requesterId },
    contentType: "application/json",
    messageId: request.id,
    subject: "request.pending",
  });
}
