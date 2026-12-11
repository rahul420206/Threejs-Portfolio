import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, ChevronLeft, Lock, Rocket } from 'lucide-react';
import { Game } from './engine/Game';
import { Snapshot } from './engine/store';
import { PLAYER_SHIPS, shipStats, statRating } from './engine/ships';
import { gsfx } from './engine/audio';
import { Chevron, Kbd } from './Menu';

// The hangar (like the garages in Asphalt 9 and Need for Speed Heat): the ship on a turntable in the
// 3D showroom behind, its name big on the left, real performance numbers on the right with bars
// compared against the ship you fly now, and a strip of the whole fleet along the bottom.
// ← → (or the arrows) browse, drag to turn the ship, Enter flies it, Esc goes back.

const ui = (name: string, ...args: unknown[]) => { const f = (gsfx as unknown as Record<string, unknown>)[name]; if (typeof f === 'function') (f as (...a: unknown[]) => void)(...args); else gsfx.ui(); };

export const HangarView = ({ game, s }: { game: Game; s: Snapshot }) => {
  const [idx, setIdx] = useState(() => Math.max(0, PLAYER_SHIPS.findIndex(x => x.id === s.shipId)));
  const drag = useRef<{ x: number; id: number } | null>(null);
  const d = PLAYER_SHIPS[idx];
  const current = PLAYER_SHIPS.find(x => x.id === s.shipId) ?? PLAYER_SHIPS[0];
  const locked = !game.shipUnlocked(d.id);
  const flying = d.id === s.shipId;

  const browse = useCallback((dir: -1 | 1) => {
    setIdx(i => {
      const n = (i + dir + PLAYER_SHIPS.length) % PLAYER_SHIPS.length;
      game.showroomShow(n, dir);
      return n;
    });
  }, [game]);
  const jump = (n: number) => { if (n === idx) return; const dir = n > idx ? 1 : -1; setIdx(n); game.showroomShow(n, dir); };
  const fly = useCallback(() => { if (locked) { ui('uiBack'); return; } ui('uiSelect'); game.closeShowroom(d.id); }, [game, d.id, locked]);
  const back = useCallback(() => { ui('uiBack'); game.closeShowroom(); }, [game]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowleft' || k === 'a') { e.preventDefault(); browse(-1); }
      else if (k === 'arrowright' || k === 'd') { e.preventDefault(); browse(1); }
      else if (k === 'enter') { e.preventDefault(); fly(); }
      else if (k === 'escape' || k === 'backspace') { e.preventDefault(); e.stopImmediatePropagation(); back(); }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [browse, fly, back]);

  const stats = shipStats(d);
  const now = shipStats(current);

  return (
    <motion.div key="hangar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 select-none" data-game-ui data-hangar-open>
      {/* Drag anywhere in the middle to turn the ship */}
      <div
        className="absolute inset-0 touch-none cursor-grab active:cursor-grabbing pointer-events-auto"
        onPointerDown={e => { drag.current = { x: e.clientX, id: e.pointerId }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={e => { const g = drag.current; if (!g || g.id !== e.pointerId) return; game.showroomDrag(e.clientX - g.x); g.x = e.clientX; }}
        onPointerUp={() => { drag.current = null; game.showroomRelease(); }}
        onPointerCancel={() => { drag.current = null; game.showroomRelease(); }}
      />
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(90deg, rgba(2,3,8,0.85) 0%, transparent 34%, transparent 64%, rgba(2,3,8,0.85) 100%), linear-gradient(0deg, rgba(2,3,8,0.9) 0%, transparent 26%)' }} />

      {/* Top bar */}
      <div className="absolute top-0 inset-x-0 flex items-center justify-between p-4 md:p-6 pointer-events-none">
        <button onClick={back} className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-white/20 bg-black/40 px-4 py-2 font-mono text-xs tracking-[0.25em] text-white/80 hover:text-white hover:border-white/50 backdrop-blur-sm"><ChevronLeft size={16} /> BACK {!s.touch && <Kbd>ESC</Kbd>}</button>
        <div className="font-mono text-[11px] tracking-[0.4em] text-white/60">HANGAR · <span className="text-white">{idx + 1}</span> / {PLAYER_SHIPS.length}</div>
      </div>

      {/* Left: who it is */}
      <div className="absolute left-4 md:left-10 top-20 md:top-28 w-[min(26rem,40vw)] pointer-events-none">
        <AnimatePresence mode="wait">
          <motion.div key={d.id} initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 30 }} transition={{ duration: 0.35, ease: 'easeOut' }}>
            <div className="flex items-center gap-2 font-mono text-[10px] md:text-[11px] tracking-[0.35em] text-cyan-300/90">{d.role.toUpperCase()}</div>
            <h2 className="mt-1 text-4xl sm:text-5xl md:text-7xl font-black italic uppercase tracking-tight text-white leading-none drop-shadow-[0_0_30px_rgba(103,232,249,0.35)]">{d.name}</h2>
            <div className="mt-2 font-mono text-[10px] md:text-xs tracking-[0.2em] text-white/50">{d.maker.toUpperCase()}</div>
            <p className="mt-3 text-xs md:text-sm text-gray-300 leading-relaxed hidden sm:block">{d.blurb}</p>
            {flying && <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-300/50 bg-emerald-400/10 px-3 py-1 font-mono text-[10px] tracking-[0.25em] text-emerald-200"><Check size={12} /> FLYING NOW</div>}
            {locked && <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-amber-300/50 bg-amber-400/10 px-3 py-1 font-mono text-[10px] tracking-[0.25em] text-amber-200"><Lock size={12} /> BEAT THE CAMPAIGN TO UNLOCK</div>}
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Right: what it can do */}
      <div className="absolute right-4 md:right-10 top-20 md:top-28 w-[min(24rem,42vw)] rounded-2xl border border-white/10 bg-black/45 p-3 md:p-5 backdrop-blur-md pointer-events-none">
        <div className="flex items-center justify-between font-mono text-[10px] tracking-[0.3em] text-white/50"><span>PERFORMANCE</span>{!flying && <span className="normal-case tracking-normal text-white/40">vs your {current.name}</span>}</div>
        <div className="mt-2 md:mt-3 space-y-2 md:space-y-3">
          {stats.map((st, i) => {
            const r = statRating(st.key, st.raw), r0 = statRating(st.key, now[i].raw);
            const delta = st.value - now[i].value;
            return (
              <div key={st.key}>
                <div className="flex items-baseline justify-between font-mono text-[10px] md:text-[11px]">
                  <span className="uppercase tracking-[0.18em] text-white/70">{st.label}</span>
                  <span className="text-white tabular-nums">{st.value}<span className="text-white/40"> {st.unit}</span>{!flying && delta !== 0 && <span className={`ml-2 ${delta > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>{delta > 0 ? '+' : ''}{delta}</span>}</span>
                </div>
                <div className="relative mt-1 h-1.5 md:h-2 overflow-hidden rounded-full bg-white/10">
                  <motion.div className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-400" initial={false} animate={{ width: `${r * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 18 }} />
                  {!flying && <div className="absolute inset-y-0 w-0.5 bg-white/80" style={{ left: `calc(${r0 * 100}% - 1px)` }} title="Your current ship" />}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Arrows */}
      <div className="absolute inset-y-0 left-2 md:left-4 flex items-center pointer-events-none"><Chevron dir={-1} onClick={() => browse(-1)} /></div>
      <div className="absolute inset-y-0 right-2 md:right-4 flex items-center pointer-events-none"><Chevron dir={1} onClick={() => browse(1)} /></div>

      {/* Bottom: the fleet, and fly it */}
      <div className="absolute bottom-0 inset-x-0 p-3 md:p-6 pointer-events-none">
        <div className="flex flex-col-reverse md:flex-row md:items-end md:justify-between gap-3">
          <div className="flex gap-1.5 overflow-x-auto pb-1 pointer-events-auto max-w-full">
            {PLAYER_SHIPS.map((x, i) => {
              const on = i === idx, lock = !game.shipUnlocked(x.id);
              return (
                <button key={x.id} onClick={() => jump(i)} onMouseEnter={() => ui('uiHover')} className={`shrink-0 rounded-lg border px-3 py-2 text-left transition-all ${on ? 'border-cyan-300/70 bg-cyan-400/15 -translate-y-1' : 'border-white/10 bg-black/45 hover:border-white/30'}`}>
                  <div className={`flex items-center gap-1 font-bold uppercase text-xs ${on ? 'text-white' : 'text-white/60'}`}>{lock && <Lock size={10} />}{x.name}</div>
                  <div className="font-mono text-[9px] tracking-[0.15em] text-white/40">{x.role.toUpperCase()}</div>
                  {x.id === s.shipId && <div className="mt-1 h-0.5 w-full rounded bg-emerald-300/80" />}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-3 pointer-events-auto">
            {!s.touch && <span className="hidden lg:flex items-center gap-2 font-mono text-[10px] tracking-[0.2em] text-white/50"><Kbd>← →</Kbd> BROWSE · DRAG TO TURN</span>}
            <button onClick={fly} disabled={locked} className="group relative rounded-full p-[1.5px] bg-gradient-to-r from-cyan-400 via-primary to-fuchsia-500 shadow-[0_0_35px_rgba(139,92,246,0.5)] hover:shadow-[0_0_55px_rgba(34,211,238,0.7)] transition-shadow disabled:opacity-40 disabled:shadow-none">
              <span className="flex items-center gap-3 rounded-full bg-[#07070d]/85 px-6 md:px-8 py-3 md:py-3.5 font-mono text-xs md:text-sm font-bold tracking-[0.25em] text-white">
                {locked ? <><Lock size={16} /> LOCKED</> : flying ? <><Check size={16} className="text-emerald-300" /> KEEP THIS SHIP</> : <><Rocket size={16} className="text-cyan-300" /> FLY THIS SHIP</>} {!s.touch && !locked && <Kbd>ENTER</Kbd>}
              </span>
            </button>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
