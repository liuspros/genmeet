import { NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { bad, deny, lecturer, safe } from "@/lib/server";

// The lecturer's browser turns each PDF page into a picture and uploads it here, one page per request.
// Students then load the pictures (small, cached), which uses far less data than watching a shared screen.
export const POST = safe(async (req) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const b = await req.json();
  const meetingId = String(b.meetingId || ""), set = String(b.set || ""), n = Number(b.n), total = Number(b.total);
  if (!/^[A-Za-z0-9]{10,40}$/.test(meetingId) || !/^[a-f0-9-]{36}$/.test(set)) return bad("Bad request.");
  if (!Number.isInteger(n) || n < 1 || n > 100 || !Number.isInteger(total) || total < 1 || total > 100) return bad("Slides can have up to 100 pages.");
  const data = String(b.data || "");
  if (!data || data.length > 900_000) return bad("That page is too large. Try a smaller PDF.");
  const db = getAdminDb();
  const m = (await db.doc(`meetings/${meetingId}`).get()).data();
  if (!m || m.mode !== "live" || m.hostUid !== l.uid) return bad("Only the lecturer who started this class can do that.", 403);
  await db.doc(`liveSlides/${set}_${n}`).set({ meetingId, set, n, total, w: Number(b.w) || 0, h: Number(b.h) || 0, data: Buffer.from(data, "base64"), createdAt: Date.now() });
  return NextResponse.json({ ok: true });
});
