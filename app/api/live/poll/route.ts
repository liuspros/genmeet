import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/admin";
import { authed, bad, courseList, safe } from "@/lib/server";
import { sendJson } from "@/lib/live";

type PollDoc = { meetingId: string; q: string; options: string[]; status: "open" | "closed"; counts?: Record<string, number> };
const countsOf = (p: PollDoc) => p.options.map((_, i) => Number(p.counts?.[String(i)] || 0));
const pub = (id: string, p: PollDoc, withCounts: boolean) => ({ id, q: p.q, options: p.options, status: p.status, ...(withCounts ? { counts: countsOf(p) } : {}) });

// Quick polls. The lecturer creates and closes them; each student votes once.
// Live counts go only to the lecturer. Everyone sees the results when the poll closes.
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
  const action = String(b.action);

  if (action === "create") {
    if (!isHost) return bad("Only the lecturer can start a poll.", 403);
    if (m.status === "ended") return bad("This class has ended.", 410);
    const q = String(b.q || "").trim();
    const options = (Array.isArray(b.options) ? b.options : []).map((x: unknown) => String(x).trim()).filter(Boolean);
    if (!q || q.length > 200) return bad("Write a question of up to 200 characters.");
    if (options.length < 2 || options.length > 5 || options.some((o: string) => o.length > 80)) return bad("Give 2 to 5 options of up to 80 characters each.");
    if (m.activePoll) await db.doc(`livePolls/${m.activePoll}`).update({ status: "closed" }).catch(() => {});
    const ref = db.collection("livePolls").doc();
    const doc: PollDoc = { meetingId, q, options, status: "open", counts: {} };
    await ref.set({ ...doc, createdAt: Date.now() });
    await db.doc(`meetings/${meetingId}`).update({ activePoll: ref.id });
    await sendJson(meetingId, { t: "poll", poll: pub(ref.id, doc, false) }, "poll").catch(() => {});
    return NextResponse.json({ ok: true, poll: pub(ref.id, doc, true) });
  }

  if (action === "close") {
    if (!isHost) return bad("Only the lecturer can close a poll.", 403);
    const id = String(m.activePoll || "");
    const ref = db.doc(`livePolls/${id}`);
    const p = (await ref.get()).data() as PollDoc | undefined;
    if (!id || !p) return bad("There is no poll to close.");
    await ref.update({ status: "closed" });
    const closed = { ...p, status: "closed" as const };
    await sendJson(meetingId, { t: "poll", poll: pub(id, closed, true) }, "poll").catch(() => {});
    return NextResponse.json({ ok: true, poll: pub(id, closed, true) });
  }

  if (action === "vote") {
    if (isHost) return bad("The lecturer cannot vote.");
    const id = String(b.pollId || ""), choice = Number(b.choice);
    const ref = db.doc(`livePolls/${id}`), vref = db.doc(`livePollVotes/${id}__${u.uid}`);
    const counts = await db.runTransaction(async (t) => {
      const [ps, vs] = await Promise.all([t.get(ref), t.get(vref)]);
      const p = ps.data() as PollDoc | undefined;
      if (!p || p.meetingId !== meetingId) throw new Error("NOPOLL");
      if (p.status !== "open") throw new Error("CLOSED");
      if (vs.exists) throw new Error("VOTED");
      if (!Number.isInteger(choice) || choice < 0 || choice >= p.options.length) throw new Error("CHOICE");
      t.set(vref, { pollId: id, uid: u.uid, choice, at: Date.now() });
      t.update(ref, { [`counts.${choice}`]: FieldValue.increment(1) });
      const c = countsOf(p); c[choice] += 1; return c;
    }).catch((e: Error) => e.message);
    if (typeof counts === "string") return bad({ NOPOLL: "That poll is not available.", CLOSED: "This poll is closed.", VOTED: "You already voted.", CHOICE: "Pick one of the options." }[counts] || "Could not vote.", 409);
    await sendJson(meetingId, { t: "tally", id, counts }, "poll", [String(m.hostUid)]).catch(() => {});
    return NextResponse.json({ ok: true, choice });
  }

  if (action === "get") {
    const id = String(m.activePoll || "");
    if (!id) return NextResponse.json({ poll: null });
    const p = (await db.doc(`livePolls/${id}`).get()).data() as PollDoc | undefined;
    if (!p) return NextResponse.json({ poll: null });
    const mine = isHost ? null : (await db.doc(`livePollVotes/${id}__${u.uid}`).get()).data();
    return NextResponse.json({ poll: pub(id, p, isHost || p.status === "closed"), myVote: mine ? Number(mine.choice) : null });
  }
  return bad("Unknown action.");
});
