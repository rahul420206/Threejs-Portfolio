import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Volume2, VolumeX, RotateCcw, FolderGit2, FileText, Mail, Link2, Pause, Play, Map as MapIcon, Crosshair, Gauge, Home, Smartphone } from 'lucide-react';
import { useGame, ALL_SKILLS } from './GameContext';
import { Game } from './engine/Game';
import { MapBlip, Snapshot } from './engine/store';
import { DIFFICULTY } from './engine/upgrades';
import { ACTS, SPEAKERS, LOCATION_INFO } from './engine/story';
import { Portrait } from './Portrait';
import { MainMenu } from './Menu';
import { HangarView } from './HangarView';
import { LeaderboardPanel, SubmitScore } from './Leaderboard';
import { PERSONAL_INFO } from '../../constants';
import { isMuted, setMuted } from '../../utils/sound';

const scrollToSection = (id: string) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 350);

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="px-1.5 py-0.5 rounded border border-white/25 bg-white/5 text-[10px] text-white/80 font-mono">{children}</kbd>
);
const KeyCap = ({ children }: { children: React.ReactNode }) => (
  <kbd className="min-w-[2.6rem] px-3 py-2 rounded-lg border-2 border-white/40 border-b-4 bg-white/10 text-sm md:text-base font-bold text-white font-mono text-center shadow-[0_0_20px_rgba(103,232,249,0.25)]">{children}</kbd>
);


// ---------------------------------------------------------------------------
// Galaxy route: the three places of the campaign and the path between them
// ---------------------------------------------------------------------------
const NODES = [
  { name: LOCATION_INFO.relay.name, x: 18, y: 70, color: '#67e8f9' },
  { name: LOCATION_INFO.cinder.name, x: 82, y: 32, color: '#fb923c' },
  { name: LOCATION_INFO.belt.name, x: 30, y: 22, color: '#a8a29e' },
];
const GalaxyRoute = ({ current, from, to, compact }: { current: string; from?: string; to?: string; compact?: boolean }) => {
  const at = (n: string) => NODES.find(x => x.name === n);
  const a = from ? at(from) : undefined, b = to ? at(to) : undefined;
  return (
    <div className={`rounded-xl border border-white/10 bg-black/60 backdrop-blur-md ${compact ? 'p-2' : 'p-3'}`}>
      <div className="font-mono text-[9px] tracking-[0.3em] text-white/50 mb-1">{from && to ? 'HYPERSPACE JUMP' : 'GALAXY ROUTE'}</div>
      <svg viewBox="0 0 100 90" className={compact ? 'w-48 h-40' : 'w-64 h-52'}>
        {[...Array(40)].map((_, i) => <circle key={i} cx={(i * 37) % 100} cy={(i * 53) % 90} r={0.35} fill="rgba(255,255,255,0.35)" />)}
        <path d={`M${NODES[0].x} ${NODES[0].y} Q 55 70 ${NODES[1].x} ${NODES[1].y} Q 55 10 ${NODES[2].x} ${NODES[2].y} Q 10 45 ${NODES[0].x} ${NODES[0].y}`} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="0.6" strokeDasharray="1.5 1.5" />
        {a && b && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#facc15" strokeWidth="0.9" strokeDasharray="3 2"><animate attributeName="stroke-dashoffset" from="10" to="0" dur="0.6s" repeatCount="indefinite" /></line>}
        {NODES.map(n => (
          <g key={n.name}>
            <circle cx={n.x} cy={n.y} r={n.name === current || n.name === to ? 3.4 : 2.4} fill={n.color} opacity={n.name === current || n.name === to ? 1 : 0.55} />
            {(n.name === to) && <circle cx={n.x} cy={n.y} r="5" fill="none" stroke={n.color} strokeWidth="0.5"><animate attributeName="r" from="3" to="8" dur="1.2s" repeatCount="indefinite" /><animate attributeName="opacity" from="1" to="0" dur="1.2s" repeatCount="indefinite" /></circle>}
            <text x={n.x} y={n.y + 8} fill="#e5e7eb" fontSize="4" textAnchor="middle" fontFamily="monospace">{n.name.toUpperCase()}</text>
          </g>
        ))}
      </svg>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Cutscene: letterbox, the line being spoken, skip
// ---------------------------------------------------------------------------
const Cinema = ({ game, s }: { game: Game; s: Snapshot }) => {
  const c = s.cutscene;
  const sp = c?.speaker ? SPEAKERS[c.speaker] : null;
  return (
    <motion.div key="cinema" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 pointer-events-auto cursor-pointer" onClick={() => game.skipCutscene()} data-game-ui>
      <motion.div initial={{ height: 0 }} animate={{ height: '11vh' }} className="absolute top-0 inset-x-0 bg-black" />
      <motion.div initial={{ height: 0 }} animate={{ height: '15vh' }} className="absolute bottom-0 inset-x-0 bg-black flex items-center justify-center px-6">
        <AnimatePresence mode="wait">
          {c?.text && sp && (
            <motion.div key={c.text} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex max-w-3xl items-center gap-4">
              <Portrait speaker={c.speaker!} color={sp.color} size={76} />
              <div className="text-left">
                <div className="font-mono text-[10px] md:text-xs tracking-[0.3em]" style={{ color: sp.color }}>{sp.name.toUpperCase()} <span className="text-white/40">· {sp.role.toUpperCase()}</span></div>
                <div className="mt-1 text-sm md:text-lg text-gray-100">{c.text}</div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
      <div className="absolute top-[11vh] left-4 md:left-8 mt-3 font-mono text-[10px] tracking-[0.35em] text-white/60">{s.location.toUpperCase()}</div>
      {s.route && <div className="absolute top-[11vh] right-4 md:right-8 mt-3"><GalaxyRoute current={s.route.from} from={s.route.from} to={s.route.to} compact /></div>}
      <button onClick={e => { e.stopPropagation(); game.skipCutscene(); }} className="absolute bottom-[15vh] right-4 md:right-8 mb-3 font-mono text-[10px] tracking-[0.3em] text-white/60 hover:text-white">SKIP ▸ {s.touch ? 'TAP' : 'SPACE'}</button>
    </motion.div>
  );
};

const RANK_COLOR: Record<string, string> = { S: '#facc15', A: '#67e8f9', B: '#a78bfa', C: '#94a3b8', D: '#64748b' };

// ---------------------------------------------------------------------------
// Map (pauses the game)
// ---------------------------------------------------------------------------
const MapView = ({ s, game }: { s: Snapshot; game: Game }) => {
  // A GTA-style pause map: centred on you, north up, with the target's route as a purple GPS line
  // through the asteroid belt, and a legend down the side
  const blips = s.map ?? [];
  const R = 2600; // metres from the centre to the edge
  const toX = (x: number) => 50 - (x / R) * 50; // facing north (+z), three's +x is on your left
  const toY = (z: number) => 50 - (z / R) * 50;
  const route = blips.find(b => b.kind === 'route');
  const path = route?.pts?.map(([x, z], i) => `${i ? 'L' : 'M'}${toX(x).toFixed(2)} ${toY(z).toFixed(2)}`).join(' ') ?? '';
  const legend: [string, string, string][] = [
    ['target', '#facc15', s.actTitle ? `Target · ${ACTS[s.act - 1]?.target ?? ''}` : 'Target'],
    ['route', '#a855f7', 'His route (GPS)'],
    ['belt', '#92765c', 'Asteroid belt'],
    ['enemy', '#ef4444', 'Hostile'],
    ['ally', '#4ade80', 'Juno'],
    ['shield', '#38bdf8', 'Shield crystal'],
    ['hull', '#4ade80', 'Repair crystal'],
    ['boost', '#facc15', 'Boost crystal'],
    ['missiles', '#fb923c', 'Missile crystal'],
    ['mine', '#ef4444', 'Mine'],
  ];
  return (
    <motion.div key="map" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex items-center justify-center bg-black/75 backdrop-blur-sm pointer-events-auto p-3" data-game-ui>
      <div className="w-full max-w-5xl">
        <div className="mb-2 flex items-center justify-between font-mono text-xs text-gray-300">
          <span className="tracking-[0.3em]">{s.location.toUpperCase()} · {s.actTitle}</span>
          <button onClick={() => game.toggleMap()} className="flex items-center gap-1 rounded border border-white/20 px-2 py-1 hover:border-white/50"><X size={12} /> CLOSE <Kbd>M</Kbd></button>
        </div>
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative aspect-square w-full md:w-[min(70vh,640px)] shrink-0 overflow-hidden rounded-xl border border-white/15 bg-[#0d1626]">
            <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
              <defs>
                <pattern id="mapgrid" width="7.7" height="7.7" patternUnits="userSpaceOnUse"><path d="M7.7 0 L0 0 0 7.7" fill="none" stroke="rgba(148,163,184,0.1)" strokeWidth="0.15" /></pattern>
                <filter id="mapglow"><feGaussianBlur stdDeviation="0.6" /></filter>
              </defs>
              <rect width="100" height="100" fill="url(#mapgrid)" />
              {route && <path d={path} fill="none" stroke="rgba(146,118,92,0.28)" strokeWidth={((route.r ?? 900) / R) * 50} strokeLinecap="round" strokeLinejoin="round" />}
              {route && <path d={path} fill="none" stroke="#a855f7" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" filter="url(#mapglow)" opacity="0.8" />}
              {route && <path d={path} fill="none" stroke="#c084fc" strokeWidth="0.6" strokeLinecap="round" strokeLinejoin="round" />}
              {blips.map((b, i) => {
                if (b.kind === 'route') return null;
                const x = toX(b.x), y = toY(b.z);
                if (b.kind === 'player') return <g key={i} transform={`translate(${x} ${y}) rotate(${(-(b.heading ?? 0) * 180) / Math.PI})`}><path d="M0 -2.4 L1.7 1.8 L0 0.9 L-1.7 1.8 Z" fill="#fff" stroke="#000" strokeWidth="0.3" /></g>;
                if (b.kind === 'target') return (
                  <g key={i}>
                    <circle cx={x} cy={y} r="3.2" fill="none" stroke="#facc15" strokeWidth="0.3" opacity="0.7"><animate attributeName="r" values="2.4;4;2.4" dur="1.4s" repeatCount="indefinite" /></circle>
                    <path d={`M${x} ${y - 2} L${x + 0.6} ${y - 0.6} L${x + 2} ${y - 0.5} L${x + 0.9} ${y + 0.5} L${x + 1.3} ${y + 2} L${x} ${y + 1.1} L${x - 1.3} ${y + 2} L${x - 0.9} ${y + 0.5} L${x - 2} ${y - 0.5} L${x - 0.6} ${y - 0.6} Z`} fill="#facc15" stroke="#000" strokeWidth="0.25" />
                    <text x={x} y={y - 3.6} fill="#fde68a" fontSize="2" textAnchor="middle" fontFamily="monospace">{b.label}</text>
                  </g>
                );
                if (b.kind === 'crystal') return <rect key={i} x={x - 0.9} y={y - 0.9} width="1.8" height="1.8" fill={b.color} stroke="#000" strokeWidth="0.2" transform={`rotate(45 ${x} ${y})`} />;
                if (b.kind === 'mine') return <circle key={i} cx={x} cy={y} r="0.6" fill="#ef4444" />;
                if (b.kind === 'enemy') return <path key={i} d={`M${x} ${y - 1.4} L${x + 1.2} ${y + 1} L${x - 1.2} ${y + 1} Z`} fill="#ef4444" stroke="#000" strokeWidth="0.2" />;
                const c = b.kind === 'ally' ? '#4ade80' : b.kind === 'station' ? '#67e8f9' : b.kind === 'capital' ? '#f43f5e' : '#e5e7eb';
                return (
                  <g key={i}>
                    {b.kind === 'station' || b.kind === 'capital' ? <rect x={x - 1.6} y={y - 1.6} width="3.2" height="3.2" fill={c} /> : <circle cx={x} cy={y} r="1" fill={c} stroke="#000" strokeWidth="0.2" />}
                    {b.label && <text x={x} y={y - 2.4} fill={c} fontSize="1.9" textAnchor="middle" fontFamily="monospace">{b.label}</text>}
                  </g>
                );
              })}
              <g transform="translate(94 6)"><circle r="3" fill="rgba(0,0,0,0.6)" /><text y="1.1" fill="#e2e8f0" fontSize="3" textAnchor="middle" fontFamily="monospace" fontWeight="700">N</text></g>
              <g transform="translate(5 95)"><line x1="0" y1="0" x2={(1000 / R) * 50} y2="0" stroke="#cbd5e1" strokeWidth="0.3" /><text x="0" y="-1" fill="#cbd5e1" fontSize="1.8" fontFamily="monospace">1 km</text></g>
            </svg>
            {s.jammed && <div className="absolute inset-0 flex items-center justify-center font-mono text-red-300 bg-black/40">RADAR JAMMED · CONTACTS UNKNOWN</div>}
          </div>
          <div className="flex-1 rounded-xl border border-white/10 bg-black/40 p-4 font-mono text-[11px] text-gray-300">
            <div className="mb-3 text-[10px] tracking-[0.3em] text-white/50">LEGEND</div>
            <div className="grid grid-cols-2 md:grid-cols-1 gap-2">
              {legend.map(([k, c, l]) => (
                <span key={k} className="flex items-center gap-2">
                  {k === 'route' ? <span className="h-1 w-4 rounded" style={{ background: c }} /> : k === 'belt' ? <span className="h-3 w-4 rounded" style={{ background: `${c}66` }} /> : ['shield', 'hull', 'boost', 'missiles'].includes(k) ? <span className="h-2.5 w-2.5 rotate-45" style={{ background: c }} /> : <span className="h-2.5 w-2.5 rounded-full" style={{ background: c }} />}
                  {l}
                </span>
              ))}
            </div>
            <div className="mt-5"><GalaxyRoute current={s.location} /></div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// End screens
// ---------------------------------------------------------------------------
const Failed = ({ game, s, onExit }: { game: Game; s: Snapshot; onExit: () => void }) => (
  <motion.div key="failed" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: 0.3 }} className="absolute inset-0 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[3px] pointer-events-auto" data-game-ui>
    <div className="w-full max-w-md rounded-2xl border border-red-400/30 bg-[#0a0a12]/90 p-7 text-center shadow-[0_0_60px_rgba(248,113,113,0.25)]">
      <p className="font-mono text-xs tracking-[0.35em] text-red-400">MISSION FAILED</p>
      <h2 className="mt-2 text-2xl md:text-3xl font-bold text-white">{s.failReason}</h2>
      <p className="mt-2 font-mono text-xs text-gray-400">{s.actTitle} · score {s.score.toLocaleString()}</p>
      <div className="mt-6 grid gap-3">
        <button onClick={() => game.retry()} className="flex items-center justify-center gap-2 rounded-xl bg-primary/90 py-3 font-mono text-sm tracking-widest text-white hover:bg-primary"><RotateCcw size={16} /> RETRY THIS ACT</button>
        <button onClick={() => game.start(1)} className="rounded-xl border border-white/15 py-3 font-mono text-xs tracking-widest text-gray-200 hover:border-cyan-400/60">RESTART CAMPAIGN</button>
        <button onClick={onExit} className="rounded-xl border border-white/15 py-3 font-mono text-xs tracking-widest text-gray-200 hover:border-red-400/60">EXIT TO PORTFOLIO</button>
      </div>
    </div>
  </motion.div>
);

const Victory = ({ game, s, onExit }: { game: Game; s: Snapshot; onExit: () => void }) => {
  const [copied, setCopied] = useState(false);
  const [placed, setPlaced] = useState<{ id?: string } | null>(null);
  const r = s.result;
  const resumeUrl = PERSONAL_INFO.social.find(x => x.name === 'Resume')?.url;
  const share = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/?play`); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };
  const btn = 'flex items-center justify-center gap-2 px-4 py-3 rounded-xl border text-xs font-mono uppercase tracking-wider transition-all duration-200';
  if (!r) return null;
  return (
    <motion.div key="victory" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: 0.5 }} className="absolute inset-0 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px] pointer-events-auto" data-game-ui>
      <motion.div initial={{ scale: 0.9, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', damping: 18, stiffness: 200, delay: 0.6 }} className="relative w-full max-w-5xl max-h-[94vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-5 md:p-8 shadow-[0_0_60px_rgba(139,92,246,0.35)]">
        <button onClick={onExit} aria-label="Close the game and go back to the portfolio" title="Back to portfolio (Esc)" className="absolute right-3 top-3 rounded-full border border-white/15 bg-black/40 p-2 text-gray-400 hover:border-white/40 hover:text-white transition-colors"><X size={18} /></button>
        <div className="grid gap-6 lg:grid-cols-[1fr_24rem]">
          <div>
            <p className="font-mono text-xs tracking-[0.3em] text-cyan-300">THE KEY IS HOME · {DIFFICULTY[s.difficulty].label.toUpperCase()}</p>
            <h2 className="mt-1 text-3xl md:text-4xl font-bold text-white">Victory</h2>
            <div className="mt-5 flex items-center gap-5">
              <motion.div initial={{ scale: 2.4, opacity: 0, rotate: -12 }} animate={{ scale: 1, opacity: 1, rotate: 0 }} transition={{ delay: 1, type: 'spring', damping: 10, stiffness: 160 }} className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 text-5xl font-black" style={{ color: RANK_COLOR[r.rank], borderColor: RANK_COLOR[r.rank], boxShadow: `0 0 30px ${RANK_COLOR[r.rank]}66` }}>{r.rank}</motion.div>
              <div>
                <div className="font-mono text-4xl md:text-5xl font-bold bg-gradient-to-r from-cyan-300 via-primary to-fuchsia-400 bg-clip-text text-transparent">{r.score.toLocaleString()}</div>
                {s.boardPlace === 0 && <div className="mt-1 font-mono text-sm text-yellow-300">NEW PERSONAL BEST</div>}
              </div>
            </div>
            <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[['TIME', `${Math.floor(r.time / 60)}:${String(r.time % 60).padStart(2, '0')}`], ['KILLS', r.kills], ['ACCURACY', `${r.accuracy}%`], ['SKILLS', `${r.skills}/${s.totalSkills}`]].map(([k, v]) => (
                <div key={k as string} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                  <div className="font-mono text-[10px] tracking-[0.2em] text-gray-500">{k}</div>
                  <div className="mt-1 font-mono text-lg font-bold text-white">{v}</div>
                </div>
              ))}
            </div>
            <SubmitScore className="mt-5" result={{ score: r.score, difficulty: s.difficulty, rank: r.rank, time: r.time, kills: r.kills, accuracy: r.accuracy, ship: s.shipId }} token={game.runToken} onDone={(_, res) => setPlaced({ id: res.entry?.id })} />
          </div>
          <LeaderboardPanel difficulty={s.difficulty} highlightId={placed?.id} limit={10} key={placed?.id ?? 'board'} />
        </div>
        <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
          <button onClick={() => game.start(1)} className={`${btn} md:col-span-2 border-cyan-400/50 text-cyan-200 hover:bg-cyan-400/10`}><RotateCcw size={15} /> Fly again</button>
          <button onClick={onExit} className={`${btn} md:col-span-2 border-white/30 bg-white/[0.04] text-white hover:border-white/60 hover:bg-white/10`}><Home size={15} /> Back to portfolio</button>
          <button onClick={() => { onExit(); scrollToSection('projects'); }} className={`${btn} border-white/15 text-gray-200 hover:border-white/40`}><FolderGit2 size={15} /> Projects</button>
          {resumeUrl && <a href={resumeUrl} target="_blank" rel="noreferrer" className={`${btn} border-white/15 text-gray-200 hover:border-white/40`}><FileText size={15} /> Résumé</a>}
          <button onClick={share} className={`${btn} border-white/15 text-gray-200 hover:border-white/40`}><Link2 size={15} /> {copied ? 'Copied!' : 'Share'}</button>
          <button onClick={() => { onExit(); scrollToSection('contact'); }} className={`${btn} border-primary/50 text-violet-200 hover:bg-primary/10`}><Mail size={15} /> Get in touch</button>
        </div>
      </motion.div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// Flight HUD
// ---------------------------------------------------------------------------
// Touch: a floating stick on the left (put your thumb anywhere there; the ring shows where it's
// centred), and the buttons in an arc under the right thumb, like mobile shooters
const TouchControls = ({ game }: { game: Game }) => {
  const stick = useRef<{ id: number; x: number; y: number } | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const R = 62;
  const release = () => { stick.current = null; game.setStick(0, 0); setKnob(null); };
  const hold = (on: (v: boolean) => void, cls: string, label: string, size: string, pos: string) => (
    <button
      onPointerDown={e => { (e.target as HTMLElement).setPointerCapture(e.pointerId); on(true); }}
      onPointerUp={() => on(false)} onPointerCancel={() => on(false)}
      className={`absolute ${pos} ${size} rounded-full border-2 font-bold tracking-widest backdrop-blur-sm select-none touch-none ${cls}`}
    >{label}</button>
  );
  return (
    <>
      <div
        className="absolute left-0 top-[22%] bottom-0 w-[46%] pointer-events-auto touch-none"
        data-game-ui
        onPointerDown={e => { stick.current = { id: e.pointerId, x: e.clientX, y: e.clientY }; setKnob({ x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY }); (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
        onPointerMove={e => {
          const s0 = stick.current;
          if (!s0 || s0.id !== e.pointerId) return;
          let dx = e.clientX - s0.x, dy = e.clientY - s0.y;
          const d = Math.hypot(dx, dy);
          if (d > R) { dx *= R / d; dy *= R / d; }
          game.setStick(dx / R, -dy / R);
          setKnob({ x: s0.x + dx, y: s0.y + dy, ox: s0.x, oy: s0.y });
        }}
        onPointerUp={release}
        onPointerCancel={release}
      />
      {knob ? (
        <>
          <div className="absolute rounded-full border-2 border-white/30 bg-white/5 pointer-events-none" style={{ left: knob.ox - R, top: knob.oy - R, width: R * 2, height: R * 2 }} />
          <div className="absolute h-14 w-14 rounded-full bg-cyan-200/25 border-2 border-cyan-100/60 pointer-events-none shadow-[0_0_18px_rgba(103,232,249,0.5)]" style={{ left: knob.x - 28, top: knob.y - 28 }} />
        </>
      ) : (
        <div className="absolute left-10 bottom-10 h-[124px] w-[124px] rounded-full border-2 border-dashed border-white/20 pointer-events-none flex items-center justify-center text-[9px] tracking-[0.25em] text-white/35">STEER</div>
      )}
      <div className="absolute right-0 bottom-0 h-56 w-72 pointer-events-auto" data-game-ui>
        {hold(v => game.setFire(v), 'border-red-300/70 bg-red-500/20 text-red-50 text-xs active:bg-red-500/45', 'FIRE', 'h-24 w-24', 'right-5 bottom-6')}
        {hold(v => game.setBoost(v), 'border-cyan-300/60 bg-cyan-400/15 text-cyan-50 text-[10px] active:bg-cyan-400/40', 'BOOST', 'h-16 w-16', 'right-[132px] bottom-6')}
        {hold(v => game.setLock(v), 'border-orange-300/70 bg-orange-400/15 text-orange-50 text-[10px] active:bg-orange-400/40', 'MSL', 'h-16 w-16', 'right-[118px] bottom-[92px]')}
        <button onPointerDown={() => game.deployFlares()} className="absolute right-[190px] bottom-[150px] h-12 w-12 rounded-full border-2 border-amber-200/60 bg-amber-300/10 text-amber-50 text-[9px] font-bold tracking-widest active:bg-amber-300/35 backdrop-blur-sm">FLR</button>
        {hold(v => game.setBrake(v), 'border-white/40 bg-white/10 text-white text-[10px] active:bg-white/30', 'BRAKE', 'h-14 w-14', 'right-[196px] bottom-[84px]')}
        <button onPointerDown={() => game.cycleTarget()} className="absolute right-8 bottom-[138px] h-12 w-12 rounded-full border-2 border-yellow-200/50 bg-yellow-300/10 text-yellow-50 text-[9px] font-bold tracking-widest active:bg-yellow-300/35 backdrop-blur-sm">TGT</button>
      </div>
    </>
  );
};

const Flight = ({ game, s, onExit }: { game: Game; s: Snapshot; onExit: () => void }) => {
  const [muted, setMutedState] = useState(isMuted());
  const toggleMute = () => { setMuted(!muted); setMutedState(!muted); };
  const paused = s.phase === 'paused';
  const chip = 'p-2 rounded-lg border border-white/10 bg-black/40 text-gray-300 hover:text-white hover:border-white/30 backdrop-blur-sm';
  const o = s.objective;
  const sp = s.comms ? SPEAKERS[s.comms.speaker] : null;
  const tone = { info: 'text-white', warn: 'text-red-400', good: 'text-cyan-300' } as const;
  // A row blinks red for a moment when you try something it can't do (out of missiles, no flares...)
  const blink = (k: string) => s.hudFlash?.key === k && performance.now() - s.hudFlash.at < 1600;
  const row = (k: string, empty = false) => `flex items-center gap-2 ${blink(k) ? 'text-red-300 animate-pulse' : empty ? 'text-red-300/80' : 'text-white/75'}`;

  return (
    <motion.div key="flight" initial={{ opacity: 0 }} animate={{ opacity: s.dying ? 0 : 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5 }} className="absolute inset-0 font-mono select-none pointer-events-none">
      {/* Objective */}
      <div className={s.touch ? 'absolute top-2 left-1/2 -translate-x-1/2 w-[min(40vw,360px)]' : 'absolute top-3 left-3 md:top-5 md:left-5 max-w-[62vw] sm:max-w-sm'}>
        {!s.touch && <div className="text-[10px] tracking-[0.3em] text-cyan-300/80">{s.actTitle} <span className="text-white/40">· {s.location.toUpperCase()}</span></div>}
        {o && (
          <div className="mt-1.5 rounded-lg border border-white/10 bg-black/45 px-3 py-2 backdrop-blur-sm">
            <div className="flex items-start gap-2 text-[12px] md:text-[13px] leading-snug text-white"><Crosshair size={13} className="mt-0.5 shrink-0 text-yellow-300" />{o.title}</div>
            {(o.count || o.timer !== undefined) && (
              <div className="mt-1 flex gap-3 text-[11px]">
                {o.count && <span className="text-yellow-200/90">{o.count}</span>}
                {o.timer !== undefined && <span className={o.timer < 30 ? 'text-red-300 animate-pulse' : 'text-orange-200'}>T-{Math.floor(o.timer / 60)}:{String(o.timer % 60).padStart(2, '0')}</span>}
              </div>
            )}
            {o.bars && (
              <div className="mt-2 space-y-1.5">
                {o.bars.map(b => (
                  <div key={b.label}>
                    <div className="flex justify-between text-[9px] tracking-[0.2em] text-white/70"><span>{b.label}{b.sub && <span className="text-white/35"> · {b.sub.toUpperCase()}</span>}</span><span>{b.value ? `${b.value}%` : 'DOWN'}</span></div>
                    <div className="mt-0.5 h-1.5 -skew-x-12 overflow-hidden border border-white/15 bg-black/50">
                      <div className="h-full transition-[width] duration-200" style={{ width: `${b.value}%`, background: 'linear-gradient(90deg,#fb923c,#f43f5e)' }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            {o.bar && !s.touch && (
              <div className="mt-1.5">
                <div className="flex justify-between text-[9px] tracking-[0.2em] text-white/60"><span>{o.bar.label}</span><span>{o.bar.value}%</span></div>
                <div className="mt-0.5 h-1.5 -skew-x-12 overflow-hidden border border-white/15 bg-black/50">
                  <div className="h-full transition-[width] duration-200" style={{ width: `${o.bar.value}%`, background: o.bar.tone === 'boss' ? 'linear-gradient(90deg,#f43f5e,#f472b6)' : o.bar.value < 35 ? '#f87171' : '#67e8f9' }} />
                </div>
              </div>
            )}
          </div>
        )}
        <div className="mt-2 text-[11px] text-white/70">SCORE <span className="text-white font-bold tabular-nums">{s.score.toLocaleString()}</span> <span className="ml-2 text-purple-300/80">◆ {s.skills.length}/{s.totalSkills}</span></div>
      </div>

      {/* Controls */}
      <div className="absolute top-3 right-3 md:top-5 md:right-5 flex items-center gap-2 pointer-events-auto" data-game-ui>
        <button onClick={() => game.toggleMap()} aria-label="Map" className={chip}><MapIcon size={18} /></button>
        <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} className={chip}>{muted ? <VolumeX size={18} /> : <Volume2 size={18} />}</button>
        <button onClick={() => game.togglePause()} aria-label="Pause" className={chip}>{paused ? <Play size={18} /> : <Pause size={18} />}</button>
        <button onClick={onExit} className={`${chip} hidden sm:flex items-center gap-1.5 px-3 text-xs hover:border-red-400/60`}><X size={16} /> EXIT</button>
      </div>

      {/* Radio */}
      <AnimatePresence>
        {s.comms && sp && (
          <motion.div key={s.comms.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className={s.touch ? 'absolute top-[38%] left-1/2 -translate-x-1/2 w-[min(46vw,420px)] scale-90' : 'absolute left-3 md:left-6 top-[176px] md:top-[184px] w-[min(92vw,460px)]'}>
            <div className="flex items-start gap-3 rounded-xl border bg-black/60 px-3.5 py-2.5 backdrop-blur-md" style={{ borderColor: `${sp.color}55`, boxShadow: `0 0 24px ${sp.color}22` }}>
              <Portrait speaker={s.comms.speaker} color={sp.color} size={s.touch ? 34 : 48} />
              <div className="min-w-0">
                <div className="text-[10px] tracking-[0.2em]" style={{ color: sp.color }}>{sp.name.toUpperCase()} <span className="text-white/40">· {sp.role}</span>{s.comms.speaker === 'JUNO' && <span className="ml-2 rounded border border-emerald-300/40 px-1.5 py-px text-[9px] text-emerald-200/90">▼ BEHIND YOU</span>}</div>
                <div className="mt-0.5 text-[12.5px] md:text-sm leading-snug text-gray-100 font-sans">{s.comms.text}</div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Target */}
      {s.target && !s.touch && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 md:top-5 text-center hidden sm:block">
          <div className={`text-[10px] tracking-[0.3em] ${s.target.hostile ? 'text-red-300' : 'text-green-300'}`}>TARGET {s.lock === 'locked' ? '· LOCKED' : s.lock === 'locking' ? '· LOCKING' : ''}</div>
          <div className="text-sm font-bold text-white">{s.target.name}</div>
          <div className="mx-auto mt-1 h-1.5 w-40 -skew-x-12 overflow-hidden border border-white/15 bg-black/50"><div className="h-full bg-red-400" style={{ width: `${s.target.hp}%` }} /></div>
          <div className="mt-0.5 text-[10px] text-white/50">{s.target.dist} m</div>
        </div>
      )}

      {/* Pursuit range: how far ahead the target is. Keep it out of the red */}
      {s.chase && (
        <div className={s.touch ? 'absolute left-[10px] top-[142px] w-[150px] text-center' : 'absolute left-1/2 -translate-x-1/2 text-center top-[86px] md:top-[100px] w-[min(70vw,260px)]'}>
          <div className={`text-[9px] tracking-[0.3em] ${s.chase.danger > 0 ? 'text-red-300 animate-pulse' : 'text-white/50'}`}>{s.chase.danger > 0 ? 'LOSING HIM' : 'RANGE'}</div>
          <div className="relative mt-1 h-1.5 overflow-hidden rounded-full bg-gradient-to-r from-emerald-400/70 via-amber-300/70 to-red-500/80">
            <div className="absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded bg-white shadow-[0_0_6px_white]" style={{ left: `calc(${(s.chase.range * 100).toFixed(1)}% - 2px)` }} />
          </div>
          <div className="mt-0.5 flex justify-between text-[8px] tracking-[0.2em] text-white/35"><span>CLOSE</span><span>BOOST</span><span>LOST</span></div>
        </div>
      )}

      {/* The race: your place, rings, distance to the gate; the countdown */}
      {s.race && (
        <div className={`absolute left-1/2 -translate-x-1/2 text-center ${s.touch ? 'top-[88px]' : 'top-[86px] md:top-[100px]'}`}>
          <div className="flex items-end justify-center gap-4">
            <div className={`text-4xl md:text-5xl font-black italic ${s.race.place === 1 ? 'text-emerald-300' : 'text-rose-300'} drop-shadow-[0_0_18px_rgba(0,0,0,0.8)]`}>{s.race.place === 1 ? '1ST' : '2ND'}</div>
            <div className="pb-1 text-left text-[10px] tracking-[0.25em] text-white/70">
              <div className="flex items-center gap-1.5">GATE CORE <span className="inline-block h-1.5 w-16 rounded bg-white/15 overflow-hidden align-middle"><span className="block h-full bg-orange-400" style={{ width: `${Math.round(s.race.gate * 100)}%` }} /></span></div>
              <div>GATE <span className="text-white">{s.race.toGate.toLocaleString()} m</span></div>
              <div>{s.race.place === 1 ? 'LEAD' : 'BEHIND'} <span className="text-white">{s.race.gap} m</span></div>
            </div>
          </div>
        </div>
      )}
      <AnimatePresence>
        {s.race && s.race.countdown !== null && s.race.countdown <= 3 && (
          <motion.div key={`cd${s.race.countdown}`} initial={{ opacity: 0, scale: 2.2 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }} transition={{ duration: 0.35 }} className="absolute inset-0 flex items-center justify-center">
            <div className="text-[9rem] md:text-[13rem] font-black italic text-white drop-shadow-[0_0_50px_rgba(103,232,249,0.8)]">{s.race.countdown === 0 ? 'GO' : s.race.countdown}</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Training: what to press now (the game slows down until you do) */}
      <AnimatePresence>
        {s.tutorial && (
          <motion.div key={`tut${s.tutorial.step}`} initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.3 }} className={`absolute left-1/2 -translate-x-1/2 ${s.touch ? 'top-[34%]' : 'bottom-[26%]'} w-[min(92vw,560px)]`}>
            <div className="rounded-2xl border border-cyan-300/40 bg-black/70 px-5 py-4 text-center backdrop-blur-md shadow-[0_0_40px_rgba(34,211,238,0.25)]">
              <div className="text-[10px] tracking-[0.4em] text-cyan-300/90">TRAINING · {s.tutorial.step} / {s.tutorial.total}</div>
              <div className="mt-2 text-lg md:text-xl font-bold text-white font-sans">{s.tutorial.title}</div>
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">{s.tutorial.keys.map(k => <motion.span key={k} animate={{ scale: [1, 1.08, 1] }} transition={{ duration: 1.1, repeat: Infinity }}><KeyCap>{k}</KeyCap></motion.span>)}</div>
              <div className="mt-3 text-xs text-gray-300 font-sans">{s.tutorial.hint}</div>
              <div className="mt-2 text-[10px] tracking-[0.25em] text-white/40">THE GAME SLOWS DOWN UNTIL YOU TRY IT{!s.touch && ' · TAB SKIPS TRAINING'}</div>
              <div className="mt-3 flex justify-center gap-2 pointer-events-auto" data-game-ui>
                <button onClick={() => game.nextTutorial()} className="rounded-lg border border-cyan-300/50 bg-cyan-400/10 px-4 py-1.5 text-[10px] tracking-[0.25em] text-cyan-100 hover:bg-cyan-400/20">NEXT ▸</button>
                <button onClick={() => game.skipTutorial()} className="rounded-lg border border-white/20 px-4 py-1.5 text-[10px] tracking-[0.25em] text-white/70 hover:border-white/50">SKIP TRAINING</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Warnings */}
      <div className={`absolute inset-x-0 ${s.touch ? 'top-[31%] scale-90' : 'top-[30%]'} flex flex-col items-center gap-2`}>
        {s.lockWarn && !s.incoming && <div className="rounded border border-amber-400/70 bg-amber-500/15 px-3 py-1 text-sm font-bold tracking-[0.3em] text-amber-200 animate-pulse">ENEMY MISSILE LOCK</div>}
        {s.incoming && <div className="rounded border border-red-500/70 bg-red-600/25 px-4 py-1.5 text-sm md:text-base font-bold tracking-[0.3em] text-red-200 animate-pulse">MISSILE INCOMING · {s.touch ? 'TAP FLR' : s.pad ? 'D-PAD DOWN' : 'PRESS F'} FOR FLARES ({s.flares})</div>}
        {s.falling && <div className="rounded border border-orange-400/60 bg-orange-500/15 px-3 py-1 text-xs font-bold tracking-[0.25em] text-orange-200 animate-pulse">FALLING BEHIND · THROTTLE UP AND BOOST</div>}
        {s.warning && <div className="rounded border border-orange-400/60 bg-orange-500/15 px-3 py-1 text-xs font-bold tracking-[0.25em] text-orange-200 animate-pulse">{s.warning}</div>}
        {s.jammed && <div className="text-xs tracking-[0.3em] text-red-300 animate-pulse">RADAR JAMMED</div>}
      </div>

      {!s.touch && !s.mouseAim && !s.pad && (
        <div className="absolute inset-x-0 bottom-44 text-center text-[10px] tracking-[0.25em] text-white/55">CLICK TO AIM WITH THE MOUSE (OR FLY WITH THE ARROW KEYS) · ESC RELEASES IT</div>
      )}

      {/* Hull, shield and boost are drawn under the minimap (bottom left) by the engine */}

      {/* Weapons and flight, with their keys */}
      <div className={`absolute ${s.touch ? 'top-14 right-3' : 'bottom-6 right-6'} flex flex-col items-end gap-1.5 text-[10px] tracking-[0.2em]`}>
        <div className={row('guns')}>GUNS {blink('guns') && <span className="text-red-300">OFFLINE NEAR THE GATE</span>} {!s.touch && (s.pad ? <Kbd>A</Kbd> : <><Kbd>CLICK</Kbd><Kbd>SPACE</Kbd></>)} <span className="text-white/40">HOLD</span></div>
        <div className={row('missiles', s.missiles === 0)}>
          <span className={s.lock === 'locking' ? 'text-amber-200' : ''}>MISSILES{s.lock === 'locking' ? ' · LOCKING' : ''}{blink('missiles') && (s.missiles === 0 ? ' · EMPTY: ORANGE CRYSTALS' : ' · OFFLINE')}</span>
          {!s.touch && (s.pad ? <Kbd>B</Kbd> : <><Kbd>E</Kbd><Kbd>RIGHT-CLICK</Kbd></>)} <span className="text-white/40">HOLD ON HIM</span>
          <div className="flex gap-1">{Array.from({ length: s.maxMissiles }, (_, i) => <span key={i} className={`h-3 w-2.5 -skew-x-12 border ${i < s.missiles ? 'bg-orange-400 border-orange-300 shadow-[0_0_8px_rgba(251,146,60,0.9)]' : 'border-white/20 bg-black/40'}`} />)}</div>
        </div>
        <div className={row('flares', s.flares === 0)}>FLARES{blink('flares') && ' · RECHARGING'} {!s.touch && (s.pad ? <Kbd>D-PAD ↓</Kbd> : <Kbd>F</Kbd>)} <span className="flex gap-1">{[0, 1, 2].map(i => <span key={i} className={`h-2.5 w-2.5 rounded-full border ${i < s.flares ? 'bg-amber-300 border-amber-200 shadow-[0_0_8px_rgba(252,211,77,0.9)]' : 'border-white/20'}`} />)}</span></div>
        <div className={row('boost', s.boost < 5)}>BOOST {!s.touch && (s.pad ? <Kbd>X</Kbd> : <Kbd>SHIFT</Kbd>)} <span className="tabular-nums text-yellow-200/90">{s.boost}%</span></div>
        {!s.touch && <div className="flex items-center gap-2 text-white/60"><Gauge size={12} /> {s.speed} m/s · THRUST {s.pad ? <Kbd>RT</Kbd> : <Kbd>W</Kbd>} BRAKE {s.pad ? <Kbd>LT</Kbd> : <Kbd>S</Kbd>}</div>}
        {!s.touch && !s.pad && <div className="text-white/45">TARGET <Kbd>T</Kbd> · CAMERA <Kbd>V</Kbd> · MAP <Kbd>M</Kbd> · MOUSE SPEED <Kbd>-</Kbd><Kbd>=</Kbd> {s.mouseSens}</div>}
      </div>

      {s.touch && <TouchControls game={game} />}

      {/* Banners */}
      <AnimatePresence>
        {s.banner && !paused && (
          <motion.div key={s.banner.id} initial={{ opacity: 0, scale: 1.4, letterSpacing: '0.6em' }} animate={{ opacity: 1, scale: 1, letterSpacing: '0.2em' }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.5 }} className={`absolute inset-x-0 text-center px-4 ${s.touch ? 'top-[24%]' : 'top-[18%]'}`}>
            <div className={`${s.touch ? 'text-xl' : 'text-2xl md:text-5xl'} font-bold ${tone[s.banner.tone]} drop-shadow-[0_0_25px_rgba(139,92,246,0.9)]`}>{s.banner.title}</div>
            {s.banner.sub && !s.touch && <div className="mt-3 text-xs md:text-sm tracking-[0.12em] text-gray-300 font-sans">{s.banner.sub}</div>}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pause */}
      <AnimatePresence>
        {paused && (
          <motion.div key="pause" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-sm pointer-events-auto" data-game-ui>
            <div className="w-full max-w-xs text-center px-4">
              <div className="text-4xl font-bold tracking-[0.3em] text-white">PAUSED</div>
              <div className="mt-2 text-xs text-gray-400 tracking-widest">{s.actTitle}</div>
              <div className="mt-8 space-y-3">
                <button onClick={() => game.togglePause()} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-primary/90 hover:bg-primary text-white text-sm tracking-widest"><Play size={16} /> RESUME</button>
                <button onClick={() => game.retry()} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-white/15 text-gray-200 hover:border-cyan-400/60 text-sm tracking-widest"><RotateCcw size={16} /> RESTART ACT</button>
                <button onClick={onExit} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-white/15 text-gray-200 hover:border-red-400/60 text-sm tracking-widest"><X size={16} /> EXIT TO PORTFOLIO</button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

const Hud = ({ game, onExit }: { game: Game; onExit: () => void }) => {
  const s = useSyncExternalStore(game.store.subscribe, game.store.get);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const st = game.store.get();
      if (e.key === 'Escape') {
        if (st.phase === 'cutscene') return; // the engine skips the cutscene
        if (st.phase === 'playing' || st.phase === 'paused') game.togglePause();
        else if (st.phase === 'map') game.toggleMap();
        else if (st.phase === 'hangar') return; // the hangar handles its own keys
        else if (st.phase === 'title' && document.querySelector('[data-menu-sub], [data-hangar-open], [data-leaderboard-open]')) return;
        else if (st.phase === 'victory' && document.querySelector('[data-leaderboard-open] :focus, input:focus')) return;
        else onExit();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, onExit]);

  const hideCursor = s.phase === 'playing' && !s.touch;
  useEffect(() => {
    const root = document.getElementById('perihelion-root');
    if (root) root.style.cursor = hideCursor ? 'none' : 'auto';
  }, [hideCursor]);

  return (
    <div className="absolute inset-0 pointer-events-none">
      <AnimatePresence mode="wait">
        {s.phase === 'title' && !s.arriving && <MainMenu game={game} s={s} onExit={onExit} Leaderboard={LeaderboardPanel as React.ComponentType<{ difficulty?: typeof s.difficulty }>} />}
        {(s.phase === 'playing' || s.phase === 'paused') && <Flight game={game} s={s} onExit={onExit} />}
        {s.phase === 'map' && <MapView game={game} s={s} />}
        {s.phase === 'cutscene' && <Cinema game={game} s={s} />}
        {s.phase === 'hangar' && <HangarView game={game} s={s} />}
        {s.phase === 'failed' && <Failed game={game} s={s} onExit={onExit} />}
        {s.phase === 'victory' && <Victory game={game} s={s} onExit={onExit} />}
      </AnimatePresence>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Host: owns the canvases and the engine's lifetime
// ---------------------------------------------------------------------------
const GameOverlay = () => {
  const { close, reveal, active } = useGame();
  const hostRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // Take the keyboard as soon as the game opens (the portfolio's Play button kept it, so keys did nothing until you clicked)
  useEffect(() => {
    if (!active) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    rootRef.current?.focus({ preventScroll: true });
  }, [active]);
  const popupRef = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [failed, setFailed] = useState(false);
  // Phones: the game plays in landscape. In portrait, a "turn your phone" screen (and the game pauses).
  const [portrait, setPortrait] = useState(false);
  useEffect(() => {
    const mq = matchMedia('(orientation: portrait) and (pointer: coarse)');
    const f = () => setPortrait(mq.matches);
    f();
    mq.addEventListener('change', f);
    return () => mq.removeEventListener('change', f);
  }, []);
  useEffect(() => { if (portrait && game && game.store.get().phase === 'playing') game.togglePause(); }, [portrait, game]);
  // On Android, go fullscreen and lock to landscape on the first tap (iOS doesn't allow it: the screen above asks instead)
  const locked = useRef(false);
  const tryLandscape = () => {
    if (locked.current || !matchMedia('(pointer: coarse)').matches) return;
    locked.current = true;
    const el = document.documentElement as HTMLElement & { requestFullscreen?: () => Promise<void> };
    el.requestFullscreen?.().then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape')).catch(() => { /* not supported */ });
  };

  useEffect(() => {
    let instance: Game | null = null;
    let cancelled = false;
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full block';
    canvas.style.touchAction = 'none';
    const overlay = document.createElement('canvas');
    overlay.className = 'absolute inset-0 h-full w-full block pointer-events-none';
    hostRef.current!.append(canvas, overlay);
    // The engine (and its ship models) load while the page is in hyperspace; it's revealed once
    // ready and the jump has lasted long enough to feel like one.
    const started = performance.now();
    const MIN_WARP_MS = 2700; // long enough to fall through the wormhole
    let timer = 0;
    Game.create(canvas, { skills: ALL_SKILLS, popupLayer: popupRef.current!, overlay })
      .then(g => {
        if (cancelled) { g.dispose(); return; }
        instance = g;
        setGame(g);
        timer = window.setTimeout(() => { if (cancelled) return; g.arrive(); reveal(); }, Math.max(0, MIN_WARP_MS - (performance.now() - started)));
      })
      .catch(err => {
        if (cancelled) return;
        console.error('Game failed to start', err);
        setFailed(true);
        reveal();
      });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      instance?.dispose();
      canvas.remove();
      overlay.remove();
      setGame(null);
    };
  }, []);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: active ? 1 : 0 }}
      exit={{ opacity: 0, transition: { duration: 0.45 } }}
      transition={{ duration: 0.7, ease: 'easeOut' }}
      id="perihelion-root"
      ref={rootRef}
      tabIndex={-1}
      className={`fixed inset-0 z-[70] bg-black overflow-hidden outline-none ${active ? '' : 'pointer-events-none'}`}
      onContextMenu={e => e.preventDefault()}
      onPointerDown={tryLandscape}
    >
      <div ref={hostRef} className="absolute inset-0" />
      <div ref={popupRef} className="absolute inset-0 pointer-events-none overflow-hidden" />
      {game && active && <Hud game={game} onExit={close} />}
      {active && portrait && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-black/92 p-8 text-center">
          <motion.div animate={{ rotate: [0, -90, -90, 0] }} transition={{ duration: 2.6, repeat: Infinity, times: [0, 0.3, 0.75, 1] }}><Smartphone size={64} className="text-cyan-300" /></motion.div>
          <p className="mt-6 text-xl font-bold text-white">Turn your phone sideways</p>
          <p className="mt-2 text-sm text-gray-400">PERIHELION plays in landscape.</p>
          <button onClick={close} className="mt-8 rounded-xl border border-white/20 px-5 py-2.5 font-mono text-xs tracking-widest text-white/80">BACK TO PORTFOLIO</button>
        </div>
      )}
      {failed && (
        <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
          <p className="font-mono text-sm text-gray-300">This device couldn't start the 3D engine (WebGL 2 is required).</p>
          <button onClick={close} className="mt-5 px-5 py-2.5 rounded-xl border border-white/20 font-mono text-xs tracking-widest text-white hover:border-cyan-400/60">BACK TO PORTFOLIO</button>
        </div>
      )}
    </motion.div>
  );
};

export default GameOverlay;
