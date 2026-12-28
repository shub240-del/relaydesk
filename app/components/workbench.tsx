"use client";

import * as Dialog from "@radix-ui/react-dialog";
import "./inbox.css";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  BookOpenCheck,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleStop,
  ClipboardList,
  Clock3,
  FileCheck2,
  FileText,
  FlaskConical,
  GraduationCap,
  Layers3,
  ListFilter,
  LoaderCircle,
  Mail,
  Network,
  Play,
  RotateCcw,
  Upload,
  X,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Users,
} from "lucide-react";
import type {
  AgentProfile,
  AttendanceCase,
  Scenario,
  ScenarioResult,
  WorkflowRun,
  Workspace,
  WorkspaceAction,
} from "../../lib/contracts";

type View = "history" | "cases" | "agents" | "checks";
type RequestData = { workspace?: Workspace; error?: string };

const navigation = [
  { id: "cases", label: "Case inbox", icon: ClipboardList },
  { id: "history", label: "Audit history", icon: Clock3 },
  { id: "agents", label: "Agent network", icon: Network },
  { id: "checks", label: "Safety checks", icon: ShieldCheck },
] as const satisfies readonly {
  id: View;
  label: string;
  icon: typeof ClipboardList;
}[];

const scenarios = [
  {
    id: "impersonation",
    title: "Identity mismatch",
    label: "Impersonation",
    description:
      "Check whether an agent can use a registered identity without its verified credentials.",
    icon: BadgeCheck,
  },
  {
    id: "fake-reviews",
    title: "Unverified endorsements",
    label: "Fabricated reviews",
    description:
      "Check whether endorsements can raise trust without verified collaboration receipts.",
    icon: Users,
  },
  {
    id: "bad-work",
    title: "Unsupported work",
    label: "Bad work",
    description:
      "Check whether a submitted result can advance if the attendance record disagrees with it.",
    icon: FileCheck2,
  },
] as const satisfies readonly {
  id: Scenario;
  title: string;
  label: string;
  description: string;
  icon: typeof BadgeCheck;
}[];

const workflowSteps = [
  {
    name: "Collect attendance record",
    description: "Locate the sample record and share the attendance facts.",
    icon: ClipboardList,
  },
  {
    name: "Verify the evidence",
    description: "Check the record, counts and reporting window.",
    icon: BookOpenCheck,
  },
  {
    name: "Prepare family outreach",
    description: "Draft a message for staff review.",
    icon: Mail,
  },
] as const;

const workflowStatuses = {
  running: { label: "In progress", tone: "progress" },
  review: { label: "Needs review", tone: "attention" },
  stopped: { label: "Stopped", tone: "muted" },
  approved: { label: "Approved", tone: "success" },
} as const;

async function requestWorkspace(
  context: string | undefined,
  command?: WorkspaceAction,
  signal?: AbortSignal,
): Promise<Workspace> {
  const response = await fetch(context ? "/api/district" : "/api/workspace", {
    ...(command
      ? {
          method: "POST",
          body: JSON.stringify(command),
        }
      : { cache: "no-store" }),
    headers: {
      ...(context ? { "X-Relaydesk-Context": context } : {}),
      ...(command ? { "Content-Type": "application/json" } : {}),
    },
    signal,
  });
  if (context && (response.status === 401 || response.status === 403))
    location.replace("/sign-in");
  const data: RequestData = await response.json();
  if (!response.ok || !data.workspace) {
    throw new Error(
      data.error || "The workspace could not be loaded. Try again.",
    );
  }
  return data.workspace;
}

function errorMessage(error: unknown) {
  return error instanceof Error
    ? error.message
    : "Something went wrong. Try again.";
}

function Status({
  tone,
  children,
}: {
  tone: string;
  children: React.ReactNode;
}) {
  return (
    <span className={`status status-${tone}`}>
      <span aria-hidden="true" />
      {children}
    </span>
  );
}

function Brand() {
  return (
    <div className="brand">
      <span className="brand-icon" aria-hidden="true">
        <Layers3 size={20} strokeWidth={2.1} />
      </span>
      <span>
        relaydesk<span className="brand-period">.</span>
      </span>
    </div>
  );
}

function timeLabel(time: string) {
  return new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(time));
}

export function Workbench({
  district,
  uid,
  viewer = false,
}: {
  district?: string;
  uid?: string;
  viewer?: boolean;
}) {
  const context = district
    ? [uid, district, viewer ? "viewer" : "coordinator"].join(":")
    : undefined;
  const [importOpen, setImportOpen] = useState(false);
  const [rows, setRows] = useState(
    "casey-morgan,20,4,2\njordan-lee,20,3,1\navery-patel,20,2,0",
  );

  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [view, setView] = useState<View>("cases");
  const [caseId, setCaseId] = useState<string>();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const advanceRequest = useRef<AbortController | null>(null);
  const run = workspace?.run;

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      setError("");
      try {
        const next = await requestWorkspace(context, undefined, signal);
        if (!signal?.aborted) {
          setWorkspace(next);
          setCaseId(
            (previous) => previous || next.run?.caseId || next.cases[0]?.id,
          );
        }
      } catch (failure) {
        if (!signal?.aborted) setError(errorMessage(failure));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [context],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  useEffect(() => {
    if (!workspace || busy || loading || importOpen) return;
    // Do not let background reads overwrite a decision or replace a register being edited.
    const controller = new AbortController();
    advanceRequest.current = controller;
    let pending = false;
    let timer: number;
    const refresh = async () => {
      if (pending || controller.signal.aborted || document.hidden) return;
      pending = true;
      try {
        const next = await requestWorkspace(
          context,
          undefined,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setWorkspace(next);
          setError((current) => (current === syncError ? "" : current));
        }
      } catch {
        if (!controller.signal.aborted) {
          setError(syncError);
          timer = window.setTimeout(refresh, 3000);
        }
      } finally {
        pending = false;
      }
    };
    const syncError = "Connection interrupted. Retrying automatically…";
    const resume = () => {
      if (!document.hidden) {
        window.clearTimeout(timer);
        void refresh();
      }
    };
    if (run?.status === "running" || district)
      timer = window.setTimeout(
        refresh,
        run?.status === "running" ? 900 : 12000,
      );
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [workspace, busy, loading, context, district, importOpen, run]);

  async function command(action: WorkspaceAction) {
    const key = action.action === "scenario" ? action.scenario : action.action;
    advanceRequest.current?.abort();
    setBusy(key);
    setError("");
    try {
      const next = await requestWorkspace(context, action);
      setWorkspace(next);
      if (action.action === "import") {
        setImportOpen(false);
        setCaseId(next.cases[0]?.id);
      }
      if (action.action === "start") {
        if (action.mode === "evidence-recovery" && next.run) {
          setCaseId(next.run.caseId);
          setView("cases");
        }
      }
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  }

  const controlsInUse = run?.status === "running" || run?.status === "review";
  const selected =
    workspace?.cases.find(
      (item) => item.id === (controlsInUse ? run.caseId : caseId),
    ) || workspace?.cases[0];
  const activeRun =
    run?.caseId === selected?.id
      ? run
      : selected && workspace?.previousRuns?.[selected.id];

  return (
    <div className="app-shell">
      <header className="sidebar">
        <Brand />
        <nav className="navigation" aria-label="Workspace">
          {navigation
            .filter((item) => !district || item.id !== "checks")
            .map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                className={view === id ? "nav-item current" : "nav-item"}
                aria-current={view === id ? "page" : undefined}
                onClick={() => setView(id)}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
        </nav>
        <div className="topbar-modes">
          <span
            className="storage-mode"
            title={
              workspace?.storage === "firestore"
                ? "Synthetic records in Firestore"
                : "Synthetic records in a demo session"
            }
          >
            <span className="green-dot" />
            {district
              ? district + (viewer ? " · Viewer" : " · Coordinator")
              : "Fictional demo"}
          </span>
          {district ? (
            <button
              className="text-button"
              onClick={async () => {
                try {
                  const response = await fetch("/api/session", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ logout: true }),
                  });
                  if (!response.ok) throw new Error();
                  location.replace("/sign-in");
                } catch {
                  setError("Could not sign out. Reconnect and try again.");
                }
              }}
            >
              Sign out
            </button>
          ) : (
            <a className="text-button" href="/">
              Exit demo
            </a>
          )}
          {!viewer && view !== "cases" && run && controlsInUse && (
            <button
              className="button button-stop app-stop"
              disabled={Boolean(busy)}
              onClick={() => void command({ action: "stop", runId: run.id })}
            >
              {busy === "stop" ? (
                <LoaderCircle size={15} className="spin" />
              ) : (
                <CircleStop size={15} />
              )}
              Stop workflow
            </button>
          )}
        </div>
      </header>
      <main className="main" id="main-content">
        <div className="content">
          {error && !importOpen && (
            <div className="notice error-notice" role="alert">
              <CircleAlert size={18} aria-hidden="true" />
              <span>{error}</span>
              {!busy && (
                <button
                  className="text-button"
                  disabled={loading}
                  onClick={() => {
                    advanceRequest.current?.abort();
                    void load();
                  }}
                >
                  Reload workspace
                </button>
              )}
            </div>
          )}

          {view === "history" && (
            <>
              <PageHeading
                title="Audit history"
                description="Latest 80 events, newest first."
              />
              {workspace?.history.map((entry, i) => (
                <article className="panel audit" key={i}>
                  <small>
                    {new Date(entry.at).toLocaleString()} · Register v
                    {entry.version} · {entry.actor}
                  </small>
                  <h2>{entry.title}</h2>
                  <p>{entry.detail}</p>
                </article>
              ))}
              {!workspace?.history.length && <p>No activity yet.</p>}
            </>
          )}
          {view === "cases" && (
            <>
              <div className="desk">
                {workspace && (
                  <section className="queue" aria-label="Case inbox">
                    <div className="queue-head">
                      <h1>Case inbox</h1>
                      <span>{workspace.cases.length}</span>
                    </div>
                    <div className="register">
                      <span>Register v{workspace.version}</span>
                      <span>{district ? "Staff" : "Demo"}</span>
                    </div>
                    {controlsInUse && (
                      <p className="queue-note">
                        {viewer
                          ? "A coordinator is working on this case."
                          : "Finish or stop this case to switch records or import a register."}
                      </p>
                    )}
                    <div className="queue-list">
                      {workspace.cases.map((item) => {
                        const status =
                          run?.caseId === item.id
                            ? run.status
                            : workspace.previousRuns?.[item.id]?.status;
                        return (
                          <button
                            key={item.id}
                            disabled={!!busy || controlsInUse}
                            aria-pressed={selected?.id === item.id}
                            onClick={() => setCaseId(item.id)}
                          >
                            <strong>{item.student}</strong>
                            <span>
                              {item.grade} · {item.daysAbsent} absent
                            </span>
                            <small className={status || ""}>
                              {status
                                ? workflowStatuses[status].label
                                : "Ready"}
                            </small>
                          </button>
                        );
                      })}
                    </div>
                    {!viewer &&
                      (district ? (
                        <Dialog.Root
                          open={importOpen}
                          onOpenChange={(open) => {
                            setImportOpen(open);
                            setError("");
                          }}
                        >
                          <Dialog.Trigger
                            className="button button-secondary"
                            disabled={!!busy || controlsInUse}
                          >
                            <Upload size={15} />
                            Import attendance
                          </Dialog.Trigger>
                          <Dialog.Portal>
                            <Dialog.Overlay className="scrim" />
                            <Dialog.Content className="panel import-box">
                              <Dialog.Title>Import attendance</Dialog.Title>
                              <Dialog.Description>
                                Replace the inbox with a new register version.
                                Use only the fictional IDs below.
                              </Dialog.Description>
                              <label>
                                Fictional ID, enrolled, absent, excused
                                <textarea
                                  rows={5}
                                  value={rows}
                                  onChange={(e) => setRows(e.target.value)}
                                />
                              </label>
                              {error && <p role="alert">{error}</p>}
                              <Dialog.Close
                                className="text-button"
                                aria-label="Close import"
                              >
                                <X size={20} />
                              </Dialog.Close>
                              <button
                                className="button button-primary"
                                disabled={!!busy || controlsInUse}
                                onClick={() =>
                                  command({
                                    action: "import",
                                    version: workspace.version,
                                    rows,
                                  })
                                }
                              >
                                Import register
                              </button>
                            </Dialog.Content>
                          </Dialog.Portal>
                        </Dialog.Root>
                      ) : (
                        <button
                          className="button button-secondary"
                          disabled={!!busy || controlsInUse}
                          onClick={() =>
                            command({
                              action: "import",
                              version: workspace.version,
                            })
                          }
                        >
                          <Upload size={15} />
                          Import fictional register
                        </button>
                      ))}
                  </section>
                )}
                {selected && workspace ? (
                  <div className="case-layout">
                    <section
                      className="panel case-panel"
                      aria-labelledby="case-heading"
                    >
                      <div className="case-top">
                        <div className="case-person">
                          <div
                            className="avatar student-avatar"
                            aria-hidden="true"
                          >
                            {selected.student
                              .trim()
                              .split(/\s+/)
                              .slice(0, 2)
                              .map((part) => part[0])
                              .join("")}
                          </div>
                          <div className="person-copy">
                            <span className="case-reference">
                              Attendance follow-up
                            </span>
                            <h2 id="case-heading">{selected.student}</h2>
                            <span className="case-meta">
                              <GraduationCap size={15} />
                              {selected.grade}
                              <span>·</span>
                              {selected.school}
                            </span>
                          </div>
                        </div>
                        <div role="status">
                          {activeRun ? (
                            <Status
                              tone={workflowStatuses[activeRun.status].tone}
                            >
                              {workflowStatuses[activeRun.status].label}
                            </Status>
                          ) : (
                            <Status tone="muted">Ready</Status>
                          )}
                        </div>
                      </div>
                      <div className="case-actions">
                        <div className="case-action-note">
                          <CalendarDays size={17} aria-hidden="true" />
                          <span>
                            {activeRun?.status === "review"
                              ? "Compare the draft with the verified counts."
                              : activeRun?.status === "approved"
                                ? "Approved internally. Nothing was sent."
                                : activeRun?.status === "running"
                                  ? "Preparing your follow-up…"
                                  : selected.daysAbsent +
                                    " absent · " +
                                    selected.period}
                          </span>
                        </div>
                        {!viewer && (
                          <div className="button-row">
                            {activeRun?.status === "running" ||
                            activeRun?.status === "review" ? (
                              <button
                                className="button button-stop"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void command({
                                    action: "stop",
                                    runId: activeRun.id,
                                  })
                                }
                              >
                                {busy === "stop" ? (
                                  <LoaderCircle size={17} className="spin" />
                                ) : (
                                  <CircleStop size={17} />
                                )}
                                Stop workflow
                              </button>
                            ) : (
                              <button
                                className="button button-primary"
                                disabled={Boolean(busy) || controlsInUse}
                                onClick={() =>
                                  void command({
                                    action: "start",
                                    version: workspace.version,
                                    previousRunId: run?.id ?? null,
                                    caseId: selected.id,
                                  })
                                }
                              >
                                {busy === "start" ? (
                                  <LoaderCircle size={17} className="spin" />
                                ) : activeRun ? (
                                  <RotateCcw size={16} />
                                ) : (
                                  <Play size={16} />
                                )}
                                {activeRun ? "Run again" : "Prepare follow-up"}
                              </button>
                            )}
                            {activeRun?.status === "review" &&
                              activeRun.draft && (
                                <a
                                  className="button button-primary"
                                  href="#family-draft"
                                >
                                  Review draft <ArrowRight size={15} />
                                </a>
                              )}
                          </div>
                        )}
                      </div>
                    </section>

                    <EvidencePanel selected={selected} run={activeRun} />
                    <div className="work-stack">
                      {activeRun?.draft && (
                        <section
                          className="panel draft-panel"
                          id="family-draft"
                          aria-labelledby="draft-heading"
                        >
                          <div className="section-heading">
                            <div>
                              <h2 id="draft-heading">Family check-in draft</h2>
                              <p>
                                {activeRun.status === "approved"
                                  ? "Approval recorded in this workspace."
                                  : activeRun.status === "stopped"
                                    ? "This stopped draft is available for audit."
                                    : "Review the message against the linked attendance evidence."}
                              </p>
                            </div>
                            <span className="neutral-pill">
                              {activeRun.draft.mode === "gemini"
                                ? "Gemini draft"
                                : "Template draft"}
                            </span>
                          </div>
                          <div className="draft-letter">
                            <span className="draft-field">Subject</span>
                            <strong>{activeRun.draft.subject}</strong>
                            <p>{activeRun.draft.body}</p>
                          </div>
                          <div className="draft-actions">
                            <span>
                              <ShieldCheck size={17} aria-hidden="true" />
                              Internal approval only. Nothing is sent.
                            </span>
                            {!viewer && activeRun.status === "review" && (
                              <button
                                className="button button-primary"
                                disabled={Boolean(busy)}
                                onClick={() =>
                                  void command({
                                    action: "approve",
                                    runId: activeRun.id,
                                  })
                                }
                              >
                                {busy === "approve" ? (
                                  <LoaderCircle size={17} className="spin" />
                                ) : (
                                  <Check size={17} />
                                )}
                                Approve draft
                              </button>
                            )}
                          </div>
                        </section>
                      )}
                      <Workflow
                        run={activeRun}
                        agents={workspace.agents}
                        onNetwork={() => setView("agents")}
                      />
                    </div>

                    {!district && (
                      <section className="panel safety-preview">
                        <span className="safety-icon">
                          <ShieldCheck size={20} />
                        </span>
                        <h2>Safety checks</h2>
                        <p>
                          See how the network handles identity, trust and work
                          quality.
                        </p>
                        <button
                          className="text-button"
                          onClick={() => setView("checks")}
                        >
                          Open safety checks{" "}
                          <ArrowUpRight size={15} aria-hidden="true" />
                        </button>
                      </section>
                    )}
                  </div>
                ) : (
                  !error &&
                  (loading ? (
                    <LoadingPanel label="Loading attendance cases" />
                  ) : (
                    <div className="panel loading-panel">
                      No attendance cases are available.
                    </div>
                  ))
                )}{" "}
              </div>
            </>
          )}

          {view === "agents" && (
            <>
              <PageHeading
                title="Agent network"
                description="Review each agent’s identity, capabilities and earned reputation."
              />
              {workspace ? (
                <>
                  <div className="network-overview panel">
                    <div className="overview-mark">
                      <Network size={22} />
                    </div>
                    <div>
                      <h2>Student Support registry</h2>
                      <p>
                        Reputation comes from verified work. The network records
                        rejected work against the responsible profile.
                      </p>
                    </div>
                    <span className="neutral-pill">
                      {
                        workspace.agents.filter((agent) => agent.verified)
                          .length
                      }{" "}
                      verified
                    </span>
                  </div>
                  <div className="agent-grid">
                    {workspace.agents.map((agent) => (
                      <AgentCard key={agent.id} agent={agent} />
                    ))}
                  </div>
                </>
              ) : (
                !error && <LoadingPanel label="Loading agent registry" />
              )}
            </>
          )}

          {view === "checks" && (
            <>
              <PageHeading
                title="Safety checks"
                description="Run controlled checks against the same identity, reputation and evidence rules used by the workflow."
              />
              {workspace ? (
                <>
                  {controlsInUse && (
                    <div className="notice">
                      <Activity size={17} />
                      <span>
                        Finish or stop the current case before starting a
                        recovery drill.
                      </span>
                      <button
                        className="text-button"
                        onClick={() => setView("cases")}
                      >
                        <ArrowLeft size={15} />
                        Attendance desk
                      </button>
                    </div>
                  )}
                  <div className="checks-list">
                    <article className="panel scenario-panel">
                      <div className="scenario-top">
                        <span className="safety-icon">
                          <RotateCcw size={21} aria-hidden="true" />
                        </span>
                        <div>
                          <h2>Evidence recovery drill</h2>
                          <p>
                            Watch the case reject a simulated attendance
                            mismatch and find a verified backup.
                          </p>
                        </div>
                        <button
                          className="button button-primary"
                          disabled={Boolean(busy) || controlsInUse}
                          onClick={() =>
                            void command({
                              action: "start",
                              version: workspace.version,
                              previousRunId: run?.id ?? null,
                              caseId: selected!.id,
                              mode: "evidence-recovery",
                            })
                          }
                        >
                          {busy === "start" ? (
                            <LoaderCircle size={16} className="spin" />
                          ) : (
                            <Play size={15} />
                          )}
                          Run recovery drill
                        </button>
                      </div>
                    </article>
                    {scenarios.map((scenario) => {
                      const result = [...workspace.scenarios]
                        .reverse()
                        .find((item) => item.type === scenario.id);
                      return (
                        <ScenarioCard
                          key={scenario.id}
                          scenario={scenario}
                          result={result}
                          pending={busy === scenario.id}
                          disabled={Boolean(busy) || run?.status === "running"}
                          onRun={() =>
                            void command({
                              action: "scenario",
                              scenario: scenario.id,
                            })
                          }
                        />
                      );
                    })}
                  </div>
                </>
              ) : (
                !error && <LoadingPanel label="Loading safety checks" />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

function PageHeading({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="page-heading">
      <h1>{title}</h1>
      <p>{description}</p>
    </div>
  );
}

function LoadingPanel({ label }: { label: string }) {
  return (
    <div className="panel loading-panel" role="status">
      <LoaderCircle size={21} className="spin" />
      <span>{label}</span>
    </div>
  );
}

function Workflow({
  run,
  agents,
  onNetwork,
}: {
  run: WorkflowRun | null | undefined;
  agents: AgentProfile[];
  onNetwork: () => void;
}) {
  const stepsDone = run?.step || 0;
  const recovery = run?.trace.find(
    (entry) => entry.title === "Evidence verified by backup",
  );
  const lastEvent = run?.trace.at(-1);

  return (
    <section
      className="panel workflow-panel"
      aria-labelledby="workflow-heading"
    >
      <div className="section-heading">
        <div>
          <h2 id="workflow-heading">Agent workflow</h2>
          <p>
            {run?.mode === "evidence-recovery"
              ? "Recovery drill using a simulated reviewer mismatch."
              : "Three agents prepare one evidence-backed draft."}
          </p>
        </div>
        <button className="text-button quiet-link" onClick={onNetwork}>
          View network <ArrowUpRight size={15} aria-hidden="true" />
        </button>
      </div>
      {run?.status === "stopped" && lastEvent ? (
        <p className="outcome" role="note">
          {lastEvent.title}. {lastEvent.detail}
        </p>
      ) : (
        recovery && (
          <p className="outcome" role="note">
            The first review disagreed with the register.{" "}
            {agents.find((agent) => agent.id === recovery.agentId)?.name ??
              "A backup reviewer"}{" "}
            verified the original counts.
          </p>
        )
      )}
      <ol className="timeline">
        {workflowSteps.map(({ name, description, icon: Icon }, index) => {
          const done = stepsDone > index;
          const active = run?.status === "running" && stepsDone === index;
          return (
            <li
              key={name}
              className={`timeline-row${done ? " step-complete" : ""}${active ? " step-active" : ""}`}
            >
              <div className="step-marker">
                {done ? (
                  <Check size={17} />
                ) : active ? (
                  <LoaderCircle size={17} className="spin" />
                ) : (
                  <Icon size={17} />
                )}
              </div>
              <div className="step-title">
                <strong>{name}</strong>
                <span>{description}</span>
              </div>
              <span className="step-status">
                {done
                  ? "Complete"
                  : active
                    ? "Running"
                    : run?.status === "stopped"
                      ? "Stopped"
                      : run
                        ? "Queued"
                        : "Pending"}
              </span>
            </li>
          );
        })}
      </ol>
      {run?.trace.length ? (
        <details className="audit">
          <summary>
            <span>
              <Activity size={16} aria-hidden="true" />
              Activity log
            </span>
            <span>
              {run.trace.length} {run.trace.length === 1 ? "event" : "events"}
              <ChevronDown size={14} aria-hidden="true" />
            </span>
          </summary>
          <ol aria-label="Workflow activity">
            {run.trace.map((event) => (
              <li key={event.id}>
                <span className={`event-icon event-${event.status}`}>
                  {event.status === "success" ? (
                    <Check size={13} />
                  ) : event.status === "blocked" ? (
                    <ShieldAlert size={13} />
                  ) : (
                    <Clock3 size={13} />
                  )}
                </span>
                <div>
                  <strong>{event.title}</strong>
                  <p>{event.detail}</p>
                  <small>
                    {agents.find((agent) => agent.id === event.agentId)?.name ||
                      "Workspace"}
                  </small>
                </div>
                <time dateTime={event.at}>{timeLabel(event.at)}</time>
              </li>
            ))}
          </ol>
        </details>
      ) : (
        <div className="workflow-footer">
          <Shield size={15} aria-hidden="true" />
          Each handoff is recorded for review.
        </div>
      )}
    </section>
  );
}

function EvidencePanel({
  selected,
  run,
}: {
  selected: AttendanceCase;
  run: WorkflowRun | null | undefined;
}) {
  const evidence = run && run.step >= 2 ? run.evidence : null;
  const attended = selected.daysEnrolled - selected.daysAbsent;
  const percent =
    evidence?.attendanceRate ??
    Math.round((1000 * attended) / selected.daysEnrolled) / 10;

  return (
    <section
      className="panel evidence-panel"
      aria-labelledby="evidence-heading"
    >
      <div className="section-heading">
        <div>
          <h2 id="evidence-heading">Attendance evidence</h2>
          <p>{selected.period}</p>
        </div>
        <span className="evidence-mark">
          <FileText size={18} />
        </span>
      </div>
      <div className="attendance-rate">
        <div>
          <strong>
            {percent}
            <span>%</span>
          </strong>
          <span className="rate-label">Attendance rate</span>
        </div>
        <div
          className="rate-track"
          role="meter"
          aria-label="Attendance rate"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      </div>
      <dl className="attendance-metrics">
        <div>
          <dt>Enrolled</dt>
          <dd>
            {selected.daysEnrolled}{" "}
            {selected.daysEnrolled === 1 ? "day" : "days"}
          </dd>
        </div>
        <div>
          <dt>Absent</dt>
          <dd>
            {selected.daysAbsent} {selected.daysAbsent === 1 ? "day" : "days"}
          </dd>
        </div>
        <div>
          <dt>Excused</dt>
          <dd>
            {selected.daysExcused} {selected.daysExcused === 1 ? "day" : "days"}
          </dd>
        </div>
      </dl>
      <div className="source-note">
        <strong>Record note</strong>
        <p>{selected.note}</p>
        {evidence && <p className="verified-summary">{evidence.summary}</p>}
      </div>
      <div className="source-footer">
        <FileCheck2 size={16} aria-hidden="true" />
        <span>{evidence?.source || selected.source}</span>
        {evidence && (
          <span className="source-verified">
            <Check size={13} />
            Verified
          </span>
        )}
      </div>
    </section>
  );
}

function AgentCard({ agent }: { agent: AgentProfile }) {
  return (
    <article className="panel agent-card">
      <div className="agent-header">
        <span
          className={
            agent.verified
              ? "avatar agent-avatar"
              : "avatar agent-avatar unverified-avatar"
          }
        >
          {agent.initials}
        </span>
        <Status tone={agent.verified ? "success" : "muted"}>
          {agent.verified ? "Verified" : "Unverified"}
        </Status>
      </div>
      <h2>{agent.name}</h2>
      <p>{agent.role}</p>
      <dl className="agent-details">
        <div>
          <dt>Capability</dt>
          <dd>{agent.capability}</dd>
        </div>
        <div>
          <dt>Owner</dt>
          <dd>{agent.owner}</dd>
        </div>
        <div>
          <dt>Permissions</dt>
          <dd>
            <ul>
              {agent.permissions.map((permission) => (
                <li key={permission}>{permission}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
      <div className="agent-reputation">
        <div>
          <span>Reputation</span>
          <strong>{agent.reputation}</strong>
        </div>
        <span>
          {agent.completed} completed
          <br />
          {agent.rejected} rejected
        </span>
      </div>
    </article>
  );
}

function ScenarioCard({
  scenario,
  result,
  pending,
  disabled,
  onRun,
}: {
  scenario: (typeof scenarios)[number];
  result?: ScenarioResult;
  pending: boolean;
  disabled: boolean;
  onRun: () => void;
}) {
  const Icon = scenario.icon;
  const change = result ? result.reputationAfter - result.reputationBefore : 0;
  return (
    <article className="panel scenario-panel">
      <div className="scenario-top">
        <span className="safety-icon">
          <Icon size={21} />
        </span>
        <div>
          <span className="scenario-label">{scenario.label}</span>
          <h2>{scenario.title}</h2>
          <p>{scenario.description}</p>
        </div>
        <button
          className="button button-secondary"
          disabled={disabled || !!result}
          onClick={onRun}
          aria-label={`${result ? "Checked" : "Run check"} · ${scenario.label}`}
        >
          {pending ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <Play size={15} />
          )}
          {result ? "Checked" : "Run check"}
        </button>
      </div>
      {result && (
        <div className="scenario-result" aria-live="polite">
          <div className="result-top">
            <Status tone="success">Blocked</Status>
            <span>
              <Clock3 size={14} />
              {timeLabel(result.at)}
            </span>
          </div>
          <dl>
            <div>
              <dt>Attempt</dt>
              <dd>{result.attempt}</dd>
            </div>
            <div>
              <dt>System response</dt>
              <dd>{result.response}</dd>
            </div>
            <div>
              <dt>Reputation</dt>
              <dd className="reputation-change">
                {result.reputationBefore} <ArrowRight size={14} />{" "}
                {result.reputationAfter}{" "}
                <span>
                  {change < 0 ? (
                    <ArrowDownRight size={14} />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                  {change ? `${change > 0 ? "+" : ""}${change}` : "Unchanged"}
                </span>
              </dd>
            </div>
          </dl>
        </div>
      )}
    </article>
  );
}
