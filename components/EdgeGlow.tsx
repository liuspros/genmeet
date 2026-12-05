"use client";
import { useEffect, useRef, useState } from "react";
import { glow } from "@/lib/glow";

// Thin neon border around the whole screen with a soft light spreading inward. The middle is empty and lets every tap through.
export default function EdgeGlow() {
  const [phase, setPhase] = useState<"idle" | "in" | "out">("idle");
  const phaseRef = useRef(phase); phaseRef.current = phase;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const evaluate = () => {
      if (timer.current) clearTimeout(timer.current);
      if (glow.wanted()) {
        setPhase("in");
        if (!glow.holding()) timer.current = setTimeout(evaluate, glow.msLeft() + 10); // timed glow: check again when it should end
      } else if (phaseRef.current === "in") {
        setPhase("out");
        timer.current = setTimeout(() => setPhase("idle"), 900);
      }
    };
    const off = glow.subscribe(evaluate);
    glow.once(); // app start
    return () => { off(); if (timer.current) clearTimeout(timer.current); };
  }, []);

  if (phase === "idle") return null;
  return (
    <div className={`eg ${phase}`} aria-hidden="true">
      <div className="eg-layer eg-soft"><div className="eg-spin" /></div>
      <div className="eg-layer eg-ring"><div className="eg-spin" /></div>
    </div>
  );
}
