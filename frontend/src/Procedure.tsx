const steps = {
  review_evidence: { yes: "record_observation", no: "collect_evidence", unknown: "human_review" },
  record_observation: { yes: "document_action", no: "collect_evidence", unknown: "human_review" },
};
type Edges = Record<string, Record<string, string>>;
const words = (s: string) => s.replaceAll("_", " ");
export default function Procedure({ edges, update }: { edges: Edges; update: (value: Edges) => void }) {
  return (
    <fieldset className="procedure">
      <legend>Review paths</legend>
      <p className="muted">Use fixed evidence checks only. Uncertainty always routes to a reviewer.</p>
      {Object.entries(steps).map(([key, choices]) => (
        <div key={key}>
          <h3>{words(key)}</h3>
          {Object.entries(choices).map(([choice, next]) => (
            <label key={choice}>
              {words(choice)}
              <select
                value={edges[key]?.[choice] ?? next}
                disabled={choice === "unknown"}
                onChange={(e) => update({ ...edges, [key]: { ...edges[key], [choice]: e.target.value } })}
              >
                {[
                  ...new Set(
                    [next, "collect_evidence", "human_review", edges[key]?.[choice]].filter(Boolean),
                  ),
                ].map((item) => (
                  <option value={item} key={item}>
                    {words(item)}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ))}
    </fieldset>
  );
}
