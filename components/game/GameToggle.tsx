import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Gamepad2 } from 'lucide-react';
import { useGame } from './GameContext';
import { useSound } from '../../utils/sound';

// Floating launcher, bottom-left (the "Ask about me" assistant owns bottom-right)
const GameToggle = () => {
  const { active, launching, open } = useGame();
  const { playHover } = useSound();

  return (
    <AnimatePresence>
      {!active && !launching && (
        <motion.button
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 20 }}
          transition={{ delay: 0.6 }}
          onClick={open}
          onMouseEnter={playHover}
          aria-label="Play PERIHELION, the space combat game"
          className="group fixed bottom-6 left-6 z-50 rounded-full p-[1.5px] bg-gradient-to-r from-cyan-400 via-primary to-fuchsia-500 shadow-[0_0_25px_rgba(139,92,246,0.5)] hover:shadow-[0_0_40px_rgba(34,211,238,0.6)] transition-shadow duration-300"
        >
          <span className="flex items-center gap-2 rounded-full bg-[#07070d]/90 backdrop-blur px-4 py-3 md:px-5">
            <Gamepad2 size={20} className="text-cyan-300 group-hover:rotate-12 transition-transform duration-300" />
            <span className="font-mono text-xs md:text-sm font-bold tracking-widest text-white uppercase">Play Game</span>
            <kbd className="hidden md:inline-block ml-1 px-1.5 py-0.5 rounded border border-white/20 text-[10px] text-gray-400 font-mono">G</kbd>
          </span>
        </motion.button>
      )}
    </AnimatePresence>
  );
};

export default GameToggle;
