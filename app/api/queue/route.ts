import { handleCallback } from "@vercel/queue";
import { type Job, processJob } from "@/lib/worker";
export const maxDuration = 45;
export const POST = handleCallback(async (job: Job) => {
  await processJob(job, 1000);
});
