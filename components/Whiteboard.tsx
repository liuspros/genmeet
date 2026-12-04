"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { BoardStore, H, Kind, W, WbObj, WbOp, drawObj, hit, textSize } from "@/lib/whiteboard";

type Tool = "pen" | "hl" | "eraser" | "line" | "rect" | "ell" | "text" | "laser";
type Hist = { t: "add"; p: number; o: WbObj } | { t: "del"; p: number; objs: WbObj[] } | { t: "clear"; p: number; objs: WbObj[] };
const COLORS = ["#111111", "#2a5bff", "#e5484d", "#16a34a", "#f59e0b", "#8b5cf6"];
const SIZES = [3, 6, 11];
const TOOLS: [Tool, string][] = [["pen", "Pen"], ["hl", "Marker"], ["eraser", "Eraser"], ["line", "Line"], ["rect", "Box"], ["ell", "Circle"], ["text", "Text"], ["laser", "Laser"]];
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

// The whiteboard. The lecturer draws (mouse, touch, pen or drawing tablet); students only watch.
export default function Whiteboard({ store, page, editable, send, onPageChange, onChanged, slideBg }: {
  store: BoardStore; page: number; editable: boolean;
  send?: (op: WbOp, reliable: boolean) => void;
  onPageChange?: (n: number) => void; onChanged?: () => void; slideBg?: string | null;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const cv = useRef<HTMLCanvasElement>(null);
  const cache = useRef<HTMLCanvasElement | null>(null);
  const cacheKey = useRef("");
  const imgs = useRef(new Map<string, HTMLImageElement>());
  const raf = useRef(0);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [tool, setTool] = useState<Tool>("pen");
  const [color, setColor] = useState(COLORS[0]);
  const [size, setSize] = useState(1);
  const [, setTick] = useState(0);
  const [textAt, setTextAt] = useState<{ x: number; y: number } | null>(null);
  const [textVal, setTextVal] = useState("");
  const undo = useRef<Hist[]>([]);
  const redo = useRef<Hist[]>([]);
  const cur = useRef<WbObj | null>(null);
  const pending = useRef<number[]>([]);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastPen = useRef(0);
  const erased = useRef<WbObj[]>([]);
  const lastLaser = useRef(0);
  const w = SIZES[size];

  // Fit a 16:9 board inside the available space.
  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const fit = () => { const cw = el.clientWidth, ch = el.clientHeight; const s = Math.min(cw / W, ch / H); setBox({ w: Math.floor(W * s), h: Math.floor(H * s) }); };
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, []);

  const bgImage = useCallback((url: string | undefined) => {
    if (!url) return null;
    let im = imgs.current.get(url);
    if (!im) { im = new Image(); im.onload = () => schedule(); im.src = url; imgs.current.set(url, im); }
    return im.complete && im.naturalWidth ? im : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const paint = useCallback(() => {
    raf.current = 0;
    const c = cv.current; if (!c || !box.w) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (c.width !== box.w * dpr || c.height !== box.h * dpr) { c.width = box.w * dpr; c.height = box.h * dpr; cacheKey.current = ""; }
    const sc = (box.w * dpr) / W;
    const pg = store.pages[page] || { objs: [] };
    // Finished drawings are painted once into a hidden canvas and reused, so drawing stays smooth on weak devices.
    const key = `${store.version}|${page}|${box.w}|${dpr}|${pg.bg || ""}|${pg.bg && bgImage(pg.bg) ? 1 : 0}`;
    if (!cache.current) cache.current = document.createElement("canvas");
    const cc = cache.current;
    if (cacheKey.current !== key || cc.width !== c.width) {
      cc.width = c.width; cc.height = c.height;
      const g = cc.getContext("2d")!; g.setTransform(sc, 0, 0, sc, 0, 0);
      g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
      const im = bgImage(pg.bg);
      if (im) { const r = Math.min(W / im.naturalWidth, H / im.naturalHeight); const iw = im.naturalWidth * r, ih = im.naturalHeight * r; g.drawImage(im, (W - iw) / 2, (H - ih) / 2, iw, ih); }
      for (const o of pg.objs) drawObj(g, o);
      cacheKey.current = key;
    }
    const ctx = c.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(cc, 0, 0);
    ctx.setTransform(sc, 0, 0, sc, 0, 0);
    store.live.forEach((o) => { if (o.p === page) drawObj(ctx, o); });
    if (cur.current) drawObj(ctx, cur.current);
    const L = store.laser;
    if (L && (L.on || Date.now() - L.at < 900)) {
      const a = L.on ? 1 : 1 - (Date.now() - L.at) / 900;
      ctx.globalAlpha = Math.max(0, a); ctx.fillStyle = "#ff2d2d"; ctx.beginPath(); ctx.arc(L.x, L.y, 14, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = Math.max(0, a) * 0.35; ctx.beginPath(); ctx.arc(L.x, L.y, 30, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
      if (!L.on) schedule();
    }
  }, [box, page, store, bgImage]); // eslint-disable-line react-hooks/exhaustive-deps
  const schedule = useCallback(() => { if (!raf.current) raf.current = requestAnimationFrame(() => paintRef.current()); }, []);
  const paintRef = useRef(paint); paintRef.current = paint;
  useEffect(() => { schedule(); }, [paint, schedule]);
  useEffect(() => store.subscribe(() => { schedule(); setTick((n) => n + 1); }), [store, schedule]);
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); if (timer.current) clearInterval(timer.current); }, []);

  // ---- helpers for the lecturer ----
  const emit = (op: WbOp, reliable = true) => { store.apply(op); send?.(op, reliable); onChanged?.(); };
  const changed = (h: Hist) => { undo.current.push(h); if (undo.current.length > 100) undo.current.shift(); redo.current = []; };
  const pos = (e: { clientX: number; clientY: number }) => { const r = cv.current!.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }; };
  const flush = () => {
    if (!cur.current || !pending.current.length) return;
    const pts = pending.current; pending.current = [];
    for (let i = 0; i < pts.length; i += 450) send?.({ t: "pt", p: page, id: cur.current.id, k: cur.current.k, c: cur.current.c, w: cur.current.w, pts: pts.slice(i, i + 450) }, true);
  };
  const eraseAt = (x: number, y: number) => {
    const pg = store.pages[page]; if (!pg) return;
    const gone = pg.objs.filter((o) => hit(o, x, y, 14));
    if (gone.length) { erased.current.push(...gone); store.apply({ t: "del", p: page, ids: gone.map((o) => o.id) }); send?.({ t: "del", p: page, ids: gone.map((o) => o.id) }, true); onChanged?.(); }
  };

  const down = (e: React.PointerEvent) => {
    if (!editable) return;
    if (e.pointerType === "pen") lastPen.current = Date.now();
    else if (e.pointerType === "touch" && Date.now() - lastPen.current < 1500) return; // palm resting on a tablet
    if (e.button > 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = pos(e);
    const pr = e.pointerType === "mouse" ? 50 : Math.round(Math.max(0.05, e.pressure || 0.5) * 100);
    if (tool === "text") { setTextAt({ x, y }); setTextVal(""); return; }
    if (tool === "eraser") { erased.current = []; eraseAt(x, y); return; }
    if (tool === "laser") { emit({ t: "laser", x, y, on: true }, false); return; }
    if (tool === "pen" || tool === "hl") {
      cur.current = { id: uid(), k: tool as Kind, c: color, w, pts: [Math.round(x), Math.round(y), pr] };
      pending.current = [Math.round(x), Math.round(y), pr];
      timer.current = setInterval(flush, 60);
    } else cur.current = { id: uid(), k: tool as Kind, c: color, w, a: [x, y, x, y] };
    schedule();
  };
  const move = (e: React.PointerEvent) => {
    if (!editable) return;
    if (tool === "laser" && e.buttons) { const t = Date.now(); if (t - lastLaser.current > 40) { lastLaser.current = t; const { x, y } = pos(e); emit({ t: "laser", x, y, on: true }, false); } return; }
    if (tool === "eraser" && e.buttons) { const { x, y } = pos(e); eraseAt(x, y); return; }
    const o = cur.current; if (!o) return;
    const evs = (e.nativeEvent.getCoalescedEvents?.() || [e.nativeEvent]) as PointerEvent[];
    for (const ev of evs) {
      const { x, y } = pos(ev);
      if (o.pts) {
        const n = o.pts.length, dx = x - o.pts[n - 3], dy = y - o.pts[n - 2];
        if (dx * dx + dy * dy < 2.25 || n > 4500) continue; // skip tiny moves and absurdly long strokes
        const pr = ev.pointerType === "mouse" ? 50 : Math.round(Math.max(0.05, ev.pressure || 0.5) * 100);
        const pt = [Math.round(x), Math.round(y), pr]; o.pts.push(...pt); pending.current.push(...pt);
      } else if (o.a) { o.a[2] = x; o.a[3] = y; }
    }
    schedule();
  };
  const up = () => {
    if (tool === "laser") { emit({ t: "laser", x: 0, y: 0, on: false }, false); return; }
    if (tool === "eraser") { if (erased.current.length) changed({ t: "del", p: page, objs: erased.current }); erased.current = []; return; }
    const o = cur.current; if (!o) return;
    if (timer.current) { clearInterval(timer.current); timer.current = null; }
    cur.current = null;
    if (o.pts) { flush(); store.apply({ t: "add", p: page, o }); send?.({ t: "end", p: page, id: o.id }, true); onChanged?.(); changed({ t: "add", p: page, o }); }
    else if (o.a && (Math.abs(o.a[2] - o.a[0]) > 4 || Math.abs(o.a[3] - o.a[1]) > 4)) { emit({ t: "add", p: page, o }); changed({ t: "add", p: page, o }); }
    schedule();
  };
  const commitText = () => {
    const t = textVal.trim();
    if (t && textAt) { const o: WbObj = { id: uid(), k: "text", c: color, w, tx: t, x: textAt.x, y: textAt.y }; emit({ t: "add", p: page, o }); changed({ t: "add", p: page, o }); }
    setTextAt(null); setTextVal("");
  };

  const doUndo = () => {
    const h = undo.current.pop(); if (!h) return;
    if (h.t === "add") emit({ t: "del", p: h.p, ids: [h.o.id] });
    else h.objs.forEach((o) => emit({ t: "add", p: h.p, o }));
    redo.current.push(h);
  };
  const doRedo = () => {
    const h = redo.current.pop(); if (!h) return;
    if (h.t === "add") emit({ t: "add", p: h.p, o: h.o });
    else if (h.t === "del") emit({ t: "del", p: h.p, ids: h.objs.map((o) => o.id) });
    else emit({ t: "clear", p: h.p });
    undo.current.push(h);
  };
  const clearPage = () => {
    const objs = store.pages[page]?.objs || []; if (!objs.length || !window.confirm("Clear this page?")) return;
    emit({ t: "clear", p: page }); changed({ t: "clear", p: page, objs });
  };
  const addPage = () => { const n = store.pages.length; emit({ t: "pages", n: n + 1 }); onPageChange?.(n + 1); };
  const savePng = () => {
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, W, H);
    const pg = store.pages[page]; const im = bgImage(pg?.bg);
    if (im) { const r = Math.min(W / im.naturalWidth, H / im.naturalHeight); g.drawImage(im, (W - im.naturalWidth * r) / 2, (H - im.naturalHeight * r) / 2, im.naturalWidth * r, im.naturalHeight * r); }
    (pg?.objs || []).forEach((o) => drawObj(g, o));
    c.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `whiteboard-page-${page + 1}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
  };
  useEffect(() => {
    if (!editable) return;
    const k = (e: KeyboardEvent) => {
      if (textAt || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) doRedo(); else doUndo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "y") { e.preventDefault(); doRedo(); }
    };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const total = store.pages.length;
  const scale = box.w / W;
  return (
    <div className={`wb ${editable ? "edit" : "view"}`}>
      <div className="wb-in" ref={wrap}>
      <div className="wb-board" style={{ width: box.w, height: box.h }}>
        <canvas ref={cv} style={{ width: box.w, height: box.h, touchAction: editable ? "none" : "auto", cursor: editable ? (tool === "text" ? "text" : "crosshair") : "default" }}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />
        {textAt && editable && (
          <textarea className="wb-text" autoFocus rows={1} value={textVal} placeholder="Type, then press Enter"
            style={{ left: textAt.x * scale, top: textAt.y * scale, fontSize: textSize(w) * scale, color }}
            onChange={(e) => setTextVal(e.target.value)} onBlur={commitText}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitText(); } else if (e.key === "Escape") { setTextAt(null); setTextVal(""); } }} />
        )}
      </div>
      </div>
      {editable && (
        <div className="wb-tools" onClick={(e) => e.stopPropagation()}>
          <div className="wb-group">{TOOLS.map(([t, label]) => <button key={t} className={`wb-t${tool === t ? " on" : ""}`} onClick={() => setTool(t)}>{label}</button>)}</div>
          <div className="wb-group">
            {COLORS.map((c) => <button key={c} aria-label={`Colour ${c}`} className={`wb-c${color === c ? " on" : ""}`} style={{ background: c }} onClick={() => setColor(c)} />)}
            {SIZES.map((s, i) => <button key={s} aria-label={`Size ${i + 1}`} className={`wb-t sz${size === i ? " on" : ""}`} onClick={() => setSize(i)}><i style={{ width: 6 + i * 5, height: 6 + i * 5 }} /></button>)}
          </div>
          <div className="wb-group">
            <button className="wb-t" onClick={doUndo}>Undo</button><button className="wb-t" onClick={doRedo}>Redo</button><button className="wb-t" onClick={clearPage}>Clear</button>
          </div>
          <div className="wb-group">
            <button className="wb-t" disabled={page <= 0} onClick={() => onPageChange?.(page)}>‹</button>
            <span className="wb-pg">{page + 1} / {total}</span>
            <button className="wb-t" disabled={page + 1 >= total} onClick={() => onPageChange?.(page + 2)}>›</button>
            <button className="wb-t" onClick={addPage}>+ Page</button>
          </div>
          <div className="wb-group">
            {slideBg && <button className="wb-t" onClick={() => emit({ t: "bg", p: page, bg: store.pages[page]?.bg === slideBg ? null : slideBg })}>{store.pages[page]?.bg === slideBg ? "Remove slide" : "Slide as background"}</button>}
            <button className="wb-t" onClick={savePng}>Save image</button>
          </div>
        </div>
      )}
    </div>
  );
}
