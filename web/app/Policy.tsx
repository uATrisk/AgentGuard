import { Panel } from "./glass/Glass";
import type { Data } from "./api";
import { tools } from "./events";

export function Policy({ data }: { data: Data }) {
  const roles = Object.keys(data.grants);
  return (
    <Panel name="policy">
      <div className="bar">
        <h2>Tool permissions</h2>
        <code>v{data.version}</code>
      </div>
      <table>
        <caption className="sr">
          Role permissions under policy {data.version}
        </caption>
        <thead>
          <tr>
            <th scope="col">Action</th>
            {roles.map((r) => (
              <th key={r} scope="col">
                {r}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Object.entries({ ...tools, resolve: "Resolve review" }).map(
            ([key, label]) => (
              <tr key={key}>
                <th scope="row">{label}</th>
                {roles.map((r) => {
                  const grant =
                    key === "resolve"
                      ? r === "reviewer" && data.reviewer_can_resolve
                        ? "allow"
                        : "deny"
                      : data.grants[r][key] || "deny";
                  return (
                    <td key={r} className={grant}>
                      {grant === "review"
                        ? "Review"
                        : grant === "allow"
                          ? "Allow"
                          : "Deny"}
                    </td>
                  );
                })}
              </tr>
            ),
          )}
        </tbody>
      </table>
      <p>
        Review means a separate reviewer must decide before the case changes.
        Unlisted tools are denied by default.
      </p>
    </Panel>
  );
}
