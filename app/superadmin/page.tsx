"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { auth } from "@/lib/firebase";
import { useUser } from "@/lib/useUser";

async function call(method: string, section: string, body?: unknown, query = "") {
  const res = await fetch(`/api/admin/${section}${query}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser?.getIdToken()}` },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await res.json();
  if (!res.ok) throw new Error(d.error);
  return d;
}

const TABS = ["Overview", "Lecturers", "Courses", "Students", "Import", "Settings", "Activity"] as const;
type Tab = (typeof TABS)[number];
type Lect = { email: string; name: string; staffId: string; department: string; status: string; courses: number };
type Course = { code: string; title: string; owner: string; archived: boolean; students: number };
type Stu = { uid: string; studentId: string; name: string; googleEmail: string; courses: string[]; status: string };
const col = { gridColumn: "1/-1", display: "flex", flexDirection: "column", gap: 12 } as const;

// "Name, email, staff ID, department" per line. An email on its own works too.
function parseLecturers(t: string) {
  return t.split(/\r?\n/).map((l) => l.split(/[,\t]/).map((c) => c.trim()).filter(Boolean)).filter((c) => c.length).map((cells) => {
    const i = cells.findIndex((c) => c.includes("@"));
    const rest = cells.filter((_, k) => k !== i);
    return { email: i >= 0 ? cells[i] : cells[0], name: rest[0] || "", staffId: rest[1] || "", department: rest[2] || "" };
  });
}
// "ID, Name, Course" per line.
function parseImport(t: string) {
  return t.split(/\r?\n/).map((l) => l.split(/[,\t]/).map((c) => c.trim())).filter((c) => c[0] && !/^(student\s*)?id$/i.test(c[0])).map((c) => ({ id: c[0], name: c[1] || "", course: c[2] || "" }));
}

export default function SuperAdmin() {
  const router = useRouter();
  const { user, profile, loading } = useUser();
  const [tab, setTab] = useState<Tab>("Overview");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [ov, setOv] = useState<Record<string, number>>({});
  const [lects, setLects] = useState<Lect[]>([]);
  const [lText, setLText] = useState("");
  const [courses, setCourses] = useState<Course[]>([]);
  const [q, setQ] = useState("");
  const [studs, setStuds] = useState<Stu[]>([]);
  const [imp, setImp] = useState("");
  const [rules, setRules] = useState({ lateAfterMin: 10, partialBelow: 0.6, absentBelowMin: 5 });
  const [events, setEvents] = useState<Record<string, unknown>[]>([]);

  useEffect(() => { if (!loading && (!user || profile?.role !== "superadmin")) router.replace("/"); }, [loading, user, profile, router]);

  const load = useCallback(async (t: Tab) => {
    if (t === "Overview") setOv(await call("GET", "overview"));
    if (t === "Lecturers") setLects((await call("GET", "lecturers")).lecturers);
    if (t === "Courses") setCourses((await call("GET", "courses")).courses);
    if (t === "Settings") setRules((await call("GET", "settings")).attendance);
    if (t === "Activity") setEvents((await call("GET", "audit")).events);
  }, []);
  useEffect(() => { if (profile?.role === "superadmin") load(tab).catch((e) => setMsg(e.message)); }, [tab, profile, load]);

  async function run(fn: () => Promise<string | void>) {
    setBusy(true); setMsg("");
    try { const m = await fn(); if (m) setMsg(m); await load(tab); } catch (e) { setMsg(e instanceof Error ? e.message : "Something went wrong."); }
    setBusy(false);
  }
  if (!profile || profile.role !== "superadmin") return null;

  return (
    <main className="screen">
      <header className="hero"><span className="eyebrow">Super admin</span><h1>School admin</h1><p>Lecturers, courses, students and settings.</p></header>
      <div className="tabs" role="tablist">{TABS.map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => { setMsg(""); setTab(t); }}>{t}</button>)}</div>
      {msg && <div className="note" role="status" style={{ gridColumn: "1/-1" }}>{msg}</div>}

      {tab === "Overview" && (
        <div style={{ ...col, flexDirection: "row", flexWrap: "wrap" }}>
          {[["Lecturers", ov.lecturers], ["Students", ov.students], ["Courses", ov.courses], ["Classes this week", ov.classesThisWeek]].map(([k, v]) => (
            <div key={String(k)} className="card" style={{ flex: "1 1 160px" }}><p>{k}</p><h2 style={{ fontSize: 34 }}>{v ?? "…"}</h2></div>
          ))}
        </div>
      )}

      {tab === "Lecturers" && (
        <div style={col}>
          <label><span className="label">Add lecturers (one per line: Name, email, staff ID, department)</span>
            <textarea className="field area" value={lText} onChange={(e) => setLText(e.target.value)} placeholder={"Dr. Okafor, okafor@gmail.com, STF-014, Biology\nmrs.bello@gmail.com"} /></label>
          <button className="btn" disabled={busy || !lText.trim()} onClick={() => run(async () => { const d = await call("POST", "lecturers", { lecturers: parseLecturers(lText) }); setLText(""); return `${d.added} added.${d.skipped.length ? ` Skipped: ${d.skipped.join(", ")}` : ""}`; })}>Add lecturers</button>
          <p>A lecturer taps Continue with Google on the sign-in page with that Gmail and is recognised.</p>
          {lects.map((l) => (
            <div key={l.email} className="row">
              <div style={{ flex: 1, minWidth: 0 }}><b>{l.name || l.email}</b><p style={{ fontSize: 12 }}>{l.email}{l.staffId ? ` · ${l.staffId}` : ""}{l.department ? ` · ${l.department}` : ""} · {l.courses} course(s)</p></div>
              <span className={`status ${l.status === "active" ? "on" : ""}`}>{l.status}</span>
              {l.status === "suspended" ? <button className="mini" onClick={() => run(async () => { await call("PATCH", "lecturers", { email: l.email, action: "activate" }); })}>Activate</button>
                : <button className="mini out" onClick={() => run(async () => { await call("PATCH", "lecturers", { email: l.email, action: "suspend" }); })}>Suspend</button>}
              <button className="mini out" onClick={() => { if (window.confirm(`Remove ${l.email}?`)) run(async () => { await call("PATCH", "lecturers", { email: l.email, action: "remove" }); }); }}>Remove</button>
            </div>
          ))}
          {lects.length === 0 && <p>No lecturers added yet.</p>}
        </div>
      )}

      {tab === "Courses" && (
        <div style={col}>
          {courses.map((c) => (
            <div key={c.code} className="row">
              <div style={{ flex: 1, minWidth: 0 }}><b>{c.code} · {c.title}</b><p style={{ fontSize: 12 }}>{c.owner || "No owner"} · {c.students} student(s){c.archived ? " · archived" : ""}</p></div>
              <button className="mini" onClick={() => { const e = window.prompt("Gmail of the lecturer who takes over this course"); if (e) run(async () => { await call("PATCH", "courses", { code: c.code, action: "reassign", ownerEmail: e }); }); }}>Reassign</button>
              <button className="mini out" onClick={() => run(async () => { await call("PATCH", "courses", { code: c.code, action: c.archived ? "restore" : "archive" }); })}>{c.archived ? "Restore" : "Archive"}</button>
            </div>
          ))}
          {courses.length === 0 && <p>No courses yet.</p>}
        </div>
      )}

      {tab === "Students" && (
        <div style={col}>
          <div style={{ display: "flex", gap: 10 }}>
            <input className="field" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Student ID or Gmail" onKeyDown={(e) => { if (e.key === "Enter") run(async () => { setStuds((await call("GET", "students", undefined, `?q=${encodeURIComponent(q)}`)).students); }); }} />
            <button className="btn sm" onClick={() => run(async () => { setStuds((await call("GET", "students", undefined, `?q=${encodeURIComponent(q)}`)).students); })}>Search</button>
          </div>
          {studs.map((s) => (
            <div key={s.uid} className="row" style={{ flexWrap: "wrap" }}>
              <div style={{ flex: 1, minWidth: 180 }}><b>{s.name || s.studentId}</b><p style={{ fontSize: 12 }}>{s.studentId} · {s.googleEmail || "Google not linked"} · {s.courses.join(", ") || "no courses"}</p></div>
              <span className={`status ${s.status === "suspended" ? "" : "on"}`}>{s.status}</span>
              {s.googleEmail && <button className="mini out" onClick={() => { if (window.confirm("Unlink this Google account?")) run(async () => { await call("PATCH", "students", { uid: s.uid, action: "resetGoogle" }); setMsg("Google link removed."); }); }}>Reset Google</button>}
              <button className="mini out" onClick={() => { const p = window.prompt("New temporary password (at least 6 characters)"); if (p) run(async () => { await call("PATCH", "students", { uid: s.uid, action: "resetPassword", password: p }); setMsg("Password changed."); }); }}>Set password</button>
              <button className="mini" onClick={() => run(async () => { await call("PATCH", "students", { uid: s.uid, action: s.status === "suspended" ? "activate" : "suspend" }); setMsg("Updated. Search again to refresh."); })}>{s.status === "suspended" ? "Activate" : "Suspend"}</button>
            </div>
          ))}
        </div>
      )}

      {tab === "Import" && (
        <div style={col}>
          <label><span className="label">Students for many courses (one per line: ID, Name, Course code)</span>
            <textarea className="field area" style={{ minHeight: 180 }} value={imp} onChange={(e) => setImp(e.target.value)} placeholder={"2024/BIO/0142, Amaka Obi, BIO201\n2024/BIO/0147, Tunde Bakare, BIO201"} /></label>
          <button className="btn" disabled={busy || !imp.trim()} onClick={() => run(async () => { const d = await call("POST", "import", { rows: parseImport(imp) }); setImp(""); return `${d.added} added.${d.skipped.length ? ` Skipped: ${d.skipped.slice(0, 8).join("; ")}` : ""}`; })}>Import</button>
          <p>Courses must already exist. Create them under Courses or let lecturers create them.</p>
        </div>
      )}

      {tab === "Settings" && (
        <div style={col}>
          <label><span className="label">Late after (minutes after the class opens)</span><input className="field" type="number" value={rules.lateAfterMin} onChange={(e) => setRules({ ...rules, lateAfterMin: Number(e.target.value) })} /></label>
          <label><span className="label">Partial below (share of the class attended, 0.1 to 0.95)</span><input className="field" type="number" step="0.05" value={rules.partialBelow} onChange={(e) => setRules({ ...rules, partialBelow: Number(e.target.value) })} /></label>
          <label><span className="label">Absent below (minutes attended)</span><input className="field" type="number" value={rules.absentBelowMin} onChange={(e) => setRules({ ...rules, absentBelowMin: Number(e.target.value) })} /></label>
          <button className="btn" disabled={busy} onClick={() => run(async () => { await call("PUT", "settings", { attendance: rules }); return "Saved. New attendance pulls use these rules."; })}>Save</button>
        </div>
      )}

      {tab === "Activity" && (
        <div style={col}>
          {events.map((e, i) => <div key={i} className="row"><div style={{ flex: 1 }}><b>{String(e.type)}</b><p style={{ fontSize: 12 }}>{new Date(Number(e.at)).toLocaleString()}</p></div></div>)}
          {events.length === 0 && <p>No activity yet.</p>}
        </div>
      )}
    </main>
  );
}
