import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { SKILLS } from '../../constants';
import { sfx } from '../../utils/sound';
import { useWarp } from '../WarpContext';

export type GameStatus = 'off' | 'playing' | 'over';

export const MAX_SHIELDS = 3;
export const ALL_SKILLS = SKILLS.flatMap(c => c.skills);
const HIGH_SCORE_KEY = 'rm-asteroid-highscore';

const readHighScore = () => {
  try { return Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0; } catch { return 0; }
};

interface GameContextType {
  status: GameStatus;
  runId: number; // bumps on every (re)start so the scene remounts with fresh state
  score: number;
  wave: number;
  shields: number;
  combo: number;
  kills: number;
  shots: number;
  skills: string[];
  highScore: number;
  isNewHighScore: boolean;
  damageTick: number; // bumps on every hit taken, drives the red flash in the HUD
  start: () => void;
  exit: () => void;
  // Called from the 3D scene
  registerKill: (points: number, combo: number) => void;
  registerShot: () => void;
  registerMiss: () => void;
  collectSkill: (skill: string, points: number) => void;
  takeDamage: () => void;
  setWave: (wave: number) => void;
}

const GameContext = createContext<GameContextType | undefined>(undefined);

export const GameProvider = ({ children }: { children: ReactNode }) => {
  const { triggerWarp } = useWarp();
  const [status, setStatus] = useState<GameStatus>('off');
  const [runId, setRunId] = useState(0);
  const [score, setScore] = useState(0);
  const [wave, setWaveState] = useState(0);
  const [shields, setShields] = useState(MAX_SHIELDS);
  const [combo, setCombo] = useState(0);
  const [kills, setKills] = useState(0);
  const [shots, setShots] = useState(0);
  const [skills, setSkills] = useState<string[]>([]);
  const [highScore, setHighScore] = useState(readHighScore);
  const [isNewHighScore, setIsNewHighScore] = useState(false);
  const [damageTick, setDamageTick] = useState(0);

  const start = useCallback(() => {
    setScore(0);
    setWaveState(0);
    setShields(MAX_SHIELDS);
    setCombo(0);
    setKills(0);
    setShots(0);
    setSkills([]);
    setIsNewHighScore(false);
    setRunId(r => r + 1);
    setStatus('playing');
    triggerWarp();
    sfx.start();
  }, [triggerWarp]);

  const exit = useCallback(() => {
    setStatus('off');
    triggerWarp();
  }, [triggerWarp]);

  const registerKill = useCallback((points: number, newCombo: number) => {
    setScore(s => s + points);
    setKills(k => k + 1);
    setCombo(newCombo);
  }, []);

  const registerShot = useCallback(() => setShots(s => s + 1), []);
  const registerMiss = useCallback(() => setCombo(0), []);

  const collectSkill = useCallback((skill: string, points: number) => {
    setScore(s => s + points);
    setKills(k => k + 1);
    setSkills(prev => (prev.includes(skill) ? prev : [...prev, skill]));
  }, []);

  const takeDamage = useCallback(() => {
    setDamageTick(t => t + 1);
    setCombo(0);
    setShields(s => Math.max(0, s - 1));
  }, []);

  // Game over once the shields are gone
  useEffect(() => {
    if (status === 'playing' && shields <= 0) {
      setStatus('over');
      sfx.gameOver();
    }
  }, [shields, status]);

  // Persist high score when a run ends
  useEffect(() => {
    if (status !== 'over') return;
    if (score > highScore) {
      setHighScore(score);
      setIsNewHighScore(true);
      try { localStorage.setItem(HIGH_SCORE_KEY, String(score)); } catch { /* storage unavailable */ }
    }
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Lock page scroll while the game is up
  useEffect(() => {
    if (status === 'off') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [status]);

  // Keyboard: G to play, Esc to leave
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if (e.key === 'Escape' && status !== 'off') exit();
      if ((e.key === 'g' || e.key === 'G') && status === 'off' && !e.metaKey && !e.ctrlKey) start();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status, start, exit]);

  // Shareable deep link straight into the game: https://site/?play
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('play')) start();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => ({
    status, runId, score, wave, shields, combo, kills, shots, skills, highScore, isNewHighScore, damageTick,
    start, exit, registerKill, registerShot, registerMiss, collectSkill, takeDamage, setWave: setWaveState,
  }), [status, runId, score, wave, shields, combo, kills, shots, skills, highScore, isNewHighScore, damageTick,
    start, exit, registerKill, registerShot, registerMiss, collectSkill, takeDamage]);

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
};

export const useGame = () => {
  const context = useContext(GameContext);
  if (!context) throw new Error('useGame must be used within a GameProvider');
  return context;
};
