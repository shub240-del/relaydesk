import { cases } from "./demo-data";
import { type WorkspaceState, WorkflowError } from "./workflow";

// Only known fictional roster IDs can be imported in the pilot sandbox.
export function importRegister(
  state: WorkspaceState,
  rows: string,
  expected: number,
) {
  if (state.run?.status === "running" || state.run?.status === "review")
    throw new WorkflowError("Finish the active case before importing.");
  if (expected !== state.version)
    throw new WorkflowError("The register changed. Refresh before importing.");
  const seen = new Set<string>();
  const version = expected + 1;
  const records = rows
    .trim()
    .split(/\r?\n/)
    .map((raw) => {
      const line = raw
        .split(",")
        .map((cell) => cell.trim())
        .join(",");
      const match = /^([a-z-]+),([1-9]\d{0,2}),(\d{1,3}),(\d{1,3})$/.exec(line);
      const record = cases.find((c) => c.id === match?.[1]);
      if (
        !record ||
        !match ||
        seen.has(record.id) ||
        +match[2] > 365 ||
        +match[3] > +match[2] ||
        +match[4] > +match[3]
      )
        throw new WorkflowError(
          "Use unique fictional IDs and valid enrolled, absent and excused counts.",
          400,
        );
      seen.add(record.id);
      return {
        ...record,
        daysEnrolled: +match[2],
        daysAbsent: +match[3],
        daysExcused: +match[4],
        period:
          "Last " +
          Number(match[2]) +
          (+match[2] === 1 ? " school day" : " school days"),
        source: record.source + " · v" + version,
      };
    });
  return {
    ...state,
    version,
    cases: records,
    run: null,
    previousRuns: {},
    draftLease: null,
    assignedAgents: { intake: null, evidence: null, draft: null },
  };
}
