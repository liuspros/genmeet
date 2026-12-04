import { AccessToken, DataPacket_Kind, EgressClient, EncodedFileOutput, EncodedFileType, RoomServiceClient, S3Upload, TrackSource, WebhookReceiver } from "livekit-server-sdk";

export const liveConfigured = () => !!(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
const cfg = () => ({ url: process.env.LIVEKIT_URL!, key: process.env.LIVEKIT_API_KEY!, secret: process.env.LIVEKIT_API_SECRET! });
const httpUrl = () => cfg().url.replace(/^wss:/, "https:").replace(/^ws:/, "http:");

export type LiveRole = "host" | "camera" | "student";

// Room token. Students get canPublish=false, so camera, mic and screen share are impossible for them.
// "camera" is the lecturer's phone acting as a second camera: it can publish, but cannot admin the room.
export async function roomToken(opts: { room: string; uid: string; name: string; role: LiveRole }) {
  const { url, key, secret } = cfg();
  const cam = opts.role === "camera";
  const at = new AccessToken(key, secret, { identity: cam ? `${opts.uid}-cam` : opts.uid, name: cam ? `${opts.name} (camera)` : opts.name, ttl: "4h" });
  at.addGrant({
    roomJoin: true, room: opts.room, canSubscribe: true,
    canPublish: opts.role !== "student", canPublishData: true, roomAdmin: opts.role === "host",
    canUpdateOwnMetadata: opts.role === "host", // the lecturer announces which camera and slide students should see
  });
  return { url, token: await at.toJwt() };
}

export async function closeRoom(room: string) {
  await new RoomServiceClient(httpUrl(), cfg().key, cfg().secret).deleteRoom(room).catch(() => {}); // room may already be empty
}

export const webhookReceiver = () => new WebhookReceiver(cfg().key, cfg().secret);

// ---- Recording (optional). Needs an S3-compatible bucket (Cloudflare R2, AWS S3, ...). ----
export const recordingConfigured = () => !!(process.env.S3_BUCKET && process.env.S3_ACCESS_KEY && process.env.S3_SECRET && process.env.S3_PUBLIC_BASE);

export async function startRecording(room: string) {
  const { key, secret } = cfg();
  const file = new EncodedFileOutput({
    fileType: EncodedFileType.MP4,
    filepath: `recordings/${room}.mp4`,
    output: { case: "s3", value: new S3Upload({
      accessKey: process.env.S3_ACCESS_KEY!, secret: process.env.S3_SECRET!, bucket: process.env.S3_BUCKET!,
      region: process.env.S3_REGION || "auto", endpoint: process.env.S3_ENDPOINT || "", forcePathStyle: !!process.env.S3_ENDPOINT,
    }) },
  });
  const info = await new EgressClient(httpUrl(), key, secret).startRoomCompositeEgress(room, { file }, { layout: "speaker" });
  return info.egressId;
}

export const recordingUrl = (room: string) => `${process.env.S3_PUBLIC_BASE!.replace(/\/$/, "")}/recordings/${room}.mp4`;

const rooms = () => new RoomServiceClient(httpUrl(), cfg().key, cfg().secret);

// Send a small JSON message to everyone in the room, or only to some people.
export async function sendJson(room: string, obj: unknown, topic: string, identities?: string[]) {
  await rooms().sendData(room, new TextEncoder().encode(JSON.stringify(obj)), DataPacket_Kind.RELIABLE, { topic, destinationIdentities: identities });
}

// Class controls. A student can only speak while the lecturer has allowed it.
export const allowSpeak = (room: string, identity: string) =>
  rooms().updateParticipant(room, identity, undefined, { canPublish: true, canSubscribe: true, canPublishData: true, canPublishSources: [TrackSource.MICROPHONE] });
export const stopSpeak = (room: string, identity: string) =>
  rooms().updateParticipant(room, identity, undefined, { canPublish: false, canSubscribe: true, canPublishData: true, canPublishSources: [] });
export const kick = (room: string, identity: string) => rooms().removeParticipant(room, identity);
