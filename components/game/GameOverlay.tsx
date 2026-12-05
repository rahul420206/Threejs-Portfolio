import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Volume2, VolumeX, RotateCcw, FolderGit2, FileText, Mail, Link2, Trophy, Gem, Pause, Play, Rocket, Zap, RefreshCw, Sparkles, Shield, Crosshair, Wrench, Gamepad2, Flame } from 'lucide-react';
import { useGame, ALL_SKILLS } from './GameContext';
import { Game } from './engine/Game';
import { Snapshot, Toast } from './engine/store';
import { DIFFICULTY, Difficulty } from './engine/upgrades';
import { gsfx } from './engine/audio';
import { PERSONAL_INFO } from '../../constants';
import { isMuted, setMuted } from '../../utils/sound';

const scrollToSection = (id: string) => {
  // Wait for the content layer to fade back in before scrolling
  setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 350);
};

const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="px-1.5 py-0.5 rounded border border-white/25 bg-white/5 text-[10px] text-white/80 font-mono">{children}</kbd>
);

const Bar = ({ label, value, color, max }: { label: string; value: number; color: string; max?: number }) => (
  <div className="flex items-center gap-2.5">
    <span className="w-12 text-[10px] tracking-[0.22em] text-white/60">{label}</span>
    <div className="relative h-2.5 w-28 sm:w-36 md:w-56 -skew-x-12 overflow-hidden border border-white/15 bg-black/40">
      <div className="h-full transition-[width] duration-150 ease-out" style={{ width: `${value}%`, background: color, boxShadow: `0 0 14px ${color}` }} />
    </div>
    <span className="hidden sm:inline w-10 text-[10px] tabular-nums text-white/50">{max ? Math.round((value / 100) * max) : value}</span>
  </div>
);

const RANK_COLOR: Record<string, string> = { S: '#facc15', A: '#67e8f9', B: '#a78bfa', C: '#94a3b8', D: '#64748b' };
const RARITY = {
  common: { ring: 'border-white/15', glow: 'rgba(148,163,184,0.25)', label: 'text-slate-300' },
  rare: { ring: 'border-cyan-300/50', glow: 'rgba(34,211,238,0.35)', label: 'text-cyan-300' },
  epic: { ring: 'border-fuchsia-400/60', glow: 'rgba(232,121,249,0.45)', label: 'text-fuchsia-300' },
} as const;
const TAG_ICON = { weapon: Crosshair, defense: Shield, utility: Wrench } as const;

// ---------------------------------------------------------------------------
// Title card
// ---------------------------------------------------------------------------
const Title = ({ game, s, onExit }: { game: Game; s: Snapshot; onExit: () => void }) => {
  const best = s.board[0];
  return (
    <motion.div
      key="title"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.35 } }}
      transition={{ duration: 0.9, delay: 0.2 }}
      className="absolute inset-0 flex flex-col justify-end p-6 md:p-12 pointer-events-none"
      style={{ background: 'linear-gradient(to top, rgba(2,2,8,0.88) 0%, rgba(2,2,8,0.3) 48%, transparent 72%)' }}
    >
      <div className="max-w-2xl pointer-events-auto" data-game-ui>
        <p className="font-mono text-[11px] md:text-xs tracking-[0.4em] text-cyan-300/80">RAHUL MATTA PRESENTS</p>
        <h1 className="mt-2 text-5xl md:text-8xl font-extrabold tracking-tight text-white leading-none drop-shadow-[0_0_30px_rgba(139,92,246,0.6)]">
          PERIHELION
        </h1>
        <p className="mt-4 max-w-xl text-sm md:text-base text-gray-300">
          Fight through the belt and choose your own route: every jump gate leads somewhere different and carries an upgrade. Break the dreadnought and recover the skills scattered in the debris.
        </p>

        {/* Difficulty */}
        <div className="mt-6 flex flex-wrap items-center gap-2">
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

        <div className="mt-6 flex flex-wrap items-center gap-4">
          <button
            onClick={() => game.start()}
            className="group relative rounded-full p-[1.5px] bg-gradient-to-r from-cyan-400 via-primary to-fuchsia-500 shadow-[0_0_35px_rgba(139,92,246,0.55)] hover:shadow-[0_0_55px_rgba(34,211,238,0.7)] transition-shadow"
          >
            <span className="flex items-center gap-3 rounded-full bg-[#07070d]/85 px-8 py-4 font-mono text-sm font-bold tracking-[0.3em] text-white">
              <Rocket size={18} className="text-cyan-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-transform" />
              LAUNCH
              {!s.touch && <Kbd>{s.pad ? 'A' : 'ENTER'}</Kbd>}
            </span>
          </button>
          <button onClick={onExit} className="font-mono text-xs tracking-[0.2em] text-gray-400 hover:text-white transition-colors">
            BACK TO PORTFOLIO
          </button>
          {best && (
            <span className="flex items-center gap-1.5 font-mono text-xs text-yellow-300/90">
              <Trophy size={14} /> BEST {best.score.toLocaleString()} · RANK {best.rank}
            </span>
          )}
        </div>

        <div className="mt-6 flex flex-wrap gap-x-5 gap-y-2 font-mono text-[11px] text-gray-400">
          {s.touch ? (
            <>
              <span>Drag to fly — guns fire automatically</span>
              <span>Buttons: missiles · roll · boost · nova</span>
            </>
          ) : s.pad ? (
            <>
              <span className="flex items-center gap-1.5"><Gamepad2 size={13} /> Controller connected</span>
              <span><Kbd>L-STICK</Kbd> fly</span><span><Kbd>RT</Kbd> fire</span><span><Kbd>A</Kbd> roll</span>
              <span><Kbd>B</Kbd> missiles</span><span><Kbd>RB</Kbd> boost</span><span><Kbd>Y</Kbd> nova</span>
            </>
          ) : (
            <>
              <span><Kbd>MOUSE</Kbd> fly &amp; aim</span>
              <span><Kbd>CLICK</Kbd> fire</span>
              <span><Kbd>E</Kbd> missiles</span>
              <span><Kbd>Q</Kbd> nova</span>
              <span><Kbd>SPACE</Kbd> roll</span>
              <span><Kbd>SHIFT</Kbd> boost</span>
              <span><Kbd>ESC</Kbd> pause</span>
            </>
          )}
        </div>
        <p className="mt-5 font-mono text-[10px] tracking-wider text-white/35">
          Every ship, rock, planet, texture and sound here is generated by code at load time. No model, image or audio files.
        </p>
      </div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// Route choice: mirrors the jump gates in space, left to right. Flying is the input;
// nothing pauses. The card the ship is lined up with lights up.
// ---------------------------------------------------------------------------
const RouteBar = ({ s }: { s: Snapshot }) => {
  const routes = s.routes ?? [];
  return (
    <motion.div
      key="routes"
      initial={{ opacity: 0, y: -16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      className="absolute inset-x-0 top-20 md:top-24 flex flex-col items-center px-3"
    >
      <div className="text-[10px] md:text-xs tracking-[0.4em] text-white/70">CHOOSE YOUR ROUTE · FLY THROUGH A GATE</div>
      <div className={`mt-2 grid w-full max-w-3xl gap-2 ${routes.length === 3 ? 'grid-cols-3' : 'grid-cols-2 max-w-xl'}`}>
        {routes.map((r, i) => {
          const on = s.routeFocus === i;
          const u = r.upgrade;
          return (
            <div
              key={i}
              className={`rounded-xl border bg-black/55 px-2.5 py-2 md:px-3.5 md:py-2.5 backdrop-blur-sm transition-all duration-150 ${on ? 'scale-[1.04]' : 'opacity-60'}`}
              style={{ borderColor: on ? r.css : 'rgba(255,255,255,0.12)', boxShadow: on ? `0 0 28px ${r.css}55, inset 0 0 18px ${r.css}22` : 'none' }}
            >
              <div className="truncate text-[11px] md:text-sm font-bold tracking-[0.12em]" style={{ color: r.css }}>
                {r.hard ? '\u2620 ' : ''}{r.name.toUpperCase()}
              </div>
              <div className="hidden sm:block truncate text-[10px] text-gray-400">{r.blurb}</div>
              {u ? (
                <div className={`mt-1 truncate text-[10px] md:text-xs font-semibold ${RARITY[u.rarity].label}`}>
                  + {u.name} <span className="text-white/40">Lv{u.level}</span>
                </div>
              ) : (
                <div className="mt-1 text-[10px] text-gray-500">No upgrades left</div>
              )}
            </div>
          );
        })}
      </div>
    </motion.div>
  );
};

// "Upgrade acquired": slides in at the side and leaves on its own
const UpgradeToast = ({ t }: { t: Toast }) => {
  const r = RARITY[t.rarity];
  const Icon = TAG_ICON[t.tag as keyof typeof TAG_ICON] ?? Sparkles;
  return (
    <motion.div
      key={t.key}
      initial={{ opacity: 0, x: 60 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 40 }}
      transition={{ type: 'spring', damping: 18, stiffness: 220 }}
      className={`absolute right-3 md:right-6 top-[38%] w-60 md:w-72 rounded-2xl border bg-[#0b0b16]/85 p-3 md:p-4 backdrop-blur-sm ${r.ring}`}
      style={{ boxShadow: `0 0 30px ${r.glow}` }}
    >
      <div className="flex items-center justify-between">
        <span className="text-[9px] tracking-[0.3em] text-white/50">{t.source}</span>
        <span className={`text-[9px] tracking-[0.3em] ${r.label}`}>{t.rarity.toUpperCase()}</span>
      </div>
      <div className="mt-2 flex items-center gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5">
          <Icon size={18} className={r.label} />
        </div>
        <div className="min-w-0">
          <div className="truncate text-sm md:text-base font-bold text-white">{t.name}</div>
          <div className="truncate text-[11px] text-gray-400">{t.desc}</div>
        </div>
      </div>
      <div className="mt-2.5 flex gap-1">
        {Array.from({ length: t.max }, (_, k) => (
          <span key={k} className={`h-1.5 flex-1 rounded-full ${k < t.level ? 'bg-cyan-300' : 'bg-white/10'}`} />
        ))}
      </div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// Mission report
// ---------------------------------------------------------------------------
const Report = ({ game, s, onExit }: { game: Game; s: Snapshot; onExit: () => void }) => {
  const [copied, setCopied] = useState(false);
  const accuracy = s.shots ? Math.min(100, Math.round((s.hits / s.shots) * 100)) : 0;
  const resumeUrl = PERSONAL_INFO.social.find(x => x.name === 'Resume')?.url;
  const share = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/?play`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked */ }
  };
  const btn = 'flex items-center justify-center gap-2 px-4 py-3 rounded-xl border text-sm font-mono uppercase tracking-wider transition-all duration-200';

  return (
    <motion.div
      key="report"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ delay: 0.5 }}
      className="absolute inset-0 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[3px] pointer-events-auto"
      data-game-ui
    >
      <motion.div
        initial={{ scale: 0.88, y: 30 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: 'spring', damping: 18, stiffness: 200, delay: 0.6 }}
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-6 md:p-8 shadow-[0_0_60px_rgba(139,92,246,0.35)]"
      >
        <div className="grid gap-6 md:grid-cols-[1fr_15rem]">
          <div>
            <p className="font-mono text-xs tracking-[0.3em] text-red-400">HULL BREACH · {DIFFICULTY[s.difficulty].label.toUpperCase()}</p>
            <h2 className="mt-1 text-3xl md:text-4xl font-bold text-white">Mission Report</h2>

            <div className="mt-5 flex items-center gap-5">
              <motion.div
                initial={{ scale: 2.4, opacity: 0, rotate: -12 }}
                animate={{ scale: 1, opacity: 1, rotate: 0 }}
                transition={{ delay: 1.0, type: 'spring', damping: 10, stiffness: 160 }}
                className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border-2 text-5xl font-black"
                style={{ color: RANK_COLOR[s.rank], borderColor: RANK_COLOR[s.rank], boxShadow: `0 0 30px ${RANK_COLOR[s.rank]}66` }}
              >
                {s.rank}
              </motion.div>
              <div>
                <div className="font-mono text-4xl md:text-5xl font-bold bg-gradient-to-r from-cyan-300 via-primary to-fuchsia-400 bg-clip-text text-transparent">
                  {s.score.toLocaleString()}
                </div>
                <div className="mt-1 flex items-center gap-2 text-sm text-gray-400 font-mono">
                  <Trophy size={14} className="text-yellow-400" />
                  {s.isNewHigh ? <span className="text-yellow-300 animate-pulse">NEW HIGH SCORE!</span> : <>Best: {s.highScore.toLocaleString()}</>}
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-4 gap-2 text-center">
              {[['Sector', s.wave], ['Kills', s.kills], ['Accuracy', `${accuracy}%`], ['Best combo', s.bestCombo]].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-white/5 border border-white/10 py-2.5">
                  <div className="text-lg font-bold text-white font-mono">{value}</div>
                  <div className="text-[9px] uppercase tracking-widest text-gray-500">{label}</div>
                </div>
              ))}
            </div>

            {s.upgrades.length > 0 && (
              <div className="mt-5">
                <div className="text-xs font-mono text-gray-400 flex items-center gap-1.5"><Sparkles size={13} className="text-cyan-300" /> Loadout</div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {s.upgrades.map(u => (
                    <span key={u.id} className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-cyan-500/10 border border-cyan-400/30 text-cyan-100">
                      {u.name}{u.level > 1 ? ` ×${u.level}` : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="mt-5">
              <div className="flex items-center justify-between text-xs font-mono text-gray-400">
                <span className="flex items-center gap-1.5"><Gem size={13} className="text-purple-400" /> Skills recovered</span>
                <span>{s.skills.length}/{s.totalSkills}</span>
              </div>
              <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-primary to-cyan-400" style={{ width: `${(s.skills.length / Math.max(1, s.totalSkills)) * 100}%` }} />
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {s.skills.map(k => (
                  <span key={k} className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-purple-500/20 border border-purple-400/40 text-purple-100">{k}</span>
                ))}
                {s.skills.length < s.totalSkills && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-mono border border-dashed border-white/15 text-gray-500">
                    +{s.totalSkills - s.skills.length} more out there…
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Leaderboard */}
          <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 self-start">
            <div className="font-mono text-[11px] tracking-[0.3em] text-gray-400 flex items-center gap-1.5"><Trophy size={13} className="text-yellow-400" /> TOP PILOTS</div>
            <ol className="mt-3 space-y-1.5">
              {s.board.map((e, i) => (
                <li key={i} className={`flex items-center justify-between rounded-lg px-2.5 py-1.5 font-mono text-xs ${i === s.boardPlace ? 'bg-cyan-400/15 border border-cyan-300/40 text-white' : 'text-gray-400'}`}>
                  <span className="flex items-center gap-2">
                    <span className="w-3 text-gray-500">{i + 1}</span>
                    <span style={{ color: RANK_COLOR[e.rank] }} className="font-bold">{e.rank}</span>
                    <span className="text-[10px] text-gray-500">S{e.wave} · {DIFFICULTY[e.difficulty]?.label ?? ''}</span>
                  </span>
                  <span className="tabular-nums">{e.score.toLocaleString()}</span>
                </li>
              ))}
            </ol>
            {s.boardPlace >= 0 && <p className="mt-3 text-[11px] text-cyan-300 font-mono">You placed #{s.boardPlace + 1}!</p>}
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-gray-400">Enjoyed the flight? The real stuff I build is just as fun to explore.</p>

        <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
          <button onClick={() => game.start()} className={`${btn} col-span-2 md:col-span-4 bg-primary/90 hover:bg-primary border-primary text-white shadow-[0_0_25px_rgba(139,92,246,0.5)]`}>
            <RotateCcw size={16} /> Fly again
          </button>
          <button onClick={() => { onExit(); scrollToSection('projects'); }} className={`${btn} border-white/15 text-gray-200 hover:border-cyan-400/60 hover:text-cyan-300`}>
            <FolderGit2 size={16} /> Projects
          </button>
          <a href={resumeUrl} target="_blank" rel="noopener noreferrer" className={`${btn} border-white/15 text-gray-200 hover:border-cyan-400/60 hover:text-cyan-300`}>
            <FileText size={16} /> Resume
          </a>
          <button onClick={() => { onExit(); scrollToSection('contact'); }} className={`${btn} border-white/15 text-gray-200 hover:border-cyan-400/60 hover:text-cyan-300`}>
            <Mail size={16} /> Hire me
          </button>
          <button onClick={share} className={`${btn} border-white/15 text-gray-200 hover:border-cyan-400/60 hover:text-cyan-300`}>
            <Link2 size={16} /> {copied ? 'Copied!' : 'Challenge'}
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// In-flight HUD
// ---------------------------------------------------------------------------
const Flight = ({ game, s, onExit }: { game: Game; s: Snapshot; onExit: () => void }) => {
  const [muted, setMutedState] = useState(isMuted());
  const toggleMute = () => { setMuted(!muted); setMutedState(!muted); };
  const paused = s.phase === 'paused';
  const tone = { info: 'text-white', warn: 'text-red-400', good: 'text-cyan-300' } as const;
  const chip = 'p-2 rounded-lg border border-white/10 bg-black/40 text-gray-300 hover:text-white hover:border-white/30 backdrop-blur-sm';
  const novaReady = s.nova >= 100;

  return (
    <motion.div key="flight" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.5 }} className="absolute inset-0 font-mono select-none pointer-events-none">
      {/* Top bar */}
      <div className="absolute top-0 inset-x-0 flex items-start justify-between p-4 md:p-6">
        <div>
          <div className="text-[10px] tracking-[0.3em] text-cyan-300/70">SCORE</div>
          <div className="text-3xl md:text-4xl font-bold text-white tabular-nums drop-shadow-[0_0_12px_rgba(34,211,238,0.6)]">
            {s.score.toLocaleString()}
          </div>
          <AnimatePresence>
            {s.mult > 1 && (
              <motion.div key="mult" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="mt-1 inline-block px-2 py-0.5 rounded bg-yellow-400/15 border border-yellow-400/50 text-yellow-300 text-xs font-bold">
                <motion.span key={s.mult} initial={{ scale: 1.5 }} animate={{ scale: 1 }} className="inline-block">COMBO x{s.mult}</motion.span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="absolute left-1/2 -translate-x-1/2 top-4 md:top-6 text-center">
          {s.boss ? (
            <div className="w-[52vw] max-w-xl">
              <div className="text-[10px] tracking-[0.4em] text-red-300">{s.boss.name}</div>
              <div className="mt-1.5 h-2 -skew-x-12 border border-red-400/40 bg-black/50 overflow-hidden">
                <div className="h-full bg-gradient-to-r from-red-500 to-orange-400 transition-[width] duration-200" style={{ width: `${s.boss.hp}%`, boxShadow: '0 0 16px rgba(248,113,113,0.9)' }} />
              </div>
            </div>
          ) : (
            <div className="hidden sm:block">
              <div className="text-[10px] tracking-[0.3em] text-gray-500">SECTOR {s.wave || '-'}{s.routeName ? ` · ${s.routeName.toUpperCase()}` : ''}</div>
              <div className="text-sm font-bold tracking-[0.2em] text-white/90">{s.sectorName.toUpperCase()}</div>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 pointer-events-auto" data-game-ui>
          <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} className={chip}>
            {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
          </button>
          <button onClick={() => game.togglePause()} aria-label={paused ? 'Resume' : 'Pause'} className={chip}>
            {paused ? <Play size={18} /> : <Pause size={18} />}
          </button>
          <button onClick={onExit} className={`${chip} flex items-center gap-1.5 px-3 text-xs hover:border-red-400/60`}>
            <X size={16} /> EXIT
          </button>
        </div>
      </div>

      {/* Ship status */}
      <div className="absolute bottom-4 left-4 md:bottom-6 md:left-6 space-y-2">
        {s.upgrades.length > 0 && (
          <div className="flex flex-wrap gap-1 max-w-[18rem] pb-1">
            {s.upgrades.map(u => (
              <span key={u.id} className="px-1.5 py-0.5 rounded text-[9px] tracking-wider bg-cyan-400/10 border border-cyan-300/25 text-cyan-100/90">
                {u.name.toUpperCase()}{u.level > 1 ? ` ${u.level}` : ''}
              </span>
            ))}
          </div>
        )}
        <Bar label="SHIELD" value={s.shield} max={s.shieldMax} color="#22d3ee" />
        <Bar label="HULL" value={s.hull} max={s.hullMax} color={s.hull < 30 ? '#f87171' : '#a78bfa'} />
        <div className="flex items-center gap-2 pt-1 text-[11px] text-purple-200/80">
          <Gem size={13} className="text-purple-400" /> SKILLS {s.skills.length}/{s.totalSkills}
        </div>
      </div>

      {/* Weapons */}
      <div className="absolute bottom-4 right-4 md:bottom-6 md:right-6 flex flex-col items-end gap-2">
        {s.touch && (
          <div className="flex flex-col items-center gap-3 pb-2 pointer-events-auto" data-game-ui>
            <button onPointerDown={() => game.fireNova()} className={`h-14 w-14 rounded-full border text-[9px] tracking-widest ${novaReady ? 'border-indigo-300 bg-indigo-400/30 text-white animate-pulse shadow-[0_0_25px_rgba(165,180,252,0.8)]' : 'border-indigo-300/30 bg-indigo-400/5 text-indigo-200/50'}`}>
              NOVA
            </button>
            <button
              onPointerDown={() => game.setBoost(true)}
              onPointerUp={() => game.setBoost(false)}
              onPointerCancel={() => game.setBoost(false)}
              onPointerLeave={() => game.setBoost(false)}
              className="h-14 w-14 rounded-full border border-cyan-300/50 bg-cyan-400/10 text-cyan-200 text-[9px] tracking-widest active:bg-cyan-400/30"
            >
              BOOST
            </button>
            <button onPointerDown={() => game.roll()} className="h-14 w-14 rounded-full border border-purple-300/50 bg-purple-400/10 text-purple-200 text-[9px] tracking-widest active:bg-purple-400/30">
              ROLL
            </button>
            <button onPointerDown={() => game.fireMissiles()} className="h-16 w-16 rounded-full border border-orange-300/60 bg-orange-400/10 text-orange-200 text-[9px] tracking-widest active:bg-orange-400/30">
              MISSILE
            </button>
          </div>
        )}
        <AnimatePresence>
          {s.overdrive > 0 && (
            <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-2">
              <Flame size={12} className="text-amber-300" />
              <span className="text-[10px] tracking-[0.22em] text-amber-200">OVERDRIVE</span>
              <div className="h-2 w-24 -skew-x-12 overflow-hidden border border-amber-300/40 bg-black/40">
                <div className="h-full bg-amber-300" style={{ width: `${s.overdrive * 100}%`, boxShadow: '0 0 12px #fbbf24' }} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className={`flex items-center gap-2 ${novaReady ? 'animate-pulse' : ''}`}>
          <Sparkles size={12} className={novaReady ? 'text-indigo-200' : 'text-indigo-300/60'} />
          <span className={`text-[10px] tracking-[0.22em] ${novaReady ? 'text-indigo-100' : 'text-white/60'}`}>{novaReady ? 'NOVA READY' : 'NOVA'}</span>
          <div className={`h-2.5 w-24 sm:w-36 md:w-44 -skew-x-12 overflow-hidden border bg-black/40 ${novaReady ? 'border-indigo-200' : 'border-white/15'}`}>
            <div className="h-full bg-gradient-to-r from-indigo-400 to-fuchsia-400 transition-[width] duration-200" style={{ width: `${s.nova}%`, boxShadow: novaReady ? '0 0 18px #a5b4fc' : 'none' }} />
          </div>
          {!s.touch && <Kbd>{s.pad ? 'Y' : 'Q'}</Kbd>}
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline text-[10px] tracking-[0.22em] text-white/60">MISSILES</span>
          <div className="flex gap-1">
            {Array.from({ length: s.maxMissiles }, (_, i) => (
              <span key={i} className={`h-3 w-4 -skew-x-12 border ${i < s.missiles ? 'bg-orange-400 border-orange-300 shadow-[0_0_10px_rgba(251,146,60,0.9)]' : 'border-white/20 bg-black/40'}`} />
            ))}
          </div>
          {!s.touch && <Kbd>{s.pad ? 'B' : 'E'}</Kbd>}
        </div>
        <div className="flex items-center gap-2">
          <Zap size={12} className="text-cyan-300" />
          <div className="h-2 w-24 sm:w-36 md:w-44 -skew-x-12 overflow-hidden border border-white/15 bg-black/40">
            <div className="h-full bg-cyan-300 transition-[width] duration-150" style={{ width: `${s.boost}%`, boxShadow: '0 0 12px #22d3ee' }} />
          </div>
          {!s.touch && <Kbd>{s.pad ? 'RB' : 'SHIFT'}</Kbd>}
        </div>
        {!s.touch && (
          <div className={`flex items-center gap-2 text-[10px] tracking-[0.22em] ${s.rollReady ? 'text-purple-200' : 'text-white/25'}`}>
            <RefreshCw size={12} /> ROLL <Kbd>{s.pad ? 'A' : 'SPACE'}</Kbd>
          </div>
        )}
      </div>

      <AnimatePresence>{s.routes && !paused && <RouteBar s={s} />}</AnimatePresence>
      <AnimatePresence>{s.toast && !paused && <UpgradeToast key={s.toast.key} t={s.toast} />}</AnimatePresence>

      {/* Banners */}
      <AnimatePresence>
        {s.banner && !paused && (
          <motion.div
            key={s.banner.id}
            initial={{ opacity: 0, scale: 1.5, letterSpacing: '0.7em' }}
            animate={{ opacity: 1, scale: 1, letterSpacing: '0.24em' }}
            exit={{ opacity: 0, y: -20 }}
            transition={{ duration: 0.45 }}
            className="absolute inset-x-0 top-[22%] text-center px-4"
          >
            <div className={`text-2xl md:text-5xl font-bold ${tone[s.banner.tone]} drop-shadow-[0_0_25px_rgba(139,92,246,0.9)] ${s.banner.tone === 'warn' ? 'animate-pulse' : ''}`}>
              {s.banner.title}
            </div>
            {s.banner.sub && <div className="mt-3 text-xs md:text-sm tracking-[0.12em] text-gray-300">{s.banner.sub}</div>}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Pause menu */}
      <AnimatePresence>
        {paused && (
          <motion.div key="pause" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 flex items-center justify-center bg-black/55 backdrop-blur-sm pointer-events-auto" data-game-ui>
            <div className="w-full max-w-xs text-center">
              <div className="text-4xl font-bold tracking-[0.3em] text-white">PAUSED</div>
              <div className="mt-2 text-xs text-gray-400 tracking-widest">SECTOR {s.wave} · {s.sectorName.toUpperCase()}</div>
              <div className="mt-8 space-y-3">
                <button onClick={() => game.togglePause()} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-primary/90 hover:bg-primary text-white text-sm tracking-widest">
                  <Play size={16} /> RESUME
                </button>
                <button onClick={() => game.start()} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-white/15 text-gray-200 hover:border-cyan-400/60 text-sm tracking-widest">
                  <RotateCcw size={16} /> RESTART
                </button>
                <button onClick={onExit} className="w-full flex items-center justify-center gap-2 py-3 rounded-xl border border-white/15 text-gray-200 hover:border-red-400/60 text-sm tracking-widest">
                  <X size={16} /> EXIT TO PORTFOLIO
                </button>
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
        if (st.phase === 'playing' || st.phase === 'paused') game.togglePause();
        else onExit();
      } else if (e.key === 'Enter' && (st.phase === 'title' || st.phase === 'over') && !st.arriving) {
        gsfx.ui();
        game.start();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, onExit]);

  // Hide the system cursor in flight: the 3D reticle is the cursor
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
        {s.phase === 'over' && <Report game={game} s={s} onExit={onExit} />}
      </AnimatePresence>
    </div>
  );
};

// ---------------------------------------------------------------------------
// Host: owns the canvas and the engine's lifetime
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
    // A fresh canvas per engine instance, so nothing is left over from a previous run
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 h-full w-full block';
    canvas.style.touchAction = 'none';
    hostRef.current!.appendChild(canvas);
    // The engine builds in small steps (shaders compile in parallel) while the page is in
    // hyperspace, so the warp never stutters. It is revealed once it is ready and the jump has
    // lasted long enough to feel like one.
    const started = performance.now();
    const MIN_WARP_MS = 1500;
    let timer = 0;
    Game.create(canvas, { skills: ALL_SKILLS, popupLayer: popupRef.current! })
      .then(g => {
        if (cancelled) { g.dispose(); return; }
        instance = g;
        setGame(g);
        timer = window.setTimeout(() => {
          if (cancelled) return;
          g.arrive();
          reveal();
        }, Math.max(0, MIN_WARP_MS - (performance.now() - started)));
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
          <button onClick={close} className="mt-5 px-5 py-2.5 rounded-xl border border-white/20 font-mono text-xs tracking-widest text-white hover:border-cyan-400/60">
            BACK TO PORTFOLIO
          </button>
        </div>
      )}
    </motion.div>
  );
};

export default GameOverlay;
