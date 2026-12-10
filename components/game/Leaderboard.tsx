// PERIHELION global leaderboard UI: <LeaderboardPanel> (the board, with ALL / CADET / PILOT / ACE tabs) and
// <SubmitScore> (name entry on the Victory screen). Talks to /api/scores through ./leaderboardClient and falls back
// to this device's local top runs when the global board can't be reached.
import React, { useEffect, useId, useRef, useState } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'framer-motion';
import { Trophy, X, RefreshCw, WifiOff, Send, Check, Loader2, Globe } from 'lucide-react';
import {
  NAME_MAX, NAME_MIN, checkName, fetchTop, isSubmitError, loadPilotName, localTop, savePilotName, submitScore, toRow,
  type BoardFilter, type BoardRow, type RunForBoard, type SubmitOk,
} from './leaderboardClient';

const RANK_COLOR: Record<string, string> = { S: '#facc15', A: '#67e8f9', B: '#a78bfa', C: '#94a3b8', D: '#64748b' };
const TABS: { id: BoardFilter; label: string }[] = [
  { id: 'all', label: 'ALL' },
  { id: 'cadet', label: 'CADET' },
  { id: 'pilot', label: 'PILOT' },
  { id: 'ace', label: 'ACE' },
];
const DIFF_LABEL: Record<string, string> = { cadet: 'CADET', pilot: 'PILOT', ace: 'ACE' };

const fmtTime = (s?: number) => {
  if (s === undefined || !Number.isFinite(s)) return '—';
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.floor(s % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
};
const fmtShip = (s?: string) => (!s || s === 'unknown' ? '—' : s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' '));
const ago = (iso: string | null) => {
  if (!iso) return '';
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (!Number.isFinite(s)) return '';
  if (s < 60) return 'JUST NOW';
  if (s < 3600) return `${Math.floor(s / 60)} MIN AGO`;
  if (s < 86400) return `${Math.floor(s / 3600)} H AGO`;
  return `${Math.floor(s / 86400)} D AGO`;
};

// ---------------------------------------------------------------------------
// <LeaderboardPanel>
// ---------------------------------------------------------------------------
export interface LeaderboardPanelProps {
  /** Tab to open on. Default 'all'. */
  difficulty?: BoardFilter;
  /** Rows with this pilot name (case-insensitive) are highlighted. */
  highlightName?: string;
  /** Row with this entry id (from SubmitScore's onDone response) is highlighted. */
  highlightId?: string;
  /** Rows to show (1-100). Default 20. */
  limit?: number;
  /** Shows a close button; Escape inside the panel also calls it. */
  onClose?: () => void;
  /** Focus the active tab on mount (when shown as an overlay). */
  autoFocus?: boolean;
  className?: string;
}

type PanelState =
  | { status: 'loading' }
  | { status: 'ready'; rows: BoardRow[]; updated: string | null; refreshing?: boolean }
  | { status: 'offline'; rows: BoardRow[]; error: string; refreshing?: boolean };

export function LeaderboardPanel({ difficulty = 'all', highlightName, highlightId, limit = 20, onClose, autoFocus, className = '' }: LeaderboardPanelProps) {
  const [tab, setTab] = useState<BoardFilter>(difficulty);
  const [state, setState] = useState<PanelState>({ status: 'loading' });
  const [reload, setReload] = useState(0);
  const cache = useRef<Partial<Record<BoardFilter, PanelState>>>({});
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const highlightRef = useRef<HTMLTableRowElement | null>(null);
  const reduce = useReducedMotion();
  const uid = useId();

  useEffect(() => { setTab(difficulty); }, [difficulty]);

  useEffect(() => {
    if (autoFocus) tabRefs.current[TABS.findIndex(t => t.id === tab)]?.focus();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let live = true;
    const cached = cache.current[tab];
    setState(cached && cached.status !== 'loading' ? { ...cached, refreshing: true } : { status: 'loading' });
    fetchTop(tab, limit, { fresh: reload > 0 }).then(r => {
      if (!live) return;
      const next: PanelState = r.offline === true
        ? { status: 'offline', rows: localTop(tab, limit), error: r.error }
        : { status: 'ready', rows: r.entries.map(toRow), updated: r.updated };
      cache.current[tab] = next;
      setState(next);
    });
    return () => { live = false; };
  }, [tab, limit, reload]);

  useEffect(() => { highlightRef.current?.scrollIntoView({ block: 'nearest' }); }, [state]);

  const select = (i: number) => {
    const t = TABS[(i + TABS.length) % TABS.length];
    setTab(t.id);
    tabRefs.current[TABS.indexOf(t)]?.focus();
  };
  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    const move = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: TABS.length - 1 }[e.key];
    if (move === undefined) return;
    e.preventDefault();
    select(move);
  };

  const hlName = highlightName?.trim().toLowerCase();
  const isMine = (r: BoardRow) => (!!highlightId && r.key === highlightId) || (!!hlName && !r.local && r.name.toLowerCase() === hlName);
  let firstMine = true;

  const rows = state.status === 'loading' ? [] : state.rows;
  const busy = state.status === 'loading' || !!state.refreshing;

  return (
    <div
      role="region"
      aria-label="Global leaderboard"
      data-game-ui
      data-leaderboard-open
      onKeyDown={e => { if (e.key === 'Escape' && onClose) { e.stopPropagation(); onClose(); } }}
      className={`pointer-events-auto flex w-full max-w-2xl min-h-0 max-h-[min(92vh,44rem)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0a0a12]/90 shadow-[0_0_60px_rgba(139,92,246,0.3)] backdrop-blur-md ${className}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-3 px-4 pt-4 md:px-6 md:pt-5 [@media(max-height:420px)]:pt-3">
        <div className="flex items-center gap-2.5">
          <Trophy size={18} className="text-yellow-300" aria-hidden />
          <div>
            <div className="font-mono text-[10px] tracking-[0.35em] text-cyan-300/80">PERIHELION</div>
            <h2 className="font-mono text-sm font-bold tracking-[0.3em] text-white">TOP PILOTS</h2>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReload(n => n + 1)}
            disabled={busy}
            aria-label="Refresh the leaderboard"
            title="Refresh"
            className="rounded-full border border-white/15 bg-black/40 p-2 text-gray-400 transition-colors hover:border-cyan-300/50 hover:text-cyan-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 disabled:opacity-50"
          >
            <RefreshCw size={15} className={busy ? 'animate-spin' : ''} aria-hidden />
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close the leaderboard"
              title="Close (Esc)"
              className="rounded-full border border-white/15 bg-black/40 p-2 text-gray-400 transition-colors hover:border-white/40 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70"
            >
              <X size={15} aria-hidden />
            </button>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div role="tablist" aria-label="Difficulty" className="mt-3 flex gap-1.5 px-4 md:px-6 [@media(max-height:420px)]:mt-2">
        {TABS.map((t, i) => {
          const on = t.id === tab;
          return (
            <button
              key={t.id}
              ref={el => { tabRefs.current[i] = el; }}
              type="button"
              role="tab"
              id={`${uid}-tab-${t.id}`}
              aria-selected={on}
              aria-controls={`${uid}-panel`}
              tabIndex={on ? 0 : -1}
              onClick={() => setTab(t.id)}
              onKeyDown={e => onTabKey(e, i)}
              className={`rounded-lg border px-3 py-1.5 font-mono text-[11px] font-bold tracking-[0.25em] transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 ${
                on ? 'border-cyan-300/70 bg-cyan-400/10 text-cyan-200 shadow-[0_0_18px_rgba(34,211,238,0.25)]' : 'border-white/10 bg-black/30 text-gray-400 hover:border-white/30 hover:text-gray-200'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Offline notice */}
      {state.status === 'offline' && (
        <div className="mx-4 mt-3 flex items-start gap-2.5 rounded-lg border border-amber-300/25 bg-amber-300/[0.06] px-3 py-2 md:mx-6" role="status">
          <WifiOff size={14} className="mt-0.5 shrink-0 text-amber-300" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-mono text-[11px] tracking-wider text-amber-100">Global board offline — showing this device&apos;s best runs</p>
            <p className="mt-0.5 truncate font-mono text-[10px] text-amber-200/50">{state.error}</p>
          </div>
          <button type="button" onClick={() => setReload(n => n + 1)} className="shrink-0 rounded-md border border-amber-200/30 px-2 py-1 font-mono text-[10px] tracking-[0.2em] text-amber-100 hover:border-amber-200/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200/70">
            RETRY
          </button>
        </div>
      )}

      {/* Board */}
      <div
        role="tabpanel"
        id={`${uid}-panel`}
        aria-labelledby={`${uid}-tab-${tab}`}
        aria-busy={busy}
        tabIndex={0}
        className="mt-3 min-h-[9rem] flex-1 overflow-y-auto px-2 pb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-300/40 md:px-4 [@media(max-height:420px)]:mt-2"
      >
        <table className="w-full border-separate border-spacing-y-0.5 font-mono text-xs">
          <caption className="sr-only">
            {state.status === 'offline' ? 'Best runs on this device' : 'Global top scores'}, {TABS.find(t => t.id === tab)?.label.toLowerCase()} difficulty
          </caption>
          <thead className="sticky top-0 z-10 bg-[#0a0a12]">
            <tr className="text-[9px] tracking-[0.25em] text-gray-500">
              <th scope="col" className="w-10 px-2 py-1.5 text-left font-normal">#</th>
              <th scope="col" className="px-2 py-1.5 text-left font-normal">PILOT</th>
              <th scope="col" className="px-2 py-1.5 text-right font-normal">SCORE</th>
              <th scope="col" className="w-12 px-2 py-1.5 text-center font-normal">RANK</th>
              <th scope="col" className="hidden px-2 py-1.5 text-left font-normal sm:table-cell">SHIP</th>
              <th scope="col" className="hidden px-2 py-1.5 text-right font-normal sm:table-cell">TIME</th>
            </tr>
          </thead>
          <tbody>
            {state.status === 'loading' &&
              Array.from({ length: 8 }, (_, i) => (
                <tr key={i} aria-hidden className="animate-pulse">
                  <td className="px-2 py-2"><div className="h-3 w-5 rounded bg-white/10" /></td>
                  <td className="px-2 py-2"><div className="h-3 rounded bg-white/10" style={{ width: `${55 + ((i * 37) % 40)}%` }} /></td>
                  <td className="px-2 py-2"><div className="ml-auto h-3 w-16 rounded bg-white/10" /></td>
                  <td className="px-2 py-2"><div className="mx-auto h-3 w-4 rounded bg-white/10" /></td>
                  <td className="hidden px-2 py-2 sm:table-cell"><div className="h-3 w-14 rounded bg-white/[0.07]" /></td>
                  <td className="hidden px-2 py-2 sm:table-cell"><div className="ml-auto h-3 w-10 rounded bg-white/[0.07]" /></td>
                </tr>
              ))}
            {state.status !== 'loading' && rows.length === 0 && (
              <tr>
                <td colSpan={6} className="px-2 py-8 text-center text-gray-500">
                  {state.status === 'offline' ? 'No finished runs on this device yet.' : 'No pilots on this board yet. Finish the campaign to be the first.'}
                </td>
              </tr>
            )}
            {rows.map((r, i) => {
              const mine = isMine(r);
              const attachRef = mine && firstMine;
              if (attachRef) firstMine = false;
              const medal = r.place === 1 ? 'text-yellow-300' : r.place === 2 ? 'text-gray-200' : r.place === 3 ? 'text-amber-500' : 'text-gray-500';
              return (
                <motion.tr
                  key={`${tab}-${r.key}`}
                  ref={attachRef ? highlightRef : undefined}
                  initial={reduce ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: reduce ? 0 : Math.min(i, 12) * 0.02, duration: 0.2 }}
                  aria-current={mine ? 'true' : undefined}
                  className={mine ? 'bg-cyan-400/15 text-white outline outline-1 outline-cyan-300/40' : 'text-gray-300 even:bg-white/[0.025]'}
                >
                  <td className={`rounded-l-md px-2 py-1.5 tabular-nums ${medal}`}>{r.place}</td>
                  <td className="max-w-0 px-2 py-1.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-white/90" title={r.name}>{r.name}</span>
                      {tab === 'all' && <span className="shrink-0 text-[9px] tracking-[0.2em] text-violet-300/70">{DIFF_LABEL[r.difficulty]}</span>}
                    </div>
                  </td>
                  <td className="px-2 py-1.5 text-right font-bold tabular-nums text-white">{r.score.toLocaleString()}</td>
                  <td className="px-2 py-1.5 text-center font-bold" style={{ color: RANK_COLOR[r.rank] ?? '#e5e7eb' }}>{r.rank}</td>
                  <td className="hidden px-2 py-1.5 text-gray-400 sm:table-cell">{fmtShip(r.ship)}</td>
                  <td className="hidden rounded-r-md px-2 py-1.5 text-right tabular-nums text-gray-400 sm:table-cell">{fmtTime(r.time)}</td>
                </motion.tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-3 border-t border-white/5 px-4 py-2 font-mono text-[9px] tracking-[0.25em] text-gray-500 md:px-6">
        <span className="flex items-center gap-1.5">
          {state.status === 'offline' ? <WifiOff size={11} aria-hidden /> : <Globe size={11} aria-hidden />}
          {state.status === 'offline' ? 'THIS DEVICE' : 'GLOBAL'}
        </span>
        <span aria-live="polite">{state.status === 'ready' && state.updated ? `UPDATED ${ago(state.updated)}` : state.status === 'loading' ? 'LOADING…' : ''}</span>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// <SubmitScore>
// ---------------------------------------------------------------------------
export interface SubmitScoreProps {
  /** The finished run: the Victory screen's result plus difficulty and ship id. */
  result: RunForBoard;
  /** The run token from startRun() at campaign start (null if the board was unreachable then). */
  token: string | null | undefined;
  /** Called once the score is stored: place on that difficulty's board (1-100) or null if it didn't place. */
  onDone?: (place: number | null, response: SubmitOk) => void;
  className?: string;
}

type SubmitState =
  | { status: 'idle' }
  | { status: 'sending' }
  | { status: 'done'; res: SubmitOk }
  | { status: 'error'; message: string; offline?: boolean; final?: boolean };

export function SubmitScore({ result, token, onDone, className = '' }: SubmitScoreProps) {
  const [name, setName] = useState(loadPilotName);
  const [touched, setTouched] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [state, setState] = useState<SubmitState>({ status: 'idle' });
  const uid = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const reduce = useReducedMotion();

  const check = checkName(name);
  const localError = check.ok === false ? check.error : null;
  const shownError = nameError ?? (touched ? localError : null);
  const diff = DIFF_LABEL[result.difficulty] ?? result.difficulty.toUpperCase();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setNameError(null);
    if (state.status === 'sending' || state.status === 'done') return;
    if (localError) { inputRef.current?.focus(); return; }
    setState({ status: 'sending' });
    const res = await submitScore(token, { ...result, name });
    if (isSubmitError(res)) {
      if (res.field === 'name') { setNameError(res.error); setState({ status: 'idle' }); inputRef.current?.focus(); return; }
      // 403 (bad/expired token), 409 (already posted) and 422 (implausible run) won't change on a retry
      const final = res.status === 403 || res.status === 409 || res.status === 422;
      setState({ status: 'error', message: res.error, offline: res.offline, final });
      return;
    }
    if (check.ok) savePilotName(check.name);
    setState({ status: 'done', res });
    onDone?.(res.place, res);
  };

  const box = `pointer-events-auto rounded-xl border border-white/10 bg-[#0a0a12]/90 p-4 ${className}`;

  if (!token) {
    return (
      <div className={box} data-game-ui role="status">
        <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.3em] text-gray-500"><WifiOff size={12} aria-hidden /> GLOBAL LEADERBOARD</div>
        <p className="mt-2 text-xs text-gray-400">This run can&apos;t be posted to the global board: only full campaigns started while the board is online are ranked. Your score is saved on this device.</p>
      </div>
    );
  }

  return (
    <div className={box} data-game-ui>
      <AnimatePresence mode="wait" initial={false}>
        {state.status === 'done' ? (
          <motion.div key="done" initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} role="status" aria-live="polite">
            <div className="flex items-center gap-2 font-mono text-[10px] tracking-[0.3em] text-emerald-300"><Check size={13} aria-hidden /> SCORE POSTED</div>
            {state.res.place ? (
              <p className="mt-2 font-mono text-white">
                <span className="text-3xl font-bold tabular-nums bg-gradient-to-r from-cyan-300 to-violet-400 bg-clip-text text-transparent">#{state.res.place}</span>
                <span className="ml-2 text-xs tracking-[0.25em] text-gray-300">ON THE {DIFF_LABEL[state.res.difficulty] ?? diff} BOARD</span>
              </p>
            ) : (
              <p className="mt-2 font-mono text-xs tracking-wider text-gray-300">Logged, but outside the top 100 on {diff}. Fly again!</p>
            )}
            <p className="mt-1 font-mono text-[11px] text-gray-500">as <span className="text-cyan-200">{state.res.entry?.name ?? name}</span> · {result.score.toLocaleString()} pts</p>
          </motion.div>
        ) : (
          <motion.form key="form" onSubmit={submit} noValidate exit={reduce ? undefined : { opacity: 0, y: -6 }}>
            <div className="flex items-center justify-between gap-2">
              <label htmlFor={`${uid}-name`} className="flex items-center gap-2 font-mono text-[10px] tracking-[0.3em] text-cyan-300/90">
                <Globe size={12} aria-hidden /> POST TO GLOBAL BOARD · {diff}
              </label>
              <span className="font-mono text-[11px] tabular-nums text-gray-400">{result.score.toLocaleString()}</span>
            </div>
            <div className="mt-2 flex gap-2">
              <input
                ref={inputRef}
                id={`${uid}-name`}
                value={name}
                onChange={e => { setName(e.target.value); setNameError(null); }}
                onBlur={() => setTouched(true)}
                onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); e.currentTarget.blur(); } }}
                placeholder="Pilot name"
                maxLength={NAME_MAX}
                autoComplete="nickname"
                autoCapitalize="words"
                spellCheck={false}
                enterKeyHint="send"
                disabled={state.status === 'sending'}
                aria-invalid={!!shownError}
                aria-describedby={`${uid}-msg`}
                className={`min-w-0 flex-1 rounded-lg border bg-black/40 px-3 py-2.5 font-mono text-sm tracking-wider text-white placeholder:text-gray-600 focus:outline-none focus-visible:ring-2 disabled:opacity-60 ${
                  shownError ? 'border-rose-400/60 focus-visible:ring-rose-400/50' : 'border-white/15 focus-visible:border-cyan-300/60 focus-visible:ring-cyan-300/40'
                }`}
              />
              <button
                type="submit"
                disabled={state.status === 'sending' || (state.status === 'error' && state.final)}
                className="flex shrink-0 items-center gap-2 rounded-lg border border-cyan-400/50 bg-cyan-400/10 px-4 font-mono text-xs font-bold tracking-[0.2em] text-cyan-100 transition-colors hover:bg-cyan-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/70 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {state.status === 'sending' ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Send size={14} aria-hidden />}
                {state.status === 'sending' ? 'SENDING' : state.status === 'error' && !state.final ? 'RETRY' : 'SUBMIT'}
              </button>
            </div>
            <div id={`${uid}-msg`} className="mt-1.5 min-h-[1rem] font-mono text-[10px]" aria-live="polite">
              {shownError ? (
                <span className="text-rose-300">{shownError}</span>
              ) : state.status === 'error' ? (
                <span className={state.offline ? 'text-amber-200' : 'text-rose-300'}>
                  {state.message}{state.offline ? '. Your score is saved on this device.' : ''}
                </span>
              ) : (
                <span className="text-gray-500">{NAME_MIN}–{NAME_MAX} characters: letters, digits, spaces and - _ .</span>
              )}
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}
