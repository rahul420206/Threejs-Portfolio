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

Click an asteroid (anywhere on the page, even over the text) to shatter it into tumbling fragments with a dust cloud and an impact flash. In hyperspace, rocks whip past with the stars. The first rock comes straight out of the centre of deep space at you.

### ☄️ Comets

Every so often a comet drifts across the sky, modelled on real ones: a coma with the green tint of C2, a blue ion tail that points straight away from the Sun, and a curved, yellowish dust tail that lags behind along the orbit.

### 🎮 PERIHELION — a space combat game inside the portfolio

Hit **Play Game** (or press **G**, or open `/?play`): the page flies past the camera, the starfield jumps to hyperspace while the game builds out of sight, and you drop out of warp beside your ship.

- **Choose your route, never pause** — after every sector, 2–3 **jump gates** fly at you. Each shows where it leads (Assault, Asteroid Storm, Mine Nebula, ☠ Elite Hunt, Salvage Run) and the upgrade it carries; steer through one to take both. The HUD mirrors the gates so you can read them early. (Design references: Hades' reward-preview doors, Star Fox 64's branching routes, FTL's route map.)
- **Upgrades mid-flight** — 14 upgrades (spread cannons, phase bolts, wingman drones, shield capacitors, nanite repair, tractor field…) with rarity tiers and levels. Besides the gates, elites and the Dreadnought drop **upgrade cores** that apply the moment you fly into them (Risk of Rain-style), with a toast instead of a menu
- **Enemies** — drone formations, kamikazes, gunships, chain-reacting **mine fields** and **Lancer** snipers with telegraphed beams. Every fourth sector a **Dreadnought** warps in; at half health it enrages and fires rotating plasma spirals
- **Loot** — kills drop score shards that fly to you, plus repair, overdrive, missile and nova pickups
- **NOVA** — a meter charged by kills; release it to wipe the screen
- **Juice** — aim assist, hit markers, combo multiplier up to x8, kill-streak callouts, hit-stop, screen shake, a sector name and colour grade per sector
- **Skill crystals** carry the real skills from `constants.ts` — fly through them to recover them
- **Difficulty** (Cadet / Pilot / Ace), an end-of-run **rank** (S–D), run stats and a local **top-5 leaderboard**
- **Controls** for mouse/keyboard, **gamepad** and touch screens

| | Desktop | Gamepad | Touch |
|---|---|---|---|
| Fly & aim | Mouse (or WASD / arrows) | Left stick | Drag |
| Fire | Hold click (or X) | RT | Automatic |
| Missiles | E or right-click | B / LB | MISSILE |
| NOVA | Q | Y | NOVA |
| Barrel roll | Space | A | ROLL |
| Boost | Shift | RB | BOOST |
| Pause | Esc or P | Start | Pause button |

**Under the hood:** everything is generated in code at load time — no model, texture or audio files — so the whole game is a ~53 kB (gzipped) lazy-loaded chunk that normal visitors never download.

- **Seamless launch:** the engine builds in small steps between frames and compiles every shader in parallel (`compileAsync`) while the page is in hyperspace, so the jump never stutters; the game is revealed already in warp.
- **Rendering:** its own Three.js renderer with an HDR pipeline (MSAA → bloom → a final pass with lens flare, radial blur, chromatic fringing, colour grade, ACES tone mapping and film grain). The portfolio's background canvas sleeps while the game runs.
- **World:** the nebula is a shader baked once into a cube map (also used for reflections); the planet, its atmosphere and rings — including the shadows they cast on each other — are fragment shaders; rocks are noise-displaced cube-spheres with generated normal maps.
- **Performance:** instanced meshes and pooled effects, a 7,000-particle ring buffer, and dynamic resolution that drops the pixel ratio if the frame rate falls below ~48 fps.
- **Audio:** sound effects, engine hum and a small generative soundtrack, all synthesized with the Web Audio API.
- **React:** the engine keeps its own state and exposes a tiny store; only the HUD subscribes to it, so the page never re-renders during play.

Code lives in `components/game/` (`engine/` is the game, `GameOverlay.tsx` the HUD, `engine/upgrades.ts` the upgrades, routes, difficulty, sectors and leaderboard). The previous asteroid-clicker game mode is archived, unused, in `components/game/legacy/`.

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
