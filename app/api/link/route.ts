import { NextResponse } from "next/server";
import { getAdminAuth, getAdminDb } from "@/lib/admin";
import { authed, bad, safe } from "@/lib/server";

const list = (name: string) => (process.env[name] || "").toLowerCase().split(",").map((s) => s.trim()).filter(Boolean);

// Records the linked Gmail and creates the profile. Super admins come from SUPER_ADMIN_EMAILS,
// lecturers from the invites a super admin adds (or LECTURER_EMAILS), students from their ID sign-up.
export const POST = safe(async (req) => {
  const u = await authed(req);
  if (!u) return bad("Please sign in again.", 401);
  const db = getAdminDb();
  const ref = db.doc(`users/${u.uid}`);
  const rec = await getAdminAuth().getUser(u.uid);
  const g = rec.providerData.find((p) => p.providerId === "google.com");
  if (!g) return bad("Link your Google account first.");
  const email = (g.email || "").toLowerCase();

  if ((await ref.get()).exists) { await ref.update({ googleEmail: email }); return NextResponse.json({ ok: true }); }

  if (list("SUPER_ADMIN_EMAILS").includes(email)) {
    await ref.set({ role: "superadmin", name: g.displayName || email, googleEmail: email, courses: [] });
    return NextResponse.json({ role: "superadmin" });
  }
  const inviteRef = db.doc(`lecturerInvites/${email}`);
  const invite = await inviteRef.get();
  if (invite.exists && invite.get("status") === "suspended") return bad("This account is suspended. Contact your administrator.", 403);
  if (invite.exists || list("LECTURER_EMAILS").includes(email)) {
    await ref.set({ role: "lecturer", name: invite.get("name") || g.displayName || email, googleEmail: email, courses: [] });
    if (invite.exists) await inviteRef.update({ status: "active", uid: u.uid, activatedAt: Date.now() });
    return NextResponse.json({ role: "lecturer" });
  }
  const sid = (rec.customClaims as { studentId?: string } | undefined)?.studentId;
  if (!sid) return bad("This Gmail is not linked to an account. Sign up with your student ID first.", 403);
  await ref.set({ role: "student", name: g.displayName || sid, studentId: sid, googleEmail: email, courses: [] });
  return NextResponse.json({ role: "student" });
});
