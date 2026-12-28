import assert from "node:assert/strict";
import test from "node:test";
import { cases } from "../lib/demo-data";
import { prepareDraft } from "../lib/draft";
import { advanceEvidence, initialWorkspace, startRun } from "../lib/workflow";

test("Gemini receives only counts and the draft renders factual text from the register", async (context) => {
  const oldKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = "example-test-key";
  context.after(() => {
    if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = oldKey;
  });

  const original = startRun(initialWorkspace());
  const evidence = advanceEvidence(original, original.run!.id, 0).run!.evidence!;
  const record = cases[0];
  let providerPrompt = "";

  const provider = context.mock.method(globalThis, "fetch", async (_url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    providerPrompt = String(init?.body);
    return Response.json({ candidates: [{ content: { parts: [
      { thought: true, text: "model internal" },
      { text: '{"opening":"welcoming","offer":"planning"}' },
    ] } }] });
  });
  const generated = await prepareDraft(record, evidence);
  assert.equal(provider.mock.callCount(), 1);
  assert.equal(generated.mode, "gemini");
  assert.match(generated.body, /4 absences out of the last 20 school days/);
  assert.match(generated.body, /I hope your family/);
  assert.doesNotMatch(providerPrompt, /Casey|Northwood|AT-0724/);

  provider.mock.mockImplementation(async () => Response.json({ candidates: [{ content: { parts: [
    { text: '{"opening":"unsupported phrase with an invented absence count","offer":"planning"}' },
  ] } }] }));
  const fallback = await prepareDraft(record, evidence);
  assert.equal(fallback.mode, "template");
  assert.doesNotMatch(fallback.body, /unsupported|invented/);
  assert.match(fallback.body, /4 absences out of the last 20 school days/);
});
