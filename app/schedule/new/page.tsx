"use client";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { useUser } from "@/lib/useUser";
import { MeetIcon } from "@/components/Logos";

// The Google token is reused for 50 minutes so lecturers are not asked to sign in for every class.
async function googleToken() {
  try { const c = JSON.parse(sessionStorage.getItem("gm-gtoken") || "null"); if (c && c.exp > Date.now()) return c.token as string; } catch {}
  const p = new GoogleAuthProvider();
  p.addScope("https://www.googleapis.com/auth/meetings.space.created");
  p.addScope("email");
  const r = await signInWithPopup(auth, p);
  const t = GoogleAuthProvider.credentialFromResult(r)?.accessToken;
  if (t) try { sessionStorage.setItem("gm-gtoken", JSON.stringify({ token: t, exp: Date.now() + 50 * 60000 })); } catch {}
  return t;
}

export default function NewClass() {
  const router = useRouter();
  const { user, profile, loading } = useUser();
  const [course, setCourse] = useState("");
  const [title, setTitle] = useState("");
  const [when, setWhen] = useState("");
  const [mins, setMins] = useState("60");
  const [access, setAccess] = useState("OPEN");
  const [mode, setMode] = useState("NEW");
  const [record, setRecord] = useState(false);
  const [link, setLink] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const courses = profile?.courses ?? [];

  useEffect(() => { if (!loading && (!user || !profile)) router.replace("/login"); }, [loading, user, profile, router]);
  useEffect(() => { if (!course && courses[0]) setCourse(courses[0]); }, [course, courses]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const token = mode === "OWN" ? undefined : await googleToken();
      const res = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser?.getIdToken()}` },
        body: JSON.stringify({ course, title, start: new Date(when).getTime(), minutes: Number(mins), access, googleToken: token, link: mode === "OWN" ? link : undefined, record: mode === "NEW" ? record : false }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error);
      if (d.note) window.alert(d.note);
      router.replace("/");
    } catch (x) { setErr(x instanceof Error ? x.message : "Something went wrong."); }
    setBusy(false);
  }
  if (!profile) return null;
  if (profile.role !== "lecturer") return <main className="screen narrow"><header className="hero"><h1>Create meeting</h1><p>Only lecturers can create meetings.</p></header></main>;

  return (
    <form className="screen narrow" onSubmit={submit}>
      <header className="hero"><h1>Create meeting</h1><p>The Meet link is created on your linked Google account.</p></header>
      <label><span className="label">Course</span>
        <select className="field" required value={course} onChange={(e) => setCourse(e.target.value)}>{courses.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
      <label><span className="label">Title</span><input className="field" required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Week 6 · Meiosis" /></label>
      <label><span className="label">Start</span><input className="field" required type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} /></label>
      <label><span className="label">Duration</span>
        <select className="field" value={mins} onChange={(e) => setMins(e.target.value)}>
          <option value="30">30 min</option><option value="45">45 min</option><option value="60">60 min</option><option value="90">90 min</option><option value="120">120 min</option>
        </select></label>
      <label><span className="label">Meeting link</span>
        <select className="field" value={mode} onChange={(e) => setMode(e.target.value)}><option value="NEW">Create a new Google Meet link</option><option value="OWN">I already have a link</option></select></label>
      {mode === "OWN" && <label><span className="label">Paste the link (Google Meet, Zoom or Teams)</span><input className="field" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://meet.google.com/abc-defg-hij" autoComplete="off" /></label>}
      {mode === "NEW" && <label><span className="label">Who can join</span><select className="field" value={access} onChange={(e) => setAccess(e.target.value)}><option value="OPEN">Anyone with the link joins directly</option><option value="TRUSTED">I admit students from a lobby</option></select></label>}
      {mode === "NEW" && access === "OPEN" && <div className="note">Anyone who has the link can enter. Share it only inside your class.</div>}
      {mode === "NEW" && <label className="note" style={{ display: "flex", gap: 10, alignItems: "center" }}><input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} />Record and transcribe this class (needs a Google account that supports it)</label>}
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn blue meet" disabled={busy || !course || (mode === "OWN" && !link.trim())}><span className="chipicon"><MeetIcon /></span>{busy ? "Creating…" : "Create meeting"}</button>
    </form>
  );
}
