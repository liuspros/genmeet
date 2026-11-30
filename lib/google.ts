// Small helpers for calling Google with a lecturer's access token.
export async function tokenEmail(token: string) {
  const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
  return r?.email ? String(r.email).toLowerCase() : "";
}

export async function gget(url: string, token: string) {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) throw new Error(`Google said ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r.json();
}

// Meet recommends the space id over the meeting code, which can be reused. Older classes fall back to the code.
export function recordFilter(m: { spaceName?: string; link: string }) {
  const code = String(m.link).split("?")[0].split("/").pop() || "";
  return m.spaceName ? `space.name="${m.spaceName}"` : `space.meeting_code="${code}"`;
}

export async function listRecords(m: { spaceName?: string; link: string }, token: string, start: number, end: number) {
  const d = await gget(`https://meet.googleapis.com/v2/conferenceRecords?filter=${encodeURIComponent(recordFilter(m))}`, token);
  const recs: { name: string; startTime: string }[] = d.conferenceRecords || [];
  return recs.filter((r) => { const t = Date.parse(r.startTime); return t >= start - 3600000 && t <= end + 10800000; });
}
