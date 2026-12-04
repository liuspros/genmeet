// Whiteboard model, shared by the lecturer and the students.
// Everything is drawn in a fixed 1600 x 900 space and scaled to the screen, so every device sees the same board.
export const W = 1600;
export const H = 900;

export type Kind = "pen" | "hl" | "line" | "rect" | "ell" | "text";
// pts for pen and marker: flat list of x, y, pressure(0 to 100) triples. a: two corners for line, box and circle.
export type WbObj = { id: string; k: Kind; c: string; w: number; pts?: number[]; a?: [number, number, number, number]; tx?: string; x?: number; y?: number };
export type Page = { objs: WbObj[]; bg?: string };
export type Board = { pages: Page[] };

export type WbOp =
  | { t: "pt"; p: number; id: string; k: Kind; c: string; w: number; pts: number[] }   // more points of a stroke being drawn
  | { t: "end"; p: number; id: string }                                                // the stroke is finished
  | { t: "add"; p: number; o: WbObj }                                                  // a finished shape or text
  | { t: "del"; p: number; ids: string[] }
  | { t: "clear"; p: number }
  | { t: "bg"; p: number; bg: string | null }
  | { t: "pages"; n: number }
  | { t: "laser"; x: number; y: number; on: boolean };

export class BoardStore {
  pages: Page[] = [{ objs: [] }];
  live = new Map<string, WbObj & { p: number }>(); // strokes other people are drawing right now
  laser: { x: number; y: number; at: number; on: boolean } | null = null;
  version = 0;
  private subs = new Set<() => void>();

  subscribe(fn: () => void) { this.subs.add(fn); return () => { this.subs.delete(fn); }; }
  emit() { this.version++; this.subs.forEach((f) => f()); }
  isEmpty() { return this.pages.length === 1 && !this.pages[0].objs.length && !this.pages[0].bg && !this.live.size; }
  ensure(p: number) { while (this.pages.length <= p) this.pages.push({ objs: [] }); }
  snapshot(): Board { return { pages: this.pages.map((pg) => ({ objs: pg.objs, ...(pg.bg ? { bg: pg.bg } : {}) })) }; }
  load(b: Board) { this.pages = b.pages?.length ? b.pages.map((pg) => ({ objs: pg.objs || [], bg: pg.bg })) : [{ objs: [] }]; this.live.clear(); this.emit(); }

  apply(op: WbOp) {
    switch (op.t) {
      case "pt": {
        const cur = this.live.get(op.id) || { id: op.id, k: op.k, c: op.c, w: op.w, pts: [], p: op.p };
        cur.pts = (cur.pts || []).concat(op.pts);
        this.live.set(op.id, cur);
        break;
      }
      case "end": {
        const cur = this.live.get(op.id);
        if (cur) { this.ensure(op.p); const { p: _p, ...o } = cur; void _p; this.pages[op.p].objs.push(o); this.live.delete(op.id); }
        break;
      }
      case "add": this.ensure(op.p); if (!this.pages[op.p].objs.some((o) => o.id === op.o.id)) this.pages[op.p].objs.push(op.o); this.live.delete(op.o.id); break;
      case "del": this.ensure(op.p); this.pages[op.p].objs = this.pages[op.p].objs.filter((o) => !op.ids.includes(o.id)); break;
      case "clear": this.ensure(op.p); this.pages[op.p].objs = []; break;
      case "bg": this.ensure(op.p); this.pages[op.p].bg = op.bg || undefined; break;
      case "pages": this.ensure(op.n - 1); break;
      case "laser": this.laser = { x: op.x, y: op.y, at: Date.now(), on: op.on }; break;
    }
    this.emit();
  }
}

// ---------- drawing ----------
const mid = (a: number, b: number) => (a + b) / 2;
export const textSize = (w: number) => 24 + w * 6;

export function drawObj(ctx: CanvasRenderingContext2D, o: WbObj) {
  ctx.save();
  ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = o.c; ctx.fillStyle = o.c;
  if ((o.k === "pen" || o.k === "hl") && o.pts) {
    const p = o.pts, n = p.length / 3;
    if (o.k === "hl") {
      ctx.globalAlpha = 0.35; ctx.lineWidth = o.w * 4; ctx.beginPath(); ctx.moveTo(p[0], p[1]);
      for (let i = 1; i < n; i++) ctx.lineTo(p[i * 3], p[i * 3 + 1]);
      if (n === 1) ctx.lineTo(p[0] + 0.1, p[1]);
      ctx.stroke();
    } else if (n === 1) {
      ctx.beginPath(); ctx.arc(p[0], p[1], (o.w * (0.4 + 1.2 * (p[2] / 100))) / 2, 0, Math.PI * 2); ctx.fill();
    } else {
      // Smooth curve through the points. Thickness follows pen pressure (a mouse has a steady pressure).
      for (let i = 1; i < n; i++) {
        const x0 = i === 1 ? p[0] : mid(p[(i - 1) * 3], p[i * 3]), y0 = i === 1 ? p[1] : mid(p[(i - 1) * 3 + 1], p[i * 3 + 1]);
        const x1 = i === n - 1 ? p[i * 3] : mid(p[i * 3], p[(i + 1) * 3]), y1 = i === n - 1 ? p[i * 3 + 1] : mid(p[i * 3 + 1], p[(i + 1) * 3 + 1]);
        ctx.lineWidth = o.w * (0.4 + 1.2 * (p[i * 3 + 2] / 100));
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(p[i * 3], p[i * 3 + 1], x1, y1); ctx.stroke();
      }
    }
  } else if (o.a) {
    const [x1, y1, x2, y2] = o.a;
    ctx.lineWidth = o.w;
    ctx.beginPath();
    if (o.k === "line") { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); }
    else if (o.k === "rect") ctx.rect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    else ctx.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max(Math.abs(x2 - x1) / 2, 0.5), Math.max(Math.abs(y2 - y1) / 2, 0.5), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (o.k === "text" && o.tx != null) {
    const s = textSize(o.w);
    ctx.font = `${s}px system-ui, sans-serif`; ctx.textBaseline = "top";
    o.tx.split("\n").forEach((line, i) => ctx.fillText(line, o.x || 0, (o.y || 0) + i * s * 1.2));
  }
  ctx.restore();
}

const segDist = (px: number, py: number, x1: number, y1: number, x2: number, y2: number) => {
  const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l2)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
};

// Does the eraser at (x, y) touch this object?
export function hit(o: WbObj, x: number, y: number, r: number): boolean {
  if ((o.k === "pen" || o.k === "hl") && o.pts) {
    const p = o.pts, n = p.length / 3, rr = r + o.w * (o.k === "hl" ? 2 : 1);
    if (n === 1) return Math.hypot(x - p[0], y - p[1]) <= rr;
    for (let i = 1; i < n; i++) if (segDist(x, y, p[(i - 1) * 3], p[(i - 1) * 3 + 1], p[i * 3], p[i * 3 + 1]) <= rr) return true;
    return false;
  }
  if (o.a) {
    const [x1, y1, x2, y2] = o.a, rr = r + o.w;
    if (o.k === "line") return segDist(x, y, x1, y1, x2, y2) <= rr;
    if (o.k === "rect") {
      const l = Math.min(x1, x2), t = Math.min(y1, y2), rt = Math.max(x1, x2), b = Math.max(y1, y2);
      return segDist(x, y, l, t, rt, t) <= rr || segDist(x, y, rt, t, rt, b) <= rr || segDist(x, y, rt, b, l, b) <= rr || segDist(x, y, l, b, l, t) <= rr;
    }
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2, rx = Math.abs(x2 - x1) / 2 + 0.5, ry = Math.abs(y2 - y1) / 2 + 0.5;
    const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
    return Math.abs(d - 1) * Math.min(rx, ry) <= rr;
  }
  if (o.k === "text" && o.tx != null) {
    const s = textSize(o.w), lines = o.tx.split("\n"), wd = Math.max(...lines.map((l) => l.length)) * s * 0.55;
    return x >= (o.x || 0) - r && x <= (o.x || 0) + wd + r && y >= (o.y || 0) - r && y <= (o.y || 0) + lines.length * s * 1.2 + r;
  }
  return false;
}
