import { useState } from "react";
import { demo, names } from "./api";
import { prompts } from "./events";
export function CaseTools({
  id,
  busy,
  submit,
  clear,
}: {
  id: string;
  busy: boolean;
  submit: (body: object) => void;
  clear: () => void;
}) {
  const [tool, choose] = useState("case.read"),
    [note, edit] = useState(demo);
  return (
    <form
      className="toolform"
      aria-busy={busy}
      onSubmit={(e) => {
        e.preventDefault();
        submit({
          tool,
          case_id: id,
          ...(tool === "note.preview" ? { note } : {}),
        });
      }}
    >
      <fieldset disabled={busy}>
        <div className="toolrow">
          <div className="toolpicker" role="group" aria-label="Choose a tool">
            {Object.entries(names).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tool === key}
                onClick={() => {
                  choose(key);
                  clear();
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <button className="primary" type="submit">
            {busy ? "Running…" : "Run tool"}
          </button>
        </div>
        {tool === "note.preview" ? (
          <label className="note">
            Note{" "}
            <small className="synthetic-warning">Synthetic data only</small>
            <textarea
              required
              maxLength={500}
              value={note}
              onChange={(e) => {
                edit(e.target.value);
                clear();
              }}
            />
          </label>
        ) : (
          <p>{prompts[tool]}</p>
        )}
      </fieldset>
    </form>
  );
}
