import { JIT_PREFIX } from "../azure/roleAssignments.js";

const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;

export function parseJitDescription(description) {
  if (typeof description !== "string") return null;
  const [marker, ...pairs] = description.split(";");
  if (!marker.startsWith(JIT_PREFIX)) return null;

  const fields = Object.fromEntries(pairs.map((pair) => pair.split("=", 2)));
  const expiresAt = ISO_UTC.test(fields.expiresAt ?? "") ? new Date(fields.expiresAt) : null;
  return {
    expiresAt: expiresAt && !Number.isNaN(expiresAt.getTime()) ? expiresAt : null,
    requestedBy: fields.requestedBy ?? null,
  };
}

export function selectAssignmentsToRemove(assignments, now) {
  const toRemove = [];
  for (const assignment of assignments) {
    const jit = parseJitDescription(assignment.description);
    if (!jit) continue;
    if (!jit.expiresAt) toRemove.push({ assignment, reason: "invalid_expiry" });
    else if (jit.expiresAt <= now) toRemove.push({ assignment, reason: "expired", expiresAt: jit.expiresAt });
  }
  return toRemove;
}
