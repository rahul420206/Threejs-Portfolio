// The chatbot's offline brain: no AI service, no API key, no cost.
// It understands free-form questions about Rahul (typos and paraphrases included), keeps track of
// the conversation for follow-ups ("tell me more", "what did they use there?"), checks specific
// skills against the profile, and can act on the page (warp to a section, open the résumé...).
// When the optional LLM function is configured, that takes over and this is the fallback.
import { PROFILE, JOBS, SKILL_GROUPS, CERTIFICATIONS, FEATURED_PROJECTS, EDUCATION_LIST, RESEARCH, SITE_TECH } from '../../profile';

export type ActionId = 'go-home' | 'go-skills' | 'go-experience' | 'go-projects' | 'go-contact' | 'copy-email' | 'resume' | 'linkedin' | 'github' | 'play' | 'xtract';
export interface BotAction { id: ActionId; label: string }
export interface BotReply { text: string; actions?: BotAction[]; auto?: ActionId; prefill?: string }
export interface BrainState { topic?: string; depth: number; company?: string; project?: string; turns: number }

export const ACTION_LABEL: Record<ActionId, string> = {
  'go-home': 'Go to the top', 'go-skills': 'See skills', 'go-experience': 'See experience', 'go-projects': 'See projects',
  'go-contact': 'Open the contact form', 'copy-email': 'Copy email', resume: 'Open résumé', linkedin: 'LinkedIn', github: 'GitHub', play: 'Play the game', xtract: 'Xtract on Marketplace',
};
const act = (...ids: ActionId[]): BotAction[] => ids.map(id => ({ id, label: ACTION_LABEL[id] }));

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------
const norm = (s: string) => s.toLowerCase().replace(/[’`]/g, "'").replace(/[^a-z0-9+#.'\s/-]/g, ' ').replace(/\s+/g, ' ').trim();
const tokens = (s: string) => norm(s).split(' ').map(w => w.replace(/^[.'-]+|[.'-]+$/g, '')).filter(Boolean);
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function lev(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return d[b.length];
}
// Exact word, a close typo (for longer words), or a prefix ("certif" matches "certification")
const hasWord = (ws: string[], k: string) =>
  ws.some(w => w === k || (k.length >= 5 && w.length >= 4 && lev(w, k) <= (k.length >= 8 ? 2 : 1)) || (k.length >= 5 && w.length >= 5 && (w.startsWith(k) || k.startsWith(w))));

// ---------------------------------------------------------------------------
// Knowledge
// ---------------------------------------------------------------------------
const now = JOBS[0];
const bullets = (items: string[]) => items.map(i => `• ${i}`).join('\n');
const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const certIssuers = () => list([...new Set(CERTIFICATIONS.map(c => c.issuer))]);
const certList = () => bullets(CERTIFICATIONS.map(c => `${c.name}${c.code ? ` (${c.code})` : ''}, ${c.issuer}, ${c.date}`));
const allSkills = SKILL_GROUPS.flatMap(g => g.skills.map(s => ({ skill: s, group: g.title })));

// Things people type -> how the profile names them
const SKILL_ALIASES: Record<string, string[]> = {
  react: ['react', 'reactjs', 'react.js'], typescript: ['typescript', 'ts'], javascript: ['javascript', 'js', 'es6'],
  python: ['python', 'py'], '.net': ['.net', 'dotnet', 'c#', 'csharp', 'asp.net'], node: ['node', 'nodejs', 'node.js'],
  azure: ['azure'], aws: ['aws', 'amazon'], docker: ['docker', 'containers'], terraform: ['terraform', 'iac'], bicep: ['bicep'],
  fastapi: ['fastapi'], flask: ['flask'], 'spring boot': ['spring', 'springboot', 'java'], laravel: ['laravel', 'php'],
  postgresql: ['postgres', 'postgresql', 'sql'], mongodb: ['mongo', 'mongodb', 'nosql'], 'three.js': ['three', 'threejs', 'three.js', 'webgl', '3d'],
  redux: ['redux'], tailwind: ['tailwind', 'css'], 'github actions': ['ci/cd', 'cicd', 'pipelines', 'devops'], rag: ['rag', 'retrieval'],
  'claude & mcp': ['claude', 'mcp', 'anthropic'], 'azure openai': ['openai', 'gpt', 'llm', 'llms', 'genai'], selenium: ['selenium', 'testing', 'automation'],
  'machine learning': ['ml', 'machine', 'pytorch', 'tensorflow'], express: ['express'], mui: ['mui', 'material'],
};
// Popular tech that isn't on the profile, so we can say so honestly instead of guessing
const NOT_LISTED = ['rust', 'go', 'golang', 'kotlin', 'swift', 'flutter', 'angular', 'vue', 'svelte', 'ruby', 'rails', 'scala', 'kubernetes', 'k8s', 'unity', 'unreal', 'c++', 'gcp'];

function findSkill(ws: string[]) {
  for (const [key, aliases] of Object.entries(SKILL_ALIASES)) {
    if (aliases.some(a => ws.includes(a))) {
      const hit = allSkills.find(s => s.skill.toLowerCase().includes(key)) ?? allSkills.find(s => aliases.some(a => s.skill.toLowerCase().includes(a)));
      if (hit) return { key, ...hit };
    }
  }
  for (const s of allSkills) {
    const n = s.skill.toLowerCase();
    if (n.length > 3 && ws.join(' ').includes(n)) return { key: n, ...s };
  }
  return null;
}

function whereUsed(key: string) {
  const k = key.toLowerCase().split(/[ &/]/)[0];
  const jobs = JOBS.filter(j => j.technologies.some(t => t.toLowerCase().includes(k)) || j.description.some(d => d.toLowerCase().includes(k))).map(j => j.company);
  const projects = FEATURED_PROJECTS.filter(p => p.tags.some(t => t.toLowerCase().includes(k)) || p.description.toLowerCase().includes(k)).map(p => p.title.split(':')[0].split(' (')[0]);
  return { jobs, projects };
}

const PROJECT_KEYS: { keys: string[]; title: string }[] = FEATURED_PROJECTS.map(p => ({
  title: p.title,
  keys: p.title.toLowerCase().includes('xtract') ? ['xtract', 'extraction product', 'document extraction']
    : p.title.toLowerCase().includes('perihelion') ? ['perihelion', 'the game', 'this game', 'space game', 'shooter']
    : p.title.toLowerCase().includes('autoclaim') ? ['autoclaim', 'auto claim', 'fnol', 'claims agent', 'insurance']
    : p.title.toLowerCase().includes('rfp') ? ['rfp', 'proposal', 'vendor bid']
    : p.title.toLowerCase().includes('task') ? ['task system', 'task management', 'spring boot project', 'oracle']
    : ['rag search', 'rag project', 'retrieval augmented', 'langchain'],
}));

const SECTIONS: Record<string, ActionId> = { home: 'go-home', top: 'go-home', skills: 'go-skills', skill: 'go-skills', experience: 'go-experience', work: 'go-experience', history: 'go-experience', certifications: 'go-experience', projects: 'go-projects', project: 'go-projects', contact: 'go-contact', form: 'go-contact' };

// ---------------------------------------------------------------------------
// Replies
// ---------------------------------------------------------------------------
const summary = () =>
  `${PROFILE.name} is a ${PROFILE.role} who ${PROFILE.tagline.replace(/^I build/, 'builds')}\n\nRight now that's at ${now.company}, as ${now.role.split(' ·')[0]} on Xtract, an AI document-extraction product live on Microsoft Marketplace. Before that: internships at ${list(JOBS.slice(1).map(j => j.company))}, and a B.Tech in CSE from NIT Andhra Pradesh.`;

const TOPICS: Record<string, { reply: (s: BrainState) => BotReply; more?: (s: BrainState) => BotReply }> = {
  about: {
    reply: () => ({ text: summary(), actions: act('go-experience') }),
    more: () => ({ text: `A few more things worth knowing:\n${bullets([`${CERTIFICATIONS.length} certifications from ${certIssuers()}, including Claude Certified Architect – Professional and Azure AI Engineer Associate`, 'Ships end to end: product code, CI/CD, infrastructure as code and Marketplace releases', 'Built the 3D space game on this site from scratch, in Three.js'])}`, actions: act('play', 'resume') }),
  },
  now: {
    reply: () => ({ text: `${pick(['Right now', 'At the moment', 'Currently'])} Rahul is a ${now.role.split(' ·')[0]} on the Product team at ${now.company} (since ${now.period.split('–')[0].trim()}).\n\nThe main focus is Xtract, an AI document-extraction product (an Outlook add-in and web app) that's live on Microsoft Marketplace. Rahul owns its full stack, CI/CD and releases.`, actions: act('go-experience') }),
    more: () => ({ text: `Highlights from the Xtract work:\n${bullets([now.description[1], now.description[2], now.description[3]])}`, actions: act('go-experience') }),
  },
  xtract: {
    reply: () => ({ text: `Xtract is Synapx's AI document-extraction product: invoices, purchase orders and other documents go in, structured data comes out and lands in ERPs, SQL, SFTP or webhooks. It's an Outlook add-in plus a web app, and it's live on Microsoft Marketplace.\n\nRahul is its full-stack and DevOps engineer and release owner.`, actions: act('xtract', 'go-projects') }),
    more: () => ({ text: bullets([now.description[1], now.description[2]]), actions: act('go-experience') }),
  },
  ai: {
    reply: () => ({ text: `Applied AI is the day job. At Synapx, Rahul builds LLM-generated extraction templates and a hybrid Azure AI Content Understanding + LLM pipeline with confidence scoring, and is building Claude (MCP) connectors that let AI agents run back-office workflows.\n\nOn the side: ${list(FEATURED_PROJECTS.filter(p => p.tags.some(t => /ai|llm|rag|gemini/i.test(t)) && !/xtract/i.test(p.title)).map(p => p.title))}.`, actions: act('go-projects') }),
    more: () => ({ text: `Rahul also holds ${CERTIFICATIONS.length} certifications from ${certIssuers()}:\n${certList()}\n\nand did research on fairness-aware influence maximisation in social networks with graph algorithms.`, actions: act('go-experience') }),
  },
  stack: {
    reply: () => ({ text: `Rahul's toolkit, roughly:\n${bullets(SKILL_GROUPS.map(g => `${g.title}: ${g.skills.slice(0, 6).join(', ')}${g.skills.length > 6 ? '…' : ''}`))}`, actions: act('go-skills') }),
    more: () => ({ text: `Day to day at Synapx it's ${list(now.technologies.slice(0, 8))}. The full list is in the Skills section.`, actions: act('go-skills') }),
  },
  certs: {
    reply: () => ({ text: `Rahul holds ${CERTIFICATIONS.length} certifications from ${certIssuers()}:\n${certList()}`, actions: act('go-experience') }),
  },
  experience: {
    reply: () => ({ text: `Here's the path so far:\n${bullets(JOBS.map(j => `${j.role.split(' ·')[0]}, ${j.company} (${j.period})`))}`, actions: act('go-experience') }),
    more: () => ({ text: JOBS.slice(1).map(j => `${j.company}: ${j.description[0]}`).join('\n\n'), actions: act('go-experience') }),
  },
  projects: {
    reply: () => ({ text: `Some highlights:\n${bullets(FEATURED_PROJECTS.slice(0, 4).map(p => `${p.title}: ${p.description.split('. ')[0].replace(/\.$/, '')}.`))}`, actions: act('go-projects') }),
    more: () => ({ text: `There's more:\n${bullets([...FEATURED_PROJECTS.slice(4).map(p => `${p.title}: ${p.description.split('. ')[0].replace(/\.$/, '')}.`), `${RESEARCH.title}: ${RESEARCH.description.split('. ')[0]}.`])}\n\nThe archive in the Projects section has the smaller ones.`, actions: act('go-projects', 'github') }),
  },
  education: {
    reply: () => ({ text: EDUCATION_LIST.map(e => `${e.degree} from ${e.school} (${e.period}). ${e.description}`).join('\n\n'), actions: act('go-experience') }),
  },
  hire: {
    reply: () => ({ text: `${PROFILE.availability} The best way in is the contact form at the bottom of the page: it goes straight to Rahul's inbox. Or email ${PROFILE.email}.`, actions: act('go-contact', 'resume') }),
  },
  contact: {
    reply: () => ({ text: pick([`You can email Rahul at ${PROFILE.email}, connect on LinkedIn, or use the contact form on this page. I can also take your message and drop it into the form for you. Just say "send Rahul a message saying…".`, `Easiest is the contact form at the bottom of the page. Email works too: ${PROFILE.email}. Want me to start a message for you?`]), actions: act('go-contact', 'copy-email', 'linkedin') }),
  },
  location: {
    reply: () => ({ text: `Rahul is based in ${PROFILE.location} and works with teams across time zones.`, actions: act('go-contact') }),
  },
  resume: {
    reply: () => ({ text: 'Here you go. It opens as a PDF in a new tab.', actions: act('resume'), auto: 'resume' }),
  },
  game: {
    reply: () => ({ text: `That's PERIHELION, a voiced 3D space-pursuit game Rahul built from scratch in Three.js for this site. You chase a traitor who stole the colonies' key across three star systems, with cutscenes and voice-overs along the way. Want to fly it? (You can also press G anywhere.)`, actions: act('play') }),
  },
  site: {
    reply: () => ({ text: `This site is built with ${SITE_TECH} The warp effect really flies the camera through the starfield, the asteroids are generated fresh every time, and I'm the chatbot that runs right in your browser.`, actions: act('github') }),
  },
};

// Intent detection: words score 2, phrases 3. The topic with the best score wins.
const INTENTS: { id: string; words: string[]; phrases?: string[] }[] = [
  { id: 'about', words: ['introduce', 'summary', 'overview', 'background', 'profile', 'bio'], phrases: ['about rahul', 'who is rahul', 'who is he', 'who is she', 'who are they', 'tell me about rahul', 'tell me about him', 'tell me about her', 'tell me about them', 'about him', 'about her'] },
  { id: 'now', words: ['current', 'currently', 'now', 'today', 'job', 'role', 'position', 'employer', 'doing', 'synapx', 'company', 'working', 'day', 'occupation', 'profession'], phrases: ['work at', 'works at', 'working on', 'day job', 'does he do', 'does she do', 'does rahul do', 'do they do', 'do you do', 'for a living', 'where does he work', 'where does rahul work', 'what does he work'] },
  { id: 'xtract', words: ['xtract', 'extract', 'extraction', 'marketplace', 'outlook'] },
  { id: 'ai', words: ['ai', 'llm', 'llms', 'gpt', 'genai', 'agent', 'agents', 'ml', 'artificial', 'intelligence', 'models', 'openai', 'claude', 'mcp', 'prompt'], phrases: ['machine learning'] },
  { id: 'stack', words: ['stack', 'skills', 'skill', 'technologies', 'technology', 'tech', 'languages', 'frameworks', 'tools', 'proficient', 'expertise'] },
  { id: 'certs', words: ['certification', 'certifications', 'certified', 'certificate', 'certificates', 'cert', 'certs', 'badge', 'badges', 'credential', 'credentials'] },
  { id: 'experience', words: ['experience', 'internship', 'internships', 'intern', 'career', 'history', 'previous', 'past', 'worked', 'years', 'codetru', 'adiquity'] },
  { id: 'projects', words: ['project', 'projects', 'built', 'build', 'portfolio', 'side', 'made', 'created', 'apps', 'github', 'repos'] },
  { id: 'education', words: ['education', 'college', 'university', 'degree', 'nit', 'study', 'studied', 'btech', 'graduate', 'graduated', 'school', 'gpa', 'cgpa'] },
  { id: 'hire', words: ['hire', 'hiring', 'available', 'availability', 'opportunity', 'opportunities', 'freelance', 'recruit', 'recruiter', 'offer', 'collaborate', 'collaboration', 'interview', 'open'], phrases: ['open to work', 'looking for'] },
  { id: 'contact', words: ['contact', 'email', 'mail', 'reach', 'call', 'phone', 'linkedin', 'connect', 'touch', 'number'], phrases: ['get in touch', 'talk to'] },
  { id: 'location', words: ['where', 'based', 'location', 'located', 'live', 'lives', 'timezone', 'country', 'city', 'remote', 'relocate'] },
  { id: 'resume', words: ['resume', 'cv', 'résumé', 'pdf'] },
  { id: 'game', words: ['game', 'perihelion', 'play', 'shooter', 'gaming', 'spaceship'] },
  { id: 'site', words: ['website', 'site', 'threejs', 'three.js', 'warp', 'stars', 'asteroids', 'comet', 'hosting', 'hosted', 'chatbot'], phrases: ['this site', 'this website', 'built this', 'made this'] },
];

const SMALL_TALK: { test: (q: string, ws: string[]) => boolean; reply: () => BotReply }[] = [
  { test: (q, ws) => ws.length <= 4 && /^(hi|hey|hello|hiya|yo|sup|hola|namaste|good (morning|afternoon|evening))\b/.test(q), reply: () => ({ text: pick(["Hey! I'm Rahul's assistant. What would you like to know: work, projects, skills, or how to get in touch?", 'Hi there! Ask me anything about Rahul, from the AI work at Synapx to the game on this site.', 'Hello! What brings you here? Hiring, collaborating, or just exploring?']) }) },
  { test: q => /\b(thanks|thank you|thx|ty|cheers|appreciate)\b/.test(q), reply: () => ({ text: pick(['Anytime! Anything else you want to know?', 'Happy to help. Ask away if anything else comes up.', "You're welcome! If you'd like to reach Rahul directly, the contact form is the fastest way."]) }) },
  { test: q => /\b(bye|goodbye|see you|cya|later)\b/.test(q), reply: () => ({ text: pick(['Thanks for stopping by! Press G before you go, there\'s a game hidden here.', 'Bye! Hope to hear from you.']) }) },
  { test: q => /\b(how are you|how's it going|how are things|what's up|whats up)\b/.test(q), reply: () => ({ text: pick(["Running smoothly at warp speed, thanks! What can I tell you about Rahul?", "All systems green! What would you like to know?"]) }) },
  { test: q => /\b(who|what) are you\b|\bare you (an? )?(ai|bot|robot|real|human|chatgpt|gpt|person)\b|\byour name\b/.test(q), reply: () => ({ text: "I'm Rahul's portfolio assistant. I run right here in your browser and know Rahul's work, projects and skills. I can also take you around the site, open the résumé, or pass a message along." }) },
  { test: q => /\b(what can you do|help|how does this work|what do you know)\b/.test(q), reply: () => ({ text: "I can tell you about Rahul's current work, AI experience, projects, skills, certifications and education. I can check whether a specific technology is in the toolkit, move you around the site, open the résumé or LinkedIn, start the game, or write a message to Rahul for you. Just ask in your own words." }) },
  { test: q => /\b(salary|ctc|compensation|pay|package|expected|notice period)\b/.test(q), reply: () => ({ text: "That's one to discuss with Rahul directly. Drop a note through the contact form and Rahul will get back to you.", actions: act('go-contact') }) },
  { test: q => /\b(age|old are|married|girlfriend|boyfriend|wife|husband|religion|caste|family|kids)\b/.test(q), reply: () => ({ text: "I keep to the professional side of things. Happy to tell you about Rahul's work, projects or skills, though!" }) },
  { test: q => /\b(joke|funny|make me laugh)\b/.test(q), reply: () => ({ text: pick(["Why did the developer go broke? Because they used up all their cache. 🚀", 'There are 10 kinds of people: those who understand binary and those who don\'t.', "I'd tell you a UDP joke, but you might not get it."]) }) },
  { test: q => /\b(cool|awesome|amazing|great|nice|love|impressive|beautiful|wow|sick)\b/.test(q) && !/\?/.test(q), reply: () => ({ text: pick(["Thank you! Rahul built all of it, including the warp effect and the game. Press G to try the game.", "Glad you like it! Want to see the projects behind it?"]), actions: act('play') }) },
];

const FALLBACKS = [
  "I'm not sure about that one: I only know Rahul's professional side. Try asking about the work at Synapx, the AI projects, skills or certifications. Or I can pass your question to Rahul directly.",
  "Hmm, that's outside what I know. I can tell you about Rahul's experience, projects and skills, or help you send Rahul a message.",
  "I don't have an answer for that, sorry! Rahul can answer it directly, though. Want me to open the contact form?",
];

// ---------------------------------------------------------------------------
// The brain
// ---------------------------------------------------------------------------
export function respond(input: string, state: BrainState): BotReply {
  const q = norm(input);
  const ws = tokens(input);
  state.turns++;
  if (!q) return { text: 'Ask me anything about Rahul!' };

  // 1. Commands: the agent part
  const wantsNav = /\b(take me|go to|goto|show me|open|navigate|jump to|scroll to|bring me|let me see)\b/.test(q);
  if (/\b(play|launch|start|open|try)\b/.test(q) && /\b(game|perihelion)\b/.test(q)) return { text: 'Launching PERIHELION. Buckle up! 🚀', auto: 'play' };
  if (/\bcopy\b/.test(q) && /\b(email|mail|address)\b/.test(q)) return { text: `Copied ${PROFILE.email} to your clipboard.`, auto: 'copy-email' };
  if (/\b(open|show|see|download|get|send|share)\b/.test(q) && /\b(resume|cv|résumé)\b/.test(q)) return TOPICS.resume.reply(state);
  if (/\b(open|show|go to)\b/.test(q) && /\blinkedin\b/.test(q)) return { text: 'Opening LinkedIn in a new tab.', auto: 'linkedin' };
  if (/\b(open|show|go to)\b/.test(q) && /\bgithub\b/.test(q)) return { text: 'Opening GitHub in a new tab.', auto: 'github' };
  const msg = input.match(/\b(?:send|message|tell|ask)\s+(?:rahul|him|her|them)\b(?:\s+(?:a\s+)?message)?\s*(?:saying|that|:|to say|-)?\s*(.+)?/i);
  if (msg) {
    const body = (msg[1] ?? '').trim();
    return body.length > 3
      ? { text: "Done. I've put your message in the contact form. Add your name and email there and hit send.", auto: 'go-contact', prefill: body }
      : { text: 'Sure. What would you like to say? Start with "send Rahul a message saying…", or I can just open the form.', actions: act('go-contact') };
  }
  if (wantsNav) {
    const sec = ws.map(w => SECTIONS[w]).find(Boolean);
    if (sec) return { text: `Warping you to ${ACTION_LABEL[sec].replace(/^See |^Open the |^Go to the /, '')}…`, auto: sec };
  }

  // 2. Follow-ups that lean on the conversation so far
  const followUp = /^(more|tell me more|go on|continue|elaborate|details|more details|and|what else|anything else|keep going|expand)\b/.test(q) || /\btell me more\b|\bmore about (that|it|this)\b/.test(q);
  if (followUp && state.topic) {
    const t = TOPICS[state.topic];
    if (t?.more && state.depth === 0) { state.depth = 1; return t.more(state); }
    return { text: "That's most of what I know on that. Want to hear about something else, like projects, skills or certifications?" };
  }

  // 3. Small talk
  for (const s of SMALL_TALK) if (s.test(q, ws)) return s.reply();

  // 4. Specific project / company
  const proj = PROJECT_KEYS.find(p => p.keys.some(k => q.includes(k)));
  if (proj) {
    state.project = proj.title;
    if (/xtract/i.test(proj.title)) { state.topic = 'xtract'; state.depth = 0; return TOPICS.xtract.reply(state); }
    if (/perihelion/i.test(proj.title)) { state.topic = 'game'; state.depth = 0; return TOPICS.game.reply(state); }
    const p = FEATURED_PROJECTS.find(x => x.title === proj.title)!;
    state.topic = 'projects'; state.depth = 0;
    return { text: `${p.title}: ${p.description}\n\nBuilt with ${list(p.tags)}.`, actions: p.links.repo ? act('github', 'go-projects') : act('go-projects') };
  }
  const job = JOBS.find(j => ws.includes(j.company.toLowerCase().split(' ')[0]));
  if (job && job !== now) {
    state.company = job.company; state.topic = 'experience'; state.depth = 1;
    return { text: `At ${job.company} (${job.period}), Rahul was a ${job.role}:\n${bullets(job.description)}\n\nTech: ${list(job.technologies)}.`, actions: act('go-experience') };
  }

  // 5. "Does Rahul know X?"
  const skillQ = /\b(know|knows|use|uses|used|experience|familiar|work with|worked with|proficient|good at|skilled|can|does|do|any)\b/.test(q) || ws.length <= 3;
  const skill = findSkill(ws);
  const absent = NOT_LISTED.find(t => ws.includes(t));
  if (skillQ && skill) {
    const { jobs, projects } = whereUsed(skill.key);
    state.topic = 'stack'; state.depth = 0;
    const where = [...new Set(jobs)].length || projects.length
      ? ` It shows up in ${list([...[...new Set(jobs)].map(j => `the work at ${j}`), ...projects.slice(0, 2)])}.`
      : '';
    return { text: `${pick(['Yes!', 'Yep.', 'Definitely.'])} ${skill.skill} is part of Rahul's ${skill.group.toLowerCase()} toolkit.${where}`, actions: act('go-skills') };
  }
  if (skillQ && absent) {
    return { text: `${absent[0].toUpperCase() + absent.slice(1)} isn't on Rahul's list right now. The core stack is ${list(['React/TypeScript', 'Python', '.NET', 'Azure'])}, plus a lot of applied AI. Picking up new tools fast comes with the job, though. Ask Rahul directly if it matters for a role.`, actions: act('go-contact') };
  }

  // 6. Topic intents
  const scored = INTENTS.map(it => {
    let s = 0;
    for (const w of it.words) if (hasWord(ws, w)) s += 2;
    for (const ph of it.phrases ?? []) if (q.includes(ph)) s += 3;
    return { id: it.id, s };
  }).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
  // "experience" is usually a modifier ("AI experience", "React experience"): the specific topic wins
  if (scored[0]?.id === 'experience' && scored[1] && scored[1].s >= scored[0].s - 1) scored.shift();
  const best = scored[0]?.id ?? '', score = scored[0]?.s ?? 0;
  // "What did they use there?" style questions about the last thing discussed
  if (!best && state.company && /\b(there|that job|that role|they|he|she)\b/.test(q)) {
    const j = JOBS.find(x => x.company === state.company)!;
    return { text: `At ${j.company}: ${list(j.technologies)}.` };
  }
  if (score >= 2 && TOPICS[best]) {
    state.topic = best;
    state.depth = 0;
    return TOPICS[best].reply(state);
  }

  return { text: pick(FALLBACKS), actions: act('go-contact') };
}

export const newBrain = (): BrainState => ({ depth: 0, turns: 0 });
