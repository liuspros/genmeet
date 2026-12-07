import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { authed, bad, courseList, safe } from "@/lib/server";
import { liveConfigured, LiveRole, roomToken } from "@/lib/live";

// Gives the caller a room token. Only the lecturer who started the class may publish video and audio.
// body.role = "camera" is the lecturer's phone joining as a second camera.
export const POST = safe(async (req) => {
  const u = await authed(req);
  if (!u) return bad("Please sign in again.", 401);
  if (!liveConfigured()) return bad("Live classes are not set up on the server yet.", 503);
  const { meetingId, role: asked } = await req.json();
  if (!/^[A-Za-z0-9]{10,40}$/.test(String(meetingId))) return bad("Bad class id.");
  const db = getAdminDb();
  const [mSnap, uSnap] = await Promise.all([db.doc(`meetings/${meetingId}`).get(), db.doc(`users/${u.uid}`).get()]);
  const m = mSnap.data(), me = uSnap.data();
  if (!m || m.mode !== "live" || !me || me.status === "suspended") return bad("Class not found.", 404);
  if (m.status === "cancelled" || m.status === "ended" || Date.now() > Number(m.end)) return bad("This class has ended.", 410);
  const isHost = m.hostUid === u.uid;
  if (!isHost && !courseList(me).includes(m.classCode)) return bad("You are not in this course.", 403);
  if (!isHost && Array.isArray(m.removed) && m.removed.includes(u.uid)) return bad("The lecturer removed you from this class.", 403);
  if (!isHost && m.locked) {
    // A locked class lets back in only the people who were already in it, so a dropped connection is not punished.
    const was = await db.doc(`liveAttendance/${meetingId}__${u.uid}`).get();
    if (!was.exists) return bad("This class is locked by the lecturer.", 423);
  }
  const role: LiveRole = isHost ? (asked === "camera" ? "camera" : "host") : "student";
  const t = await roomToken({ room: String(meetingId), uid: u.uid, name: String(me.name || "User"), role });
  return NextResponse.json({ ...t, role, hostUid: String(m.hostUid), title: String(m.title || ""), record: !!m.record, hostName: String(m.lecturerName || "Lecturer"), locked: !!m.locked, quality: m.quality === "hd" ? "hd" : "std", resumed: !!m.rungAt, startedAt: Number(m.liveAt || m.start) });
});
