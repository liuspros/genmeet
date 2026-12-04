import { getAdminDb } from "@/lib/admin";

export async function GET(_req: Request, { params }: { params: { set: string; n: string } }) {
  const { set, n } = params;
  if (!/^[a-f0-9-]{36}$/.test(set) || !/^\d{1,3}$/.test(n)) return new Response("Not found", { status: 404 });
  const snap = await getAdminDb().doc(`liveSlides/${set}_${Number(n)}`).get();
  const d = snap.data();
  if (!d?.data) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(d.data as Buffer), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, s-maxage=31536000, immutable" },
  });
}
