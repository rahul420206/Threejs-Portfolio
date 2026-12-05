import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Shield, X, Volume2, VolumeX, RotateCcw, FolderGit2, FileText, Mail, Link2, Trophy, Gem } from 'lucide-react';
import { useGame, MAX_SHIELDS, ALL_SKILLS } from './GameContext';
import { PERSONAL_INFO } from '../../constants';
import { isMuted, setMuted, sfx } from '../../utils/sound';

const scrollToSection = (id: string) => {
  // Wait for the content layer to fade back in before scrolling
  setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 350);
};

const GameOver = () => {
  const { score, highScore, isNewHighScore, wave, kills, shots, skills, start, exit } = useGame();
  const [copied, setCopied] = useState(false);
  const accuracy = shots ? Math.round((kills / shots) * 100) : 0;
  const resumeUrl = PERSONAL_INFO.social.find(s => s.name === 'Resume')?.url;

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
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm pointer-events-auto"
    >
      <motion.div
        initial={{ scale: 0.85, y: 30 }}
        animate={{ scale: 1, y: 0 }}
        transition={{ type: 'spring', damping: 18, stiffness: 200, delay: 0.15 }}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-white/10 bg-[#0a0a12]/90 p-6 md:p-8 shadow-[0_0_60px_rgba(139,92,246,0.35)]"
      >
        <p className="font-mono text-xs tracking-[0.3em] text-red-400 text-center">SHIELDS DOWN</p>
        <h2 className="mt-2 text-center text-3xl md:text-4xl font-bold text-white">Mission Report</h2>

        <div className="mt-6 text-center">
          <div className="font-mono text-5xl md:text-6xl font-bold bg-gradient-to-r from-cyan-300 via-primary to-fuchsia-400 bg-clip-text text-transparent">
            {score.toLocaleString()}
          </div>
          <div className="mt-2 flex items-center justify-center gap-2 text-sm text-gray-400 font-mono">
            <Trophy size={14} className="text-yellow-400" />
            {isNewHighScore ? <span className="text-yellow-300 animate-pulse">NEW HIGH SCORE!</span> : <>Best: {highScore.toLocaleString()}</>}
          </div>
        </div>

        <div className="mt-6 grid grid-cols-3 gap-3 text-center">
          {[
            ['Wave', wave],
            ['Destroyed', kills],
            ['Accuracy', `${accuracy}%`],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl bg-white/5 border border-white/10 py-3">
              <div className="text-xl font-bold text-white font-mono">{value}</div>
              <div className="text-[10px] uppercase tracking-widest text-gray-500">{label}</div>
            </div>
          ))}
        </div>

        <div className="mt-6">
          <div className="flex items-center justify-between text-xs font-mono text-gray-400">
            <span className="flex items-center gap-1.5"><Gem size={14} className="text-purple-400" /> Skills unlocked</span>
            <span>{skills.length}/{ALL_SKILLS.length}</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-primary to-cyan-400" style={{ width: `${(skills.length / ALL_SKILLS.length) * 100}%` }} />
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {skills.map(s => (
              <span key={s} className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-purple-500/20 border border-purple-400/40 text-purple-100">{s}</span>
            ))}
            {skills.length < ALL_SKILLS.length && (
              <span className="px-2 py-0.5 rounded-full text-[11px] font-mono border border-dashed border-white/15 text-gray-500">
                +{ALL_SKILLS.length - skills.length} more out there…
              </span>
            )}
          </div>
        </div>

        <p className="mt-6 text-center text-sm text-gray-400">
          Enjoyed the flight? The real stuff I build is just as fun to explore.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <button onClick={start} className={`${btn} col-span-2 bg-primary/90 hover:bg-primary border-primary text-white shadow-[0_0_25px_rgba(139,92,246,0.5)]`}>
            <RotateCcw size={16} /> Play again
          </button>
          <button onClick={() => { exit(); scrollToSection('projects'); }} className={`${btn} border-white/15 text-gray-200 hover:border-cyan-400/60 hover:text-cyan-300`}>
            <FolderGit2 size={16} /> Projects
          </button>
          <a href={resumeUrl} target="_blank" rel="noopener noreferrer" className={`${btn} border-white/15 text-gray-200 hover:border-cyan-400/60 hover:text-cyan-300`}>
            <FileText size={16} /> Resume
          </a>
          <button onClick={() => { exit(); scrollToSection('contact'); }} className={`${btn} border-white/15 text-gray-200 hover:border-cyan-400/60 hover:text-cyan-300`}>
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

const GameHUD = () => {
  const { status, score, wave, shields, combo, skills, damageTick, exit } = useGame();
  const [muted, setMutedState] = useState(isMuted());
  const [showHelp, setShowHelp] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setShowHelp(false), 5000);
    return () => clearTimeout(t);
  }, []);

  const toggleMute = () => {
    setMuted(!muted);
    setMutedState(!muted);
    if (muted) sfx.click();
  };

  const comboMult = Math.min(5, 1 + Math.floor(combo / 4));

  return (
    <div className="fixed inset-0 z-40 pointer-events-none select-none font-mono">
      {/* Damage flash */}
      <AnimatePresence>
        {damageTick > 0 && (
          <motion.div
            key={damageTick}
            initial={{ opacity: 0.75 }}
            animate={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
            className="absolute inset-0"
            style={{ background: 'radial-gradient(ellipse at center, transparent 40%, rgba(239,68,68,0.6) 100%)' }}
          />
        )}
      </AnimatePresence>

      {/* Low shields warning */}
      {status === 'playing' && shields === 1 && (
        <div className="absolute inset-0 animate-pulse" style={{ boxShadow: 'inset 0 0 80px rgba(239,68,68,0.45)' }} />
      )}

      {/* Top bar */}
      <div className="absolute top-0 inset-x-0 flex items-start justify-between p-4 md:p-6">
        <div>
          <div className="text-[10px] tracking-[0.3em] text-cyan-300/70">SCORE</div>
          <motion.div
            key={score}
            initial={{ scale: 1.15 }}
            animate={{ scale: 1 }}
            className="text-3xl md:text-4xl font-bold text-white origin-left drop-shadow-[0_0_12px_rgba(34,211,238,0.6)]"
          >
            {score.toLocaleString()}
          </motion.div>
          <AnimatePresence>
            {comboMult > 1 && (
              <motion.div
                key="combo"
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                className="mt-1 inline-block px-2 py-0.5 rounded bg-yellow-400/15 border border-yellow-400/50 text-yellow-300 text-xs font-bold"
              >
                {/* Inner key re-triggers the pop when the multiplier changes */}
                <motion.span key={comboMult} initial={{ scale: 1.4 }} animate={{ scale: 1 }} className="inline-block">
                  COMBO x{comboMult}
                </motion.span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="hidden sm:block text-center">
          <div className="text-[10px] tracking-[0.3em] text-gray-500">WAVE</div>
          <div className="text-2xl font-bold text-white">{wave || '-'}</div>
        </div>

        <div className="flex flex-col items-end gap-3">
          <div className="flex items-center gap-2 pointer-events-auto">
            <button onClick={toggleMute} aria-label={muted ? 'Unmute' : 'Mute'} className="p-2 rounded-lg border border-white/10 bg-black/40 text-gray-300 hover:text-white hover:border-white/30">
              {muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
            </button>
            <button onClick={exit} className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/10 bg-black/40 text-gray-300 hover:text-white hover:border-red-400/60 text-xs">
              <X size={16} /> EXIT <kbd className="hidden md:inline text-[10px] text-gray-500">ESC</kbd>
            </button>
          </div>
          <div className="flex items-center gap-1.5" aria-label={`${shields} shields left`}>
            {Array.from({ length: MAX_SHIELDS }, (_, i) => (
              <Shield
                key={i}
                size={22}
                className={i < shields ? 'text-cyan-300 fill-cyan-400/30 drop-shadow-[0_0_6px_rgba(34,211,238,0.8)]' : 'text-gray-700'}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Skills progress */}
      <div className="absolute bottom-4 left-4 md:bottom-6 md:left-6 flex items-center gap-2 text-xs text-purple-200/80">
        <Gem size={14} className="text-purple-400" />
        SKILLS {skills.length}/{ALL_SKILLS.length}
      </div>

      {/* Wave banner */}
      <AnimatePresence>
        {status === 'playing' && wave > 0 && (
          <motion.div
            key={`wave-${wave}`}
            initial={{ opacity: 0, scale: 1.6, letterSpacing: '0.8em' }}
            animate={{ opacity: [0, 1, 1, 0], scale: 1, letterSpacing: '0.3em' }}
            transition={{ duration: 2.2, times: [0, 0.15, 0.75, 1] }}
            className="absolute inset-x-0 top-1/3 text-center"
          >
            <div className="text-4xl md:text-6xl font-bold text-white drop-shadow-[0_0_25px_rgba(139,92,246,0.9)]">WAVE {wave}</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Instructions */}
      <AnimatePresence>
        {showHelp && status === 'playing' && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            className="absolute bottom-16 inset-x-0 flex justify-center px-4"
          >
            <div className="max-w-md text-center text-xs md:text-sm text-gray-300 bg-black/50 border border-white/10 rounded-xl px-4 py-3 backdrop-blur">
              <span className="text-cyan-300">Click</span> asteroids before they hit your shields.<br />
              Shoot the <span className="text-purple-300">glowing crystals</span> to unlock my skills.
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>{status === 'over' && <GameOver />}</AnimatePresence>
    </div>
  );
};

export default GameHUD;
