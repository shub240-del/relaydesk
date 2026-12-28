import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import { configuredFirestore, updateWorkspace, readWorkspace } from "./store";
import {
  advanceEvidence,
  reserveDraft,
  commitDraft,
  getRecord,
} from "./workflow";
import { prepareDraft } from "./draft";

export type Job = { session: string; runId: string };
export async function processJob({ session, runId }: Job, delay = 0) {
  for (;;) {
    const { run } = await readWorkspace(session);
    if (run?.id !== runId || run.status !== "running") return;
    const step = run.step;
    await pause(delay);
    if (step === 0 || step === 1) {
      await updateWorkspace(session, (s) => advanceEvidence(s, runId, step));
      continue;
    }
    const lease = randomUUID();
    const reserved = await updateWorkspace(session, (s) =>
      reserveDraft(s, runId, lease, Date.now()),
    );
    if (reserved.draftLease?.id !== lease || !reserved.run?.evidence) {
      if (reserved.run?.status === "running" && reserved.run.id === runId)
        throw new Error("Draft lease busy. Retry after expiry.");
      return;
    }
    const draft = await prepareDraft(
      getRecord(reserved, reserved.run.caseId),
      reserved.run.evidence,
    );
    await updateWorkspace(session, (s) => commitDraft(s, runId, lease, draft));
    return;
  }
}
// Recover committed starts lost before dispatch and interrupted workers.
export async function drain() {
  const db = configuredFirestore();
  if (!db) throw new Error("Firestore required");
  const jobs = await db
    .collection("relayJobs")
    .orderBy("created")
    .limit(20)
    .get();
  await Promise.allSettled(
    jobs.docs.map(async (doc) => {
      const job = doc.data() as Job;
      await processJob(job);
      const state = await readWorkspace(job.session);
      if (state.run?.id !== job.runId || state.run.status !== "running")
        await doc.ref.delete();
    }),
  );
}
