import { execFileSync } from "node:child_process";
import test from "node:test";

test("Vercel functions can load the external Firebase SDK with require(ESM) disabled", () => {
  execFileSync(process.execPath, [
    "--no-experimental-require-module",
    "-e",
    'require("firebase-admin/auth"); require("firebase-admin/firestore")',
  ]);
});
