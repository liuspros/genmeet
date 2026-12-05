import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { bad, deny, lecturer, safe } from "@/lib/server";
import { notifyClass } from "@/lib/notify";

// The lecturer is ready (camera and mic checked): the class officially starts now and every student's phone rings.
export const POST = safe(async (req) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const { meetingId, quality } = await req.json();
  if (!/^[A-Za-z0-9]{10,40}$/.test(String(meetingId))) return bad("Bad class id.");
  const ref = getAdminDb().doc(`meetings/${meetingId}`);
  const m = (await ref.get()).data();
  if (!m || m.mode !== "live" || m.hostUid !== l.uid) return bad("Only the lecturer who started this class can do that.", 403);
  if (m.rungAt) return NextResponse.json({ ok: true, rung: 0 }); // already rung once
  const now = Date.now();
  await ref.update({ rungAt: now, liveAt: now, start: now, end: now + 3 * 3600000, quality: quality === "hd" ? "hd" : "std" });
  const rung = await notifyClass(String(m.classCode), {
    title: `${l.me.name || "Your lecturer"} is live`, body: String(m.title || m.classCode), url: "/", tag: `start-${meetingId}`, skipUid: l.uid,
    extra: { kind: "class-start", link: "", course: String(m.classCode), meetingId: String(meetingId), mode: "live" },
  }).catch((e) => { console.error(e); return 0; });
  return NextResponse.json({ ok: true, rung });
});
