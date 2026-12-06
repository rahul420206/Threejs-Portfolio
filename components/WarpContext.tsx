import React, { createContext, useCallback, useContext, useMemo, useRef, useState, ReactNode } from 'react';
import { sfx } from '../utils/sound';

// Shared "warp drive" level read by the starfield every frame. Lives outside React so the
// 3D scene can follow it smoothly without re-rendering anything.
export const warpDrive = {
  target: 0, // 1 = engage (accelerate), 0 = disengage (glide back to the starting sky)
  level: 0, // current speed, 0..1; writing a higher value kicks the drive (arrive at speed)
  travel: 0, // distance flown through the starfield, owned by the starfield
  settle: 0.9, // shortest time (s) to come to rest after disengaging
  portal: 0, // 1 = open the wormhole (the trip into the game); 0 = close it
  portalLevel: 0, // smoothed, owned by the wormhole; writing 1 starts it fully open (coming back)
};

const OUT_MS = 520;
const IN_MS = 750;
const EASE_IN = 'cubic-bezier(0.55, 0, 1, 0.45)';
const EASE_OUT = 'cubic-bezier(0, 0.55, 0.45, 1)';

interface WarpContextType {
  isWarping: boolean;
  /** Nav jump: accelerate, run `atMidpoint` while the page is hidden (e.g. jump-scroll), then land. */
  triggerWarp: (atMidpoint?: () => void) => void;
  /** Sustained hyperspace (used while the game loads). */
  setHyperdrive: (on: boolean) => void;
  /** Page content flies past the camera and disappears. */
  launchOut: () => void;
  /** Page content arrives from the distance. */
  landIn: () => void;
  /** The element that zooms (page sections). */
  contentRef: React.MutableRefObject<HTMLElement | null>;
  /** Elements that only fade (fixed UI such as the navbar). */
  fadeRefs: React.MutableRefObject<Set<HTMLElement>>;
}

const WarpContext = createContext<WarpContextType | undefined>(undefined);

// Zoom around the centre of the viewport, not the centre of the whole (very tall) page
const centreOrigin = (el: HTMLElement) => {
  const top = el.getBoundingClientRect().top;
  el.style.transformOrigin = `50% ${window.innerHeight / 2 - top}px`;
};

export const WarpProvider = ({ children }: { children: ReactNode }) => {
  const [isWarping, setIsWarping] = useState(false);
  const contentRef = useRef<HTMLElement | null>(null);
  const fadeRefs = useRef(new Set<HTMLElement>());
  const busy = useRef(false);
  const anims = useRef<Animation[]>([]);

  const stopAnims = () => {
    anims.current.forEach(a => a.cancel());
    anims.current = [];
  };

  const animateOut = useCallback((duration: number, scale: number) => {
    stopAnims();
    const el = contentRef.current;
    const opts: KeyframeAnimationOptions = { duration, easing: EASE_IN, fill: 'forwards' };
    if (el) {
      centreOrigin(el);
      anims.current.push(el.animate(
        [{ transform: 'scale(1)', opacity: 1 }, { transform: `scale(${scale})`, opacity: 0 }],
        opts
      ));
    }
    fadeRefs.current.forEach(f => anims.current.push(f.animate([{ opacity: 1 }, { opacity: 0 }], opts)));
    return anims.current[0];
  }, []);

  const animateIn = useCallback((duration: number) => {
    stopAnims();
    const el = contentRef.current;
    const opts: KeyframeAnimationOptions = { duration, easing: EASE_OUT };
    if (el) {
      centreOrigin(el);
      const a = el.animate(
        [{ transform: 'scale(0.82)', opacity: 0 }, { transform: 'scale(1)', opacity: 1 }],
        opts
      );
      a.onfinish = () => { el.style.transformOrigin = ''; };
      anims.current.push(a);
    }
    fadeRefs.current.forEach(f => anims.current.push(f.animate([{ opacity: 0 }, { opacity: 1 }], opts)));
  }, []);

  const triggerWarp = useCallback((atMidpoint?: () => void) => {
    if (busy.current) { atMidpoint?.(); return; }
    busy.current = true;
    setIsWarping(true);
    warpDrive.target = 1;
    sfx.warpOut();
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const out = animateOut(reduced ? 150 : OUT_MS, 1.35);
    const land = () => {
      // Drop the zoom before scrolling, or the scroll target is measured on the scaled page.
      // animateIn() starts in this same task, so the unscaled page never paints.
      stopAnims();
      atMidpoint?.();
      warpDrive.settle = reduced ? 0.4 : 0.95;
      warpDrive.target = 0;
      sfx.warpIn();
      animateIn(reduced ? 200 : IN_MS);
      window.setTimeout(() => { busy.current = false; setIsWarping(false); }, IN_MS);
    };
    if (out) out.onfinish = land; else window.setTimeout(land, OUT_MS);
  }, [animateOut, animateIn]);

  const setHyperdrive = useCallback((on: boolean) => { warpDrive.target = on ? 1 : 0; }, []);

  const launchOut = useCallback(() => { warpDrive.portal = 1; animateOut(1100, 1.8); }, [animateOut]);

  const landIn = useCallback(() => {
    // Arrive at speed and decelerate back to a calm starfield
    warpDrive.level = Math.max(warpDrive.level, 0.85);
    warpDrive.portal = 0;
    warpDrive.portalLevel = 1; // come back out through the wormhole
    warpDrive.settle = 1.5;
    warpDrive.target = 0;
    sfx.warpIn();
    animateIn(900);
  }, [animateIn]);

  const value = useMemo(
    () => ({ isWarping, triggerWarp, setHyperdrive, launchOut, landIn, contentRef, fadeRefs }),
    [isWarping, triggerWarp, setHyperdrive, launchOut, landIn]
  );
  return <WarpContext.Provider value={value}>{children}</WarpContext.Provider>;
};

export const useWarp = () => {
  const context = useContext(WarpContext);
  if (!context) throw new Error('useWarp must be used within a WarpProvider');
  return context;
};
