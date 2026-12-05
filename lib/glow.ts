// A small switchboard for the screen-edge glow. Anything can ask for it:
//   glow.once()       the 4 second welcome glow (app start)
//   glow.pulse()      a short glow (tapping a message box)
//   glow.hold(id) / glow.release(id)   stays on until released (joining a live class)
type Fn = () => void;
const holds = new Set<string>();
const subs = new Set<Fn>();
let until = 0;
const emit = () => subs.forEach((f) => f());

export const glow = {
  once() { until = Math.max(until, Date.now() + 4000); emit(); },
  pulse() { until = Math.max(until, Date.now() + 2200); emit(); },
  hold(id: string) { holds.add(id); emit(); },
  release(id: string) { holds.delete(id); emit(); },
  wanted() { return holds.size > 0 || Date.now() < until; },
  holding() { return holds.size > 0; },
  msLeft() { return Math.max(0, until - Date.now()); },
  subscribe(f: Fn) { subs.add(f); return () => { subs.delete(f); }; },
};
