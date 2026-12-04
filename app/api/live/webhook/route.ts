import { NextRequest, NextResponse } from "next/server";
import { getAdminDb } from "@/lib/admin";
import { liveConfigured, recordingUrl, startRecording, webhookReceiver } from "@/lib/live";

// LiveKit calls this when people join or leave and when recording changes.
// Set it up once: LiveKit dashboard, Settings, Webhooks, URL = https://thegenmeet.vercel.app/api/live/webhook
export async function POST(req: NextRequest) {
  if (!liveConfigured()) return NextResponse.json({ error: "Not set up." }, { status: 503 });
  let ev;
  try { ev = await webhookReceiver().receive(await req.text(), req.headers.get("authorization") || undefined); }
  catch { return NextResponse.json({ error: "Bad signature." }, { status: 401 }); }
  const db = getAdminDb();
  const room = ev.room?.name || "";
  try {
    if (ev.event === "participant_joined" || ev.event === "participant_left") {
      const uid = ev.participant?.identity || "";
      if (!room || !uid || uid.endsWith("-cam")) return NextResponse.json({ ok: true });
      const m = (await db.doc(`meetings/${room}`).get()).data();
      if (!m || m.hostUid === uid) return NextResponse.json({ ok: true }); // the lecturer is not attendance
      const ref = db.doc(`liveAttendance/${room}__${uid}`);
      const now = Date.now();
      await db.runTransaction(async (t) => {
        const iv: [number, number][] = ((await t.get(ref)).get("iv") as [number, number][] | undefined) || [];
        if (ev.event === "participant_joined") {
          if (!iv.length || iv[iv.length - 1][1] !== 0) iv.push([now, 0]); // 0 = still in the room
        } else if (iv.length && iv[iv.length - 1][1] === 0) iv[iv.length - 1][1] = now;
        t.set(ref, { meetingId: room, uid, iv: iv.map(([a, b]) => ({ a, b })) });
      });
    } else if (ev.event === "room_started") {
      const ref = db.doc(`meetings/${room}`);
      const m = (await ref.get()).data();
      if (m?.record && !m.egressId) {
        const claimed = await db.runTransaction(async (t) => { const s = await t.get(ref); if (s.get("egressId")) return false; t.update(ref, { egressId: "starting" }); return true; });
        if (claimed) await ref.update({ egressId: await startRecording(room) }).catch(async () => { await ref.update({ egressId: "" }); });
      }
    } else if (ev.event === "room_finished" && room) {
      const ref = db.doc(`meetings/${room}`);
      const m = (await ref.get()).data();
      if (m && m.mode === "live" && m.status !== "ended") await ref.update({ status: "ended", end: Date.now() });
    } else if (ev.event === "egress_ended" && ev.egressInfo?.roomName) {
      const r = ev.egressInfo.roomName;
      if (ev.egressInfo.fileResults?.length) {
        await db.doc(`meetings/${r}`).update({ "sharedArtifacts.recordings": [{ name: "Class recording", url: recordingUrl(r) }] });
      }
    }
  } catch (e) { console.error(e); }
  return NextResponse.json({ ok: true });
}
