import { useState, useRef, useEffect } from "react";
import { Overview } from "./Overview";
import { Brand } from "./Brand";
import "./landing.css";

const stages = [
  [
    "Agent",
    "Atlas tries to escalate a payment dispute. The gateway denies the reader’s request.",
  ],
  [
    "Gateway",
    "Nova requests the same escalation. The gateway identifies Nova as an operator.",
  ],
  [
    "Policy",
    "An operator can ask for escalation. The case stays open until a separate reviewer decides.",
  ],
  [
    "Reviewer",
    "Rhea approves Nova’s request. The gateway rechecks the policy before it changes the case.",
  ],
  [
    "Audit log",
    "The request and decision share a reference. Open either event in the audit trail to find the other.",
  ],
];
export function Landing({ signIn }: { signIn: () => void }) {
  const [step, setStep] = useState(-1);
  const heading = useRef<HTMLHeadingElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const visited = useRef(false);
  useEffect(() => {
    if (step >= 0) {
      visited.current = true;
      heading.current?.focus({ preventScroll: true });
    } else if (visited.current) start.current?.focus();
  }, [step]);
  return (
    <>
      <div
        className="landing"
        onKeyDown={(e) => {
          if (e.key === "Escape") setStep(-1);
        }}
      >
        <header>
          <Brand />
          <nav>
            <a href="https://github.com/uATrisk/AgentGuard">GitHub</a>
            <button onClick={signIn}>Sign in</button>
          </nav>
        </header>
        <main key={step}>
          {step < 0 ? (
            <>
              <h1>
                <span>Who approved</span>
                <br />
                <span>this escalation?</span>
              </h1>
              <p>
                See what an agent asked to do, which rule applied, and who made
                the decision.
              </p>
              <section>
                <a
                  className="primary"
                  href="https://huggingface.co/spaces/anshtomarrr/AgentGuard"
                >
                  Try the demo
                </a>
                <button ref={start} onClick={() => setStep(0)}>
                  Follow a request
                </button>
              </section>
            </>
          ) : (
            <>
              <div className="stage">Payment review · AG-104</div>
              <h1 ref={heading} tabIndex={-1}>
                {stages[step][0]}
              </h1>
              <p>{stages[step][1]}</p>
              <section>
                <button
                  className="primary"
                  onClick={() =>
                    setStep(step === stages.length - 1 ? -1 : step + 1)
                  }
                >
                  {step === stages.length - 1 ? "Finish" : "Next"}
                </button>
                <button onClick={() => setStep(-1)}>Close tour</button>
              </section>
            </>
          )}
          <small>Browser simulation with fictional cases</small>
        </main>
      </div>
      {step < 0 && <Overview />}
    </>
  );
}
