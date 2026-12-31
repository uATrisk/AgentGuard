export type Item = {
  at: string;
  seq: number;
  actor: string;
  tool: string;
  case_id: string;
  outcome: string;
  reason: string;
  tags: string[];
  request_id: string;
  elapsed_us: number;
};

export type PendingReview = {
  version: string;
  id: string;
  actor: string;
  case_id: string;
  expires: string;
};

export type Data = {
  actor: string;
  role: string;
  version: string;
  events: Item[];
  pending: PendingReview[];
  cases: Record<string, string>;
  escalated: string[];
  grants: Record<string, Record<string, string>>;
  reviewer_can_resolve: boolean;
  permissions: Record<string, string>;
};

export type Reply = {
  outcome: string;
  reason: string;
  tags: string[];
  result?: Record<string, string>;
  request_id: string;
};

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const names: Record<string, string> = {
  "case.read": "Read case",
  "note.preview": "Redact note",
  "case.escalate": "Escalate case",
};

export const demo = "Email alex@example.test about card 4242 4242 4242 4242";

export async function api(
  token: string,
  path: string,
  init: RequestInit = {},
  signal?: AbortSignal,
) {
  const timeoutSignal = AbortSignal.timeout(6000);
  const combined = signal
    ? AbortSignal.any([signal, timeoutSignal])
    : timeoutSignal;
  const r = await fetch("/api/" + path, {
    ...init,
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
    },
    cache: "no-store",
    signal: combined,
  });
  if (!r.ok) {
    let detail = "Request failed";
    try {
      const body = await r.json();
      if (body && typeof body.detail === "string") detail = body.detail;
    } catch {
      // Non-JSON error response
    }
    throw new ApiError(detail, r.status);
  }
  return r.json();
}
