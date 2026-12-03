import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { bad, deny, lecturer, safe } from "@/lib/server";
import { closeRoom } from "@/lib/live";

// Lecturer taps End class: mark it ended and close the room for everyone.
export const POST = safe(async (req) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const { meetingId } = await req.json();
  if (!/^[A-Za-z0-9]{10,40}$/.test(String(meetingId))) return bad("Bad class id.");
  const ref = getAdminDb().doc(`meetings/${meetingId}`);
  const snap = await ref.get();
  if (!snap.exists || snap.get("hostUid") !== l.uid) return bad("Only the lecturer who started this class can end it.", 403);
  await ref.update({ status: "ended", end: Date.now() });
  await closeRoom(String(meetingId));
  return NextResponse.json({ ok: true });
});
