import { AccessToken, RoomServiceClient } from "livekit-server-sdk";

export const liveConfigured = () => !!(process.env.LIVEKIT_URL && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET);
const cfg = () => ({ url: process.env.LIVEKIT_URL!, key: process.env.LIVEKIT_API_KEY!, secret: process.env.LIVEKIT_API_SECRET! });

// Room token. Students get canPublish=false, so camera, mic and screen share are impossible for them.
export async function roomToken(opts: { room: string; uid: string; name: string; host: boolean }) {
  const { url, key, secret } = cfg();
  const at = new AccessToken(key, secret, { identity: opts.uid, name: opts.name, ttl: "4h" });
  at.addGrant({ roomJoin: true, room: opts.room, canSubscribe: true, canPublish: opts.host, canPublishData: true, roomAdmin: opts.host });
  return { url, token: await at.toJwt() };
}

export async function closeRoom(room: string) {
  const { url, key, secret } = cfg();
  await new RoomServiceClient(url, key, secret).deleteRoom(room).catch(() => {}); // room may already be empty
}
