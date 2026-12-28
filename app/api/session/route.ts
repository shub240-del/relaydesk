import { NextRequest, NextResponse } from "next/server";
import { staff, staffCookie, database } from "@/lib/auth";
import { WorkflowError } from "@/lib/workflow";
export async function POST(req: NextRequest) {
  if (
    req.headers.get("sec-fetch-site") !== "same-origin" ||
    req.headers.get("content-type") !== "application/json"
  )
    return new Response(null, { status: 403 });
  try {
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw new WorkflowError("Invalid sign-in request.", 400);
    const { email, password, logout } = body;
    const result = NextResponse.json({ ok: true });
    if (logout === true) {
      result.cookies.delete(staffCookie);
      return result;
    }
    database();
    const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
    const key = process.env.FIREBASE_WEB_API_KEY;
    if (!emulator && !key)
      throw new WorkflowError(
        "District sign-in is awaiting Firebase configuration.",
        503,
      );
    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      email.length > 320 ||
      !password ||
      password.length > 4096
    )
      throw new WorkflowError("Enter your district email and password.", 400);
    const base = emulator
      ? "http://" + emulator + "/identitytoolkit.googleapis.com"
      : "https://identitytoolkit.googleapis.com";
    const res = await fetch(
      base +
        "/v1/accounts:signInWithPassword?key=" +
        encodeURIComponent(key || "demo"),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
        cache: "no-store",
        signal: AbortSignal.timeout(10000),
      },
    );
    if (res.status >= 500 || res.status === 429)
      throw new WorkflowError(
        "Sign-in temporarily unavailable. Try again later.",
        503,
      );
    if (!res.ok)
      throw new WorkflowError("Check your district email and password.", 401);
    const { idToken } = await res.json();
    await staff(idToken);
    result.cookies.set(staffCookie, idToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: !!process.env.VERCEL || req.nextUrl.protocol === "https:",
      path: "/",
      maxAge: 3500,
    });
    return result;
  } catch (e) {
    return NextResponse.json(
      {
        error: e instanceof WorkflowError ? e.message : "Sign-in unavailable.",
      },
      { status: e instanceof WorkflowError ? e.status : 503 },
    );
  }
}
