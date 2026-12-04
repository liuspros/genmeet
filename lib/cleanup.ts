import type { Firestore, DocumentData } from "firebase-admin/firestore";

// Old live-class material is deleted so storage never grows forever.
//   slide pictures: 7 days after the class ended (they are the biggest, about 5 MB per PDF)
//   whiteboards:    14 days
//   polls and votes: 60 days
// Attendance records are kept. Change the days with SLIDES_KEEP_DAYS, BOARD_KEEP_DAYS and POLL_KEEP_DAYS.
const DAY = 86400000;
const days = (name: string, d: number) => { const n = Number(process.env[name]); return (Number.isFinite(n) && n > 0 ? n : d) * DAY; };

type Budget = { left: number };

async function deleteWhere(db: Firestore, col: string, field: string, value: string, b: Budget) {
  let n = 0;
  while (b.left > 0) {
    const snap = await db.collection(col).where(field, "==", value).limit(Math.min(200, b.left)).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    n += snap.size; b.left -= snap.size;
    if (snap.size < 200) break;
  }
  return n;
}

// Walks the finished live classes in order of end time, remembering where it stopped.
async function pass(db: Firestore, key: string, ageMs: number, cursors: Record<string, number>, one: (id: string, m: DocumentData) => Promise<number>, b: Budget) {
  const cutoff = Date.now() - ageMs;
  const snap = await db.collection("meetings").where("end", ">", cursors[key] || 0).where("end", "<", cutoff).orderBy("end").limit(40).get();
  let removed = 0;
  for (const d of snap.docs) {
    if (b.left <= 0) return { removed, more: true };
    if (d.get("mode") === "live") removed += await one(d.id, d.data());
    cursors[key] = Number(d.get("end"));
    b.left -= 1;
  }
  return { removed, more: snap.size === 40 };
}

// Runs at most once a day (the minute-by-minute alert job calls it). Does a bounded amount of work each time
// and carries on the next minute if there is a backlog.
export async function maybeCleanup(db: Firestore) {
  const ref = db.doc("settings/cleanup");
  const now = Date.now();
  const mine = await db.runTransaction(async (t) => {
    const s = await t.get(ref);
    if (now - Number(s.get("lastRun") || 0) < 20 * 3600000 || now - Number(s.get("startedAt") || 0) < 5 * 60000) return null;
    t.set(ref, { startedAt: now }, { merge: true });
    return (s.get("cursors") as Record<string, number> | undefined) || {};
  });
  if (!mine) return null;
  const cursors = { ...mine };
  const b: Budget = { left: 1500 };
  const slides = await pass(db, "slides", days("SLIDES_KEEP_DAYS", 7), cursors, (id) => deleteWhere(db, "liveSlides", "meetingId", id, b), b);
  const boards = await pass(db, "boards", days("BOARD_KEEP_DAYS", 14), cursors, async (id) => {
    const r = db.doc(`liveBoards/${id}`);
    if (!(await r.get()).exists) return 0;
    await r.delete(); b.left -= 1; return 1;
  }, b);
  const polls = await pass(db, "polls", days("POLL_KEEP_DAYS", 60), cursors, async (id) => {
    let n = 0;
    const ps = await db.collection("livePolls").where("meetingId", "==", id).get();
    for (const p of ps.docs) { n += await deleteWhere(db, "livePollVotes", "pollId", p.id, b); await p.ref.delete(); n++; b.left -= 1; }
    return n;
  }, b);
  const more = slides.more || boards.more || polls.more || b.left <= 0;
  // With a backlog, lastRun stays old so the next minute continues. Otherwise wait about a day.
  await ref.set({ cursors, lastRun: more ? 0 : now, startedAt: 0, last: { at: now, slides: slides.removed, boards: boards.removed, polls: polls.removed } }, { merge: true });
  return { slides: slides.removed, boards: boards.removed, polls: polls.removed, more };
}
