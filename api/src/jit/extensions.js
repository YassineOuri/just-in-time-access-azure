import { createHash } from "node:crypto";
import { STATUS } from "./accessRequest.js";
import { findAssignableRole } from "./assignableRoles.js";
import { JUSTIFICATION_MAX, JUSTIFICATION_MIN, parseHours } from "./validateRequest.js";

export const AUTO_EXTENSION_MAX_HOURS = 1;
export const MAX_AUTO_EXTENSIONS = 1;
export const MAX_EXTENSIONS = 2;
export const AUTOMATIC_REVIEWER = { id: null, name: "Automatic" };

const HOUR_MS = 60 * 60 * 1000;
const ALLOWED_FIELDS = new Set(["hours", "justification"]);

export function parseExtensionBody(body) {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return { errors: ["body"] };
  const errors = Object.keys(body).filter((key) => !ALLOWED_FIELDS.has(key));
  const hours = parseHours(body.hours);
  if (!Number.isInteger(hours) || hours < 1) errors.push("hours");
  const justification = typeof body.justification === "string" ? body.justification.trim() : "";
  if (justification.length < JUSTIFICATION_MIN || justification.length > JUSTIFICATION_MAX) errors.push("justification");
  return errors.length ? { errors } : { value: { hours, justification } };
}

export function extensionId(originalId, sequence) {
  const bytes = createHash("sha1")
    .update(Buffer.from(originalId.replaceAll("-", ""), "hex"))
    .update(`extension:${sequence}`)
    .digest()
    .subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function extensionEnd(currentEnd, hours, now) {
  const base = Math.max(now.getTime(), currentEnd ? new Date(currentEnd).getTime() : 0);
  return new Date(base + hours * HOUR_MS).toISOString();
}

const isApplied = (extension) => extension.extendedAt != null;
const isOpen = (extension, now) =>
  extension.status === STATUS.APPROVING || (extension.status === STATUS.PENDING && new Date(extension.requestExpiresAt) > now);

export function planExtension({ original, extensions, hours, now }) {
  const open = extensions.find((extension) => isOpen(extension, now));
  if (open) return { open };
  const applied = extensions.filter(isApplied);
  if (applied.length >= MAX_EXTENSIONS) return { limitReached: true };
  const automatic =
    hours <= AUTO_EXTENSION_MAX_HOURS &&
    applied.filter((extension) => extension.isAutomatic).length < MAX_AUTO_EXTENSIONS &&
    new Date(original.accessExpiresAt) > now;
  return { automatic };
}

export function extensionAllowance({ original, extensions, now }) {
  const applied = extensions.filter(isApplied);
  const left = Math.max(0, MAX_EXTENSIONS - applied.length);
  return {
    left,
    open: extensions.some((extension) => isOpen(extension, now)),
    automaticAvailable:
      left > 0 &&
      applied.filter((extension) => extension.isAutomatic).length < MAX_AUTO_EXTENSIONS &&
      new Date(original.accessExpiresAt) > now,
    automaticMaxHours: AUTO_EXTENSION_MAX_HOURS,
    maxHours: findAssignableRole(original.roleId)?.maxHours ?? 0,
  };
}
