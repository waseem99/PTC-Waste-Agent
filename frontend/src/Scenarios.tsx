import { useState } from "react";

const scenarios = [
  [
    "Hourly exceptions",
    "The window rate is below target. Can an hourly breach still be valid?",
    "Yes, inspect that hour",
    "No, clear it",
    "Use total waste divided by total production for the overall rate. An individual hour can exceed its applicable target.",
  ],
  [
    "Continuous stops",
    "One stop extends into the next hour. How many stops count overall?",
    "Two stops",
    "One stop",
    "Count the event once overall and once in each overlapping hour. Allocate only the overlapping minutes to each hour.",
  ],
  [
    "D-A · defect share",
    "A tag represents 70% of tag counts. Does that establish its share of wasted units?",
    "Yes, use 70%",
    "Check the counting basis",
    "Tags can overlap. Check the report, its units and the per-channel counts before assigning a quantity.",
  ],
  [
    "D-B · revisions",
    "Two versions cover the same interval. Which counts should you add?",
    "The accepted revision only",
    "Both reports",
    "Check the revision trail. If the accepted version is unclear, refer the conflict for review.",
  ],
  [
    "Sampling gaps",
    "A required inspection slot is missing. What does it mean?",
    "The machine passed",
    "Coverage is incomplete",
    "A missing sample does not establish product quality. Check the sample schedule and the source.",
  ],
  [
    "Downtime",
    "Machine history has a gap. Can you count those minutes as uptime?",
    "Leave them unknown",
    "Assume it ran",
    "Review complete windows independently. A gap cannot establish running time or failure count.",
  ],
  [
    "Independent review",
    "An operator has recorded an action. What can verify its effect?",
    "The original breach",
    "Independent post-action evidence",
    "A reviewer should compare compatible reports from before and after the action. A lower rate alone does not prove a cause.",
  ],
  [
    "Partial waste",
    "Four successive reports contain incremental counts in non-overlapping intervals. How should you total them?",
    "Add the counts once",
    "Subtract the first from the last",
    "Verify the time boundaries and revisions first. Sum counts across the covered intervals, then calculate the rate using total production.",
  ],
] as const;
const correct = [0, 1, 1, 0, 1, 0, 1, 0];
export function Scenarios() {
  const [answers, set] = useState<Record<string, number>>({});
  const [search, find] = useState("");
  const matches = scenarios.filter((row) =>
    row.join(" ").toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="practice">
      <h3>Practice with synthetic evidence</h3>
      <p>Explore examples without changing a case. For investigations, use the approved procedure.</p>
      <label>
        Find a practice scenario
        <input type="search" value={search} onChange={(e) => find(e.target.value)} />
      </label>
      {!matches.length && <p>No matching examples.</p>}
      {matches.map((row) => {
        const [title, question, one, two, reason] = row;
        return (
          <details key={title}>
            <summary>{title}</summary>
            <p>{question}</p>
            <div className="review-actions">
              {[one, two].map((choice, index) => (
                <button
                  key={choice}
                  className="secondary"
                  aria-pressed={answers[title] === index}
                  onClick={() => set({ ...answers, [title]: index })}
                >
                  {choice}
                </button>
              ))}
            </div>
            {answers[title] != null && (
              <p role="status">
                <strong>
                  {answers[title] === correct[scenarios.indexOf(row)] ? "Correct." : "Review the evidence."}
                </strong>{" "}
                {reason}
              </p>
            )}
          </details>
        );
      })}
    </div>
  );
}
