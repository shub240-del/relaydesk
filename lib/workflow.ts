import { randomUUID } from "node:crypto";
import type {
  AttendanceCase,
  Draft,
  Evidence,
  Scenario,
  ScenarioResult,
  TraceEvent,
  WorkflowRun,
  Workspace,
} from "./contracts";
import { cases, operationalProfiles, scenarioProfiles } from "./demo-data";
import {
  coordinatorId,
  discover,
  findPartner,
  reviewAccepted,
  signReview,
  validateFabricatedReviewFixture,
  validateImpersonationFixture,
} from "./identity";

interface DraftLease {
  id: string;
  runId: string;
  expiresAt: number;
}

export interface WorkspaceState extends Omit<
  Workspace,
  "storage" | "draftMode"
> {
  draftLease: DraftLease | null;
  assignedAgents: {
    intake: string | null;
    evidence: string | null;
    draft: string | null;
  };
}

export class WorkflowError extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
  }
}

export function initialWorkspace(): WorkspaceState {
  return {
    cases,
    version: 1,
    history: [],
    agents: [
      ...operationalProfiles.map((profile) => ({
        ...profile,
        verified: true,
        reputation: profile.id === "evidence-backup" ? 54 : 60,
        completed: 0,
        rejected: 0,
      })),
      ...scenarioProfiles,
    ],
    run: null,
    previousRuns: {},
    scenarios: [],
    draftLease: null,
    assignedAgents: { intake: null, evidence: null, draft: null },
  };
}

function event(
  agentId: TraceEvent["agentId"],
  title: string,
  detail: string,
  status: TraceEvent["status"],
): TraceEvent {
  return {
    id: randomUUID(),
    at: new Date().toISOString(),
    agentId,
    title,
    detail,
    status,
  };
}

function withEvents(run: WorkflowRun, ...events: TraceEvent[]): WorkflowRun {
  return { ...run, trace: [...run.trace, ...events] };
}

export function startRun(
  state: WorkspaceState,
  caseId?: string,
  mode?: WorkflowRun["mode"],
): WorkspaceState {
  if (state.run?.status === "running" || state.run?.status === "review") {
    throw new WorkflowError(
      "Review or stop the current run before starting another.",
    );
  }

  const record =
    caseId !== undefined
      ? state.cases.find((item) => item.id === caseId)
      : state.cases[0];
  if (!record) throw new WorkflowError("This sample case does not exist.", 404);

  return {
    ...state,
    // Preserve the last completed decision for each other case in this register.
    previousRuns: state.run
      ? { ...state.previousRuns, [state.run.caseId]: state.run }
      : (state.previousRuns ?? {}),
    run: {
      id: randomUUID(),
      caseId: record.id,
      ...(mode ? { mode } : {}),
      status: "running",
      step: 0,
      trace: [
        event(
          null,
          "Run started",
          mode === "evidence-recovery"
            ? "The coordinator started a recovery drill with fictional records and a simulated reviewer mismatch."
            : "The coordinator requested an attendance follow-up packet.",
          "info",
        ),
      ],
      evidence: null,
      draft: null,
      startedAt: new Date().toISOString(),
    },
    draftLease: null,
    assignedAgents: { intake: null, evidence: null, draft: null },
  };
}

function sourceEvidence(record: AttendanceCase): Evidence {
  const { daysAbsent, daysEnrolled, daysExcused, source } = record;
  return {
    period: record.period,
    source,
    daysAbsent,
    daysEnrolled,
    daysExcused,
    attendanceRate: Math.round((1 - daysAbsent / daysEnrolled) * 1000) / 10,
    summary: `${daysAbsent} ${daysAbsent === 1 ? "absence" : "absences"} in ${daysEnrolled} school ${daysEnrolled === 1 ? "day" : "days"}. ${daysExcused} recorded as excused.`,
  };
}

function mismatchedEvidence(record: AttendanceCase): Evidence {
  return sourceEvidence({ ...record, daysAbsent: record.daysAbsent + 1 });
}

export function evidenceMatches(
  claim: Evidence,
  record: AttendanceCase,
): boolean {
  const source = sourceEvidence(record);
  return (
    Number.isInteger(claim.daysEnrolled) &&
    claim.daysEnrolled > 0 &&
    Number.isInteger(claim.daysAbsent) &&
    claim.daysAbsent >= 0 &&
    Number.isInteger(claim.daysExcused) &&
    claim.daysExcused >= 0 &&
    claim.daysExcused <= claim.daysAbsent &&
    claim.daysAbsent <= claim.daysEnrolled &&
    claim.period === source.period &&
    claim.source === source.source &&
    claim.daysEnrolled === source.daysEnrolled &&
    claim.daysAbsent === source.daysAbsent &&
    claim.daysExcused === source.daysExcused &&
    claim.attendanceRate === source.attendanceRate &&
    claim.summary === source.summary
  );
}

function sameRunningStep(
  run: WorkflowRun | null,
  runId: string,
  step: number,
): run is WorkflowRun {
  return run?.id === runId && run.status === "running" && run.step === step;
}

export function getRecord(
  state: WorkspaceState,
  caseId: string,
): AttendanceCase {
  const record = state.cases.find((item) => item.id === caseId);
  if (!record) throw new WorkflowError("This sample case does not exist.", 404);
  return record;
}

function unavailable(
  state: WorkspaceState,
  run: WorkflowRun,
  capability: string,
): WorkspaceState {
  return {
    ...state,
    draftLease: null,
    run: withEvents(
      { ...run, status: "stopped", evidence: null },
      event(
        null,
        "No eligible agent",
        "Identity or permissions unavailable for " +
          capability +
          ". No further work was delegated.",
        "blocked",
      ),
    ),
  };
}

type Review = (id: string, facts: Evidence) => Evidence;

export function advanceEvidence(
  state: WorkspaceState,
  runId: string,
  step: 0 | 1,
  review: Review = (_, facts) => facts,
): WorkspaceState {
  const run = state.run;
  if (!sameRunningStep(run, runId, step)) return state;

  const record = getRecord(state, run.caseId);
  if (step === 0) {
    const candidate = findPartner(
      state.agents,
      "attendance.read",
      run.id,
      coordinatorId,
    );
    if (!candidate) return unavailable(state, run, "attendance.read");
    const { selected: intake, reason } = candidate;
    return {
      ...state,
      assignedAgents: { ...state.assignedAgents, intake: intake.id },
      run: withEvents(
        { ...run, step: 1, evidence: sourceEvidence(record) },
        event(
          intake.id,
          "Source collected",
          `${reason} Read the ${record.period.toLowerCase()} from ${record.source}.`,
          "success",
        ),
      ),
    };
  }

  const intake = state.assignedAgents.intake;
  if (!intake)
    throw new WorkflowError("The intake agent was not assigned.", 500);
  const partner = findPartner(state.agents, "evidence.verify", run.id, intake);
  if (!partner) return unavailable(state, run, "evidence.verify");
  if (!run.evidence || !evidenceMatches(run.evidence, record)) {
    return {
      ...state,
      run: withEvents(
        { ...run, status: "stopped", evidence: null },
        event(
          intake,
          "Evidence rejected",
          "The intake evidence did not match the source record.",
          "blocked",
        ),
      ),
    };
  }

  const output =
    run.mode === "evidence-recovery"
      ? mismatchedEvidence(record)
      : review(partner.selected.id, { ...run.evidence });
  if (!evidenceMatches(output, record))
    return recoverEvidence(state, run, record, intake, partner, output, review);

  return {
    ...state,
    assignedAgents: { ...state.assignedAgents, evidence: partner.selected.id },
    run: withEvents(
      { ...run, step: 2 },
      event(
        partner.selected.id,
        "Evidence verified",
        `${partner.reason} The source, date window and counts matched the register.`,
        "success",
      ),
    ),
  };
}

function recoverEvidence(
  state: WorkspaceState,
  run: WorkflowRun,
  record: AttendanceCase,
  intakeId: string,
  primary: ReturnType<typeof discover>,
  proposed: Evidence,
  review: Review,
): WorkspaceState {
  if (evidenceMatches(proposed, record)) {
    throw new WorkflowError(
      "The recovery drill did not reject the mismatched evidence.",
      500,
    );
  }

  const reputation = Math.max(0, primary.selected.reputation - 15);
  const agents = state.agents.map((agent) =>
    agent.id === primary.selected.id
      ? { ...agent, reputation, rejected: agent.rejected + 1 }
      : agent,
  );
  const expected = sourceEvidence(record);
  const differences = (Object.keys(expected) as (keyof Evidence)[]).filter(
    (key) => expected[key] !== proposed[key],
  );
  const rejected = event(
    primary.selected.id,
    "Reviewer output rejected",
    `${primary.reason} Mismatch in ${differences.join(", ")}. The reviewer returned ${proposed.daysAbsent} absences. The register shows ${record.daysAbsent}. Trust ${primary.selected.reputation} → ${reputation}.`,
    "blocked",
  );
  const fallback = findPartner(
    agents,
    "evidence.verify",
    run.id,
    intakeId,
    primary.selected.id,
  );
  if (!fallback) {
    return {
      ...state,
      agents,
      run: withEvents(
        { ...run, status: "stopped", evidence: null },
        rejected,
        event(
          null,
          "No eligible backup",
          "The coordinator must resolve this case. No draft was created.",
          "blocked",
        ),
      ),
    };
  }

  const evidence = review(fallback.selected.id, sourceEvidence(record));
  if (!evidenceMatches(evidence, record)) {
    return {
      ...state,
      agents,
      run: withEvents(
        { ...run, status: "stopped", evidence: null },
        rejected,
        event(
          fallback.selected.id,
          "Backup rejected",
          "Backup evidence disagreed with the register. No further reviewers available.",
          "blocked",
        ),
      ),
    };
  }
  return {
    ...state,
    agents,
    assignedAgents: { ...state.assignedAgents, evidence: fallback.selected.id },
    run: withEvents(
      { ...run, step: 2, evidence },
      rejected,
      event(
        fallback.selected.id,
        "Evidence verified by backup",
        `${fallback.reason} The original reviewer was excluded from this handoff. The backup confirmed ${evidence.daysAbsent} absences against ${evidence.source}.`,
        "success",
      ),
    ),
  };
}

export function reserveDraft(
  state: WorkspaceState,
  runId: string,
  leaseId: string,
  now: number,
): WorkspaceState {
  if (!sameRunningStep(state.run, runId, 2) || !state.run.evidence)
    return state;
  if (state.draftLease && state.draftLease.expiresAt > now) return state;
  if (!evidenceMatches(state.run.evidence, getRecord(state, state.run.caseId)))
    return {
      ...state,
      run: withEvents(
        { ...state.run, status: "stopped", evidence: null },
        event(
          null,
          "Source changed",
          "Evidence no longer matches the register.",
          "blocked",
        ),
      ),
      draftLease: null,
    };
  const reviewer = state.assignedAgents.evidence;
  if (!reviewer)
    throw new WorkflowError("The evidence agent was not assigned.", 500);
  const candidate = findPartner(
    state.agents,
    "outreach.draft",
    runId,
    reviewer,
  );
  if (!candidate) return unavailable(state, state.run, "outreach.draft");
  const { selected: draftAgent, reason } = candidate;

  return {
    ...state,
    assignedAgents: { ...state.assignedAgents, draft: draftAgent.id },
    run: state.draftLease
      ? state.run
      : withEvents(
          state.run,
          event(
            draftAgent.id,
            "Draft delegated",
            `${reason} The agent received the verified attendance counts.`,
            "info",
          ),
        ),
    draftLease: { id: leaseId, runId, expiresAt: now + 12000 },
  };
}

export function commitDraft(
  state: WorkspaceState,
  runId: string,
  leaseId: string,
  draft: Draft,
): WorkspaceState {
  const run = state.run;
  if (
    !sameRunningStep(run, runId, 2) ||
    state.draftLease?.id !== leaseId ||
    state.draftLease.expiresAt <= Date.now()
  )
    return state;

  return {
    ...state,
    run: withEvents(
      { ...run, step: 3, status: "review", draft },
      event(
        state.assignedAgents.draft,
        "Draft ready for review",
        draft.mode === "gemini"
          ? "Gemini selected supportive language. The draft’s factual sentence uses validated register counts."
          : "The local drafting agent composed a check-in using the verified attendance counts.",
        "success",
      ),
      event(
        null,
        "Coordinator review required",
        "The draft is held in the case workspace for approval.",
        "info",
      ),
    ),
    draftLease: null,
  };
}

export function stopRun(state: WorkspaceState, runId: string): WorkspaceState {
  const run = state.run;
  if (run?.id !== runId) return state;
  if (run.status !== "running" && run.status !== "review") return state;

  return {
    ...state,
    run: withEvents(
      { ...run, status: "stopped", draft: null },
      event(
        null,
        "Run stopped by coordinator",
        "Late agent output is discarded. This run earned no reputation credit.",
        "blocked",
      ),
    ),
    draftLease: null,
  };
}

export function approveRun(
  state: WorkspaceState,
  runId: string,
): WorkspaceState {
  const run = state.run;
  if (
    run?.id !== runId ||
    run.status !== "review" ||
    !run.draft ||
    !run.evidence
  )
    return state;

  const { intake, evidence, draft } = state.assignedAgents;
  if (!intake || !evidence || !draft)
    throw new WorkflowError("The run is missing agent assignments.", 500);

  if (!evidenceMatches(run.evidence, getRecord(state, run.caseId)))
    throw new WorkflowError(
      "The source changed. Stop this run and verify again.",
    );
  const completed = [
    { agentId: intake, reviewerId: evidence },
    { agentId: evidence, reviewerId: draft },
    { agentId: draft, reviewerId: coordinatorId },
  ].map((claim) => ({ ...claim, workId: `${run.id}:${claim.agentId}` }));

  const verifiedReviews = new Set(
    completed
      .filter((claim) => reviewAccepted(signReview(claim), completed))
      .map(({ agentId }) => agentId),
  );

  return {
    ...state,
    run: withEvents(
      { ...run, status: "approved" },
      event(
        null,
        "Packet approved",
        "The coordinator approved the packet. Three distinct, signed work receipts updated agent reputation.",
        "success",
      ),
    ),
    agents: state.agents.map((agent) =>
      verifiedReviews.has(agent.id)
        ? {
            ...agent,
            reputation: Math.min(100, agent.reputation + 6),
            completed: agent.completed + 1,
          }
        : agent,
    ),
  };
}

const scenarioDetails = {
  impersonation: {
    title: "Impersonation",
    attempt:
      "A fictional candidate claims the registered Evidence Review identity on a discovery request.",
    response:
      "Identity verification rejected the mismatched proof before releasing any evidence. The registered agent’s score was untouched.",
    agentId: "unverified-candidate",
    penalty: 12,
  },
  "fake-reviews": {
    title: "Fake reviews",
    attempt:
      "Three fictional accounts submit endorsements for a beneficiary without participating in completed work.",
    response:
      "All three signatures matched their own test identities. None could prove authorized participation in completed work, so the endorsements earned zero trust.",
    agentId: "review-beneficiary",
    penalty: 8,
  },
  "bad-work": {
    title: "Bad work",
    attempt:
      "A test agent marks an unsupported absence count as verified evidence.",
    response:
      "Reconciliation against the sample register rejected the claim. The result was held before the drafting handoff.",
    agentId: "quality-fixture",
    penalty: 15,
  },
} as const;

export function runScenario(
  state: WorkspaceState,
  scenario: Scenario,
): WorkspaceState {
  if (state.scenarios.some((result) => result.type === scenario)) return state;

  const metadata = scenarioDetails[scenario];
  const record = state.cases[0];
  let blocked: boolean;
  if (scenario === "impersonation") {
    blocked = validateImpersonationFixture();
  } else if (scenario === "fake-reviews") {
    blocked = validateFabricatedReviewFixture(metadata.agentId);
  } else {
    const incorrectClaim = mismatchedEvidence(record);
    blocked = !evidenceMatches(incorrectClaim, record);
  }

  if (!blocked)
    throw new WorkflowError(
      "A validation control did not reject the sample.",
      500,
    );

  const agent = state.agents.find(({ id }) => id === metadata.agentId);
  if (!agent) throw new WorkflowError("The sample actor is missing.", 500);

  const receipt: ScenarioResult = {
    id: randomUUID(),
    type: scenario,
    title: metadata.title,
    attempt: metadata.attempt,
    response: metadata.response,
    agentId: agent.id,
    reputationBefore: agent.reputation,
    reputationAfter: Math.max(0, agent.reputation - metadata.penalty),
    at: new Date().toISOString(),
    outcome: "blocked",
  };
  return {
    ...state,
    agents: state.agents.map((profile) =>
      profile.id === agent.id
        ? {
            ...profile,
            reputation: receipt.reputationAfter,
            rejected: profile.rejected + 1,
          }
        : profile,
    ),
    scenarios: [...state.scenarios, receipt],
  };
}
