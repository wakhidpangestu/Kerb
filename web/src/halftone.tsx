import { CLAW_FULL_DOTS, CLAW_FULL_VIEW } from './clawDots.ts';
// Halftone art built from Kerb's own logo and simple geometry. Decorative only (aria-hidden).
import { useEffect, useRef, type RefObject } from 'react';

import { useReducedMotion } from './ui.tsx';

/** Kerb's claw logo re-drawn as a dot matrix on a canvas. Bright pixels become ink dots. */
export function LogoDots({
  className = '',
  step = 11,
  spread = 0,
  scroll,
}: {
  className?: string;
  step?: number;
  /** Push the left and right claws apart by this fraction of the drawing size, clearing the middle for text. */
  spread?: number;
  /** 0..1 scroll progress; the claws open further and fade as it grows. */
  scroll?: RefObject<number>;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    let alive = true;
    const img = new Image();
    img.src = '/kerb-logo-512.webp';
    img.onload = () => {
      if (!alive) return;
      const off = document.createElement('canvas');
      off.width = off.height = 512;
      const o = off.getContext('2d', { willReadFrequently: true });
      if (!o) return;
      o.drawImage(img, 0, 0, 512, 512);
      const px = o.getImageData(0, 0, 512, 512).data;
      // fixed seed so the pattern is the same on every load
      let seed = 7;
      const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      type Dot = { u: number; v: number; lum: number; phase: number; speed: number; blink: boolean; keep: boolean };
      let dots: Dot[] = [];
      let builtCols = 0;
      const build = (cols: number) => {
        dots = [];
        builtCols = cols;
        for (let gy = 0; gy < cols; gy++) {
          for (let gx = 0; gx < cols; gx++) {
            const sx = Math.floor(((gx + 0.5) / cols) * 512);
            const sy = Math.floor(((gy + 0.5) / cols) * 512);
            const i = (sy * 512 + sx) * 4;
            const lum = ((px[i]! * 0.3 + px[i + 1]! * 0.59 + px[i + 2]! * 0.11) / 255) * (px[i + 3]! / 255);
            if (lum < 0.36) continue;
            // skip the squircle's rim and the centre diamond: only the claws stay
            if (gy < cols * 0.08 || gy > cols * 0.92 || gx < cols * 0.06 || gx > cols * 0.94) continue;
            if (gx > cols * 0.44 && gx < cols * 0.56) continue;
            dots.push({
              u: gx,
              v: gy,
              lum,
              phase: rnd() * Math.PI * 2,
              speed: 2.5 + rnd() * 6,
              blink: true,
              keep: rnd() < 0.92,
            });
          }
        }
      };

      const draw = (t: number) => {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        // resize the buffer when either side changes (fullscreen toggles change only the height)
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const s = Math.min(w, h);
        const ox = (w - s) / 2;
        const oy = (h - s) / 2;
        const cols = Math.floor(s / step);
        if (cols !== builtCols) build(cols);
        const k = scroll?.current ?? 0;
        const sec = t / 1000;
        // push each claw out until its outer edge sits near the canvas edge (or at least `spread`)
        const push = spread ? Math.max(spread * s, w / 2 - 0.3 * s) : 0;
        for (const d of dots) {
          if (!d.keep) continue;
          const cx = ox + (d.u + 0.5) * step + (d.u < cols / 2 ? -1 : 1) * (push + k * 0.22 * s);
          const cy = oy + (d.v + 0.5) * step - k * 90;
          // random twinkle: a sharp pulse per dot, each on its own clock
          const pulse = reduced || !d.blink ? 1 : Math.pow(0.5 + 0.5 * Math.sin(sec * d.speed + d.phase), 3);
          const alpha = (0.14 + d.lum * 0.62) * (d.blink ? 0.15 + 0.85 * pulse : 1);
          const r = (step / 2) * (0.24 + d.lum * 0.46);
          ctx.fillStyle = `rgb(12 14 18 / ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx, cy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        if (!reduced) raf = requestAnimationFrame(draw);
      };
      draw(0);
    };
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
    };
  }, [reduced, step, spread]);
  return <canvas ref={ref} className={className} aria-hidden />;
}

/** A quarter disc of dots that shrink away from one corner, used as card art. */
export function DotCorner({
  className = '',
  tone = 'currentColor',
  size = 220,
  gap = 11,
}: {
  className?: string;
  tone?: string;
  size?: number;
  gap?: number;
}) {
  const dots: { x: number; y: number; r: number }[] = [];
  for (let y = gap / 2; y < size; y += gap) {
    for (let x = gap / 2; x < size; x += gap) {
      const d = Math.hypot(size - x, size - y) / size;
      if (d > 1) continue;
      const r = (gap / 2) * Math.max(0.15, 1 - d * 0.95);
      dots.push({ x, y, r });
    }
  }
  return (
    <svg viewBox={`0 0 ${size} ${size}`} className={className} aria-hidden>
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={tone} />
      ))}
    </svg>
  );
}

/** A loose cloud of dots, denser in the middle. Deterministic, so it renders the same every time. */
export function DotCloud({ className = '', tone = 'currentColor' }: { className?: string; tone?: string }) {
  const dots: { x: number; y: number; r: number }[] = [];
  const n = 120;
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996;
    const rad = Math.sqrt(i / n) * 92;
    dots.push({ x: 100 + Math.cos(a) * rad, y: 100 + Math.sin(a) * rad, r: 4.6 - (rad / 92) * 3 });
  }
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden>
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={tone} opacity={0.35 + (1 - d.r / 4.6) * -0.2 + 0.4} />
      ))}
    </svg>
  );
}

/** A tidy halftone disc: dots on an even grid, largest in the middle and shrinking toward the rim. */
export function DotGrid({
  className = '',
  tone = 'currentColor',
  cells = 15,
}: {
  className?: string;
  tone?: string;
  cells?: number;
}) {
  const dots: { x: number; y: number; r: number }[] = [];
  const step = 200 / cells;
  const R = 96;
  for (let iy = 0; iy < cells; iy++) {
    for (let ix = 0; ix < cells; ix++) {
      const x = (ix + 0.5) * step;
      const y = (iy + 0.5) * step;
      const d = Math.hypot(x - 100, y - 100);
      if (d > R) continue;
      const t = 1 - d / R; // 1 at the centre, 0 at the rim
      dots.push({ x, y, r: step * (0.12 + 0.3 * t) });
    }
  }
  return (
    <svg viewBox="0 0 200 200" className={className} aria-hidden>
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.r} fill={tone} />
      ))}
    </svg>
  );
}

/** The full Kerb claw mark, drawn as dots (src/clawDots.ts). Keeps the mark's own silhouette. */
export function ClawDots({ className = '', tone = 'currentColor' }: { className?: string; tone?: string }) {
  return (
    <svg viewBox={`0 0 ${CLAW_FULL_VIEW.w} ${CLAW_FULL_VIEW.h}`} className={className} aria-hidden>
      {CLAW_FULL_DOTS.map(([x, y, w], i) => (
        <circle key={i} cx={x} cy={y} r={3.2 + w * 2.2} fill={tone} opacity={0.35 + w * 0.65} />
      ))}
    </svg>
  );
}

/** Only the left claw (the left half of the full mark, drawn as dots). Same dots as ClawDots, cut at the centre line. */
export function ClawHalfDots({ className = '', tone = 'currentColor' }: { className?: string; tone?: string }) {
  const half = CLAW_FULL_VIEW.w / 2;
  return (
    <svg viewBox={`0 0 ${half} ${CLAW_FULL_VIEW.h}`} className={className} aria-hidden>
      {CLAW_FULL_DOTS.filter(([x]) => x < half).map(([x, y, w], i) => (
        <circle key={i} cx={x} cy={y} r={3.2 + w * 2.2} fill={tone} opacity={0.35 + w * 0.65} />
      ))}
    </svg>
  );
}
