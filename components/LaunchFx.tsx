import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { noise, tone } from '../utils/sound';

// The contact form's little easter egg: when a message is sent, a rocket ignites on the Send button,
// climbs off the top of the screen on a curving trail of flame and smoke, and bursts into stars as
// the message "reaches orbit". Drawn on a full-screen canvas that ignores the mouse, then removed.

type P = { x: number; y: number; vx: number; vy: number; life: number; max: number; size: number; kind: 'flame' | 'smoke' | 'spark' | 'star'; hue: number };

const IGNITE = 0.45; // seconds on the pad
const FLIGHT = 1.45; // seconds to leave the screen
const END = 3.4;

const ease = (t: number) => t * t * (3 - 2 * t);
const ROCKET = 1.6; // drawing scale of the rocket

// A soft round puff, drawn once and stamped for every bit of smoke
const puffSprite = () => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, 'rgba(205,212,235,1)');
  r.addColorStop(0.45, 'rgba(175,182,210,0.45)');
  r.addColorStop(1, 'rgba(160,168,200,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return c;
};

export default function LaunchFx({ from, onDone }: { from: DOMRect; onDone: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d')!;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const W = window.innerWidth, H = window.innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const puff = puffSprite();

    // Flight path: from the button, curving up and away off the top of the screen
    const x0 = from.left + from.width / 2, y0 = from.top + from.height / 2;
    const side = x0 > W / 2 ? -1 : 1;
    const p0 = { x: x0, y: y0 };
    const p1 = { x: x0, y: y0 - H * 0.35 };
    const p2 = { x: x0 + side * W * 0.18, y: y0 - H * 0.6 };
    const p3 = { x: x0 + side * W * 0.26, y: -80 };
    const bez = (u: number) => {
      const a = 1 - u;
      return {
        x: a * a * a * p0.x + 3 * a * a * u * p1.x + 3 * a * u * u * p2.x + u * u * u * p3.x,
        y: a * a * a * p0.y + 3 * a * a * u * p1.y + 3 * a * u * u * p2.y + u * u * u * p3.y,
      };
    };
    // Where the burst happens: just inside the top of the screen, on the path
    const burstU = (() => { for (let u = 0; u <= 1; u += 0.01) if (bez(u).y < 60) return u; return 0.95; })();
    const burst = bez(burstU);

    const parts: P[] = [];
    const add = (p: Partial<P> & Pick<P, 'x' | 'y' | 'kind'>) => parts.push({ vx: 0, vy: 0, life: 0, max: 1, size: 3, hue: 30, ...p });

    // Sound: a rumbling ignition, a rising roar, then a sparkle when it reaches orbit
    noise(0.5, 0.08, 500);
    tone('sine', 70, 140, IGNITE + 0.2, 0.08);
    setTimeout(() => { noise(1.4, 0.12, 1800); tone('sawtooth', 110, 520, 1.3, 0.025); }, IGNITE * 1000);
    let chimed = false;

    let raf = 0;
    let last = performance.now();
    const t0 = last;
    let burstDone = false;

    const drawRocket = (x: number, y: number, ang: number, shake: number, flame: number, t: number) => {
      ctx.save();
      ctx.translate(x + (Math.random() - 0.5) * shake, y + (Math.random() - 0.5) * shake);
      ctx.rotate(ang);
      ctx.scale(ROCKET, ROCKET);
      // Flame (pointing back along +y in rocket space)
      const fl = 14 + flame * (16 + Math.sin(t * 60) * 4);
      const g = ctx.createLinearGradient(0, 10, 0, 10 + fl);
      g.addColorStop(0, 'rgba(255,255,230,0.95)');
      g.addColorStop(0.35, 'rgba(255,190,70,0.85)');
      g.addColorStop(1, 'rgba(255,60,40,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-5, 10); ctx.quadraticCurveTo(0, 10 + fl * 1.1, 5, 10); ctx.closePath();
      ctx.fill();
      // Fins
      ctx.fillStyle = '#8b5cf6';
      ctx.beginPath(); ctx.moveTo(-6, 2); ctx.lineTo(-12, 12); ctx.lineTo(-5, 10); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(6, 2); ctx.lineTo(12, 12); ctx.lineTo(5, 10); ctx.closePath(); ctx.fill();
      // Body
      const b = ctx.createLinearGradient(-7, 0, 7, 0);
      b.addColorStop(0, '#cbd5e1'); b.addColorStop(0.45, '#ffffff'); b.addColorStop(1, '#94a3b8');
      ctx.fillStyle = b;
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.bezierCurveTo(8, -12, 7, 4, 5, 11);
      ctx.lineTo(-5, 11);
      ctx.bezierCurveTo(-7, 4, -8, -12, 0, -18);
      ctx.fill();
      // Nose cone and window
      ctx.fillStyle = '#a855f7';
      ctx.beginPath(); ctx.moveTo(0, -18); ctx.bezierCurveTo(4.5, -15, 5.5, -11, 5.6, -10); ctx.lineTo(-5.6, -10); ctx.bezierCurveTo(-5.5, -11, -4.5, -15, 0, -18); ctx.fill();
      ctx.fillStyle = '#22d3ee';
      ctx.beginPath(); ctx.arc(0, -3, 2.6, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(15,23,42,0.6)'; ctx.lineWidth = 1; ctx.stroke();
      ctx.restore();
    };

    const star = (x: number, y: number, r: number) => {
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        const rr = i % 2 ? r * 0.35 : r;
        ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
      }
      ctx.closePath();
      ctx.fill();
    };

    const frame = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const t = (now - t0) / 1000;
      ctx.clearRect(0, 0, W, H);

      // Rocket position: on the pad, then accelerating along the path
      let pos = p0, ang = 0, flame = 0.3 + 0.7 * ease(Math.min(1, t / IGNITE)), shake = 0, flying = false;
      if (t < IGNITE) {
        shake = 1.5 * (t / IGNITE);
        pos = { x: p0.x, y: p0.y - 6 * ease(t / IGNITE) };
      } else if (t < IGNITE + FLIGHT) {
        const k = (t - IGNITE) / FLIGHT;
        const u = Math.pow(k, 1.9);
        pos = bez(u);
        const ahead = bez(Math.min(1, u + 0.01));
        ang = Math.atan2(ahead.x - pos.x, -(ahead.y - pos.y));
        flame = 1.2;
        shake = 0.6;
        flying = pos.y > -40;
      }
      const onScreen = t < IGNITE + FLIGHT && pos.y > -40;

      // Exhaust: flame, sparks and smoke from the tail
      if (onScreen) {
        const tail = { x: pos.x - Math.sin(ang) * 14 * ROCKET, y: pos.y + Math.cos(ang) * 14 * ROCKET };
        const n = flying ? 5 : 2;
        for (let i = 0; i < n; i++) {
          const spread = (Math.random() - 0.5) * 0.9;
          const back = ang + Math.PI + spread;
          const sp = 40 + Math.random() * 90;
          add({ kind: 'flame', x: tail.x, y: tail.y, vx: Math.sin(back) * sp, vy: -Math.cos(back) * sp, max: 0.25 + Math.random() * 0.25, size: 3 + Math.random() * 3, hue: 25 + Math.random() * 30 });
          if (Math.random() < (flying ? 0.7 : 0.35)) add({ kind: 'smoke', x: tail.x + (Math.random() - 0.5) * 6, y: tail.y + (Math.random() - 0.5) * 6, vx: Math.sin(back) * sp * 0.25 + (Math.random() - 0.5) * 40, vy: -Math.cos(back) * sp * 0.25 + (Math.random() - 0.5) * 40, max: 0.9 + Math.random() * 0.9, size: 8 + Math.random() * 8 });
          if (Math.random() < 0.25) add({ kind: 'spark', x: tail.x, y: tail.y, vx: Math.sin(back) * sp * 2, vy: -Math.cos(back) * sp * 2, max: 0.3 + Math.random() * 0.3, size: 1.2, hue: 45 });
        }
      }

      // Reaching orbit: a ring and a shower of twinkling stars
      if (!burstDone && t >= IGNITE + FLIGHT * Math.pow(burstU, 1 / 1.9)) {
        burstDone = true;
        for (let i = 0; i < 46; i++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 60 + Math.random() * 260;
          add({ kind: 'star', x: burst.x, y: Math.max(24, burst.y), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.6 + 40, max: 1.1 + Math.random() * 0.9, size: 2 + Math.random() * 4, hue: [190, 265, 300, 50][i % 4] });
        }
        if (!chimed) { chimed = true; [1047, 1319, 1568, 2093].forEach((f, i) => tone('triangle', f, f * 1.01, 0.25, 0.05, i * 0.07)); }
      }

      // Particles
      ctx.globalCompositeOperation = 'source-over';
      for (const p of parts) {
        p.life += dt;
        if (p.kind === 'smoke') { p.vx *= 0.95; p.vy *= 0.95; p.size += dt * 30; }
        if (p.kind === 'star') { p.vx *= 0.97; p.vy = p.vy * 0.97 + 18 * dt; }
        p.x += p.vx * dt; p.y += p.vy * dt;
        const k = p.life / p.max;
        if (k >= 1) continue;
        if (p.kind === 'smoke') {
          ctx.globalAlpha = 0.22 * (1 - k) * Math.min(1, p.life * 8);
          ctx.drawImage(puff, p.x - p.size, p.y - p.size, p.size * 2, p.size * 2);
        }
      }
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'lighter';
      for (const p of parts) {
        const k = p.life / p.max;
        if (k >= 1 || p.kind === 'smoke') continue;
        if (p.kind === 'flame') {
          ctx.fillStyle = `hsla(${p.hue - k * 25},100%,${70 - k * 30}%,${0.9 * (1 - k)})`;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1 - k * 0.5) * 1.3, 0, Math.PI * 2); ctx.fill();
        } else if (p.kind === 'spark') {
          ctx.fillStyle = `rgba(255,230,150,${1 - k})`;
          ctx.fillRect(p.x, p.y, p.size, p.size);
        } else {
          const tw = 0.6 + 0.4 * Math.sin(p.life * 18 + p.hue);
          ctx.fillStyle = `hsla(${p.hue},95%,78%,${(1 - k) * tw})`;
          star(p.x, p.y, p.size * (1.2 - k * 0.5));
        }
      }
      ctx.globalCompositeOperation = 'source-over';
      for (let i = parts.length - 1; i >= 0; i--) if (parts[i].life >= parts[i].max) parts.splice(i, 1);

      // Ignition glow on the pad
      if (t < IGNITE + 0.5) {
        const a = t < IGNITE ? t / IGNITE : 1 - (t - IGNITE) / 0.5;
        const g = ctx.createRadialGradient(p0.x, p0.y + 8, 0, p0.x, p0.y + 8, 70);
        g.addColorStop(0, `rgba(255,200,120,${0.45 * a})`);
        g.addColorStop(1, 'rgba(255,120,60,0)');
        ctx.fillStyle = g;
        ctx.fillRect(p0.x - 80, p0.y - 70, 160, 160);
      }
      // The orbit ring
      if (burstDone) {
        const k = Math.min(1, (t - (IGNITE + FLIGHT * Math.pow(burstU, 1 / 1.9))) / 0.9);
        if (k < 1) {
          ctx.strokeStyle = `rgba(167,139,250,${0.7 * (1 - k)})`;
          ctx.lineWidth = 2;
          ctx.beginPath(); ctx.ellipse(burst.x, Math.max(24, burst.y), 20 + k * 160, 6 + k * 50, 0, 0, Math.PI * 2); ctx.stroke();
        }
      }

      if (onScreen) drawRocket(pos.x, pos.y, ang, shake, flame, t);

      if (t < END || parts.length) raf = requestAnimationFrame(frame);
      else onDone();
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [from, onDone]);

  return createPortal(
    <canvas ref={ref} aria-hidden="true" className="pointer-events-none fixed inset-0 z-[90] h-full w-full" />,
    document.body,
  );
}
