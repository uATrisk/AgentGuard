import type { Item, PendingReview } from "./api";
export function companionStatus(
  target: Item,
  visibleEvents: Item[],
  pending: PendingReview[],
): string | null {
  if (target.tool !== "case.escalate") return null;
  if (!["review", "approved", "rejected", "expired"].includes(target.outcome)) {
    return null;
  }
  const matches = visibleEvents.filter(
    (e) => e.request_id === target.request_id,
  );
  const hasRequest = matches.some((e) => e.outcome === "review");
  const hasResolution = matches.some((e) =>
    ["approved", "rejected", "expired"].includes(e.outcome),
  );
  if (hasRequest && hasResolution) {
    return `Both request and resolution events are visible (${matches.length} linked events).`;
  }
  if (hasRequest && !hasResolution) {
    if (pending.some((p) => p.id === target.request_id)) {
      return "Companion resolution event is still pending human review.";
    }
    return "Companion resolution event is outside the visible window for this session.";
  }
  if (!hasRequest && hasResolution) {
    return "Companion request event is outside the visible window for this session.";
  }
  return null;
}

export const clock = (date: string | Date) =>
  new Date(date).toLocaleTimeString("en-GB");
export const day = (date: string | Date) =>
  new Date(date).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
export const labels: Record<string, string> = {
  allow: "Allowed",
  deny: "Denied",
  review: "Requested",
  pending: "Awaiting review",
  open: "Open",
  escalated: "Escalated",
  approved: "Approved",
  rejected: "Rejected",
  expired: "Expired",
};
export const tools: Record<string, string> = {
  "case.read": "Read case",
  "case.escalate": "Escalate case",
  "note.preview": "Redact note",
};
export const prompts: Record<string, string> = {
  "case.read": "Check the subject and current status of a dispute.",
  "note.preview": "Preview how the gateway masks sensitive text.",
  "case.escalate": "Request a decision from a separate reviewer.",
};
