import { app } from "@azure/functions";
import { notifyApprovers } from "../jit/notifyApprovers.js";

app.serviceBusQueue("notifyApprovers", {
  connection: "ServiceBusConnection",
  queueName: "%SERVICE_BUS_QUEUE_NAME%",
  handler: (message, context) => notifyApprovers({ message, context }),
});
