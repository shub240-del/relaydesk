import { drain } from "../lib/worker";
import { setTimeout as pause } from "node:timers/promises";
async function loop() {
  do {
    try {
      await drain();
    } catch {
      console.error(
        "Could not complete the recovery batch. Pending jobs remain queued.",
      );
      if (process.argv.includes("--once")) process.exitCode = 1;
    }
    if (process.argv.includes("--once")) break;
    await pause(15000);
  } while (true);
}
loop().catch(() => {
  console.error("Worker unavailable");
  process.exitCode = 1;
});
