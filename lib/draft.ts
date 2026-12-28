import type { AttendanceCase, Draft, Evidence } from "./contracts";

const openings = {
  direct: "We wanted to check in about attendance and see how we can help.",
  welcoming:
    "I hope your family is doing well. We’re reaching out to offer support with attendance.",
} as const;

const offers = {
  planning:
    "If it would help to make a plan together, please reply with a convenient time to talk.",
  open: "If there is anything you would like us to know or any support you need, please reply when you can.",
} as const;

type Wording = { opening: keyof typeof openings; offer: keyof typeof offers };

const responseJsonSchema = {
  type: "object",
  properties: {
    opening: { type: "string", enum: Object.keys(openings) },
    offer: { type: "string", enum: Object.keys(offers) },
  },
  required: ["opening", "offer"],
};

function isWording(value: unknown): value is Wording {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<Wording>;
  return (
    typeof candidate.opening === "string" &&
    Object.hasOwn(openings, candidate.opening) &&
    typeof candidate.offer === "string" &&
    Object.hasOwn(offers, candidate.offer)
  );
}

export function configuredDraftMode(): Draft["mode"] {
  return process.env.GEMINI_API_KEY ? "gemini" : "template";
}

async function chooseWording(
  evidence: Evidence,
  requestSignal?: AbortSignal,
): Promise<Wording | null> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const model = process.env.GEMINI_MODEL || "gemini-3.1-flash-lite";
  const timeout = AbortSignal.timeout(7000);
  const signal = requestSignal
    ? AbortSignal.any([timeout, requestSignal])
    : timeout;
  try {
    const response = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
        encodeURIComponent(model) +
        ":generateContent",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: {
            parts: [
              {
                text: "Choose supportive wording for a school attendance check-in. Direct or welcoming opening. Planning or open offer. Prefer no assumptions about causes.",
              },
            ],
          },
          contents: [
            {
              parts: [
                {
                  text: JSON.stringify({
                    daysEnrolled: evidence.daysEnrolled,
                    daysAbsent: evidence.daysAbsent,
                    daysExcused: evidence.daysExcused,
                  }),
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: "application/json",
            responseJsonSchema,
            temperature: 0.2,
            maxOutputTokens: 512,
          },
        }),
        signal,
      },
    );
    if (!response.ok) return null;

    const payload = await response.json();
    const candidate = payload.candidates?.[0]?.content?.parts
      ?.filter((part: { thought?: boolean; text?: string }) => !part.thought)
      .map((part: { text?: string }) => part.text || "")
      .join("");
    if (!candidate) return null;

    const wording: unknown = JSON.parse(candidate);
    return isWording(wording) ? wording : null;
  } catch {
    return null;
  }
}

export async function prepareDraft(
  record: AttendanceCase,
  evidence: Evidence,
  requestSignal?: AbortSignal,
): Promise<Draft> {
  const modelWording = await chooseWording(evidence, requestSignal);
  return renderDraft(record, evidence, modelWording);
}

export function renderDraft(
  record: AttendanceCase,
  evidence: Evidence,
  modelWording: Wording | null = null,
): Draft {
  const wording: Wording = modelWording ?? { opening: "direct", offer: "open" };
  const firstName = record.student.split(" ")[0];
  const evidenceLine = `Our attendance register shows ${evidence.daysAbsent} ${evidence.daysAbsent === 1 ? "absence" : "absences"} out of the last ${evidence.daysEnrolled} school ${evidence.daysEnrolled === 1 ? "day" : "days"} for ${firstName}.`;

  return {
    subject: `Attendance check-in for ${firstName}`,
    body: [
      "Hello,",
      openings[wording.opening],
      evidenceLine,
      offers[wording.offer],
      `Thank you,\n${record.school} Attendance Office`,
    ].join("\n\n"),
    mode: modelWording ? "gemini" : "template",
  };
}
