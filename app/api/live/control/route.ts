import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/admin";
import { bad, deny, lecturer, safe } from "@/lib/server";
import { allowSpeak, kick, stopSpeak } from "@/lib/live";

// Lecturer class controls: lock or unlock the class, let a student speak, mute or remove a student.
export const POST = safe(async (req) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const { meetingId, action, identity } = await req.json();
  if (!/^[A-Za-z0-9]{10,40}$/.test(String(meetingId))) return bad("Bad class id.");
  const ref = getAdminDb().doc(`meetings/${meetingId}`);
  const m = (await ref.get()).data();
  if (!m || m.mode !== "live" || m.hostUid !== l.uid) return bad("Only the lecturer who started this class can do that.", 403);
  if (m.status === "ended") return bad("This class has ended.", 410);
  const room = String(meetingId);
  if (action === "lock" || action === "unlock") { await ref.update({ locked: action === "lock" }); return NextResponse.json({ ok: true, locked: action === "lock" }); }
  const who = String(identity || "");
  if (!/^[A-Za-z0-9_-]{6,128}$/.test(who) || who === l.uid || who.endsWith("-cam")) return bad("Pick a student.");
  if (action === "speak") await allowSpeak(room, who);
  else if (action === "mute") await stopSpeak(room, who);
  else if (action === "remove") { await ref.update({ removed: FieldValue.arrayUnion(who) }); await kick(room, who).catch(() => {}); }
  else if (action === "allow") await ref.update({ removed: FieldValue.arrayRemove(who) });
  else return bad("Unknown action.");
  return NextResponse.json({ ok: true });
});
