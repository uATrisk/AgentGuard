import { useState } from "react";
import { api } from "./api";
import { clock, day } from "./events";

export function VerifyChain({
  token,
  reviewer,
}: {
  token: string;
  reviewer: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Not checked");
  async function check() {
    setBusy(true);
    try {
      const r = await api(token, "audit/verify");
      if (
        typeof r.valid !== "boolean" ||
        !Number.isInteger(r.count) ||
        !Number.isFinite(Date.parse(r.checked_at))
      )
        throw Error();
      setMessage(
        (r.valid ? "Chain intact" : "Chain mismatch") +
          " · " +
          r.count +
          " events · " +
          day(r.checked_at) +
          " " +
          clock(r.checked_at),
      );
    } catch {
      setMessage("Verification unavailable. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="chain">
      <div>
        <b>Audit chain</b>
        <p role="status">
          {!reviewer
            ? "Sign in as a reviewer to verify the full chain."
            : busy
              ? "Checking events…"
              : message}
        </p>
      </div>
      {reviewer && (
        <button
          className="secondary"
          disabled={busy}
          aria-busy={busy}
          onClick={check}
        >
          Verify chain
        </button>
      )}
    </div>
  );
}
