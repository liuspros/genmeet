"use client";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useUser } from "@/lib/useUser";
import { api } from "@/lib/flow";

// One screen, one tap: pick the course, start the class. Students' phones ring and they join directly.
export default function StartClass() {
  const router = useRouter();
  const { user, profile, loading } = useUser();
  const [course, setCourse] = useState("");
  const [title, setTitle] = useState("");
  const [record, setRecord] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const courses = profile?.courses ?? [];

  useEffect(() => { if (!loading && (!user || !profile)) router.replace("/login"); }, [loading, user, profile, router]);
  useEffect(() => { if (!course && courses[0]) setCourse(courses[0]); }, [course, courses]);

  async function submit(e: FormEvent) {
    e.preventDefault(); setBusy(true); setErr("");
    try {
      const d = await api("/api/live/start", user, { course, title, record, ring: false });
      if (d.note) window.alert(d.note);
      router.replace(`/live/${d.meetingId}`);
    } catch (x) { setErr(x instanceof Error ? x.message : "Something went wrong."); setBusy(false); }
  }
  if (!profile) return null;
  if (profile.role !== "lecturer") return <main className="screen narrow"><header className="hero"><h1>Start class now</h1><p>Only lecturers can start a class.</p></header></main>;

  return (
    <form className="screen narrow" onSubmit={submit}>
      <header className="hero"><h1>Start class now</h1><p>Students’ phones ring and they join straight into your class. You can use this computer’s webcam, your phone as the camera, and share your screen.</p></header>
      <label><span className="label">Course</span>
        <select className="field" required value={course} onChange={(e) => setCourse(e.target.value)}>{courses.map((c) => <option key={c} value={c}>{c}</option>)}</select></label>
      <label><span className="label">Title (optional)</span><input className="field" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Week 6 · Meiosis" /></label>
      <label className="note" style={{ display: "flex", gap: 10, alignItems: "center" }}><input type="checkbox" checked={record} onChange={(e) => setRecord(e.target.checked)} />Record this class and share the recording with students afterwards</label>
      {err && <div className="err" role="alert">{err}</div>}
      <button className="btn blue" disabled={busy || !course}>{busy ? "Starting…" : "Start class now"}</button>
    </form>
  );
}
