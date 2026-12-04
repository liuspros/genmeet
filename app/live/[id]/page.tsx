"use client";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { Participant, Room, Track } from "livekit-client";
import { useUser } from "@/lib/useUser";
import { api } from "@/lib/flow";

// ---------- small pieces ----------
const PATH: Record<string, string> = {
  mic: "M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zM19 11a7 7 0 01-14 0M12 18v3",
  micOff: "M3 3l18 18M9 9v3a3 3 0 005 2M15 10V6a3 3 0 00-5.5-1.7M19 11a7 7 0 01-1 3.6M5 11a7 7 0 009 6.7M12 18v3",
  cam: "M3 7a2 2 0 012-2h8a2 2 0 012 2v10a2 2 0 01-2 2H5a2 2 0 01-2-2zM15 10l6-3v10l-6-3",
  camOff: "M3 3l18 18M7 5h6a2 2 0 012 2v5M15 10l6-3v10l-4-2M3 7v10a2 2 0 002 2h8",
  screen: "M3 5h18v11H3zM8 21h8M12 16v5M12 12V8M9.5 10.5L12 8l2.5 2.5",
  hand: "M8 13V6a1.5 1.5 0 013 0v5M11 11V4.5a1.5 1.5 0 013 0V11M14 11V6.5a1.5 1.5 0 013 0v7.5c0 4-2.5 7-6.5 7-3 0-5-1.8-6.2-4.6L4 13a1.5 1.5 0 012.6-1.5L8 13",
  end: "M3 14c5-4.5 13-4.5 18 0l-2 3-4-1.8v-2.4c-2-.7-4-.7-6 0v2.4L5 17z",
  users: "M16 11a3 3 0 100-6 3 3 0 000 6zM8 12a3 3 0 100-6 3 3 0 000 6zM2 20c0-3 3-5 6-5s6 2 6 5M14 15c3 0 8 1 8 5",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  full: "M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5",
  flip: "M4 8h13l-3-3M20 16H7l3 3",
  close: "M6 6l12 12M18 6L6 18",
};
function Ic({ n }: { n: string }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATH[n]} /></svg>;
}
function Btn({ icon, label, on, off, danger, onClick, disabled, badge }: { icon: string; label: string; on?: boolean; off?: boolean; danger?: boolean; onClick: () => void; disabled?: boolean; badge?: number }) {
  return (
    <button className={`lv-btn${on ? " on" : ""}${off ? " off" : ""}${danger ? " danger" : ""}`} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      <Ic n={icon} />{!!badge && <b className="lv-badge">{badge}</b>}
    </button>
  );
}
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0]?.toUpperCase()).join("") || "?";
const mmss = (ms: number) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const x = s % 60; return `${h ? h + ":" + String(m).padStart(2, "0") : m}:${String(x).padStart(2, "0")}`; };
const withTimeout = <T,>(p: Promise<T>, ms: number) => new Promise<T>((res, rej) => { const t = setTimeout(() => rej(new Error("timeout")), ms); p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); }); });

// Plays one LiveKit video track inside a <video> element.
function TrackView({ track, fit, mirror }: { track: Track; fit: "cover" | "contain"; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => { track.detach(el); };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted className="lv-video" style={{ objectFit: fit, transform: mirror ? "scaleX(-1)" : undefined }} />;
}

// Pinch, drag, double-tap and mouse wheel zoom, so students can read small notes on a phone.
function ZoomPan({ children, enabled }: { children: ReactNode; enabled: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [t, setT] = useState({ s: 1, x: 0, y: 0 });
  const tr = useRef(t); tr.current = t;
  const g = useRef<{ d: number; s: number; px: number; py: number; x: number; y: number } | null>(null);
  const clamp = useCallback((s: number, x: number, y: number) => {
    const w = box.current?.clientWidth || 0, h = box.current?.clientHeight || 0;
    const mx = ((s - 1) * w) / 2, my = ((s - 1) * h) / 2;
    return { s, x: Math.max(-mx, Math.min(mx, x)), y: Math.max(-my, Math.min(my, y)) };
  }, []);
  useEffect(() => { if (!enabled) setT({ s: 1, x: 0, y: 0 }); }, [enabled]);
  useEffect(() => {
    const el = box.current;
    if (!el || !enabled) return;
    const dist = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const start = (e: TouchEvent) => {
      const c = tr.current;
      if (e.touches.length === 2) g.current = { d: dist(e.touches[0], e.touches[1]), s: c.s, px: 0, py: 0, x: c.x, y: c.y };
      else if (e.touches.length === 1) g.current = { d: 0, s: c.s, px: e.touches[0].clientX, py: e.touches[0].clientY, x: c.x, y: c.y };
    };
    const move = (e: TouchEvent) => {
      const k = g.current; if (!k) return;
      if (e.touches.length === 2 && k.d) { e.preventDefault(); const s = Math.max(1, Math.min(4, k.s * (dist(e.touches[0], e.touches[1]) / k.d))); setT(clamp(s, tr.current.x, tr.current.y)); }
      else if (e.touches.length === 1 && !k.d && tr.current.s > 1) { e.preventDefault(); setT(clamp(tr.current.s, k.x + e.touches[0].clientX - k.px, k.y + e.touches[0].clientY - k.py)); }
    };
    const end = () => { g.current = null; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); const s = Math.max(1, Math.min(4, tr.current.s * (e.deltaY < 0 ? 1.12 : 0.89))); setT(clamp(s, tr.current.x, tr.current.y)); };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("wheel", wheel, { passive: false });
    return () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("wheel", wheel); };
  }, [enabled, clamp]);
  return (
    <div ref={box} className="lv-zoom" style={{ touchAction: enabled ? "none" : "auto" }} onDoubleClick={() => enabled && setT(tr.current.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 })}>
      <div className="lv-zoom-in" style={{ transform: `translate3d(${t.x}px,${t.y}px,0) scale(${t.s})` }}>{children}</div>
    </div>
  );
}

type Info = { url: string; token: string; role: string; hostUid: string; title: string; hostName: string; startedAt: number };
const camError = (e: unknown) => {
  const n = (e as { name?: string })?.name || "";
  if (n === "NotAllowedError" || n === "SecurityError") return "Camera or mic is blocked. Click the lock icon in the address bar, allow both, then try again.";
  if (n === "NotReadableError") return "Another app or browser tab is using your camera. Close it, then try again.";
  if (n === "NotFoundError") return "No camera or microphone was found on this device.";
  if (e instanceof Error && e.message === "timeout") return "The camera took too long to start. Close other apps that use the camera, then try again.";
  return "Could not start the camera. Try again.";
};

export default function LiveRoom() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, profile, loading } = useUser();
  const uid = user?.uid;
  const userRef = useRef(user); userRef.current = user;
  const nameRef = useRef(""); nameRef.current = profile?.name || "";
  const roomRef = useRef<Room | null>(null);
  const audioBox = useRef<HTMLDivElement>(null);
  const infoRef = useRef<Info | null>(null);

  const [, setTick] = useState(0);
  const raf = useRef(0);
  // Many LiveKit events can arrive in one burst. Redraw at most once per frame so the page stays smooth.
  const bump = useCallback(() => { if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; setTick((n) => n + 1); }); }, []);

  const [info, setInfo] = useState<Info | null>(null);
  const [phase, setPhase] = useState<"loading" | "prejoin" | "live" | "ended">("loading");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [mic, setMic] = useState(true);
  const [camMode, setCamMode] = useState<"webcam" | "phone" | "off">("webcam");
  const [sharing, setSharing] = useState(false);
  const [hands, setHands] = useState<Record<string, string>>({});
  const [handUp, setHandUp] = useState(false);
  const [fitCover, setFitCover] = useState<boolean | null>(null);
  const [panel, setPanel] = useState(false);
  const [ui, setUi] = useState(true);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [liveAt, setLiveAt] = useState(0);
  const idle = useRef<ReturnType<typeof setTimeout> | null>(null);

  // pre-join
  const [vDevs, setVDevs] = useState<MediaDeviceInfo[]>([]);
  const [aDevs, setADevs] = useState<MediaDeviceInfo[]>([]);
  const [vId, setVId] = useState("");
  const [aId, setAId] = useState("");
  const [level, setLevel] = useState(0);
  const [pvBusy, setPvBusy] = useState(false);
  const [pvErr, setPvErr] = useState("");
  const pvEl = useRef<HTMLVideoElement>(null);
  const pvStream = useRef<MediaStream | null>(null);
  const pvCtx = useRef<AudioContext | null>(null);
  const [going, setGoing] = useState(false);

  const host = info?.role === "host";

  useEffect(() => { if (!loading && (!user || !profile)) router.replace("/login"); }, [loading, user, profile, router]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);

  // ---- connect to the room (once) ----
  const connect = useCallback(async (d: Info, devices?: { v?: string; a?: string }) => {
    const lk = await import("livekit-client");
    const isHost = d.role === "host";
    const room = new lk.Room({
      adaptiveStream: true, dynacast: true,
      videoCaptureDefaults: { resolution: lk.VideoPresets.h540.resolution, ...(devices?.v ? { deviceId: devices.v } : {}) },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, ...(devices?.a ? { deviceId: devices.a } : {}) },
      // One quality layer: lighter on the lecturer's computer and on students' data. Screen share is sharp, because notes do not move fast.
      publishDefaults: { simulcast: false, videoEncoding: { maxBitrate: 800_000, maxFramerate: 24 }, screenShareEncoding: lk.ScreenSharePresets.h1080fps15.encoding },
    });
    roomRef.current = room;
    const E = lk.RoomEvent;
    [E.TrackSubscribed, E.TrackUnsubscribed, E.TrackMuted, E.TrackUnmuted, E.LocalTrackPublished, E.LocalTrackUnpublished,
      E.ParticipantConnected, E.ParticipantDisconnected, E.ConnectionQualityChanged, E.Reconnecting, E.Reconnected].forEach((e) => room.on(e, bump));
    // Sound: remote audio must be attached to the page or it stays silent.
    room.on(E.TrackSubscribed, (track) => { if (track.kind === "audio" && audioBox.current) audioBox.current.appendChild(track.attach()); });
    room.on(E.TrackUnsubscribed, (track) => { if (track.kind === "audio") track.detach().forEach((el) => el.remove()); });
    room.on(E.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio));
    room.on(E.Disconnected, () => { if (roomRef.current === room) setNote("You were disconnected from the class."); });
    room.on(E.DataReceived, (payload: Uint8Array, p?: Participant, _k?: unknown, topic?: string) => {
      if (topic !== "hand" || !p) return;
      try {
        const m = JSON.parse(new TextDecoder().decode(payload));
        setHands((h) => { const n = { ...h }; if (m.up) n[p.identity] = String(m.name || "Student"); else delete n[p.identity]; return n; });
      } catch { /* ignore */ }
    });
    await room.connect(d.url, d.token);
    if (isHost) {
      await room.localParticipant.setMicrophoneEnabled(true).catch(() => setNote("Microphone is blocked. Allow it in the address bar."));
      try { await withTimeout(room.localParticipant.setCameraEnabled(true), 10000); }
      catch (e) { setCamMode("off"); setNote(camError(e)); }
    }
    setLiveAt(isHost ? Date.now() : d.startedAt);
    setPhase("live");
    bump();
  }, [bump]);

  // ---- load token. Runs once per class and signed-in person, never because of profile updates. ----
  useEffect(() => {
    if (!uid) return;
    let dead = false;
    (async () => {
      try {
        const d = (await api("/api/live/token", userRef.current, { meetingId: id })) as Info;
        if (dead) return;
        infoRef.current = d; setInfo(d);
        if (d.role === "host") setPhase("prejoin");
        else await connect(d);
      } catch (x) { if (!dead) { setErr(x instanceof Error ? x.message : "Could not join."); setPhase("ended"); } }
    })();
    return () => { dead = true; const r = roomRef.current; roomRef.current = null; r?.disconnect(); };
  }, [uid, id, connect]);

  // ---- lecturer pre-join: camera preview, mic level, device choice ----
  const stopPreview = useCallback(() => {
    pvStream.current?.getTracks().forEach((t) => t.stop()); pvStream.current = null;
    pvCtx.current?.close().catch(() => {}); pvCtx.current = null;
    if (pvEl.current) pvEl.current.srcObject = null;
  }, []);
  const startPreview = useCallback(async (v?: string, a?: string) => {
    stopPreview(); setPvBusy(true); setPvErr("");
    try {
      const s = await withTimeout(navigator.mediaDevices.getUserMedia({
        video: { ...(v ? { deviceId: { exact: v } } : {}), width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } },
        audio: a ? { deviceId: { exact: a } } : true,
      }), 10000);
      pvStream.current = s;
      if (pvEl.current) pvEl.current.srcObject = s;
      const devs = await navigator.mediaDevices.enumerateDevices();
      setVDevs(devs.filter((d) => d.kind === "videoinput")); setADevs(devs.filter((d) => d.kind === "audioinput"));
      setVId(s.getVideoTracks()[0]?.getSettings().deviceId || v || ""); setAId(s.getAudioTracks()[0]?.getSettings().deviceId || a || "");
      const ctx = new AudioContext(); pvCtx.current = ctx;
      const an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      const tick = setInterval(() => { if (!pvCtx.current) { clearInterval(tick); return; } an.getByteFrequencyData(buf); setLevel(Math.min(1, buf.reduce((x, y) => x + y, 0) / buf.length / 60)); }, 100);
    } catch (e) { setPvErr(camError(e)); }
    setPvBusy(false);
  }, [stopPreview]);
  useEffect(() => { if (phase === "prejoin") startPreview(); return () => { if (phase === "prejoin") stopPreview(); }; }, [phase, startPreview, stopPreview]);

  async function goLive(withCamera: boolean) {
    const d = infoRef.current; if (!d) return;
    setGoing(true);
    stopPreview();
    await new Promise((r) => setTimeout(r, 350)); // let the camera be released before publishing
    try {
      if (!withCamera) setCamMode("off");
      await connect(d, { v: vId || undefined, a: aId || undefined });
      if (!withCamera) await roomRef.current?.localParticipant.setCameraEnabled(false);
      api("/api/live/ring", userRef.current, { meetingId: id }).catch(() => {}); // students' phones ring now
    } catch (x) { setErr(x instanceof Error ? x.message : "Could not go live."); setGoing(false); setPhase("prejoin"); }
  }

  // ---- what the stage shows (computed on every draw, so a new screen share appears at once) ----
  const room = roomRef.current;
  let screen: Track | undefined, cam: Track | undefined, hostHere = false;
  if (room && info) {
    const all: Participant[] = [room.localParticipant, ...Array.from(room.remoteParticipants.values())];
    const mine = all.filter((p) => p.identity === info.hostUid || p.identity === `${info.hostUid}-cam`);
    hostHere = mine.length > 0;
    for (const p of mine) { const s = p.getTrackPublication("screen_share" as never); if (s?.track && !s.isMuted && !screen) screen = s.track; }
    const ordered = [...mine].sort((a, b) => Number(b.identity.endsWith("-cam")) - Number(a.identity.endsWith("-cam")));
    for (const p of ordered) { const c = p.getTrackPublication("camera" as never); if (c?.track && !c.isMuted && !cam) cam = c.track; }
  }
  const main = screen || cam;
  const people = room ? Array.from(room.remoteParticipants.values()).filter((p) => p.identity !== info?.hostUid && !p.identity.endsWith("-cam")) : [];
  const quality = room?.localParticipant.connectionQuality || "unknown";

  // ---- actions ----
  async function toggleMic() { const n = !mic; setMic(n); await roomRef.current?.localParticipant.setMicrophoneEnabled(n); }
  async function setCam(mode: "webcam" | "phone" | "off") {
    setCamMode(mode);
    try { await withTimeout(roomRef.current!.localParticipant.setCameraEnabled(mode === "webcam"), 10000); setNote(""); }
    catch (e) { setCamMode("off"); setNote(camError(e)); }
    bump();
  }
  async function toggleShare() {
    const lp = roomRef.current?.localParticipant; if (!lp) return;
    try { const n = !sharing; await lp.setScreenShareEnabled(n, n ? { audio: true, contentHint: "detail" } : undefined); setSharing(n); }
    catch { setSharing(false); } // the lecturer closed the picker
    bump();
  }
  async function toggleHand() {
    const n = !handUp; setHandUp(n);
    await roomRef.current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ up: n, name: nameRef.current || "Student" })), { reliable: true, topic: "hand" });
  }
  async function leave(end: boolean) {
    if (end) await api("/api/live/end", userRef.current, { meetingId: id }).catch(() => {});
    const r = roomRef.current; roomRef.current = null; r?.disconnect();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    router.replace("/");
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) { await document.exitFullscreen(); return; }
      await document.documentElement.requestFullscreen();
      const o = screen_orientation(); if (o) await o("landscape").catch(() => {});
    } catch { /* not supported */ }
  }
  function screen_orientation() { const so = (window.screen.orientation as unknown as { lock?: (o: string) => Promise<void> }); return so?.lock ? so.lock.bind(so) : null; }
  function wake() { setUi(true); if (idle.current) clearTimeout(idle.current); idle.current = setTimeout(() => setUi(false), 4000); }
  useEffect(() => { if (phase === "live") wake(); return () => { if (idle.current) clearTimeout(idle.current); }; }, [phase]);

  if (!profile) return null;

  // ---------- screens ----------
  if (phase === "loading") return <div className="lv"><div className="lv-center"><div className="lv-spin" /><p>Joining class…</p></div></div>;
  if (phase === "ended") return <div className="lv"><div className="lv-center"><p>{err || "This class has ended."}</p><button className="lv-pill" onClick={() => router.replace("/")}>Back to classes</button></div></div>;

  if (phase === "prejoin") {
    return (
      <div className="lv">
        <div className="lv-pre">
          <h1>Ready to go live?</h1>
          <p className="lv-sub">{info?.title}. Students are not rung until you press Go live.</p>
          <div className="lv-preview">
            <video ref={pvEl} autoPlay playsInline muted className="lv-video" style={{ objectFit: "cover", transform: "scaleX(-1)" }} />
            {(pvBusy || pvErr) && <div className="lv-over">{pvBusy ? <div className="lv-spin" /> : <span>{pvErr}</span>}</div>}
          </div>
          <div className="lv-meter" aria-label="Microphone level"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
          <div className="lv-row">
            <select className="lv-sel" value={vId} onChange={(e) => { setVId(e.target.value); startPreview(e.target.value, aId); }}>{vDevs.length ? vDevs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>) : <option>Camera</option>}</select>
            <select className="lv-sel" value={aId} onChange={(e) => { setAId(e.target.value); startPreview(vId, e.target.value); }}>{aDevs.length ? aDevs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>) : <option>Microphone</option>}</select>
          </div>
          {err && <div className="lv-err">{err}</div>}
          <div className="lv-row">
            <button className="lv-pill primary" disabled={going || pvBusy || !!pvErr} onClick={() => goLive(true)}>{going ? "Going live…" : "Go live"}</button>
            {pvErr && <button className="lv-pill" disabled={going} onClick={() => startPreview(vId, aId)}>Try again</button>}
            {pvErr && <button className="lv-pill" disabled={going} onClick={() => goLive(false)}>Go live without camera</button>}
            <button className="lv-pill ghost" disabled={going} onClick={() => router.replace("/")}>Cancel</button>
          </div>
        </div>
      </div>
    );
  }

  const coverMain = fitCover ?? !screen;
  return (
    <div className="lv" onMouseMove={wake} onTouchStart={wake} onClick={() => { if (!host) wake(); }}>
      <div ref={audioBox} style={{ display: "none" }} />
      <div className="lv-stage">
        {main ? (
          screen
            ? <ZoomPan enabled={!host}><TrackView key={main.sid || "main"} track={main} fit={coverMain ? "cover" : "contain"} /></ZoomPan>
            : <TrackView key={main.sid || "main"} track={main} fit={coverMain ? "cover" : "contain"} mirror={host && camMode === "webcam"} />
        ) : (
          <div className="lv-tile">
            <div className="lv-avatar">{initials(info?.hostName || "L")}</div>
            <p>{host ? (camMode === "phone" ? "Waiting for your phone camera…" : "Your camera is off") : hostHere ? `${info?.hostName} has the camera off` : "Waiting for the lecturer…"}</p>
          </div>
        )}
        {screen && cam && <div className="lv-pip"><TrackView key={cam.sid || "pip"} track={cam} fit="cover" mirror={host && camMode === "webcam"} /></div>}
      </div>

      <div className={`lv-top${ui ? "" : " hide"}`}>
        <span className="lv-live"><i />LIVE</span>
        <b className="lv-title">{info?.title}</b>
        <span className="lv-chip">{mmss(now - liveAt)}</span>
        <span className="lv-chip" title="Connection"><span className={`lv-q q-${quality}`}><i /><i /><i /></span></span>
        {host && <span className="lv-chip">{people.length} watching</span>}
      </div>

      {(note || audioBlocked) && (
        <div className="lv-toast">
          {audioBlocked ? <button className="lv-pill primary" onClick={() => { roomRef.current?.startAudio(); setAudioBlocked(false); }}>Tap to turn on sound</button> : <><span>{note}</span><button className="lv-x" aria-label="Dismiss" onClick={() => setNote("")}><Ic n="close" /></button></>}
        </div>
      )}

      <div className={`lv-bar${ui || host ? "" : " hide"}`} onClick={(e) => e.stopPropagation()}>
        {host ? (<>
          <Btn icon={mic ? "mic" : "micOff"} label={mic ? "Mute" : "Unmute"} off={!mic} onClick={toggleMic} />
          <Btn icon={camMode === "off" ? "camOff" : "cam"} label="Camera" off={camMode === "off"} onClick={() => setCam(camMode === "webcam" ? "off" : "webcam")} />
          <Btn icon="screen" label={sharing ? "Stop sharing" : "Share screen"} on={sharing} onClick={toggleShare} />
          <Btn icon="flip" label={camMode === "phone" ? "Use computer camera" : "Use phone as camera"} on={camMode === "phone"} onClick={() => setCam(camMode === "phone" ? "webcam" : "phone")} />
          <Btn icon="users" label="People" on={panel} badge={Object.keys(hands).length || undefined} onClick={() => setPanel(!panel)} />
          <Btn icon="end" label="End class" danger onClick={() => setConfirmEnd(true)} />
        </>) : (<>
          <Btn icon="hand" label={handUp ? "Lower hand" : "Raise hand"} on={handUp} onClick={toggleHand} />
          <Btn icon="fit" label={coverMain ? "Fit to screen" : "Fill screen"} onClick={() => setFitCover(!coverMain)} />
          <Btn icon="full" label="Full screen" onClick={fullscreen} />
          <Btn icon="end" label="Leave" danger onClick={() => leave(false)} />
        </>)}
      </div>

      {host && panel && (
        <aside className="lv-side">
          <div className="lv-side-h"><b>People ({people.length})</b><button className="lv-x" aria-label="Close" onClick={() => setPanel(false)}><Ic n="close" /></button></div>
          {Object.keys(hands).length > 0 && <><small>Hands up</small>{Object.entries(hands).map(([k, n]) => <p key={k}>✋ {n}</p>)}</>}
          <small>Watching</small>
          {people.length ? people.map((p) => <p key={p.identity}>{p.name || "Student"}</p>) : <p className="mute">No one yet</p>}
          {camMode === "phone" && <p className="lv-note">Open the GenMeet app, tap “Use phone as camera” and pick this class. {cam ? "Phone connected." : "Waiting for the phone…"}</p>}
        </aside>
      )}

      {confirmEnd && (
        <div className="lv-modal" onClick={() => setConfirmEnd(false)}>
          <div className="lv-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>End class for everyone?</h3><p>Students will be disconnected.</p>
            <div className="lv-row"><button className="lv-pill" onClick={() => setConfirmEnd(false)}>Keep going</button><button className="lv-pill danger" onClick={() => leave(true)}>End class</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
