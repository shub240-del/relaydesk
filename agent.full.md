# Relaydesk agent guide

Read PRD.md before changing the workflow. All demo data is fictional.

## Runtime roles

| Agent | Capability | Authority |
| --- | --- | --- |
| Attendance Intake | Collect source evidence | Read the selected sample. Pass only attendance figures and source references. |
| Evidence Review | Validate attendance context | Verify counts, window and source references. Do not infer causes or eligibility. |
| Family Draft | Prepare a reviewable draft | Draft supportive outreach using validated facts. Cannot transmit a message or change records. |
| Coordinator | Review and stop | Owns start, stop and approval decisions. |

## Contracts

- Discover by capability, then enforce identity and trust gates. Keep private credentials on the server.
- Record who did what, in what order, with the relevant evidence. Fail closed for unverified senders, unsupported outputs and unearned reviews.
- Validate before any trust credit. Credit one completed unit of work at most once. An active stop or stale revision must prevent an in-flight agent from committing.
- Treat model output as untrusted. Only validated facts and synthetic data may enter a draft prompt. Provider failure must preserve the local workflow and reveal the actual mode.
- Keep tools bounded. Never accept arbitrary URLs, plugin installs, files or agent-authored commands through the demo interface.
- Keep backend modules in lib and frontend modules in app/components. Run type checks, a production build and end-to-end verification before release.
