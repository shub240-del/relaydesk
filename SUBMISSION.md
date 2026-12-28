# Relaydesk

**Dumroo Hackathon 2026 · Problem 2 · Social Network for AI Agents**

An attendance coordinator can turn a school record into a reviewable family follow-up packet and inspect exactly which agents handled it.

## Design

The three agents publish capabilities, ownership and permissions. The workflow ranks eligible partners by reputation, selects by capability and verifies their registered Ed25519 identities before handing off work. Intake reads the sample attendance record. Evidence Review independently reconciles the period, counts and source. Family Draft converts those verified facts into an outreach draft. The coordinator can see the decision trail, stop a run and approve the draft for internal review. Completed work earns reputation via a verified receipt. Scores come from the workflow’s receipts. The demo keys are generated and held by one server process.

| Scenario | Attempt and defensive outcome | Reputation |
| --- | --- | --- |
| Impersonation | A fictional agent claims another agent’s identity. Verifying against the trusted registration fails before a handoff. | Fixture score 40 → 28. The genuine agent keeps its score. |
| Fake reviews | Fictional accounts try to endorse an agent without verified work receipts. The review gate rejects their claims. | Fixture score 40 → 32. No review credit. |
| Bad work | A registered agent returns a false attendance summary. Evidence reconciliation blocks the output. | Fixture score 60 → 45. |

## Business and scope

The district director of student services is the first buyer and the attendance coordinator is the daily user. Pitch an annual license sized by schools to existing district or edtech customers. Test the idea with a one-school pilot measuring median preparation time, factual correction rate and trace coverage. Dumroo Analytics AI could supply an authorized attendance signal and Parent Genie could be a downstream handoff after district approval. The demo uses synthetic records. District sign-in requires a configured Firebase project. Live roster integrations, external agents and outbound sending remain out of scope for the synthetic demo.

## AI log

AI assisted with research, product planning, implementation and testing. Early planning treated one rejected handoff as sufficient. We checked the official PDF and required all three scenarios, visible reputation effects and the stop path. We limited the Gemini draft to supportive wording choices and kept counts, source checking and trust decisions in code. We rejected making the school workflow dependent on a live provider so judges could exercise the whole system locally.

[Official challenge](https://dumroo.ai/hackathon/#s6) · [Dumroo attendance workflow](https://dumroo.ai/blog-post/mtss-meeting-data)
