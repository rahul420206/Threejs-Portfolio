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

Click an asteroid (anywhere on the page, even over the text) to shatter it into tumbling fragments with a dust cloud and an impact flash. The sound is a film-style smash: a real recording of rock breaking apart, layered with a deep cinematic boom and a low sub rumble, through a soft reverb so it rings out instead of cutting off. To use your own sound instead (for example one you downloaded from Pixabay), save it as `public/sounds/asteroid-break.mp3`.

Asteroids are lit by the page: when a rock drifts near violet headings or accents, its edge picks up a violet rim light on the side facing the text (a fresnel rim, the usual technique for this in three.js), fading as it moves away. White text leaves rocks as they are. Stars are drawn at infinity, so a rock always covers them. In hyperspace, rocks whip past with the stars. The first rock comes straight out of the centre of deep space at you.

### ☄️ Comets

Once in a while (every few minutes) a comet streaks across the sky the way films show it: a white-hot head with an anamorphic flare and a long, straight, tapered tail fading through blue to violet, falling on a diagonal. Add `?comet` to the URL to see one right away.

### 🎮 PERIHELION: LAST LIGHT — a free-flight space combat game inside the portfolio

Hit **Play Game** (or press **G**, or open `/?play`): the page flies past the camera and the stars stretch into lightspeed. While the game loads you rush through deep space: dense star streaks and dust tear past, with faint nebula colour sweeping by at the edges of the frame and nothing blocking the view ahead. You drop out beside the Perihelion Relay. Coming back runs the trip in reverse.

**The story (original):** the Relay is the only link between the outer colonies and the rest of humanity, and Warlord Kael Voss of the Obsidian Armada wants it dark. You're Nova, the last pilot on station, with your wingman Juno and Commander Hale on the radio. Short, skippable **cutscenes** (letterboxed, with dialogue) introduce each act, and you **hyperspace-jump between three places**, shown on a galaxy route: the **Perihelion Relay**, the burning **Cinder Expanse** nebula and the **Kepler Belt** asteroid field. Five acts:

1. **Scramble** (Relay): chase down raiders fleeing to the sensor buoys.
2. **Hold the line** (Relay): stop three escorted bombers before their torpedoes hit the relay (you can shoot torpedoes down).
3. **Dread Sovereign** (Cinder Expanse): jump to the Armada's staging area. Destroy the dreadnought's shield generators under flak while its hangar launches fighters. Voss jams your radar, then bails out and jumps away.
4. **The chase** (Kepler Belt): a straight trench run down a rock canyon (the Death Star trench / Star Fox / Rogue Squadron idea, not circling round). Forward speed is automatic; you slide across the lane to line up on Voss and weave round rocks and the mines he drops. Hitting a rock slows you and he pulls away; **boost** to close the gap, and if he gets too far ahead for too long he escapes. Wear him down and two Black Talon aces join him; break him and he jumps for the relay.
5. **Last light** (Relay): the dreadnought jumps in to ram the relay. Blow both reactor cores before the timer runs out, then finish Voss in a duel.

**How it plays**
- **Free flight anywhere** in a 3D combat zone (station, asteroid belt, dreadnought, planet), not a fixed path. Arcade flight model: slower is tighter, boost trades turning for speed, a little drift in hard turns.
- **Mouse aim** (as in War Thunder's arcade mode and many modern space shooters): click the game to capture the mouse, then just look where you want to go. The ship turns and banks to follow the centre crosshair, the horizon stays level, and the guns converge on what you're looking at. Esc releases the mouse and pauses. Without capture, the mouse still works as a virtual stick, and gamepad and touch are unchanged.
- **Engine trails** on every ship: ion trails in each side's colour (cyan for you, green for Juno, orange for raiders, magenta for Voss), so you can follow a fight at a glance.
- **Real spacecraft:** the Perihelion Relay is NASA's model of the International Space Station, with a Space Shuttle and the Hubble Space Telescope parked nearby and an old Voyager probe drifting at the mouth of the Kepler Belt trench.
- **You do the chasing:** most enemies break away from you on curving paths and jink when you're on their tail; only one at a time (two on Ace) gets to come after you, and it gives up if it sits behind you too long. Your ship out-turns them.
- **Camera that helps:** the chase cam leans toward nearby targets, and holding **C** (or toggling **V**) switches to a target view that keeps both your ship and the enemy in frame.
- **No hold-to-win:** lasers overheat (fire in bursts), aces pop flares against your missiles, and enemy missiles force you to use your own flares or break hard.
- **Hangar:** at the relay, when it's quiet, press **H** to swap between the Striker (interceptor), the Challenger (heavy fighter) and the Phantom (strike craft). Also on the title screen.
- **Lock-on missiles**, a **lead pip** that shows where to aim, target cycling, a **radar** (with up/down contacts), off-screen markers, and a **full map** (M).
- **Visible damage:** ships smoke, catch fire, char and spark as they take hits (yours too); fighters go down in a spinning death spiral before they explode; the dreadnought breaks apart in a chain of explosions.
- **Repairs:** fly slowly near the relay and its drones patch your hull and reload missiles.
- **Combat zone:** each place is a bounded arena (the planet is a distant backdrop); fly past the edge and the autopilot swings you back in a smooth arc.
- **Checkpoints** at each act (Continue from the title screen), Cadet/Pilot/Ace difficulty, rank, a local leaderboard, and 12 optional skill crystals hidden around the zone.
- **Controls:** mouse/keyboard, gamepad and touch (virtual stick + buttons).

| | Desktop | Gamepad | Touch |
|---|---|---|---|
| Steer | Mouse aim after clicking the game (or virtual stick / arrows) | Left stick | Left thumb drag |
| Lasers | Hold click | RT | FIRE |
| Missile (lock first) | Right-click or E | A | MSL |
| Throttle | W / S | Right stick | auto |
| Roll | A / D | LB / RB | |
| Boost | Shift | LT | BOOST |
| Flares | F | B | FLARE |
| Evasive roll | Space | Y | |
| Next target | T or middle-click | X | TGT |
| Target view | Hold C (V toggles) | R3 | VIEW |
| Hangar (at the relay) | H | | prompt |
| Map / pause | M / Esc (Esc also releases the mouse) | Back / Start | buttons |

**Assets:**
- Starfighters from Quaternius' *Ultimate Spaceships* pack and sound effects from Kenney's *Sci-fi Sounds* and *Impact Sounds*, all **CC0** (public domain). Models in `public/models` (OBJ + 1024px textures), sounds in `public/sounds` (AAC).
- The ISS, Space Shuttle, Hubble and Voyager are from [NASA's 3D Resources](https://science.nasa.gov/3d-resources/) (free to use; NASA doesn't endorse this project). They're Draco-compressed glTF in `public/models/nasa`, decoded with the Draco decoder in `public/draco`.
- The asteroid smash uses *Rock Breaking* by the Blender Foundation and booms from *Boom Pack 1* by dklon, both [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) from OpenGameArt; attribution is in `public/sounds/CREDITS.txt`.
- The dreadnought, planet, nebula, rocks and effects are generated in code. Everything loads only when someone opens the game.

**Under the hood:** own Three.js renderer with an HDR pipeline (bloom, lens flare, motion blur, colour grade, ACES); shaders compile in parallel while the page is in hyperspace; steering-behaviour AI (pursuit with lead, break-offs, jinking, obstacle avoidance); per-frame HUD (radar, brackets, lead pip) drawn on a 2D canvas so React only re-renders a few times a second; dynamic resolution on slow GPUs.

Code: `components/game/engine/Game.ts` (engine, AI, mouse aim, the trench run, cutscenes, locations), `ships.ts` (models + flyable ships), `props.ts` (NASA spacecraft), `station.ts`, `story.ts` (script, dialogue, locations), `fx.ts` (particles, bolts, engine trails), `GameOverlay.tsx` (HUD, cutscene letterbox, hangar, galaxy route).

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
