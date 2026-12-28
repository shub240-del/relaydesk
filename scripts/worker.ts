import { drain } from "../lib/worker";
import { setTimeout as pause } from "node:timers/promises";
async function loop() {
  do {
    await drain();
    if (process.argv.includes("--once")) break;
    await pause(15000);
  } while (true);
}
loop().catch(() => {
  console.error("Worker unavailable");
  process.exitCode = 1;
});
