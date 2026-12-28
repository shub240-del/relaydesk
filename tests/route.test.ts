import { createHash } from "node:crypto";
import { updateWorkspace } from "../lib/store";
import { startRun } from "../lib/workflow";
import { processJob } from "../lib/worker";
import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/api/workspace/route";
import type { Workspace, WorkspaceAction } from "../lib/contracts";

const url = "http://localhost/api/workspace";

async function action(cookie: string, body: WorkspaceAction) {
  return POST(
    new NextRequest(url, {
      method: "POST",
      body: JSON.stringify(body),
      headers: { Cookie: cookie, "Content-Type": "application/json" },
    }),
  );
}

async function workspace(response: Response): Promise<Workspace> {
  assert.equal(response.status, 200);
  return (await response.json()).workspace;
}

test("workspace route isolates browser sessions and exposes a full approval flow", async (context) => {
  const oldProjectId = process.env.FIREBASE_PROJECT_ID;
  const oldKey = process.env.GEMINI_API_KEY;
  delete process.env.FIREBASE_PROJECT_ID;
  delete process.env.GEMINI_API_KEY;
  context.after(() => {
    if (oldProjectId !== undefined)
      process.env.FIREBASE_PROJECT_ID = oldProjectId;
    if (oldKey !== undefined) process.env.GEMINI_API_KEY = oldKey;
  });

  const first = await GET(new NextRequest(url));
  const second = await GET(new NextRequest(url));
  const cookie = first.headers.get("set-cookie")!.split(";")[0];
  const secondCookie = second.headers.get("set-cookie")!.split(";")[0];
  assert.match(first.headers.get("set-cookie")!, /HttpOnly/);
  assert.match(first.headers.get("set-cookie")!, /SameSite=strict/i);
  assert.notEqual(cookie, secondCookie);
  assert.equal((await workspace(first)).storage, "demo");

  const session = createHash("sha256")
    .update(cookie.split("=")[1])
    .digest("hex");
  const started = await updateWorkspace(session, (s) =>
    startRun(s, "casey-morgan"),
  );
  const runId = started.run!.id;
  assert.equal(started.run!.status, "running");
  const other = await workspace(
    await GET(new NextRequest(url, { headers: { Cookie: secondCookie } })),
  );
  assert.equal(other.run, null);

  await processJob({ session, runId });
  const approved = await workspace(
    await action(cookie, { action: "approve", runId }),
  );
  assert.equal(approved.run!.status, "approved");
  assert.match(
    approved.run!.draft!.body,
    /4 absences out of the last 20 school days/,
  );
  assert.equal(
    approved.agents.find(({ id }) => id === "family-draft")!.reputation,
    66,
  );
});

test("workspace route rejects invalid payloads before making changes", async () => {
  const malformed = await POST(
    new NextRequest(url, {
      method: "POST",
      body: "{",
      headers: { "Content-Type": "application/json" },
    }),
  );
  assert.equal(malformed.status, 400);

  const crossSite = await POST(
    new NextRequest(url, {
      method: "POST",
      body: '{"action":"start"}',
      headers: {
        "Content-Type": "application/json",
        "Sec-Fetch-Site": "cross-site",
      },
    }),
  );
  assert.equal(crossSite.status, 403);
});

test("old registers, replayed starts and unknown decisions return conflicts", async () => {
  const first = await GET(new NextRequest(url));
  const cookie = first.headers.get("set-cookie")!.split(";")[0];
  const current = await workspace(
    await action(cookie, { action: "import", version: 1 }),
  );
  assert.equal(current.version, 2);
  const start = {
    action: "start",
    version: 1,
    caseId: "casey-morgan",
    previousRunId: null,
  } as const;
  assert.equal((await action(cookie, start)).status, 409);
  assert.equal(
    (await action(cookie, { ...start, version: 2, previousRunId: "stale" }))
      .status,
    409,
  );
  assert.equal(
    (await action(cookie, { action: "approve", runId: "no-run" })).status,
    409,
  );
});
