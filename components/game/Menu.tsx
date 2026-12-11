import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight, Lock, Play, Rocket, Trophy, Settings2, Gamepad2, Keyboard, Smartphone, Info, LogOut, Warehouse, RotateCcw } from 'lucide-react';
import { Game } from './engine/Game';
import { Snapshot } from './engine/store';
import { DIFFICULTY, Difficulty } from './engine/upgrades';
import { ACTS, ACT_LOCATION, LOCATION_INFO, PREMISE } from './engine/story';
import { PLAYER_SHIPS, shipCredits, shipStats, statRating } from './engine/ships';
import { gsfx } from './engine/audio';
import { isMuted, setMuted } from '../../utils/sound';

// The main menu, laid out like Marvel's Spider-Man (PS4/PS5): the live 3D scene behind a big title,
// one clear list of what you can do on the left, a short explanation of the highlighted item, the
// details of it on the right, and the button prompts along the bottom. Keyboard (↑ ↓ Enter Esc),
// mouse, controller (the engine maps the D-pad to arrows) and touch all work.

const ui = (name: string, ...args: unknown[]) => { const f = (gsfx as unknown as Record<string, unknown>)[name]; if (typeof f === 'function') (f as (...a: unknown[]) => void)(...args); else gsfx.ui(); };

export const Kbd = ({ children }: { children: React.ReactNode }) => (
  <kbd className="px-1.5 py-0.5 rounded border border-white/25 bg-white/5 text-[10px] text-white/80 font-mono">{children}</kbd>
);

type Screen = 'main' | 'difficulty' | 'settings' | 'controls' | 'leaderboard' | 'credits';

interface Item { id: string; label: string; detail: string; icon: React.ReactNode; run: () => void }

const Prompts = ({ items, touch }: { items: [string, string][]; touch: boolean }) => touch ? null : (
  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 font-mono text-[11px] tracking-[0.18em] text-white/60">
    {items.map(([k, label]) => <span key={label} className="flex items-center gap-2"><Kbd>{k}</Kbd>{label}</span>)}
  </div>
);

// ---------------------------------------------------------------------------
// Main menu
// ---------------------------------------------------------------------------
export const MainMenu = ({ game, s, onExit, Leaderboard }: { game: Game; s: Snapshot; onExit: () => void; Leaderboard?: React.ComponentType<{ difficulty?: Difficulty }> }) => {
  const [screen, setScreen] = useState<Screen>('main');
  const [sel, setSel] = useState(0);
  const ship = PLAYER_SHIPS.find(x => x.id === s.shipId) ?? PLAYER_SHIPS[0];
  const checkpoint = s.checkpoint > 1 ? s.checkpoint : 0;

  const items: Item[] = useMemo(() => {
    const list: (Item | false)[] = [
      !!checkpoint && { id: 'continue', label: 'Continue', detail: `Pick up from ${ACTS[checkpoint - 1].title.split(' · ')[1]?.toLowerCase().replace(/^\w/, c => c.toUpperCase()) ?? ''}, ${LOCATION_INFO[ACT_LOCATION[checkpoint - 1]].name}`, icon: <Play size={18} />, run: () => { game.captureMouse(); game.continueCampaign(); } },
      { id: 'new', label: 'New game', detail: 'Start the story from Act I. Choose how hard first', icon: <Rocket size={18} />, run: () => setScreen('difficulty') },
      { id: 'hangar', label: 'Hangar', detail: `Choose your ship. You're flying the ${ship.name}`, icon: <Warehouse size={18} />, run: () => game.openShowroom() },
      { id: 'leaderboard', label: 'Leaderboard', detail: 'The best pilots and their scores', icon: <Trophy size={18} />, run: () => setScreen('leaderboard') },
      { id: 'settings', label: 'Settings', detail: 'Mouse, camera, sound and training', icon: <Settings2 size={18} />, run: () => setScreen('settings') },
      { id: 'controls', label: 'Controls', detail: 'Every button, for keyboard, controller and touch', icon: <Gamepad2 size={18} />, run: () => setScreen('controls') },
      { id: 'credits', label: 'Credits', detail: 'Who made what', icon: <Info size={18} />, run: () => setScreen('credits') },
      { id: 'exit', label: 'Exit to portfolio', detail: 'Close the game', icon: <LogOut size={18} />, run: onExit },
    ];
    return list.filter(Boolean) as Item[];
  }, [checkpoint, ship.name, game, onExit]);

  const go = useCallback((i: number) => { setSel((i + items.length) % items.length); ui('uiHover'); }, [items.length]);

  useEffect(() => {
    if (screen !== 'main') return;
    const onKey = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === 'arrowdown' || k === 's') { e.preventDefault(); go(sel + 1); }
      else if (k === 'arrowup' || k === 'w') { e.preventDefault(); go(sel - 1); }
      else if (k === 'enter' || k === ' ') { e.preventDefault(); ui('uiSelect'); items[sel]?.run(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, sel, items, go]);

  const back = () => { ui('uiBack'); setScreen('main'); };
  const cur = items[sel];
  const compact = s.touch || (typeof window !== 'undefined' && window.innerHeight < 620);

  return (
    <motion.div key="menu" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.3 } }} transition={{ duration: 0.8 }}
      className="absolute inset-0 pointer-events-none select-none" data-game-ui {...(screen !== 'main' ? { 'data-menu-sub': '' } : {})}>
      {/* Shade the left side so the text reads over the scene */}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(2,3,8,0.92) 0%, rgba(2,3,8,0.7) 32%, rgba(2,3,8,0.1) 60%, transparent 75%), linear-gradient(0deg, rgba(2,3,8,0.85) 0%, transparent 22%)' }} />
      {/* A slowly turning targeting ring and a sweeping scan line: the menu feels alive */}
      {!compact && (
        <svg className="absolute right-[-12vw] top-1/2 -translate-y-1/2 h-[120vh] w-[120vh] opacity-40" viewBox="0 0 200 200" aria-hidden="true">
          <g style={{ transformOrigin: '100px 100px', animation: 'spin 90s linear infinite' }} fill="none" stroke="rgba(103,232,249,0.45)">
            <circle cx="100" cy="100" r="92" strokeWidth="0.3" strokeDasharray="1 3" />
            <circle cx="100" cy="100" r="80" strokeWidth="0.6" strokeDasharray="30 8 4 8" />
            <circle cx="100" cy="100" r="66" strokeWidth="0.25" />
          </g>
          <g style={{ transformOrigin: '100px 100px', animation: 'spin 45s linear infinite reverse' }} fill="none" stroke="rgba(232,121,249,0.45)">
            <circle cx="100" cy="100" r="72" strokeWidth="0.8" strokeDasharray="2 14" />
            <path d="M100 10 L100 22 M100 178 L100 190 M10 100 L22 100 M178 100 L190 100" strokeWidth="0.6" />
          </g>
        </svg>
      )}
      <motion.div className="absolute inset-x-0 h-px bg-gradient-to-r from-transparent via-cyan-300/40 to-transparent" animate={{ top: ['0%', '100%'] }} transition={{ duration: 7, repeat: Infinity, ease: 'linear' }} />
      <style>{'@keyframes spin { to { transform: rotate(360deg); } }'}</style>

      <AnimatePresence mode="wait">
        {screen === 'main' && (
          <motion.div key="main" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.35 }} className="absolute inset-0 flex flex-col p-5 sm:p-8 md:p-12 overflow-y-auto">
            <div>
              <p className="font-mono text-[10px] md:text-xs tracking-[0.45em] text-cyan-300/80">RAHUL MATTA PRESENTS</p>
              <h1 className={`mt-1 font-black tracking-tight text-white leading-[0.9] drop-shadow-[0_0_40px_rgba(139,92,246,0.55)] ${compact ? 'text-4xl' : 'text-5xl sm:text-6xl md:text-8xl'}`}>PERIHELION</h1>
              <p className="mt-2 font-mono text-xs md:text-sm tracking-[0.6em] text-fuchsia-300/90">LAST LIGHT</p>
            </div>

            <nav className={`${compact ? 'mt-3' : 'mt-6 md:mt-10'} flex flex-col gap-0.5 pointer-events-auto max-w-2xl`} aria-label="Main menu">
              {items.map((it, i) => {
                const on = i === sel;
                return (
                  <motion.button
                    key={it.id}
                    initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * i }}
                    onMouseEnter={() => { if (!on) go(i); }} onFocus={() => setSel(i)}
                    onClick={() => { setSel(i); ui('uiSelect'); it.run(); }}
                    className={`group relative text-left ${compact ? 'py-0.5' : 'py-1.5 md:py-2'} pl-6 outline-none`}
                  >
                    {on && <motion.span layoutId="menu-bar" className="absolute left-0 top-1/2 h-9 md:h-14 w-1.5 -translate-y-1/2 rounded-full bg-gradient-to-b from-cyan-300 to-fuchsia-400 shadow-[0_0_18px_rgba(103,232,249,0.8)]" />}
                    <span className={`relative flex items-center gap-4 font-black uppercase tracking-[0.06em] transition-all duration-200 ${compact ? (on ? 'text-white text-xl' : 'text-white/40 text-lg') : on ? 'text-white text-4xl md:text-6xl' : 'text-white/35 text-2xl md:text-4xl group-hover:text-white/70'}`}>
                      <span className={on ? 'text-cyan-300 drop-shadow-[0_0_12px_rgba(103,232,249,0.9)]' : 'text-white/30'}>{it.icon}</span>
                      <span className={on ? 'bg-gradient-to-r from-white via-cyan-100 to-fuchsia-200 bg-clip-text text-transparent drop-shadow-[0_0_24px_rgba(139,92,246,0.55)]' : ''}>{it.label}</span>
                      {on && <motion.span key={it.id} initial={{ x: '-30%', opacity: 0 }} animate={{ x: '130%', opacity: [0, 0.8, 0] }} transition={{ duration: 1.1, ease: 'easeOut' }} className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/40 to-transparent skew-x-[-20deg]" />}
                    </span>
                    <AnimatePresence>
                      {on && <motion.span initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="block overflow-hidden pl-12 pt-1 font-mono text-xs md:text-sm tracking-[0.1em] text-cyan-100/70">{it.detail}</motion.span>}
                    </AnimatePresence>
                  </motion.button>
                );
              })}
            </nav>

            {/* Details of the highlighted item */}
            <div className={compact ? 'hidden' : 'hidden md:block absolute right-10 bottom-24 w-[min(28rem,36vw)]'}>
              <AnimatePresence mode="wait">
                <motion.div key={cur?.id} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }} className="rounded-2xl border border-white/10 bg-black/45 p-5 backdrop-blur-md">
                  {cur?.id === 'new' && (<><Label>The story</Label><p className="mt-2 text-sm text-gray-200 leading-relaxed">{PREMISE}</p><p className="mt-3 text-xs text-gray-400 leading-relaxed">Four acts. In each one the villain runs, calls in two lieutenants to stop you, and you have to beat them before you can catch him. It ends with a race to a jump gate.</p></>)}
                  {cur?.id === 'continue' && (<><Label>Checkpoint</Label><p className="mt-2 text-lg font-bold text-white">{ACTS[checkpoint - 1].title}</p><p className="mt-1 text-sm text-gray-300">{ACTS[checkpoint - 1].objective}.</p></>)}
                  {cur?.id === 'hangar' && <ShipCard id={ship.id} />}
                  {cur?.id === 'leaderboard' && (<><Label>Your best runs on this device</Label><BoardMini s={s} /></>)}
                  {cur?.id === 'settings' && (<><Label>Settings</Label><p className="mt-2 text-sm text-gray-300">Mouse speed {s.mouseSens}/10 · pitch {s.invertPitch ? 'inverted' : 'normal (push forward to dive)'} · difficulty {DIFFICULTY[s.difficulty].label}</p></>)}
                  {cur?.id === 'controls' && (<><Label>The basics</Label><p className="mt-2 text-sm text-gray-300">W thrust · mouse to aim · hold click or Space to fire · Shift boost · E missile. The first time you play, a short training run shows you each one.</p></>)}
                  {cur?.id === 'credits' && (<><Label>Made by</Label><p className="mt-2 text-sm text-gray-300">Rahul Matta. Built from scratch with Three.js and React. Ships, sounds, music and voices credited inside.</p></>)}
                  {cur?.id === 'exit' && (<><Label>Leaving?</Label><p className="mt-2 text-sm text-gray-300">Back to the portfolio. Your checkpoint and best scores are saved on this device.</p></>)}
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="mt-auto pt-6 flex flex-wrap items-end justify-between gap-4">
              <Prompts touch={s.touch} items={[['↑ ↓', 'SELECT'], ['ENTER', 'CONFIRM'], ['ESC', 'CLOSE GAME']]} />
              <p className="font-mono text-[10px] text-white/35 max-w-md">Ships: {shipCredits().length ? `${shipCredits().join('; ')} (CC-BY 4.0) and ` : ''}Quaternius (CC0). Sound: see Credits.</p>
            </div>
          </motion.div>
        )}

        {screen === 'difficulty' && <DifficultyScreen key="difficulty" game={game} s={s} onBack={back} />}
        {screen === 'settings' && <SettingsScreen key="settings" game={game} s={s} onBack={back} />}
        {screen === 'controls' && <ControlsScreen key="controls" s={s} onBack={back} />}
        {screen === 'credits' && <CreditsScreen key="credits" s={s} onBack={back} />}
        {screen === 'leaderboard' && (
          <SubScreen key="leaderboard" title="Leaderboard" kicker="TOP PILOTS" onBack={back} s={s}>
            {Leaderboard ? <Leaderboard difficulty={s.difficulty} /> : <BoardMini s={s} big />}
          </SubScreen>
        )}
      </AnimatePresence>
    </motion.div>
  );
};

const Label = ({ children }: { children: React.ReactNode }) => <div className="font-mono text-[10px] tracking-[0.35em] text-cyan-300/80 uppercase">{children}</div>;

const BoardMini = ({ s, big }: { s: Snapshot; big?: boolean }) => (
  s.board.length ? (
    <ol className={`mt-3 space-y-1.5 ${big ? 'max-w-lg' : ''}`}>
      {s.board.slice(0, big ? 10 : 3).map((e, i) => (
        <li key={i} className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 font-mono text-xs text-gray-200">
          <span><span className="text-white/40">{i + 1}.</span> RANK {e.rank} · {DIFFICULTY[e.difficulty]?.label ?? ''}</span><span className="tabular-nums text-white">{e.score.toLocaleString()}</span>
        </li>
      ))}
    </ol>
  ) : <p className="mt-3 text-sm text-gray-400">No runs yet. Finish the campaign to set a score.</p>
);

export const ShipCard = ({ id }: { id: string }) => {
  const d = PLAYER_SHIPS.find(x => x.id === id) ?? PLAYER_SHIPS[0];
  return (
    <div>
      <Label>Your ship</Label>
      <div className="mt-2 text-2xl font-black italic text-white">{d.name.toUpperCase()}</div>
      <div className="font-mono text-[11px] tracking-[0.2em] text-white/50">{d.role.toUpperCase()}</div>
      <div className="mt-3 space-y-1.5">
        {shipStats(d).slice(0, 4).map(st => (
          <div key={st.key} className="flex items-center gap-3 font-mono text-[10px] text-white/60">
            <span className="w-24 uppercase tracking-[0.15em]">{st.label}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-fuchsia-400" style={{ width: `${statRating(st.key, st.raw) * 100}%` }} /></div>
            <span className="w-16 text-right tabular-nums text-white/80">{st.value} {st.unit}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

// A sub-screen: title, content, a back button and prompts. Esc goes back.
const SubScreen = ({ title, kicker, onBack, children, s, prompts }: { title: string; kicker: string; onBack: () => void; children: React.ReactNode; s: Snapshot; prompts?: [string, string][] }) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Backspace') { e.preventDefault(); e.stopImmediatePropagation(); onBack(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onBack]);
  return (
    <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ duration: 0.3 }} className="absolute inset-0 flex flex-col p-5 sm:p-8 md:p-12 pointer-events-auto overflow-y-auto bg-black/40 backdrop-blur-[2px]">
      <button onClick={onBack} className="self-start flex items-center gap-1.5 font-mono text-xs tracking-[0.25em] text-white/60 hover:text-white"><ChevronLeft size={16} /> BACK</button>
      <p className="mt-4 font-mono text-[10px] tracking-[0.4em] text-cyan-300/80">{kicker}</p>
      <h2 className="mt-1 text-4xl md:text-6xl font-black uppercase tracking-tight text-white">{title}</h2>
      <div className="mt-6 md:mt-8 flex-1">{children}</div>
      <div className="mt-6"><Prompts touch={s.touch} items={prompts ?? [['ESC', 'BACK']]} /></div>
    </motion.div>
  );
};

// ---------------------------------------------------------------------------
// New game: choose the difficulty, then launch
// ---------------------------------------------------------------------------
const DIFF_DETAIL: Record<Difficulty, string[]> = {
  cadet: ['Enemies hit 40% softer', 'Their ships are 25% weaker', 'Voss races a little slower', 'Score ×0.75'],
  pilot: ['The game as it was designed', 'A fair fight with every lieutenant', 'Voss races flat out', 'Score ×1'],
  ace: ['Enemies hit 40% harder', 'Their ships are 35% tougher', 'Voss races faster', 'Score ×1.6'],
};

const DifficultyScreen = ({ game, s, onBack }: { game: Game; s: Snapshot; onBack: () => void }) => {
  const keys = Object.keys(DIFFICULTY) as Difficulty[];
  const [pick, setPick] = useState<Difficulty>(s.difficulty);
  const [training, setTraining] = useState(() => { try { return localStorage.getItem('rm-perihelion-trained') !== '1'; } catch { return true; } });
  const launch = useCallback(() => {
    game.setDifficulty(pick);
    if (training) game.resetTutorial();
    else { try { localStorage.setItem('rm-perihelion-trained', '1'); } catch { /* storage unavailable */ } }
    ui('uiSelect');
    game.captureMouse(); // (a click: the mouse can aim straight away)
    game.start(1);
  }, [game, pick, training]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const i = keys.indexOf(pick);
      if (e.key === 'ArrowLeft' || e.key.toLowerCase() === 'a') { setPick(keys[Math.max(0, i - 1)]); ui('uiHover'); }
      else if (e.key === 'ArrowRight' || e.key.toLowerCase() === 'd') { setPick(keys[Math.min(keys.length - 1, i + 1)]); ui('uiHover'); }
      else if (e.key === 'Enter') { e.preventDefault(); launch(); }
      else if (e.key.toLowerCase() === 't') setTraining(v => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pick, keys, launch]);
  return (
    <SubScreen title="New game" kicker="CHOOSE YOUR DIFFICULTY" onBack={onBack} s={s} prompts={[['← →', 'DIFFICULTY'], ['T', 'TRAINING ON/OFF'], ['ENTER', 'LAUNCH'], ['ESC', 'BACK']]}>
      <div className="grid gap-3 md:grid-cols-3 max-w-5xl">
        {keys.map(d => {
          const on = d === pick;
          return (
            <button key={d} onClick={() => { setPick(d); ui('uiHover'); }} onDoubleClick={launch} className={`text-left rounded-2xl border p-5 transition-all ${on ? 'border-cyan-300/70 bg-cyan-400/10 shadow-[0_0_40px_rgba(34,211,238,0.25)] scale-[1.02]' : 'border-white/10 bg-black/45 hover:border-white/30'}`}>
              <div className={`font-black text-2xl uppercase tracking-wider ${on ? 'text-white' : 'text-white/60'}`}>{DIFFICULTY[d].label}</div>
              <div className="mt-1 text-sm text-gray-300">{DIFFICULTY[d].blurb}</div>
              <ul className="mt-4 space-y-1.5 font-mono text-[11px] text-white/60">{DIFF_DETAIL[d].map(x => <li key={x}>· {x}</li>)}</ul>
            </button>
          );
        })}
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-4">
        <button onClick={() => setTraining(v => !v)} className={`flex items-center gap-3 rounded-xl border px-4 py-3 font-mono text-xs tracking-[0.2em] ${training ? 'border-emerald-300/60 bg-emerald-400/10 text-emerald-200' : 'border-white/15 text-white/60'}`}>
          <span className={`h-4 w-7 rounded-full p-0.5 transition-colors ${training ? 'bg-emerald-400/70' : 'bg-white/20'}`}><span className={`block h-3 w-3 rounded-full bg-white transition-transform ${training ? 'translate-x-3' : ''}`} /></span>
          TRAINING {training ? 'ON' : 'OFF'} <span className="normal-case tracking-normal text-white/40">(shows each control at the start of Act I)</span>
        </button>
        <button onClick={launch} className="group relative rounded-full p-[1.5px] bg-gradient-to-r from-cyan-400 via-primary to-fuchsia-500 shadow-[0_0_35px_rgba(139,92,246,0.55)] hover:shadow-[0_0_55px_rgba(34,211,238,0.7)] transition-shadow">
          <span className="flex items-center gap-3 rounded-full bg-[#07070d]/85 px-8 py-3.5 font-mono text-sm font-bold tracking-[0.3em] text-white"><Rocket size={18} className="text-cyan-300" /> LAUNCH {!s.touch && <Kbd>ENTER</Kbd>}</span>
        </button>
      </div>
    </SubScreen>
  );
};

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------
type Vol = { master: number; music: number; sfx: number };
const soundApi = async () => (await import('../../utils/sound')) as unknown as { getVolumes?: () => Vol; setVolumes?: (v: Partial<Vol>) => void };

const SettingsScreen = ({ game, s, onBack }: { game: Game; s: Snapshot; onBack: () => void }) => {
  const [muted, setM] = useState(isMuted());
  const [vol, setVol] = useState<Vol | null>(null);
  const [trainingReset, setTrainingReset] = useState(false);
  useEffect(() => { soundApi().then(m => { if (m.getVolumes) setVol(m.getVolumes()); }); }, []);
  const setV = (k: keyof Vol, v: number) => { const next = { ...(vol as Vol), [k]: v }; setVol(next); soundApi().then(m => m.setVolumes?.(next)); };
  const Row = ({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) => (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-6 border-b border-white/10 py-4">
      <div className="sm:w-56"><div className="font-bold uppercase tracking-[0.12em] text-white">{label}</div>{hint && <div className="text-xs text-white/50">{hint}</div>}</div>
      <div className="flex-1 flex items-center gap-3">{children}</div>
    </div>
  );
  const Toggle = ({ on, onClick, labels }: { on: boolean; onClick: () => void; labels: [string, string] }) => (
    <button onClick={onClick} className={`rounded-lg border px-4 py-2 font-mono text-xs tracking-[0.2em] ${on ? 'border-cyan-300/60 bg-cyan-400/10 text-cyan-100' : 'border-white/15 text-white/70'}`}>{on ? labels[0] : labels[1]}</button>
  );
  return (
    <SubScreen title="Settings" kicker="MOUSE · CAMERA · SOUND" onBack={onBack} s={s}>
      <div className="max-w-3xl">
        <Row label="Mouse speed" hint="How far the ship turns per inch of mouse">
          <input type="range" min={1} max={10} value={s.mouseSens} onChange={e => game.setMouseSens(+e.target.value)} className="w-56 accent-cyan-300" />
          <span className="font-mono text-sm text-white tabular-nums">{s.mouseSens}</span>
        </Row>
        <Row label="Pitch" hint="Like GTA: push forward (or move the mouse up) to dive, or the other way">
          <Toggle on={!s.invertPitch} onClick={() => game.toggleInvert()} labels={['NORMAL', 'INVERTED']} />
        </Row>
        <Row label="Camera" hint="How far behind the ship it follows (V in flight)">
          {(['NEAR', 'MID', 'FAR'] as const).map((l, i) => <button key={l} onClick={() => game.setCamView(i)} className={`rounded-lg border px-3 py-2 font-mono text-xs tracking-[0.2em] ${game.getCamView() === i ? 'border-cyan-300/60 bg-cyan-400/10 text-cyan-100' : 'border-white/15 text-white/60'}`}>{l}</button>)}
        </Row>
        <Row label="Sound"><Toggle on={!muted} onClick={() => { setMuted(!muted); setM(!muted); }} labels={['ON', 'MUTED']} /></Row>
        {vol && (['master', 'music', 'sfx'] as const).map(k => (
          <Row key={k} label={k === 'sfx' ? 'Effects volume' : `${k} volume`}>
            <input type="range" min={0} max={100} value={Math.round(vol[k] * 100)} onChange={e => setV(k, +e.target.value / 100)} className="w-56 accent-cyan-300" />
            <span className="font-mono text-sm text-white tabular-nums">{Math.round(vol[k] * 100)}</span>
          </Row>
        ))}
        <Row label="Training" hint="The step-by-step controls run at the start of Act I">
          <button onClick={() => { game.resetTutorial(); setTrainingReset(true); }} className="flex items-center gap-2 rounded-lg border border-white/15 px-4 py-2 font-mono text-xs tracking-[0.2em] text-white/80 hover:border-white/40"><RotateCcw size={14} /> {trainingReset ? 'IT WILL SHOW NEXT TIME' : 'SHOW IT AGAIN'}</button>
        </Row>
      </div>
    </SubScreen>
  );
};

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------
const CONTROLS: { title: string; icon: React.ReactNode; rows: [string, string][] }[] = [
  { title: 'Keyboard & mouse', icon: <Keyboard size={18} />, rows: [
    ['Throttle up / brake', 'W / S'], ['Aim the ship', 'Mouse (click the game first)'], ['Pitch & roll (GTA jet)', 'Arrow keys or numpad'], ['Rudder', 'A / D'],
    ['Guns (hold)', 'Left click or Space'], ['Missile: hold on him until the bars meet', 'Hold E or right click'], ['Flares (beat a missile)', 'F'], ['Boost', 'Shift'], ['Next target', 'T'], ['Camera distance', 'V'],
    ['Map', 'M'], ['Invert pitch', 'I'], ['Mouse speed', '- / ='], ['Pause', 'Esc or P'], ['Skip training', 'Tab'],
  ] },
  { title: 'Controller', icon: <Gamepad2 size={18} />, rows: [
    ['Throttle / brake', 'RT / LT'], ['Pitch & roll', 'Left stick'], ['Rudder', 'LB / RB'], ['Look around', 'Right stick'],
    ['Guns (hold)', 'A'], ['Missile (hold to lock)', 'B'], ['Flares', 'D-pad down'], ['Boost', 'X'], ['Next target', 'Y'], ['Menus', 'D-pad, A select, B back'],
  ] },
  { title: 'Touch (landscape)', icon: <Smartphone size={18} />, rows: [
    ['Steer', 'Left stick: push the way you want to go'], ['Throttle', 'Automatic'], ['Brake (let a tailing enemy overshoot)', 'BRAKE'], ['Guns (hold)', 'FIRE'], ['Missile (hold to lock)', 'MSL'], ['Flares', 'FLR'], ['Boost', 'BOOST'], ['Next target', 'TGT'], ['Pause / map', 'Top right'],
  ] },
];

const ControlsScreen = ({ s, onBack }: { s: Snapshot; onBack: () => void }) => (
  <SubScreen title="Controls" kicker="EVERY BUTTON" onBack={onBack} s={s}>
    <div className="grid gap-4 lg:grid-cols-3 max-w-6xl">
      {CONTROLS.map(c => (
        <div key={c.title} className="rounded-2xl border border-white/10 bg-black/45 p-5">
          <div className="flex items-center gap-2 font-bold uppercase tracking-[0.12em] text-white">{c.icon} {c.title}</div>
          <dl className="mt-3 space-y-1.5">
            {c.rows.map(([what, key]) => (
              <div key={what} className="flex items-baseline justify-between gap-3 border-b border-white/5 pb-1.5 text-sm">
                <dt className="text-white/70">{what}</dt><dd className="font-mono text-[11px] text-cyan-100 text-right">{key}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </div>
  </SubScreen>
);

// ---------------------------------------------------------------------------
// Credits
// ---------------------------------------------------------------------------
const CreditsScreen = ({ s, onBack }: { s: Snapshot; onBack: () => void }) => (
  <SubScreen title="Credits" kicker="WHO MADE WHAT" onBack={onBack} s={s}>
    <div className="max-w-3xl space-y-5 text-sm text-gray-300 leading-relaxed">
      <p><span className="font-bold text-white">Design, code and story:</span> Rahul Matta. Built from scratch with Three.js, React and the Web Audio API.</p>
      <p><span className="font-bold text-white">Starfighters:</span> Quaternius, “Ultimate Spaceships” (CC0){shipCredits().length ? `; ${shipCredits().join('; ')} (CC-BY 4.0, via Sketchfab)` : ''}.</p>
      <p><span className="font-bold text-white">Space station props:</span> NASA 3D Resources.</p>
      <p><span className="font-bold text-white">Voices:</span> performed with Chatterbox (Resemble AI, MIT licence) in voices cloned from Kokoro. Lines checked with Whisper.</p>
      <p><span className="font-bold text-white">Sound and music:</span> Kenney (CC0) and the artists listed in <a className="underline hover:text-white" href="/sounds/CREDITS.txt" target="_blank" rel="noreferrer">sounds</a> and <a className="underline hover:text-white" href="/music/CREDITS.txt" target="_blank" rel="noreferrer">music</a> credits.</p>
    </div>
  </SubScreen>
);

// Arrows for the hangar (shared look)
export const Chevron = ({ dir, onClick }: { dir: -1 | 1; onClick: () => void }) => (
  <button onClick={onClick} aria-label={dir < 0 ? 'Previous ship' : 'Next ship'} className="pointer-events-auto flex h-14 w-14 items-center justify-center rounded-full border border-white/20 bg-black/40 text-white/80 backdrop-blur-sm hover:border-cyan-300/70 hover:text-white hover:bg-cyan-400/10 transition-all">
    {dir < 0 ? <ChevronLeft size={28} /> : <ChevronRight size={28} />}
  </button>
);

export const LockIcon = Lock;
