import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { Workspace } from "./contracts";
import { configuredDraftMode } from "./draft";
import { initialWorkspace, type WorkspaceState } from "./workflow";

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
  if (!db) return readMemory(session);

  const snapshot = await document(db, session).get();
  return (snapshot.data()?.state as WorkspaceState | undefined) ?? initialWorkspace();
}

export async function updateWorkspace(
  session: string,
  mutate: (state: WorkspaceState) => WorkspaceState,
): Promise<WorkspaceState> {
  const db = configuredFirestore();
  if (!db) {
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
    storage: configuredFirestore() ? "firestore" : "demo",
    draftMode: configuredDraftMode(),
  };
}

export { sessionLifetime };
