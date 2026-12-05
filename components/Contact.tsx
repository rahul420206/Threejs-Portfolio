import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Mail, Copy, Check, Linkedin, Github, FileText, Send, Loader2, MapPin, AlertTriangle, ArrowUpRight, RotateCcw } from 'lucide-react';
import { PROFILE } from '../profile';
import { PERSONAL_INFO } from '../constants';
import { useSound } from '../utils/sound';

// Free, backend-free form delivery:
//  - default: Netlify Forms (enable "form detection" once in the Netlify UI; the static copy of this
//    form that Netlify scans lives in public/__forms.html)
//  - optional, any host: set VITE_WEB3FORMS_KEY to send through Web3Forms instead
const WEB3FORMS_KEY = (import.meta as any).env?.VITE_WEB3FORMS_KEY as string | undefined;
const REASONS = ['Job opportunity', 'Freelance project', 'Collaboration', 'Just saying hi'];

type Status = 'idle' | 'sending' | 'sent' | 'error';
type Fields = { name: string; email: string; reason: string; message: string };

/** Lets other parts of the page (the assistant) start a message for the visitor */
export const prefillContact = (message: string) => window.dispatchEvent(new CustomEvent('contact:prefill', { detail: message }));

const validate = (f: Fields) => {
  const e: Partial<Record<keyof Fields, string>> = {};
  if (f.name.trim().length < 2) e.name = 'Please add your name';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'That email doesn’t look right';
  if (f.message.trim().length < 10) e.message = 'A little more detail, please (10+ characters)';
  return e;
};

async function deliver(f: Fields, honeypot: string) {
  if (WEB3FORMS_KEY) {
    const res = await fetch('https://api.web3forms.com/submit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ access_key: WEB3FORMS_KEY, subject: `Portfolio: ${f.reason} from ${f.name}`, from_name: f.name, botcheck: honeypot, ...f }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.success === false) throw new Error('send failed');
    return;
  }
  // The local dev server can't deliver mail (and would happily answer 200), so say so honestly
  if ((import.meta as any).env?.DEV) throw new Error('dev');
  const res = await fetch('/__forms.html', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ 'form-name': 'contact', 'bot-field': honeypot, ...f }).toString(),
  });
  if (!res.ok) throw new Error('send failed');
}

const inputCls = (bad?: string) =>
  `w-full rounded-xl bg-black/40 border px-4 py-3 text-sm text-white placeholder:text-gray-500 outline-none transition-colors focus:border-primary/70 focus:bg-black/60 ${bad ? 'border-red-400/60' : 'border-white/10'}`;

const Contact = () => {
  const { playClick, playHover } = useSound();
  const [fields, setFields] = useState<Fields>({ name: '', email: '', reason: REASONS[0], message: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof Fields, string>>>({});
  const [touched, setTouched] = useState(false);
  const [status, setStatus] = useState<Status>('idle');
  const [copied, setCopied] = useState(false);
  const honeypot = useRef<HTMLInputElement>(null);
  const messageRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const onPrefill = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      setStatus('idle');
      setFields(f => ({ ...f, message: text }));
      setTimeout(() => messageRef.current?.focus({ preventScroll: true }), 900);
    };
    window.addEventListener('contact:prefill', onPrefill);
    return () => window.removeEventListener('contact:prefill', onPrefill);
  }, []);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const next = { ...fields, [k]: e.target.value };
    setFields(next);
    if (touched) setErrors(validate(next));
  };

  const copyEmail = async () => {
    try { await navigator.clipboard.writeText(PROFILE.email); } catch { /* clipboard blocked */ }
    setCopied(true);
    playClick();
    setTimeout(() => setCopied(false), 1800);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(true);
    const errs = validate(fields);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setStatus('sending');
    try {
      await deliver(fields, honeypot.current?.value ?? '');
      setStatus('sent');
      playClick();
    } catch {
      setStatus('error');
    }
  };

  const mailto = `mailto:${PROFILE.email}?subject=${encodeURIComponent(`${fields.reason} – from ${fields.name || 'your portfolio'}`)}&body=${encodeURIComponent(fields.message)}`;
  const links = [
    { label: 'LinkedIn', sub: 'Connect or message', href: PROFILE.links.linkedin, icon: Linkedin },
    { label: 'GitHub', sub: 'Code and side projects', href: PROFILE.links.github, icon: Github },
    { label: 'Résumé', sub: 'One-page PDF', href: PROFILE.links.resume, icon: FileText },
  ];

  return (
    <section id="contact" className="py-32 px-6 relative overflow-hidden">
      <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[500px] h-[500px] bg-primary/10 blur-[100px] rounded-full pointer-events-none" />

      <div className="max-w-6xl mx-auto relative z-10">
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.4 }}
          transition={{ duration: 0.5 }}
          className="text-center"
        >
          <h2 className="text-5xl md:text-7xl font-bold text-white mb-6">
            Let's Build <span className="text-transparent bg-clip-text bg-gradient-to-r from-primary to-secondary">The Future</span>
          </h2>
          <p className="text-lg md:text-xl text-gray-400 mb-14 max-w-2xl mx-auto">{PROFILE.availability} Send a message and it lands straight in my inbox.</p>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Direct channels */}
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            className="lg:col-span-2 space-y-4"
          >
            <div className="bg-card backdrop-blur-sm border border-white/5 rounded-2xl p-6">
              <div className="flex items-center gap-2 text-xs font-mono tracking-widest text-primary uppercase"><Mail size={14} /> Email</div>
              <div className="mt-3 flex items-center gap-2">
                <a href={`mailto:${PROFILE.email}`} onMouseEnter={playHover} className="min-w-0 flex-1 truncate text-white hover:text-primary transition-colors">{PROFILE.email}</a>
                <button onClick={copyEmail} aria-label="Copy email address" className="shrink-0 flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs text-gray-300 hover:border-primary/50 hover:text-white transition-colors">
                  {copied ? <><Check size={14} className="text-green-400" /> Copied</> : <><Copy size={14} /> Copy</>}
                </button>
              </div>
              <div className="mt-4 flex items-center gap-2 text-sm text-gray-400"><MapPin size={14} className="text-gray-500" /> {PROFILE.location}</div>
            </div>

            {links.map(l => (
              <a
                key={l.label}
                href={l.href}
                target="_blank"
                rel="noreferrer"
                onMouseEnter={playHover}
                className="group flex items-center gap-4 bg-card backdrop-blur-sm border border-white/5 rounded-2xl p-5 hover:border-primary/30 transition-all"
              >
                <div className="p-2.5 rounded-xl bg-white/5 border border-white/10 group-hover:border-primary/40 transition-colors"><l.icon size={20} className="text-gray-300 group-hover:text-primary" /></div>
                <div className="flex-1">
                  <div className="font-semibold text-white">{l.label}</div>
                  <div className="text-xs text-gray-500">{l.sub}</div>
                </div>
                <ArrowUpRight size={18} className="text-gray-600 group-hover:text-primary group-hover:-translate-y-0.5 group-hover:translate-x-0.5 transition-all" />
              </a>
            ))}
          </motion.div>

          {/* Form */}
          <motion.div
            initial={{ opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            className="lg:col-span-3 bg-card backdrop-blur-sm border border-white/5 rounded-2xl p-6 md:p-8 relative overflow-hidden"
          >
            <AnimatePresence mode="wait">
              {status === 'sent' ? (
                <motion.div key="sent" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="h-full min-h-[380px] flex flex-col items-center justify-center text-center">
                  <motion.div initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', damping: 12, stiffness: 200, delay: 0.1 }} className="w-16 h-16 rounded-full bg-green-500/15 border border-green-400/40 flex items-center justify-center">
                    <Check size={30} className="text-green-400" />
                  </motion.div>
                  <h3 className="mt-6 text-2xl font-bold text-white">Message sent</h3>
                  <p className="mt-2 text-gray-400 max-w-sm">Thanks, {fields.name.split(' ')[0]}. I'll reply to <span className="text-gray-200">{fields.email}</span>.</p>
                  <button onClick={() => { setStatus('idle'); setFields(f => ({ ...f, message: '' })); setTouched(false); }} className="mt-8 flex items-center gap-2 text-sm text-gray-400 hover:text-white transition-colors">
                    <RotateCcw size={14} /> Send another
                  </button>
                </motion.div>
              ) : (
                <motion.form key="form" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={submit} noValidate name="contact" className="space-y-5">
                  {/* Bots fill every field; people never see this one */}
                  <p className="hidden" aria-hidden="true">
                    <label>Leave this empty: <input ref={honeypot} name="bot-field" tabIndex={-1} autoComplete="off" /></label>
                  </p>

                  <div>
                    <div className="text-xs font-mono tracking-widest text-gray-500 uppercase mb-2">What's it about?</div>
                    <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Reason">
                      {REASONS.map(r => (
                        <button
                          type="button"
                          role="radio"
                          aria-checked={fields.reason === r}
                          key={r}
                          onClick={() => setFields(f => ({ ...f, reason: r }))}
                          className={`rounded-full px-4 py-1.5 text-sm border transition-all ${fields.reason === r ? 'bg-primary/20 border-primary/60 text-white' : 'border-white/10 text-gray-400 hover:text-white hover:border-white/30'}`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block">
                      <span className="text-xs font-mono tracking-widest text-gray-500 uppercase">Name</span>
                      <input name="name" value={fields.name} onChange={set('name')} autoComplete="name" placeholder="Ada Lovelace" className={`mt-2 ${inputCls(errors.name)}`} aria-invalid={!!errors.name} />
                      {errors.name && <span className="mt-1 block text-xs text-red-300">{errors.name}</span>}
                    </label>
                    <label className="block">
                      <span className="text-xs font-mono tracking-widest text-gray-500 uppercase">Email</span>
                      <input name="email" type="email" value={fields.email} onChange={set('email')} autoComplete="email" placeholder="you@company.com" className={`mt-2 ${inputCls(errors.email)}`} aria-invalid={!!errors.email} />
                      {errors.email && <span className="mt-1 block text-xs text-red-300">{errors.email}</span>}
                    </label>
                  </div>

                  <label className="block">
                    <span className="text-xs font-mono tracking-widest text-gray-500 uppercase">Message</span>
                    <textarea ref={messageRef} name="message" value={fields.message} onChange={set('message')} rows={6} placeholder="Tell me about the role, project or idea…" className={`mt-2 resize-y ${inputCls(errors.message)}`} aria-invalid={!!errors.message} />
                    {errors.message && <span className="mt-1 block text-xs text-red-300">{errors.message}</span>}
                  </label>

                  <AnimatePresence>
                    {status === 'error' && (
                      <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="rounded-xl border border-amber-400/30 bg-amber-400/10 p-4 text-sm text-amber-100">
                        <div className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> The form couldn't send from here.</div>
                        <p className="mt-1 text-amber-100/80">
                          {(import.meta as any).env?.DEV ? 'Local dev server: messages are only delivered on the deployed site. ' : ''}Your message is still here. Send it with your email app instead:
                        </p>
                        <a href={mailto} className="mt-3 inline-flex items-center gap-2 rounded-lg bg-amber-300/90 px-3 py-1.5 text-black font-semibold hover:bg-amber-300"><Mail size={14} /> Open email app</a>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-4 pt-1">
                    <p className="text-xs text-gray-500">No spam, no mailing list. Your details are only used to reply.</p>
                    <button
                      type="submit"
                      disabled={status === 'sending'}
                      onMouseEnter={playHover}
                      className="group inline-flex items-center justify-center gap-2 rounded-full bg-white px-7 py-3 font-bold text-black hover:bg-gray-200 disabled:opacity-60 transition-all"
                    >
                      {status === 'sending' ? <><Loader2 size={18} className="animate-spin" /> Sending…</> : <>Send message <Send size={16} className="group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" /></>}
                    </button>
                  </div>
                </motion.form>
              )}
            </AnimatePresence>
          </motion.div>
        </div>

        <footer className="mt-32 pt-8 border-t border-white/5 flex flex-col md:flex-row justify-between items-center text-gray-500 text-sm">
          <p>© {new Date().getFullYear()} {PROFILE.name}. Built with React & Three.js.</p>
          <div className="flex gap-6 mt-4 md:mt-0">
            {PERSONAL_INFO.social.map(s => (
              <a key={s.name} href={s.url} target="_blank" rel="noreferrer" className="hover:text-primary transition-colors">{s.name}</a>
            ))}
          </div>
        </footer>
      </div>
    </section>
  );
};

export default Contact;
