import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { bad, deny, lecturer, normCode, safe } from "@/lib/server";
import { notifyClass } from "@/lib/notify";
import { liveConfigured, recordingConfigured } from "@/lib/live";

// Lecturer taps "Start class now": the class is created already live and every student's phone rings.
export const POST = safe(async (req) => {
  const l = await lecturer(req);
  if (!l) return deny();
  if (!liveConfigured()) return bad("Live classes are not set up on the server yet (LIVEKIT_* variables).", 503);
  const b = await req.json();
  const course = normCode(b.course);
  if (!l.courses.includes(course)) return bad("Choose one of your courses.");
  const title = String(b.title || "").trim() || course;
  if (title.length > 120) return bad("The title must be 1 to 120 characters.");

  const db = getAdminDb();
  const now = Date.now();
  const ref = db.collection("meetings").doc(); // this id is also the LiveKit room name
  await ref.set({
    classCode: course, title, start: now, end: now + 3 * 3600000, // the lecturer ends it sooner with End class
    link: "", provider: "live", mode: "live", external: false, access: null, spaceName: "", record: !!b.record && recordingConfigured(),
    status: "scheduled", hostUid: l.uid, host: "", lecturerName: l.me.name, createdAt: now,
    // The minute-by-minute alert job must not alert a second time for this class.
    startedPush: now, remindedAt: now, liveAt: now, rungAt: b.ring === false ? 0 : now,
  });
  await db.collection("audit").add({ type: "live.start", uid: l.uid, course, id: ref.id, at: now });
  const ring = b.ring !== false;
  const rung = !ring ? 0 : await notifyClass(course, {
    title: `${l.me.name || "Your lecturer"} is live`, body: title, url: "/", tag: `start-${ref.id}`, skipUid: l.uid,
    extra: { kind: "class-start", link: "", course, meetingId: ref.id, mode: "live" },
  }).catch((e) => { console.error(e); return 0; });
  return NextResponse.json({ ok: true, meetingId: ref.id, rung, note: b.record && !recordingConfigured() ? "Recording is not set up on the server yet, so this class will not be recorded." : "" });
});
