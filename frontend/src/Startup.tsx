import { useEffect, useState } from "react";

// Match the HTML first paint while access, the route and the operator data resolve.
export function Startup({
  failure,
  retry,
}: {
  failure?: string;
  retry?: () => void;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), 15000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div
      className="agent-launch"
      role={failure ? "alert" : "status"}
      aria-label={failure || "Opening workspace"}
    >
      <span aria-hidden="true">AEGIS</span>
      {(failure || slow) && (
        <>
          <div>{failure || "Still connecting…"}</div>
          <button onClick={retry ?? (() => window.location.reload())}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}
