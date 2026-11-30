import { NextRequest, NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "./admin";

export { normId } from "./id";
export const normCode = (s: unknown) => String(s ?? "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
export const courseList = (me: { courses?: string[]; classCode?: string }): string[] => me.courses ?? (me.classCode ? [me.classCode] : []);

export async function authed(req: NextRequest) {
  const t = req.headers.get("authorization")?.replace("Bearer ", "");
  return t ? await getAdminAuth().verifyIdToken(t).catch(() => null) : null;
}

// The signed-in lecturer with their courses, or null.
export async function lecturer(req: NextRequest) {
  const u = await authed(req);
  if (!u) return null;
  const me = (await getAdminDb().doc(`users/${u.uid}`).get()).data();
  if (!me || me.role !== "lecturer" || me.status === "suspended") return null;
  return { uid: u.uid, courses: courseList(me), me };
}
export const deny = () => NextResponse.json({ error: "Lecturers only." }, { status: 403 });
export const bad = (error: string, status = 400) => NextResponse.json({ error }, { status });

// Wraps a route so a crash returns readable JSON instead of an empty 500.
export const safe = (fn: (req: NextRequest) => Promise<NextResponse>) => async (req: NextRequest) => {
  try { return await fn(req); }
  catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server problem: " + (e instanceof Error ? e.message : "unknown error") }, { status: 500 });
  }
};

// A super admin, or null.
export async function superadmin(req: NextRequest) {
  const u = await authed(req);
  if (!u) return null;
  const me = (await getAdminDb().doc(`users/${u.uid}`).get()).data();
  return me && me.role === "superadmin" && me.status !== "suspended" ? { uid: u.uid, me } : null;
}

export async function audit(uid: string, type: string, detail: Record<string, unknown> = {}) {
  await getAdminDb().collection("audit").add({ type, uid, ...detail, at: Date.now() });
}

// Same as safe, for routes with a [section] folder.
type Ctx = { params: { section: string } };
export const safeP = (fn: (req: NextRequest, ctx: Ctx) => Promise<NextResponse>) => async (req: NextRequest, ctx: Ctx) => {
  try { return await fn(req, ctx); }
  catch (e) {
    console.error(e);
    return NextResponse.json({ error: "Server problem: " + (e instanceof Error ? e.message : "unknown error") }, { status: 500 });
  }
};
