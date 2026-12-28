import {
  applicationDefault,
  cert,
  getApps,
  initializeApp,
} from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import {
  BlobError,
  BlobNotFoundError,
  BlobPreconditionFailedError,
  get,
  head,
  put,
} from "@vercel/blob";
import type { Workspace } from "./contracts";
import { configuredDraftMode } from "./draft";
import {
  initialWorkspace,
  WorkflowError,
  type WorkspaceState,
} from "./workflow";

type MemoryEntry = { value: WorkspaceState; expiresAt: number };

const sessionLifetime = 60 * 60 * 8;
const memoryKey = Symbol.for("relaydesk.demo.workspaces");
const scope = globalThis as typeof globalThis & {
  [memoryKey]?: Map<string, MemoryEntry>;
};
const memory = (scope[memoryKey] ??= new Map<string, MemoryEntry>());

let firestore: Firestore | undefined;

export function configuredFirestore(): Firestore | undefined {
  if (firestore) return firestore;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  const useEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const useAdc = Boolean(
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
    process.env.FIREBASE_USE_ADC === "1",
  );

  if (!projectId || (!useEmulator && !useAdc && !(clientEmail && privateKey)))
    return undefined;

  if (
    process.env.VERCEL &&
    (useEmulator || process.env.FIREBASE_AUTH_EMULATOR_HOST)
  )
    throw new WorkflowError("Emulators are local only.", 503);
  const existing = getApps().find((app) => app.name === "relaydesk");
  const options = { projectId };
  const credential =
    !useEmulator && clientEmail && privateKey
      ? cert({
          projectId,
          clientEmail,
          privateKey: privateKey.replace(/\\n/g, "\n"),
        })
      : !useEmulator && useAdc
        ? applicationDefault()
        : undefined;
  const app =
    existing ??
    initializeApp(
      credential ? { ...options, credential } : options,
      "relaydesk",
    );
  firestore = getFirestore(app);
  return firestore;
}

function document(db: Firestore, session: string) {
  return session.startsWith("district-")
    ? db.collection("districts").doc(session.slice(9))
    : db.collection("pilotDemos").doc(session);
}
function storeFor(session: string) {
  const db = configuredFirestore();
  if (session.startsWith("district-") && !db)
    throw new WorkflowError("District storage unavailable.", 503);
  return db;
}
function snapshotState(
  session: string,
  data?: FirebaseFirestore.DocumentData,
): WorkspaceState {
  if (data?.state && (!data.expireAt || data.expireAt.toMillis() > Date.now()))
    return data.state;
  const fresh = initialWorkspace();
  return session.startsWith("district-")
    ? {
        ...fresh,
        cases: [],
        version: 0,
        agents: fresh.agents.filter(
          (a) =>
            a.verified &&
            a.capability !== "fixture" &&
            a.owner !== "Relaydesk demo fixture",
        ),
      }
    : fresh;
}

function hasHostedDemoStore(): boolean {
  return Boolean(
    process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN,
  );
}

async function readHostedDemo(path: string) {
  const stored = await get(path, { access: "private", useCache: false });
  if (stored?.statusCode !== 200) return null;
  const entry = (await new Response(stored.stream).json()) as MemoryEntry;
  return entry.expiresAt > Date.now() ? entry.value : initialWorkspace();
}

async function updateHostedDemo(
  path: string,
  mutate: (state: WorkspaceState) => WorkspaceState,
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const metadata = await head(path).catch((error: unknown) => {
      if (error instanceof BlobNotFoundError) return null;
      throw error;
    });
    const snapshot = metadata ? await readHostedDemo(path) : null;
    if (metadata && !snapshot) continue;
    const before = snapshot ?? initialWorkspace();
    const state = mutate(before);
    if (state === before) return state;

    const entry: MemoryEntry = {
      value: state,
      expiresAt: Date.now() + sessionLifetime * 1000,
    };
    try {
      await put(path, JSON.stringify(entry), {
        access: "private",
        contentType: "application/json",
        ttlDays: 1,
        ...(metadata ? { ifMatch: metadata.etag } : { allowOverwrite: false }),
      });
      return state;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) continue;
      if (
        !metadata &&
        error instanceof BlobError &&
        (await readHostedDemo(path))
      )
        continue;
      throw error;
    }
  }
  throw new WorkflowError(
    "The workspace changed during the request. Please retry.",
  );
}

function readMemory(session: string): WorkspaceState {
  const stored = memory.get(session);
  return stored && stored.expiresAt > Date.now()
    ? stored.value
    : initialWorkspace();
}

function saveMemory(session: string, state: WorkspaceState) {
  if (memory.size >= 512 && !memory.has(session)) {
    const oldest = memory.keys().next().value;
    if (oldest) memory.delete(oldest);
  }
  memory.set(session, {
    value: state,
    expiresAt: Date.now() + sessionLifetime * 1000,
  });
}

export async function readWorkspace(session: string): Promise<WorkspaceState> {
  const db = storeFor(session);
  if (!db) {
    if (hasHostedDemoStore()) {
      return (
        (await readHostedDemo(`pilot-demo/${session}.json`)) ??
        initialWorkspace()
      );
    }
    return readMemory(session);
  }

  const snapshot = await document(db, session).get();
  return snapshotState(session, snapshot.data());
}

export async function updateWorkspace(
  session: string,
  change: (state: WorkspaceState) => WorkspaceState,
  actor = "worker",
  coordinatorUid?: string,
) {
  return persist(
    session,
    (before) => {
      const after = change(before);
      if (before === after) return before;
      const at = new Date().toISOString();
      const events =
        after.run?.trace.slice(
          before.run?.id === after.run?.id ? before.run?.trace.length : 0,
        ) ?? [];
      const entries = events.map((e) => ({
        title: e.title,
        at: e.at,
        detail: after.run!.caseId + " · " + e.detail,
        actor: e.agentId || actor,
        version: after.version,
      }));
      if (after.version !== before.version)
        entries.push({
          actor,
          title: "Register imported",
          detail: after.cases.length + " attendance records",
          at,
          version: after.version,
        });
      if (after.scenarios.length !== before.scenarios.length)
        entries.push({
          actor,
          title: after.scenarios.at(-1)!.title,
          detail: "Safety check blocked",
          at,
          version: after.version,
        });
      return {
        ...after,
        history: [...entries.reverse(), ...before.history].slice(0, 80),
      };
    },
    coordinatorUid,
  );
}
async function persist(
  session: string,
  mutate: (state: WorkspaceState) => WorkspaceState,
  coordinatorUid?: string,
): Promise<WorkspaceState> {
  const db = storeFor(session);
  if (!db) {
    if (hasHostedDemoStore())
      return updateHostedDemo(`pilot-demo/${session}.json`, mutate);
    const before = readMemory(session);
    const after = mutate(before);
    if (before !== after) saveMemory(session, after);
    return after;
  }

  const ref = document(db, session);
  return db.runTransaction(async (transaction) => {
    if (coordinatorUid) {
      const member = (
        await transaction.get(db.collection("memberships").doc(coordinatorUid))
      ).data();
      if (
        member?.active !== true ||
        member.role !== "coordinator" ||
        "district-" + member.district !== session
      )
        throw new WorkflowError("District access changed.", 403);
    }
    const snapshot = await transaction.get(ref);
    const before = snapshotState(session, snapshot.data());
    const after = mutate(before);
    if (before !== after) {
      const demo = !session.startsWith("district-");
      const expiry = demo
        ? { expireAt: new Date(Date.now() + sessionLifetime * 1000) }
        : {};
      transaction.set(ref, { state: after, ...expiry });
      if (!demo) {
        if (before.version !== after.version)
          transaction.create(
            ref.collection("imports").doc(String(after.version)),
            { cases: after.cases, event: after.history[0] },
          );
        if (after.run && after.run !== before.run)
          transaction.set(ref.collection("runs").doc(after.run.id), {
            run: after.run,
            version: after.version,
            assigned: after.assignedAgents,
            decision: after.history[0],
          });
        for (const entry of after.history) {
          if (entry === before.history[0]) break;
          transaction.create(ref.collection("audit").doc(), entry);
        }
      }
      const jobs = db.collection("relayJobs");
      if (after.run?.status === "running" && after.run.id !== before.run?.id)
        transaction.create(jobs.doc(after.run.id), {
          session,
          runId: after.run.id,
          created: Date.now(),
          ...expiry,
        });
      if (before.run?.status === "running" && after.run?.status !== "running")
        transaction.delete(jobs.doc(before.run.id));
    }
    return after;
  });
}

export function presentWorkspace(state: WorkspaceState): Workspace {
  const { cases, agents, run, scenarios } = state;
  return {
    cases,
    agents,
    run,
    previousRuns: state.previousRuns ?? {},
    scenarios,
    version: state.version,
    history: state.history,
    storage: configuredFirestore()
      ? "firestore"
      : hasHostedDemoStore()
        ? "hosted-demo"
        : "demo",
    draftMode: configuredDraftMode(),
  };
}

export { sessionLifetime };
