import { app } from "@azure/functions";
import { removeExpiredAssignments } from "../jit/cleanup.js";
import { sweepRequests } from "../jit/sweep.js";

app.timer("cleanupExpiredAssignments", {
  schedule: "0 */5 * * * *",
  handler: async (timer, context) => {
    if (timer.isPastDue) {
      context.warn("JIT cleanup is running late: a scheduled run was missed or delayed");
    }
    try {
      await removeExpiredAssignments(context);
    } finally {
      await sweepRequests(context);
    }
  },
});
