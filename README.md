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

Asteroids are lit by the page: when a rock drifts near violet headings or accents, its edge picks up a violet rim light on the side facing the text (a fresnel rim, the usual technique for this in three.js), fading as it moves away. White text leaves rocks as they are. Stars are drawn at infinity, so a rock always covers them. In hyperspace, rocks whip past with the stars. The first rock comes out of the centre of deep space straight at you and sweeps just past the camera. Its sound is built to match: a deep, beating bass drone for its mass that grows with its size on screen, a crackle of grinding stone that swells as it tumbles, a low roar in the last few metres, and a heavy pass-by "whoomph" with the pitch falling away, all panned with the rock (browsers keep sound off until the visitor's first click or key press).

### ☄️ Comets

Once in a while (every few minutes) a comet streaks across the sky the way films show it: a white-hot head with an anamorphic flare and a long, straight, tapered tail fading through blue to violet, falling on a diagonal. Add `?comet` to the URL to see one right away.

### 🎮 PERIHELION: LAST LIGHT — a voiced space-pursuit game inside the portfolio

Hit **Play Game** (or press **G**, or open `/?play`): the page flies past the camera and the stars stretch into lightspeed. While the game loads you rush through deep space: dense star streaks and dust tear past, with faint nebula colour sweeping by at the edges of the frame and nothing blocking the view ahead. You drop out beside the Perihelion Relay. Coming back runs the trip in reverse.

**The story (original):** the Lattice Key opens every colony's shields and jump gates. Tonight the relay's own test pilot, **Dax Corren**, steals it and runs to sell it to Warlord **Kael Voss**. You're Nova, with your wingman **Juno Reyes** and **Commander Hale** on the radio. Three acts, each a pursuit, with a hyperspace jump between them (shown on a galaxy route): the drive spools up, you ride a swirling tunnel of light for a few seconds, then drop out at the next system.

1. **The traitor** (Perihelion Relay): the opening cutscene shows the theft. The relay's vault blows open, alarms flash red, and Dax breaks out of the bay in a stolen prototype with the key slung under his ship, firing back at the station as he streaks off into the asteroid field. Raiders drop in to escort him. Bring him down. With his last breath he fires the key off in a courier pod, and the film cuts to Voss waiting in the Cinder Expanse as it drops out of hyperspace beside him.
2. **The courier** (Cinder Expanse): a gunship tows the pod through a burning nebula and past a dreadnought whose guns open up as you go by. Destroy it, and watch Voss himself swoop in, snatch the key and jump.
3. **The trench** (Kepler Belt): run Voss down an old mining trench while he drops mines and two Black Talon aces join him. Finish him and bring the key home.

**How it plays:**
- **GTA V's jet controls and flight model.** W thrust, S brake, A/D rudder, and the arrow keys (standing in for GTA's numpad) pitch and roll; pushing forward dives, as in GTA (press I to invert). The handling follows the fields of GTA V's `handling.meta` flying data: thrust builds while you hold W and winds back to cruise when you let go, roll is quick and the rudder slow, a banked ship turns by itself, the wings level out when you centre the stick, and the ship slides a little in hard turns.
- **The mouse aims, like a shooter.** Moving the mouse turns the nose by an amount in proportion to how far you moved it, and only that far, so the ship goes where you point it and stops there (no drifting, no runaway banking). It slows down a little while the crosshair is on the target. `-` and `=` set the mouse speed (remembered).
- **A CS:GO-style crosshair** (four ticks and a centre dot) sits where your guns converge, at the target's range, so what's under it is what you hit. It turns red when you're on target, opens up while you fire, and flashes a hit marker when your shots land. Hold the button and the guns keep firing; they never overheat.
- **Lock-on missiles, as in GTA:** keep the target near the crosshair and a box tightens round him with a rising beep until it says LOCKED. A locked missile is fast enough to always catch him. Fired without a lock, it just flies straight.
- **A GTA-style follow camera** sits behind and above you and swings round after the ship with a lag, keeping the horizon level. V changes the distance; on a controller the right stick looks around.
- **The enemy is always ahead of you.** The target and his escorts fly a route with only gentle bends (never a sharp turn) and shoot back over their shoulders, so you never have to turn round. The route is invisible: there are no lanes or guide lights. Fly wherever you like, but the target runs through the thick of the asteroid field, so that's where the chase is.
- **Keep him in range:** he's faster than your cruise speed and slower than full throttle. Hold W to keep up and **boost** to close in; right on his tail he guns it, so you can't overtake him. The **range meter** shows how close you are; stay too far back for seven seconds and he escapes.
- **Asteroids break:** shoot any rock in the field and it bursts apart (pebbles take a couple of shots, boulders a burst), clearing your way. Ram one and it shatters too, but it hurts (more the bigger it is) and costs you speed.
- **Nothing recharges on its own.** Your shield and hull only come back from **power crystals**: twelve per act along the route, each named after one of the portfolio's skills. Blue tops up your shield, green repairs the hull, yellow refills boost and orange reloads two missiles. Some sit right on the racing line, others off to the side among the rocks, worth the detour when you're hurting. Boost refills only slowly on its own. Play badly and you run out.
- **GTA-style minimap** (bottom left): it turns with you, shows the asteroid belt, rocks, crystals, enemies and a purple GPS line along the route to the target (a pulsing star), with hull (green), shield (blue) and boost (yellow) bars underneath. **M** opens the full map, with a legend.
- **Every control is labelled** on screen next to what it does (guns, missiles, boost, thrust and brake, target, camera, map, mouse speed).
- **Voiced cutscenes and radio:** every line is spoken. Characters tell you what just happened and what to do next. Cutscene lines play clean; in flight they come through a cockpit radio filter with a squelch click. Each character has a **talking hologram portrait** whose mouth moves with their voice.
- **Hangar:** pick the Striker (interceptor), Challenger (heavy fighter) or Phantom (fastest boost) from the title screen.
- Visible damage (smoke, fire, sparks, death spirals), checkpoints at each act, Cadet/Pilot/Ace difficulty, rank and a local leaderboard.

| | Desktop (GTA V layout) | Gamepad (GTA V layout) | Touch |
|---|---|---|---|
| Aim | Mouse after clicking the game (`-` / `=` speed) | | |
| Pitch and roll | Arrows / numpad 8-5-4-6 | Left stick | Left thumb drag |
| Thrust / brake | W / S | RT / LT | (automatic) |
| Rudder | A / D | LB / RB | |
| Boost | Shift | X | BOOST |
| Guns (hold) | Click or Space | A | FIRE |
| Missile (lock first) | Right-click or E | B | MSL |
| Next target | T or middle-click | Y | TGT |
| Camera distance / look around | V | D-pad right / right stick | |
| Invert pitch | I | | |
| Skip a cutscene | Space or click | | Tap |
| Map / pause | M / Esc (Esc also releases the mouse) | Back / Start | buttons |

**Assets:**
- Starfighters from Quaternius' *Ultimate Spaceships* pack and sound effects from Kenney's *Sci-fi Sounds* and *Impact Sounds*, all **CC0** (public domain). Models in `public/models` (OBJ + 1024px textures), sounds in `public/sounds` (AAC).
- **High-detail starfighters (optional):** `scripts/ship-models.mjs` installs detailed CC-BY 4.0 models from Sketchfab (original designs, credited on the title screen and in `public/models/hd/CREDITS.txt`), slimmed down for the web. Sketchfab only lets signed-in users download, so it needs your own free account's API token: put `SKETCHFAB_TOKEN=...` in `.env.local` (git ignores it) and run `node scripts/ship-models.mjs`. Any ship without one keeps its Quaternius model.
- **Voices:** every line is performed with [Chatterbox](https://github.com/resemble-ai/chatterbox) (Resemble AI, MIT licence, run locally, free) with its emotion setting turned up for urgent and dramatic lines, in voices first recorded with [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0) and cloned from those. Each line was transcribed back to check it says what the script says. The 44 lines are in `public/voice` (AAC, about 1 MB); credits in `public/voice/CREDITS.txt`. To change a line, edit `components/game/engine/story.ts` and regenerate that file the same way. A line without a recording still shows as a subtitle.
- The ISS (the relay) and Voyager are from [NASA's 3D Resources](https://science.nasa.gov/3d-resources/) (free to use; NASA doesn't endorse this project). They're Draco-compressed glTF in `public/models/nasa`, decoded with the Draco decoder in `public/draco`.
- The asteroid smash uses *Rock Breaking* by the Blender Foundation and booms from *Boom Pack 1* by dklon, both [CC-BY 3.0](https://creativecommons.org/licenses/by/3.0/) from OpenGameArt; attribution is in `public/sounds/CREDITS.txt`.
- The character portraits, dreadnought, planet, nebula, rocks and effects are drawn in code. Everything loads only when someone opens the game.

**Under the hood:** own Three.js renderer with an HDR pipeline (bloom, lens flare, motion blur, colour grade, ACES); shaders compile in parallel while the page is in hyperspace; endless procedural pursuit routes (smooth heading and climb waves, with straight stretches for set pieces) with an asteroid field that recycles around you as you fly; voice-overs through a Web Audio radio chain with an analyser driving the lip sync; per-frame HUD (radar, brackets, lead pip) drawn on a 2D canvas so React only re-renders a few times a second; dynamic resolution on slow GPUs.

Code: `components/game/engine/Game.ts` (engine, pursuits, cutscenes, locations), `chase.ts` (pursuit routes), `voice.ts` (voice-over playback), `story.ts` (script, cast, voices), `ships.ts` (models + flyable ships), `props.ts` (NASA spacecraft), `fx.ts` (particles, bolts, engine trails), `hyperspace.ts` (the tunnel between star systems), `GameOverlay.tsx` (HUD, cutscene letterbox, hangar, galaxy route), `Portrait.tsx` (hologram portraits).

### ⚡ Hyperspace navigation

Clicking a nav link jumps to hyperspace using the stars that are actually on screen. The camera really flies forward through the 3D starfield, and each star is drawn as a motion-blurred segment between where it is and where it was a moment ago (stars near the centre stay short, edge stars smear), blue-shifted ahead and trailing violet. The drive spools up exponentially, breaks through with a pressure ring and a thump, and lands on the section. Every jump covers a whole number of wrap lengths, so when you arrive every star is back exactly where it was.

### 💬 Contact form (free, no backend)

A real form with validation, a spam honeypot and a success state. Easter egg: sending a message launches a little rocket off the Send button, trailing flame and smoke, which bursts into stars as the message "reaches orbit"; the success card then shows it circling a tiny planet (skipped for visitors who prefer reduced motion). It posts to **Netlify Forms** (free, unlimited submissions on the free plan). If sending fails, the visitor's message is kept and they get a one-click email fallback. On any other host, set `VITE_WEB3FORMS_KEY` (free key from web3forms.com) to deliver through Web3Forms instead.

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
  LaunchFx.tsx           the rocket launch when a message is sent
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
