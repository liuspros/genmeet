import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminAuth, getAdminDb } from "@/lib/admin";
import { RULES } from "@/lib/attendance";
import { audit, bad, courseList, normCode, normId, safeP, superadmin } from "@/lib/server";

export const maxDuration = 60;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DAY = 86400000;

async function handle(req: NextRequest, ctx: { params: { section: string } }) {
  const admin = await superadmin(req);
  if (!admin) return bad("Super admins only.", 403);
  const db = getAdminDb();
  const key = `${req.method} ${ctx.params.section}`;
  const body = req.method === "GET" ? {} : await req.json().catch(() => ({}));
  const q = new URL(req.url).searchParams;
  const now = Date.now();
  const ok = (d: object = {}) => NextResponse.json({ ok: true, ...d });

  switch (key) {
    case "GET overview": {
      const n = async (p: Promise<{ data: () => { count: number } }>) => (await p).data().count;
      const [lecturers, students, courses, week] = await Promise.all([
        n(db.collection("users").where("role", "==", "lecturer").count().get()),
        n(db.collection("users").where("role", "==", "student").count().get()),
        n(db.collection("groups").count().get()),
        n(db.collection("meetings").where("start", ">=", now - 7 * DAY).where("start", "<=", now + 7 * DAY).count().get()),
      ]);
      return NextResponse.json({ lecturers, students, courses, classesThisWeek: week });
    }

    case "GET lecturers": {
      const [inv, users] = await Promise.all([db.collection("lecturerInvites").get(), db.collection("users").where("role", "==", "lecturer").get()]);
      const byEmail = new Map(users.docs.map((d) => [String(d.get("googleEmail") || ""), d]));
      const rows = inv.docs.map((d) => ({ email: d.id, name: d.get("name") || "", staffId: d.get("staffId") || "", department: d.get("department") || "", status: d.get("status") || "invited", courses: courseList(byEmail.get(d.id)?.data() || {}).length }));
      for (const u of users.docs) if (!inv.docs.find((d) => d.id === u.get("googleEmail"))) rows.push({ email: u.get("googleEmail") || "", name: u.get("name") || "", staffId: "", department: "", status: u.get("status") === "suspended" ? "suspended" : "active (set by settings)", courses: courseList(u.data()).length });
      return NextResponse.json({ lecturers: rows.sort((a, b) => a.email.localeCompare(b.email)) });
    }
    case "POST lecturers": {
      const rows: { name?: string; email?: string; staffId?: string; department?: string }[] = (body.lecturers || []).slice(0, 200);
      let added = 0;
      const skipped: string[] = [];
      for (const r of rows) {
        const email = String(r.email || "").trim().toLowerCase();
        if (!EMAIL.test(email)) { skipped.push(String(r.email || "(empty)")); continue; }
        const ref = db.doc(`lecturerInvites/${email}`);
        const ex = await ref.get();
        await ref.set({ email, name: String(r.name || "").trim().slice(0, 80), staffId: String(r.staffId || "").trim().slice(0, 40), department: String(r.department || "").trim().slice(0, 80), status: ex.exists ? ex.get("status") : "invited", ...(ex.exists ? {} : { createdAt: now, createdBy: admin.uid }) }, { merge: true });
        added++;
      }
      await audit(admin.uid, "admin.lecturers.add", { count: added });
      return ok({ added, skipped });
    }
    case "PATCH lecturers": {
      const email = String(body.email || "").trim().toLowerCase();
      const ref = db.doc(`lecturerInvites/${email}`);
      const inv = await ref.get();
      const uid = inv.get("uid") as string | undefined;
      const setUser = (d: object) => (uid ? db.doc(`users/${uid}`).update(d) : null);
      if (!inv.exists) return bad("Lecturer not found.", 404);
      if (body.action === "suspend") { await ref.update({ status: "suspended" }); await setUser({ status: "suspended" }); }
      else if (body.action === "activate") { await ref.update({ status: uid ? "active" : "invited" }); await setUser({ status: "active" }); }
      else if (body.action === "remove") { await ref.delete(); await setUser({ status: "suspended" }); }
      else if (body.action === "update") {
        const d = { name: String(body.name ?? inv.get("name") ?? "").slice(0, 80), staffId: String(body.staffId ?? inv.get("staffId") ?? "").slice(0, 40), department: String(body.department ?? inv.get("department") ?? "").slice(0, 80) };
        await ref.update(d);
        if (d.name) await setUser({ name: d.name });
      } else return bad("Unknown action.");
      await audit(admin.uid, `admin.lecturer.${body.action}`, { email });
      return ok();
    }

    case "GET courses": {
      const gs = await db.collection("groups").get();
      const rows = [];
      for (let i = 0; i < gs.docs.length; i += 20) {
        rows.push(...(await Promise.all(gs.docs.slice(i, i + 20).map(async (d) => ({
          code: d.id, title: d.get("name") || d.id, owner: d.get("ownerName") || "", archived: !!d.get("archived"),
          students: (await db.collection(`rosters/${d.id}/students`).count().get()).data().count,
        })))));
      }
      return NextResponse.json({ courses: rows.sort((a, b) => a.code.localeCompare(b.code)) });
    }
    case "PATCH courses": {
      const code = normCode(body.code);
      const ref = db.doc(`groups/${code}`);
      const g = await ref.get();
      if (!g.exists) return bad("Course not found.", 404);
      if (body.action === "archive") await ref.update({ archived: true });
      else if (body.action === "restore") await ref.update({ archived: false });
      else if (body.action === "reassign") {
        const email = String(body.ownerEmail || "").trim().toLowerCase();
        const found = await db.collection("users").where("googleEmail", "==", email).where("role", "==", "lecturer").limit(1).get();
        if (found.empty) return bad("That Gmail is not an active lecturer yet. They must sign in once first.");
        const next = found.docs[0];
        const prev = g.get("ownerUid") as string | undefined;
        if (prev && prev !== next.id) { const p = await db.doc(`users/${prev}`).get(); if (p.exists) await p.ref.update({ courses: courseList(p.data()!).filter((c) => c !== code) }); }
        await next.ref.update({ courses: Array.from(new Set([...courseList(next.data()), code])) });
        await ref.update({ ownerUid: next.id, ownerName: next.get("name") || email });
      } else return bad("Unknown action.");
      await audit(admin.uid, `admin.course.${body.action}`, { code });
      return ok();
    }

    case "GET students": {
      const term = String(q.get("q") || "").trim();
      if (term.length < 2) return NextResponse.json({ students: [] });
      const col = db.collection("users");
      const snap = term.includes("@")
        ? await col.where("googleEmail", "==", term.toLowerCase()).limit(20).get()
        : await col.where("studentId", ">=", normId(term)).where("studentId", "<=", normId(term) + "\uf8ff").limit(30).get();
      return NextResponse.json({ students: snap.docs.map((d) => ({ uid: d.id, studentId: d.get("studentId") || "", name: d.get("name") || "", googleEmail: d.get("googleEmail") || "", courses: courseList(d.data()), status: d.get("status") || "active", role: d.get("role") })) });
    }
    case "PATCH students": {
      const uid = String(body.uid || "");
      if (!/^[A-Za-z0-9]{10,40}$/.test(uid)) return bad("Bad user id.");
      const ref = db.doc(`users/${uid}`);
      if (!(await ref.get()).exists) return bad("User not found.", 404);
      if (body.action === "resetGoogle") { await getAdminAuth().updateUser(uid, { providersToUnlink: ["google.com"] }); await ref.update({ googleEmail: FieldValue.delete() }); }
      else if (body.action === "resetPassword") {
        if (String(body.password || "").length < 6) return bad("Password must be at least 6 characters.");
        await getAdminAuth().updateUser(uid, { password: String(body.password) });
      } else if (body.action === "suspend") await ref.update({ status: "suspended" });
      else if (body.action === "activate") await ref.update({ status: "active" });
      else return bad("Unknown action.");
      await audit(admin.uid, `admin.student.${body.action}`, { uid });
      return ok();
    }

    case "POST import": {
      const rows: { id?: string; name?: string; course?: string }[] = (body.rows || []).slice(0, 1000);
      const known = new Map<string, boolean>();
      const skipped: string[] = [];
      let n = 0, batch = db.batch(), inBatch = 0;
      for (const r of rows) {
        const course = normCode(r.course), id = normId(r.id);
        if (!id || !course) { skipped.push(`${r.id || "?"} (missing ID or course)`); continue; }
        if (!known.has(course)) known.set(course, (await db.doc(`groups/${course}`).get()).exists);
        if (!known.get(course)) { skipped.push(`${r.id} (course ${course} does not exist)`); continue; }
        batch.set(db.doc(`rosters/${course}/students/${id}`), { name: String(r.name || "").trim() }, { merge: true });
        n++;
        if (++inBatch === 400) { await batch.commit(); batch = db.batch(); inBatch = 0; }
      }
      if (inBatch) await batch.commit();
      await audit(admin.uid, "admin.import", { added: n });
      return ok({ added: n, skipped });
    }

    case "GET settings": {
      const s = await db.doc("settings/school").get();
      return NextResponse.json({ attendance: { ...RULES, ...(s.get("attendance") || {}) } });
    }
    case "PUT settings": {
      const a = body.attendance || {};
      const num = (v: unknown, lo: number, hi: number, d: number) => { const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
      const attendance = { lateAfterMin: num(a.lateAfterMin, 1, 60, RULES.lateAfterMin), partialBelow: num(a.partialBelow, 0.1, 0.95, RULES.partialBelow), absentBelowMin: num(a.absentBelowMin, 1, 30, RULES.absentBelowMin) };
      await db.doc("settings/school").set({ attendance }, { merge: true });
      await audit(admin.uid, "admin.settings", attendance);
      return ok({ attendance });
    }

    case "GET audit": {
      const s = await db.collection("audit").orderBy("at", "desc").limit(60).get();
      return NextResponse.json({ events: s.docs.map((d) => d.data()) });
    }
  }
  return bad("Unknown request.", 404);
}

export const GET = safeP(handle);
export const POST = safeP(handle);
export const PATCH = safeP(handle);
export const PUT = safeP(handle);
