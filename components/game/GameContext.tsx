import React, { createContext, useCallback, useContext, useEffect, useMemo, useState, ReactNode } from 'react';
import { SKILLS } from '../../constants';
import { useWarp } from '../WarpContext';
import { sfx } from '../../utils/sound';

export const ALL_SKILLS = SKILLS.flatMap(c => c.skills);

// The portfolio only needs to know whether the game is open. Everything else
// (score, waves, health...) lives inside the game engine and its own store.
//
// Launch sequence: open() -> the page flies past and the starfield goes to hyperspace while the
// game builds out of sight (launching) -> reveal() once it is ready -> the game fades in, already
// in hyperspace, and drops out of warp (active).
interface GameContextType {
  active: boolean;
  launching: boolean;
  open: () => void;
  reveal: () => void;
  close: () => void;
}

const GameContext = createContext<GameContextType | undefined>(undefined);

export const GameProvider = ({ children }: { children: ReactNode }) => {
  const { setHyperdrive, launchOut, landIn } = useWarp();
  const [active, setActive] = useState(false);
  const [launching, setLaunching] = useState(false);

  const open = useCallback(() => {
    if (active || launching) return;
    setLaunching(true);
    setHyperdrive(true);
    launchOut();
    sfx.warpOut();
  }, [active, launching, setHyperdrive, launchOut]);

  const reveal = useCallback(() => {
    setActive(true);
    setLaunching(false);
    setHyperdrive(false);
  }, [setHyperdrive]);

  const close = useCallback(() => {
    setActive(false);
    setLaunching(false);
    landIn();
  }, [landIn]);

  // Lock page scroll while the game is up
  useEffect(() => {
    if (!active && !launching) return;
    const html = document.documentElement;
    const prev = [document.body.style.overflow, html.style.overflow];
    document.body.style.overflow = 'hidden';
    html.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev[0]; html.style.overflow = prev[1]; };
  }, [active, launching]);

  // G opens the game from anywhere on the page
  useEffect(() => {
    if (active || launching) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target?.closest('input, textarea, [contenteditable="true"]')) return;
      if ((e.key === 'g' || e.key === 'G') && !e.metaKey && !e.ctrlKey && !e.altKey) open();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, launching, open]);

  // Shareable deep link straight into the game: https://site/?play
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('play')) open();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => ({ active, launching, open, reveal, close }), [active, launching, open, reveal, close]);
  return <GameContext.Provider value={value}>{children}</GameContext.Provider>;
};

export const useGame = () => {
  const context = useContext(GameContext);
  if (!context) throw new Error('useGame must be used within a GameProvider');
  return context;
};
