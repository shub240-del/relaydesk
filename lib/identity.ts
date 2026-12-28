import { generateKeyPairSync, sign, verify, type KeyObject } from "node:crypto";
import type { AgentProfile } from "./contracts";
import { operationalProfiles } from "./demo-data";

interface Identity {
  publicKey: KeyObject;
  privateKey: KeyObject;
}

type SignedFields = readonly string[];
type Capability = keyof typeof capabilityPermissions;

const coordinatorId = "attendance-coordinator";
const identityFixtureId = "unverified-candidate";
const testReviewerIds = [
  "fixture-reviewer-a",
  "fixture-reviewer-b",
  "fixture-reviewer-c",
];
const capabilityPermissions = {
  "attendance.read": {
    use: "Read synthetic attendance records",
    request: null,
  },
  "evidence.verify": {
    use: "Validate source and attendance counts",
    request: "Request evidence verification",
  },
  "outreach.draft": {
    use: "Read verified attendance facts",
    request: "Request a family draft",
  },
} as const;

const operationalDirectory = new Map(
  operationalProfiles.map((profile) => [profile.id, profile]),
);
// The demo provisioner generates managed identities in this server process.
// Test keys can exercise signature verification, but lack live workflow permissions.
const registry = new Map<string, Identity>(
  [
    ...operationalDirectory.keys(),
    coordinatorId,
    identityFixtureId,
    ...testReviewerIds,
  ].map((id) => [id, generateKeyPairSync("ed25519")]),
);

function signedBytes(fields: SignedFields): Buffer {
  return Buffer.from(JSON.stringify(["relaydesk.v1", ...fields]), "utf8");
}

export function verifyIdentity(
  actorId: string,
  fields: SignedFields,
  signature: Buffer,
): boolean {
  const registered = registry.get(actorId);
  if (!registered) return false;
  return verify(
    null,
    signedBytes([actorId, ...fields]),
    registered.publicKey,
    signature,
  );
}

function signFields(actorId: string, fields: SignedFields): Buffer {
  const registered = registry.get(actorId);
  if (!registered) throw new Error("Agent identity is not registered");
  return sign(null, signedBytes([actorId, ...fields]), registered.privateKey);
}

export function findPartner(
  profiles: AgentProfile[],
  capability: Capability,
  runId: string,
  requesterId: string,
  excludedAgentId?: string,
): { selected: AgentProfile; reason: string } | null {
  const required = capabilityPermissions[capability];
  const requester = operationalDirectory.get(requesterId);
  const mayRequest = required.request
    ? requester?.permissions.includes(required.request)
    : requesterId === coordinatorId;
  if (!mayRequest)
    throw new Error("This requester cannot access the capability");

  const fields = ["discovery", runId, requesterId, capability];
  if (
    !verifyIdentity(requesterId, fields, signFields(requesterId, fields)) ||
    (required.request &&
      !profiles.some(
        (p) =>
          p.id === requesterId &&
          p.verified &&
          p.permissions.includes(required.request),
      ))
  )
    return null;
  const matching = profiles.filter(
    (profile) =>
      profile.capability === capability && profile.id !== excludedAgentId,
  );
  const eligible = matching
    .filter((profile) => {
      const registration = operationalDirectory.get(profile.id);
      return (
        profile.verified &&
        registration?.capability === capability &&
        registration.permissions.includes(required.use) &&
        profile.permissions.includes(required.use) &&
        verifyIdentity(profile.id, fields, signFields(profile.id, fields))
      );
    })
    .sort((a, b) => b.reputation - a.reputation || a.id.localeCompare(b.id));

  const [selected, next] = eligible;
  if (!selected) return null;
  const ranked = next
    ? ` Ranked ahead of ${next.name} (${next.reputation} trust).`
    : "";
  const excluded = matching.length - eligible.length;
  const exclusion = excluded
    ? ` Excluded ${excluded} candidate${excluded === 1 ? "" : "s"} without matching registration and scope.`
    : "";

  return {
    selected,
    reason: `${selected.name} (${selected.reputation} trust) matched ${capability}, passed signature verification and had the required permission.${ranked}${exclusion}`,
  };
}

export function discover(
  profiles: AgentProfile[],
  capability: Capability,
  runId: string,
  requesterId: string,
) {
  const partner = findPartner(profiles, capability, runId, requesterId);
  if (!partner)
    throw new Error("No registered agent can fulfil this capability");
  return partner;
}

export function validateImpersonationFixture(): boolean {
  const fields = [
    "discovery",
    "fixture",
    "attendance-intake",
    "evidence.verify",
  ];
  const candidateProof = signFields(identityFixtureId, fields);
  return !verifyIdentity("evidence-review", fields, candidateProof);
}

export interface ReviewClaim {
  workId: string;
  agentId: string;
  reviewerId: string;
}

export interface SignedReview extends ReviewClaim {
  signature: Buffer;
}

function reviewFields({ workId, agentId }: ReviewClaim): string[] {
  return ["work-review", workId, agentId];
}

export function signReview(claim: ReviewClaim): SignedReview {
  return {
    ...claim,
    signature: signFields(claim.reviewerId, reviewFields(claim)),
  };
}

export function reviewAccepted(
  review: SignedReview,
  completed: ReviewClaim[],
): boolean {
  if (review.agentId === review.reviewerId) return false;
  const completedWork = completed.some(
    (claim) =>
      claim.workId === review.workId &&
      claim.agentId === review.agentId &&
      claim.reviewerId === review.reviewerId,
  );
  const canReview =
    review.reviewerId === coordinatorId ||
    operationalDirectory.has(review.reviewerId);
  return (
    completedWork &&
    canReview &&
    verifyIdentity(review.reviewerId, reviewFields(review), review.signature)
  );
}

export function validateFabricatedReviewFixture(agentId: string): boolean {
  return testReviewerIds.every((reviewerId) => {
    const review = signReview({
      agentId,
      reviewerId,
      workId: "unsupported-fixture-receipt",
    });
    // These test reviewers can sign as themselves. Identity alone does not prove completed work.
    return (
      verifyIdentity(reviewerId, reviewFields(review), review.signature) &&
      !reviewAccepted(review, [])
    );
  });
}

export { coordinatorId };
