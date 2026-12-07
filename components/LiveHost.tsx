"use client";
import { ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Participant, RemoteTrackPublication, Room, Track } from "livekit-client";
import { useUser } from "@/lib/useUser";
import { api } from "@/lib/flow";
import { liveStore, useLiveStore } from "@/lib/liveStore";
import Whiteboard from "@/components/Whiteboard";
import { BoardStore, WbOp } from "@/lib/whiteboard";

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
  quality: "M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4",
  board: "M4 20l4-1 11-11-3-3L5 16zM14 6l3 3",
  fit: "M4 6h16v12H4zM8 10h8v4H8z",
  pip: "M3 5h18v14H3zM12 12h6v5h-6z",
  back: "M15 5l-7 7 7 7",
  full: "M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7",
  flip: "M4 8h13l-3-3M20 16H7l3 3",
  close: "M6 6l12 12M18 6L6 18",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  slides: "M4 4h16v12H4zM8 20h8M12 16v4M9 8h6M9 11h4",
  poll: "M5 20V10M12 20V4M19 20v-7",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19 12a7 7 0 00-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 00-2-1.2L14 3h-4l-.5 2.6a7 7 0 00-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 000 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 002 1.2L10 21h4l.5-2.6a7 7 0 002-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 018 0v3",
  mic2: "M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zM19 11a7 7 0 01-14 0M12 18v3",
  prev: "M15 5l-7 7 7 7",
  next: "M9 5l7 7-7 7",
};
function Ic({ n }: { n: string }) {
  return <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={n === "more" ? 4 : 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATH[n]} /></svg>;
}
function Btn({ icon, label, on, off, danger, onClick, disabled, badge }: { icon: string; label: string; on?: boolean; off?: boolean; danger?: boolean; onClick: () => void; disabled?: boolean; badge?: number }) {
  return (
    <button className={`lv-btn${on ? " on" : ""}${off ? " off" : ""}${danger ? " danger" : ""}`} onClick={onClick} disabled={disabled} aria-label={label} title={label}>
      <Ic n={icon} />{!!badge && <b className="lv-badge">{badge}</b>}
    </button>
  );
}
// A long title slides slowly back and forth, with soft faded edges (like WhatsApp). A short title just sits there.
function Marquee({ text }: { text: string }) {
  const box = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const measure = () => { const b = box.current, i = inner.current; if (b && i) setShift(Math.max(0, i.scrollWidth - b.clientWidth)); };
    measure();
    const ro = new ResizeObserver(measure); if (box.current) ro.observe(box.current);
    return () => ro.disconnect();
  }, [text]);
  const style = shift ? ({ "--shift": `-${shift + 8}px`, "--dur": `${Math.max(6, Math.round((shift + 8) / 16))}s` } as React.CSSProperties) : undefined;
  return <div ref={box} className={`lv-marq${shift ? " go" : ""}`}><span ref={inner} style={style}>{text}</span></div>;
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

type Meta = { cam?: "webcam" | "phone" | "off"; slide?: { id: string; n: number; t: number } | null; board?: { n: number; t: number } | null; q?: "std" | "hd"; mirror?: boolean };
type Q = "auto" | "data" | "standard" | "hd" | "audio";
type Poll = { id: string; q: string; options: string[]; status: "open" | "closed"; counts?: number[] };
const parseMeta = (p?: Participant): Meta => { try { return p?.metadata ? (JSON.parse(p.metadata) as Meta) : {}; } catch { return {}; } };

// PDF reading runs in the lecturer's browser. It is loaded from a CDN only when slides are used.
type PdfPage = { getViewport(o: { scale: number }): { width: number; height: number }; render(o: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): { promise: Promise<void> } };
type PdfLib = { getDocument(o: { data: ArrayBuffer }): { promise: Promise<{ numPages: number; getPage(n: number): Promise<PdfPage> }> }; GlobalWorkerOptions: { workerSrc: string } };
const PDF_JS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js";
const PDF_WORKER = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
async function loadPdfJs(): Promise<PdfLib> {
  const w = window as unknown as { pdfjsLib?: PdfLib };
  if (w.pdfjsLib) return w.pdfjsLib;
  await new Promise<void>((res, rej) => { const el = document.createElement("script"); el.src = PDF_JS; el.onload = () => res(); el.onerror = () => rej(new Error("Could not load the PDF reader. Check your internet and try again.")); document.head.appendChild(el); });
  w.pdfjsLib!.GlobalWorkerOptions.workerSrc = PDF_WORKER;
  return w.pdfjsLib!;
}
const slideUrl = (id: string, n: number) => `/api/live/slide/${id}/${n}`;

type Info = { url: string; token: string; role: string; hostUid: string; title: string; hostName: string; startedAt: number; locked?: boolean; resumed?: boolean; quality?: "std" | "hd" };
const camError = (e: unknown) => {
  const n = (e as { name?: string })?.name || "";
  if (n === "NotAllowedError" || n === "SecurityError") return "Camera or mic is blocked. Click the lock icon in the address bar, allow both, then try again.";
  if (n === "NotReadableError") return "Another app or browser tab is using your camera. Close it, then try again.";
  if (n === "NotFoundError") return "No camera or microphone was found on this device.";
  if (e instanceof Error && e.message === "timeout") return "The camera is not responding. Close other tabs and apps that use the camera (Zoom, Teams, OBS, Meet), then press Try again. If it keeps happening, restart your browser or unplug and replug the camera.";
  return "Could not start the camera. Try again.";
};

function LiveRoom({ id }: { id: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const full = pathname === `/live/${id}`; // on the class page: full screen. Anywhere else: small window.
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
  const [locked, setLocked] = useState(false);
  const [settings, setSettings] = useState(false);
  const [camList, setCamList] = useState<MediaDeviceInfo[]>([]);
  const [micList, setMicList] = useState<MediaDeviceInfo[]>([]);
  const lkRef = useRef<typeof import("livekit-client") | null>(null);
  const metaRef = useRef<Meta>({});
  // slides
  const [slidesUi, setSlidesUi] = useState(false);
  const [prep, setPrep] = useState<{ done: number; total: number } | null>(null);
  const [slideTotal, setSlideTotal] = useState(0);
  const [slideLocal, setSlideLocal] = useState<number | null>(null);
  // polls
  const [poll, setPoll] = useState<Poll | null>(null);
  const [myVote, setMyVote] = useState<number | null>(null);
  const [pollUi, setPollUi] = useState(false);
  const [tally, setTally] = useState<number[]>([]);
  const [pq, setPq] = useState("");
  const [popts, setPopts] = useState(["", ""]);
  const [pollBusy, setPollBusy] = useState(false);
  // whiteboard
  const [store] = useState(() => new BoardStore());
  const loadedBoard = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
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
  const [pvWait, setPvWait] = useState("");
  const pvSeq = useRef(0);
  const pvTick = useRef<ReturnType<typeof setInterval> | null>(null);
  // video quality: the lecturer sets the top quality for the class; each student chooses what to receive
  const [ceiling, setCeiling] = useState<"std" | "hd">("std");
  const [quality, setQuality] = useState<Q>("auto");
  const qualityRef = useRef<Q>("auto");
  const [qOpen, setQOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [vw, setVw] = useState(1200);
  const applyQ = useRef<() => void>(() => {});
  // picture in picture: one hidden video element feeds the floating window, so it survives the class switching between full and small
  const pipEl = useRef<HTMLVideoElement>(null);
  const pipCv = useRef<HTMLCanvasElement | null>(null);
  const pipTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const pipTrack = useRef<Track | null>(null);
  const [pipOn, setPipOn] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const enterPipRef = useRef<() => void>(() => {});

  const host = info?.role === "host";

  useEffect(() => { if (!loading && (!user || !profile)) router.replace("/login"); }, [loading, user, profile, router]);
  // Walking away during joining or the pre-join screen cancels it. If the class ends while the small window is showing, open the "ended" screen.
  useEffect(() => {
    if (full) return;
    if (phase === "ended") router.push(`/live/${id}`);
    else if (phase !== "live") liveStore.close();
  }, [full, phase, id, router]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  useEffect(() => { const f = () => setVw(window.innerWidth); f(); window.addEventListener("resize", f); return () => window.removeEventListener("resize", f); }, []);
  useEffect(() => { try { const q = localStorage.getItem("gm_quality") as Q | null; if (q && ["auto", "data", "standard", "hd", "audio"].includes(q)) { setQuality(q); qualityRef.current = q; } } catch { /* storage can be blocked */ } }, []);

  // ---- connect to the room (once) ----
  const connect = useCallback(async (d: Info, devices?: { v?: string; a?: string; q?: "std" | "hd" }) => {
    const lk = await import("livekit-client");
    lkRef.current = lk;
    const isHost = d.role === "host";
    const hd = devices?.q === "hd";
    const room = new lk.Room({
      adaptiveStream: true, dynacast: true,
      videoCaptureDefaults: { resolution: (hd ? lk.VideoPresets.h720 : lk.VideoPresets.h540).resolution, ...(devices?.v ? { deviceId: devices.v } : {}) },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, ...(devices?.a ? { deviceId: devices.a } : {}) },
      // Several qualities are sent at once so each student can pick one. A quality nobody is watching is paused (dynacast).
      // Standard: camera up to 540p, screen up to 720p. HD: camera up to 720p, screen up to 1080p.
      publishDefaults: {
        simulcast: true,
        videoEncoding: (hd ? lk.VideoPresets.h720 : lk.VideoPresets.h540).encoding,
        videoSimulcastLayers: hd ? [lk.VideoPresets.h216, lk.VideoPresets.h540] : [lk.VideoPresets.h216, lk.VideoPresets.h360],
        screenShareEncoding: (hd ? lk.ScreenSharePresets.h1080fps15 : lk.ScreenSharePresets.h720fps15).encoding,
        screenShareSimulcastLayers: hd ? [lk.ScreenSharePresets.h360fps3, lk.ScreenSharePresets.h720fps5] : [lk.ScreenSharePresets.h360fps3],
      },
    });
    roomRef.current = room;
    const E = lk.RoomEvent;
    [E.TrackSubscribed, E.TrackUnsubscribed, E.TrackMuted, E.TrackUnmuted, E.LocalTrackPublished, E.LocalTrackUnpublished,
      E.ParticipantConnected, E.ParticipantDisconnected, E.ConnectionQualityChanged, E.Reconnecting, E.Reconnected, E.ParticipantMetadataChanged, E.ParticipantPermissionsChanged].forEach((e) => room.on(e, bump));
    // The Chrome "Stop sharing" bar ends the share without our button, so keep the button in step.
    room.on(E.LocalTrackUnpublished, (pub) => { if (pub.source === lk.Track.Source.ScreenShare) setSharing(false); });
    // A student who is allowed to speak: tell them, and lower their hand.
    room.on(E.ParticipantPermissionsChanged, (_prev, p) => {
      if (!isHost && p === room.localParticipant && p.permissions?.canPublish) {
        setNote("The lecturer let you speak. Use headphones, then tap the microphone.");
        setHandUp(false);
        room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ up: false, name: nameRef.current })), { reliable: true, topic: "hand" }).catch(() => {});
      }
    });
    // Sound: remote audio must be attached to the page or it stays silent.
    room.on(E.TrackSubscribed, (track) => { if (track.kind === "audio" && audioBox.current) audioBox.current.appendChild(track.attach()); applyQ.current(); });
    room.on(E.TrackPublished, () => applyQ.current());
    room.on(E.TrackUnsubscribed, (track) => { if (track.kind === "audio") track.detach().forEach((el) => el.remove()); });
    room.on(E.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio));
    room.on(E.Disconnected, (reason?: unknown) => {
      if (roomRef.current !== room) return; // we left on purpose
      if (isHost) { setNote("You were disconnected from the class."); return; }
      setErr(reason === lk.DisconnectReason.PARTICIPANT_REMOVED ? "The lecturer removed you from this class." : "The class has ended.");
      setPhase("ended");
    });
    room.on(E.DataReceived, (payload: Uint8Array, p?: Participant, _k?: unknown, topic?: string) => {
      try {
        const m = JSON.parse(new TextDecoder().decode(payload));
        if (topic === "hand" && p) setHands((h) => { const n = { ...h }; if (m.up) n[p.identity] = String(m.name || "Student"); else delete n[p.identity]; return n; });
        else if (topic === "poll" && m.t === "poll") { setPoll(m.poll as Poll); if (!isHost) { if ((m.poll as Poll).status === "open") setMyVote(null); setPollUi(true); } }
        else if (topic === "poll" && m.t === "tally") setTally(m.counts as number[]);
        else if (topic === "wb") store.apply(m as WbOp);
      } catch { /* ignore */ }
    });
    await room.connect(d.url, d.token);
    if (isHost) {
      await room.localParticipant.setMicrophoneEnabled(true).catch(() => setNote("Microphone is blocked. Allow it in the address bar."));
      try { await withTimeout(room.localParticipant.setCameraEnabled(true), 10000); }
      catch (e) { setCamMode("off"); setNote(camError(e)); }
    }
    setLocked(!!d.locked);
    if (isHost) { metaRef.current = { cam: "webcam", slide: null, q: hd ? "hd" : "std", mirror: true }; room.localParticipant.setMetadata(JSON.stringify(metaRef.current)).catch(() => {}); }
    // Show the current poll to someone who joins after it started.
    api("/api/live/poll", userRef.current, { action: "get", meetingId: id }).then((r) => {
      if (r.poll) { setPoll(r.poll as Poll); setMyVote(typeof r.myVote === "number" ? r.myVote : null); if (!isHost && r.poll.status === "open" && typeof r.myVote !== "number") setPollUi(true); if (isHost && r.poll.counts) setTally(r.poll.counts as number[]); }
    }).catch(() => {});
    setLiveAt(isHost && !d.resumed ? Date.now() : d.startedAt); // coming back to a class that is already live keeps the same clock
    setPhase("live");
    applyQ.current();
    bump();
  }, [bump, id, store]);

  // ---- load token. Runs once per class and signed-in person, never because of profile updates. ----
  useEffect(() => {
    if (!uid) return;
    let dead = false;
    (async () => {
      try {
        const d = (await api("/api/live/token", userRef.current, { meetingId: id })) as Info;
        if (dead) return;
        infoRef.current = d; setInfo(d);
        if (d.role === "host") { if (d.resumed && d.quality) setCeiling(d.quality); setPhase("prejoin"); }
        else await connect(d);
      } catch (x) { if (!dead) { setErr(x instanceof Error ? x.message : "Could not join."); setPhase("ended"); } }
    })();
    return () => { dead = true; const r = roomRef.current; roomRef.current = null; r?.disconnect(); };
  }, [uid, id, connect]);

  // ---- lecturer pre-join: camera preview, mic level, device choice ----
  const stopPreview = useCallback(() => {
    pvStream.current?.getTracks().forEach((t) => t.stop()); pvStream.current = null;
    pvCtx.current?.close().catch(() => {}); pvCtx.current = null;
    if (pvTick.current) { clearInterval(pvTick.current); pvTick.current = null; }
    if (pvEl.current) pvEl.current.srcObject = null;
  }, []);
  // Fill the camera and microphone lists, even when the camera could not start, so another camera can be picked.
  const listDevices = useCallback(async () => {
    try {
      const devs = await navigator.mediaDevices.enumerateDevices();
      setVDevs(devs.filter((d) => d.kind === "videoinput")); setADevs(devs.filter((d) => d.kind === "audioinput"));
    } catch { /* ignore */ }
  }, []);
  const startPreview = useCallback(async (v?: string, a?: string) => {
    stopPreview();
    const seq = ++pvSeq.current; // answers from older attempts are ignored
    setPvBusy(true); setPvErr(""); setPvWait("");
    let perm = "unknown";
    try { perm = (await navigator.permissions.query({ name: "camera" as PermissionName })).state; } catch { /* not supported */ }
    if (seq !== pvSeq.current) return;
    if (perm === "denied") { setPvErr(camError({ name: "NotAllowedError" })); setPvBusy(false); listDevices(); return; }
    // While the browser is waiting for the person to click Allow, there is no time limit.
    if (perm === "prompt") setPvWait("Your browser is asking to use the camera and microphone. Click Allow.");
    const req = navigator.mediaDevices.getUserMedia({
      video: { ...(v ? { deviceId: { exact: v } } : {}), width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24 } },
      audio: a ? { deviceId: { exact: a } } : true,
    });
    let gaveUp = false;
    // A camera that answers late must be switched off, or it stays locked and every retry fails.
    req.then((st) => { if (gaveUp || seq !== pvSeq.current) st.getTracks().forEach((t) => t.stop()); }, () => {});
    try {
      const st = await (perm === "prompt" ? req : withTimeout(req, 15000));
      if (seq !== pvSeq.current) return;
      pvStream.current = st;
      if (pvEl.current) pvEl.current.srcObject = st;
      await listDevices();
      setVId(st.getVideoTracks()[0]?.getSettings().deviceId || v || ""); setAId(st.getAudioTracks()[0]?.getSettings().deviceId || a || "");
      const ctx = new AudioContext(); pvCtx.current = ctx;
      const an = ctx.createAnalyser(); an.fftSize = 256; ctx.createMediaStreamSource(st).connect(an);
      const buf = new Uint8Array(an.frequencyBinCount);
      pvTick.current = setInterval(() => { an.getByteFrequencyData(buf); setLevel(Math.min(1, buf.reduce((x, y) => x + y, 0) / buf.length / 60)); }, 100);
    } catch (e) {
      gaveUp = true;
      if (seq === pvSeq.current) { setPvErr(camError(e)); listDevices(); }
    }
    if (seq === pvSeq.current) { setPvBusy(false); setPvWait(""); }
  }, [stopPreview, listDevices]);
  useEffect(() => { if (phase === "prejoin") startPreview(); return () => { if (phase === "prejoin") { pvSeq.current++; stopPreview(); } }; }, [phase, startPreview, stopPreview]);

  async function goLive(withCamera: boolean) {
    const d = infoRef.current; if (!d) return;
    setGoing(true);
    stopPreview();
    await new Promise((r) => setTimeout(r, 350)); // let the camera be released before publishing
    try {
      if (!withCamera) setCamMode("off");
      await connect(d, { v: vId || undefined, a: aId || undefined, q: d.resumed ? d.quality : ceiling });
      if (!withCamera) await roomRef.current?.localParticipant.setCameraEnabled(false);
      api("/api/live/ring", userRef.current, { meetingId: id, quality: d.resumed ? d.quality : ceiling }).catch(() => {}); // students' phones ring now
    } catch (x) { setErr(x instanceof Error ? x.message : "Could not go live."); setGoing(false); setPhase("prejoin"); }
  }

  // ---- what the stage shows (computed on every draw, so changes appear at once) ----
  const room = roomRef.current;
  let screen: Track | undefined, cam: Track | undefined, hostHere = false, phoneReady = false, meta: Meta = {};
  if (room && info) {
    const all: Participant[] = [room.localParticipant, ...Array.from(room.remoteParticipants.values())];
    const hostP = all.find((p) => p.identity === info.hostUid);
    const phoneP = all.find((p) => p.identity === `${info.hostUid}-cam`);
    const mine = [hostP, phoneP].filter((p): p is Participant => !!p);
    hostHere = mine.length > 0;
    meta = host ? metaRef.current : parseMeta(hostP);
    phoneReady = !!phoneP?.getTrackPublication("camera" as never)?.track;
    for (const p of mine) { const sp = p.getTrackPublication("screen_share" as never); if (sp?.track && !sp.isMuted && !screen) screen = sp.track; }
    // The lecturer's choice decides which camera students see, so switching is instant and nothing is guessed.
    const pref = meta.cam;
    const camFrom = pref === "phone" ? phoneP : pref === "webcam" ? hostP : pref === "off" ? undefined : (phoneP ?? hostP);
    const c = camFrom?.getTrackPublication("camera" as never);
    if (c?.track && !c.isMuted) cam = c.track;
  }
  if (!host && quality === "audio") { screen = undefined; cam = undefined; }
  const hdAllowed = meta.q === "hd";
  const mirror = meta.mirror === true; // the camera picture is flipped like a mirror (never the screen, slides or board)
  const slide = meta.slide || null;
  const board = meta.board || null;
  const slideN = slide ? (host ? slide.n : (slideLocal ?? slide.n)) : 0;
  const main = slide || board ? undefined : screen || cam;
  const people = room ? Array.from(room.remoteParticipants.values()).filter((p) => p.identity !== info?.hostUid && !p.identity.endsWith("-cam")) : [];
  const netQ = room?.localParticipant.connectionQuality || "unknown";
  const canSpeak = !host && !!room?.localParticipant.permissions?.canPublish;
  const micOn = !!room?.localParticipant.isMicrophoneEnabled;

  useEffect(() => { setSlideLocal(null); }, [slide?.id]);

  // A student who sees the board for the first time loads what was already drawn (only if nothing arrived live yet).
  useEffect(() => {
    if (host || !board || loadedBoard.current || !store.isEmpty()) return;
    loadedBoard.current = true;
    api("/api/live/board", userRef.current, { action: "get", meetingId: id }).then((r) => { if (r.board && store.isEmpty()) store.load(r.board); }).catch(() => {});
  }, [host, !!board]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the next two slide pictures ahead of time so flipping feels instant.
  useEffect(() => { if (slide) for (const k of [1, 2]) if (slideN + k <= slide.t) new Image().src = slideUrl(slide.id, slideN + k); }, [slide?.id, slideN, slide?.t]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- actions ----
  const ctl = (action: string, identity?: string) => api("/api/live/control", userRef.current, { meetingId: id, action, identity });
  async function publishMeta(patch: Partial<Meta>) {
    metaRef.current = { ...metaRef.current, ...patch };
    bump();
    await roomRef.current?.localParticipant.setMetadata(JSON.stringify(metaRef.current)).catch(() => setNote("Could not update what students see. Check your connection."));
  }
  const sendCmd = (c: "pause" | "resume" | "restart" | "stop") =>
    roomRef.current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ c })), { reliable: true, topic: "cmd", destinationIdentities: [`${info?.hostUid}-cam`] }).catch(() => {});

  // Point the floating window at what students are looking at: the camera or screen video, or a picture of the slide or whiteboard.
  function pipSource() {
    const el = pipEl.current; if (!el) return;
    if (pipTrack.current) { pipTrack.current.detach(el); pipTrack.current = null; }
    if (pipTimer.current) { clearInterval(pipTimer.current); pipTimer.current = null; }
    const vt = !slide && !board ? (screen || cam) : undefined;
    if (vt) { vt.attach(el); pipTrack.current = vt; el.play().catch(() => {}); return; }
    const cv = pipCv.current || (pipCv.current = document.createElement("canvas"));
    cv.width = 1280; cv.height = 720;
    const g = cv.getContext("2d"); if (!g) return;
    const draw = () => {
      g.fillStyle = "#0a0a0c"; g.fillRect(0, 0, 1280, 720);
      const src: HTMLCanvasElement | HTMLImageElement | null = board ? document.querySelector<HTMLCanvasElement>(".wb-board canvas") : slide ? document.querySelector<HTMLImageElement>(".lv-slide") : null;
      const w = src instanceof HTMLCanvasElement ? src.width : src instanceof HTMLImageElement ? src.naturalWidth : 0;
      const h = src instanceof HTMLCanvasElement ? src.height : src instanceof HTMLImageElement ? src.naturalHeight : 0;
      if (src && w && h) { const r = Math.min(1280 / w, 720 / h); g.drawImage(src, (1280 - w * r) / 2, (720 - h * r) / 2, w * r, h * r); }
      else {
        g.fillStyle = "#26262c"; g.beginPath(); g.arc(640, 330, 90, 0, Math.PI * 2); g.fill();
        g.fillStyle = "#fff"; g.font = "bold 64px system-ui"; g.textAlign = "center"; g.fillText(initials(info?.hostName || "L"), 640, 352);
        g.font = "28px system-ui"; g.fillStyle = "#a8a8b2"; g.fillText(slide || board ? "Loading…" : "Camera off", 640, 480);
      }
    };
    draw(); el.srcObject = cv.captureStream(5); pipTimer.current = setInterval(draw, 400); el.play().catch(() => {});
  }
  const pipReady = async (el: HTMLVideoElement) => { if (el.readyState < 1) await new Promise<void>((res) => { el.addEventListener("loadedmetadata", () => res(), { once: true }); setTimeout(res, 1500); }); };
  async function togglePip() {
    const el = pipEl.current; if (!el) return;
    try {
      if (document.pictureInPictureElement) { await document.exitPictureInPicture(); return; }
      pipSource(); await pipReady(el); await el.requestPictureInPicture();
    } catch { setNote("Picture in picture is not available in this browser."); }
  }
  enterPipRef.current = async () => { // used when the browser asks us to float the class as the person leaves the tab
    const el = pipEl.current; if (!el || document.pictureInPictureElement) return;
    pipSource(); await pipReady(el); await el.requestPictureInPicture().catch(() => {});
  };
  useEffect(() => { setPipSupported(typeof document !== "undefined" && !!document.pictureInPictureEnabled); }, []);
  useEffect(() => {
    const el = pipEl.current; if (!el) return;
    const on = () => setPipOn(true);
    const off = () => { setPipOn(false); if (pipTimer.current) { clearInterval(pipTimer.current); pipTimer.current = null; } };
    el.addEventListener("enterpictureinpicture", on); el.addEventListener("leavepictureinpicture", off);
    return () => { el.removeEventListener("enterpictureinpicture", on); el.removeEventListener("leavepictureinpicture", off); };
  }, []);
  useEffect(() => { if (pipOn) pipSource(); }, [pipOn, main?.sid, !!slide, slide?.id, !!board, !!screen, !!cam]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {}); if (pipTimer.current) clearInterval(pipTimer.current); }, []);
  // Like a video site: tell the browser the class can float, so it can do it by itself when the person switches tab or app (browsers that support it).
  useEffect(() => {
    if (phase !== "live" || typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    try { ms.metadata = new MediaMetadata({ title: info?.title || "GenMeet class", artist: info?.hostName || "Lecturer", artwork: [{ src: "/icon-192.png", sizes: "192x192", type: "image/png" }] }); ms.playbackState = "playing"; } catch { /* ignore */ }
    try { ms.setActionHandler("enterpictureinpicture" as MediaSessionAction, () => { enterPipRef.current(); }); } catch { /* not supported here */ }
    return () => { try { ms.setActionHandler("enterpictureinpicture" as MediaSessionAction, null); } catch { /* ignore */ } };
  }, [phase, info?.title, info?.hostName]);

  function applyQuality() {
    const room = roomRef.current, lk = lkRef.current;
    if (!room || !lk || host) return;
    const q = qualityRef.current;
    const hd = parseMeta(room.remoteParticipants.get(info?.hostUid || "")).q === "hd";
    const target = q === "data" ? lk.VideoQuality.LOW : q === "standard" ? (hd ? lk.VideoQuality.MEDIUM : lk.VideoQuality.HIGH) : q === "hd" ? lk.VideoQuality.HIGH : undefined;
    const dpr = window.devicePixelRatio || 1;
    for (const p of room.remoteParticipants.values()) {
      for (const pub of p.trackPublications.values()) {
        if (pub.kind !== lk.Track.Kind.Video) continue;
        const rp = pub as RemoteTrackPublication;
        if (q === "audio") { rp.setSubscribed(false); continue; }
        rp.setSubscribed(true);
        if (target === undefined) rp.setVideoDimensions({ width: Math.round(window.innerWidth * dpr), height: Math.round(window.innerHeight * dpr) }); // Auto
        else rp.setVideoQuality(target);
      }
    }
  }
  applyQ.current = applyQuality;
  function chooseQuality(q: Q) {
    setQuality(q); qualityRef.current = q; setQOpen(false);
    try { localStorage.setItem("gm_quality", q); } catch { /* storage can be blocked */ }
    applyQuality(); bump();
  }
  const sendWb = useCallback((op: WbOp, reliable: boolean) => {
    roomRef.current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(op)), { reliable, topic: "wb" }).catch(() => {});
  }, []);
  // Keep a saved copy a moment after each change, for people who join late.
  const boardChanged = useCallback(() => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { api("/api/live/board", userRef.current, { meetingId: id, action: "save", board: store.snapshot() }).catch(() => {}); }, 2000);
  }, [id, store]);
  async function toggleBoard() {
    if (metaRef.current.board) { await publishMeta({ board: null }); boardChanged(); return; }
    if (sharing) await toggleShare();
    await publishMeta({ board: { n: 1, t: store.pages.length } });
  }
  const toggleMirror = () => publishMeta({ mirror: !metaRef.current.mirror });
  async function toggleMic() { const n = !mic; setMic(n); await roomRef.current?.localParticipant.setMicrophoneEnabled(n); }
  async function studentMic() {
    try { await roomRef.current?.localParticipant.setMicrophoneEnabled(!micOn); bump(); }
    catch (e) { setNote(camError(e)); }
  }
  // Switch camera source: the new camera is made ready first, then students are told to look at it, then the old one is stopped.
  async function switchCam(mode: "webcam" | "phone" | "off") {
    const lp = roomRef.current?.localParticipant; if (!lp || mode === camMode) return;
    if (mode === "phone") {
      if (!phoneReady) { setNote("Your phone is not connected. Open the GenMeet app, tap “Use phone as camera”, and pick this class."); return; }
      sendCmd("resume");
      await publishMeta({ cam: "phone" });
      await lp.setCameraEnabled(false).catch(() => {});
    } else if (mode === "webcam") {
      try { await withTimeout(lp.setCameraEnabled(true), 10000); } catch (e) { setNote(camError(e)); return; }
      await publishMeta({ cam: "webcam" });
      sendCmd("pause");
    } else {
      await publishMeta({ cam: "off" });
      await lp.setCameraEnabled(false).catch(() => {});
      sendCmd("pause");
    }
    setCamMode(mode); setNote("");
  }
  async function restartCamera() {
    const lp = roomRef.current?.localParticipant; if (!lp) return;
    if (camMode === "phone") { sendCmd("restart"); setNote("Asked your phone to restart its camera."); return; }
    setNote("Restarting your camera…");
    try {
      await lp.setCameraEnabled(false).catch(() => {});
      await new Promise((r) => setTimeout(r, 500));
      await withTimeout(lp.setCameraEnabled(true), 10000);
      if (camMode === "off") { setCamMode("webcam"); await publishMeta({ cam: "webcam" }); }
      setNote("");
    } catch (e) { setNote(camError(e)); }
    bump();
  }
  async function pickDevice(kind: "videoinput" | "audioinput", deviceId: string) {
    try { await roomRef.current?.switchActiveDevice(kind, deviceId); } catch (e) { setNote(camError(e)); }
  }
  async function openSettings() {
    const lk = lkRef.current;
    if (!settings && lk) { setCamList(await lk.Room.getLocalDevices("videoinput").catch(() => [])); setMicList(await lk.Room.getLocalDevices("audioinput").catch(() => [])); }
    setSettings(!settings);
  }
  async function toggleShare() {
    const lp = roomRef.current?.localParticipant; if (!lp) return;
    const n = !sharing;
    try {
      const res = (ceiling === "hd" ? lkRef.current?.ScreenSharePresets.h1080fps15 : lkRef.current?.ScreenSharePresets.h720fps15)?.resolution;
      try { await lp.setScreenShareEnabled(n, n ? { audio: true, contentHint: "detail", resolution: res } : undefined); }
      catch (e) { if (n && (e as { name?: string }).name !== "NotAllowedError") await lp.setScreenShareEnabled(true, { contentHint: "detail", resolution: res }); else throw e; }
      setSharing(n);
      if (n && (slide || board)) await publishMeta({ slide: null, board: null }); // sharing the screen replaces the slides and the board
      setNote("");
    } catch (e) {
      setSharing(false);
      const name = (e as { name?: string }).name;
      setNote(name === "NotAllowedError" ? "Screen sharing was cancelled or blocked. Click Share screen and choose what to share." : `Screen sharing failed: ${e instanceof Error ? e.message : "unknown error"}`);
      console.error("screen share", e);
    }
    bump();
  }
  async function toggleHand() {
    const n = !handUp; setHandUp(n);
    await roomRef.current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ up: n, name: nameRef.current || "Student" })), { reliable: true, topic: "hand" });
  }
  async function startSlides(file: File) {
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) { setNote("Choose a PDF file. In PowerPoint, use Save as PDF first."); return; }
    try {
      const lib = await loadPdfJs();
      const doc = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
      if (doc.numPages > 100) { setNote("Slides can have up to 100 pages. Split the PDF and try again."); return; }
      const set = crypto.randomUUID();
      setPrep({ done: 0, total: doc.numPages });
      let next = 1, done = 0;
      const worker = async () => {
        for (;;) {
          const n = next++; if (n > doc.numPages) return;
          const page = await doc.getPage(n);
          const v0 = page.getViewport({ scale: 1 });
          const vp = page.getViewport({ scale: 1280 / v0.width });
          const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
          const ctx = cv.getContext("2d")!; ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, cv.width, cv.height);
          await page.render({ canvasContext: ctx, viewport: vp }).promise;
          const data = cv.toDataURL("image/jpeg", 0.78).split(",")[1];
          await api("/api/live/slides", userRef.current, { meetingId: id, set, n, total: doc.numPages, w: cv.width, h: cv.height, data });
          done++; setPrep({ done, total: doc.numPages });
        }
      };
      await Promise.all([worker(), worker(), worker()]);
      setPrep(null); setSlideTotal(doc.numPages); setSlidesUi(false);
      if (sharing) await toggleShare();
      await publishMeta({ slide: { id: set, n: 1, t: doc.numPages }, board: null });
    } catch (e) { setPrep(null); setNote(e instanceof Error ? e.message : "Could not prepare the slides."); }
  }
  async function gotoSlide(n: number) {
    const sl = metaRef.current.slide; if (!sl) return;
    const x = Math.max(1, Math.min(sl.t, n)); if (x !== sl.n) await publishMeta({ slide: { ...sl, n: x } });
  }
  const stopSlides = () => publishMeta({ slide: null });
  useEffect(() => {
    if (!host || !slide || board) return;
    const k = (e: KeyboardEvent) => { if (e.key === "ArrowRight" || e.key === "PageDown") gotoSlide(slideN + 1); else if (e.key === "ArrowLeft" || e.key === "PageUp") gotoSlide(slideN - 1); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  async function createPoll() {
    setPollBusy(true);
    try { const r = await api("/api/live/poll", userRef.current, { action: "create", meetingId: id, q: pq, options: popts.filter((o) => o.trim()) }); setPoll(r.poll as Poll); setTally((r.poll as Poll).counts || []); setPq(""); setPopts(["", ""]); }
    catch (e) { setNote(e instanceof Error ? e.message : "Could not start the poll."); }
    setPollBusy(false);
  }
  async function closePoll() {
    setPollBusy(true);
    try { const r = await api("/api/live/poll", userRef.current, { action: "close", meetingId: id }); setPoll(r.poll as Poll); setTally((r.poll as Poll).counts || []); }
    catch (e) { setNote(e instanceof Error ? e.message : "Could not close the poll."); }
    setPollBusy(false);
  }
  async function vote(choice: number) {
    if (!poll) return;
    try { await api("/api/live/poll", userRef.current, { action: "vote", meetingId: id, pollId: poll.id, choice }); setMyVote(choice); }
    catch (e) { setNote(e instanceof Error ? e.message : "Could not record your vote."); }
  }
  async function control(action: string, identity?: string, doneNote?: string) {
    try {
      const r = await ctl(action, identity);
      if (action === "lock" || action === "unlock") setLocked(!!r.locked);
      if (action === "speak" && identity) setHands((h) => { const n = { ...h }; delete n[identity]; return n; });
      if (doneNote) setNote(doneNote);
      bump();
    } catch (e) { setNote(e instanceof Error ? e.message : "That did not work. Try again."); }
  }

  function exit() {
    if (document.pictureInPictureElement) document.exitPictureInPicture().catch(() => {});
    liveStore.close();
    router.replace("/");
  }
  async function leave(end: boolean) {
    if (end) await api("/api/live/end", userRef.current, { meetingId: id }).catch(() => {});
    const r = roomRef.current; roomRef.current = null; r?.disconnect();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    exit();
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

  const body = (() => {
  if (!profile) return null;

  // The class as a small window while someone uses other parts of GenMeet. Sound keeps playing; tap it to open the class again.
  if (phase === "live" && !full) {
    const needVoteMini = !host && poll?.status === "open" && myVote === null;
    return (
      <div className="lv-mini" onClick={() => router.push(`/live/${id}`)} role="button" aria-label="Open the class">
        {board ? <Whiteboard store={store} page={Math.max(0, board.n - 1)} editable={false} />
          : slide ? <img className="lv-video lv-slide" src={slideUrl(slide.id, slideN)} alt="" draggable={false} />
          : main ? <TrackView key={main.sid || "mini"} track={main} fit="cover" mirror={mirror && !screen} />
          : <div className="lv-mini-tile"><div className="lv-avatar sm">{initials(info?.hostName || "L")}</div></div>}
        <span className="lv-mini-live"><i />LIVE</span>
        {needVoteMini && <span className="lv-dot mini" />}
        <div className="lv-mini-bar" onClick={(e) => e.stopPropagation()}>
          {pipSupported && <button className="lv-mini-b" aria-label="Picture in picture" onClick={togglePip}><Ic n="pip" /></button>}
          <button className="lv-mini-b" aria-label="Open the class" onClick={() => router.push(`/live/${id}`)}><Ic n="full" /></button>
          {!host && <button className="lv-mini-b danger" aria-label="Leave class" onClick={() => leave(false)}><Ic n="end" /></button>}
        </div>
      </div>
    );
  }

  // ---------- screens ----------
  if (phase === "loading") return <div className="lv"><div className="lv-center"><div className="lv-spin" /><p>Joining class…</p></div></div>;
  if (phase === "ended") return <div className="lv"><div className="lv-center"><p>{err || "This class has ended."}</p><button className="lv-pill" onClick={exit}>Back to classes</button></div></div>;

  if (phase === "prejoin") {
    return (
      <div className="lv">
        <div className="lv-pre">
          <h1>{info?.resumed ? "Resume your class?" : "Ready to go live?"}</h1>
          <p className="lv-sub">{info?.resumed ? `${info?.title}. This class is already live and the class timer keeps running. Students who are still in it will see you again.` : `${info?.title}. Students are not rung until you press Go live.`}</p>
          {!info?.resumed && <div className="lv-seg"><button className={ceiling === "std" ? "on" : ""} onClick={() => setCeiling("std")}>Standard quality</button><button className={ceiling === "hd" ? "on" : ""} onClick={() => setCeiling("hd")}>HD quality</button></div>}
          {!info?.resumed && <p className="lv-hint">HD needs a stronger internet upload on your side. Students can still choose a smaller picture.</p>}
          <p className="lv-hint">Using a professional camera? Switch on its USB webcam mode, or connect it through an HDMI capture card. It will appear in the camera list below.</p>
          <div className="lv-preview">
            <video ref={pvEl} autoPlay playsInline muted className="lv-video" style={{ objectFit: "cover", transform: "scaleX(-1)" }} />
            {(pvBusy || pvErr) && <div className="lv-over">{pvBusy ? <div style={{ textAlign: "center" }}><div className="lv-spin" style={{ margin: "0 auto 12px" }} />{pvWait && <span>{pvWait}</span>}</div> : <span>{pvErr}</span>}</div>}
          </div>
          <div className="lv-meter" aria-label="Microphone level"><i style={{ width: `${Math.round(level * 100)}%` }} /></div>
          <div className="lv-row">
            <select className="lv-sel" value={vId} onChange={(e) => { setVId(e.target.value); startPreview(e.target.value, aId); }}>{vDevs.length ? vDevs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>) : <option>Camera</option>}</select>
            <select className="lv-sel" value={aId} onChange={(e) => { setAId(e.target.value); startPreview(vId, e.target.value); }}>{aDevs.length ? aDevs.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>) : <option>Microphone</option>}</select>
          </div>
          {err && <div className="lv-err">{err}</div>}
          <div className="lv-row">
            <button className="lv-pill primary" disabled={going || pvBusy || !!pvErr} onClick={() => goLive(true)}>{going ? (info?.resumed ? "Resuming…" : "Going live…") : (info?.resumed ? "Resume class" : "Go live")}</button>
            {pvErr && <button className="lv-pill" disabled={going} onClick={() => startPreview(vId, aId)}>Try again</button>}
            {pvErr && <button className="lv-pill" disabled={going} onClick={() => goLive(false)}>Go live without camera</button>}
            <button className="lv-pill ghost" disabled={going} onClick={exit}>Cancel</button>
          </div>
        </div>
      </div>
    );
  }

  const coverMain = fitCover ?? !screen;
  const hasMic = (p: Participant) => !!p.permissions?.canPublish;
  const openPoll = poll?.status === "open";
  const showPollFab = !host && !!poll && !pollUi;
  const needsVote = !host && openPoll && myVote === null;
  const slideImg = slide ? slideUrl(slide.id, slideN) : "";
  type Act = { key: string; icon: string; label: string; on?: boolean; off?: boolean; badge?: number; run: () => void };
  const pipAct: Act[] = pipSupported ? [{ key: "pip", icon: "pip", label: pipOn ? "Close picture in picture" : "Picture in picture", on: pipOn, run: togglePip }] : [];
  const acts: Act[] = host ? [
    { key: "mic", icon: mic ? "mic" : "micOff", label: mic ? "Mute" : "Unmute", off: !mic, run: toggleMic },
    { key: "cam", icon: camMode === "off" ? "camOff" : "cam", label: camMode === "off" ? "Camera on" : "Camera off", off: camMode === "off", run: () => switchCam(camMode === "off" ? "webcam" : "off") },
    { key: "share", icon: "screen", label: sharing ? "Stop sharing" : "Share screen", on: sharing, run: toggleShare },
    { key: "slides", icon: "slides", label: "Slides", on: !!slide, run: () => setSlidesUi(true) },
    { key: "board", icon: "board", label: "Whiteboard", on: !!board, run: toggleBoard },
    { key: "poll", icon: "poll", label: "Poll", on: openPoll, run: () => setPollUi(!pollUi) },
    { key: "people", icon: "users", label: "People", on: panel, badge: Object.keys(hands).length || undefined, run: () => setPanel(!panel) },
    ...pipAct,
    { key: "gear", icon: "gear", label: "Camera and class settings", on: settings, run: openSettings },
  ] : [
    ...(canSpeak ? [{ key: "speak", icon: micOn ? "mic" : "micOff", label: micOn ? "Mute yourself" : "Speak", on: micOn, run: studentMic }] : []),
    { key: "hand", icon: "hand", label: handUp ? "Lower hand" : "Raise hand", on: handUp, run: toggleHand },
    { key: "quality", icon: "quality", label: "Video quality", on: qOpen, run: () => setQOpen(!qOpen) },
    ...(!slide ? [{ key: "fit", icon: "fit", label: coverMain ? "Fit to screen" : "Fill screen", run: () => setFitCover(!coverMain) }] : []),
    ...pipAct,
    { key: "full", icon: "full", label: "Full screen", run: fullscreen },
  ];
  // How many buttons fit beside the end button. The rest go behind the three-dot button, so nothing needs scrolling.
  const per = vw <= 640 ? 52 : 62;
  const cap = Math.max(2, Math.floor((vw - 28 - 64 - 10 - 16) / per));
  const fits = acts.length <= cap;
  const shown = fits ? acts : acts.slice(0, Math.max(1, cap - 1));
  const rest = fits ? [] : acts.slice(Math.max(1, cap - 1));
  return (
    <div className="lv" onMouseMove={wake} onTouchStart={wake} onClick={() => { if (!host) wake(); }}>
      <div className="lv-stage">
        {board ? (
          <ZoomPan enabled={!host}>
            <Whiteboard store={store} page={Math.max(0, board.n - 1)} editable={host} send={sendWb} onChanged={boardChanged}
              onPageChange={(n) => publishMeta({ board: { n, t: store.pages.length } })} slideBg={slide ? slideUrl(slide.id, slide.n) : null} />
          </ZoomPan>
        ) : slide ? (
          <ZoomPan enabled key={`${slide.id}-${slideN}`}><img className="lv-video lv-slide" src={slideImg} alt={`Slide ${slideN}`} draggable={false} /></ZoomPan>
        ) : main ? (
          screen
            ? <ZoomPan enabled={!host}><TrackView key={main.sid || "main"} track={main} fit={coverMain ? "cover" : "contain"} /></ZoomPan>
            : <TrackView key={main.sid || "main"} track={main} fit={coverMain ? "cover" : "contain"} mirror={mirror} />
        ) : (
          <div className="lv-tile">
            <div className="lv-avatar">{initials(info?.hostName || "L")}</div>
            <p>{host ? (camMode === "phone" ? "Waiting for your phone camera…" : "Your camera is off") : quality === "audio" ? "Audio only. Video is off." : hostHere ? `${info?.hostName} has the camera off` : "Waiting for the lecturer…"}</p>
          </div>
        )}
        {(screen || slide || board) && cam && <div className="lv-pip"><TrackView key={cam.sid || "pip"} track={cam} fit="cover" mirror={mirror} /></div>}
      </div>

      <div className={`lv-top${ui ? "" : " hide"}`}>
        <button className="lv-back" aria-label="Back to GenMeet. The class keeps playing in a small window." title="Back (the class keeps playing)" onClick={() => router.push("/")}><Ic n="back" /></button>
        <span className="lv-live"><i />LIVE</span>
        <div className="lv-title-wrap"><Marquee text={info?.title || ""} /></div>
        <span className="lv-chip">{mmss(now - liveAt)}</span>
        <span className="lv-chip" title="Connection"><span className={`lv-q q-${netQ}`}><i /><i /><i /></span></span>
        {host && <span className="lv-chip">{people.length} watching</span>}
        {host && locked && <span className="lv-chip warn">Locked</span>}
        <img className="lv-logo" src="/icon-192.png" alt="" width={30} height={30} />
      </div>

      {slide && !board && (
        <div className="lv-slidebar" onClick={(e) => e.stopPropagation()}>
          <button className="lv-sb" aria-label="Previous slide" onClick={() => (host ? gotoSlide(slideN - 1) : setSlideLocal(Math.max(1, slideN - 1) === slide.n ? null : Math.max(1, slideN - 1)))}><Ic n="prev" /></button>
          <span>{slideN} / {slide.t}</span>
          <button className="lv-sb" aria-label="Next slide" onClick={() => (host ? gotoSlide(slideN + 1) : setSlideLocal(Math.min(slide.t, slideN + 1) === slide.n ? null : Math.min(slide.t, slideN + 1)))}><Ic n="next" /></button>
          {!host && slideLocal !== null && <button className="lv-sb wide" onClick={() => setSlideLocal(null)}>Back to lecturer</button>}
        </div>
      )}

      {(note || audioBlocked) && (
        <div className="lv-toast">
          {audioBlocked ? <button className="lv-pill primary" onClick={() => { roomRef.current?.startAudio(); setAudioBlocked(false); }}>Tap to turn on sound</button> : <><span>{note}</span>{host && /camera/i.test(note) && <button className="lv-pill small" onClick={restartCamera}>Restart camera</button>}<button className="lv-x" aria-label="Dismiss" onClick={() => setNote("")}><Ic n="close" /></button></>}
        </div>
      )}

      {/* Student poll: a card that can be hidden, and a floating button that brings it back */}
      {!host && poll && pollUi && (
        <div className="lv-poll" onClick={(e) => e.stopPropagation()}>
          <div className="lv-poll-h"><b>{poll.status === "open" ? "Quick poll" : "Poll results"}</b><button className="lv-x" aria-label="Hide poll" onClick={() => setPollUi(false)}><Ic n="close" /></button></div>
          <p className="lv-poll-q">{poll.q}</p>
          {poll.status === "open" && myVote === null && poll.options.map((o, i) => <button key={i} className="lv-opt" onClick={() => vote(i)}>{o}</button>)}
          {poll.status === "open" && myVote !== null && <p className="lv-poll-note">Thanks, your vote is in: <b>{poll.options[myVote]}</b>. Results appear when the lecturer closes the poll.</p>}
          {poll.status === "closed" && poll.options.map((o, i) => { const c = poll.counts || []; const tot = c.reduce((a, b) => a + b, 0) || 1; const pct = Math.round(((c[i] || 0) / tot) * 100); return <div key={i} className={`lv-res${myVote === i ? " mine" : ""}`}><i style={{ width: `${pct}%` }} /><span>{o}</span><b>{pct}%</b></div>; })}
        </div>
      )}
      {showPollFab && <button className="lv-fab" onClick={(e) => { e.stopPropagation(); setPollUi(true); }} aria-label="Open poll"><Ic n="poll" />{needsVote ? "Vote" : "Poll"}{needsVote && <i className="lv-dot" />}</button>}

      <div className={`lv-bar${ui || host ? "" : " hide"}`} onClick={(e) => e.stopPropagation()}>
        {shown.map((a) => <Btn key={a.key} icon={a.icon} label={a.label} on={a.on} off={a.off} badge={a.badge} onClick={a.run} />)}
        {rest.length > 0 && <Btn icon="more" label="More" on={moreOpen} badge={rest.reduce((n, a) => n + (a.badge || 0), 0) || undefined} onClick={() => setMoreOpen(!moreOpen)} />}
        {host ? <Btn icon="end" label="End class" danger onClick={() => setConfirmEnd(true)} /> : <Btn icon="end" label="Leave" danger onClick={() => leave(false)} />}
      </div>

      {moreOpen && rest.length > 0 && (
        <div className="lv-morepop" onClick={(e) => e.stopPropagation()}>
          {rest.map((a) => (
            <button key={a.key} className={`lv-morerow${a.on ? " on" : ""}`} onClick={() => { setMoreOpen(false); a.run(); }}>
              <Ic n={a.icon} /><span>{a.label}</span>{!!a.badge && <b className="lv-badge inline">{a.badge}</b>}
            </button>
          ))}
        </div>
      )}

      {!host && qOpen && (
        <aside className="lv-pop" onClick={(e) => e.stopPropagation()}>
          <div className="lv-side-h"><b>Video quality</b><button className="lv-x" aria-label="Close" onClick={() => setQOpen(false)}><Ic n="close" /></button></div>
          {([["auto", "Auto"], ["data", "Data saver"], ["standard", "Standard"], ...(hdAllowed ? [["hd", "HD"]] : []), ["audio", "Audio only"]] as [Q, string][]).map(([k, label]) => (
            <button key={k} className={`lv-opt${quality === k || (k === "standard" && quality === "hd" && !hdAllowed) ? " pick" : ""}`} onClick={() => chooseQuality(k)}>{label}{quality === k ? "  ✓" : ""}</button>
          ))}
          {quality === "auto" && <p className="lv-note">Auto picks the best picture your connection can handle.</p>}
          {quality === "hd" && <p className="lv-note">HD can stutter if your connection is weak.</p>}
        </aside>
      )}

      {host && settings && (
        <aside className="lv-pop" onClick={(e) => e.stopPropagation()}>
          <div className="lv-side-h"><b>Camera and class</b><button className="lv-x" aria-label="Close" onClick={() => setSettings(false)}><Ic n="close" /></button></div>
          <p className="lv-note">Top quality for this class: {ceiling === "hd" ? "HD" : "Standard"}. Students choose their own quality.</p>
          <small>Camera students see</small>
          <div className="lv-seg">
            {(["webcam", "phone", "off"] as const).map((m) => <button key={m} className={camMode === m ? "on" : ""} onClick={() => switchCam(m)}>{m === "webcam" ? "This computer" : m === "phone" ? "My phone" : "Off"}</button>)}
          </div>
          {camMode !== "phone" && <p className="lv-note">{phoneReady ? "Your phone is connected and ready." : "To use your phone: open the GenMeet app, tap “Use phone as camera”, pick this class."}</p>}
          <small>Camera device</small>
          <select className="lv-sel full" onChange={(e) => pickDevice("videoinput", e.target.value)}>{camList.length ? camList.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>) : <option>No cameras found</option>}</select>
          <p className="lv-note">Using a DSLR, mirrorless camera or camcorder? Switch on its USB webcam mode, or connect it through an HDMI capture card. It then appears in this list.</p>
          <small>Microphone</small>
          <select className="lv-sel full" onChange={(e) => pickDevice("audioinput", e.target.value)}>{micList.length ? micList.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Microphone"}</option>) : <option>No microphones found</option>}</select>
          <button className="lv-pill full" onClick={toggleMirror}>{mirror ? "Mirror camera: on" : "Mirror camera: off"}</button>
          <p className="lv-note">On: you and the students see the same flipped picture, like a mirror. Turn it off if you hold up writing to the camera.</p>
          <button className="lv-pill full" onClick={restartCamera}>Restart camera</button>
          <button className="lv-pill full" onClick={() => control(locked ? "unlock" : "lock", undefined, locked ? "Class unlocked. Students can join." : "Class locked. No new students can join.")}>{locked ? "Unlock class" : "Lock class"}</button>
        </aside>
      )}

      {host && panel && (
        <aside className="lv-side">
          <div className="lv-side-h"><b>People ({people.length})</b><button className="lv-x" aria-label="Close" onClick={() => setPanel(false)}><Ic n="close" /></button></div>
          {Object.keys(hands).length > 0 && <small>Hands up</small>}
          {people.filter((p) => hands[p.identity]).map((p) => <div className="lv-person" key={p.identity}><span>✋ {p.name || "Student"}</span><button className="lv-mini primary" onClick={() => control("speak", p.identity, `${p.name || "Student"} can speak now.`)}>Let speak</button></div>)}
          <small>Everyone</small>
          {people.length ? people.filter((p) => !hands[p.identity]).map((p) => (
            <div className="lv-person" key={p.identity}>
              <span>{p.name || "Student"}{hasMic(p) ? " 🎤" : ""}</span>
              <span className="lv-acts">
                {hasMic(p) && <button className="lv-mini" onClick={() => control("mute", p.identity)}>Mute</button>}
                <button className="lv-mini danger" onClick={() => { if (window.confirm(`Remove ${p.name || "this student"} from the class?`)) control("remove", p.identity, `${p.name || "Student"} was removed.`); }}>Remove</button>
              </span>
            </div>
          )) : <p className="mute">No one yet</p>}
          <button className="lv-pill full" onClick={() => control(locked ? "unlock" : "lock", undefined, locked ? "Class unlocked. Students can join." : "Class locked. No new students can join.")}><Ic n="lock" />{locked ? " Unlock class" : " Lock class"}</button>
        </aside>
      )}

      {host && slidesUi && (
        <div className="lv-modal" onClick={() => !prep && setSlidesUi(false)}>
          <div className="lv-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>Slides</h3>
            {prep ? (<><p>Preparing page {Math.min(prep.done + 1, prep.total)} of {prep.total}…</p><div className="lv-meter"><i style={{ width: `${Math.round((prep.done / prep.total) * 100)}%` }} /></div></>) : slide ? (<>
              <p>Page {slideN} of {slide.t}. Use the arrow keys or the buttons on the screen to move.</p>
              <div className="lv-row" style={{ justifyContent: "center" }}><button className="lv-pill" onClick={() => setSlidesUi(false)}>Keep showing</button><button className="lv-pill danger" onClick={() => { stopSlides(); setSlidesUi(false); }}>Stop slides</button></div>
            </>) : (<>
              <p>Choose a PDF. Students get sharp pages they can zoom, using very little data. In PowerPoint, use Save as PDF first.</p>
              <label className="lv-pill primary" style={{ display: "inline-block", cursor: "pointer" }}>Choose PDF<input type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) startSlides(f); }} /></label>
            </>)}
          </div>
        </div>
      )}

      {host && pollUi && (
        <div className="lv-modal" onClick={() => setPollUi(false)}>
          <div className="lv-dialog left" onClick={(e) => e.stopPropagation()}>
            <h3>Quick poll</h3>
            {poll && (
              <div className="lv-pollbox">
                <p className="lv-poll-q">{poll.q}</p>
                {poll.options.map((o, i) => { const c = poll.status === "closed" ? poll.counts || [] : tally; const tot = c.reduce((a, b) => a + b, 0) || 1; const pct = Math.round(((c[i] || 0) / tot) * 100); return <div key={i} className="lv-res"><i style={{ width: `${pct}%` }} /><span>{o}</span><b>{c[i] || 0}</b></div>; })}
                {openPoll ? <button className="lv-pill danger full" disabled={pollBusy} onClick={closePoll}>Close poll and show results to students</button> : <p className="lv-poll-note">Poll closed. Results were shown to students.</p>}
              </div>
            )}
            {(!poll || !openPoll) && (<>
              <p className="lv-sub">{poll ? "Start a new poll" : "Ask the class a question. It pops up on their screens."}</p>
              <input className="lv-in" placeholder="Question" value={pq} maxLength={200} onChange={(e) => setPq(e.target.value)} />
              {popts.map((o, i) => <input key={i} className="lv-in" placeholder={`Option ${i + 1}`} value={o} maxLength={80} onChange={(e) => setPopts(popts.map((x, j) => (j === i ? e.target.value : x)))} />)}
              <div className="lv-row">
                {popts.length < 5 && <button className="lv-pill" onClick={() => setPopts([...popts, ""])}>Add option</button>}
                <button className="lv-pill primary" disabled={pollBusy || !pq.trim() || popts.filter((x) => x.trim()).length < 2} onClick={createPoll}>Send poll</button>
              </div>
            </>)}
            <div className="lv-row"><button className="lv-pill ghost" onClick={() => setPollUi(false)}>Close</button></div>
          </div>
        </div>
      )}

      {confirmEnd && (
        <div className="lv-modal" onClick={() => setConfirmEnd(false)}>
          <div className="lv-dialog" onClick={(e) => e.stopPropagation()}>
            <h3>End class for everyone?</h3><p>Students will be disconnected.</p>
            <div className="lv-row" style={{ justifyContent: "center" }}><button className="lv-pill" onClick={() => setConfirmEnd(false)}>Keep going</button><button className="lv-pill danger" onClick={() => leave(true)}>End class</button></div>
          </div>
        </div>
      )}
    </div>
  );
  })();
  return (
    <>
      <div ref={audioBox} style={{ display: "none" }} />
      <video ref={pipEl} muted playsInline style={{ position: "fixed", right: 0, bottom: 0, width: 2, height: 2, opacity: 0, pointerEvents: "none" }} />
      {body}
    </>
  );
}

export default function LiveHost() {
  const s = useLiveStore();
  if (!s.id) return null;
  return <LiveRoom key={s.id} id={s.id} />;
}
