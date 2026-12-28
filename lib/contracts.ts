export interface AttendanceCase {
  id: string;
  student: string;
  grade: string;
  school: string;
  period: string;
  daysEnrolled: number;
  daysAbsent: number;
  daysExcused: number;
  note: string;
  source: string;
}

export interface AgentProfile {
  id: string;
  name: string;
  initials: string;
  role: string;
  capability: string;
  owner: string;
  permissions: string[];
  verified: boolean;
  reputation: number;
  completed: number;
  rejected: number;
}

export interface TraceEvent {
  id: string;
  at: string;
  agentId: string | null;
  title: string;
  detail: string;
  status: "success" | "blocked" | "info";
}

export interface Evidence {
  period: string;
  summary: string;
  source: string;
  daysAbsent: number;
  daysEnrolled: number;
  daysExcused: number;
  attendanceRate: number;
}

export interface Draft {
  subject: string;
  body: string;
  mode: "template" | "gemini";
}

export interface WorkflowRun {
  id: string;
  caseId: string;
  mode?: "evidence-recovery";
  status: "running" | "review" | "stopped" | "approved";
  step: number;
  trace: TraceEvent[];
  evidence: Evidence | null;
  draft: Draft | null;
  startedAt: string;
}

export type Scenario = "impersonation" | "fake-reviews" | "bad-work";

export interface ScenarioResult {
  id: string;
  type: Scenario;
  title: string;
  attempt: string;
  response: string;
  agentId: string;
  reputationBefore: number;
  reputationAfter: number;
  at: string;
  outcome: "blocked";
}

export interface Workspace {
  version: number;
  history: {
    actor: string;
    title: string;
    at: string;
    version: number;
    detail: string;
  }[];

  cases: AttendanceCase[];
  agents: AgentProfile[];
  run: WorkflowRun | null;
  previousRuns: Record<string, WorkflowRun>;
  scenarios: ScenarioResult[];
  storage: "demo" | "hosted-demo" | "firestore";
  draftMode: "template" | "gemini";
}

export type WorkspaceAction =
  | {
      action: "start";
      caseId: string;
      version: number;
      previousRunId: string | null;
      mode?: WorkflowRun["mode"];
    }
  | { action: "import"; version: number; rows?: string }
  | { action: "stop" | "approve"; runId: string }
  | { action: "scenario"; scenario: Scenario };
