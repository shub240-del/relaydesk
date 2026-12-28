import { getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { configuredFirestore } from "./store";
import { WorkflowError } from "./workflow";

export const staffCookie = "relaydesk_staff";
export function database() {
  const db = configuredFirestore();
  if (!db)
    throw new WorkflowError(
      "District sign-in is awaiting Firebase configuration.",
      503,
    );
  return db;
}
export async function staff(token?: string) {
  if (!token) throw new WorkflowError("Sign in to continue.", 401);
  const db = database();
  const user = await getAuth(getApp("relaydesk"))
    .verifyIdToken(token, true)
    .catch(() => null);
  if (!user || !user.email_verified || !/^[\w-]{1,128}$/.test(user.uid))
    throw new WorkflowError("A verified district account is required.", 401);
  const membership = (
    await db.collection("memberships").doc(user.uid).get()
  ).data();
  if (
    !membership ||
    membership.active !== true ||
    typeof membership.district !== "string" ||
    !/^[\w-]{1,80}$/.test(membership.district) ||
    !["coordinator", "viewer"].includes(membership.role)
  )
    throw new WorkflowError("No active district membership.", 403);
  return {
    uid: user.uid,
    session: "district-" + membership.district,
    role: membership.role as "viewer" | "coordinator",
    district: membership.district,
  };
}
