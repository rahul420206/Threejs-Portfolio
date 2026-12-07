import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Volume2, VolumeX, RotateCcw, FolderGit2, FileText, Mail, Link2, Trophy, Pause, Play, Rocket, Gamepad2, Map as MapIcon, Crosshair, Flame, Gauge, ArrowRight } from 'lucide-react';
import { useGame, ALL_SKILLS } from './GameContext';
import { Game } from './engine/Game';
import { MapBlip, Snapshot } from './engine/store';
import { DIFFICULTY, Difficulty } from './engine/upgrades';
import { ACTS, PREMISE, SPEAKERS, LOCATION_INFO } from './engine/story';
import { Portrait } from './Portrait';
import { PLAYER_SHIPS, shipCredits } from './engine/ships';
import { gsfx } from './engine/audio';
import { PERSONAL_INFO } from '../../constants';
import { isMuted, setMuted } from '../../utils/sound';

const scrollToSection = (id: string) => setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 350);

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="px-1.5 py-0.5 rounded border border-white/25 bg-white/5 text-[10px] text-white/80 font-mono">{children}</kbd>
);

const Meter = ({ label, value, color, warn }: { label: string; value: number; color: string; warn?: boolean }) => (
  <div className="flex items-center gap-2.5">
    <span className={`w-14 text-[10px] tracking-[0.2em] ${warn ? 'text-red-300 animate-pulse' : 'text-white/60'}`}>{label}</span>
    <div className="relative h-2.5 w-28 sm:w-40 md:w-52 -skew-x-12 overflow-hidden border border-white/15 bg-black/50">
      <div className="h-full transition-[width] duration-150 ease-out" style={{ width: `${value}%`, background: color, boxShadow: `0 0 12px ${color}` }} />
    </div>
    <span className="hidden sm:inline w-8 text-[10px] tabular-nums text-white/50">{value}</span>
  </div>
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

// ---------------------------------------------------------------------------
// Hangar: pick your ship
// ---------------------------------------------------------------------------
const Hangar = ({ game, s, onClose }: { game: Game; s: Snapshot; onClose: () => void }) => (
  <motion.div key="hangar" data-hangar-open initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 z-10 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 pointer-events-auto overflow-y-auto" data-game-ui>
    <div className="w-full max-w-4xl">
      <div className="flex items-center justify-between">
        <div>
          <p className="font-mono text-[10px] tracking-[0.35em] text-cyan-300/80">PERIHELION RELAY · HANGAR BAY</p>
          <h2 className="mt-1 text-2xl md:text-4xl font-bold text-white">Choose your ship</h2>
        </div>
        <button onClick={onClose} className="flex items-center gap-1.5 rounded-lg border border-white/20 px-3 py-2 font-mono text-xs text-gray-200 hover:border-white/50"><X size={14} /> DONE</button>
      </div>
      <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">
        {PLAYER_SHIPS.map(sh => {
          const on = s.shipId === sh.id;
          return (
            <button key={sh.id} onClick={() => game.selectShip(sh.id)} className={`text-left rounded-2xl border p-4 transition-all ${on ? 'border-cyan-300/70 bg-cyan-400/10 shadow-[0_0_30px_rgba(34,211,238,0.25)]' : 'border-white/10 bg-[#0b0b16]/90 hover:border-white/30'}`}>
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] tracking-[0.3em] text-gray-400">{sh.role.toUpperCase()}</span>
                {on && <span className="font-mono text-[10px] tracking-[0.2em] text-cyan-300">SELECTED</span>}
              </div>
              <div className="mt-2 text-xl font-bold text-white">{sh.name}</div>
              <div className="mt-1 text-xs text-gray-400 min-h-[2.5rem]">{sh.blurb}</div>
              <div className="mt-3 space-y-1.5">
                {(['speed', 'agility', 'armor', 'firepower'] as const).map(k => (
                  <div key={k} className="flex items-center gap-2 font-mono text-[10px] text-gray-400">
                    <span className="w-16 uppercase tracking-widest">{k}</span>
                    <div className="flex gap-1">{[1, 2, 3, 4, 5].map(i => <span key={i} className={`h-1.5 w-5 -skew-x-12 ${i <= sh.stats[k] ? 'bg-cyan-300' : 'bg-white/10'}`} />)}</div>
                  </div>
                ))}
              </div>
            </button>
          );
        })}
      </div>
      <p className="mt-4 font-mono text-[10px] text-gray-500">You can swap ships any time you're at the relay and the area is clear.</p>
    </div>
  </motion.div>
);

const RANK_COLOR: Record<string, string> = { S: '#facc15', A: '#67e8f9', B: '#a78bfa', C: '#94a3b8', D: '#64748b' };

// ---------------------------------------------------------------------------
// Title
// ---------------------------------------------------------------------------
const Title = ({ game, s, onExit }: { game: Game; s: Snapshot; onExit: () => void }) => {
  const best = s.board[0];
  const [hangar, setHangar] = useState(false);
  const ship = PLAYER_SHIPS.find(x => x.id === s.shipId);
  if (hangar) return <Hangar game={game} s={s} onClose={() => setHangar(false)} />;
  return (
    <motion.div
      key="title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35 } }}
      transition={{ duration: 0.9, delay: 0.2 }}
      className="absolute inset-0 flex flex-col justify-end p-5 md:p-12 pointer-events-none overflow-y-auto"
      style={{ background: 'linear-gradient(to top, rgba(2,2,8,0.92) 0%, rgba(2,2,8,0.35) 52%, transparent 75%)' }}
    >
      <div className="max-w-2xl pointer-events-auto" data-game-ui>
        <p className="font-mono text-[11px] md:text-xs tracking-[0.4em] text-cyan-300/80">RAHUL MATTA PRESENTS</p>
        <h1 className="mt-2 text-5xl md:text-8xl font-extrabold tracking-tight text-white leading-none drop-shadow-[0_0_30px_rgba(139,92,246,0.6)]">PERIHELION</h1>
        <p className="mt-1 font-mono text-sm md:text-base tracking-[0.5em] text-fuchsia-300/90">LAST LIGHT</p>
        <p className="mt-4 max-w-xl text-sm md:text-base text-gray-300">{PREMISE}</p>
        <p className="mt-2 max-w-xl text-xs md:text-sm text-gray-500">Three acts, three chases. Fly free with GTA V-style jet controls and run the thieves down through an asteroid field, a burning nebula and an old mining trench. They're always ahead of you: don't let them get away.</p>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          {(Object.keys(DIFFICULTY) as Difficulty[]).map(d => (
            <button
              key={d}
              onClick={() => game.setDifficulty(d)}
              className={`rounded-lg border px-3.5 py-2 text-left transition-all ${s.difficulty === d ? 'border-cyan-300/70 bg-cyan-400/10 shadow-[0_0_20px_rgba(34,211,238,0.3)]' : 'border-white/10 bg-black/30 hover:border-white/30'}`}
            >
              <div className={`font-mono text-xs font-bold tracking-[0.2em] ${s.difficulty === d ? 'text-cyan-200' : 'text-gray-300'}`}>{DIFFICULTY[d].label.toUpperCase()}</div>
              <div className="text-[10px] text-gray-500">{DIFFICULTY[d].blurb}</div>
            </button>
          ))}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            onClick={() => game.start(1)}
            className="group relative rounded-full p-[1.5px] bg-gradient-to-r from-cyan-400 via-primary to-fuchsia-500 shadow-[0_0_35px_rgba(139,92,246,0.55)] hover:shadow-[0_0_55px_rgba(34,211,238,0.7)] transition-shadow"
          >
            <span className="flex items-center gap-3 rounded-full bg-[#07070d]/85 px-7 py-3.5 font-mono text-sm font-bold tracking-[0.3em] text-white">
              <Rocket size={18} className="text-cyan-300" /> NEW CAMPAIGN {!s.touch && <Kbd>{s.pad ? 'A' : 'ENTER'}</Kbd>}
            </span>
          </button>
          {s.checkpoint > 1 && (
            <button onClick={() => game.continueCampaign()} className="flex items-center gap-2 rounded-full border border-white/20 bg-black/40 px-5 py-3.5 font-mono text-xs tracking-[0.2em] text-white hover:border-cyan-300/60">
              CONTINUE · {ACTS[s.checkpoint - 1]?.title.split(' · ')[0]} <ArrowRight size={14} />
            </button>
          )}
          <button onClick={() => setHangar(true)} className="flex items-center gap-2 rounded-full border border-white/15 bg-black/40 px-5 py-3.5 font-mono text-xs tracking-[0.2em] text-gray-200 hover:border-white/40">
            HANGAR · {ship?.name.toUpperCase()}
          </button>
          <button onClick={onExit} className="font-mono text-xs tracking-[0.2em] text-gray-400 hover:text-white transition-colors px-2">BACK TO PORTFOLIO</button>
          {best && <span className="flex items-center gap-1.5 font-mono text-xs text-yellow-300/90"><Trophy size={14} /> BEST {best.score.toLocaleString()} · RANK {best.rank}</span>}
        </div>

        <div className="mt-6 flex flex-wrap gap-x-4 gap-y-2 font-mono text-[11px] text-gray-400">
          {s.touch ? (
            <><span>Left thumb: fly</span><span>Right side: fire, missile, boost, flares</span></>
          ) : s.pad ? (
            <><span className="flex items-center gap-1.5"><Gamepad2 size={13} /> Controller (GTA V jet layout)</span><span><Kbd>L-STICK</Kbd> pitch &amp; roll</span><span><Kbd>RT</Kbd> thrust</span><span><Kbd>LT</Kbd> brake</span><span><Kbd>LB/RB</Kbd> rudder</span><span><Kbd>A</Kbd> guns</span><span><Kbd>B</Kbd> missile</span><span><Kbd>X</Kbd> boost</span><span><Kbd>Y</Kbd> target</span><span><Kbd>D-PAD ↓</Kbd> flares</span><span><Kbd>R-STICK</Kbd> look</span><span><Kbd>R3</Kbd> look back</span></>
          ) : (
            <><span className="text-white/55">GTA V jet controls:</span><span><Kbd>MOUSE</Kbd> or <Kbd>↑↓←→</Kbd>/numpad pitch &amp; roll</span><span><Kbd>W</Kbd> thrust</span><span><Kbd>S</Kbd> brake</span><span><Kbd>A</Kbd>/<Kbd>D</Kbd> rudder</span><span><Kbd>SHIFT</Kbd> boost</span><span><Kbd>CLICK</Kbd>/<Kbd>SPACE</Kbd> guns</span><span><Kbd>RIGHT-CLICK</Kbd>/<Kbd>E</Kbd> missile</span><span><Kbd>F</Kbd> flares</span><span><Kbd>T</Kbd> target</span><span><Kbd>R</Kbd> target view</span><span><Kbd>C</Kbd> look back</span><span><Kbd>V</Kbd> camera</span><span><Kbd>I</Kbd> invert pitch ({s.invertPitch ? 'pull back to dive' : 'push forward to dive'})</span><span><Kbd>M</Kbd> map</span></>
          )}
        </div>
        <p className="mt-4 font-mono text-[10px] tracking-wider text-white/35">Starfighters: {shipCredits().length ? `${shipCredits().join('; ')} (CC-BY 4.0, via Sketchfab) and ` : ''}Quaternius "Ultimate Spaceships" (CC0). Sound effects: Kenney (CC0). Everything else is generated in code.</p>
      </div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// Map (pauses the game)
// ---------------------------------------------------------------------------
const MapView = ({ s, game }: { s: Snapshot; game: Game }) => {
  const blips = s.map ?? [];
  const R = 3000;
  const toX = (x: number) => 50 + (x / R) * 46;
  const toY = (z: number) => 50 - (z / R) * 46;
  const color: Record<MapBlip['kind'], string> = { player: '#e0f2fe', enemy: '#f87171', ally: '#86efac', station: '#67e8f9', capital: '#f43f5e', objective: '#facc15', crystal: '#c084fc', voss: '#f472b6', belt: '#a8a29e' };
  return (
    <motion.div key="map" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex items-center justify-center bg-black/70 backdrop-blur-sm pointer-events-auto p-3" data-game-ui>
      <div className="w-full max-w-[min(92vw,80vh)]">
        <div className="mb-2 flex items-center justify-between font-mono text-xs text-gray-300">
          <span className="tracking-[0.3em]">{s.location.toUpperCase()} · {s.actTitle}</span>
          <button onClick={() => game.toggleMap()} className="flex items-center gap-1 rounded border border-white/20 px-2 py-1 hover:border-white/50"><X size={12} /> CLOSE <Kbd>M</Kbd></button>
        </div>
        <div className="relative aspect-square w-full rounded-2xl border border-cyan-300/20 bg-[#050a14]/90 overflow-hidden">
          <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
            {[46, 30.7, 15.3].map(r => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="rgba(103,232,249,0.12)" strokeWidth="0.2" />)}
            <line x1="50" y1="2" x2="50" y2="98" stroke="rgba(103,232,249,0.08)" strokeWidth="0.2" />
            <line x1="2" y1="50" x2="98" y2="50" stroke="rgba(103,232,249,0.08)" strokeWidth="0.2" />
            {blips.map((b, i) => {
              const x = toX(b.x), y = toY(b.z), c = color[b.kind];
              if (b.kind === 'belt') return <g key={i}><circle cx={x} cy={y} r={((b.r ?? 600) / R) * 46} fill="none" stroke="rgba(168,162,158,0.35)" strokeWidth={(360 / R) * 46} /><text x={x} y={y} fill="#a8a29e" fontSize="2" textAnchor="middle">ASTEROID BELT</text></g>;
              if (b.kind === 'player') return <g key={i} transform={`translate(${x} ${y}) rotate(${(-(b.heading ?? 0) * 180) / Math.PI + 180})`}><path d="M0 -2.2 L1.5 1.6 L0 0.8 L-1.5 1.6 Z" fill={c} /></g>;
              const size = b.kind === 'capital' ? 2.2 : b.kind === 'station' ? 1.8 : b.kind === 'crystal' ? 0.6 : 0.9;
              return (
                <g key={i}>
                  {b.kind === 'station' || b.kind === 'capital' ? <rect x={x - size} y={y - size} width={size * 2} height={size * 2} fill={c} opacity={0.85} /> : <circle cx={x} cy={y} r={size} fill={c} />}
                  {b.label && b.kind !== 'crystal' && <text x={x} y={y - size - 1} fill={c} fontSize="1.9" textAnchor="middle" fontFamily="monospace">{b.label}</text>}
                </g>
              );
            })}
          </svg>
          {s.jammed && <div className="absolute inset-0 flex items-center justify-center font-mono text-red-300 bg-black/40">RADAR JAMMED · CONTACTS UNKNOWN</div>}
        </div>
        <div className="mt-3"><GalaxyRoute current={s.location} /></div>
        <div className="mt-2 flex flex-wrap gap-3 font-mono text-[10px] text-gray-400">
          {([['station', 'Relay'], ['ally', 'Juno'], ['enemy', 'Hostile'], ['voss', 'Voss'], ['capital', 'Dreadnought'], ['crystal', 'Skill crystal'], ['objective', 'Objective']] as const).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1"><span className="h-2 w-2 rounded-full" style={{ background: color[k] }} />{l}</span>
          ))}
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
  const r = s.result;
  const resumeUrl = PERSONAL_INFO.social.find(x => x.name === 'Resume')?.url;
  const share = async () => {
    try { await navigator.clipboard.writeText(`${window.location.origin}/?play`); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { /* clipboard blocked */ }
  };
  const btn = 'flex items-center justify-center gap-2 px-4 py-3 rounded-xl border text-xs font-mono uppercase tracking-wider transition-all duration-200';
  if (!r) return null;
  return (
    <motion.div key="victory" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ delay: 0.5 }} className="absolute inset-0 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px] pointer-events-auto" data-game-ui>
      <motion.div initial={{ scale: 0.9, y: 30 }} animate={{ scale: 1, y: 0 }} transition={{ type: 'spring', damping: 18, stiffness: 200, delay: 0.6 }} className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-6 md:p-8 shadow-[0_0_60px_rgba(139,92,246,0.35)]">
        <div className="grid gap-6 md:grid-cols-[1fr_15rem]">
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
            <p className="mt-5 text-sm text-gray-400">Built from scratch by Rahul Matta with Three.js: high-speed pursuits, a three-act story with voiced cutscenes, all running in your browser.</p>
          </div>
          <div>
            <div className="font-mono text-[10px] tracking-[0.3em] text-gray-500">TOP PILOTS</div>
            <ol className="mt-2 space-y-1.5">
              {s.board.map((e, i) => (
                <li key={i} className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-xs ${i === s.boardPlace ? 'bg-cyan-400/15 border border-cyan-300/40 text-white' : 'text-gray-300'}`}>
                  <span>{i + 1}. {e.rank} · {DIFFICULTY[e.difficulty]?.label ?? ''}</span><span>{e.score.toLocaleString()}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>
        <div className="mt-6 grid grid-cols-2 md:grid-cols-4 gap-3">
          <button onClick={() => game.start(1)} className={`${btn} border-cyan-400/50 text-cyan-200 hover:bg-cyan-400/10`}><RotateCcw size={15} /> Fly again</button>
          <button onClick={() => { onExit(); scrollToSection('projects'); }} className={`${btn} border-white/15 text-gray-200 hover:border-white/40`}><FolderGit2 size={15} /> Projects</button>
          {resumeUrl && <a href={resumeUrl} target="_blank" rel="noreferrer" className={`${btn} border-white/15 text-gray-200 hover:border-white/40`}><FileText size={15} /> Résumé</a>}
          <button onClick={share} className={`${btn} border-white/15 text-gray-200 hover:border-white/40`}><Link2 size={15} /> {copied ? 'Copied!' : 'Share'}</button>
          <button onClick={() => { onExit(); scrollToSection('contact'); }} className={`${btn} col-span-2 md:col-span-4 border-primary/50 text-violet-200 hover:bg-primary/10`}><Mail size={15} /> Get in touch</button>
        </div>
      </motion.div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// Flight HUD
// ---------------------------------------------------------------------------
const TouchControls = ({ game }: { game: Game }) => {
  const stick = useRef<{ id: number; x: number; y: number } | null>(null);
  const [knob, setKnob] = useState<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const R = 60;
  const release = () => { stick.current = null; game.setStick(0, 0); setKnob(null); };
  return (
    <>
      <div
        className="absolute left-0 top-1/4 bottom-0 w-1/2 pointer-events-auto touch-none"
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
      {knob && (
        <>
          <div className="absolute rounded-full border border-white/25 pointer-events-none" style={{ left: knob.ox - R, top: knob.oy - R, width: R * 2, height: R * 2 }} />
          <div className="absolute h-12 w-12 rounded-full bg-white/20 border border-white/40 pointer-events-none" style={{ left: knob.x - 24, top: knob.y - 24 }} />
        </>
      )}
      <div className="absolute right-3 bottom-24 flex flex-col items-end gap-3 pointer-events-auto" data-game-ui>
        <div className="flex gap-3">
          <button onPointerDown={() => game.dropFlares()} className="h-12 w-12 rounded-full border border-amber-300/50 bg-amber-400/10 text-amber-200 text-[9px] tracking-widest active:bg-amber-400/30">FLARE</button>
          <button onPointerDown={() => game.cycleTarget()} className="h-12 w-12 rounded-full border border-yellow-200/50 bg-yellow-300/10 text-yellow-100 text-[9px] tracking-widest active:bg-yellow-300/30">TGT</button>
          <button onPointerDown={() => game.togglePadlock()} className="h-12 w-12 rounded-full border border-white/40 bg-white/10 text-white text-[9px] tracking-widest active:bg-white/30">VIEW</button>
        </div>
        <div className="flex gap-3 items-end">
          <button onPointerDown={() => game.setBoost(true)} onPointerUp={() => game.setBoost(false)} onPointerCancel={() => game.setBoost(false)} onPointerLeave={() => game.setBoost(false)} className="h-14 w-14 rounded-full border border-cyan-300/50 bg-cyan-400/10 text-cyan-200 text-[9px] tracking-widest active:bg-cyan-400/30">BOOST</button>
          <button onPointerDown={() => game.fireMissile()} className="h-14 w-14 rounded-full border border-orange-300/60 bg-orange-400/10 text-orange-200 text-[9px] tracking-widest active:bg-orange-400/30">MSL</button>
          <button onPointerDown={() => game.setFire(true)} onPointerUp={() => game.setFire(false)} onPointerCancel={() => game.setFire(false)} onPointerLeave={() => game.setFire(false)} className="h-20 w-20 rounded-full border-2 border-red-300/60 bg-red-500/15 text-red-100 text-[10px] font-bold tracking-widest active:bg-red-500/35">FIRE</button>
        </div>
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

  return (
    <motion.div key="flight" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5 }} className="absolute inset-0 font-mono select-none pointer-events-none">
      {/* Objective */}
      <div className="absolute top-3 left-3 md:top-5 md:left-5 max-w-[62vw] sm:max-w-sm">
        <div className="text-[10px] tracking-[0.3em] text-cyan-300/80">{s.actTitle} <span className="text-white/40">· {s.location.toUpperCase()}</span></div>
        {o && (
          <div className="mt-1.5 rounded-lg border border-white/10 bg-black/45 px-3 py-2 backdrop-blur-sm">
            <div className="flex items-start gap-2 text-[12px] md:text-[13px] leading-snug text-white"><Crosshair size={13} className="mt-0.5 shrink-0 text-yellow-300" />{o.title}</div>
            {(o.count || o.timer !== undefined) && (
              <div className="mt-1 flex gap-3 text-[11px]">
                {o.count && <span className="text-yellow-200/90">{o.count}</span>}
                {o.timer !== undefined && <span className={o.timer < 30 ? 'text-red-300 animate-pulse' : 'text-orange-200'}>T-{Math.floor(o.timer / 60)}:{String(o.timer % 60).padStart(2, '0')}</span>}
              </div>
            )}
            {o.bar && (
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
          <motion.div key={s.comms.id} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute left-3 md:left-6 top-[176px] md:top-[184px] w-[min(92vw,460px)]">
            <div className="flex items-start gap-3 rounded-xl border bg-black/60 px-3.5 py-2.5 backdrop-blur-md" style={{ borderColor: `${sp.color}55`, boxShadow: `0 0 24px ${sp.color}22` }}>
              <Portrait speaker={s.comms.speaker} color={sp.color} size={48} />
              <div className="min-w-0">
                <div className="text-[10px] tracking-[0.2em]" style={{ color: sp.color }}>{sp.name.toUpperCase()} <span className="text-white/40">· {sp.role}</span></div>
                <div className="mt-0.5 text-[12.5px] md:text-sm leading-snug text-gray-100 font-sans">{s.comms.text}</div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Target */}
      {s.target && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 md:top-5 text-center hidden sm:block">
          <div className={`text-[10px] tracking-[0.3em] ${s.target.hostile ? 'text-red-300' : 'text-green-300'}`}>TARGET {s.lock === 'locked' ? '· LOCKED' : s.lock === 'locking' ? '· LOCKING' : ''}</div>
          <div className="text-sm font-bold text-white">{s.target.name}</div>
          <div className="mx-auto mt-1 h-1.5 w-40 -skew-x-12 overflow-hidden border border-white/15 bg-black/50"><div className="h-full bg-red-400" style={{ width: `${s.target.hp}%` }} /></div>
          <div className="mt-0.5 text-[10px] text-white/50">{s.target.dist} m</div>
        </div>
      )}

      {/* Pursuit range: how far ahead the target is. Keep it out of the red */}
      {s.chase && (
        <div className="absolute left-1/2 top-[86px] md:top-[100px] -translate-x-1/2 w-[min(70vw,260px)] text-center">
          <div className={`text-[9px] tracking-[0.3em] ${s.chase.danger > 0 ? 'text-red-300 animate-pulse' : 'text-white/50'}`}>{s.chase.danger > 0 ? 'LOSING HIM' : 'RANGE'}</div>
          <div className="relative mt-1 h-1.5 overflow-hidden rounded-full bg-gradient-to-r from-emerald-400/70 via-amber-300/70 to-red-500/80">
            <div className="absolute top-1/2 h-3 w-1 -translate-y-1/2 rounded bg-white shadow-[0_0_6px_white]" style={{ left: `calc(${(s.chase.range * 100).toFixed(1)}% - 2px)` }} />
          </div>
          <div className="mt-0.5 flex justify-between text-[8px] tracking-[0.2em] text-white/35"><span>CLOSE</span><span>BOOST</span><span>LOST</span></div>
        </div>
      )}

      {/* Warnings */}
      <div className="absolute inset-x-0 top-[30%] flex flex-col items-center gap-2">
        {s.incoming && <div className="rounded border border-red-500/70 bg-red-600/20 px-3 py-1 text-sm font-bold tracking-[0.3em] text-red-300 animate-pulse">MISSILE INCOMING · {s.touch ? 'FLARE' : 'F'} FOR FLARES</div>}
        {s.warning && <div className="rounded border border-orange-400/60 bg-orange-500/15 px-3 py-1 text-xs font-bold tracking-[0.25em] text-orange-200 animate-pulse">{s.warning}</div>}
        {s.jammed && <div className="text-xs tracking-[0.3em] text-red-300 animate-pulse">RADAR JAMMED</div>}
        {s.repairing && <div className="text-xs tracking-[0.3em] text-green-300">REPAIR DRONES ACTIVE · HOLD STEADY</div>}
        {s.overheated && <div className="text-xs tracking-[0.3em] text-red-300">LASERS OVERHEATED</div>}
        {s.hangarPrompt && (
          <button onClick={() => game.openHangar()} className="pointer-events-auto rounded border border-cyan-300/50 bg-cyan-400/10 px-3 py-1 text-xs tracking-[0.25em] text-cyan-200" data-game-ui>
            HANGAR · {s.touch ? 'TAP' : 'PRESS H'} TO SWAP SHIPS
          </button>
        )}
      </div>

      {!s.touch && !s.mouseAim && !s.pad && (
        <div className="absolute inset-x-0 bottom-44 text-center text-[10px] tracking-[0.25em] text-white/55">CLICK TO FLY WITH THE MOUSE (OR USE THE ARROW KEYS) · ESC RELEASES IT</div>
      )}

      {/* Ship status */}
      <div className="absolute bottom-3 left-3 md:bottom-6 md:left-6 space-y-1.5">
        <Meter label="SHIELD" value={s.shield} color="#22d3ee" />
        <Meter label="HULL" value={s.hull} color={s.hull < 30 ? '#f87171' : '#a78bfa'} warn={s.hull < 30} />
        <Meter label="HEAT" value={s.heat} color={s.overheated ? '#ef4444' : s.heat > 70 ? '#f59e0b' : '#fde68a'} warn={s.overheated} />
        <Meter label="BOOST" value={s.boost} color="#67e8f9" />
      </div>

      {/* Weapons */}
      <div className={`absolute ${s.touch ? 'top-14 right-3' : 'bottom-6 right-6'} flex flex-col items-end gap-1.5 text-[10px] tracking-[0.2em]`}>
        <div className="flex items-center gap-2 text-white/70">MISSILES {!s.touch && <Kbd>E</Kbd>}
          <div className="flex gap-1">{Array.from({ length: s.maxMissiles }, (_, i) => <span key={i} className={`h-3 w-2.5 -skew-x-12 border ${i < s.missiles ? 'bg-orange-400 border-orange-300 shadow-[0_0_8px_rgba(251,146,60,0.9)]' : 'border-white/20 bg-black/40'}`} />)}</div>
        </div>
        <div className="flex items-center gap-2 text-white/70"><Flame size={12} className="text-amber-300" /> FLARES {!s.touch && <Kbd>F</Kbd>}
          <div className="flex gap-1">{Array.from({ length: s.maxFlares }, (_, i) => <span key={i} className={`h-2.5 w-2.5 rounded-full border ${i < s.flares ? 'bg-amber-300 border-amber-200' : 'border-white/20'}`} />)}</div>
        </div>
        {!s.touch && <div className="flex items-center gap-2 text-white/60"><Gauge size={12} /> THROTTLE {Math.round(s.throttle * 100)}% · {s.speed} m/s {!s.pad && <><Kbd>W</Kbd><Kbd>S</Kbd></>}</div>}
        {!s.touch && !s.pad && <div className="text-white/45"><Kbd>C</Kbd> LOOK BACK · <Kbd>R</Kbd> TARGET VIEW {s.padlock ? 'ON' : ''} · <Kbd>V</Kbd> CAMERA · <Kbd>I</Kbd> {s.invertPitch ? 'PULL BACK TO DIVE' : 'PUSH FORWARD TO DIVE'}</div>}
      </div>

      {s.touch && <TouchControls game={game} />}

      {/* Banners */}
      <AnimatePresence>
        {s.banner && !paused && (
          <motion.div key={s.banner.id} initial={{ opacity: 0, scale: 1.4, letterSpacing: '0.6em' }} animate={{ opacity: 1, scale: 1, letterSpacing: '0.2em' }} exit={{ opacity: 0, y: -20 }} transition={{ duration: 0.5 }} className="absolute inset-x-0 top-[18%] text-center px-4">
            <div className={`text-2xl md:text-5xl font-bold ${tone[s.banner.tone]} drop-shadow-[0_0_25px_rgba(139,92,246,0.9)]`}>{s.banner.title}</div>
            {s.banner.sub && <div className="mt-3 text-xs md:text-sm tracking-[0.12em] text-gray-300 font-sans">{s.banner.sub}</div>}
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
        else if (st.phase === 'hangar') game.closeHangar();
        else if (st.phase === 'title' && document.querySelector('[data-hangar-open]')) return;
        else onExit();
      } else if (e.key === 'Enter' && st.phase === 'title' && !st.arriving) {
        gsfx.ui();
        game.start(1);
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
        {s.phase === 'title' && !s.arriving && <Title game={game} s={s} onExit={onExit} />}
        {(s.phase === 'playing' || s.phase === 'paused') && <Flight game={game} s={s} onExit={onExit} />}
        {s.phase === 'map' && <MapView game={game} s={s} />}
        {s.phase === 'cutscene' && <Cinema game={game} s={s} />}
        {s.phase === 'hangar' && <Hangar game={game} s={s} onClose={() => game.closeHangar()} />}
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
  const popupRef = useRef<HTMLDivElement>(null);
  const [game, setGame] = useState<Game | null>(null);
  const [failed, setFailed] = useState(false);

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
      className={`fixed inset-0 z-[70] bg-black overflow-hidden ${active ? '' : 'pointer-events-none'}`}
      onContextMenu={e => e.preventDefault()}
    >
      <div ref={hostRef} className="absolute inset-0" />
      <div ref={popupRef} className="absolute inset-0 pointer-events-none overflow-hidden" />
      {game && active && <Hud game={game} onExit={close} />}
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
