import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { BlobError, BlobNotFoundError, BlobPreconditionFailedError, get, head, put } from "@vercel/blob";
import type { Workspace } from "./contracts";
import { configuredDraftMode } from "./draft";
import { initialWorkspace, WorkflowError, type WorkspaceState } from "./workflow";

type MemoryEntry = { value: WorkspaceState; expiresAt: number };

const sessionLifetime = 60 * 60 * 8;
const memoryKey = Symbol.for("relaydesk.demo.workspaces");
const scope = globalThis as typeof globalThis & { [memoryKey]?: Map<string, MemoryEntry> };
const memory = scope[memoryKey] ??= new Map<string, MemoryEntry>();

let firestore: Firestore | undefined;

function configuredFirestore(): Firestore | undefined {
  if (firestore) return firestore;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  const useEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
  const useAdc = Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS || process.env.FIREBASE_USE_ADC === "1");

  if (!projectId || (!useEmulator && !useAdc && !(clientEmail && privateKey))) return undefined;

  const existing = getApps().find((app) => app.name === "relaydesk");
  const options = { projectId };
  const credential = !useEmulator && clientEmail && privateKey
    ? cert({ projectId, clientEmail, privateKey: privateKey.replace(/\\n/g, "\n") })
    : !useEmulator && useAdc ? applicationDefault() : undefined;
  const app = existing ?? initializeApp(credential ? { ...options, credential } : options, "relaydesk");
  firestore = getFirestore(app);
  return firestore;
}

function document(db: Firestore, session: string) {
  return db.collection("relaydeskDemoWorkspaces").doc(session);
}

function hasHostedDemoStore(): boolean {
  return Boolean(process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN);
}

async function readHostedDemo(path: string) {
  const stored = await get(path, { access: "private", useCache: false });
  if (stored?.statusCode !== 200) return null;
  const entry = await new Response(stored.stream).json() as MemoryEntry;
  return entry.expiresAt > Date.now() ? entry.value : initialWorkspace();
}

async function updateHostedDemo(path: string, mutate: (state: WorkspaceState) => WorkspaceState) {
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

    const entry: MemoryEntry = { value: state, expiresAt: Date.now() + sessionLifetime * 1000 };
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
      if (!metadata && error instanceof BlobError && await readHostedDemo(path)) continue;
      throw error;
    }
  }
  throw new WorkflowError("The workspace changed during the request. Please retry.");
}

function readMemory(session: string): WorkspaceState {
  const stored = memory.get(session);
  return stored && stored.expiresAt > Date.now() ? stored.value : initialWorkspace();
}

function saveMemory(session: string, state: WorkspaceState) {
  if (memory.size >= 512 && !memory.has(session)) {
    const oldest = memory.keys().next().value;
    if (oldest) memory.delete(oldest);
  }
  memory.set(session, { value: state, expiresAt: Date.now() + sessionLifetime * 1000 });
}

export async function readWorkspace(session: string): Promise<WorkspaceState> {
  const db = configuredFirestore();
  if (!db) {
    if (hasHostedDemoStore()) {
      return (await readHostedDemo(`relaydesk/${session}.json`)) ?? initialWorkspace();
    }
    return readMemory(session);
  }

  const snapshot = await document(db, session).get();
  return (snapshot.data()?.state as WorkspaceState | undefined) ?? initialWorkspace();
}

export async function updateWorkspace(
  session: string,
  mutate: (state: WorkspaceState) => WorkspaceState,
): Promise<WorkspaceState> {
  const db = configuredFirestore();
  if (!db) {
    if (hasHostedDemoStore()) return updateHostedDemo(`relaydesk/${session}.json`, mutate);
    const before = readMemory(session);
    const after = mutate(before);
    if (before !== after) saveMemory(session, after);
    return after;
  }

  const ref = document(db, session);
  return db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const before = (snapshot.data()?.state as WorkspaceState | undefined) ?? initialWorkspace();
    const after = mutate(before);
    if (before !== after) {
      transaction.set(ref, { state: after, expireAt: new Date(Date.now() + sessionLifetime * 1000) });
    }
    return after;
  });
}

export function presentWorkspace(state: WorkspaceState): Workspace {
  const { cases, agents, run, scenarios } = state;
  return {
    cases, agents, run, scenarios,
    storage: configuredFirestore() ? "firestore" : hasHostedDemoStore() ? "hosted-demo" : "demo",
    draftMode: configuredDraftMode(),
  };
}

export { sessionLifetime };
