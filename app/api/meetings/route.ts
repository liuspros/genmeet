import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { bad, deny, lecturer, normCode, safe } from "@/lib/server";
import { notifyClass } from "@/lib/notify";
import { tokenEmail } from "@/lib/google";

// Accepts a link made somewhere else: Google Meet, Zoom or Teams.
function parseLink(raw: string): { link: string; provider: "meet" | "zoom" | "teams" } | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:") return null;
  const h = u.hostname.toLowerCase();
  if (h === "meet.google.com") {
    if (!/^\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/.test(u.pathname)) return null;
    return { link: `https://meet.google.com${u.pathname}`, provider: "meet" };
  }
  if (h === "zoom.us" || h.endsWith(".zoom.us")) return { link: u.href, provider: "zoom" };
  if (h === "teams.microsoft.com" || h === "teams.live.com") return { link: u.href, provider: "teams" };
  return null;
}

// Lecturer schedules a class. Either GenMeet creates the Meet link, or the lecturer pastes one made elsewhere.
export const POST = safe(async (req) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const db = getAdminDb();
  const b = await req.json();
  const course = normCode(b.course);
  if (!l.courses.includes(course)) return bad("Choose one of your courses.");
  const title = String(b.title || "").trim();
  const start = Number(b.start);
  const minutes = Number(b.minutes);
  const access = b.access === "TRUSTED" ? "TRUSTED" : "OPEN";
  if (!title || title.length > 120) return bad("The title must be 1 to 120 characters.");
  if (!Number.isFinite(start) || start < Date.now() - 5 * 60000) return bad("Pick a start time in the future.");
  if (start > Date.now() + 365 * 86400000) return bad("That start time is too far ahead.");
  if (![30, 45, 60, 90, 120].includes(minutes)) return bad("Choose a valid duration.");

  const own = String(b.link || "").trim();
  let link = "", provider = "meet", host = "", spaceName = "", note = "";
  if (own) {
    const p = parseLink(own.slice(0, 400));
    if (!p) return bad("Paste the full meeting link, like https://meet.google.com/abc-defg-hij. Google Meet, Zoom and Teams links work.");
    link = p.link; provider = p.provider;
  } else {
    if (!b.googleToken) return bad("Google sign-in is required.");
    // The Google token must belong to the Gmail linked to this lecturer's profile.
    host = await tokenEmail(b.googleToken);
    if (!host || host !== String(l.me.googleEmail || "").toLowerCase()) return bad("Sign in with the Google account linked to your profile.", 403);
  }

  const dup = await db.collection("meetings").where("classCode", "==", course).where("start", "==", start).where("title", "==", title).limit(1).get();
  if (!dup.empty) return NextResponse.json({ ok: true, duplicate: true });

  if (!own) {
    const make = (config: Record<string, unknown>) => fetch("https://meet.googleapis.com/v2/spaces", {
      method: "POST",
      headers: { Authorization: `Bearer ${b.googleToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ config }),
    });
    const cfg: Record<string, unknown> = { accessType: access };
    if (b.record) cfg.artifactConfig = { recordingConfig: { autoRecordingGeneration: "ON" }, transcriptionConfig: { autoTranscriptionGeneration: "ON" } };
    let r = await make(cfg);
    if (!r.ok && b.record) { // this Google account may not support recording: retry plain
      r = await make({ accessType: access });
      if (r.ok) note = "Recording is not available on this Google account, so the class was created without it.";
    }
    if (!r.ok) {
      await db.collection("audit").add({ type: "meeting.create.failed", uid: l.uid, course, status: r.status, at: Date.now() });
      return bad("Google would not create the meeting. Check that the Meet API is enabled and you allowed access.", 502);
    }
    const space = await r.json();
    link = space.meetingUri;
    spaceName = String(space.name || "");
  }

  try {
    await db.collection("meetings").add({
      classCode: course, title, start, end: start + minutes * 60000, link, provider, external: !!own, access: own ? null : access,
      spaceName, record: !!b.record && !note, status: "scheduled", hostUid: l.uid, host, lecturerName: l.me.name, createdAt: Date.now(),
    });
  } catch (e) {
    await db.collection("audit").add({ type: "meeting.save.failed", uid: l.uid, course, link, at: Date.now() });
    throw e;
  }
  await db.collection("audit").add({ type: "meeting.create", uid: l.uid, course, external: !!own, at: Date.now() });
  await notifyClass(course, { title: "New class scheduled", body: title, url: "/", tag: "meeting", skipUid: l.uid }).catch((e) => console.error(e));
  return NextResponse.json({ ok: true, note });
});

// Cancel a class and tell the course.
export const PATCH = safe(async (req) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const { id } = await req.json();
  if (!/^[A-Za-z0-9]{10,40}$/.test(String(id))) return bad("Bad class id.");
  const ref = getAdminDb().doc(`meetings/${id}`);
  const snap = await ref.get();
  if (!snap.exists || !l.courses.includes(snap.get("classCode"))) return bad("Class not found.", 404);
  await ref.update({ status: "cancelled" });
  await getAdminDb().collection("audit").add({ type: "meeting.cancel", uid: l.uid, id, at: Date.now() });
  await notifyClass(snap.get("classCode"), { title: "Class cancelled", body: snap.get("title"), url: "/", tag: "meeting", skipUid: l.uid }).catch((e) => console.error(e));
  return NextResponse.json({ ok: true });
});
