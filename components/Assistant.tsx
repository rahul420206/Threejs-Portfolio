import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { X, ArrowUp, RotateCcw, Sparkles, Check } from 'lucide-react';
import { PROFILE } from '../profile';
import { useWarp } from './WarpContext';
import { useGame } from './game/GameContext';
import { prefillContact } from './Contact';
import { sfx } from '../utils/sound';
import { ACTION_LABEL, ActionId, BotAction, newBrain, respond } from './chat/brain';

// Rahul's chatbot. Two brains, one conversation:
//  - an LLM behind /api/chat (netlify/functions/chat.mts), free with a Groq key, used when configured
//  - the offline brain in chat/brain.ts, always available, so the bot works with no AI at all
// Page actions (warping to a section, opening the résumé, starting the game...) always run locally.

interface Msg { id: number; role: 'user' | 'bot'; text: string; actions?: BotAction[] }
const STORE = 'rm-chat-v2';
const GREETING: Msg = { id: 0, role: 'bot', text: "Hi! I'm Rahul's assistant. Ask me anything about Rahul's work, projects or skills, or how to get in touch." };

const isMac = typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent);

// Light formatting: **bold**, links and emails
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|https?:\/\/\S+|[\w.+-]+@[\w-]+\.[\w.]+)/g);
  return (
    <span className="whitespace-pre-line">
      {parts.map((p, i) => {
        if (/^\*\*.+\*\*$/.test(p)) return <strong key={i} className="text-white">{p.slice(2, -2)}</strong>;
        if (/^https?:\/\//.test(p)) return <a key={i} href={p} target="_blank" rel="noreferrer" className="underline decoration-primary/60 hover:text-white break-all">{p.replace(/^https?:\/\//, '')}</a>;
        if (/^[\w.+-]+@[\w-]+\./.test(p)) return <a key={i} href={`mailto:${p}`} className="underline decoration-primary/60 hover:text-white break-all">{p}</a>;
        return <React.Fragment key={i}>{p}</React.Fragment>;
      })}
    </span>
  );
}

export default function Assistant() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>(() => {
    try { const saved = JSON.parse(sessionStorage.getItem(STORE) || 'null'); if (Array.isArray(saved) && saved.length) return saved; } catch { /* storage blocked */ }
    return [GREETING];
  });
  const [input, setInput] = useState('');
  const [typing, setTyping] = useState(false);
  const [streaming, setStreaming] = useState<{ id: number; shown: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const [ai, setAi] = useState<'unknown' | 'on' | 'off'>('unknown');
  const brain = useRef(newBrain());
  const idRef = useRef(msgs.reduce((m, x) => Math.max(m, x.id), 0) + 1);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const { triggerWarp } = useWarp();
  const { open: openGame } = useGame();

  useEffect(() => { try { sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-40))); } catch { /* storage blocked */ } }, [msgs]);

  // Cmd/Ctrl+K opens the chat from anywhere
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); setOpen(o => !o); }
      if (e.key === 'Escape' && open) setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    setTimeout(() => inputRef.current?.focus(), 80);
    if (ai === 'unknown') {
      fetch('/api/chat', { method: 'GET' })
        .then(r => (r.ok && (r.headers.get('content-type') || '').includes('json') ? r.json() : { ai: false }))
        .then(d => setAi(d?.ai ? 'on' : 'off'))
        .catch(() => setAi('off'));
    }
  }, [open, ai]);

  // Keep the newest message in view
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' }); }, [msgs, typing, streaming?.shown, open]);

  // Typewriter: reveal the latest bot message a few characters per frame
  useEffect(() => {
    if (!streaming) return;
    const m = msgs.find(x => x.id === streaming.id);
    if (!m || streaming.shown >= m.text.length) { setStreaming(null); return; }
    const t = window.setTimeout(() => setStreaming(s => (s ? { ...s, shown: s.shown + Math.max(2, Math.round(m.text.length / 90)) } : s)), 16);
    return () => window.clearTimeout(t);
  }, [streaming, msgs]);

  const warpTo = useCallback((id: string) => {
    const el = document.getElementById(id);
    triggerWarp(() => el?.scrollIntoView({ behavior: 'instant' as ScrollBehavior }));
  }, [triggerWarp]);

  const runAction = useCallback((id: ActionId) => {
    sfx.click();
    const sections: Partial<Record<ActionId, string>> = { 'go-home': 'home', 'go-skills': 'skills', 'go-experience': 'experience', 'go-projects': 'projects', 'go-contact': 'contact' };
    if (sections[id]) {
      if (window.innerWidth < 768) setOpen(false); // the chat covers the page on phones
      warpTo(sections[id]!);
      return;
    }
    if (id === 'copy-email') { navigator.clipboard?.writeText(PROFILE.email).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 1600); return; }
    if (id === 'resume') { window.open(PROFILE.links.resume, '_blank', 'noopener'); return; }
    if (id === 'linkedin') { window.open(PROFILE.links.linkedin, '_blank', 'noopener'); return; }
    if (id === 'xtract') { window.open(PROFILE.links.xtract, '_blank', 'noopener'); return; }
    if (id === 'github') { window.open(PROFILE.links.github, '_blank', 'noopener'); return; }
    if (id === 'play') { setOpen(false); setTimeout(openGame, 200); }
  }, [warpTo, openGame]);

  const addBot = (text: string, actions?: BotAction[]) => {
    const id = idRef.current++;
    setMsgs(m => [...m, { id, role: 'bot', text, actions }]);
    setStreaming({ id, shown: 0 });
  };

  const send = async () => {
    const text = input.trim();
    if (!text || typing) return;
    setInput('');
    sfx.click();
    const history = [...msgs, { id: idRef.current++, role: 'user' as const, text }];
    setMsgs(history);
    setTyping(true);

    const local = respond(text, brain.current);
    const started = performance.now();
    let reply = local.text;
    let actions = local.actions;

    // Commands are handled on the page; everything else goes to the AI when it's available
    if (!local.auto && ai === 'on') {
      try {
        const res = await fetch('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ messages: history.slice(-10).map(m => ({ role: m.role === 'bot' ? 'assistant' : 'user', content: m.text })) }),
        });
        const data = await res.json();
        if (res.ok && data.reply) {
          reply = data.reply;
          const ids = (data.actions as string[] | undefined)?.filter((a): a is ActionId => a in ACTION_LABEL);
          actions = ids?.length ? ids.map(id => ({ id, label: ACTION_LABEL[id] })) : local.actions;
        }
      } catch { /* fall back to the local answer */ }
    }
    // A short "thinking" beat reads more naturally than an instant wall of text
    const wait = Math.max(0, 380 + Math.min(500, reply.length * 2) - (performance.now() - started));
    window.setTimeout(() => {
      setTyping(false);
      addBot(reply, actions);
      if (local.prefill) prefillContact(local.prefill);
      if (local.auto) window.setTimeout(() => runAction(local.auto!), 650);
    }, wait);
  };

  const reset = () => {
    brain.current = newBrain();
    setMsgs([GREETING]);
    setStreaming(null);
  };

  const shownText = (m: Msg) => (streaming && streaming.id === m.id ? m.text.slice(0, streaming.shown) : m.text);
  const isStreaming = (m: Msg) => !!streaming && streaming.id === m.id;
  const lastBotId = useMemo(() => [...msgs].reverse().find(m => m.role === 'bot')?.id, [msgs]);

  return (
    <>
      {/* Launcher */}
      <AnimatePresence>
        {!open && (
          <motion.button
            initial={{ opacity: 0, y: 20, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, scale: 0.9 }}
            whileHover={{ y: -2 }}
            onClick={() => { sfx.click(); setOpen(true); }}
            className="fixed bottom-6 right-6 z-50 flex items-center gap-2.5 rounded-full border border-white/15 bg-[#0d0b18]/80 backdrop-blur-xl pl-3 pr-4 py-2.5 text-sm text-white shadow-[0_0_30px_rgba(139,92,246,0.35)] hover:border-primary/60 hover:shadow-[0_0_40px_rgba(139,92,246,0.55)] transition-[border-color,box-shadow]"
            aria-label="Chat with Rahul's assistant"
          >
            <span className="relative flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-primary to-secondary">
              <Sparkles size={15} className="text-white" />
              <span className="absolute -top-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-green-400 border-2 border-[#0d0b18]" />
            </span>
            <span className="hidden sm:inline font-medium">Chat with me</span>
            <kbd className="hidden md:inline rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-gray-400">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Chat window: a panel in the corner, not a full-page overlay. Portalled so nothing on the page sits above it */}
      {createPortal(<AnimatePresence>
        {open && (
          <motion.div
            role="dialog"
            aria-label="Chat with Rahul's assistant"
            initial={{ opacity: 0, y: 30, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.97 }}
            transition={{ type: 'spring', damping: 26, stiffness: 300 }}
            style={{ transformOrigin: 'bottom right' }}
            className="fixed z-[60] inset-x-2 bottom-2 h-[78vh] md:inset-x-auto md:right-6 md:bottom-6 md:w-[390px] md:h-[600px] md:max-h-[calc(100vh-3rem)] flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0a0912]/95 backdrop-blur-2xl shadow-[0_24px_70px_rgba(0,0,0,0.6),0_0_50px_rgba(139,92,246,0.18)]"
          >
            <div className="flex items-center gap-3 border-b border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="relative flex h-9 w-9 items-center justify-center rounded-full bg-gradient-to-br from-primary to-secondary font-mono text-xs font-bold text-white">
                RM
                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-green-400 border-2 border-[#0a0912]" />
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-white">Rahul's assistant</div>
                <div className="text-[11px] text-green-400/90">{typing ? 'typing…' : 'Online'}</div>
              </div>
              <button onClick={reset} className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/5" aria-label="New conversation" title="New conversation"><RotateCcw size={16} /></button>
              <button onClick={() => setOpen(false)} className="p-1.5 rounded-lg text-gray-500 hover:text-white hover:bg-white/5" aria-label="Close chat"><X size={18} /></button>
            </div>

            <div ref={listRef} className="flex-1 overflow-y-auto px-3 py-4 space-y-3">
              {msgs.map(m => (
                <motion.div key={m.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start gap-2'}`}>
                  {m.role === 'bot' && <div className="mt-1 h-6 w-6 shrink-0 rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center"><Sparkles size={12} className="text-white" /></div>}
                  <div className={`max-w-[82%] ${m.role === 'user' ? '' : 'space-y-2'}`}>
                    <div className={`px-3.5 py-2.5 text-[13.5px] leading-relaxed rounded-2xl ${m.role === 'user' ? 'bg-primary text-white rounded-br-md' : 'bg-white/[0.06] border border-white/[0.06] text-gray-200 rounded-bl-md'}`}>
                      <Rich text={shownText(m)} />
                      {isStreaming(m) && <span className="inline-block w-1.5 h-3.5 ml-0.5 align-middle bg-primary/80 animate-pulse" />}
                    </div>
                    {m.role === 'bot' && m.actions && !isStreaming(m) && m.id === lastBotId && (
                      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="flex flex-wrap gap-1.5">
                        {m.actions.map(a => (
                          <button key={a.id} onClick={() => runAction(a.id)} className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1 text-[11.5px] text-violet-200 hover:bg-primary/20 hover:text-white transition-colors">
                            {a.id === 'copy-email' && copied ? <span className="inline-flex items-center gap-1"><Check size={12} /> Copied</span> : a.label}
                          </button>
                        ))}
                      </motion.div>
                    )}
                  </div>
                </motion.div>
              ))}
              {typing && (
                <div className="flex justify-start gap-2">
                  <div className="mt-1 h-6 w-6 shrink-0 rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center"><Sparkles size={12} className="text-white" /></div>
                  <div className="flex items-center gap-1 rounded-2xl rounded-bl-md bg-white/[0.06] border border-white/[0.06] px-4 py-3">
                    {[0, 1, 2].map(i => <motion.span key={i} className="h-1.5 w-1.5 rounded-full bg-gray-400" animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }} transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.15 }} />)}
                  </div>
                </div>
              )}
            </div>

            <form onSubmit={e => { e.preventDefault(); send(); }} className="border-t border-white/10 p-3">
              <div className="flex items-end gap-2 rounded-xl border border-white/10 bg-black/40 px-3 py-2 focus-within:border-primary/60 transition-colors">
                <textarea
                  ref={inputRef}
                  value={input}
                  onChange={e => setInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }}
                  rows={1}
                  maxLength={500}
                  placeholder="Message Rahul's assistant…"
                  className="flex-1 max-h-28 resize-none bg-transparent py-1 text-sm text-white placeholder:text-gray-500 outline-none"
                  aria-label="Your message"
                />
                <button type="submit" disabled={!input.trim() || typing} className="mb-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-white disabled:opacity-30 hover:bg-violet-500 transition-colors" aria-label="Send">
                  <ArrowUp size={16} />
                </button>
              </div>
              <p className="mt-1.5 text-center text-[10px] text-gray-600">{ai === 'on' ? 'AI answers based on Rahul’s portfolio' : 'Answers based on Rahul’s portfolio'}</p>
            </form>
          </motion.div>
        )}
      </AnimatePresence>, document.body)}
    </>
  );
}
