"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import type { Participant, Room, Track } from "livekit-client";
import { useUser } from "@/lib/useUser";
import { api } from "@/lib/flow";

type Hands = Record<string, string>;

// Plays one LiveKit video track inside a <video> element.
function TrackView({ track, fit }: { track: Track; fit: "cover" | "contain" }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => { track.detach(el); };
  }, [track]);
  return <video ref={ref} autoPlay playsInline muted style={{ width: "100%", height: "100%", objectFit: fit, background: "#000" }} />;
}

export default function LiveRoom() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { user, profile, loading } = useUser();
  const roomRef = useRef<Room | null>(null);
  const [, setTick] = useState(0);
  const bump = useCallback(() => setTick((n) => n + 1), []);
  const [status, setStatus] = useState("Joining class…");
  const [err, setErr] = useState("");
  const [host, setHost] = useState(false);
  const [hostUid, setHostUid] = useState("");
  const [title, setTitle] = useState("");
  const [mic, setMic] = useState(true);
  const [camMode, setCamMode] = useState<"webcam" | "phone" | "off">("webcam");
  const [sharing, setSharing] = useState(false);
  const [hands, setHands] = useState<Hands>({});
  const [handUp, setHandUp] = useState(false);
  const [fitCover, setFitCover] = useState<boolean | null>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [ending, setEnding] = useState(false);

  useEffect(() => { if (!loading && (!user || !profile)) router.replace("/login"); }, [loading, user, profile, router]);

  useEffect(() => {
    if (!user || !profile) return;
    let dead = false;
    (async () => {
      try {
        const lk = await import("livekit-client");
        const d = await api("/api/live/token", user, { meetingId: id });
        if (dead) return;
        const isHost = d.role === "host";
        setHost(isHost); setHostUid(d.hostUid); setTitle(d.title);
        const room = new lk.Room({
          adaptiveStream: true, dynacast: true,
          videoCaptureDefaults: { resolution: lk.VideoPresets.h540.resolution },
          // Light on data and on weak laptops: one quality layer, 540p, 24 fps. Screen share is sharp but slow (notes do not move fast).
          publishDefaults: { simulcast: false, videoEncoding: { maxBitrate: 800_000, maxFramerate: 24 }, screenShareEncoding: { maxBitrate: 1_500_000, maxFramerate: 15 } },
        });
        roomRef.current = room;
        const E = lk.RoomEvent;
        [E.TrackSubscribed, E.TrackUnsubscribed, E.TrackMuted, E.TrackUnmuted, E.LocalTrackPublished, E.LocalTrackUnpublished,
          E.ParticipantConnected, E.ParticipantDisconnected, E.ConnectionQualityChanged, E.Reconnecting, E.Reconnected].forEach((e) => room.on(e, bump));
        room.on(E.Disconnected, () => { if (!dead) setStatus("Disconnected from class."); });
        room.on(E.DataReceived, (payload: Uint8Array, p?: Participant, _k?: unknown, topic?: string) => {
          if (topic !== "hand" || !p) return;
          try {
            const m = JSON.parse(new TextDecoder().decode(payload));
            setHands((h) => { const n = { ...h }; if (m.up) n[p.identity] = String(m.name || "Student"); else delete n[p.identity]; return n; });
          } catch { /* ignore */ }
        });
        await room.connect(d.url, d.token);
        if (dead) { room.disconnect(); return; }
        setStatus("");
        if (isHost) {
          await room.localParticipant.setMicrophoneEnabled(true).catch(() => setErr("Microphone is blocked. Allow it in the browser address bar."));
          await room.localParticipant.setCameraEnabled(true).catch(() => setErr("Camera is blocked. Allow it in the browser address bar."));
          setDevices(await lk.Room.getLocalDevices("videoinput").catch(() => []));
        }
        bump();
      } catch (x) { if (!dead) { setErr(x instanceof Error ? x.message : "Could not join."); setStatus(""); } }
    })();
    return () => { dead = true; const r = roomRef.current; roomRef.current = null; r?.disconnect(); };
  }, [user, profile, id, bump]);

  // Work out what students see: shared screen big, lecturer camera small; otherwise just the camera.
  const room = roomRef.current;
  const stage = useMemo(() => {
    if (!room || !hostUid) return { screen: undefined as Track | undefined, cam: undefined as Track | undefined };
    const all: Participant[] = [room.localParticipant, ...Array.from(room.remoteParticipants.values())];
    const mine = all.filter((p) => p.identity === hostUid || p.identity === `${hostUid}-cam`);
    let screen: Track | undefined, cam: Track | undefined;
    for (const p of mine) {
      const s = p.getTrackPublication("screen_share" as never);
      if (s && s.track && !s.isMuted && !screen) screen = s.track;
    }
    const phone = mine.find((p) => p.identity === `${hostUid}-cam`);
    const order = phone ? [phone, ...mine.filter((p) => p !== phone)] : mine;
    for (const p of order) {
      const c = p.getTrackPublication("camera" as never);
      if (c && c.track && !c.isMuted && !cam) cam = c.track;
    }
    return { screen, cam };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, hostUid, status, ending, camMode, sharing, mic, handUp, Object.keys(hands).length, room?.remoteParticipants.size]);

  async function toggleMic() { const n = !mic; setMic(n); await roomRef.current?.localParticipant.setMicrophoneEnabled(n); }
  async function setCam(mode: "webcam" | "phone" | "off") {
    setCamMode(mode);
    await roomRef.current?.localParticipant.setCameraEnabled(mode === "webcam").catch(() => setErr("Camera is blocked. Allow it in the browser address bar."));
    bump();
  }
  async function pickDevice(deviceId: string) { await roomRef.current?.switchActiveDevice("videoinput", deviceId); }
  async function toggleShare() {
    const lp = roomRef.current?.localParticipant;
    if (!lp) return;
    try { const n = !sharing; await lp.setScreenShareEnabled(n, n ? { audio: true } : undefined); setSharing(n); }
    catch { setSharing(false); } // the lecturer closed the picker
    bump();
  }
  async function toggleHand() {
    const n = !handUp; setHandUp(n);
    await roomRef.current?.localParticipant.publishData(new TextEncoder().encode(JSON.stringify({ up: n, name: profile?.name || "Student" })), { reliable: true, topic: "hand" });
  }
  async function leave(end: boolean) {
    if (end && !window.confirm("End class for everyone?")) return;
    setEnding(true);
    if (end) await api("/api/live/end", user, { meetingId: id }).catch(() => {});
    const r = roomRef.current; roomRef.current = null; r?.disconnect();
    router.replace("/");
  }

  if (!profile) return null;
  const watching = room ? Array.from(room.remoteParticipants.values()).filter((p) => p.identity !== hostUid && !p.identity.endsWith("-cam")).length : 0;
  const coverMain = fitCover ?? !stage.screen;
  const main = stage.screen || stage.cam;

  return (
    <div className="live">
      <div className="live-stage">
        {main ? <TrackView key={main.sid || "main"} track={main} fit={coverMain ? "cover" : "contain"} />
          : <div className="live-wait">{status || err || (host ? "Starting camera…" : "Waiting for the lecturer…")}</div>}
        {stage.screen && stage.cam && <div className="live-pip"><TrackView key={stage.cam.sid || "pip"} track={stage.cam} fit="cover" /></div>}
        <div className="live-top"><span className="live-badge">LIVE</span><b>{title}</b><span style={{ marginLeft: "auto", opacity: 0.8 }}>{host ? `${watching} watching` : ""}</span></div>
        {(status || err) && main && <div className="live-msg">{status || err}</div>}
      </div>

      <div className="live-bar">
        {host ? (<>
          <button className={`live-btn ${mic ? "" : "off"}`} onClick={toggleMic}>{mic ? "Mic on" : "Mic off"}</button>
          <select className="live-btn" value={camMode} onChange={(e) => setCam(e.target.value as "webcam" | "phone" | "off")}>
            <option value="webcam">Camera: this computer</option><option value="phone">Camera: my phone</option><option value="off">Camera: off</option>
          </select>
          {camMode === "webcam" && devices.length > 1 && <select className="live-btn" onChange={(e) => pickDevice(e.target.value)}>{devices.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Camera"}</option>)}</select>}
          <button className={`live-btn ${sharing ? "on" : ""}`} onClick={toggleShare}>{sharing ? "Stop sharing" : "Share screen"}</button>
          <button className="live-btn end" onClick={() => leave(true)} disabled={ending}>End class</button>
        </>) : (<>
          <button className={`live-btn ${handUp ? "on" : ""}`} onClick={toggleHand}>{handUp ? "Lower hand" : "Raise hand"}</button>
          <button className="live-btn" onClick={() => setFitCover(!coverMain)}>{coverMain ? "Fit to screen" : "Fill screen"}</button>
          <button className="live-btn end" onClick={() => leave(false)}>Leave</button>
        </>)}
      </div>

      {host && (
        <aside className="live-side">
          <h3>Class</h3>
          <p>{watching} watching</p>
          {Object.keys(hands).length > 0 && (<><h3>Hands up</h3>{Object.entries(hands).map(([k, n]) => <p key={k}>✋ {n}</p>)}</>)}
          {camMode === "phone" && <p className="note">Open the GenMeet app on your phone, tap “Use phone as camera”, and pick this class. {stage.cam ? "Phone camera is connected." : "Waiting for the phone…"}</p>}
          <p className="note">Tip: share the window with your notes, then scroll. Students see it full-screen with your camera in the corner.</p>
        </aside>
      )}
    </div>
  );
}
