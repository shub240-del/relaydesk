import assert from "node:assert/strict";
import test from "node:test";
import { importRegister } from "../lib/import";
import { initialWorkspace, startRun } from "../lib/workflow";
test("imports require a current revision, bounded counts and unique fictional roster IDs", () => {
  const state = initialWorkspace();
  const csv = "casey-morgan,30,3,1";
  for (const bad of [
    "unknown,10,1,0",
    "casey-morgan,20,21,1",
    "casey-morgan,20,1,2",
    csv + "\n" + csv,
  ])
    assert.throws(() => importRegister(state, bad, 1));
  const next = importRegister(state, csv, 1);
  assert.equal(next.version, 2);
  assert.equal(next.cases[0].period, "Last 30 school days");
  assert.throws(() => importRegister(next, csv, 1));
  assert.throws(() => importRegister(startRun(next), csv, 2));
});
