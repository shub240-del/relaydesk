import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Scenario, WorkspaceAction } from "../../../lib/contracts";
import { prepareDraft } from "../../../lib/draft";
import {
  presentWorkspace,
  readWorkspace,
  sessionLifetime,
  updateWorkspace,
} from "../../../lib/store";
import {
  advanceEvidence,
  approveRun,
  commitDraft,
  getRecord,
  reserveDraft,
  runScenario,
  startRun,
  stopRun,
  WorkflowError,
} from "../../../lib/workflow";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 20;

const cookieName = "relaydesk_session";
const allowedScenarios = new Set<Scenario>(["impersonation", "fake-reviews", "bad-work"]);

function getSession(request: NextRequest): string {
  const current = request.cookies.get(cookieName)?.value;
  return current && /^[a-zA-Z0-9_-]{32}$/.test(current)
    ? current
    : randomBytes(24).toString("base64url");
}

function parseAction(input: unknown): WorkspaceAction {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new WorkflowError("A workspace action is required.", 400);
  }

  const fields = input as Record<string, unknown>;
  const { action, caseId, mode, runId, scenario, step } = fields;
  if (action === "start" && (caseId === undefined || typeof caseId === "string") &&
      (mode === undefined || mode === "evidence-recovery")) return { action, caseId, mode };
  if (action === "scenario" && typeof scenario === "string" && allowedScenarios.has(scenario as Scenario)) {
    return { action, scenario: scenario as Scenario };
  }
  if (typeof runId === "string" && /^[a-f0-9-]{36}$/.test(runId)) {
    if (action === "advance" && (step === 0 || step === 1 || step === 2)) return { action, runId, step };
    if (action === "stop" || action === "approve") return { action, runId };
  }

  throw new WorkflowError("This workspace action is invalid.", 400);
}

function respond(
  request: NextRequest,
  session: string,
  state: Awaited<ReturnType<typeof readWorkspace>>,
): NextResponse {
  const response = NextResponse.json(
    { workspace: presentWorkspace(state) },
    { headers: { "Cache-Control": "private, no-store" } },
  );
  response.cookies.set(cookieName, session, {
    httpOnly: true,
    sameSite: "strict",
    secure: request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https",
    maxAge: sessionLifetime,
    path: "/",
  });
  return response;
}

function errorResponse(error: unknown): NextResponse {
  if (error instanceof WorkflowError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  return NextResponse.json(
    { error: "Workspace unavailable. Please retry." },
    { status: 503, headers: { "Cache-Control": "private, no-store" } },
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const session = getSession(request);
  try {
    return respond(request, session, await readWorkspace(session));
  } catch (error) {
    return errorResponse(error);
  }
}

async function handle(
  session: string,
  action: WorkspaceAction,
  signal: AbortSignal,
): Promise<Awaited<ReturnType<typeof readWorkspace>>> {
  switch (action.action) {
    case "start":
      return updateWorkspace(session, (state) => startRun(state, action.caseId, action.mode));
    case "stop":
      return updateWorkspace(session, (state) => stopRun(state, action.runId));
    case "approve":
      return updateWorkspace(session, (state) => approveRun(state, action.runId));
    case "scenario":
      return updateWorkspace(session, (state) => runScenario(state, action.scenario));
    case "advance": {
      const { runId, step } = action;
      if (step === 0 || step === 1) return updateWorkspace(session, (state) => advanceEvidence(state, runId, step));

      const leaseId = randomUUID();
      const reserved = await updateWorkspace(session, (state) => reserveDraft(state, runId, leaseId, Date.now()));
      if (reserved.draftLease?.id !== leaseId || !reserved.run?.evidence) return reserved;

      const draft = await prepareDraft(getRecord(reserved, reserved.run.caseId), reserved.run.evidence, signal);
      return updateWorkspace(session, (state) => commitDraft(state, runId, leaseId, draft));
    }
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = getSession(request);
  try {
    if (request.headers.get("sec-fetch-site") === "cross-site") {
      throw new WorkflowError("Open the workspace on its own site before making changes.", 403);
    }
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
      throw new WorkflowError("Send a JSON workspace action.", 415);
    }

    const raw = await request.text();
    if (raw.length > 2048) throw new WorkflowError("This workspace action is too large.", 413);

    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new WorkflowError("This workspace action contains invalid JSON.", 400);
    }

    return respond(request, session, await handle(session, parseAction(body), request.signal));
  } catch (error) {
    return errorResponse(error);
  }
}
