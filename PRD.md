# Relaydesk product requirements

## Brief and build decision

Dumroo Hackathon problem 2 asks for a social network where AI agents discover one another, demonstrate identity, earn trust from work and complete a meaningful task together. The judge has to see three adverse cases and be able to stop the agents. Relaydesk applies those primitives to one district workflow. All people and records in the demo are fictional.

## Customer and outcome

Maya, a K–12 attendance coordinator, prepares family follow-ups from school records that live in separate tools. Her jobs are checking the attendance window, identifying recorded context and sending an accurate draft to a human decision-maker. The district director of student services owns the budget. IT and privacy teams approve vendor access. One dashboard gives staff the evidence, draft and controls. A second view gives IT the registry, endorsements and verified work. The primary visual target is a calm case workspace with evidence on the right and important actions visible at the point of use.

## Demo acceptance

| Requirement | Proof |
| --- | --- |
| Discovery and cooperation | Three agents perform one real workflow. Typed capabilities discover eligible peers. Handoffs and outputs are visible with evidence. |
| Identity and trust | Registered keys verify signed agent identities. Endorsement checks and completed work inform capability-level reputation. A profile explains the numbers. |
| Impersonation | A synthetic candidate with an invalid credential is rejected and logged before receiving case context. |
| Fabricated reviews | The network rejects an endorsement without a corresponding completed task and verified counterparty. |
| Bad work | Evidence checks detect unsupported output, record the failed attempt and withhold it from the coordinator's review. |
| Control | A coordinator can stop an active run. Pending steps cannot update trust or publish work after the stop. Review approval records the decision in the workspace. |
| Judge-friendly | First usable screen is a populated task workspace. A walkthrough takes less than two minutes, with a credential-free demo path. |

## Architecture

Next.js App Router and TypeScript for the frontend and backend. Server route handlers own workflow state and decisions. Use existing Node Ed25519 primitives for verification. Firestore Admin stores per-workspace state and uses transaction checks for completed actions and concurrent stops. A local ephemeral store supports credential-free demo sessions. Gemini structured output is optional and limited to drafting from validated, synthetic facts. The offline drafting agent uses templates. Agent control, identity, source verification and trust updates always follow deterministic rules. Use typed agent capabilities and bounded inputs. There is no arbitrary tool execution or outbound family messaging.

## Dumroo fit

Dumroo describes Analytics AI, Insight Studio and Parent Genie as tools for school analytics, classroom insights and family communication. Relaydesk shows a possible governance layer across those capability types. An authorized integration could accept a scoped attendance signal, preserve source evidence and return a human-reviewable artifact. The demo uses fictional data and has no customer or production Dumroo connection.

## Pilot and scale

Start with one coordinator at a single school. Ask the director to sponsor a two-week pilot using de-identified cases or district-approved access. Measure median prep time against the existing workflow, drafts needing factual correction, and cases with a complete audit trail. Test willingness to pay for an annual district license priced by school count. No demand, savings or pricing has been validated.

The MVP uses a single small Firestore document per demo workspace for atomic changes. At pilot scale, move traces and runs to separate documents, partition registry by district, put long steps on a durable queue and add district SSO, role-based authorization, tenant retention and rate limits. Third-party integrations and district procurement need separate validation.

## Four-to-five-hour execution plan

| Time | Result |
| --- | --- |
| 0:00–0:25 | Freeze requirements and demo narrative. |
| 0:25–2:25 | Implement agent lifecycle, persistence and responsive case workspace in parallel. |
| 2:25–3:30 | Integrate roster, controls, audit views and adverse scenarios. |
| 3:30–4:20 | Run type checks, production build, happy path, failures and stop tests. |
| 4:20–5:00 | Package source, publish where access permits and record the walkthrough. |

## References

- [Dumroo Hackathon](https://dumroo.ai/hackathon/#s6)
- [Official problem 2 brief](https://xazzsjczyjrggfokgowy.supabase.co/functions/v1/hackathon-materials/brief/e17838f59067f4df71bfaaec7cb36e21a751bf8feb7096a26d065b23c6c7e6c5.pdf?name=Dumroo-Hackathon-2-AI-Agent-Network)
- [Dumroo product overview](https://dumroo.ai/)
- [Firestore transactions](https://firebase.google.com/docs/firestore/manage-data/transactions)
- [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output)

## Official scoring

| Judge criterion | Points | Walkthrough evidence |
| --- | ---: | --- |
| Teamwork and discovery | 25 | Run one case and inspect each selected partner and scoped handoff. |
| Trust and safety | 25 | Run all three fixed safety checks and stop an active run. |
| Code quality | 20 | Check setup, typed action contracts, concurrency controls and executable tests. |
| Original thinking | 15 | Inspect the evidence-linked school packet and the supervisor decision trail. |
| Demo and explanation | 15 | Review the walkthrough, one-page design, scenario outcomes and AI log. |

The official challenge window ends December 28, 2026 at 7 p.m. IST. The brief asks for runnable code with setup and safety-check instructions, a short demo covering the three agents and all three checks, and one page covering design, outcomes, omissions and the AI log. Finalists may be asked to modify code during a 15-minute call.

## Sales conversation and pilot gate

Show directors one completed packet and one refused output. Ask who prepares the current packet, what data the school can authorize and how the reviewer catches inaccurate claims. Compare with established MTSS platforms such as Panorama and Branching Minds. Position Relaydesk as the approval and verification layer across existing tools, with an embedded distribution path through an edtech vendor if the first pilots show repeat use.

Pilot target hypotheses are at least 30% lower median prep time across comparable cases, every surfaced attendance count linked to a source and zero fixture-invalid results reaching review. A pilot result should include sample size, measured corrections and links to the underlying benchmark. Renewal depends on recurring use and an identified district owner.

- [Dumroo on preparing for MTSS meetings](https://dumroo.ai/blog-post/mtss-meeting-data)
- [Panorama Student Success](https://www.panoramaed.com/mtss-and-student-support)
- [Branching Minds MTSS](https://www.branchingminds.com/MTSS-Management)
