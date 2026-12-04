import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { authed, bad, courseList, safe } from "@/lib/server";

// Keeps a copy of the whiteboard so people who join late see what is already drawn.
// The lecturer saves it (a moment after each change). Everyone in the course can read it.
export const POST = safe(async (req) => {
  const u = await authed(req);
  if (!u) return bad("Please sign in again.", 401);
  const b = await req.json();
  const meetingId = String(b.meetingId || "");
  if (!/^[A-Za-z0-9]{10,40}$/.test(meetingId)) return bad("Bad class id.");
  const db = getAdminDb();
  const [mSnap, uSnap] = await Promise.all([db.doc(`meetings/${meetingId}`).get(), db.doc(`users/${u.uid}`).get()]);
  const m = mSnap.data(), me = uSnap.data();
  if (!m || m.mode !== "live" || !me) return bad("Class not found.", 404);
  const isHost = m.hostUid === u.uid;
  if (!isHost && !courseList(me).includes(m.classCode)) return bad("You are not in this course.", 403);

  if (b.action === "save") {
    if (!isHost) return bad("Only the lecturer can save the board.", 403);
    const json = JSON.stringify(b.board ?? null);
    if (!b.board || !Array.isArray(b.board.pages) || b.board.pages.length > 40) return bad("Bad board.");
    if (json.length > 900_000) return bad("The whiteboard is too big to keep. Clear some pages.", 413);
    await db.doc(`liveBoards/${meetingId}`).set({ meetingId, json, updatedAt: Date.now() });
    return NextResponse.json({ ok: true });
  }
  if (b.action === "get") {
    const d = (await db.doc(`liveBoards/${meetingId}`).get()).data();
    return NextResponse.json({ board: d?.json ? JSON.parse(String(d.json)) : null });
  }
  return bad("Unknown action.");
});
