import { test, expect, type Page } from "@playwright/test";
import { getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { randomUUID } from "node:crypto";
import { database } from "../lib/auth";
import { updateWorkspace, readWorkspace } from "../lib/store";
import { importRegister } from "../lib/import";
import {
  advanceEvidence,
  approveRun,
  reserveDraft,
  startRun,
  stopRun,
} from "../lib/workflow";
import { processJob } from "../lib/worker";
import { execFileSync } from "node:child_process";

test.beforeAll(() => {
  if (
    process.env.FIREBASE_PROJECT_ID !== "demo-relaydesk" ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST !== "127.0.0.1:9099" ||
    process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8080"
  )
    throw new Error("Run with local emulators only");
});
test("demo import, recovery, stop, audit and all safety fixtures", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Explore demo").click();
  await expect(page).toHaveURL(/\/demo$/);
  await page.getByText("Import fictional register").click();
  await expect(page.getByText(/Register v2/)).toBeVisible();
  await page.getByText("Prepare follow-up").click();
  await page.getByText("Stop workflow").click();
  await expect(
    page.getByText("Stopped", { exact: true }).first(),
  ).toBeVisible();
  await page.getByText("Open safety checks").click();
  for (const button of await page.getByText("Run check").all())
    await button.click();
  await expect(page.getByText("Blocked", { exact: true })).toHaveCount(3);
  await page.getByText("Run recovery drill").click();
  await expect(page.getByText("Template draft")).toBeVisible({
    timeout: 15000,
  });
  await page.getByText("Approve draft").click();
  await expect(
    page.getByText("Approved", { exact: true }).first(),
  ).toBeVisible();
  await page.getByText("Audit history").click();
  await expect(page.getByText("Reviewer output rejected")).toBeVisible();
  await expect(page.getByText("Evidence verified by backup")).toBeVisible();
});
async function login(page: Page, district: string, role: string) {
  const db = database();
  const email = randomUUID() + "@example.test";
  const password = randomUUID();
  const user = await getAuth(getApp("relaydesk")).createUser({
    email,
    password,
    emailVerified: true,
  });
  if (role)
    await db
      .collection("memberships")
      .doc(user.uid)
      .set({ district, role, active: true });
  await page.goto("/");
  await page.getByText("Sign in").click();
  await page.getByLabel("District email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  if (role) await expect(page).toHaveURL(/\/app$/);
  else
    await expect(
      page.getByText("No active district membership."),
    ).toBeVisible();
}
test("staff access, district isolation, viewer restrictions and closed browser", async ({
  page,
  browser,
}) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/sign-in$/);
  expect((await page.request.get("/api/district")).status()).toBe(401);
  const district = randomUUID();
  await login(page, district, "");
  await login(page, district, "coordinator");
  await page.getByText("Import attendance").click();
  await page.getByText("Import register").click();
  await page.getByText("Prepare follow-up").click();
  await expect(page.getByText("Stop workflow")).toBeVisible();
  await page.close();
  const other = await browser.newPage();
  await login(other, randomUUID(), "coordinator");
  await expect(
    other.getByText("No attendance cases are available."),
  ).toBeVisible();
  const viewer = await browser.newPage();
  await login(viewer, district, "viewer");
  const run = (await (await viewer.request.get("/api/district")).json())
    .workspace.run;
  expect(
    (
      await viewer.request.post("/api/district", {
        data: { action: "stop", runId: run.id },
      })
    ).status(),
  ).toBe(403);
  await expect
    .poll(
      async () =>
        (await (await viewer.request.get("/api/district")).json()).workspace.run
          .status,
      { timeout: 12000 },
    )
    .toBe("review");
});
test("expired lease resumes in new process, concurrent deliveries and approvals credit once", async () => {
  const session = "district-" + randomUUID();
  await updateWorkspace(session, (s) =>
    importRegister(s, "casey-morgan,20,4,2", 0),
  );
  const start = await updateWorkspace(session, (s) => startRun(s));
  const runId = start.run!.id;
  await updateWorkspace(session, (s) => advanceEvidence(s, runId, 0));
  await updateWorkspace(session, (s) => advanceEvidence(s, runId, 1));
  await updateWorkspace(session, (s) =>
    reserveDraft(s, runId, "dead", Date.now() - 15000),
  );
  execFileSync(
    process.execPath,
    ["--import", "tsx", "scripts/worker.ts", "--once"],
    { timeout: 20000 },
  );
  expect((await readWorkspace(session)).run?.status).toBe("review");
  await Promise.all(
    [1, 2].map(() => updateWorkspace(session, (s) => approveRun(s, runId))),
  );
  const result = await readWorkspace(session);
  expect(result.agents.reduce((n, a) => n + a.completed, 0)).toBe(3);
  expect(
    result.history.filter((e) => e.title === "Packet approved"),
  ).toHaveLength(1);
  const next = await updateWorkspace(session, (s) => startRun(s));
  const job = { session, runId: next.run!.id };
  await Promise.allSettled([
    processJob(job, 150),
    processJob(job, 150),
    updateWorkspace(session, (s) => stopRun(s, job.runId)),
  ]);
  const stopped = await readWorkspace(session);
  expect(stopped.run?.status).toBe("stopped");
  expect(stopped.run?.draft).toBeNull();
});
