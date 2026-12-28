# Relaydesk staging guide

This branch supports one active run per district and one membership per account. All rosters are fictional. The staff importer accepts up to three unique rows, with no header. Each row has a fictional ID (casey-morgan, jordan-lee or avery-patel), school days in the rolling window, absent days and excused days. For example, `casey-morgan,20,4,2`. Imports replace the inbox and preserve previous district versions. Approval records an internal decision only.

## Reproduce the pilot

Use Node 24 and Java 21. Run `npm ci` and `npx playwright install chromium` or set CHROMIUM_PATH to an installed Chromium. In one terminal run

```sh
npx firebase-tools@14.27.0 emulators:start --project demo-relaydesk --only auth,firestore
```

In each app, worker and browser test shell export

```sh
export FIREBASE_PROJECT_ID=demo-relaydesk
export FIRESTORE_EMULATOR_HOST=127.0.0.1:8080
export FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099
```

Leave provider keys unset. Run `npm run typecheck && npm test && npm run build && npm start`. Run `npm run test:e2e` from another shell. The tests provision disposable verified accounts and memberships in the emulators. For manual staff use, create a verified email/password user in the emulator UI and add the membership described below. Open /demo for the public path and /sign-in for staff. Use the README safety walkthrough. Run `npm run worker` for continuous recovery or `npm run worker -- --once` for one batch.

## Staging access

Use an isolated Firebase staging project. Enable email/password Auth and Firestore, deploy the deny-all client rules in firestore.rules, and grant the server identity Firestore data access and Auth user lookup. In **Vercel → relaydesk-dumroo → Settings → Environment Variables**, scope these to Preview and the pilot branch, then redeploy.

- FIREBASE_PROJECT_ID and FIREBASE_WEB_API_KEY from the staging Firebase app.
- FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY from the staging service account. Store the private key as sensitive. Never configure emulator hosts on Vercel.
- Optional sensitive GEMINI_API_KEY and optional GEMINI_MODEL. Only fictional counts go to Gemini. The local template supplies the facts even if the provider responds. Missing or invalid responses use the template.
- Private BLOB_READ_WRITE_TOKEN is only needed for the hosted fictional demo when Firebase is absent. Firestore takes precedence. Use dedicated staging storage and restrict Preview secret access to trusted builds.

Provision verified staff in Firebase Auth. In Firestore create `memberships/{uid}` with `{"district":"northwood","role":"coordinator","active":true}`. A viewer can read district data but cannot mutate it. Disable access by setting active false. The server checks token revocation and membership on each request and derives the district from the membership. Staff must sign in again after about 58 minutes.

## Operation and limits

The Firestore transaction writes the current district snapshot, versioned imports, run documents, append-only audit events and pending relayJobs. The UI shows the latest 80 events. The queue receives only a workspace reference and run ID. Vercel Queues delivers to /api/queue. Local starts and enqueue failures use Next.js after. Run the recovery worker under supervision with the same Firebase credentials (or ADC) to pick up interrupted dispatches and expired leases. Check for old relayJobs and function errors. The worker processes up to 20 oldest jobs per batch. Memory-only development and Blob-only demo sessions lack the Firestore recovery sweep.

Set Firestore TTL on expireAt for pilotDemos and relayJobs. Demo sessions expire after eight hours of inactivity. District records have no automatic deletion. Staff must agree on retention and deletion before any real data. Managed agents are local, with process-local signing keys. There is no external agent or A2A endpoint.

Before expanding beyond fictional data, obtain district privacy and security approval, agree on school-level scoping, SSO/MFA, staff provisioning and offboarding, audit access, retention, deletion, incident response, provider terms and data region. Review provider logging and student-record obligations. Add rate limits, production monitoring, persistent agent key management and a district-approved roster integration. Keep Gemini disabled for real data pending separate approval.

## Regression checks

Run the browser suite against a production build with the local emulators. It checks the public screens for horizontal overflow at ten widths from 320 to 1440 pixels. Axe runs at 390 and 1440 pixels. These checks complement keyboard testing and do not establish complete accessibility conformance.

Starts include the register version and previous run ID seen by the coordinator. A conflict requires reloading the workspace and reviewing the current record before retrying. Each inbox keeps the latest result per case for the current register. A new import resets those summaries. Earlier district run documents remain in Firestore. Older results that were already missing from a demo session cannot be reconstructed.

If the Firebase settings are incomplete the sign-in page explains that staff access is unavailable before asking for credentials. A recovery batch with failed deliveries logs an error, moves pending work behind other jobs and returns a nonzero exit code in one-shot mode. Continuous recovery retries on the next pass.

The Vercel Queue SDK currently requests minimatch 10. The package override selects the patched 11.0.28 version. Recheck it when updating the SDK.

Keep Firebase Admin on the compatible 13.x line with its transitive uuid override until the Auth module passes tests/runtime.test.ts and the deployed preview smoke check. Firebase Admin 14.7.0 used a CommonJS dependency that required an ESM-only module, which failed on Vercel despite loading under the local Node defaults.
