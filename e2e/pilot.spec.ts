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
  for (const name of ["Impersonation", "Fabricated reviews", "Bad work"]) {
    await page.getByRole("button", { name: "Run check · " + name }).click();
    await expect(
      page.getByRole("button", { name: "Checked · " + name }),
    ).toBeDisabled();
  }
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

for (const width of [390, 1440]) {
  test(
    "Keyboard, evidence, approval and staff import at " + width + "px",
    async ({ page }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 950 });
      const fits = async () =>
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
      await page.goto("/");
      await fits();
      await expect(
        page.getByRole("heading", {
          name: "Turn attendance records into review-ready follow-ups.",
        }),
      ).toBeVisible();
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("link", { name: "Explore demo" }),
      ).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/\/demo$/);
      await page
        .getByRole("button", { name: "Prepare follow-up" })
        .press("Enter");
      const approve = page.getByRole("button", { name: "Approve draft" });
      await expect(approve).toBeVisible({ timeout: 12000 });
      await fits();
      const evidence = page.getByRole("region", {
        name: "Attendance evidence",
      });
      await expect(evidence).toContainText("AT-0724");
      await expect(evidence).toContainText("Verified");
      const draft = page.getByRole("region", { name: "Family check-in draft" });
      await expect(draft).toContainText("4 absences");
      if (width === 390) {
        expect((await evidence.boundingBox())!.y).toBeLessThan(
          (await draft.boundingBox())!.y,
        );
        expect((await draft.boundingBox())!.y).toBeLessThan(
          (await page
            .getByRole("region", { name: "Agent workflow" })
            .boundingBox())!.y,
        );
      }
      await page.getByRole("link", { name: "Review draft" }).press("Enter");
      await page.keyboard.press("Tab");
      await expect(approve).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(
        page.getByRole("status").filter({ hasText: "Approved" }),
      ).toBeVisible();
      await login(page, randomUUID(), "coordinator");
      const trigger = page.getByRole("button", { name: "Import attendance" });
      await trigger.press("Enter");
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect(page.getByRole("textbox")).toBeFocused();
      await fits();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
    },
  );
}

test("inbox remembers prior decisions after another case, reload and a missed poll", async ({
  page,
}) => {
  await page.goto("/demo");
  await page.getByText("Prepare follow-up").waitFor();
  let interrupted = false;
  await page.route("**/api/workspace", (route) => {
    if (route.request().method() === "GET" && !interrupted) {
      interrupted = true;
      return route.abort();
    }
    return route.continue();
  });
  await page.getByText("Prepare follow-up").click();
  await expect(page.getByText("Approve draft")).toBeVisible({ timeout: 15000 });
  expect(interrupted).toBeTruthy();
  await page.getByText("Approve draft").click();
  await page.getByRole("button", { name: /Jordan Lee/ }).click();
  await page.getByText("Prepare follow-up").click();
  await page.getByText("Stop workflow").click();
  await expect(page.getByRole("button", { name: /Jordan Lee/ })).toContainText(
    "Stopped",
  );
  await page.reload();
  await page.getByRole("button", { name: /Casey Morgan/ }).click();
  await expect(page.getByText("Attendance check-in for Casey")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Casey Morgan/ }),
  ).toContainText("Approved");
  await page.getByText("Import fictional register").click();
  await expect(page.getByText("Register v2")).toBeVisible();
  await expect(page.getByText("Attendance check-in for Casey")).toHaveCount(0);
});

test("staff sign-out clears access and stale membership cannot mutate", async ({
  page,
}) => {
  const district = randomUUID();
  await login(page, district, "coordinator");
  await page.getByText("Import attendance").click();
  await page.getByRole("textbox").fill("casey-morgan, 3, 1, 0");
  await page.getByText("Import register").click();
  await expect(page.getByRole("meter")).toHaveAttribute(
    "aria-valuenow",
    "66.7",
  );
  const db = database();
  const ref = (
    await db.collection("memberships").where("district", "==", district).get()
  ).docs[0].ref;
  await ref.update({ active: false });
  expect((await page.request.get("/api/district")).status()).toBe(403);
  await expect(
    updateWorkspace("district-" + district, (s) => startRun(s), ref.id, ref.id),
  ).rejects.toThrow(/access changed/);
  await page.getByText("Sign out").click();
  await expect(page).toHaveURL(/sign-in$/);
  expect((await page.request.get("/api/district")).status()).toBe(401);
});
