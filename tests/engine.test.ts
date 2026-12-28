import assert from "node:assert/strict";
import test from "node:test";
import type { Draft } from "../lib/contracts";
import { discover, reviewAccepted, signReview } from "../lib/identity";
import {
  advanceEvidence,
  approveRun,
  commitDraft,
  initialWorkspace,
  reserveDraft,
  runScenario,
  startRun,
  stopRun,
} from "../lib/workflow";

const draft: Draft = { subject: "Synthetic case", body: "Grounded draft contents", mode: "template" };
const lease = "draft-lease-test";

function evidenceReady() {
  const started = startRun(initialWorkspace());
  const runId = started.run!.id;
  const collected = advanceEvidence(started, runId, 0);
  return { runId, state: advanceEvidence(collected, runId, 1) };
}

test("three signed managed identities cooperate, with one credit per approved work receipt", () => {
  const { state, runId } = evidenceReady();
  assert.equal(state.run!.evidence!.attendanceRate, 80);
  assert.match(state.run!.trace.at(-1)!.detail, /Ranked ahead of Evidence Backup/);
  assert.deepEqual([...new Set(state.run!.trace.flatMap(({ agentId }) => agentId || []))], [
    "attendance-intake", "evidence-review",
  ]);

  const reserved = reserveDraft(state, runId, lease, Date.now());
  const ready = commitDraft(reserved, runId, lease, draft);
  assert.equal(ready.run!.status, "review");
  assert.equal(ready.run!.step, 3);
  assert.equal(ready.run!.draft, draft);
  assert.equal(ready.agents.find(({ id }) => id === "family-draft")!.reputation, 60);

  const approved = approveRun(ready, runId);
  assert.equal(approved.run!.status, "approved");
  for (const id of ["attendance-intake", "evidence-review", "family-draft"]) {
    assert.equal(approved.agents.find((agent) => agent.id === id)!.reputation, 66);
    assert.equal(approved.agents.find((agent) => agent.id === id)!.completed, 1);
  }
  assert.equal(approveRun(approved, runId), approved);
});

test("discovery checks requester scope, ranks verified backup, and credits the selected peer", () => {
  const state = initialWorkspace();
  const profiles = state.agents.map((agent) => agent.id === "evidence-backup"
    ? { ...agent, reputation: 85 }
    : agent.id === "quality-fixture" ? { ...agent, reputation: 99, permissions: ["Validate source and attendance counts"] }
    : agent);
  assert.throws(() => discover(profiles, "evidence.verify", "test-run", "family-draft"),
    /requester cannot access/);

  const started = startRun({ ...state, agents: profiles });
  const runId = started.run!.id;
  const collected = advanceEvidence(started, runId, 0);
  const checked = advanceEvidence(collected, runId, 1);
  assert.equal(checked.run!.trace.at(-1)!.agentId, "evidence-backup");
  assert.match(checked.run!.trace.at(-1)!.detail, /Ranked ahead of Evidence Review/);

  const pending = reserveDraft(checked, runId, lease, Date.now());
  const approved = approveRun(commitDraft(pending, runId, lease, draft), runId);
  assert.equal(approved.agents.find(({ id }) => id === "evidence-backup")!.reputation, 91);
  assert.equal(approved.agents.find(({ id }) => id === "evidence-review")!.reputation, 60);
});

test("stop wins against a late in-flight draft, and a stale step cannot rerun work", () => {
  const { runId, state } = evidenceReady();
  const now = Date.now();
  assert.equal(advanceEvidence(state, runId, 1), state);
  const reserved = reserveDraft(state, runId, lease, now);
  assert.equal(reserveDraft(reserved, runId, "second-lease", now + 1), reserved);

  const recovered = reserveDraft(reserved, runId, "new-lease", now + 13000);
  assert.equal(commitDraft(recovered, runId, lease, draft), recovered);

  const stopped = stopRun(recovered, runId);
  assert.equal(stopped.run!.status, "stopped");
  assert.equal(stopped.draftLease, null);
  assert.equal(stopped.run!.draft, null);
  assert.equal(commitDraft(stopped, runId, "new-lease", draft), stopped);
  assert.equal(approveRun(stopped, runId), stopped);
  assert.equal(stopped.agents.find(({ id }) => id === "family-draft")!.completed, 0);
});

test("a draft can also be stopped before coordinator approval", () => {
  const { runId, state } = evidenceReady();
  const pending = reserveDraft(state, runId, lease, Date.now());
  const review = commitDraft(pending, runId, lease, draft);
  assert.throws(() => startRun(review), /Review or stop the current run/);
  const stopped = stopRun(review, runId);
  assert.equal(stopped.run!.draft, null);
  assert.equal(approveRun(stopped, runId), stopped);
});

test("three defensive fixtures block and attribute reputation penalties only to their test actors", () => {
  const initial = initialWorkspace();
  const impersonation = runScenario(initial, "impersonation");
  const fakeReviews = runScenario(impersonation, "fake-reviews");
  const final = runScenario(fakeReviews, "bad-work");

  assert.deepEqual(final.scenarios.map((receipt) => [
    receipt.type, receipt.outcome, receipt.reputationBefore, receipt.reputationAfter,
  ]), [
    ["impersonation", "blocked", 40, 28],
    ["fake-reviews", "blocked", 40, 32],
    ["bad-work", "blocked", 60, 45],
  ]);
  assert.equal(final.agents.find(({ id }) => id === "evidence-review")!.reputation, 60);
  assert.equal(runScenario(final, "bad-work"), final);
  assert.equal(final.run, null);
});

test("endorsements cannot be applied after changing signed fields or without matched work", () => {
  const claim = { workId: "job-a", agentId: "family-draft", reviewerId: "attendance-coordinator" };
  const signed = signReview(claim);
  assert.equal(reviewAccepted(signed, [claim]), true);
  assert.equal(reviewAccepted(signed, []), false);

  const replay = { ...signed, workId: "job-b" };
  assert.equal(reviewAccepted(replay, [{ ...claim, workId: "job-b" }]), false);
  const selfReview = signReview({ ...claim, reviewerId: "family-draft" });
  assert.equal(reviewAccepted(selfReview, [selfReview]), false);
});
