import { randomBytes, createHash } from "node:crypto";
import { NextRequest, NextResponse, after } from "next/server";
import { send } from "@vercel/queue";
import { staff, staffCookie } from "./auth";
import {
  presentWorkspace,
  readWorkspace,
  updateWorkspace,
  sessionLifetime,
} from "./store";
import {
  startRun,
  approveRun,
  stopRun,
  runScenario,
  WorkflowError,
  type WorkspaceState,
} from "./workflow";
import { processJob } from "./worker";
import { importRegister } from "./import";
import type { Scenario } from "./contracts";

function change(body: Record<string, unknown>, district: boolean) {
  const { action, caseId, runId, mode, scenario, rows, version } = body ?? {};
  if (action === "import" && typeof version === "number") {
    const csv = district
      ? rows
      : "casey-morgan,20,5,2\njordan-lee,20,3,1\navery-patel,20,2,0";
    if (typeof csv === "string" && (district || rows === undefined))
      return (s: WorkspaceState) => importRegister(s, csv, version);
  }
  if (
    action === "start" &&
    typeof caseId === "string" &&
    caseId.length > 0 &&
    Number.isSafeInteger(version) &&
    (body.previousRunId === null || typeof body.previousRunId === "string") &&
    (mode === undefined || (!district && mode === "evidence-recovery"))
  )
    return (s: WorkspaceState) => {
      if (s.version !== version || (s.run?.id ?? null) !== body.previousRunId)
        throw new WorkflowError(
          "The inbox changed. Reload and check the latest case before starting.",
        );
      return startRun(s, caseId, mode);
    };
  if (
    action === "scenario" &&
    !district &&
    typeof scenario === "string" &&
    ["impersonation", "fake-reviews", "bad-work"].includes(scenario)
  )
    return (s: WorkspaceState) => runScenario(s, scenario as Scenario);
  if (typeof runId === "string" && (action === "stop" || action === "approve"))
    return (s: WorkspaceState) => {
      if (s.run?.id !== runId)
        throw new WorkflowError(
          "This run is no longer current. Reload the inbox.",
        );
      if (
        action === "approve" &&
        !["review", "approved"].includes(s.run.status)
      )
        throw new WorkflowError("This run cannot be approved.");
      if (action === "stop" && s.run.status === "approved")
        throw new WorkflowError("This run was already approved.");
      return action === "stop" ? stopRun(s, runId) : approveRun(s, runId);
    };
  throw new WorkflowError("Invalid workspace action.", 400);
}

export async function workspace(req: NextRequest, district: boolean) {
  try {
    const user = district
      ? await staff(req.cookies.get(staffCookie)?.value)
      : null;
    const pinned = req.headers.get("x-relaydesk-context");
    if (
      user &&
      pinned !== null &&
      pinned !== [user.uid, user.district, user.role].join(":")
    )
      throw new WorkflowError("Staff session changed. Sign in again.", 401);
    const current = req.cookies.get("relaydesk_session")?.value;
    const cookie =
      current && /^[\w-]{32}$/.test(current)
        ? current
        : randomBytes(24).toString("base64url");
    const session =
      user?.session ?? createHash("sha256").update(cookie).digest("hex");
    let state: WorkspaceState;
    if (req.method === "POST") {
      if (
        user?.role === "viewer" ||
        req.headers.get("sec-fetch-site") === "cross-site"
      )
        throw new WorkflowError("Access denied.", 403);
      if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
        throw new WorkflowError("JSON required.", 415);
      const raw = await req.text();
      if (raw.length > 2048) throw new WorkflowError("Action too large.", 413);
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        throw new WorkflowError("Invalid JSON.", 400);
      }
      state = await updateWorkspace(
        session,
        change(body, district),
        user?.uid ?? "Demo coordinator",
        user?.uid,
      );
      if (body.action === "start" && state.run) {
        const job = { session, runId: state.run.id };
        const queued =
          process.env.VERCEL &&
          (await send("relaydesk-pilot", job, {
            idempotencyKey: job.runId,
          }).catch(() => {
            console.warn(
              "Queue dispatch failed. Running in the request background.",
            );
            return null;
          }));
        if (!queued) after(() => processJob(job, 1000));
      }
    } else state = await readWorkspace(session);
    const res = NextResponse.json(
      { workspace: presentWorkspace(state) },
      { headers: { "Cache-Control": "private, no-store" } },
    );
    if (!district)
      res.cookies.set("relaydesk_session", cookie, {
        httpOnly: true,
        sameSite: "strict",
        secure: !!process.env.VERCEL || req.nextUrl.protocol === "https:",
        path: "/",
        maxAge: sessionLifetime,
      });
    return res;
  } catch (e) {
    if (e instanceof WorkflowError)
      return NextResponse.json({ error: e.message }, { status: e.status });
    console.error(
      "Workspace request failed",
      e instanceof Error ? e.name : "unknown",
    );
    return NextResponse.json(
      { error: "Workspace unavailable. Please retry." },
      { status: 503 },
    );
  }
}
