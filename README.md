# Relaydesk

[Silent demo video (MP4)](submission/Relaydesk-demo.mp4?raw=true) · [Proposal and AI log](submission/Relaydesk-proposal.pdf) · [Presentation](submission/Relaydesk.pptx)

**District pilot** · [Setup, permissions and staging checklist](PILOT.md). Use fictional records only. Open **Explore demo** for the walkthrough below.

Relaydesk gives a school attendance coordinator one place to verify an attendance signal, review a family follow-up draft and see how each agent earned permission to help. Built for Dumroo Hackathon 2026, problem 2.

## Run locally

Requires Node.js 22 or newer and npm.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The local demo runs with synthetic data, template drafting and per-session in-memory state. Each running browser session can manage and observe a single current case run.

## Judge walkthrough

1. Open **Explore demo**. In **Case inbox**, choose a record and select **Prepare follow-up**. Watch Intake collect the source, Evidence Review verify the counts, and Family Draft prepare the outreach draft. Each handoff explains why the next agent was chosen.
2. Review and approve the draft. Each agent credited for the work earns six points. Open **Agent network** to see the capabilities, owner, permissions and trust credited for the completed work. Approval records an internal decision. The demo has no messaging integration.
3. Open **Safety checks** and run **Impersonation**, **Fabricated reviews** and **Bad work**. Each test uses a fixed fictional scenario and displays the attempted action, gate decision and reputation impact. Run them in any order.
4. Start another workflow and select **Stop workflow** while it is active. Reload the page to verify that the same workspace shows it stopped. A stale step cannot commit after the stop.

### Evidence recovery drill

Open **Safety checks → Run recovery drill**. The preview uses a simulated mismatch to exercise the live case workflow. The activity log shows the rejected count, the responsible reviewer's reputation change and why another registered reviewer took over. The family draft uses the confirmed register count. Approval credits the agents that completed the handoffs. The workflow stops if no eligible backup is available.

## Optional integrations

Copy `.env.example` to `.env.local`, set the relevant credentials and restart Next.js.

- **Gemini.** Set `GEMINI_API_KEY`. The drafting agent sends a small synthetic context and asks for an approved communication choice. Verified record facts stay in the template. Provider failure uses a clearly identified local draft. The API key stays on the server.
- **Firestore.** Set `FIREBASE_PROJECT_ID` and the server-side service account variables, or set `FIREBASE_USE_ADC=1` to use Application Default Credentials. The server uses Firestore transactions to prevent duplicate actions and stale writes. Browser access is closed by the supplied rules. The local memory store is scoped to a single server process. Use Firestore to retain demo state across instances and restarts. For hosted demos, set up a Firestore TTL policy on the `expireAt` field in `pilotDemos` and `relayJobs`.
- **Firestore emulator.** Start `firebase emulators:start --only firestore --project demo-relaydesk`, then run the app with `FIREBASE_PROJECT_ID=demo-relaydesk` and `FIRESTORE_EMULATOR_HOST=127.0.0.1:8080`. The emulator requires no cloud credentials.
- **Hosted judge demo.** The Vercel deployment uses private Blob objects to synchronize synthetic sessions across serverless instances. Conditional writes protect the stop and approval controls, and the objects expire automatically. Configured Firestore takes precedence for database-backed deployments.

## Verify

```sh
npm run typecheck
npm test
npm run build
```

The browser-facing workspace API is `GET /api/workspace` and `POST /api/workspace`. A session cookie scopes each synthetic workspace. The client sends action names and identifiers. The server owns the record, agent identity, validation and score.

## Submissions and product

- [One-page design, challenge results and AI log](SUBMISSION.md)
- [Product requirements and pilot hypothesis](PRD.md)
- [Agent instructions and runtime boundaries](agent.full.md)
- [Official hackathon page](https://dumroo.ai/hackathon/#s6)
