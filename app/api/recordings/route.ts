import { NextRequest, NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/admin";
import { bad, deny, lecturer, safe } from "@/lib/server";
import { gget, listRecords, tokenEmail } from "@/lib/google";
import { notifyClass } from "@/lib/notify";

export const maxDuration = 60;
type L = NonNullable<Awaited<ReturnType<typeof lecturer>>>;
type Item = { url: string; start?: string; end?: string };

async function meetingOf(l: L, id: unknown) {
  if (!/^[A-Za-z0-9]{10,40}$/.test(String(id))) return null;
  const snap = await getAdminDb().doc(`meetings/${id}`).get();
  return snap.exists && l.courses.includes(snap.get("classCode")) ? snap : null;
}

// What was found last time, and whether it is shared with the class.
export const GET = safe(async (req: NextRequest) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const id = new URL(req.url).searchParams.get("meetingId");
  const m = await meetingOf(l, id);
  if (!m) return bad("Class not found.", 404);
  const a = await getAdminDb().doc(`meetingArtifacts/${id}`).get();
  return NextResponse.json({ fetched: a.exists, recordings: a.get("recordings") || [], transcripts: a.get("transcripts") || [], fetchedAt: a.get("fetchedAt") || null, shared: !!m.get("sharedArtifacts"), recorded: !!m.get("record") });
});

// Look in Meet for recordings and transcripts of this class. They are saved in the lecturer's own Google Drive.
export const POST = safe(async (req: NextRequest) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const b = await req.json();
  const m = await meetingOf(l, b.meetingId);
  if (!m) return bad("Class not found.", 404);
  if (m.get("provider") && m.get("provider") !== "meet") return bad("Recordings are only available for Google Meet classes.");
  const token = String(b.googleToken || "");
  if (!token) return bad("Google sign-in is required.");
  if ((await tokenEmail(token)) !== String(l.me.googleEmail || "").toLowerCase()) return bad("Sign in with the Google account linked to your profile.", 403);

  let recs: { name: string }[] = [];
  try { recs = await listRecords({ spaceName: m.get("spaceName"), link: m.get("link") }, token, Number(m.get("start")), Number(m.get("end"))); }
  catch (e) {
    if (/ 40[34]:/.test(e instanceof Error ? e.message : "")) return bad("Google would not share this class's files. Allow Meet access again and retry.", 403);
    throw e;
  }
  const recordings: Item[] = [], transcripts: Item[] = [];
  for (const r of recs) {
    const rs = await gget(`https://meet.googleapis.com/v2/${r.name}/recordings`, token).catch(() => ({}));
    for (const x of rs.recordings || []) {
      const url = x.driveDestination?.exportUri || (x.driveDestination?.file ? `https://drive.google.com/file/d/${String(x.driveDestination.file).replace("files/", "")}/view` : "");
      if (url) recordings.push({ url, start: x.startTime, end: x.endTime });
    }
    const ts = await gget(`https://meet.googleapis.com/v2/${r.name}/transcripts`, token).catch(() => ({}));
    for (const x of ts.transcripts || []) {
      const url = x.docsDestination?.exportUri || (x.docsDestination?.document ? `https://docs.google.com/document/d/${String(x.docsDestination.document).replace("documents/", "")}/edit` : "");
      if (url) transcripts.push({ url, start: x.startTime, end: x.endTime });
    }
  }
  await getAdminDb().doc(`meetingArtifacts/${b.meetingId}`).set({ recordings, transcripts, fetchedAt: Date.now(), by: l.uid });
  return NextResponse.json({ recordings, transcripts, conferences: recs.length });
});

// Share the found files with the class (students see a Recording button), or stop sharing.
// Students also need permission on the Drive files; the lecturer sets that in Drive.
export const PATCH = safe(async (req: NextRequest) => {
  const l = await lecturer(req);
  if (!l) return deny();
  const b = await req.json();
  const m = await meetingOf(l, b.meetingId);
  if (!m) return bad("Class not found.", 404);
  if (b.share) {
    const a = await getAdminDb().doc(`meetingArtifacts/${b.meetingId}`).get();
    if (!a.exists || !(a.get("recordings")?.length || a.get("transcripts")?.length)) return bad("Nothing to share yet. Check Meet for recordings first.");
    await m.ref.update({ sharedArtifacts: { recordings: a.get("recordings") || [], transcripts: a.get("transcripts") || [], sharedAt: Date.now() } });
    await notifyClass(String(m.get("classCode")), { title: "Recording shared", body: String(m.get("title")), url: "/", tag: `rec-${m.id}`, skipUid: l.uid }).catch((e) => console.error(e));
  } else {
    await m.ref.update({ sharedArtifacts: FieldValue.delete() });
  }
  return NextResponse.json({ ok: true });
});
