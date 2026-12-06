# 🚀 Creative 3D Portfolio

A high-performance, immersive personal portfolio website built with React and Three.js.  
This project features an interactive deep-space 3D environment, warp-speed transitions, and procedurally generated asteroids — all wrapped in a futuristic glassmorphism UI.

🔗 **Live Demo:** https://rahul-nitap-portfolio.netlify.app/

---

## ✨ Features

### 🌌 Immersive 3D Background

A procedurally generated starfield of 5,000+ particles built using Three.js.

### 🪨 Procedural Asteroids

The background uses the same rock generator as the game (`components/game/engine/rock.ts`): a noise-displaced cube-sphere with craters, squashed and stretched per rock, plus generated albedo and normal maps for cracks and grit. Every rock gets a fresh random seed, so no two are the same shape. They're lit like space: one hard grazing key light, a violet rim and almost no fill.

### 🎯 Interactive Physics

Click an asteroid (anywhere on the page, even over the text) to shatter it into tumbling fragments with a dust cloud, an impact flash and a recorded explosion. In hyperspace, rocks whip past with the stars. The first rock comes straight out of the centre of deep space at you.

### ☄️ Comets

Once in a while (every few minutes) a comet streaks across the sky the way films show it: a white-hot head with an anamorphic flare and a long, straight, tapered tail fading through blue to violet, falling on a diagonal. Add `?comet` to the URL to see one right away.

### 🎮 PERIHELION: LAST LIGHT — a free-flight space combat game inside the portfolio

Hit **Play Game** (or press **G**, or open `/?play`): the page flies past the camera, the starfield jumps to hyperspace while the game loads, and you drop out of warp beside the Perihelion Relay.

**The story (original):** the Relay is the only link between the outer colonies and the rest of humanity, and Warlord Kael Voss of the Obsidian Armada wants it dark. You're Nova, the last pilot on station, with your wingman Juno and Commander Hale on the radio. Five acts, each with a clear objective:

1. **Scramble:** dogfight raiders at the sensor buoys.
2. **Hold the line:** stop three escorted bombers before their torpedoes hit the relay (you can shoot torpedoes down).
3. **Dread Sovereign:** a dreadnought drops out of hyperspace. Destroy its shield generators under flak while its hangar launches fighters. Voss jams your radar.
4. **The chase:** Voss flees into the asteroid belt, dropping mines. Stay on his tail; at half health he turns to fight with two Black Talon aces.
5. **Last light:** the dreadnought tries to ram the relay. Blow both reactor cores before the timer runs out, then finish Voss in a duel.

**How it plays**
- **Free flight anywhere** in a 3D combat zone (station, asteroid belt, dreadnought, planet), not a fixed path. Arcade flight model: slower is tighter, boost trades turning for speed, a little drift in hard turns.
- **No hold-to-win:** lasers overheat (fire in bursts), enemies evade, break off and come back for attack runs, aces pop flares against your missiles, and enemy missiles force you to use your own flares or break hard.
- **Lock-on missiles**, a **lead pip** that shows where to aim, target cycling, a **radar** (with up/down contacts), off-screen markers, and a **full map** (M).
- **Visible damage:** ships smoke, catch fire, char and spark as they take hits (yours too); fighters go down in a spinning death spiral before they explode; the dreadnought breaks apart in a chain of explosions.
- **Repairs:** fly slowly near the relay and its drones patch your hull and reload missiles.
- **Checkpoints** at each act (Continue from the title screen), Cadet/Pilot/Ace difficulty, rank, a local leaderboard, and 12 optional skill crystals hidden around the zone.
- **Controls:** mouse/keyboard, gamepad and touch (virtual stick + buttons).

| | Desktop | Gamepad | Touch |
|---|---|---|---|
| Steer | Mouse (virtual stick) or arrows | Left stick | Left thumb drag |
| Lasers | Hold click | RT | FIRE |
| Missile (lock first) | Right-click or E | A | MSL |
| Throttle | W / S | Right stick | auto |
| Roll | A / D | LB / RB | |
| Boost | Shift | LT | BOOST |
| Flares | F | B | FLARE |
| Evasive roll | Space | Y | |
| Next target | T or middle-click | X | TGT |
| Map / pause | M / Esc | Back / Start | buttons |

**Assets:** starfighters from Quaternius' *Ultimate Spaceships* pack and sound effects from Kenney's *Sci-fi Sounds*, both **CC0** (public domain, free for commercial use). Models are in `public/models` (OBJ + 1024px textures), sounds in `public/sounds` (AAC). The station, dreadnought, planet, nebula, rocks and effects are generated in code. Everything loads only when someone opens the game.

**Under the hood:** own Three.js renderer with an HDR pipeline (bloom, lens flare, motion blur, colour grade, ACES); shaders compile in parallel while the page is in hyperspace; steering-behaviour AI (pursuit with lead, break-offs, jinking, obstacle avoidance); per-frame HUD (radar, brackets, lead pip) drawn on a 2D canvas so React only re-renders a few times a second; dynamic resolution on slow GPUs.

Code: `components/game/engine/Game.ts` (engine), `ships.ts` (model loading), `station.ts`, `story.ts` (script and dialogue), `GameOverlay.tsx` (HUD).

### ⚡ Hyperspace navigation

Clicking a nav link jumps to hyperspace using the stars that are actually on screen. The camera really flies forward through the 3D starfield, and each star is drawn as a motion-blurred segment between where it is and where it was a moment ago (stars near the centre stay short, edge stars smear), blue-shifted ahead and trailing violet. The drive spools up exponentially, breaks through with a pressure ring and a thump, and lands on the section. Every jump covers a whole number of wrap lengths, so when you arrive every star is back exactly where it was.

### 💬 Contact form (free, no backend)

A real form with validation, a spam honeypot and a success state. It posts to **Netlify Forms** (free, unlimited submissions on the free plan). If sending fails, the visitor's message is kept and they get a one-click email fallback. On any other host, set `VITE_WEB3FORMS_KEY` (free key from web3forms.com) to deliver through Web3Forms instead.

**One-time setup on Netlify:** Project → Forms → **Enable form detection**, then redeploy. Under Forms → Form notifications, add an email notification so messages land in your inbox. The static copy Netlify scans is `public/__forms.html`; keep its field names in sync with `components/Contact.tsx`.

### 💬 Chatbot that works without paid AI

A chat window in the corner (**Chat with me**, or **⌘K / Ctrl K**) replaces the old Azure chatbot. There are no canned question buttons: visitors type whatever they like.

- **Built-in brain (default, free, offline):** `components/chat/brain.ts` understands free-form questions about Rahul, typos and paraphrases included. It keeps conversational context ("tell me more", "what did they use there?") and checks specific technologies against the profile ("does Rahul know React?"). It can also act on the page: warp to a section, open the résumé or LinkedIn, copy the email, start the game, or write a message into the contact form ("send Rahul a message saying…"). Everything comes from `profile.ts`.
- **Real AI (optional, still free):** `netlify/functions/chat.mts` sends the conversation to an LLM, grounded only in `profile.ts`. It switches on when you set these Netlify environment variables. If the AI is unavailable or out of quota, the built-in brain answers instead.

| Variable | Value |
|---|---|
| `LLM_API_KEY` | A free API key, e.g. from console.groq.com (no card needed) |
| `LLM_BASE_URL` | Optional. Any OpenAI-compatible endpoint; default `https://api.groq.com/openai/v1` |
| `LLM_MODEL` | Optional. Default `openai/gpt-oss-20b`; check the provider's current model list |

### 📱 Responsive Design

Tailwind CSS powers a modern and mobile-friendly layout.

### 🎞 Smooth Animations

Framer Motion brings sections and elements to life with subtle scroll-based animations.

---

## 🛠️ Tech Stack

- **Framework:** React (Vite)
- **Language:** TypeScript
- **3D Engine:** Three.js
- **Renderer:** React Three Fiber & Drei
- **Styling:** Tailwind CSS
- **Animations:** Framer Motion
- **Icons:** Lucide React

---

## 📂 Project Structure

```
profile.ts               all the facts the site states (experience, skills, projects, certifications)
constants.ts             adds UI-only bits (icons) on top of profile.ts
components/
  game/                  PERIHELION (GameContext, GameOverlay HUD, GameToggle, engine/)
  Background3D.tsx       starfield, hyperspace and asteroids
  WarpContext.tsx        the warp drive shared by nav, game launch and landing
  Assistant.tsx          chatbot window (chat/brain.ts is its offline brain)
  Contact.tsx            contact form
  Navbar / Hero / Skills / Experience / Projects
netlify/functions/chat.mts optional AI replies for the chatbot (/api/chat)
public/__forms.html      static form skeleton for Netlify Forms detection
App.tsx
```

`backend/` is the old Azure chatbot server. Nothing uses it any more, so you can delete it.

---

## 🔧 How It Works

### ⭐ Starfield

- 5,000 stars in a shell around the camera, with realistic colour temperatures and brightness
- Idle: slow drift plus pointer parallax
- Warp: the view-space depth of every star is offset by the distance travelled (wrapping), and each star is drawn as a streak from its previous to its current projected position. Speed follows an exponential spool-up, then a cubic glide that stops exactly on a whole wrap, so the sky after a jump matches the sky before it

### 🪨 Procedural Asteroid System

`makeRockGeometry(seed)` in `components/game/engine/rock.ts`: a subdivided cube pushed out to a sphere (no texture pinching at poles), two octaves of fractal noise, craters with rims, per-axis squash and stretch, and welded normals across UV seams. Each background rock gets a brand-new seed and is disposed when it leaves.

---

## 💻 Run Locally

### Prerequisites

- Node.js 16+
- npm or yarn

### Steps

git clone https://github.com/your-username/your-repo-name.git
cd your-repo-name
npm install
npm run dev

Visit in browser: http://localhost:3000

On the plain dev server, the chatbot uses its built-in brain, and the contact form explains that messages are only delivered on the deployed site. To test the AI function and Netlify Forms locally, use `npx netlify dev`.

---

## 🎨 Customization

- Update personal details, experience, projects and certifications: `profile.ts` (the page, the assistant and the AI function all read it)
- Starfield, warp feel, asteroids and comets: `components/Background3D.tsx` (`VMAX`, `ACC_A`/`ACC_B`, `SHUTTER`, `SUN_DIR`)

---

## 🚀 Deployment

Everything here runs on Netlify's **free plan**: static hosting, Forms (free, unlimited submissions) and the optional function. One deployment is all you need.

Build for production with `npm run build` (output in `dist/`), or connect the GitHub repo for auto-deploy.

Free-plan tip: Netlify's free plan has 300 credits a month, and each production deploy costs 15. Batch your changes, and use deploy previews (free) while you experiment.

---

## 📄 License

Distributed under the MIT License.

---

Built with ❤️ by Rahul Matta
