import { useEffect, useId, useRef } from 'react';
import type { Speaker } from './engine/store';
import { voice } from './engine/voice';

// Holographic comm portraits for the cast (like Star Fox's talking heads). Drawn in code, tinted in
// each character's colour, with scanlines and a flicker. The mouth moves with the voice-over.

const SKIN = 0.3, LINE = 0.95;

const Face = ({ who, mouth, glow }: { who: Speaker; mouth: React.Ref<SVGEllipseElement>; glow: React.Ref<SVGGElement> }) => {
  const head = 'M50 15 C66 15 72 28 71 42 C70 56 61 66 50 66 C39 66 30 56 29 42 C28 28 34 15 50 15 Z';
  const eyes = (
    <g className="pf-blink">
      <ellipse cx="41" cy="40" rx="3.4" ry="1.7" fill="currentColor" opacity={LINE} />
      <ellipse cx="59" cy="40" rx="3.4" ry="1.7" fill="currentColor" opacity={LINE} />
    </g>
  );
  const helmet = (
    <path d="M23 50 C20 24 35 7 50 7 C65 7 80 24 77 50 L71 50 C71 31 62 18 50 18 C38 18 29 31 29 50 Z" fill="currentColor" opacity="0.55" />
  );
  const mic = <path d="M29 47 C30 56 36 59 42 58" stroke="currentColor" strokeWidth="1.4" fill="none" opacity="0.8" />;
  switch (who) {
    case 'HALE':
      return (
        <g>
          <path d={head} fill="currentColor" opacity={SKIN} stroke="currentColor" strokeOpacity="0.8" />
          <path d="M29 36 C29 19 41 11 50 11 C60 11 71 18 71 36 C67 27 59 22 50 22 C41 22 33 27 29 36 Z" fill="currentColor" opacity="0.7" />
          {eyes}
          <path d="M36 35 L45 34 M55 34 L64 35" stroke="currentColor" strokeWidth="1.6" opacity="0.9" />
          <path d="M50 42 L48 50 L52 50" stroke="currentColor" fill="none" opacity="0.6" />
          <path d="M41 53 C45 51 55 51 59 53 C55 55.5 45 55.5 41 53 Z" fill="currentColor" opacity="0.85" />
          <ellipse ref={mouth} cx="50" cy="57.5" rx="4.5" ry="0.6" fill="currentColor" opacity={LINE} />
          {mic}
          <path d="M47 72 L50 80 L53 72" stroke="currentColor" fill="none" opacity="0.8" />
          <rect x="60" y="80" width="3" height="3" fill="currentColor" /><rect x="65" y="80" width="3" height="3" fill="currentColor" />
        </g>
      );
    case 'JUNO':
      return (
        <g>
          <path d={head} fill="currentColor" opacity={SKIN} stroke="currentColor" strokeOpacity="0.8" />
          {helmet}
          <path d="M30 23 C38 14 62 14 70 23 L68 27 C60 21 40 21 32 27 Z" fill="currentColor" opacity="0.85" />
          <path d="M33 30 C38 26 44 31 47 27 C50 32 57 26 66 31 L66 35 C58 31 52 35 48 32 C44 36 38 31 34 35 Z" fill="currentColor" opacity="0.65" />
          {eyes}
          <path d="M37 36 L45 35.5 M55 35.5 L63 36" stroke="currentColor" strokeWidth="1.2" opacity="0.9" />
          <path d="M50 42 L48.5 49 L51.5 49" stroke="currentColor" fill="none" opacity="0.6" />
          <ellipse ref={mouth} cx="50" cy="56" rx="4" ry="0.6" fill="currentColor" opacity={LINE} />
          {mic}
        </g>
      );
    case 'DAX':
      return (
        <g>
          <path d={head} fill="currentColor" opacity={SKIN} stroke="currentColor" strokeOpacity="0.8" />
          {helmet}
          {/* visor down: no eyes, just your reflection */}
          <path d="M30 31 C40 26 60 26 70 31 L68 46 C60 50 40 50 32 46 Z" fill="currentColor" opacity="0.85" />
          <path d="M38 30 L48 46 M44 29 L52 41" stroke="#fff" strokeWidth="1.6" opacity="0.45" />
          <g opacity="0.5">{[0, 1, 2, 3, 4, 5, 6].map(i => <circle key={i} cx={38 + i * 4} cy={60 + Math.abs(i - 3) * -0.8 + 1.5} r="0.6" fill="currentColor" />)}</g>
          <path d="M44 55 C48 56.5 53 56 57 53.5" stroke="currentColor" strokeWidth="1.2" fill="none" opacity="0.9" />
          <ellipse ref={mouth} cx="51" cy="56" rx="4" ry="0.5" fill="currentColor" opacity={LINE} />
        </g>
      );
    case 'VOSS':
      return (
        <g>
          {/* armoured collar */}
          <path d="M14 100 L20 76 L36 70 L50 78 L64 70 L80 76 L86 100 Z" fill="currentColor" opacity="0.45" />
          <path d={head} fill="currentColor" opacity={SKIN} stroke="currentColor" strokeOpacity="0.8" />
          <path d="M31 33 C33 22 41 16 50 16 C59 16 67 22 69 33" stroke="currentColor" fill="none" opacity="0.5" />
          <ellipse cx="41" cy="40" rx="3.4" ry="1.5" fill="currentColor" opacity={LINE} />
          {/* cybernetic eye */}
          <circle cx="59" cy="40" r="3.4" fill="none" stroke="currentColor" strokeWidth="1.2" />
          <circle cx="59" cy="40" r="1.6" fill="#fff" />
          <path d="M35 31 L47 47" stroke="currentColor" strokeWidth="1.3" opacity="0.9" />
          <path d="M36 34 L45 36 M55 36 L64 33" stroke="currentColor" strokeWidth="1.8" opacity="0.95" />
          {/* respirator; its vents light up as he speaks */}
          <path d="M37 51 C42 47.5 58 47.5 63 51 L61 63 C55 66.5 45 66.5 39 63 Z" fill="currentColor" opacity="0.7" />
          <g ref={glow} opacity="0.25">{[0, 1, 2, 3, 4].map(i => <rect key={i} x={42 + i * 3.6} y="53" width="1.6" height="8" fill="#fff" />)}</g>
          <ellipse ref={mouth} cx="50" cy="57" rx="0" ry="0" />
        </g>
      );
  }
};

export const Portrait = ({ speaker, color, size = 44, talking = true }: { speaker: Speaker; color: string; size?: number; talking?: boolean }) => {
  const mouth = useRef<SVGEllipseElement>(null);
  const glow = useRef<SVGGElement>(null);
  const id = useId().replace(/:/g, '');
  useEffect(() => {
    if (!talking) return;
    let raf = 0;
    let smooth = 0;
    const tick = () => {
      const l = voice.level();
      smooth += (l - smooth) * 0.5;
      if (mouth.current && speaker !== 'VOSS') mouth.current.setAttribute('ry', (0.5 + smooth * 4.2).toFixed(2));
      if (glow.current) glow.current.setAttribute('opacity', (0.25 + smooth * 0.75).toFixed(2));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [talking, speaker]);
  return (
    <div className="pf-holo relative shrink-0 overflow-hidden rounded-lg border" style={{ width: size, height: size, color, borderColor: `${color}88`, background: `radial-gradient(circle at 50% 40%, ${color}30, #000c 70%)` }}>
      <style>{`
        .pf-holo { animation: pf-flicker 4s infinite steps(1); }
        .pf-holo svg { filter: drop-shadow(0 0 3px currentColor); }
        .pf-blink { transform-origin: 50px 40px; animation: pf-blink 5s infinite; }
        @keyframes pf-blink { 0%, 95%, 100% { transform: scaleY(1); } 97% { transform: scaleY(0.1); } }
        @keyframes pf-flicker { 0%, 100% { opacity: 1; } 31% { opacity: 0.86; } 32% { opacity: 1; } 67% { opacity: 0.93; } 68% { opacity: 1; } }
      `}</style>
      <svg viewBox="0 0 100 100" width={size} height={size} aria-hidden="true">
        <defs>
          <pattern id={`scan${id}`} width="4" height="3" patternUnits="userSpaceOnUse"><rect width="4" height="1.2" fill="#000" opacity="0.45" /></pattern>
        </defs>
        <path d="M10 100 C12 81 30 72 50 72 C70 72 88 81 90 100 Z" fill="currentColor" opacity="0.35" />
        <rect x="43" y="58" width="14" height="16" fill="currentColor" opacity="0.25" />
        <Face who={speaker} mouth={mouth} glow={glow} />
        <rect width="100" height="100" fill={`url(#scan${id})`} />
      </svg>
    </div>
  );
};
