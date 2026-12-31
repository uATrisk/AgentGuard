import { useState } from "react";
import {
  Check,
  Copy,
  Eye,
  EyeOff,
  ArrowRight,
  ArrowUpRight,
  KeyRound,
} from "lucide-react";
import { Brand } from "./Brand";
import { Modal } from "./Modal";
import { api, type Data } from "./api";
export function Instructions() {
  const command =
    process.env.NEXT_PUBLIC_DOCKER === "1" ? "./key.sh --docker " : "./key.sh ";
  const [copied, copy] = useState(""),
    [error, warn] = useState(false);
  return (
    <div className="keyhelp">
      <p>
        Run one command from the AgentGuard folder. On macOS it copies the key
        for you.
      </p>
      {["nova", "atlas", "rhea"].map((a, i) => (
        <button
          type="button"
          key={a}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(command + a);
              copy(a);
              warn(false);
              setTimeout(() => copy(""), 1800);
            } catch {
              warn(true);
            }
          }}
          title="Copy command"
        >
          <span>{["Operator", "Reader", "Reviewer"][i]}</span>
          <code>{command + a}</code>
          {copied === a ? <Check /> : <Copy />}
        </button>
      ))}
      {error && <p>Clipboard unavailable. Select the command to copy it.</p>}
    </div>
  );
}
export function Login({
  back,
  enter,
}: {
  back: () => void;
  enter: (token: string, data: Data) => void;
}) {
  const [error, setError] = useState(""),
    [visible, toggle] = useState(false),
    [busy, lock] = useState(false),
    [help, tips] = useState(false);
  return (
    <main className="login">
      <section className="cover">
        <button aria-label="Back to home" onClick={back}>
          <Brand />
        </button>
      </section>
      <div className="door">
        <div className="signin">
          <h1>Open workspace</h1>
          <p>Use your local AgentGuard key to sign in.</p>
          <dl className="roles">
            <div>
              <dt>Reader</dt>
              <dd>Read a case and check its status.</dd>
            </div>
            <div>
              <dt>Operator</dt>
              <dd>Mask notes and request escalation.</dd>
            </div>
            <div>
              <dt>Reviewer</dt>
              <dd>Approve or reject a request.</dd>
            </div>
          </dl>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const token = String(
                new FormData(e.currentTarget).get("key"),
              ).trim();
              lock(true);
              try {
                enter(token, await api(token, "console"));
              } catch {
                setError("Check the access key and your local connection.");
              } finally {
                lock(false);
              }
            }}
          >
            <label htmlFor="key">Access key</label>
            <div className="field">
              <KeyRound />
              <input
                id="key"
                name="key"
                type={visible ? "text" : "password"}
                placeholder="Enter your access key"
                required
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="button"
                aria-label={visible ? "Hide key" : "Show key"}
                onClick={() => toggle(!visible)}
              >
                {visible ? <EyeOff /> : <Eye />}
              </button>
            </div>
            {error && <p role="alert">{error}</p>}
            <button className="primary" aria-busy={busy} disabled={busy}>
              {busy ? "Connecting…" : "Open console"}
              <ArrowRight />
            </button>
          </form>
          <button
            className="guide"
            aria-label="Access guide"
            onClick={() => tips(true)}
          >
            Get a demo key <ArrowUpRight />
          </button>
        </div>
      </div>
      {help && (
        <Modal title="Get a demo key" close={() => tips(false)}>
          <Instructions />
        </Modal>
      )}
    </main>
  );
}
