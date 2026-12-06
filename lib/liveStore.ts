import { useSyncExternalStore } from "react";

// Which live class is open right now. The class lives at the top of the app (components/LiveHost),
// so it keeps playing while someone browses other pages, shown as a small window.
type S = { id: string | null };
let state: S = { id: null };
const server: S = { id: null };
const subs = new Set<() => void>();
const set = (s: S) => { state = s; subs.forEach((f) => f()); };

export const liveStore = {
  open(id: string) { if (state.id !== id) set({ id }); },
  close() { if (state.id) set({ id: null }); },
  get: () => state,
  subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
};
export const useLiveStore = () => useSyncExternalStore(liveStore.subscribe, liveStore.get, () => server);
