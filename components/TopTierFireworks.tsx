"use client";

import { useEffect, useRef } from "react";

/**
 * One short firework volley around the detail-page hero, fired on
 * mount when the visitor is looking at a top tier they hold (owner
 * directive, 2026-12-27 — it replaces a gold-ambient treatment he
 * rejected the same day). Four bursts over about a second and a half,
 * gold / Hevy blue / white, then the canvas sits empty: no loop, no
 * lingering cost. Pointer events pass through, and under
 * prefers-reduced-motion nothing fires at all.
 */
const COLORS = ["#d4af37", "#0088fc", "#ffffff"];
const BURSTS: { at: number; x: number; y: number }[] = [
  { at: 200, x: 0.5, y: 0.36 },
  { at: 550, x: 0.3, y: 0.5 },
  { at: 900, x: 0.7, y: 0.44 },
  { at: 1250, x: 0.5, y: 0.58 },
];

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

export function TopTierFireworks() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    if (width === 0 || height === 0) return;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.scale(dpr, dpr);

    const particles: Particle[] = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    let raf = 0;
    let stopped = false;

    for (const burst of BURSTS) {
      timers.push(
        setTimeout(() => {
          const ox = burst.x * width;
          const oy = burst.y * height;
          for (let i = 0; i < 30; i++) {
            const angle = Math.random() * Math.PI * 2;
            const speed = 1.2 + Math.random() * 2.6;
            const life = 55 + Math.random() * 40;
            particles.push({
              x: ox,
              y: oy,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 0.6,
              life,
              maxLife: life,
              size: 1.4 + Math.random() * 1.4,
              color: COLORS[i % COLORS.length],
            });
          }
        }, burst.at),
      );
    }

    const startedAt = performance.now();
    const tick = () => {
      if (stopped) return;
      ctx.clearRect(0, 0, width, height);
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= 1;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        p.vy += 0.05;
        p.vx *= 0.985;
        p.vy *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        ctx.globalAlpha = Math.max(p.life / p.maxLife, 0);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // Keep the loop only while bursts may still land or particles live.
      if (performance.now() - startedAt < 1600 || particles.length > 0) {
        raf = requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, width, height);
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      for (const t of timers) clearTimeout(t);
    };
  }, []);

  return <canvas ref={ref} className="top-fireworks" aria-hidden="true" />;
}
