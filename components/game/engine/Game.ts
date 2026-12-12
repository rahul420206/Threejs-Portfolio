import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Assets, BossModel, buildBoss, buildCrystal, buildMine, buildMissile, createAssets, glowSprite } from './models';
import { Environment } from './environment';
import { HYPER_LAYER, Hyperspace } from './hyperspace';
import { Bolts, Debris, Flashes, Particles, RGB, Ribbon, Shockwaves } from './fx';
import { Props, loadProps } from './props';
import { ChasePath, Frame, newFrame } from './chase';
import { voice } from './voice';
import { ClampShader, FinalShader, shieldFrag, shieldVert } from './shaders';
import { makePowerLabel } from './textures';
import { MapBlip, Phase, Snapshot, Speaker, Store } from './store';
import { Soundtrack, gsfx } from './audio';
import { music as score } from './music';
import { PLAYER_SHIPS, ShipInstance, ShipKind, ShipLibrary, ShipMods, ShipTemplate, disposeLibrary, driveEngines, loadShips, playerShip, spawnShip } from './ships';
import { Showroom } from './showroom';
import { startRun } from '../leaderboardClient';
import { Station, buildStation } from './station';
import { ACTS, ACT_LOCATION, LIEUTENANTS, LINES, LOCATION_INFO, LocationId } from './story';
import { Portal } from './portal';
import { Wreck, WreckPiece, disposeWreck, makeWreck, updateWreck } from './wreck';
import { DIFFICULTY, Difficulty, loadBoard, submitScore } from './upgrades';

// =============================================================================
// PERIHELION: LAST LIGHT — free-flight space combat.
// Fly anywhere in a 3D combat zone around the Perihelion Relay. Five story acts: raiders, a bomber
// raid on the relay, a dreadnought with shield generators and flak, a chase through the asteroid
// belt after the villain, and a race to blow the reactor before the dreadnought rams the relay.
// Inspirations: Star Wars: Squadrons (laser heat, capital-ship subsystems), Star Fox 64's all-range
// mode and rival taunts, Ace Combat (lock-on missiles, flares, radio chatter), Everspace (visible
// damage, free flight), and the asteroid-field chase from The Empire Strikes Back.
// =============================================================================

export interface GameOptions { skills: string[]; popupLayer: HTMLElement; overlay: HTMLCanvasElement }

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;
const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const isLowEnd = () => matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;

const FIRE: RGB[] = [[9, 5, 1.6], [7, 2.6, 0.6], [10, 8, 5]];
const SPARKS: RGB[] = [[8, 5, 2], [8, 7, 6]];
const SMOKE: RGB[] = [[0.16, 0.15, 0.15], [0.1, 0.1, 0.1], [0.24, 0.21, 0.19]];
const PLASMA: RGB[] = [[1.0, 4.5, 8], [3, 6, 9], [0.6, 2, 6]];
const CRYSTAL_FX: RGB[] = [[3.4, 1.0, 7], [0.6, 3.2, 5], [5, 3.5, 8]];

const BOLT_SPEED = 690;
const ARENA = 3000;
// Three places, far apart in one big world; you hyperspace-jump between them
const LOC_CENTER: Record<LocationId, THREE.Vector3> = {
  relay: new THREE.Vector3(0, 0, 0),
  cinder: new THREE.Vector3(30000, 0, 0),
  belt: new THREE.Vector3(-30000, 0, 0),
};
const LOC_GRADE: Record<LocationId, [number, number, number]> = { relay: [1, 1, 1], cinder: [1.2, 0.86, 0.76], belt: [0.86, 1.0, 1.16] };
const STATION_POS = new THREE.Vector3(0, 0, 0);
const BUOYS = new THREE.Vector3(1150, 120, -950);
const BELT_C = LOC_CENTER.belt.clone().add(new THREE.Vector3(0, -60, 0));
const CINDER_DREAD = LOC_CENTER.cinder.clone().add(new THREE.Vector3(0, 140, -1300));
// Each act is a chase. The target flies a route that only bends gently (never a sharp turn), through
// the thick of an asteroid field. The route is invisible (no lane, no guide lights): you fly freely,
// and if you wander off he simply gets away.
const RAIL_ORIGIN = LOC_CENTER.belt.clone().add(new THREE.Vector3(0, 0, -2500));
// Trench walls are mostly left and right, with the odd rock above and below
const wallAngle = () => (Math.random() < 0.5 ? 0 : Math.PI) + (Math.random() - 0.5) * (Math.random() < 0.8 ? 1.3 : 2.6);
const FIELD_LEN = 3400; // length of asteroid field kept built around you along the route (it recycles)
interface ChaseAct { start: THREE.Vector3; yaw: number; seed: number; calm?: [number, number][]; walls: 'field' | 'canyon'; rocks: number; haze: [number, number, number]; gap: [number, number]; pace: number; lost: string }
const CHASE: ChaseAct[] = [
  { start: new THREE.Vector3(0, 20, 420), yaw: 0, seed: 11, walls: 'field', rocks: 70, haze: [0.006, 0.008, 0.02], gap: [230, 340], pace: 182, lost: 'Dax Corren escaped with the Lattice Key.' },
  { start: LOC_CENTER.cinder.clone().add(new THREE.Vector3(0, 60, -4000)), yaw: 0.3, seed: 23, calm: [[5600, 9800]], walls: 'field', rocks: 46, haze: [0.03, 0.012, 0.008], gap: [290, 420], pace: 186, lost: 'The gunship got the key to Voss.' },
  { start: RAIL_ORIGIN.clone(), yaw: 0, seed: 37, walls: 'canyon', rocks: 95, haze: [0.006, 0.008, 0.02], gap: [190, 290], pace: 190, lost: 'Voss escaped down the trench with the key.' },
  // Act IV: the race down the trench to the jump gate
  { start: RAIL_ORIGIN.clone().add(new THREE.Vector3(2600, 0, 1800)), yaw: -0.4, seed: 53, walls: 'canyon', rocks: 140, haze: [0.006, 0.01, 0.024], gap: [150, 250], pace: 0, lost: 'Voss reached the gate first. The key is his.' },
];
// Act IV's race: rings to fly through (each gives a burst of speed), and the finish line at the gate
const RACE_LEN = 11500;
const GATE_HP = 28; // about two or three seconds of steady fire once you're in range (a locked missile does 20)
// Mouse aim: radians of turn per pixel of mouse movement at sensitivity 5 (of 10), and the fastest
// the mouse can turn the ship (rad/s)
const MOUSE_RAD_PER_PX = 0.0009;
const MOUSE_YAW_RATE = 1.35, MOUSE_PITCH_RATE = 1.6;
const SENS_KEY = 'rm-perihelion-mouse';
// Boost energy: drains while boosting, refills only slowly (boost crystals top it up)
const BOOST_DRAIN = 0.26, BOOST_REGEN = 0.045;
const START_MISSILES = 4, MAX_MISSILES = 6;
const FLARE_RECHARGE = 12, MISSILE_RECHARGE = 15; // seconds for one more
const MISSILE_DMG = 20; // a locked missile takes a good bite out of the target (Dax has about 300)
// Shots a field rock takes to smash (your guns do 1 a shot): pebbles go in a couple, boulders take a burst
const rockToughness = (r: number) => 1.5 + r * 0.25;
const HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);
const TUTORIAL_KEY = 'rm-perihelion-trained';
// Effects from the sound overhaul, called by name so the game still runs on a build without them
const sfx = (name: string, ...args: unknown[]): boolean => {
  const f = (gsfx as unknown as Record<string, unknown>)[name];
  if (typeof f !== 'function') return false;
  (f as (...a: unknown[]) => unknown)(...args);
  return true;
};
const CLOSEST = 130; // you can close to about this far behind him; any closer and he guns it (you never end up on top of him)
const ESCAPE_DIST = 1500; // the target is lost if you stay this far back...
const ESCAPE_TIME = 7; // ...for this long

// Flight handling, modelled on GTA V's jets (the fields of its handling.meta flying data): thrust
// builds while you hold the throttle and winds back to cruise when you let go (fThrust,
// fThrustFallOff); pitch, roll and yaw each have their own authority (fPitchMult, fRollMult,
// fYawMult), with the rudder much weaker; with the stick centred the wings roll back level
// (fRollStabilise); a banked ship turns by itself (fFormLiftMult); and the velocity lags the nose a
// little, so hard turns slide (fSideSlipMult). Speeds are in m/s.
const HANDLING = {
  cruise: 120, max: 215, boost: 300, brake: 55,
  thrust: 1.1, fallOff: 0.55,
  pitch: 1.7, roll: 3.1, yaw: 0.6,
  turnRes: 6, rollStab: 1.1, formLift: 0.75, sideSlip: 3.4,
};
const DREAD_S = 7700; // where Act II's route passes a dreadnought
const BELT_R = 620;
const BELT_T = 180;
const DREAD_POS = new THREE.Vector3(700, 160, -1750); // where it arrives at the relay in act V
const DREAD_SCALE = 3.2;
const SAVE_KEY = 'rm-perihelion-campaign';
const INVERT_KEY = 'rm-perihelion-invert';
const DIFF_KEY = 'rm-perihelion-difficulty';
const ACT5_TIME = 150;

type Team = 'ally' | 'enemy';
type AiKind = Exclude<ShipKind, 'player'>;
// rigid: the camera sits exactly on the shot's path every frame (no easing), for shots that ride
// along with a fast ship, where easing toward a moving point makes the ship wobble on screen
interface Shot { dur: number; cam: (t: number, c: { pos: THREE.Vector3; look: THREE.Vector3; fov: number }) => void; line?: [Speaker, string]; start?: () => void; rigid?: boolean }
interface Hazard { mesh: THREE.Mesh; pos: THREE.Vector3; vel: THREE.Vector3; r: number; hp: number; alive: boolean; spin: THREE.Vector3; s?: number }
type AiState = 'chase' | 'scripted' | 'engage' | 'run' | 'breakOff' | 'evade' | 'flee' | 'bombRun' | 'escort' | 'vossRun' | 'vossDuel' | 'vossRetreat';

interface AiSpec { cruise: number; max: number; turn: number; hp: number; fireGap: number; burst: number; spread: number; dmg: number; range: number; evasive: number; missiles: boolean; score: number; name: string }
const AI: Record<AiKind, AiSpec> = {
  raider: { cruise: 78, max: 112, turn: 1.05, hp: 4, fireGap: 0.17, burst: 3, spread: 0.045, dmg: 4, range: 520, evasive: 0.5, missiles: false, score: 100, name: 'Raider' },
  fighter: { cruise: 74, max: 108, turn: 0.95, hp: 7, fireGap: 0.15, burst: 4, spread: 0.04, dmg: 5, range: 620, evasive: 0.4, missiles: false, score: 150, name: 'Talon fighter' },
  heavy: { cruise: 62, max: 90, turn: 0.75, hp: 16, fireGap: 0.12, burst: 6, spread: 0.05, dmg: 6, range: 620, evasive: 0.15, missiles: true, score: 300, name: 'Ravager' },
  bomber: { cruise: 40, max: 52, turn: 0.4, hp: 26, fireGap: 0.4, burst: 2, spread: 0.08, dmg: 4, range: 380, evasive: 0, missiles: false, score: 500, name: 'Hammerhead bomber' },
  ace: { cruise: 86, max: 122, turn: 1.25, hp: 14, fireGap: 0.11, burst: 5, spread: 0.03, dmg: 6, range: 700, evasive: 0.8, missiles: true, score: 600, name: 'Black Talon ace' },
  phantom: { cruise: 96, max: 130, turn: 1.3, hp: 55, fireGap: 0.12, burst: 4, spread: 0.04, dmg: 5, range: 700, evasive: 0.8, missiles: false, score: 3000, name: 'DAX CORREN · STOLEN PHANTOM' },
  voss: { cruise: 96, max: 132, turn: 1.35, hp: 80, fireGap: 0.1, burst: 6, spread: 0.028, dmg: 7, range: 760, evasive: 0.85, missiles: true, score: 5000, name: 'KAEL VOSS · NIGHTFANG' },
  wingman: { cruise: 120, max: 360, turn: 1.9, hp: 1e9, fireGap: 0.18, burst: 4, spread: 0.07, dmg: 1.5, range: 600, evasive: 0.3, missiles: false, score: 0, name: 'Juno' },
};

interface Race {
  voss: Ship; vs: number; vSpeed: number; vBurst: number; x: number; y: number;
  rings: { s: number; x: number; y: number; obj: THREE.Mesh; passed: boolean; missed: boolean; vPassed: boolean }[];
  next: number; vNext: number; gate: THREE.Group; countdown: number; started: boolean; done: boolean; burst: number;
  lead: 0 | 1 | 2; leadT: number; said: Record<string, number>;
}

interface Ship {
  kind: AiKind;
  team: Team;
  spec: AiSpec;
  inst: ShipInstance;
  obj: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  quat: THREE.Quaternion;
  speed: number;
  hp: number;
  maxHp: number;
  radius: number;
  alive: boolean;
  dying: number; // >= 0 while spiralling down
  spin: number;
  state: AiState;
  stateT: number;
  target: Target | null;
  goal: THREE.Vector3;
  jink: THREE.Vector3;
  jinkT: number;
  fireCd: number;
  burstLeft: number;
  missileCd: number;
  flares: number;
  hitFlash: number;
  smokeT: number;
  hardpoints: THREE.Vector3[];
  baseColor: THREE.Color;
  floor: number; // hp can't drop below this (scripted villain phases)
  prevSpeed: number; // for the exhaust's surge when accelerating
  mineCd?: number;
  aggroCd: number; // can't start another attack on the player until this runs out
  tailT: number; // how long it's been sitting on the player's tail
  ribbons: { trail: Ribbon; local: THREE.Vector3 }[];
  chase?: { role: 'target' | 'escort'; ox: number; oy: number; lead: number }; // place in a pursuit
  // A lieutenant: flies the route through the asteroids with you, and takes turns dropping in on
  // your tail to shoot (brake to make him overshoot into your sights)
  lt?: { name: string; mode: 'ahead' | 'dropBack' | 'behind' | 'overshoot'; t: number; side: number; burst: number; burstT: number; off: number; x: number; y: number; exposed: number };
  tag?: string;
  dodge?: THREE.Vector3; // how far it's swerved off its line round the rocks
  dodgeV?: THREE.Vector3;
}

interface Part { kind: 'core' | 'turret'; pos: THREE.Vector3; local: THREE.Vector3; hp: number; maxHp: number; alive: boolean; obj: THREE.Object3D; radius: number; fireCd: number; name: string; role?: 'generator' | 'reactor' }
type Target = Ship | Part | Torpedo | { kind: 'station'; pos: THREE.Vector3; radius: number; alive: boolean };

interface Missile { obj: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; target: Target | null; life: number; team: Team; decoyed: boolean }
interface Torpedo { kind: 'torpedo'; obj: THREE.Sprite; pos: THREE.Vector3; vel: THREE.Vector3; hp: number; alive: boolean; radius: number; life: number }
interface Mine { obj: THREE.Object3D; pos: THREE.Vector3; alive: boolean; armed: number }
interface Flare { pos: THREE.Vector3; vel: THREE.Vector3; life: number; sprite: THREE.Sprite }
// Power crystals (each named after one of the portfolio's skills). Nothing recharges on its own:
// what you pick up is what you have.
type Power = 'shield' | 'hull' | 'boost' | 'missiles';
interface Crystal { obj: THREE.Group; pos: THREE.Vector3; skill: string; alive: boolean; label: THREE.Sprite; power: Power; act: number; s: number; respawn: number }
const POWERS: Record<Power, { name: string; tint: [number, number, number]; base: number; css: string; label: { fill: string; stroke: string; text: string } }> = {
  shield: { name: 'SHIELD', tint: [0.6, 2.2, 5], base: 0x1d4ed8, css: '#38bdf8', label: { fill: 'rgba(8,30,70,0.75)', stroke: 'rgba(125,211,252,0.95)', text: '#e0f2fe' } },
  hull: { name: 'REPAIR', tint: [0.6, 4, 1.2], base: 0x15803d, css: '#4ade80', label: { fill: 'rgba(8,50,24,0.75)', stroke: 'rgba(134,239,172,0.95)', text: '#dcfce7' } },
  boost: { name: 'BOOST', tint: [4.5, 3.6, 0.6], base: 0xa16207, css: '#facc15', label: { fill: 'rgba(60,45,4,0.75)', stroke: 'rgba(253,224,71,0.95)', text: '#fef9c3' } },
  missiles: { name: 'MISSILES', tint: [5, 1.8, 0.4], base: 0xc2410c, css: '#fb923c', label: { fill: 'rgba(70,24,4,0.75)', stroke: 'rgba(253,186,116,0.95)', text: '#ffedd5' } },
};
// Twelve crystals per act, in this order along the route
const POWER_ORDER: Power[] = ['shield', 'boost', 'hull', 'missiles', 'shield', 'boost', 'shield', 'hull', 'boost', 'missiles', 'shield', 'hull'];
const PER_ACT = POWER_ORDER.length;
const CRYSTAL_GAP = 1100; // metres of route between crystals (one every 5-6 s at chase speed, and only ones you need)
interface Rock { pos: THREE.Vector3; r: number }

interface Dread {
  home: THREE.Vector3;
  model: BossModel;
  group: THREE.Group;
  parts: Part[];
  hangarT: number;
  arriving: number; // 1 -> 0 warp-in
  moving: boolean;
  dying: number;
  alive: boolean;
}

export class Game {
  readonly store: Store<Snapshot>;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finalPass: ShaderPass;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(68, 1, 0.5, 16000);
  private env!: Environment;
  private music = new Soundtrack();
  private assets: Assets;
  private lib: ShipLibrary;
  private low: boolean;
  private touch: boolean;
  private raf = 0;
  private last = 0;
  private time = 0;
  private disposed = false;
  private width = 1;
  private height = 1;
  private basePixelRatio = 1;
  private resScale = 1;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private goodChecks = 0;
  private phase: Phase = 'title';
  private arrival = 0;
  private dropped = false;
  private fade = 0;
  private trauma = 0;
  private flashFx = 0;
  private damageFx = 0;
  private extraWarm: THREE.Object3D[] = [];
  private disposables: { dispose: () => void }[] = [];
  private ctx: CanvasRenderingContext2D;

  // Player
  private playerRoot = new THREE.Group();
  private bank = new THREE.Group();
  private playerInst: ShipInstance;
  private shieldMat: THREE.ShaderMaterial;
  private shieldMesh: THREE.Mesh;
  private player = {
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), quat: new THREE.Quaternion(), speed: 70, throttle: 0.55,
    hull: 100, maxHull: 100, shield: 100, shieldDelay: 0, heat: 0, overheated: false, energy: 1, boosting: false,
    missiles: 6, missileCd: 0, flares: 3, flareRecharge: 0, alive: true, deathT: 0, invuln: 0,
    rollT: -1, rollCd: 0, rollDir: 1, fireCd: 0, muzzle: 0, lockT: 0, smokeT: 0, damageTaken: 0, baseColor: new THREE.Color(),
    yawRate: 0, pitchRate: 0, rollRate: 0, hurtSaid: false, repairing: false,
  };
  // stickX/Y: touch or gamepad stick (+y = pushed forward); mouse: a virtual stick that eases back to centre
  private input = { stickX: 0, stickY: 0, firing: false, boost: false, keys: new Set<string>(), mouseIn: false, touchStick: false, padThrottle: 0, padBrake: 0, padFire: false, lookX: 0, lookY: 0, touchBrake: false };
  private mouseAim = { yaw: 0, pitch: 0 }; // turn the mouse has asked for and the ship hasn't made yet (radians)
  private aimBank = 0;
  private aimDist = 450; // where the guns converge (on the target when there is one ahead)
  private spread = 0;
  private lockBeep = 0;
  private hitMark = 0;
  private mouseSens = 5; // 1..10, set with - and = (remembered)
  private onTarget = false; // the guns are lined up on the target: the mouse slows down a little (sticky aim)
  private invertPitch = false; // GTA's default: push forward (mouse up, arrow up, numpad 8) to dive
  private camView = 0; // V cycles: close, medium, far
  private camQ = new THREE.Quaternion();
  private euler = new THREE.Euler();
  private target: Target | null = null;
  private padPrev: boolean[] = [];
  private pad = false;

  // World
  private station: Station;
  private stationHp = 100;
  private ships: Ship[] = [];
  private wingman: Ship | null = null;
  private voss: Ship | null = null;
  private dread: Dread | null = null;
  private missiles: Missile[] = [];
  private torpedoes: Torpedo[] = [];
  private mines: Mine[] = [];
  private flares: Flare[] = [];
  private crystals: Crystal[] = [];
  private rocks: Rock[] = [];
  private rockMeshes: THREE.InstancedMesh[] = [];
  private buoys: THREE.Group;
  private dust: THREE.LineSegments;
  private dustPos: Float32Array;
  private protoMissile: THREE.Group;
  private protoMine: THREE.Group;
  private protoCrystal = {} as Record<Power, THREE.Group>;
  private nextCrystalS = 0; // where along the route the next crystal goes (they keep coming the whole act)
  private crystalSpin = 0;
  private torpedoMat: THREE.SpriteMaterial;
  private flareMat: THREE.SpriteMaterial;

  // Effects
  private particles: Particles;
  private playerBolts: Bolts;
  private enemyBolts: Bolts;
  private shockwaves = new Shockwaves(14);
  private flashes: Flashes;
  private debris: Debris;
  private lights: THREE.PointLight[] = [];
  private lightCursor = 0;

  // Story & scoring
  private act = 0;
  private actT = 0;
  private actDone = false;
  private nextActAt = 0;
  private flags: Record<string, number> = {};
  private jamT = 0;
  private comms: { speaker: Speaker; text: string }[] = [];
  private commsUntil = 0;
  private commsId = 0;
  private bannerId = 0;
  private bannerUntil = 0;
  private score = 0;
  private kills = 0;
  private shots = 0;
  private hits = 0;
  private skills: string[] = [];
  private runTime = 0;
  private difficulty: Difficulty = 'pilot';
  private diff = DIFFICULTY.pilot;
  private outOfBoundsT = 0;
  private loseT = 0;
  private hudT = 0;
  private zoneCenter = new THREE.Vector3();
  private location: LocationId = 'relay';
  private grade = new THREE.Vector3(1, 1, 1);
  private gradeTarget = new THREE.Vector3(1, 1, 1);
  private seen: Record<string, boolean> = {};
  private cut: { shots: Shot[]; i: number; t: number; onEnd: () => void; snap: boolean } | null = null;
  private camShot = { pos: new THREE.Vector3(), look: new THREE.Vector3(), fov: 60 };
  private hazards: Hazard[] = [];
  private hazardT = 0;
  private jumpSpool = 0;
  // Each act's hunt: chase him; he calls in two lieutenants and runs; beat them both, then run him down
  private hunt: { phase: 'chase' | 'lieutenants' | 'return'; lts: Ship[]; down: number } = { phase: 'chase', lts: [], down: 0 };
  private race: Race | null = null;
  private portal: Portal | null = null;
  private portalT = 0;
  private portalTo: LocationId | null = null;
  private wrecks: Wreck[] = [];
  private timeScale = 1;
  private realTime = 0;
  private realDt = 0;
  private slowUntil = 0; // (real time) a moment of slow motion
  // Training at the start of Act I (the game slows right down until you try each control)
  private tutorial: { step: number; t: number; acc: number; shots: number; missiles: number; boostT: number; thrustT: number } | null = null;
  private barkAt: Record<string, number> = {};
  private lastPick: Record<string, number> = {};
  private deathWreck: Wreck | null = null;
  private renderPass!: RenderPass;
  /** The global leaderboard's run token for this campaign (null: not ranked, e.g. a continued campaign) */
  runToken: string | null = null;
  private retrying = false;
  private showroom: Showroom | null = null;
  private prevPos = new THREE.Vector3();
  private wasBoosting = false;
  private lockHold = false; // holding the missile lock button
  private rightHeld = false;
  private rsSpeed = 0; // your speed along the route
  private lockWarnUntil = 0;
  private flareCd = 0;
  private missileT = 0;
  private flareT = 0;
  private lastS = 0;
  private avoidC = new THREE.Vector3();
  private ca = new THREE.Vector3(); private cb = new THREE.Vector3(); private cc = new THREE.Vector3();
  private dreadR?: number;
  private steerAcc = 0; // mouse movement since the training last looked (for the steer step)
  private ta = new THREE.Vector3(); private tb = new THREE.Vector3(); private tc = new THREE.Vector3(); private td = new THREE.Vector3(); private te = new THREE.Vector3();
  // The hyperspace tunnel between star systems
  private hyperFx!: Hyperspace;
  private hyper = { on: false, t: 0, dur: 3.4, level: 0, exit: 0, bg: null as THREE.Scene['background'] };
  private playerTemplate!: ShipTemplate;
  private prevSpeed = 0;
  private shipId = 'striker';
  private attackers = 0;
  private aim = { locked: false }; // pointer captured: the mouse is the flight stick
  private route: null | {
    path: ChasePath; cfg: ChaseAct; f: Frame;
    s: number; // how far along the route you are (your position projected onto it)
    qs: number; // how far along it the target is
    qSpeed: number;
    dist: number; // distance to the target
    farT: number; nextObs: number;
    walls: THREE.InstancedMesh[]; wallData: Float32Array[]; rockCol: Float32Array[]; // rock x, y, z, radius for collisions
    rockHp: Float32Array[]; // shots each rock can still take
  } = null;
  private playerTrails: { trail: Ribbon; local: THREE.Vector3 }[] = [];
  private quarry: Ship | null = null; // who you're chasing this act
  private pod: THREE.Sprite | null = null; // the Lattice Key's courier pod (cutscenes)
  private podT = 0;
  private podVel = new THREE.Vector3();
  private podInto: Portal | null = null; // the wormhole the pod is diving into
  // Your ship is held where it was while an end-of-act cutscene plays (you pick up right there)
  private hold: { pos: THREE.Vector3; quat: THREE.Quaternion; speed: number } | null = null;
  private portalFixed = false;
  private portalCloseT = 0; private portalTotal = 0;
  private chaseFrame = newFrame();
  private wallObj = new THREE.Object3D();
  private hazeColor = { value: new THREE.Color(0.006, 0.008, 0.02) };
  private hazeMat: THREE.MeshStandardMaterial | null = null;
  private corridorMat() {
    if (this.hazeMat) return this.hazeMat;
    const m = this.assets.rockMat.clone();
    m.onBeforeCompile = shader => {
      shader.uniforms.uHaze = this.hazeColor;
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uHaze;').replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float haze = smoothstep(650.0, 1900.0, length(vViewPosition));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uHaze, haze);`);
    };
    m.customProgramCacheKey = () => 'corridor-haze-v2';
    this.hazeMat = m;
    return m;
  }
  private props: Props | null = null;
  private padlock = false; // target camera (hold C)
  private ship: ShipMods = { ...PLAYER_SHIPS[0].mods };
  private hitDir = new THREE.Vector3();
  private hitDirT = 0;

  private dsr = new THREE.Vector3(); // an AI ship's desired heading (never used as scratch)
  private incomingBeep = 0;
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private v4 = new THREE.Vector3();
  private q1 = new THREE.Quaternion();
  private m1 = new THREE.Matrix4();
  private readonly ZERO = new THREE.Vector3();
  private readonly UP = new THREE.Vector3(0, 1, 0);
  private camPos = new THREE.Vector3(0, 30, 60);
  private camLook = new THREE.Vector3();
  private camUp = new THREE.Vector3(0, 1, 0);

  static async create(canvas: HTMLCanvasElement, opts: GameOptions) {
    const frame = () => new Promise<void>(r => requestAnimationFrame(() => r()));
    const mark = (n: string) => performance.mark('perihelion:' + n);
    mark('start');
    await frame();
    const low = isLowEnd();
    const assets = await createAssets(low, frame);
    mark('assets');
    const lib = await loadShips(assets, frame);
    mark('ships');
    let props: Props | null = null;
    try { props = await loadProps(low, frame); } catch (e) { console.warn('NASA models unavailable, using the built-in station', e); }
    mark('props');
    await frame();
    const game = new Game(canvas, opts, assets, lib, low, props);
    mark('constructed');
    await frame();
    game.env = new Environment(game.renderer, game.scene, game.assets, game.low);
    game.env.setRail(false);
    mark('environment');
    await frame();
    await game.warmUp();
    mark('warm');
    return game;
  }

  private constructor(private canvas: HTMLCanvasElement, private opts: GameOptions, assets: Assets, lib: ShipLibrary, low: boolean, props: Props | null) {
    this.assets = assets;
    this.props = props;
    this.lib = lib;
    this.low = low;
    this.touch = matchMedia('(pointer: coarse)').matches;
    try {
      const d = localStorage.getItem(DIFF_KEY) as Difficulty | null;
      if (d && d in DIFFICULTY) { this.difficulty = d; this.diff = DIFFICULTY[d]; }
    } catch { /* storage unavailable */ }
    let checkpoint = 0;
    try { checkpoint = Number(JSON.parse(localStorage.getItem(SAVE_KEY) || '{}').act) || 0; } catch { /* storage unavailable */ }
    try { this.invertPitch = localStorage.getItem(INVERT_KEY) === '1'; this.mouseSens = clamp(Number(localStorage.getItem(SENS_KEY)) || 5, 1, 10); } catch { /* storage unavailable */ }

    this.store = new Store<Snapshot>({
      phase: 'title', ready: false, arriving: false, touch: this.touch, pad: false, act: 0, actTitle: '', objective: null, comms: null, banner: null,
      hull: 100, shield: 100, heat: 0, overheated: false, boost: 100, speed: 0, throttle: 0.55, missiles: 6, maxMissiles: 6, flares: 3, maxFlares: 3,
      lock: 'none', incoming: false, jammed: false, repairing: false, warning: null, target: null, score: 0, kills: 0, skills: [], totalSkills: 0,
      difficulty: this.difficulty, checkpoint, map: null, failReason: '', result: null, board: loadBoard(), boardPlace: -1, damageTick: 0,
      cutscene: null, location: LOCATION_INFO.relay.name, route: null, hangarPrompt: false, shipId: 'striker', padlock: false, mouseAim: false, chase: null, tutorial: null, race: null, dying: false, lockWarn: false, lockHold: false, falling: false, hudFlash: null,
      invertPitch: this.invertPitch, mouseSens: this.mouseSens,
    });

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setClearColor(0x000000, 1);
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, low ? 1.5 : 1.75);
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: low ? 0 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(new ShaderPass(ClampShader));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.55, 1.05);
    this.composer.addPass(this.bloom);
    this.finalPass = new ShaderPass(FinalShader);
    this.finalPass.uniforms.uSun.value = new THREE.Vector3(0.5, 0.5, 0);
    this.finalPass.uniforms.uGrade.value = this.grade;
    this.composer.addPass(this.finalPass);
    this.ctx = opts.overlay.getContext('2d')!;

    // ---- Player (the hangar choice is remembered) ----
    try { const saved = localStorage.getItem('rm-perihelion-ship'); if (saved && PLAYER_SHIPS.some(x => x.id === saved) && this.shipUnlocked(saved)) this.shipId = saved; } catch { /* storage unavailable */ }
    const choice = PLAYER_SHIPS.find(x => x.id === this.shipId)!;
    this.ship = { ...choice.mods };
    this.player.maxHull = this.player.hull = 100 * choice.mods.hullMul;
    const made = playerShip(lib, assets, choice);
    this.playerTemplate = made.template;
    this.playerInst = made.inst;
    this.playerInst.glows.forEach(g => g.material.color.multiplyScalar(0.4)); // the follow camera looks straight at your engines: keep them from hiding the ship
    this.player.baseColor.copy(this.playerInst.mat.color);
    this.bank.add(this.playerInst.group);
    this.playerRoot.add(this.bank);
    this.scene.add(this.playerRoot);
    this.buildPlayerTrails();
    this.shieldMat = new THREE.ShaderMaterial({
      uniforms: { uHit: { value: 0 }, uHitDir: { value: new THREE.Vector3(0, 0, -1) }, uColor: { value: new THREE.Vector3(0.5, 2.6, 5) }, uTime: { value: 0 } },
      vertexShader: shieldVert, fragmentShader: shieldFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), this.shieldMat);
    this.shieldMesh.scale.set(4.2, 2.2, 6);
    this.shieldMesh.visible = false;
    this.playerRoot.add(this.shieldMesh);
    this.disposables.push(this.shieldMesh.geometry, this.shieldMat);

    // ---- World ----
    this.station = buildStation(assets);
    this.station.group.position.copy(STATION_POS);
    this.scene.add(this.station.group);
    this.disposables.push(this.station);

    // A real spacecraft at the mouth of the belt (NASA's Voyager model)
    if (props) {
      props.voyager.position.copy(RAIL_ORIGIN).add(new THREE.Vector3(170, 70, 700));
      props.voyager.rotation.set(0.3, 2.2, 0);
      this.scene.add(props.voyager);
    }

    // Sensor buoys
    this.buoys = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Group();
      const body = new THREE.Mesh(new THREE.OctahedronGeometry(4, 0), assets.darkMat);
      body.scale.set(1, 2.4, 1);
      b.add(body);
      const light = glowSprite(assets, hdr(4, 3, 0.6), 18);
      light.position.y = 11;
      b.add(light);
      b.position.set(Math.cos(i * 2.1) * 140, Math.sin(i * 1.3) * 40, Math.sin(i * 2.1) * 140);
      this.buoys.add(b);
      this.disposables.push(body.geometry);
    }
    this.buoys.position.copy(BUOYS);
    this.scene.add(this.buoys);

    // Asteroid belt: a torus of rocks you can (and will) crash into
    const rand = mulberry(77);
    const perMesh = low ? 70 : 110;
    for (let m = 0; m < assets.rockGeos.length; m++) {
      const mesh = new THREE.InstancedMesh(assets.rockGeos[m], assets.rockMat, perMesh);
      const o = new THREE.Object3D();
      for (let i = 0; i < perMesh; i++) {
        const a = rand() * Math.PI * 2;
        const rr = BELT_R + (rand() * 2 - 1) * BELT_T;
        const y = (rand() * 2 - 1) * BELT_T * 0.45;
        const big = rand() < 0.12;
        const r = big ? 26 + rand() * 40 : 4 + Math.pow(rand(), 2) * 16;
        o.position.set(BELT_C.x + Math.cos(a) * rr, BELT_C.y + y, BELT_C.z + Math.sin(a) * rr);
        o.rotation.set(rand() * 6, rand() * 6, rand() * 6);
        o.scale.set(r * (0.8 + rand() * 0.5), r * (0.7 + rand() * 0.4), r);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        this.rocks.push({ pos: o.position.clone(), r: r * 0.85 });
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.rockMeshes.push(mesh);
      this.scene.add(mesh);
    }

    // Space dust: world-fixed specks that streak with your speed
    const dustN = low ? 260 : 520;
    this.dustPos = new Float32Array(dustN * 6);
    for (let i = 0; i < dustN; i++) { const k = i * 6; this.dustPos[k] = rnd(-150, 150); this.dustPos[k + 1] = rnd(-150, 150); this.dustPos[k + 2] = rnd(-150, 150); }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    const dustMat = new THREE.LineBasicMaterial({ color: hdr(0.5, 0.6, 0.9), transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    this.dust = new THREE.LineSegments(dustGeo, dustMat);
    this.dust.frustumCulled = false;
    this.scene.add(this.dust);
    this.disposables.push(dustGeo, dustMat);

    // ---- Effects ----
    this.particles = new Particles(low ? 3500 : 8000);
    this.scene.add(this.particles.points);
    this.hyperFx = new Hyperspace(this.scene);
    const boltGeo = new THREE.CylinderGeometry(0.12, 0.12, 7, 6);
    boltGeo.rotateX(Math.PI / 2);
    this.playerBolts = new Bolts(260, boltGeo, hdr(5, 0.9, 0.5), true);
    const eBoltGeo = new THREE.CylinderGeometry(0.09, 0.09, 5, 6);
    eBoltGeo.rotateX(Math.PI / 2);
    this.enemyBolts = new Bolts(320, eBoltGeo, hdr(0.5, 3.2, 0.9), true);
    this.scene.add(this.playerBolts.mesh, this.enemyBolts.mesh);
    this.flashes = new Flashes(assets.glowTex, 18);
    this.scene.add(this.shockwaves.group, this.flashes.group);
    const shardGeo = new THREE.TetrahedronGeometry(0.9, 0);
    const shardMat = new THREE.MeshStandardMaterial({ color: 0x8a8f9c, roughness: 0.4, metalness: 0.9, flatShading: true });
    this.debris = new Debris(200, shardGeo, shardMat);
    this.scene.add(this.debris.mesh);
    this.disposables.push(shardGeo, shardMat);
    for (let i = 0; i < 4; i++) {
      const l = new THREE.PointLight(0xffa860, 0, 600, 1.6);
      l.userData.decay = 1;
      this.lights.push(l);
      this.scene.add(l);
    }
    this.protoMissile = buildMissile(assets);
    this.protoMissile.scale.setScalar(2.4);
    this.protoMine = buildMine(assets);
    this.protoMine.scale.setScalar(4);
    for (const pw of Object.keys(POWERS) as Power[]) {
      this.protoCrystal[pw] = buildCrystal(assets, POWERS[pw].tint, POWERS[pw].base);
      this.protoCrystal[pw].scale.setScalar(2.6);
    }
    this.torpedoMat = new THREE.SpriteMaterial({ map: assets.glowTex, color: hdr(7, 1.2, 0.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.flareMat = new THREE.SpriteMaterial({ map: assets.glowTex, color: hdr(8, 6, 3), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.disposables.push(this.torpedoMat, this.flareMat);

    // Power crystals, each named after a skill: twelve per act, placed along that act's route
    const spots = mulberry(9);
    const skills = [...opts.skills].sort(() => spots() - 0.5);
    for (let i = 0; i < PER_ACT * ACTS.length; i++) {
      const skill = skills[i % skills.length];
      const power = POWER_ORDER[i % PER_ACT];
      const obj = this.protoCrystal[power].clone();
      const { tex, aspect } = makePowerLabel(power, skill, POWERS[power].label);
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
      label.scale.set(3.2 * aspect, 3.2, 1);
      label.position.y = -3.4;
      obj.add(label);
      obj.visible = false;
      this.scene.add(obj);
      this.crystals.push({ obj, pos: obj.position, skill, alive: true, label, power, act: Math.floor(i / PER_ACT) + 1, s: 0, respawn: 0 });
      this.disposables.push(tex, label.material);
    }

    // The Cinder Expanse: walls of glowing gas
    const gasTex = this.assets.glowTex;
    const gasRand = mulberry(31);
    for (let i = 0; i < 70; i++) {
      const c = [hdr(1.4, 0.35, 0.12), hdr(1.1, 0.18, 0.3), hdr(0.9, 0.5, 0.15), hdr(0.5, 0.16, 0.6)][i % 4];
      const m = new THREE.SpriteMaterial({ map: gasTex, color: c, transparent: true, opacity: 0.12 + gasRand() * 0.12, depthWrite: false, blending: THREE.AdditiveBlending });
      const sp = new THREE.Sprite(m);
      const a = gasRand() * Math.PI * 2, rr = 900 + gasRand() * 2600;
      sp.position.set(Math.cos(a) * rr, (gasRand() - 0.5) * 1400, Math.sin(a) * rr).add(LOC_CENTER.cinder);
      sp.scale.setScalar(900 + gasRand() * 1800);
      this.scene.add(sp);
      this.disposables.push(m);
    }
    for (const k of Object.keys(AI) as AiKind[]) this.extraWarm.push(spawnShip(lib, k, assets).group);
    this.extraWarm.push(spawnShip(lib, 'phantom', assets).group, spawnShip(lib, 'player', assets).group);
    this.extraWarm.push(this.protoMissile.clone(), this.protoMine.clone(), new THREE.Sprite(this.torpedoMat));

    this.resetPlayer(this.station.anchors.playerStart.pos.clone().add(STATION_POS), new THREE.Vector3(0.3, 0, 1));
    this.resize();
  }

  private async warmUp() {
    const r = this.renderer;
    const bossWarm = buildBoss(this.assets).group;
    const warm = [bossWarm, ...this.extraWarm];
    warm.forEach((o, i) => { o.position.set(i * 20, 0, 200); this.scene.add(o); });
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const post = new THREE.Scene();
    const screen = new THREE.Scene();
    const quad = new THREE.PlaneGeometry(2, 2);
    const bloom = this.bloom as any;
    const postMats: THREE.Material[] = [
      bloom.materialHighPassFilter, ...(bloom.separableBlurMaterials ?? []), bloom.compositeMaterial, bloom.blendMaterial,
      ...this.composer.passes.map(p => (p as any).material).filter(Boolean), (this.composer as any).copyPass?.material,
    ].filter(Boolean);
    postMats.forEach(m => post.add(new THREE.Mesh(quad, m)));
    screen.add(new THREE.Mesh(quad, this.finalPass.material));
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.camera.layers.enable(HYPER_LAYER); // the hyperspace tunnel's shaders too
    try {
      r.setRenderTarget(this.composer.readBuffer);
      await r.compileAsync(this.scene, this.camera);
      await r.compileAsync(post, ortho);
      r.setRenderTarget(null);
      await r.compileAsync(screen, ortho);
    } catch {
      r.setRenderTarget(null);
      r.compile(this.scene, this.camera);
    }
    this.camera.layers.set(0);
    hidden.forEach(o => { o.visible = false; });
    warm.forEach(o => this.scene.remove(o));
    bossWarm.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    quad.dispose();
    if (this.disposed) return;
    this.bindInput();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.store.set({ ready: true, totalSkills: this.crystals.length });
    voice.preload(); // fetch the voice-overs while you're on the title screen, so the opening line is ready
  }

  /** Revealed while still in hyperspace; drops out of warp beside the relay */
  arrive() {
    if ((import.meta as any).env?.DEV) { (window as any).__game = this; (window as any).__voice = voice; }
    score.play('menu', { fade: 3 });
    this.arrival = 1;
    this.dropped = false;
    this.fade = 1;
    this.store.set({ arriving: true });
  }

  // ===========================================================================
  // Public API (HUD)
  // ===========================================================================
  start(fromAct = 1) {
    if (!this.retrying) {
      // A new campaign gets a ranked run token (a continued one isn't ranked)
      this.runToken = null;
      if (fromAct === 1) startRun().then(t => { this.runToken = t; }).catch(() => { /* board offline */ });
    }
    this.clearWorld();
    if (fromAct === 1) this.seen = {};
    this.cut = null;
    this.jumpSpool = 0;
    this.exitHyper();
    this.score = 0; this.kills = 0; this.shots = 0; this.hits = 0; this.runTime = 0;
    this.skills = [];
    this.crystals.forEach(c => { c.alive = true; c.obj.visible = false; });
    this.player.damageTaken = 0;
    this.phase = 'playing';
    score.muffle(0);
    score.play('chase');
    gsfx.start();
    voice.preload();
    this.store.set({ phase: 'playing', result: null, failReason: '', skills: [], boardPlace: -1, map: null, shipId: this.shipId, cutscene: null, route: null });
    this.spawnWingman();
    this.beginAct(fromAct, true);
  }

  continueCampaign() { this.start(clamp(this.store.get().checkpoint || 1, 1, ACTS.length)); }

  retry() {
    const act = Math.max(1, this.act);
    const keepScore = this.score;
    this.retrying = true;
    this.start(act);
    this.retrying = false;
    this.score = Math.round(keepScore * 0.5);
  }

  setCamView(i: number) { this.camView = clamp(Math.round(i), 0, 2); }
  getCamView() { return this.camView; }

  setDifficulty(d: Difficulty) {
    if (this.phase === 'playing' || this.phase === 'paused') return;
    this.difficulty = d;
    this.diff = DIFFICULTY[d];
    try { localStorage.setItem(DIFF_KEY, d); } catch { /* storage unavailable */ }
    this.store.set({ difficulty: d });
    gsfx.ui();
  }

  togglePause() {
    // Esc both releases the mouse (which pauses) and may reach the page as a key press: don't let it un-pause
    if (this.phase === 'paused' && performance.now() - this.lockChangedAt < 300) return;
    if (this.phase === 'playing') { this.phase = 'paused'; this.store.set({ phase: 'paused' }); score.muffle(0.8); }
    else if (this.phase === 'paused' || this.phase === 'map') { this.phase = 'playing'; this.last = performance.now(); this.store.set({ phase: 'playing', map: null }); this.requestAim(); score.muffle(0); }
  }

  toggleMap() {
    if (this.phase === 'playing') { this.phase = 'map'; this.store.set({ phase: 'map', map: this.mapBlips() }); score.muffle(0.6); }
    else if (this.phase === 'map') { this.phase = 'playing'; this.last = performance.now(); this.store.set({ phase: 'playing', map: null }); score.muffle(0); }
  }

  setStick(x: number, y: number) { this.input.stickX = clamp(x, -1, 1); this.input.stickY = clamp(y, -1, 1); this.input.touchStick = true; }
  setFire(on: boolean) { this.input.firing = on; }
  setBoost(on: boolean) { this.input.boost = on; }
  setBrake(on: boolean) { this.input.touchBrake = on; }
  fireMissile() { this.setLock(true); }
  /** Hold to lock a missile on (it fires itself when the lock completes); let go to cancel */
  setLock(on: boolean) {
    if (on && this.phase === 'playing' && this.player.missiles <= 0) { this.launchPlayerMissile(); return; }
    this.lockHold = on;
    if (on && this.tutorial) this.tutorial.missiles++;
    if (!on) this.player.lockT = 0;
  }
  cycleTarget() { this.pickTarget(true); }
  setMouseSens(v: number) {
    this.mouseSens = clamp(Math.round(v), 1, 10);
    try { localStorage.setItem(SENS_KEY, String(this.mouseSens)); } catch { /* storage unavailable */ }
    this.store.set({ mouseSens: this.mouseSens });
    this.banner(`MOUSE SPEED ${this.mouseSens}`, '- slower · = faster', 'info', 1.2);
    gsfx.ui();
  }

  toggleInvert() {
    this.invertPitch = !this.invertPitch;
    try { localStorage.setItem(INVERT_KEY, this.invertPitch ? '1' : '0'); } catch { /* storage unavailable */ }
    this.store.set({ invertPitch: this.invertPitch });
    gsfx.ui();
  }

  dispose() {
    this.disposed = true;
    voice.stop();
    this.removePod();
    this.releaseAim();
    this.endRoute();
    this.playerTrails.forEach(t => t.trail.dispose());
    this.hazeMat?.dispose();
    cancelAnimationFrame(this.raf);
    this.unbindInput();
    this.music.stop();
    this.clearWorld();
    if (this.wingman) this.removeShip(this.wingman);
    this.env?.dispose();
    this.particles.dispose();
    this.hyperFx.dispose();
    this.playerBolts.dispose();
    this.enemyBolts.dispose();
    this.shockwaves.dispose();
    this.flashes.dispose();
    this.debris.dispose();
    this.playerInst.mat.dispose();
    this.playerInst.flameMat.dispose();
    this.playerInst.coreMat.dispose();
    this.rockMeshes.forEach(m => m.dispose());
    this.disposables.forEach(d => d.dispose());
    disposeLibrary(this.lib);
    this.assets.dispose();
    this.bloom.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    if ((window as any).__game === this) delete (window as any).__game;
  }

  // ===========================================================================
  // Input
  // ===========================================================================
  // Mouse flying, as in GTA V on PC: with the pointer captured the mouse is the flight stick
  // (left/right rolls, forward/back pitches) and eases back to centre when you stop moving it.
  private requestAim() {
    if (this.touch || this.aim.locked) return;
    try {
      const r = (this.canvas.requestPointerLock as any)?.call(this.canvas, { unadjustedMovement: true });
      if (r && typeof r.catch === 'function') r.catch(() => { /* refused (e.g. just after Esc): a click on the game captures it */ });
    } catch { /* not allowed here */ }
  }

  private releaseAim() { if (document.pointerLockElement) document.exitPointerLock(); }

  private lockChangedAt = 0;
  private onLockChange = () => {
    const locked = document.pointerLockElement === this.canvas;
    this.lockChangedAt = performance.now();
    this.aim.locked = locked;
    this.mouseAim.yaw = this.mouseAim.pitch = 0;
    // Lost the mouse: pause (not while you're being shot down, and not when it was the Esc that skipped
    // a cutscene: then you're straight back in, and the mouse is captured again on your next key or click)
    if (!locked && this.phase === 'playing' && this.player.alive && performance.now() - this.cutEndedAt > 800) this.togglePause();
    this.store.set({ mouseAim: locked });
  };

  private onPointerMove = (e: PointerEvent) => {
    // (works before the mouse is captured too, so you can steer straight away)
    if (e.pointerType !== 'mouse' || this.phase !== 'playing' || (e.target as HTMLElement)?.closest?.('[data-game-ui]')) return;
    const k = MOUSE_RAD_PER_PX * Math.pow(1.25, this.mouseSens - 5) * (this.onTarget ? 0.55 : 1);
    const m = this.mouseAim;
    m.yaw = clamp(m.yaw + e.movementX * k, -0.35, 0.35); // + = right
    this.steerAcc += (Math.abs(e.movementX) + Math.abs(e.movementY)) * 0.004;
    m.pitch = clamp(m.pitch - e.movementY * k, -0.35, 0.35); // + = nose up (mouse forward)
  };
  private onPointerDown = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || this.phase !== 'playing') return;
    if ((e.target as HTMLElement)?.closest?.('[data-game-ui]')) return;
    if (!this.aim.locked) this.requestAim();
    if (e.button === 0) this.input.firing = true;
    if (e.button === 2) { this.rightHeld = true; this.setLock(true); }
    if (e.button === 1) this.pickTarget(true);
  };
  private onPointerUp = (e: PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button === 0) this.input.firing = false;
    if (e.button === 2) { this.rightHeld = false; this.setLock(false); }
  };
  private onContextMenu = (e: Event) => { if (this.phase === 'playing') e.preventDefault(); };
  private onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const k = e.key.toLowerCase();
    // A key press counts as a click: capture the mouse for aiming without needing to click the game
    if (this.phase === 'playing' && !this.aim.locked && !['escape', 'p', 'm', 'tab'].includes(k)) this.requestAim();
    if (this.tutorial && this.phase === 'playing' && !e.repeat) this.tutorialKey(k);
    if (this.phase === 'playing' || this.phase === 'map') {
      if ([' ', 'tab', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
    }
    if (!e.repeat) {
      if (this.phase === 'playing') {
        if (k === 'e') this.setLock(true);
        if (k === 't') this.pickTarget(true);
        if (k === 'f' || k === 'q') this.deployFlares();
        if (k === 'v') this.camView = (this.camView + 1) % 3;
        if (k === 'i') this.toggleInvert();
        if (k === '-' || k === '=' || k === '+') this.setMouseSens(this.mouseSens + (k === '-' ? -1 : 1));
        if (k === 'shift') this.input.boost = true;
      }
      if ((k === ' ' || k === 'enter' || k === 'escape') && this.phase === 'cutscene') { e.preventDefault(); e.stopImmediatePropagation(); this.skipCutscene(); return; } // (and the same Esc mustn't then pause the game)
      if (k === 'tab' && this.tutorial) this.skipTutorial();
      else if (k === 'm' || k === 'tab') this.toggleMap();
      if (k === 'p') this.togglePause();
    }
    this.input.keys.add(k);
  };
  private onKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.input.keys.delete(k);
    if (k === 'shift') this.input.boost = false;
    if (k === 'e') this.setLock(false);
  };
  private onBlur = () => {
    this.input.keys.clear();
    this.input.firing = false;
    this.input.boost = false;
    if (this.phase === 'playing') this.togglePause();
  };
  private onVisibility = () => { if (document.hidden) this.onBlur(); };
  private onResize = () => this.resize();

  private bindInput() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
    document.addEventListener('pointerlockchange', this.onLockChange);
  }
  private unbindInput() {
    document.removeEventListener('pointerlockchange', this.onLockChange);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.width = w; this.height = h;
    const pr = this.basePixelRatio * this.resScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.showroom?.resize(w / h);
    this.finalPass.uniforms.uAspect.value = w / h;
    this.particles.setScale((h * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.opts.overlay.width = Math.round(w * dpr);
    this.opts.overlay.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ===========================================================================
  // Loop
  // ===========================================================================
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    if (this.phase !== 'paused' && this.phase !== 'map') {
      // Slow motion: a moment when you're shot down, and while the training waits for you
      this.realTime += raw;
      this.realDt = raw;
      const want = this.realTime < this.slowUntil ? 0.28 : this.tutorial && this.phase === 'playing' ? this.tutorialSlow() : 1;
      this.timeScale += (want - this.timeScale) * (1 - Math.exp(-raw * 7));
      if (Math.abs(this.timeScale - want) < 0.003) this.timeScale = want;
      if (this.phase === 'hangar' && this.showroom) this.showroom.update(raw, this.realTime);
      else this.update(raw * this.timeScale);
      this.trackPerformance(raw);
    }
    this.composer.render();
    this.drawOverlay();
  };

  private trackPerformance(dt: number) {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc < 1.5) return;
    const fps = this.fpsFrames / this.fpsAcc;
    this.fpsAcc = 0; this.fpsFrames = 0;
    let next = this.resScale;
    if (this.phase === 'cutscene') return; // (never blur a cutscene)
    if (fps < 45 && this.resScale > 0.85) { next = Math.max(0.85, this.resScale * 0.93); this.goodChecks = 0; }
    else if (fps > 57 && this.resScale < 1) { if (++this.goodChecks >= 4) { next = Math.min(1, this.resScale / 0.9); this.goodChecks = 0; } }
    else this.goodChecks = 0;
    if (next !== this.resScale) { this.resScale = next; this.resize(); }
  }

  private update(dt: number) {
    this.time += dt;
    this.pollGamepad(dt);
    this.updateArrival(dt);
    const playing = this.phase === 'playing';
    const live = playing || this.phase === 'cutscene';
    if (playing) this.runTime += dt;
    this.updateCutscene(dt);

    this.updatePlayer(dt, playing);
    // Aggression director: only a few enemies may come after you at once; the rest run
    this.attackers = 0;
    for (const s of this.ships) if (s.alive && s.team === 'enemy' && (s.state === 'engage' || s.state === 'breakOff') && s.target && s.target.pos === this.player.pos) this.attackers++;
    for (const s of this.ships) this.updateShip(s, dt, live);
    this.updateDread(dt, live);
    this.updateHazards(dt, playing);
    this.updatePod(dt);
    this.updateMissiles(dt);
    this.updateTorpedoes(dt);
    this.updateMines(dt);
    this.updateFlares(dt);
    this.updateCrystals(dt);
    this.updateTraffic(dt);
    this.updateWrecks(dt);
    this.updatePortal(dt, playing);
    if (this.race) this.updateRace(dt, playing);
    if (this.tutorial && playing) this.updateTutorial(this.realDt);
    this.playerBolts.update(dt, this.time);
    this.enemyBolts.update(dt, this.time);
    if (playing) { this.collideBolts(); this.updateStory(dt); }
    this.ships = this.ships.filter(s => s.alive || (this.removeShip(s), false));

    this.station.update(dt, this.time);

    this.particles.update(dt, 0);
    this.shockwaves.update(dt, 0);
    this.flashes.update(dt, 0);
    this.debris.update(dt, 0);
    for (const l of this.lights) l.intensity = Math.max(0, l.intensity - dt * l.userData.decay);

    this.updateCamera(dt);
    this.updateDust();
    this.updateHyper(dt);
    this.env.update(dt, this.time, 0, this.player.speed, this.camera, this.renderer.getPixelRatio(), 0);
    this.grade.lerp(this.gradeTarget, 1 - Math.exp(-dt * 1.5));
    this.updatePost(dt);
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.08; this.updateHud(); }
  }

  private updateArrival(dt: number) {
    if (this.arrival <= 0) return;
    this.arrival = Math.max(0, this.arrival - dt / 2.1);
    if (!this.dropped && this.arrival < 0.42) {
      this.dropped = true;
      this.flashFx = 0.5;
      this.trauma = Math.min(1, this.trauma + 0.45);
      this.shockwaves.spawn(this.player.pos, 40, [1.4, 2.6, 6], 0.8, this.camera.position);
      gsfx.boost();
      gsfx.explosion(1.5);
    }
    if (this.arrival === 0) this.store.set({ arriving: false });
  }

  // ===========================================================================
  // Player
  // ===========================================================================
  private resetPlayer(pos: THREE.Vector3, facing: THREE.Vector3) {
    const p = this.player;
    p.pos.copy(pos);
    this.m1.lookAt(facing.clone().normalize(), this.ZERO, this.UP);
    p.quat.setFromRotationMatrix(this.m1);
    p.speed = 70; p.throttle = 0.55;
    p.vel.set(0, 0, 1).applyQuaternion(p.quat).multiplyScalar(p.speed);
    p.hull = p.maxHull; p.shield = 100; p.heat = 0; p.overheated = false; p.energy = 1;
    p.missiles = START_MISSILES; p.alive = true; p.invuln = 2; p.lockT = 0; p.hurtSaid = false;
    p.pitchRate = p.rollRate = p.yawRate = 0;
    this.playerRoot.visible = true;
    this.playerInst.mat.color.copy(p.baseColor);
    this.playerRoot.position.copy(p.pos);
    this.playerRoot.quaternion.copy(p.quat);
    this.camQ.copy(p.quat);
    this.camPos.copy(p.pos).add(this.v1.set(0, 6, -30).applyQuaternion(p.quat));
  }

  private updatePlayer(dt: number, playing: boolean) {
    const p = this.player;
    const keys = this.input.keys;
    if (!p.alive) {
      p.deathT += dt;
      return;
    }
    if (this.race && !this.race.started) { this.raceGrid(dt); return; }
    this.fly(dt, playing);
    if (this.route) this.trackRoute(dt, playing);

    // Engines: the exhaust grows with the throttle, surges as you accelerate, and burns white on boost
    const accel = (p.speed - this.prevSpeed) / Math.max(dt, 1e-3) / 60;
    this.prevSpeed = p.speed;
    const burn = p.boosting ? 1 : this.arrival > 0 || this.hyper.on ? 0.8 : 0;
    driveEngines(this.playerInst, this.playerTemplate.length, this.time, dt, p.throttle, burn, accel, p.hull < 25 ? 0.6 + 0.4 * Math.random() : 1);
    const power = 0.6 + p.throttle * 0.9 + burn * 1.6;
    for (const t of this.playerTrails) t.trail.update(this.v4.copy(t.local).applyQuaternion(p.quat).add(p.pos), this.camera.position, 0.35 + power * 0.35);
    sfx('engine', clamp((p.speed - 30) / 170, 0, 1), p.boosting) || this.music.setEngine(clamp((p.speed - 30) / 170, 0, 1));
    if (p.boosting !== this.wasBoosting) { this.wasBoosting = p.boosting; sfx(p.boosting ? 'boostStart' : 'boostEnd'); }
    sfx('lockTone', playing && !this.race ? (p.lockT >= 1 ? 'locked' : p.lockT > 0.05 ? 'locking' : 'none') : 'none');

    // Shields don't recharge on their own: blue crystals top them up (see updateCrystals)
    p.invuln = Math.max(0, p.invuln - dt);
    this.flareCd = Math.max(0, this.flareCd - dt);
    // Flares and missiles both come back on their own (crystals just speed it up)
    if (p.flares < 3) { this.flareT += dt; if (this.flareT > FLARE_RECHARGE) { this.flareT = 0; p.flares++; } } else this.flareT = 0;
    if (p.missiles < MAX_MISSILES) { this.missileT += dt; if (this.missileT > MISSILE_RECHARGE) { this.missileT = 0; p.missiles++; } } else this.missileT = 0;
    if (this.time < this.lockWarnUntil && this.time > this.incomingBeep) { this.incomingBeep = this.time + 0.18; gsfx.lock(); }
    this.shieldMat.uniforms.uHit.value = Math.max(0, this.shieldMat.uniforms.uHit.value - dt * 2.5);
    this.shieldMat.uniforms.uTime.value = this.time;
    this.shieldMesh.visible = this.shieldMat.uniforms.uHit.value > 0.01;

    // Weapons
    p.fireCd -= dt;
    p.missileCd -= dt;
    const firing = playing && (this.input.firing || keys.has(' ') || keys.has('x'));
    if (firing && p.fireCd <= 0) this.firePlayerLaser();

    // Missile lock on the current target
    this.updateLock(dt);

    // Damage you can see
    this.shipDamageFx(p.pos, p.quat, this.playerTemplate.hardpoints, 1 - p.hull / p.maxHull, dt, p, this.playerInst.mat, p.baseColor, 0);

    // Collisions with the world
    if (playing && p.invuln <= 0) this.collidePlayerWorld(dt);

    // Zone boundary: you can't fly off to the planet; past the edge the autopilot swings you back
    // round in a smooth arc (no stopping dead)
    const out = !this.route && !this.portal && !this.race && p.pos.distanceTo(this.zoneCenter) > ARENA;
    this.outOfBoundsT = out ? this.outOfBoundsT + dt : 0;
    if (out && this.outOfBoundsT > 2.5 && playing) {
      const back = this.v3.copy(this.zoneCenter).sub(p.pos).normalize();
      this.m1.lookAt(back, this.ZERO, this.UP);
      this.q1.setFromRotationMatrix(this.m1);
      p.quat.rotateTowards(this.q1, dt * 1.4);
    }

    if (playing && p.hull < p.maxHull * 0.35 && !p.hurtSaid) { p.hurtSaid = true; this.say([LINES.hurt[Math.random() < 0.5 ? 0 : 2]]); }
    if (p.hull > p.maxHull * 0.7) p.hurtSaid = false;
  }

  // ===========================================================================
  // Flight: GTA V-style jet handling (see HANDLING). Hold W (or RT) for thrust; let go and the engine
  // winds back to cruise; S (LT) brakes. The arrow keys / numpad 8-5-4-6 and the left stick pitch and
  // roll as in GTA (pushing forward dives; I inverts it); A/D (LB/RB) work the weaker rudder. Bank and
  // the ship turns by itself; centre the stick and the wings roll back level.
  // The mouse aims instead, as in a shooter: moving it turns the nose by an amount in proportion to
  // how far you moved it, and only that far (within the ship's turn rates), so the ship goes where
  // you point it and stops there. No drift, no runaway banking, and fine corrections are easy.
  // ===========================================================================
  private fly(dt: number, playing: boolean) {
    const p = this.player, keys = this.input.keys, H = HANDLING;
    const fwd = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
    const up = this.v2.set(0, 1, 0).applyQuaternion(p.quat);
    const left = this.v3.set(1, 0, 0).applyQuaternion(p.quat); // three's +X is the left wing when the nose points down +Z
    const bank = Math.atan2(left.y, up.y); // + when the right wing is down
    let pitch = 0, roll = 0, yaw = 0, thrust = 0, brake = 0;
    if (playing) {
      const k = (...names: string[]) => names.some(n => keys.has(n));
      let sx = this.input.stickX, sy = this.input.stickY;
      if (k('arrowleft', '4')) sx = -1;
      if (k('arrowright', '6')) sx = 1;
      if (k('arrowup', '8')) sy = 1;
      if (k('arrowdown', '5')) sy = -1;
      const dz = (v: number) => (Math.abs(v) < 0.08 ? 0 : clamp(v, -1, 1));
      roll = dz(sx);
      pitch = dz(sy) * (this.invertPitch ? 1 : -1); // + = nose up
      if (this.touch && this.input.touchStick) {
        // Touch: arcade controls, like mobile flight games. Push the stick the way you want to go:
        // left and right turn (the ship banks into the turn by itself), up climbs, down dives, and it
        // never rolls over. (The GTA-style roll stick is for keyboards and controllers.)
        const tx = dz(this.input.stickX), ty = dz(this.input.stickY) * (this.invertPitch ? -1 : 1);
        this.mouseAim.yaw = clamp(this.mouseAim.yaw + tx * MOUSE_YAW_RATE * 1.15 * dt, -0.35, 0.35);
        this.mouseAim.pitch = clamp(this.mouseAim.pitch - ty * MOUSE_PITCH_RATE * dt, -0.35, 0.35);
        roll = 0;
        pitch = 0;
      }
      yaw = (k('d') ? 1 : 0) - (k('a') ? 1 : 0);
      thrust = k('w') ? 1 : Math.max(this.input.padThrottle, this.touch ? 0.8 : 0); // touch has no throttle: fly fast, BOOST to close in
      brake = k('s') || this.input.touchBrake ? 1 : this.input.padBrake;
    } else if (this.phase === 'cutscene' && this.route) {
      // Autopilot during cutscenes: follow the route at a steady pace
      const aim = this.route.path.point(this.route.s + 260, 0, 0, this.v4).sub(p.pos).normalize();
      this.m1.lookAt(aim, this.ZERO, this.UP);
      p.quat.rotateTowards(this.q1.setFromRotationMatrix(this.m1), dt * 0.9);
    }

    // Speed: thrust builds while held, falls back to cruise when released
    p.boosting = playing && this.input.boost && p.energy > 0.02;
    p.energy = clamp(p.energy + (p.boosting ? -BOOST_DRAIN / this.ship.boostCap : BOOST_REGEN) * dt, 0, 1);
    const sm = this.ship.speedMul;
    const cutscene = this.phase === 'cutscene';
    const target = this.phase === 'title' ? 14 : this.jumpSpool > 0 ? 300 : cutscene ? H.cruise * (this.flags.down ? 0.6 : 1)
      : p.boosting ? H.boost * this.ship.boostMul
      : brake > 0 ? THREE.MathUtils.lerp(H.cruise, H.brake, brake) * sm
      : THREE.MathUtils.lerp(H.cruise, H.max, thrust) * sm;
    const ringBurst = this.race && this.race.burst > 0 && playing ? 75 : 0; // a ring's burst of speed
    const rate = target > p.speed ? (p.boosting ? 1.5 : H.thrust * (0.4 + thrust * 0.6)) * this.ship.accel : brake > 0 ? 1.8 : H.fallOff;
    p.speed += (target + ringBurst - p.speed) * (1 - Math.exp(-dt * (ringBurst ? Math.max(rate, 2.2) : rate)));
    p.throttle = clamp((p.speed - H.brake) / (H.max - H.brake), 0, 1);

    // Rotation: rates chase the stick (vecTurnRes); authority grows with airspeed
    const auth = clamp(p.speed / 150, 0.55, 1.1) * (p.boosting ? 0.8 : 1) * this.ship.agility;
    const kk = 1 - Math.exp(-dt * H.turnRes);
    const level = playing && roll === 0 && Math.abs(bank) < 1.75 ? -bank * H.rollStab : 0;
    p.pitchRate += (pitch * H.pitch * auth - p.pitchRate) * kk;
    p.rollRate += (roll * H.roll * auth + level - p.rollRate) * kk;
    p.yawRate += (yaw * H.yaw * auth - p.yawRate) * kk;
    let aimYawRate = 0;
    if (playing || this.phase === 'title') {
      // Local axes: nose up is negative about X, yaw right negative about Y, roll right positive about Z
      this.q1.setFromEuler(this.euler.set(-p.pitchRate * dt, -p.yawRate * dt, p.rollRate * dt, 'YXZ'));
      p.quat.multiply(this.q1);
      // Form lift: banked, the heading swings round towards the low wing
      const lift = -Math.sin(bank) * H.formLift * clamp(up.y * 1.6, 0, 1) * auth;
      p.quat.premultiply(this.q1.setFromAxisAngle(this.UP, lift * dt));
      // Mouse aim: use up what the mouse asked for, as fast as the ship can turn
      const ma = this.mouseAim;
      if (playing && (ma.yaw || ma.pitch)) {
        const take = 1 - Math.exp(-dt * 14);
        const dy = clamp(ma.yaw * take, -MOUSE_YAW_RATE * auth * dt, MOUSE_YAW_RATE * auth * dt);
        const dp = clamp(ma.pitch * take, -MOUSE_PITCH_RATE * auth * dt, MOUSE_PITCH_RATE * auth * dt);
        ma.yaw -= dy; ma.pitch -= dp;
        if (Math.abs(ma.yaw) < 1e-4) ma.yaw = 0;
        if (Math.abs(ma.pitch) < 1e-4) ma.pitch = 0;
        p.quat.multiply(this.q1.setFromAxisAngle(this.v4.set(1, 0, 0), -dp));
        // Left/right turns about the world's vertical (so the horizon stays put), unless you're
        // pointing straight up or down
        const vertical = Math.abs(this.v4.set(0, 0, 1).applyQuaternion(p.quat).y) > 0.92;
        if (vertical) p.quat.multiply(this.q1.setFromAxisAngle(this.v4.set(0, 1, 0), -dy));
        else p.quat.premultiply(this.q1.setFromAxisAngle(this.UP, -dy));
        aimYawRate = dy / Math.max(dt, 1e-3);
      }
    }
    p.quat.normalize();

    // The velocity follows the nose with a little lag, so hard turns slide
    fwd.set(0, 0, 1).applyQuaternion(p.quat);
    p.vel.lerp(this.v4.copy(fwd).multiplyScalar(p.speed), 1 - Math.exp(-dt * H.sideSlip));
    this.prevPos.copy(p.pos);
    if (this.hold && this.phase === 'cutscene') {
      // held in place (engines still running) while the act's ending plays
      p.pos.copy(this.hold.pos); p.quat.copy(this.hold.quat); p.speed = this.hold.speed;
      p.vel.copy(fwd.set(0, 0, 1).applyQuaternion(p.quat)).multiplyScalar(p.speed);
    } else p.pos.addScaledVector(p.vel, dt);
    this.playerRoot.position.copy(p.pos);
    this.playerRoot.quaternion.copy(p.quat);
    // The model leans into mouse turns and rudder, and nods with pitch (visual only)
    this.aimBank += (clamp(aimYawRate * 0.4, -0.7, 0.7) - this.aimBank) * (1 - Math.exp(-dt * 6));
    this.bank.rotation.set(-p.pitchRate * 0.03, 0, this.aimBank + p.yawRate * 0.18);
  }

  // ===========================================================================
  // Pursuit: every act is a chase. The target flies a route that only bends gently (Star Fox's
  // on-rails levels, the Star Wars trench run, Ace Combat's pursuit missions), through the thick of
  // an asteroid field. The route is invisible and you fly freely: keep him in range, or he's gone.
  // He's quicker than your cruise and slower than full throttle, so you have to work the throttle,
  // and boost to close in. Enemies stay ahead of you, so you never have to turn round.
  // ===========================================================================
  private fieldSpot(d: Float32Array, k: number, along: number) {
    const R = this.route!;
    d[k] = along;
    if (R.cfg.walls === 'canyon') {
      d[k + 1] = wallAngle(); d[k + 2] = 230 + Math.random() * 170; d[k + 3] = 14 + Math.pow(Math.random(), 1.5) * 40;
    } else {
      // A belt: dense near the route (but leaving it clear for the chase), thinning out further away,
      // with the big boulders out on the edges
      const r = 100 + Math.pow(Math.random(), 1.5) * 1100; // the belt crowds in near the lane
      d[k + 1] = Math.random() * Math.PI * 2; d[k + 2] = r;
      const big = r > 380 && Math.random() < 0.16;
      d[k + 3] = big ? 45 + Math.random() * 75 : 4 + Math.pow(Math.random(), 2.2) * 30;
    }
  }

  private startRoute(cfg: ChaseAct) {
    this.endRoute();
    const path = new ChasePath(cfg.start, cfg.yaw, cfg.seed, cfg.calm);
    this.hazeColor.value.setRGB(cfg.haze[0], cfg.haze[1], cfg.haze[2]);
    const walls: THREE.InstancedMesh[] = [], wallData: Float32Array[] = [], rockCol: Float32Array[] = [], rockHp: Float32Array[] = [];
    this.route = { path, cfg, f: newFrame(), s: 0, qs: 320, qSpeed: cfg.pace, dist: 320, farT: 0, nextObs: 700, walls, wallData, rockCol, rockHp };
    path.frame(0, this.route.f);
    const per = Math.round(cfg.rocks * (this.low ? 0.6 : 1));
    const total = per * this.assets.rockGeos.length;
    this.assets.rockGeos.forEach((geo, m) => {
      const mesh = new THREE.InstancedMesh(geo, this.corridorMat(), per);
      mesh.frustumCulled = false;
      const data = new Float32Array(per * 4); // along, angle, radius, scale
      const hp = new Float32Array(per);
      for (let i = 0; i < per; i++) { this.fieldSpot(data, i * 4, ((i * this.assets.rockGeos.length + m) / total) * FIELD_LEN - 300); hp[i] = rockToughness(data[i * 4 + 3]); }
      walls.push(mesh);
      wallData.push(data);
      rockCol.push(new Float32Array(per * 4));
      rockHp.push(hp);
      this.scene.add(mesh);
    });
    this.layoutField(true);
  }

  private endRoute() {
    if (!this.route) return;
    this.route.walls.forEach(m => { this.scene.remove(m); m.dispose(); });
    this.route = null;
  }

  /** Is a rock of radius r at p overlapping a big structure (the relay station, the Voyager probe, the
   *  dreadnought)? Asteroids must never be drawn through them. */
  private insideStructure(p: THREE.Vector3, r: number) {
    if (p.distanceTo(STATION_POS) < (this.station?.radius ?? 700) + r + 60) return true;
    if (this.race && p.distanceTo(this.race.gate.position) < 200 + r) return true;
    const vg = this.props?.voyager;
    if (vg && vg.parent && p.distanceTo(vg.position) < 70 + r) return true;
    const D = this.dread;
    if (D) {
      D.group.updateMatrixWorld();
      const c = this.ca.setFromMatrixPosition(D.group.matrixWorld);
      if (p.distanceTo(c) < (this.dreadR ??= new THREE.Box3().setFromObject(D.group).getBoundingSphere(new THREE.Sphere()).radius) + r + 40) return true;
    }
    return false;
  }

  /** A pilot's line round the rocks: looking well ahead (about 1.6 s), it works out how far off its
   *  planned line (x, y across the route at `along`) it has to be to clear every rock coming up, and
   *  eases over to that smoothly (a spring, so it banks round them like a pro instead of being shoved
   *  about). The result goes in offX / offY. The clearance is measured from the planned line, not from
   *  where it's swerved to, so it never flip-flops. */
  private offX = 0; private offY = 0;
  private hzFrame = newFrame();
  private clearLine(s: Ship, along: number, x: number, y: number, dt: number) {
    const R = this.route;
    this.offX = x; this.offY = y;
    if (!R) return;
    const rad = this.lib[s.kind].length * 0.5 + 8;
    const look = Math.max(180, s.speed * 1.6);
    let tx = 0, ty = 0;
    const consider = (os: number, ox: number, oy: number, or: number) => {
      const ds = os - along, span = or + rad;
      if (ds < -span - 80 || ds > look) return;
      const need = or + rad + 14;
      let dx = x - ox, dy = y - oy;
      let d = Math.hypot(dx, dy);
      if (d >= need) return;
      if (d < 1) { dx = -ox || 1; dy = -oy; d = Math.hypot(dx, dy) || 1; } // dead centre: go round the side nearer the middle of the lane
      // eased in as it comes up (fully clear well before it's alongside) and eased out once it's past
      const ramp = (a: number) => a * a * (3 - 2 * a);
      const w = ds > look * 0.45 ? ramp(clamp((look - ds) / (look * 0.55), 0, 1)) : ds < -span ? ramp(clamp(1 + (ds + span) / 80, 0, 1)) : 1;
      tx += dx / d * (need - d) * w; ty += dy / d * (need - d) * w;
    };
    for (let m = 0; m < R.wallData.length; m++) {
      const d = R.wallData[m], col = R.rockCol[m];
      for (let k = 0; k < d.length; k += 4) {
        if (col[k + 3] <= 0) continue;
        const r = d[k + 2];
        if (r > 400) continue; // out in the belt, nowhere near anyone's line
        consider(d[k], Math.cos(d[k + 1]) * r, Math.sin(d[k + 1]) * r * 0.62, col[k + 3]);
      }
    }
    for (const h of this.hazards) {
      if (!h.alive || h.s === undefined || h.s < along - 60 || h.s > along + look) continue;
      const f = R.path.frame(h.s, this.hzFrame);
      const rel = this.ca.copy(h.pos).sub(f.pos);
      consider(h.s, rel.dot(f.right), rel.dot(f.up), h.r);
    }
    const len = Math.hypot(tx, ty);
    if (len > 170) { tx *= 170 / len; ty *= 170 / len; }
    // a critically damped spring (smooth in position and velocity: it banks into the swerve and out)
    const dodge = (s.dodge ??= new THREE.Vector3()), dv = (s.dodgeV ??= new THREE.Vector3());
    const om = 3.2, h = Math.min(dt, 0.05);
    dv.x += (om * om * (tx - dodge.x) - 2 * om * dv.x) * h; dv.y += (om * om * (ty - dodge.y) - 2 * om * dv.y) * h;
    dodge.x += dv.x * h; dodge.y += dv.y * h;
    this.offX = x + dodge.x; this.offY = y + dodge.y;
  }

  // Rocks behind you are recycled to the far end of the field
  private layoutField(all: boolean) {
    const R = this.route!;
    const o = this.wallObj;
    R.walls.forEach((mesh, m) => {
      const d = R.wallData[m], col = R.rockCol[m];
      let changed = all;
      for (let i = 0; i < mesh.count; i++) {
        const k = i * 4;
        if (d[k] < R.s - 300) { this.fieldSpot(d, k, d[k] + FIELD_LEN); R.rockHp[m][i] = rockToughness(d[k + 3]); changed = true; }
        else if (!all) continue;
        const ang = d[k + 1], r = d[k + 2];
        R.path.point(d[k], Math.cos(ang) * r, Math.sin(ang) * r * 0.62, o.position);
        o.rotation.set(ang * 3.1, ang * 1.7 + d[k] * 0.01, ang);
        // never inside the station, a wreck or the dreadnought: a rock that would be is left out
        const blocked = this.insideStructure(o.position, d[k + 3]);
        o.scale.setScalar(blocked ? 0 : d[k + 3]);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        col[k] = o.position.x; col[k + 1] = o.position.y; col[k + 2] = o.position.z; col[k + 3] = blocked ? 0 : d[k + 3] * 0.86;
      }
      if (changed) mesh.instanceMatrix.needsUpdate = true;
    });
  }

  private trackRoute(dt: number, playing: boolean) {
    const R = this.route!;
    const p = this.player;
    // Where you are along the route: your position projected onto it (a few Newton steps)
    for (let i = 0; i < 4; i++) {
      const f = R.path.frame(R.s, R.f);
      const ds = clamp(this.v1.copy(p.pos).sub(f.pos).dot(f.tan), -400, 400);
      R.s = Math.max(0, R.s + ds);
      if (Math.abs(ds) < 0.5) break;
    }
    R.path.frame(R.s, R.f);
    this.rsSpeed += ((R.s - this.lastS) / Math.max(dt, 1e-3) - this.rsSpeed) * (1 - Math.exp(-dt * 6));
    this.lastS = R.s;
    this.layoutField(false);
    // Loose rocks drifting near the route ahead: shoot them or fly round them
    while (R.nextObs < R.s + 1500) {
      const n = Math.random() < 0.32 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const r = rnd(8, 17);
        const mesh = new THREE.Mesh(this.assets.rockGeos[Math.floor(Math.random() * this.assets.rockGeos.length)], this.corridorMat());
        mesh.scale.setScalar(r);
        R.path.point(R.nextObs + i * 30, rnd(-100, 100), rnd(-55, 55), mesh.position); // in the lane: dodge or shoot
        if (this.insideStructure(mesh.position, r)) continue; // (never inside the station or a ship)
        mesh.rotation.set(rnd(0, 6), rnd(0, 6), 0);
        this.scene.add(mesh);
        this.hazards.push({ mesh, pos: mesh.position, vel: new THREE.Vector3(rnd(-6, 6), rnd(-4, 4), rnd(-6, 6)), r, hp: 3, alive: true, spin: new THREE.Vector3(rnd(-0.5, 0.5), rnd(-0.5, 0.5), 0), s: R.nextObs + i * 30 });
      }
      R.nextObs += rnd(R.cfg.gap[0], R.cfg.gap[1]);
    }
    // The target: quicker than your cruise, slower than full throttle. Right on his tail he guns it
    // (you can't overtake him); far behind he eases off a little, so a good boost can win it back.
    const q = this.quarry;
    if (q && q.alive && q.dying < 0 && this.hunt.phase === 'lieutenants') {
      // He's run: far ahead, out of sight and out of reach until his lieutenants are dealt with
      R.qSpeed = p.speed + 220;
      R.qs = Math.min(R.qs + R.qSpeed * dt, R.s + 2600);
      R.dist = q.pos.distanceTo(p.pos);
      R.farT = 0;
      q.obj.visible = R.qs - R.s < 1400;
    } else if (q && q.alive && q.dying < 0) {
      R.dist = q.pos.distanceTo(p.pos);
      const gap = R.qs - R.s;
      let v = R.cfg.pace;
      if (this.tutorial) v = Math.max(60, p.speed + (380 - gap) * 0.8); // training: he waits for you
      if (gap < CLOSEST) v = Math.max(v, p.speed + 10 + (CLOSEST - gap) * 1.2);
      else if (gap > 600) v -= Math.min(50, (gap - 600) * 0.1); // drop too far back and he eases off so you can catch up
      if (!playing) v = gap < 300 ? Math.max(R.cfg.pace, p.speed + 25) : p.speed;
      R.qSpeed += (v - R.qSpeed) * (1 - Math.exp(-dt * (gap < CLOSEST ? 3 : 1.5)));
      R.qs += R.qSpeed * dt;
      if (playing && !this.tutorial) {
        R.qs = Math.max(R.qs, R.s + CLOSEST * 0.6); // never right on top of him along the route...
        const real = q.pos.distanceTo(p.pos); // ...or in a straight line (cutting the corners)
        if (real < CLOSEST * 0.6) R.qs += (CLOSEST * 0.6 - real) * Math.min(1, dt * 5);
      }
      if (playing && !this.actDone && !this.tutorial) R.farT = R.dist > ESCAPE_DIST ? R.farT + dt : Math.max(0, R.farT - dt * 2);
    }
  }

  // An enemy in the pursuit: the target, or an escort flying in loose formation just behind him
  // (`lead` sets how far back in the formation), still well ahead of you
  private escortAlong(lead: number, t: number) { return this.route!.qs - 20 - lead * 70 + 25 * Math.sin(t * 0.4); }

  private spawnChaser(kind: AiKind, role: 'target' | 'escort', ox = 0, oy = 0, lead = 0.6, ahead = 0) {
    const R = this.route!;
    const along = (role === 'target' ? R.qs : this.escortAlong(lead, this.time)) + ahead;
    const pos = R.path.point(along, ox, oy, new THREE.Vector3());
    const s = this.spawnShip(kind, 'enemy', pos, R.path.tangent(along, new THREE.Vector3()), 'chase');
    s.chase = { role, ox, oy, lead };
    s.jink.x = Math.random() * 10;
    return s;
  }

  // The Lattice Key's courier pod: a bright capsule that streaks away and jumps
  private launchPod(from: THREE.Vector3, vel: THREE.Vector3, jumpAfter = 1.9) {
    this.removePod();
    const pod = glowSprite(this.assets, hdr(1.4, 3.4, 6), 18);
    pod.position.copy(from);
    this.scene.add(pod);
    this.pod = pod;
    this.podVel.copy(vel);
    this.podT = -jumpAfter;
  }

  private updatePod(dt: number) {
    const pod = this.pod;
    if (!pod) return;
    const P = this.podInto;
    if (P) {
      // Streaks straight into the wormhole, faster and faster, and is gone into it
      const to = this.v1.copy(P.group.position).sub(pod.position);
      const d = to.length();
      const sp = Math.min(1500, this.podVel.length() + 700 * dt);
      this.podVel.copy(to.normalize()).multiplyScalar(sp);
      const prev = this.v2.copy(pod.position);
      pod.position.addScaledVector(this.podVel, Math.min(dt, d / sp));
      pod.scale.setScalar(18 * clamp(d / 120, 0.25, 1));
      if (d < 20 || P.passedThrough(prev, pod.position)) {
        this.flashes.spawn(P.group.position, 300, [3, 6, 12], 0.6);
        this.shockwaves.spawn(P.group.position, 200, [1, 2, 4], 0.7, this.camera.position);
        sfx('portalEnter') || gsfx.boost();
        this.removePod();
        this.podInto = null;
        P.setTarget(0.8); // and the wormhole starts to close behind it
      }
      return;
    }
    this.podT += dt;
    this.podVel.multiplyScalar(1 + dt * 1.4);
    pod.position.addScaledVector(this.podVel, dt);
    if (this.podT > 0 && this.podT < 50) {
      this.flashes.spawn(pod.position, 260, [3, 6, 12], 0.5);
      this.shockwaves.spawn(pod.position, 140, [1, 2, 4], 0.6, this.camera.position);
      gsfx.boost();
      this.removePod();
    }
  }

  private removePod() {
    this.podInto = null;
    if (!this.pod) return;
    this.scene.remove(this.pod);
    (this.pod.material as THREE.SpriteMaterial).dispose();
    this.pod = null;
  }

  // Guns: hold to fire, as long as you like. Both cannons converge on the crosshair (at the target's
  // range when it's ahead), with a little aim assist onto the lead pip.
  private firePlayerLaser() {
    const p = this.player;
    p.fireCd = 0.085 / this.ship.fireRate;
    const t = this.playerTemplate;
    const m = t.muzzles[p.muzzle++ % 2];
    const origin = this.v1.copy(m).applyQuaternion(p.quat).add(p.pos);
    const dir = this.v2.set(0, 0, this.aimDist).applyQuaternion(p.quat).add(p.pos).sub(origin).normalize();
    const tg = this.target;
    if (tg && this.isHostile(tg) && tg.alive) {
      const lead = this.leadPoint(tg, this.v3);
      const want = this.v4.copy(lead).sub(origin).normalize();
      const assist = THREE.MathUtils.degToRad(this.touch ? 8 : 4);
      if (dir.angleTo(want) < assist) dir.copy(want);
    }
    const v = this.v3.copy(dir).multiplyScalar(BOLT_SPEED).add(p.vel);
    this.playerBolts.spawn(origin, v, 1.6, this.ship.damage);
    this.shots++;
    if (this.shots % 2 === 0) gsfx.laser();
  }

  // Missiles: hold the target in the crosshair and the lock builds (a tightening box and a rising
  // tone, as in GTA); fire once it's LOCKED and the missile chases it down. Fired without a lock, it
  // just flies straight.
  private launchPlayerMissile() {
    const p = this.player;
    if (this.phase !== 'playing' || !p.alive || p.missileCd > 0) return;
    if (p.missiles <= 0) { gsfx.ui(); this.hudFlash('missiles'); return; }
    p.missiles--;
    p.missileCd = 0.45;
    const locked = p.lockT >= 1 && this.target && this.target.alive ? this.target : null;
    const dir = this.v2.set(0, 0, 1).applyQuaternion(p.quat);
    this.spawnMissile(this.v1.set(rnd(-1, 1), -1.2, 2).applyQuaternion(p.quat).add(p.pos), dir.multiplyScalar(p.speed + 60), locked, 'ally');
    gsfx.missile();
    p.lockT = 0; // hold again for the next one
    void locked;
  }

  private updateLock(dt: number) {
    const p = this.player;
    if (!this.target || !this.target.alive || !this.isHostile(this.target)) this.pickTarget(false);
    const t = this.target;
    const fwd = this.v4.set(0, 0, 1).applyQuaternion(p.quat);
    let conv = 450;
    this.onTarget = false;
    if (!t) { p.lockT = 0; this.aimDist += (conv - this.aimDist) * (1 - Math.exp(-dt * 4)); return; }
    const to = this.v3.copy(t.pos).sub(p.pos);
    const d = to.length();
    const ang = fwd.angleTo(to);
    // Guns converge at the target's range while it's roughly ahead
    if (this.isHostile(t) && ang < 0.45 && d < 1200) conv = clamp(d, 120, 1200);
    this.aimDist += (conv - this.aimDist) * (1 - Math.exp(-dt * 4));
    // On target: the lead point sits inside the crosshair
    const lead = this.leadPoint(t, this.v3);
    const leadAng = fwd.angleTo(lead.sub(p.pos));
    this.onTarget = this.isHostile(t) && leadAng < THREE.MathUtils.degToRad(2.5) && d < 1200;
    // Missiles lock like the EMP in NFS Hot Pursuit: hold the lock (E / right mouse / B / MSL) with
    // him in your sights and the lock builds; lose him and it drops; when it completes, it fires
    const before = p.lockT;
    const inSights = this.isHostile(t) && d < 1300 && ang < THREE.MathUtils.degToRad(10);
    if (this.lockHold && inSights && p.missiles > 0 && !this.race) p.lockT = Math.min(1, p.lockT + dt / 1.4);
    else if (this.lockHold && p.lockT > 0) { p.lockT = 0; gsfx.ui(); }
    else p.lockT = 0;
    if (p.lockT > 0 && p.lockT < 1) { this.lockBeep -= dt; if (this.lockBeep <= 0) { this.lockBeep = 0.3 - p.lockT * 0.2; gsfx.ui(); } }
    if (before < 1 && p.lockT >= 1) { gsfx.lock(); this.launchPlayerMissile(); }
  }

  // Pick whatever is closest to the nose (or cycle to the next one)
  private pickTarget(cycle: boolean) {
    const p = this.player;
    const fwd = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
    const cands = this.hostiles().map(t => {
      const to = this.v2.copy(t.pos).sub(p.pos);
      const d = to.length();
      const ang = fwd.angleTo(to);
      // Story targets first: Voss, bombers, torpedoes, generator and reactor cores
      const prio = t.kind === 'voss' ? -1.2 : t.kind === 'torpedo' ? -0.6 : t.kind === 'bomber' ? -0.4 : t.kind === 'core' ? -0.35 : t.kind === 'turret' ? 0.25 : 0;
      return { t, s: ang * 2.2 + d / 1400 + prio };
    }).sort((a, b) => a.s - b.s);
    if (!cands.length) { this.target = null; return; }
    if (cycle && this.target) {
      const i = cands.findIndex(c => c.t === this.target);
      this.target = cands[(i + 1) % cands.length].t;
      this.player.lockT = 0;
      gsfx.ui();
    } else if (!this.target || !this.target.alive || !this.isHostile(this.target)) {
      this.target = cands[0].t;
      this.player.lockT = 0;
    }
  }

  private hostiles(): Target[] {
    const out: Target[] = [];
    for (const s of this.ships) if (s.alive && s.team === 'enemy' && s.dying < 0 && !(s.state === 'vossRetreat') && s.obj.visible) out.push(s);
    for (const t of this.torpedoes) if (t.alive) out.push(t);
    if (this.raceCore?.alive && this.race?.started && !this.race.done && this.raceCore.pos.distanceTo(this.player.pos) < 2600) out.push(this.raceCore);
    if (this.dread && this.dread.alive && this.dread.arriving <= 0) for (const part of this.dread.parts) if (part.alive && this.partTargetable(part)) out.push(part);
    return out;
  }

  private partTargetable(part: Part) {
    if (part.kind === 'turret') return true;
    if (part.role === 'generator') return true;
    return this.act >= 5; // reactor cores open up once the shields are down
  }

  private isHostile(t: Target) {
    if (t.kind === 'torpedo') return true;
    if (t.kind === 'core' || t.kind === 'turret') return this.partTargetable(t as Part);
    if (t.kind === 'station') return false;
    return (t as Ship).team === 'enemy';
  }

  private leadPoint(t: Target, out: THREE.Vector3) {
    const p = this.player;
    const tv = 'vel' in t ? (t as Ship).vel : this.ZERO;
    out.copy(t.pos);
    for (let i = 0; i < 2; i++) {
      const time = out.distanceTo(p.pos) / BOLT_SPEED;
      out.copy(t.pos).addScaledVector(this.v4.copy(tv).sub(p.vel), time);
    }
    return out;
  }

  private damagePlayer(amount: number, from: THREE.Vector3) {
    const p = this.player;
    if (!p.alive || p.invuln > 0 || this.phase !== 'playing') return;
    amount *= this.diff.dmg;
    p.shieldDelay = 3.2;
    p.damageTaken += amount;
    this.hitDir.copy(from).sub(p.pos).normalize();
    this.hitDirT = 1;
    if (p.shield > 0) {
      p.shield -= amount * 1.1;
      const local = this.v1.copy(from).sub(p.pos).applyQuaternion(this.q1.copy(p.quat).invert()).normalize();
      this.shieldMat.uniforms.uHitDir.value.copy(local);
      this.shieldMat.uniforms.uHit.value = 1;
      if (p.shield < 0) { p.hull += p.shield * 0.6; p.shield = 0; if (this.time > (this.barkAt.shield ?? -99)) { this.barkAt.shield = this.time + 25; this.say([LINES.hurt[1]]); } }
      gsfx.shieldHit();
    } else {
      p.hull -= amount;
      this.damageFx = Math.min(1, this.damageFx + 0.45);
      this.trauma = Math.min(1, this.trauma + 0.3);
      gsfx.hullHit();
      // Sparks fly off a random panel
      const hp = this.playerTemplate.hardpoints[Math.floor(Math.random() * this.playerTemplate.hardpoints.length)];
      const at = this.v2.copy(hp).applyQuaternion(p.quat).add(p.pos);
      this.particles.burst(at, 16, 26, SPARKS, 0.5, 0.5, { drag: 1, inherit: p.vel });
      this.debris.burst(at, 3, 12, 0.4, [1, 1, 1], p.vel);
    }
    this.store.set({ damageTick: this.store.get().damageTick + 1 });
    if (p.hull <= 0) this.killPlayer();
  }

  private killPlayer() {
    const p = this.player;
    p.hull = 0;
    p.alive = false;
    p.deathT = 0;
    // The ship breaks apart: burning pieces tumble away, with secondary blasts, in slow motion,
    // and the camera circles the wreck before the debrief
    this.playerRoot.updateMatrixWorld(true);
    const w = makeWreck(this.playerTemplate, this.playerInst, this.playerInst.group.matrixWorld, p.vel, 11);
    this.scene.add(w.group);
    this.wrecks.push(w);
    this.deathWreck = w;
    this.explode(p.pos, 1.5, 'fire', this.v1.copy(p.vel).multiplyScalar(0.5));
    this.playerRoot.visible = false;
    this.trauma = 0.8;
    this.flashFx = 0.25;
    this.slowUntil = this.realTime + 1.5;
    this.input.firing = false;
    this.store.set({ dying: true });
    sfx('shipBreakup') || gsfx.explosion(4);
    gsfx.gameOver();
    window.setTimeout(() => { this.store.set({ dying: false }); this.fail('Your fighter was shot down.'); }, 3600);
  }

  // A field rock is smashed (shot or rammed): it bursts into tumbling chunks and dust and is gone
  // until the field recycles it far ahead
  private breakFieldRock(mi: number, i: number) {
    const R = this.route;
    if (!R) return;
    const col = R.rockCol[mi], k = i * 4, r = col[k + 3];
    if (r <= 0) return;
    const at = this.v4.set(col[k], col[k + 1], col[k + 2]);
    const size = clamp(r / 22, 0.4, 3);
    this.debris.burst(at, Math.round(clamp(r * 0.8, 6, 34)), 14 + r * 0.7, clamp(r * 0.16, 0.6, 6), [0.62, 0.54, 0.48]);
    this.particles.burst(at, Math.round(16 + size * 20), 10 + r * 0.5, SMOKE, 2 + r * 0.25, 1.6, { grow: 2, drag: 1.4 });
    this.particles.burst(at, Math.round(10 + size * 10), 30 + r, SPARKS, 0.5, 0.5, { drag: 1 });
    this.flashes.spawn(at, 6 + r * 0.6, [2.4, 1.6, 1.0], 0.2);
    this.trauma = Math.min(1, this.trauma + clamp(0.25 - at.distanceTo(this.player.pos) / 2000, 0, 0.25) * size);
    gsfx.rock(Math.min(3, 0.8 + size));
    col[k + 3] = 0;
    R.wallData[mi][k + 3] = 0;
    R.walls[mi].setMatrixAt(i, HIDDEN);
    R.walls[mi].instanceMatrix.needsUpdate = true;
    this.addScore(Math.round(10 + r), at);
  }

  private collidePlayerWorld(dt: number) {
    const p = this.player;
    const hit = (normal: THREE.Vector3, severity: number) => {
      p.vel.reflect(normal).multiplyScalar(0.4);
      p.pos.addScaledVector(normal, 6);
      p.speed *= 0.4;
      this.damagePlayer(severity, this.v3.copy(p.pos).sub(normal));
      this.trauma = 1;
      this.particles.burst(p.pos, 30, 30, SPARKS, 0.6, 0.6, { drag: 1 });
      gsfx.explosion(1);
    };
    // The chase's asteroid field: glance off and lose speed (and ground on the target)
    const R = this.route;
    if (R) {
      const pr = this.playerTemplate.radius * 0.55;
      for (let mi = 0; mi < R.rockCol.length; mi++) {
        const col = R.rockCol[mi];
        for (let k = 0; k < col.length; k += 4) {
          const r = col[k + 3];
          if (r <= 0) continue;
          const dx = p.pos.x - col[k], dy = p.pos.y - col[k + 1], dz = p.pos.z - col[k + 2], rr = r + pr;
          if (dx * dx + dy * dy + dz * dz > rr * rr) continue;
          // Ram a rock and it shatters, but it hurts (more the bigger it is) and costs you speed
          const severity = 6 + r * 0.35 + p.speed * 0.05;
          this.damagePlayer(severity, this.v3.set(col[k], col[k + 1], col[k + 2]));
          p.speed *= r < 40 ? 0.6 : 0.4;
          p.vel.multiplyScalar(r < 40 ? 0.6 : 0.4);
          this.trauma = Math.min(1, this.trauma + 0.5 + r * 0.008);
          this.breakFieldRock(mi, k / 4);
          p.invuln = Math.max(p.invuln, 0.5);
          this.flags.bumped = 1;
          return;
        }
      }
    }
    // Station
    const sl = this.station.group.worldToLocal(this.v2.copy(p.pos)), pr = this.playerTemplate.radius * 0.5;
    for (const c of this.station.colliders) {
      if (sl.distanceToSquared(c.center) > (c.radius + pr) ** 2) continue;
      hit(this.v1.copy(sl).sub(c.center).normalize().transformDirection(this.station.group.matrixWorld), 25);
      break;
    }
    // Rocks
    if (p.pos.distanceTo(BELT_C) < BELT_R + BELT_T + 80) {
      for (const r of this.rocks) {
        const d = p.pos.distanceTo(r.pos);
        if (d < r.r + 3) { hit(this.v1.copy(p.pos).sub(r.pos).normalize(), 18 + p.speed * 0.12); break; }
      }
    }
    // Dreadnought hull
    const D = this.dread;
    if (D && D.alive && D.arriving <= 0) {
      const local = D.group.worldToLocal(this.v2.copy(p.pos));
      for (const b of D.model.boxes) {
        if (b.distanceToPoint(local) < 3 / DREAD_SCALE) { hit(this.v1.copy(p.pos).sub(D.group.position).normalize(), 30); break; }
      }
    }
    void dt;
  }

  // Smoke, fire and charred paint, growing with damage. Shared by everyone, player included.
  private shipDamageFx(pos: THREE.Vector3, quat: THREE.Quaternion, hardpoints: THREE.Vector3[], dmg: number, dt: number, state: { smokeT: number }, mat: THREE.MeshStandardMaterial, base: THREE.Color, flash: number) {
    // Damage you can see: the paint scorches darker, smoke pours from more and more places, then fire
    // and sparks; a damaged hull also glows faintly red-hot
    const dm = clamp(dmg, 0, 1);
    mat.color.copy(base).multiplyScalar(1 - 0.7 * dm);
    mat.emissive.setRGB(3 * flash + 0.25 * dm * dm, 1.4 * flash + 0.04 * dm * dm, 0.5 * flash);
    (mat.userData.paint as (() => void) | undefined)?.(); // detailed models: pass it on to every material
    if (dmg < 0.2) return;
    state.smokeT -= dt;
    if (state.smokeT > 0) return;
    state.smokeT = dmg > 0.7 ? 0.018 : dmg > 0.45 ? 0.035 : 0.07;
    const hp = hardpoints[Math.floor(Math.random() * Math.min(hardpoints.length, 2 + Math.round(dmg * 8)))];
    const at = this.v4.copy(hp).applyQuaternion(quat).add(pos);
    this.particles.emit(at.x, at.y, at.z, rnd(-2, 2), rnd(-1, 3), rnd(-2, 2), SMOKE[Math.floor(Math.random() * 3)], 1.6 + dmg * 2.6, 1.6, 0.6, 2);
    if (dmg > 0.45) this.particles.emit(at.x, at.y, at.z, rnd(-3, 3), rnd(-3, 3), rnd(-3, 3), FIRE[Math.floor(Math.random() * 3)], 1.4 + dmg * 1.6, 0.4, 1.5, 1, true);
    if (dmg > 0.6 && Math.random() < 0.18) this.particles.burst(at, 6, 22, SPARKS, 0.4, 0.35, { drag: 1 });
  }

  // ===========================================================================
  // Ships (AI)
  // ===========================================================================
  private spawnShip(kind: AiKind, team: Team, pos: THREE.Vector3, facing?: THREE.Vector3, state: AiState = 'engage'): Ship {
    const inst = spawnShip(this.lib, kind, this.assets);
    const spec = AI[kind];
    const quat = new THREE.Quaternion();
    this.m1.lookAt((facing ?? this.v1.copy(STATION_POS).sub(pos)).clone().normalize(), this.ZERO, this.UP);
    quat.setFromRotationMatrix(this.m1);
    inst.group.position.copy(pos);
    inst.group.quaternion.copy(quat);
    this.scene.add(inst.group);
    const hp = kind === 'wingman' ? spec.hp : Math.round(spec.hp * this.diff.hp);
    const s: Ship = {
      kind, team, spec, inst, obj: inst.group, pos: inst.group.position, vel: new THREE.Vector3(0, 0, spec.cruise).applyQuaternion(quat), quat: inst.group.quaternion,
      speed: spec.cruise, hp, maxHp: hp, radius: this.lib[kind].radius, alive: true, dying: -1, spin: 0, state, stateT: 0, target: null,
      goal: new THREE.Vector3(), jink: new THREE.Vector3(), jinkT: 0, fireCd: rnd(0.5, 2), burstLeft: 0, missileCd: rnd(4, 8),
      flares: kind === 'ace' || kind === 'voss' ? 4 : 0, hitFlash: 0, smokeT: 0, hardpoints: this.lib[kind].hardpoints, baseColor: inst.mat.color.clone(), floor: 0, prevSpeed: 0,
      aggroCd: rnd(2, 6), tailT: 0, ribbons: [],
    };
    const t = this.lib[kind];
    const col: RGB = team === 'ally' ? [0.3, 1.2, 0.55] : kind === 'voss' ? [1.7, 0.28, 1.0] : [1.7, 0.55, 0.2];
    const engines = kind === 'voss' || kind === 'bomber' ? t.engines : [t.engines.reduce((acc, e) => acc.add(e), new THREE.Vector3()).divideScalar(t.engines.length)];
    s.ribbons = engines.map(e => { const trail = new Ribbon(16, t.length * 0.022, col, 2.4); trail.reset(pos); this.scene.add(trail.mesh); return { trail, local: e.clone() }; });
    this.ships.push(s);
    return s;
  }

  private removeShip(s: Ship) {
    this.scene.remove(s.obj);
    s.ribbons.forEach(r => { this.scene.remove(r.trail.mesh); r.trail.dispose(); });
    s.inst.mat.dispose();
    s.inst.mats.forEach(m => m.dispose());
    s.inst.flameMat.dispose();
    s.inst.coreMat.dispose();
    s.inst.glows.forEach(g => g.material.dispose());
    if (this.target === s) this.target = null;
  }

  private spawnWingman() {
    if (this.wingman && this.wingman.alive) return;
    this.wingQ.copy(this.player.quat);
    this.wingman = this.spawnShip('wingman', 'ally', this.v1.copy(this.player.pos).add(this.v2.set(-16, 9, -80).applyQuaternion(this.player.quat)), this.v3.set(0, 0, 1).applyQuaternion(this.player.quat), 'escort');
  }

  private shipEngines(s: Ship, dt: number, throttle: number, boost: number) {
    const accel = (s.speed - s.prevSpeed) / Math.max(dt, 1e-3) / 60;
    s.prevSpeed = s.speed;
    driveEngines(s.inst, this.lib[s.kind].length, this.time, dt, throttle, boost, accel, 1, 0.6); // (shorter plumes than yours: a long bright one hides the ship in front of you)
  }

  private updateShip(s: Ship, dt: number, playing: boolean) {
    const spec = s.spec;
    s.stateT += dt;
    s.hitFlash = Math.max(0, s.hitFlash - dt * 6);

    // Death spiral, Star Wars style
    if (s.dying >= 0) {
      s.dying += dt;
      s.obj.rotateZ(s.spin * dt);
      s.obj.rotateX(0.6 * dt);
      s.vel.addScaledVector(this.v1.set(0, 0, 1).applyQuaternion(s.quat), 20 * dt);
      s.pos.addScaledVector(s.vel, dt);
      for (let i = 0; i < 2; i++) {
        const hp = s.hardpoints[Math.floor(Math.random() * s.hardpoints.length)];
        const at = this.v2.copy(hp).applyQuaternion(s.quat).add(s.pos);
        this.particles.emit(at.x, at.y, at.z, rnd(-4, 4), rnd(-4, 4), rnd(-4, 4), FIRE[i % 3], 2.4, 0.45, 1.4, 1.2, true);
        this.particles.emit(at.x, at.y, at.z, rnd(-2, 2), rnd(-2, 2), rnd(-2, 2), SMOKE[i % 3], 3, 1.8, 0.5, 2.5);
      }
      if (s.dying > 1.3) this.destroyShip(s, true);
      return;
    }

    if (s.state === 'scripted') {
      // Moved by a cutscene
      for (const r of s.ribbons) r.trail.update(this.v4.copy(r.local).applyQuaternion(s.quat).add(s.pos), this.camera.position, 0.8);
      return;
    }
    if (!playing && s.team === 'enemy') {
      s.pos.addScaledVector(s.vel, dt);
      return;
    }
    // Pursuit: the target and his escorts fly the route ahead of you
    if (s.lt) { this.updateLieutenant(s, dt); return; }
    if (this.route && s.state === 'chase') { this.updateChaseShip(s, dt); return; }

    if (s === this.wingman && s.state === 'escort') { this.updateWingman(s, dt); return; }

    // ---- Decide ----
    const p = this.player;
    const desired = this.dsr.set(0, 0, 1).applyQuaternion(s.quat);
    let speed = spec.cruise;
    let shootAt: Target | null = null;
    const toPlayer = this.v2.copy(p.pos).sub(s.pos);
    const dPlayer = toPlayer.length();

    switch (s.state) {
      case 'escort': {
        // Wingman: fight the nearest enemy near you, otherwise fly in formation
        // (Juno leaves the target himself to you, and she keeps up however fast you fly)
        // (She holds formation off your left wing: chasing enemies, she just circled them and got in the way)
        {
          const slot = this.v3.set(-40, 7, -30).applyQuaternion(p.quat).add(p.pos);
          desired.copy(slot).sub(s.pos);
          const d = desired.length();
          desired.normalize();
          speed = clamp(p.speed + (d - 20) * 0.8, 30, spec.max);
        }
        break;
      }
      case 'run': {
        // Break away from the player on curving paths, then swing back towards the fight
        s.aggroCd -= dt;
        if (s.stateT < dt * 1.5 || s.jinkT <= 0) {
          s.jinkT = rnd(2.2, 3.6);
          if (dPlayer > 950) s.goal.copy(p.pos).add(this.v3.set(rnd(-300, 300), rnd(-150, 150), rnd(-300, 300)));
          else {
            const away = this.v3.copy(s.pos).sub(p.pos).normalize();
            const side = this.v4.crossVectors(away, this.UP).normalize().multiplyScalar(rnd(-0.9, 0.9));
            s.goal.copy(s.pos).addScaledVector(away.add(side).add(this.v4.set(0, rnd(-0.45, 0.45), 0)).normalize(), 650);
          }
        }
        s.jinkT -= dt;
        desired.copy(s.goal).sub(s.pos).normalize();
        speed = spec.cruise * (dPlayer < 260 ? 1.18 : 1);
        if (dPlayer < 600) shootAt = this.playerTarget(); // only fires if you happen to be in front
        const maxAttackers = this.difficulty === 'ace' ? 2 : 1;
        if (s.aggroCd <= 0 && this.attackers < maxAttackers && s.kind !== 'bomber' && Math.random() < dt * 0.35) { this.setState(s, 'engage'); s.target = this.pickEnemyTarget(s); s.tailT = 0; this.attackers++; }
        break;
      }
      case 'engage': {
        if (!s.target || !s.target.alive || s.stateT > 12) { s.target = this.pickEnemyTarget(s); s.stateT = 0; }
        // Sitting on your tail too long? Give up and run (the fight should be you chasing them)
        const behind = dPlayer < 380 && this.v4.set(0, 0, -1).applyQuaternion(p.quat).angleTo(this.v3.copy(s.pos).sub(p.pos)) < 0.9;
        s.tailT = behind && s.target && s.target.pos === p.pos ? s.tailT + dt : Math.max(0, s.tailT - dt);
        if (s.tailT > 3.5 || s.stateT > 9) { s.aggroCd = rnd(5, 8); this.setState(s, 'run'); break; }
        const t = s.target!;
        desired.copy(this.aimDir(s, t, this.v3));
        const dist = s.pos.distanceTo(t.pos);
        speed = dist > 500 ? spec.max : spec.cruise;
        shootAt = t;
        if (dist < 110 + s.radius * 2) this.setState(s, 'breakOff');
        // Being chased and shot at? Jink.
        const pf = this.v4.set(0, 0, 1).applyQuaternion(p.quat);
        const threatened = dPlayer < 420 && pf.angleTo(this.v3.copy(s.pos).sub(p.pos)) < 0.16 && this.input.firing;
        if (threatened && Math.random() < spec.evasive * dt * 3) this.setState(s, 'evade');
        if (s.hp < s.maxHp * 0.25 && s.kind !== 'voss' && Math.random() < dt * 0.15) this.setState(s, 'flee');
        break;
      }
      case 'breakOff': {
        if (s.stateT < dt * 1.5) s.goal.copy(s.pos).addScaledVector(desired, 420).add(this.v3.set(rnd(-250, 250), rnd(-160, 160), rnd(-250, 250)));
        desired.copy(s.goal).sub(s.pos).normalize();
        speed = spec.max;
        if (s.stateT > 2.6) this.setState(s, s.kind === 'voss' ? 'vossDuel' : s.kind === 'ace' ? 'engage' : 'run');
        break;
      }
      case 'evade': {
        s.jinkT -= dt;
        if (s.jinkT <= 0) { s.jinkT = rnd(0.35, 0.7); s.jink.set(rnd(-1, 1), rnd(-1, 1), rnd(-0.3, 0.3)).normalize(); }
        desired.set(0, 0, 1).applyQuaternion(s.quat).addScaledVector(this.v4.copy(s.jink).applyQuaternion(s.quat), 1.4).normalize();
        speed = spec.max;
        if (s.stateT > 1.6) this.setState(s, s.kind === 'voss' ? 'vossDuel' : 'run');
        break;
      }
      case 'flee': {
        desired.copy(s.pos).sub(p.pos).normalize();
        speed = spec.max;
        if (s.stateT > 5) this.setState(s, 'run');
        break;
      }
      case 'bombRun': {
        desired.copy(STATION_POS).sub(s.pos);
        const d = desired.length();
        desired.normalize();
        if (d < 520) { desired.applyAxisAngle(this.UP, 0.9); speed = spec.cruise * 0.7; } // circle while launching
        s.missileCd -= dt;
        if (d < 760 && s.missileCd <= 0 && this.phase === 'playing') { s.missileCd = rnd(5, 7) / this.diff.fire; this.launchTorpedo(s); }
        // Rear gunner covers the bomber
        if (dPlayer < 360 && this.phase === 'playing') this.turretShot(s.pos, this.playerTarget(), spec.dmg, 0.09, dt, s);
        break;
      }
      case 'vossRun': {
        // Weave through the belt along a ring of waypoints
        const ang = Math.atan2(s.pos.z - BELT_C.z, s.pos.x - BELT_C.x) + 0.35;
        s.goal.set(BELT_C.x + Math.cos(ang) * BELT_R, BELT_C.y + Math.sin(this.time * 0.7) * 60, BELT_C.z + Math.sin(ang) * BELT_R);
        if (s.pos.distanceTo(BELT_C) > BELT_R + 500) s.goal.copy(BELT_C).add(this.v3.set(BELT_R, 0, 0));
        desired.copy(s.goal).sub(s.pos).normalize();
        s.jinkT -= dt;
        if (s.jinkT <= 0) { s.jinkT = rnd(0.6, 1.2); s.jink.set(rnd(-1, 1), rnd(-0.6, 0.6), 0).normalize(); }
        desired.addScaledVector(this.v4.copy(s.jink).applyQuaternion(s.quat), 0.5).normalize();
        // Quick when you're close (boost to stay on him), easing off if you fall behind
        speed = clamp(128 - (dPlayer - 250) * 0.07, 70, 128);
        s.missileCd -= dt;
        if (s.missileCd <= 0 && this.phase === 'playing') { s.missileCd = 8; this.dropMine(s); }
        break;
      }
      case 'vossDuel': {
        s.target = this.playerTarget();
        desired.copy(this.aimDir(s, s.target, this.v3));
        speed = dPlayer > 450 ? spec.max : spec.cruise;
        shootAt = s.target;
        if (dPlayer < 120) this.setState(s, 'breakOff');
        const pf = this.v4.set(0, 0, 1).applyQuaternion(p.quat);
        if (dPlayer < 450 && pf.angleTo(this.v3.copy(s.pos).sub(p.pos)) < 0.15 && Math.random() < dt * 2.5) this.setState(s, 'evade');
        break;
      }
      case 'vossRetreat': {
        // Climbs away and jumps to hyperspace
        desired.copy(s.pos).sub(p.pos).normalize().add(this.v3.set(0, 0.6, 0)).normalize();
        speed = 240;
        if (s.stateT > 2.4) { this.flashes.spawn(s.pos, 80, [4, 5, 9], 0.5); this.shockwaves.spawn(s.pos, 120, [2, 3, 6], 0.6, this.camera.position); gsfx.boost(); s.alive = false; }
        break;
      }
    }

    // Being chased and shot at? Jink hard (you see them throw the ship around)
    if (s.team === 'enemy' && (s.state === 'run' || s.state === 'engage') && dPlayer < 450 && this.input.firing) {
      const pf = this.v4.set(0, 0, 1).applyQuaternion(p.quat);
      if (pf.angleTo(this.v3.copy(s.pos).sub(p.pos)) < 0.2 && Math.random() < spec.evasive * dt * 2.5) this.setState(s, 'evade');
    }
    // Steer around the station, the dreadnought and big rocks
    this.avoid(s, desired);

    // ---- Fly ----
    const fwdNow = this.v3.set(0, 0, 1).applyQuaternion(s.quat);
    const bankUp = this.v4.copy(desired).sub(fwdNow).multiplyScalar(2.5).add(this.UP).normalize();
    this.m1.lookAt(desired, this.ZERO, bankUp);
    this.q1.setFromRotationMatrix(this.m1);
    s.quat.rotateTowards(this.q1, spec.turn * dt);
    s.speed += (speed - s.speed) * (1 - Math.exp(-dt * 1.6));
    s.vel.lerp(this.v3.set(0, 0, 1).applyQuaternion(s.quat).multiplyScalar(s.speed), 1 - Math.exp(-dt * 3));
    s.pos.addScaledVector(s.vel, dt);
    this.shipEngines(s, dt, s.speed / spec.max, s.speed > spec.max * 0.97 ? 0.6 : 0);

    // ---- Shoot ----
    s.fireCd -= dt;
    if (shootAt && this.phase === 'playing' && s.fireCd <= 0) {
      const lead = this.aimPoint(s, shootAt, this.v3);
      const to = this.v4.copy(lead).sub(s.pos);
      const d = to.length();
      const fwd = this.v2.set(0, 0, 1).applyQuaternion(s.quat);
      if (d < spec.range && fwd.angleTo(to) < 0.16) {
        if (s.burstLeft <= 0) s.burstLeft = spec.burst;
        this.shipShot(s, to.normalize());
        s.burstLeft--;
        s.fireCd = s.burstLeft > 0 ? spec.fireGap : rnd(0.9, 1.8) / (s.team === 'enemy' ? this.diff.fire : 1);
      }
    }
    // Missiles at the player
    if (spec.missiles && s.team === 'enemy' && this.phase === 'playing' && (s.state === 'engage' || s.state === 'vossDuel')) {
      s.missileCd -= dt;
      if (s.missileCd <= 0 && dPlayer < 900 && dPlayer > 200) {
        s.missileCd = rnd(9, 14) / this.diff.fire;
        this.spawnMissile(this.v3.copy(s.pos), this.v4.copy(s.vel), this.playerTarget(), 'enemy');
        gsfx.missile();
      }
    }

    this.shipDamageFx(s.pos, s.quat, s.hardpoints, 1 - s.hp / s.maxHp, dt, s, s.inst.mat, s.baseColor, s.hitFlash);
    for (const r of s.ribbons) r.trail.update(this.v4.copy(r.local).applyQuaternion(s.quat).add(s.pos), this.camera.position, 0.3 + (s.speed / spec.max) * 0.5);
    if (s.pos.distanceTo(this.zoneCenter) > ARENA * 1.3 && s.team === 'enemy' && s.kind !== 'voss' && s.state !== 'bombRun') { s.goal.copy(this.zoneCenter); this.setState(s, 'run'); s.jinkT = 3; }
  }

  private setState(s: Ship, st: AiState) { s.state = st; s.stateT = 0; }

  /** Juno flies behind you, a little up and to the left, on a smoothed copy of your heading: she
   *  follows your line straight and steady, never cuts across you, never circles. */
  private wingQ = new THREE.Quaternion();
  private updateWingman(s: Ship, dt: number) {
    const p = this.player;
    this.wingQ.slerp(p.quat, 1 - Math.exp(-dt * 1.8)); // her idea of where you're heading lags a little, so she doesn't swing about
    const slot = this.v3.set(-16, 9, -70 - Math.min(40, p.speed * 0.12)).applyQuaternion(this.wingQ).add(p.pos);
    // she can never be level with you or ahead of you
    const fwd = this.v4.set(0, 0, 1).applyQuaternion(p.quat);
    const prev = this.v1.copy(s.pos);
    s.pos.addScaledVector(p.vel, dt).lerp(slot, 1 - Math.exp(-dt * 2.5));
    const ahead = this.v2.copy(s.pos).sub(p.pos).dot(fwd);
    if (ahead > -45) s.pos.addScaledVector(fwd, -45 - ahead);
    if (s.pos.distanceTo(p.pos) > 1200 || !Number.isFinite(s.pos.x)) s.pos.copy(slot); // left behind (a portal, a cutscene): back in her slot
    s.vel.copy(s.pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
    s.speed = s.vel.length();
    s.quat.slerp(this.wingQ, 1 - Math.exp(-dt * 4));
    this.shipEngines(s, dt, clamp(s.speed / 200, 0.3, 1), p.boosting ? 0.6 : 0);
    for (const r of s.ribbons) r.trail.update(this.v4.copy(r.local).applyQuaternion(s.quat).add(s.pos), this.camera.position, 0.3 + clamp(s.speed / 250, 0, 0.5));
  }

  private updateChaseShip(s: Ship, dt: number) {
    const R = this.route!;
    const p = this.player;
    const t = this.time + s.jink.x * 13;
    const c = s.chase ?? { role: 'target' as const, ox: 0, oy: 0, lead: 1 };
    const isTarget = c.role === 'target';
    // Escorts scatter (off ahead and to the sides) once the target goes down
    const scatter = !isTarget && c.lead >= 3;
    const along = isTarget ? R.qs : scatter ? R.qs + 260 : this.escortAlong(c.lead, t);
    const spread = scatter ? 3 : 1;
    // Weave about the route: never straight, never sharp
    const x = c.ox * spread + (isTarget ? 70 : 40) * Math.sin(t * 0.5) + 18 * Math.sin(t * 1.6);
    const y = c.oy * spread + 32 * Math.sin(t * 0.43);
    this.clearLine(s, along, x, y, dt); // round the rocks, never through them
    const target = R.path.point(along, this.offX, this.offY, this.v3);
    const prev = this.v4.copy(s.pos);
    s.pos.lerp(target, 1 - Math.exp(-dt * (isTarget ? 12 : 3))); // (the villain sits right on his line: no lag for you to close into)
    s.vel.copy(s.pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
    s.speed = s.vel.length();
    // Faces down the route, banking as it weaves
    const f = R.path.frame(along, this.chaseFrame);
    const lateral = clamp(s.vel.dot(f.right), -200, 200);
    const vertical = clamp(s.vel.dot(f.up), -200, 200);
    const dir = this.v2.copy(f.tan).addScaledVector(f.right, lateral * 0.0025).addScaledVector(f.up, vertical * 0.0025).normalize();
    const roll = clamp(f.bank + lateral * 0.006, -0.8, 0.8);
    this.m1.lookAt(dir, this.ZERO, this.v4.copy(f.up).multiplyScalar(Math.cos(roll)).addScaledVector(f.right, Math.sin(roll)));
    s.quat.setFromRotationMatrix(this.m1);
    this.shipEngines(s, dt, clamp(s.speed / 200, 0.3, 1), s.speed > 225 ? 1 : 0);
    if (this.phase === 'playing') {
      // They shoot back over their shoulder; the target also lays mines in your path
      s.fireCd -= dt;
      if (s.fireCd <= 0 && s.pos.distanceTo(p.pos) < 1100) {
        s.fireCd = (isTarget ? rnd(1.5, 2.5) : rnd(1.3, 2.4)) / this.diff.fire;
        for (let i = 0; i < 2; i++) this.turretShot(s.pos, this.playerTarget(), s.spec.dmg * 0.88, isTarget ? 0.042 : 0.06, 0);
        sfx('enemyBlaster', s.pos.distanceTo(p.pos)) || gsfx.enemyShot();
      }
      s.mineCd = (s.mineCd ?? rnd(5, 7)) - dt;
      if (isTarget && (s.kind === 'voss' || this.flags.mines) && s.mineCd <= 0) { s.mineCd = rnd(5, 7); this.dropMine(s); }
      if (isTarget && !this.tutorial && (this.flags.t ?? 0) > 20) this.enemyMissile(s, dt);
    }
    this.shipDamageFx(s.pos, s.quat, s.hardpoints, 1 - s.hp / s.maxHp, dt, s, s.inst.mat, s.baseColor, s.hitFlash);
    for (const r of s.ribbons) r.trail.update(this.v4.copy(r.local).applyQuaternion(s.quat).add(s.pos), this.camera.position, 0.8);
  }

  private playerTarget(): Target {
    return { kind: 'station', pos: this.player.pos, radius: 4, alive: this.player.alive, vel: this.player.vel } as unknown as Target;
  }

  private pickEnemyTarget(s: Ship): Target {
    // Mostly the player; sometimes Juno, so the fight feels like a fight
    void s;
    return this.playerTarget();
  }

  private nearest(from: THREE.Vector3, range: number, test: (s: Ship) => boolean) {
    let best: Ship | null = null, bd = range;
    for (const s of this.ships) {
      if (!s.alive || !test(s)) continue;
      const d = s.pos.distanceTo(from);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  private aimPoint(s: Ship, t: Target, out: THREE.Vector3) {
    const tv = (t as any).vel as THREE.Vector3 | undefined;
    const time = s.pos.distanceTo(t.pos) / 300;
    out.copy(t.pos);
    if (tv) out.addScaledVector(tv, time * 0.85);
    return out;
  }

  private aimDir(s: Ship, t: Target, out: THREE.Vector3) {
    return this.aimPoint(s, t, out).sub(s.pos).normalize();
  }

  private avoid(s: Ship, desired: THREE.Vector3) {
    const ahead = this.v3.copy(s.vel).multiplyScalar(1.4).add(s.pos);
    const push = (center: THREE.Vector3, radius: number) => {
      const d = ahead.distanceTo(center);
      if (d < radius) desired.addScaledVector(this.v4.copy(ahead).sub(center).normalize(), 2.5 * (1 - d / radius)).normalize();
    };
    if (s.pos.distanceTo(STATION_POS) < this.station.radius + 400) for (const c of this.station.colliders) if (c.radius > 40) push(this.avoidC.copy(c.center).applyMatrix4(this.station.group.matrixWorld), c.radius + 40);
    if (this.dread && this.dread.alive) push(this.dread.group.position, 300);
    if (s.pos.distanceTo(BELT_C) < BELT_R + BELT_T + 150) {
      for (const r of this.rocks) if (r.r > 12) push(r.pos, r.r + 40);
    }
  }

  private shipShot(s: Ship, dir: THREE.Vector3) {
    const t = this.lib[s.kind];
    const m = t.muzzles[Math.floor(Math.random() * 2)];
    const origin = this.v2.copy(m).applyQuaternion(s.quat).add(s.pos);
    const spread = s.spec.spread * (s.team === 'enemy' ? 1 / Math.sqrt(this.diff.fire) : 1);
    dir.x += rnd(-spread, spread); dir.y += rnd(-spread, spread); dir.z += rnd(-spread, spread);
    dir.normalize();
    const v = this.v4.copy(dir).multiplyScalar(320).add(s.vel);
    if (s.team === 'enemy') { this.enemyBolts.spawn(origin, v, 2.4, s.spec.dmg); if (s.pos.distanceTo(this.player.pos) < 600) gsfx.enemyShot(); }
    else this.playerBolts.spawn(origin, v, 2, s.spec.dmg);
  }

  // Turret-style fire from a fixed point (bomber gunners, flak)
  private turretShot(from: THREE.Vector3, t: Target, dmg: number, spread: number, dt: number, s?: Ship) {
    const st = s ?? null;
    if (st) { st.fireCd -= dt; if (st.fireCd > 0) return; st.fireCd = rnd(0.25, 0.45) / this.diff.fire; }
    const tv = (t as any).vel as THREE.Vector3 | undefined;
    const aim = this.v3.copy(t.pos);
    if (tv) aim.addScaledVector(tv, from.distanceTo(t.pos) / 260 * 0.8);
    const dir = aim.sub(from).normalize();
    dir.x += rnd(-spread, spread); dir.y += rnd(-spread, spread); dir.z += rnd(-spread, spread);
    this.enemyBolts.spawn(from, dir.normalize().multiplyScalar(260), 3, dmg);
  }

  private damageShip(s: Ship, amount: number, at: THREE.Vector3, byMissile = false) {
    if (!s.alive || s.dying >= 0) return;
    if (s.kind === 'wingman') { s.hitFlash = 1; return; }
    s.hp = Math.max(s.floor, s.hp - amount);
    s.hitFlash = 1;
    this.particles.burst(at, 8, 20, SPARKS, 0.45, 0.35, { drag: 1, inherit: s.vel });
    if (s.state === 'engage' && Math.random() < s.spec.evasive * 0.5) this.setState(s, 'evade');
    if (s.hp <= 0 && s.lt) { this.kills++; this.lieutenantDown(s); return; }
    if (s.hp <= 0) {
      this.kills++;
      this.addScore(s.spec.score, s.pos);
      if (s !== this.quarry) this.bark('kill', 0.45, 9);
      if (byMissile || amount >= 8 || s.kind === 'bomber') this.destroyShip(s, false);
      else { s.dying = 0; s.spin = rnd(5, 9) * (Math.random() < 0.5 ? -1 : 1); gsfx.explosion(0.8); }
      if (this.target === s) this.target = null;
    }
  }

  private destroyShip(s: Ship, fromSpiral: boolean) {
    const size = s.kind === 'bomber' ? 3.4 : s.kind === 'voss' ? 4 : s.kind === 'heavy' ? 2.4 : 1.8;
    this.explode(s.pos, size, 'fire', this.v1.copy(s.vel).multiplyScalar(0.4));
    if (s.kind === 'bomber' || s.kind === 'voss') this.explode(s.pos, size * 0.7, 'plasma');
    this.debris.burst(s.pos, s.kind === 'bomber' ? 26 : 12, 30, s.radius * 0.18, [1, 1, 1], s.vel);
    s.alive = false;
    void fromSpiral;
  }

  // ===========================================================================
  // Projectiles
  // ===========================================================================
  private spawnMissile(pos: THREE.Vector3, vel: THREE.Vector3, target: Target | null, team: Team) {
    const obj = this.protoMissile.clone();
    obj.scale.setScalar(4.5); // a proper missile (about 4 m), big enough to see fly
    obj.position.copy(pos);
    this.scene.add(obj);
    this.missiles.push({ obj, pos: obj.position, vel: vel.clone(), target, life: team === 'ally' ? 7 : 9, team, decoyed: false });
  }

  private updateMissiles(dt: number) {
    for (const m of this.missiles) {
      m.life -= dt;
      // Yours are much faster than anything out here, so a locked missile always catches its target
      // Theirs are faster than you but turn wider: a well-timed flare beats them
      // (yours close at about 150 m/s, so you see it streak in; theirs reach you in about 2 s)
      const speed = m.team === 'ally' ? Math.max(380, this.player.speed + 190) : m.decoyed ? 320 : this.player.speed + 165;
      const turn = m.team === 'ally' ? 10 : m.decoyed ? 8 : 2.6;
      const cur = m.vel.length(); // (read before m.vel is overwritten below)
      const fwd = this.v1.copy(m.vel).normalize();
      if (m.target && m.target.alive) {
        // Lead the target: head for where it will be when the missile gets there
        const tv = (m.target as { vel?: THREE.Vector3 }).vel;
        const eta = m.target.pos.distanceTo(m.pos) / Math.max(200, m.vel.length());
        const want = this.v2.copy(m.target.pos);
        if (tv) want.addScaledVector(tv, Math.min(eta, 1.5));
        want.sub(m.pos).normalize();
        const ang = fwd.angleTo(want);
        if (ang > 1e-4) fwd.lerp(want, Math.min(1, (turn * dt) / ang)).normalize();
      }
      m.vel.copy(fwd).multiplyScalar(Math.min(speed, cur + (m.team === 'ally' ? 700 : 300) * dt));
      m.pos.addScaledVector(m.vel, dt);
      m.obj.lookAt(this.v2.copy(m.pos).add(m.vel));
      // Rocket plume and a long smoke trail (theirs burn red)
      const flame: RGB = m.team === 'ally' ? [7, 3.5, 1.2] : [8, 1.6, 0.9];
      this.particles.emit(m.pos.x, m.pos.y, m.pos.z, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), flame, 4.5, 0.3, 1, 1.2, true);
      for (let k = 0; k < 4; k++) { const back = this.v2.copy(m.vel).multiplyScalar(-dt * k * 0.25).add(m.pos); this.particles.emit(back.x, back.y, back.z, rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(-1.5, 1.5), [0.55, 0.55, 0.62], 3.4, 1.8, 1, 3.6); }
      // Hits
      if (m.team === 'ally') {
        for (const t of this.hostiles()) {
          if (t.pos.distanceTo(m.pos) < t.radius + (t === m.target ? 14 : 5)) { // proximity fuse on the locked target
            this.hitTarget(t, MISSILE_DMG, m.pos, true); this.hitMark = 1;
            this.explode(m.pos, 1.8, 'fire', (t as { vel?: THREE.Vector3 }).vel); sfx('missileHit') || gsfx.rock();
            if ('maxHp' in t) this.popup(t.pos, 'MISSILE HIT', '#fb923c');
            m.life = -2; break;
          }
        }
      } else if (m.decoyed) {
        // Chasing a flare: it bursts on it, well clear of you
        // bursts on the flare (or as its fuse runs out), but never right on top of you
        const away = m.pos.distanceTo(this.player.pos) > 35;
        if (away && ((m.target && m.pos.distanceTo(m.target.pos) < 20) || m.life < 2.2)) { this.explode(m.pos, 1.8, 'fire'); sfx('missileHit') || gsfx.rock(); m.life = -2; }
      } else if (this.player.alive && m.pos.distanceTo(this.player.pos) < 9) {
        this.damagePlayer(24, m.pos);
        this.explode(m.pos, 1.2, 'fire');
        m.life = 0;
      }
      if (m.life <= 0) { if (m.life > -1) this.explode(m.pos, 0.8, 'fire'); m.life = -2; }
    }
    this.missiles = this.missiles.filter(m => { if (m.life > 0) return true; this.scene.remove(m.obj); return false; });
  }

  private launchTorpedo(s: Ship) {
    const obj = new THREE.Sprite(this.torpedoMat);
    obj.scale.setScalar(16);
    obj.position.copy(s.pos);
    this.scene.add(obj);
    this.torpedoes.push({ kind: 'torpedo', obj, pos: obj.position, vel: this.v1.copy(STATION_POS).sub(s.pos).normalize().multiplyScalar(62), hp: 2, alive: true, radius: 7, life: 30 });
    gsfx.charge();
  }

  private updateTorpedoes(dt: number) {
    for (const t of this.torpedoes) {
      if (!t.alive) continue;
      t.life -= dt;
      const want = this.v1.copy(STATION_POS).sub(t.pos).normalize().multiplyScalar(62);
      t.vel.lerp(want, dt * 0.8);
      t.pos.addScaledVector(t.vel, dt);
      t.obj.scale.setScalar(14 + Math.sin(this.time * 20) * 2);
      this.particles.emit(t.pos.x, t.pos.y, t.pos.z, rnd(-2, 2), rnd(-2, 2), rnd(-2, 2), [6, 1.2, 0.5], 3, 0.6, 1, 1, true);
      if (t.pos.distanceTo(STATION_POS) < 110) {
        t.alive = false;
        this.stationHp = Math.max(0, this.stationHp - 16);
        this.explode(t.pos, 3, 'fire');
        this.trauma = Math.min(1, this.trauma + 0.3);
        if (this.stationHp <= 0) this.fail('The relay was destroyed.');
      }
      if (t.life <= 0) t.alive = false;
    }
    this.torpedoes = this.torpedoes.filter(t => { if (t.alive) return true; this.scene.remove(t.obj); if (this.target === t) this.target = null; return false; });
  }

  private dropMine(s: Ship) {
    const obj = this.protoMine.clone();
    obj.position.copy(s.pos).addScaledVector(this.v1.set(0, 0, -1).applyQuaternion(s.quat), 25);
    this.scene.add(obj);
    this.mines.push({ obj, pos: obj.position, alive: true, armed: 0.8 });
  }

  private updateMines(dt: number) {
    for (const m of this.mines) {
      m.armed -= dt;
      m.obj.rotation.y += dt;
      const light = m.obj.getObjectByName('glow') as THREE.Sprite | undefined;
      if (light) light.material.opacity = 0.5 + 0.5 * Math.sin(this.time * 9);
      if (m.armed <= 0 && this.player.alive && m.pos.distanceTo(this.player.pos) < 26) {
        m.alive = false;
        this.explode(m.pos, 2.2, 'fire');
        this.damagePlayer(18, m.pos);
      }
    }
    this.mines = this.mines.filter(m => { if (m.alive && this.mines.length < 40) return true; this.scene.remove(m.obj); return false; });
  }

  private spawnFlares(pos: THREE.Vector3, vel: THREE.Vector3, team: Team, toward?: THREE.Vector3) {
    // A fan of burning flares thrown out to both sides and up (like a fighter's), drifting with you so
    // you can watch the missile peel off after them
    const q = this.player.quat;
    for (let i = 0; i < 8; i++) {
      const sprite = new THREE.Sprite(this.flareMat);
      sprite.scale.setScalar(12);
      sprite.position.copy(pos);
      this.scene.add(sprite);
      const side = i % 2 ? 1 : -1;
      const out = this.v1.set(side * rnd(45, 85), rnd(15, 55), rnd(-25, 10)).applyQuaternion(q);
      if (toward) out.multiplyScalar(0.6).addScaledVector(toward, rnd(110, 160)); // fired out at the incoming missile
      this.flares.push({ pos: sprite.position, vel: vel.clone().multiplyScalar(0.94).add(out), life: 2.2, sprite });
    }
    void team;
  }

  private updateFlares(dt: number) {
    for (const f of this.flares) {
      f.life -= dt;
      f.pos.addScaledVector(f.vel, dt);
      f.sprite.scale.setScalar(9 + Math.random() * 6);
      this.particles.emit(f.pos.x, f.pos.y, f.pos.z, rnd(-2, 2), rnd(-2, 2), rnd(-2, 2), [8, 5, 2.2], 2.6, 0.5, 1, 1.2, true);
      this.particles.emit(f.pos.x, f.pos.y, f.pos.z, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), [0.6, 0.6, 0.65], 2.4, 1.2, 1, 2.2);
    }
    this.flares = this.flares.filter(f => { if (f.life > 0) return true; this.scene.remove(f.sprite); return false; });
  }

  /** Put a crystal on the route at distance s, spread round the lane (a golden-angle spiral, so they
   *  cover every side evenly): most within easy reach, every third out among the rocks */
  private placeCrystal(c: Crystal, s: number) {
    const R = this.route;
    if (!R) return;
    const a = (this.crystalSpin++ * 2.39996) % (Math.PI * 2);
    const r = this.crystalSpin % 3 === 0 ? rnd(130, 220) : rnd(20, 110);
    c.s = s;
    R.path.point(s, Math.cos(a) * r, Math.sin(a) * r * 0.6, c.pos);
    c.alive = true;
    c.obj.visible = true;
    c.obj.scale.setScalar(1);
  }

  /** Crystals keep coming all act: one you've picked up or flown past goes back out ahead of you, so
   *  there's always another chance to top up. Off the route (free flight) they're scattered around you. */
  private recycleCrystals(dt: number) {
    if (this.phase !== 'playing' || this.act < 1 || this.act > 4) return;
    const R = this.route, p = this.player;
    // Only what you're short of: a crystal for something that's full doesn't appear (and one still far
    // ahead fades out if you've since topped up)
    const need = (pw: Power) => pw === 'shield' ? p.shield < 85 : pw === 'hull' ? p.hull < p.maxHull * 0.9 : pw === 'boost' ? p.energy < 0.6 : p.missiles < MAX_MISSILES;
    for (const c of this.crystals) {
      if (c.act !== this.act) continue;
      if (c.alive && c.obj.visible) {
        const passed = R ? c.s < R.s - 350 : c.pos.distanceTo(p.pos) > 2600;
        const unwanted = !need(c.power) && c.pos.distanceTo(p.pos) > 450;
        if (!passed && !unwanted) continue;
        c.alive = false; c.obj.visible = false; c.respawn = 0;
      }
      c.respawn += dt;
      if (c.respawn < 1.5 || !need(c.power)) continue;
      if (R) {
        if (this.nextCrystalS > R.s + 4 * CRYSTAL_GAP) continue; // a few ahead at most
        this.nextCrystalS = Math.max(this.nextCrystalS, R.s + 1500);
        this.placeCrystal(c, this.nextCrystalS + rnd(-120, 120));
        this.nextCrystalS += CRYSTAL_GAP;
      } else {
        // Free flight: somewhere in front of you, 500-1400 m out, in any direction you might head
        const dir = this.v1.set(rnd(-1, 1), rnd(-0.4, 0.4), 1.4).normalize().applyQuaternion(p.quat);
        c.pos.copy(p.pos).addScaledVector(dir, rnd(500, 1400));
        c.alive = true; c.obj.visible = true;
      }
      c.respawn = 0;
    }
  }

  private updateCrystals(dt: number) {
    const p = this.player;
    this.recycleCrystals(dt);
    for (const c of this.crystals) {
      if (!c.alive || !c.obj.visible) continue;
      c.obj.rotation.y += dt * 0.8;
      if (this.phase !== 'playing' || !p.alive || c.pos.distanceTo(p.pos) > 30) continue;
      c.alive = false;
      c.obj.visible = false;
      if (!this.skills.includes(c.skill)) this.skills = [...this.skills, c.skill];
      let gain = '';
      switch (c.power) {
        case 'shield': p.shield = Math.min(100, p.shield + 40); gain = '+40 SHIELD'; break;
        case 'hull': p.hull = Math.min(p.maxHull, p.hull + 30 * this.ship.hullMul); gain = '+30 HULL'; break;
        case 'boost': p.energy = Math.min(1, p.energy + 0.6); gain = '+60 BOOST'; break;
        case 'missiles': p.missiles = Math.min(MAX_MISSILES, p.missiles + 2); gain = '+2 MISSILES'; break;
      }
      this.explode(c.pos, 1, 'crystal');
      this.score += Math.round(150 * this.diff.score);
      this.popup(c.pos, `${gain} · ${c.skill}`, POWERS[c.power].css);
      gsfx.pickup();
      this.store.set({ skills: this.skills });
    }
  }

  private segDist(px: number, py: number, pz: number, qx: number, qy: number, qz: number, c: THREE.Vector3) {
    const dx = qx - px, dy = qy - py, dz = qz - pz;
    const l2 = dx * dx + dy * dy + dz * dz || 1;
    const t = clamp(((c.x - px) * dx + (c.y - py) * dy + (c.z - pz) * dz) / l2, 0, 1);
    const ex = px + dx * t - c.x, ey = py + dy * t - c.y, ez = pz + dz * t - c.z;
    return Math.sqrt(ex * ex + ey * ey + ez * ez);
  }

  private collideBolts() {
    // Player (and Juno's) bolts against everything hostile
    const B = this.playerBolts;
    const targets = this.hostiles();
    for (const h of this.hazards) if (h.alive) targets.push(h as unknown as Target);
    for (let i = 0; i < B.max; i++) {
      if (B.life[i] <= 0) continue;
      const k = i * 3;
      for (const t of targets) {
        if (!t.alive) continue;
        if (this.segDist(B.prev[k], B.prev[k + 1], B.prev[k + 2], B.pos[k], B.pos[k + 1], B.pos[k + 2], t.pos) < t.radius) {
          this.v1.set(B.pos[k], B.pos[k + 1], B.pos[k + 2]);
          this.hitTarget(t, B.dmg[i], this.v1, false);
          B.kill(i);
          this.hits++;
          if (!(t as unknown as Hazard).spin) this.hitMark = 1;
          break;
        }
      }
      // Rocks stop bolts
      if (B.life[i] > 0 && Math.abs(B.pos[k] - BELT_C.x) < BELT_R + BELT_T && Math.abs(B.pos[k + 2] - BELT_C.z) < BELT_R + BELT_T) {
        this.v1.set(B.pos[k], B.pos[k + 1], B.pos[k + 2]);
        for (const r of this.rocks) if (r.r > 6 && this.v1.distanceTo(r.pos) < r.r) { this.particles.burst(this.v1, 5, 14, SPARKS, 0.4, 0.3, { drag: 1 }); B.kill(i); break; }
      }
    }
    // ...and against the asteroid field ahead: shoot a way through
    const R = this.route;
    if (R) {
      const p0 = this.player.pos;
      const near: [number, number][] = [];
      const fwd = this.v2.set(0, 0, 1).applyQuaternion(this.player.quat);
      for (let mi = 0; mi < R.rockCol.length; mi++) {
        const col = R.rockCol[mi];
        for (let k = 0; k < col.length; k += 4) {
          if (col[k + 3] <= 0) continue;
          const dx = col[k] - p0.x, dy = col[k + 1] - p0.y, dz = col[k + 2] - p0.z;
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 < 1300 * 1300 && dx * fwd.x + dy * fwd.y + dz * fwd.z > -col[k + 3]) near.push([mi, k]);
        }
      }
      for (let i = 0; i < B.max && near.length; i++) {
        if (B.life[i] <= 0) continue;
        const k = i * 3;
        for (const [mi, rk] of near) {
          const col = R.rockCol[mi];
          if (col[rk + 3] <= 0) continue;
          this.v3.set(col[rk], col[rk + 1], col[rk + 2]);
          if (this.segDist(B.prev[k], B.prev[k + 1], B.prev[k + 2], B.pos[k], B.pos[k + 1], B.pos[k + 2], this.v3) > col[rk + 3]) continue;
          this.v1.set(B.pos[k], B.pos[k + 1], B.pos[k + 2]);
          this.particles.burst(this.v1, 6, 18, SPARKS, 0.4, 0.3, { drag: 1 });
          const hp = R.rockHp[mi];
          hp[rk / 4] -= B.dmg[i];
          B.kill(i);
          if (hp[rk / 4] <= 0) this.breakFieldRock(mi, rk / 4);
          break;
        }
      }
    }
    // Enemy bolts against the player and Juno
    const E = this.enemyBolts;
    const p = this.player;
    for (let i = 0; i < E.max; i++) {
      if (E.life[i] <= 0) continue;
      const k = i * 3;
      if (p.alive && this.segDist(E.prev[k], E.prev[k + 1], E.prev[k + 2], E.pos[k], E.pos[k + 1], E.pos[k + 2], p.pos) < 4.2) {
        this.v1.set(E.pos[k], E.pos[k + 1], E.pos[k + 2]);
        this.damagePlayer(E.dmg[i], this.v2.copy(p.pos).sub(this.v3.set(E.vel[k], E.vel[k + 1], E.vel[k + 2]).normalize().multiplyScalar(20)));
        E.kill(i);
        continue;
      }
      const w = this.wingman;
      if (w && w.alive && this.segDist(E.prev[k], E.prev[k + 1], E.prev[k + 2], E.pos[k], E.pos[k + 1], E.pos[k + 2], w.pos) < w.radius) {
        w.hitFlash = 1;
        E.kill(i);
      }
    }
  }

  private hitTarget(t: Target, amount: number, at: THREE.Vector3, byMissile: boolean) {
    if ((t as unknown as Hazard).spin) { this.damageHazard(t as unknown as Hazard, amount); return; }
    if (t === this.raceCore) {
      const c = this.raceCore;
      c.hp -= amount;
      this.flashes.spawn(at, 30, [4, 2, 1], 0.12);
      if (c.hp <= 0) this.blowGate();
      return;
    }
    if (t.kind === 'torpedo') {
      const tp = t as Torpedo;
      tp.hp -= amount;
      if (tp.hp <= 0) { tp.alive = false; this.explode(tp.pos, 1.6, 'fire'); this.addScore(150, tp.pos, '+150 TORPEDO'); }
      return;
    }
    if (t.kind === 'core' || t.kind === 'turret') { this.damagePart(t as Part, amount, at); return; }
    this.damageShip(t as Ship, amount, at, byMissile);
  }

  // ===========================================================================
  // The dreadnought
  // ===========================================================================
  private spawnDread(warp: boolean, generatorsDown: boolean, at: THREE.Vector3 = DREAD_POS, facing: THREE.Vector3 = STATION_POS) {
    if (this.dread) this.removeDread();
    const model = buildBoss(this.assets);
    const group = model.group;
    group.scale.setScalar(DREAD_SCALE);
    group.position.copy(at);
    this.m1.lookAt(this.v1.copy(facing).sub(at).normalize(), this.ZERO, this.UP);
    group.quaternion.setFromRotationMatrix(this.m1);
    this.scene.add(group);
    const parts: Part[] = model.cores.map((c, i) => ({
      kind: 'core' as const, pos: new THREE.Vector3(), local: c.local.clone(), hp: 45, maxHp: 45, alive: true, obj: c.mesh, radius: 4.4 * DREAD_SCALE * 1.1, fireCd: 0,
      name: i < 2 ? 'SHIELD GENERATOR' : 'REACTOR CORE', role: (i < 2 ? 'generator' : 'reactor') as Part['role'],
    }));
    if (generatorsDown) parts.filter(p => p.role === 'generator').forEach(p => { p.alive = false; p.obj.visible = false; });
    // Flak turrets on the decks
    const turretGeo = new THREE.CylinderGeometry(1.6, 2.2, 1.6, 10);
    const barrelGeo = new THREE.CylinderGeometry(0.25, 0.25, 4, 6);
    barrelGeo.rotateX(Math.PI / 2);
    barrelGeo.translate(0, 0.4, 2);
    this.disposables.push(turretGeo, barrelGeo);
    const spots: [number, number, number][] = [[-31, 11, 26], [31, 11, 26], [-31, 11, -14], [31, 11, -14], [-20, 4, -27], [20, 4, -27], [0, 10, 2], [0, 13, -30]];
    for (const [x, y, z] of spots) {
      const t = new THREE.Group();
      t.add(new THREE.Mesh(turretGeo, this.assets.darkMat));
      const barrel = new THREE.Mesh(barrelGeo, this.assets.hullMat);
      barrel.name = 'barrel';
      t.add(barrel);
      const light = glowSprite(this.assets, hdr(5, 0.6, 0.3), 4);
      light.position.y = 1.4;
      t.add(light);
      t.position.set(x, y, z);
      group.add(t);
      parts.push({ kind: 'turret', pos: new THREE.Vector3(), local: new THREE.Vector3(x, y, z), hp: 14, maxHp: 14, alive: true, obj: t, radius: 3.2 * DREAD_SCALE, fireCd: rnd(1, 3), name: 'FLAK TURRET' });
    }
    this.dread = { home: at.clone(), model, group, parts, hangarT: 8, arriving: warp ? 1 : 0, moving: false, dying: -1, alive: true };
    this.dreadR = undefined;
    if (this.route) this.layoutField(true); // clear any rocks out of where it sits
    if (warp) { this.flashFx = 0.5; this.trauma = Math.min(1, this.trauma + 0.5); gsfx.explosion(4); }
  }

  private removeDread() {
    if (!this.dread) return;
    this.scene.remove(this.dread.group);
    this.dread.group.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry && !this.disposables.includes(m.geometry)) m.geometry.dispose(); });
    this.dread = null;
    this.dreadR = undefined;
  }

  private updateDread(dt: number, playing: boolean) {
    const D = this.dread;
    if (!D) return;
    const g = D.group;
    if (D.arriving > 0) {
      // Drops out of hyperspace: stretched, racing in, then snaps to scale
      D.arriving = Math.max(0, D.arriving - dt / 2.4);
      const a = D.arriving;
      const dir = this.v1.set(0, 0, 1).applyQuaternion(g.quaternion);
      g.position.copy(D.home).addScaledVector(dir, -a * a * 4000);
      g.scale.set(DREAD_SCALE, DREAD_SCALE, DREAD_SCALE * (1 + a * 6));
      if (a === 0) { this.shockwaves.spawn(g.position, 700, [2, 3, 6], 1.2, this.camera.position); this.flashFx = 0.6; gsfx.explosion(5); }
      return;
    }
    if (D.dying >= 0) {
      D.dying += dt;
      if (Math.random() < dt * 9) {
        const b = D.model.boxes[Math.floor(Math.random() * D.model.boxes.length)];
        const local = this.v1.set(rnd(b.min.x, b.max.x), rnd(b.min.y, b.max.y), rnd(b.min.z, b.max.z));
        this.explode(g.localToWorld(local), rnd(3, 6), Math.random() < 0.3 ? 'plasma' : 'fire');
      }
      g.rotateZ(dt * 0.03);
      g.position.y -= dt * 4;
      if (D.dying > 5.5) {
        const c = g.position.clone();
        this.explode(c, 14, 'plasma');
        this.flashes.spawn(c, 1500, [12, 9, 14], 1.2);
        this.shockwaves.spawn(c, 1600, [6, 3, 12], 2.0, this.camera.position);
        this.particles.burst(c, this.low ? 200 : 500, 220, FIRE, 14, 2.6, { drag: 0.6, grow: 1.4, fire: true });
        this.debris.burst(c, 120, 160, 6, [1, 1, 1]);
        this.flashFx = 1.4;
        this.trauma = 1;
        gsfx.explosion(6);
        D.alive = false;
        this.removeDread();
      }
      return;
    }
    if (D.moving) {
      const to = this.v1.copy(STATION_POS).sub(g.position);
      const d = to.length();
      const left = Math.max(1, ACT5_TIME - this.actT);
      g.position.addScaledVector(to.normalize(), Math.max(0, (d - 230) / left) * dt);
      if (d < 260 && this.phase === 'playing') this.fail('The dreadnought rammed the relay.');
    }
    // Parts follow the hull
    for (const part of D.parts) part.pos.copy(part.local).applyMatrix4(g.matrixWorld);
    g.updateMatrixWorld();
    if (this.phase !== 'playing') return;
    const p = this.player;
    // Flak (only while the dreadnought is the objective)
    for (const part of D.parts) {
      if (this.act !== 2) break;
      if (part.kind !== 'turret' || !part.alive) continue;
      if (this.v1.copy(part.pos).sub(p.pos).dot(p.vel) < 0) continue; // only guns still ahead of you
      const barrel = part.obj.getObjectByName('barrel');
      if (barrel) barrel.lookAt(p.pos);
      part.fireCd -= dt;
      if (part.fireCd <= 0 && p.alive && part.pos.distanceTo(p.pos) < 950) {
        part.fireCd = rnd(1.2, 2.2) / this.diff.fire;
        for (let i = 0; i < 3; i++) this.turretShot(part.pos, this.playerTarget(), 5, 0.06, 0);
        if (part.pos.distanceTo(p.pos) < 700) gsfx.enemyShot();
      }
    }
    // Hangar keeps launching fighters
    if (D.hangarT < 1e8) {
      D.hangarT -= dt;
      const enemies = this.ships.filter(s => s.team === 'enemy' && s.alive).length;
      if (D.hangarT <= 0 && enemies < 7) {
        D.hangarT = this.act === 5 ? 18 : 22;
        const fwd = this.v1.set(0, 0, 1).applyQuaternion(g.quaternion);
        for (let i = 0; i < 2; i++) {
          const at = this.v2.set(rnd(-30, 30), -40, 120).applyQuaternion(g.quaternion).add(g.position);
          const f = this.spawnShip(Math.random() < 0.3 ? 'heavy' : 'fighter', 'enemy', at.clone(), fwd.clone(), 'run');
          f.aggroCd = rnd(4, 9);
        }
      }
    }
  }

  private damagePart(part: Part, amount: number, at: THREE.Vector3) {
    if (!part.alive) return;
    part.hp -= amount;
    this.particles.burst(at, 10, 24, SPARKS, 0.6, 0.4, { drag: 1 });
    if (part.hp <= 0) {
      part.alive = false;
      part.obj.visible = false;
      this.explode(part.pos, part.kind === 'core' ? 6 : 3, part.kind === 'core' ? 'plasma' : 'fire');
      this.addScore(part.kind === 'core' ? 1500 : 400, part.pos, part.kind === 'core' ? `+1500 ${part.name} DESTROYED` : undefined);
      this.kills++;
      if (this.target === part) this.target = null;
    }
  }

  // ===========================================================================
  // Story
  // ===========================================================================
  private say(lines: [Speaker, string][]) { this.comms.push(...lines.map(([speaker, text]) => ({ speaker, text }))); }

  private setLocation(loc: LocationId) {
    if (loc !== this.location && this.dread && loc !== 'relay' && this.act !== 3) this.removeDread();
    this.location = loc;
    this.zoneCenter.copy(LOC_CENTER[loc]);
    this.gradeTarget.set(...LOC_GRADE[loc]);
    this.store.set({ location: LOCATION_INFO[loc].name });
  }

  // Where you (and Juno) start each act: the start of that act's pursuit route
  private placeForAct(n: number) {
    this.startRoute(CHASE[n - 1]);
    const R = this.route!;
    this.resetPlayer(R.f.pos.clone(), R.f.tan.clone());
    this.player.speed = HANDLING.cruise;
    this.player.vel.copy(R.f.tan).multiplyScalar(HANDLING.cruise);
    this.player.hull = Math.max(this.player.hull, this.player.maxHull * 0.6);
    if (this.wingman) { R.path.point(-80, -16, 9, this.wingman.pos); this.wingman.quat.copy(this.player.quat); this.wingQ.copy(this.player.quat); this.wingman.vel.copy(this.player.vel); }
  }

  private beginAct(n: number, fresh: boolean) {
    this.act = n;
    this.actT = 0;
    this.actDone = false;
    this.nextActAt = 0;
    this.flags = {};
    this.loseT = 0;
    this.jamT = 0;
    this.hazardT = 3;
    this.hunt = { phase: 'chase', lts: [], down: 0 };
    this.tutorial = null;
    this.clearRace();
    this.store.set({ tutorial: null });
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ act: n })); } catch { /* storage unavailable */ }
    this.store.set({ act: n, actTitle: ACTS[n - 1].title, checkpoint: n });
    this.setLocation(ACT_LOCATION[n - 1]);
    if (fresh) {
      // Fresh start or retry: rebuild the world for this act
      this.clearHostiles();
      this.stationHp = 100;
      this.removeDread();
      this.placeForAct(n);
    }
    this.comms = [];
    this.commsUntil = 0;
    const intro: Shot[] = [];
    const p = this.player;
    const R = this.route!;
    const fwdOf = (sh: Ship, out: THREE.Vector3) => out.set(0, 0, 1).applyQuaternion(sh.quat);
    switch (n) {
      case 1: {
        // The traitor: Dax Corren breaks out of the relay's vault bay in the stolen Phantom, with the
        // Lattice Key (the glowing capsule slung under his ship), and streaks off for the asteroids
        const dax = this.spawnChaser('phantom', 'target');
        dax.hp = dax.maxHp = Math.round(300 * this.diff.hp);
        dax.obj.add(this.keyCapsule(this.lib.phantom.length));
        this.quarry = dax;
        const anchors = (this.station as unknown as { anchors?: { vaultBay: { pos: THREE.Vector3 }; cameraIntro?: { pos: THREE.Vector3; look: THREE.Vector3 } } }).anchors;
        const bay = anchors ? anchors.vaultBay.pos.clone().add(STATION_POS) : new THREE.Vector3(55, -12, 85); // the vault bay on the relay
        const establish = anchors?.cameraIntro;
        let alarm = -1, blast = 0, shots = 0;
        intro.push(
          {
            // The break-in: sirens wail and the relay's emergency beacons turn red
            dur: 4.4, line: LINES.act1Intro[0],
            start: () => { (this.station as unknown as { alarm?: (on: boolean) => void }).alarm?.(true); sfx('siren', true); },
            cam: (t, c) => {
              if (establish) { c.pos.copy(establish.pos).lerp(this.v1.copy(establish.pos).lerp(establish.look, 0.15), t); c.look.copy(establish.look).lerp(bay, t * 0.5); c.fov = 46 - t * 4; }
              else { const a = 0.75 + t * 0.35; c.pos.set(Math.sin(a) * 330, 70 + t * 20, Math.cos(a) * 330); c.look.lerpVectors(STATION_POS, bay, 0.6); c.fov = 44; }
              const beat = Math.floor(t * 7);
              if (beat !== alarm) { alarm = beat; if (beat % 2 === 0) this.light(this.v1.copy(bay).add(this.v2.set(0, 30, 0)), 14000, 0xff2a2a); }
              void blast;
            },
          },
          {
            // Dax blasts out of the bay with the key and streaks past you
            dur: 3.8, line: LINES.act1Intro[1],
            start: () => { this.setState(dax, 'scripted'); dax.pos.copy(bay); this.particles.burst(bay, 40, 34, SPARKS, 0.8, 0.9, { drag: 1 }); },
            cam: (t, c) => {
              const goal = R.path.point(R.qs, 0, 0, this.v3);
              const e = t * t * (3 - 2 * t);
              dax.pos.lerpVectors(bay, goal, e * 0.9);
              this.m1.lookAt(this.v4.copy(goal).sub(bay).normalize(), this.ZERO, this.UP);
              dax.quat.setFromRotationMatrix(this.m1);
              // he snaps a couple of shots back at the relay as he goes
              if (t > 0.18 && shots < 2 && t > 0.18 + shots * 0.12) { shots++; this.enemyBolts.spawn(this.v2.copy(dax.pos), this.v4.copy(bay).sub(dax.pos).normalize().multiplyScalar(500), 1, 0); gsfx.enemyShot(); }
              const fwd = fwdOf(dax, this.v4);
              const right = this.v2.crossVectors(fwd, this.UP).normalize();
              c.pos.copy(dax.pos).addScaledVector(right, 22).addScaledVector(fwd, 6 - t * 18).add(this.v1.set(0, 7, 0));
              c.look.copy(dax.pos).addScaledVector(fwd, 20); c.fov = 52;
            },
          },
          {
            // ...and dives for the asteroid field
            dur: 4.2, line: LINES.act1Intro[2],
            start: () => this.setState(dax, 'chase'),
            cam: (t, c) => { const fwd = fwdOf(dax, this.v4); c.pos.copy(dax.pos).addScaledVector(fwd, -48 + t * 10).add(this.v1.set(0, 13, 0)); c.look.copy(dax.pos).addScaledVector(fwd, 220); c.fov = 52; },
          },
          { dur: 3.8, line: LINES.act1Intro[3], cam: (t, c) => { c.pos.set(-5, 4.5, -22).applyQuaternion(p.quat).add(p.pos); c.look.copy(dax.pos); c.fov = 56 - t * 4; } },
        );
        break;
      }
      case 2: {
        // The courier: a gunship tows the key's pod through the Armada fleet, past a dreadnought
        const gs = this.spawnChaser('bomber', 'target');
        gs.spec = { ...gs.spec, name: 'ARMADA GUNSHIP · KEY IN TOW' };
        gs.hp = gs.maxHp = Math.round(360 * this.diff.hp);
        const pod = this.keyCapsule(this.lib.bomber.length * 0.7);
        pod.position.set(0, -this.lib.bomber.length * 0.12, -this.lib.bomber.length * 0.55);
        gs.obj.add(pod);
        this.quarry = gs;
        for (const ox of [-45, 45]) this.spawnChaser('fighter', 'escort', ox, 10, 0.55);
        const at = R.path.point(DREAD_S, 560, -40, new THREE.Vector3());
        this.spawnDread(false, false, at, at.clone().add(R.path.tangent(DREAD_S, new THREE.Vector3())));
        if (this.dread) this.dread.hangarT = 1e9;
        intro.push(
          { dur: 4.6, line: LINES.act2Intro[0], cam: (t, c) => { c.pos.copy(gs.pos).add(this.v3.set(60 - t * 20, 22, -70 + t * 30).applyQuaternion(gs.quat)); c.look.copy(gs.pos).addScaledVector(fwdOf(gs, this.v4), 120); c.fov = 46; } },
          { dur: 3.4, line: LINES.act2Intro[1], cam: (t, c) => { c.pos.set(-6, 4, -20).applyQuaternion(p.quat).add(p.pos); c.look.copy(gs.pos); c.fov = 54; } },
        );
        break;
      }
      case 4: {
        // The race: Voss on the grid beside you, a denser belt down the trench, his jump gate at the end
        const v = this.spawnShip('voss', 'enemy', R.path.point(R.s + 6, 36, 0, new THREE.Vector3()), R.path.tangent(R.s + 6, new THREE.Vector3()), 'scripted');
        v.hp = v.maxHp = 9999;
        v.floor = 9999;
        this.quarry = null;
        this.setupRace(v);
        p.speed = 0;
        p.vel.set(0, 0, 0);
        const fr = newFrame();
        const gate = this.race!.gate;
        intro.push({
          // His jump gate tears open at the far end of the trench: he means to get through it with the key
          dur: 3.6,
          start: () => { this.banner('VOSS\u2019S JUMP GATE', 'Get there before him and blow it up', 'warn', 4); sfx('portalOpen') || gsfx.charge(); this.flashes.spawn(gate.position, 400, [2, 3, 6], 0.8); },
          cam: (t, c) => {
            R.path.frame(RACE_LEN - 520 + t * 90, fr);
            c.pos.copy(fr.pos).addScaledVector(fr.up, 60 - t * 15).addScaledVector(fr.right, 90 - t * 40);
            c.look.copy(gate.position); c.fov = 55 - t * 6;
          },
        });
        intro.push({
          dur: 4, line: LINES.act4Start[0],
          cam: (t, c) => {
            R.path.frame(R.s + 70, fr);
            c.pos.copy(fr.pos).addScaledVector(fr.right, 26 - t * 14).addScaledVector(fr.up, 9 + t * 4).addScaledVector(fr.tan, 30 - t * 16);
            c.look.copy(p.pos).lerp(v.pos, 0.5); c.fov = 50;
          },
        });
        break;
      }
      case 3: {
        // The trench: Voss himself, with the key
        const v = this.spawnChaser('voss', 'target');
        v.hp = v.maxHp = Math.round(420 * this.diff.hp);
        this.quarry = v;
        intro.push(
          { dur: 4.4, line: LINES.act3Intro[0], cam: (t, c) => { c.pos.copy(v.pos).add(this.v3.set(-14 + t * 6, 7, -34).applyQuaternion(v.quat)); c.look.copy(v.pos).addScaledVector(fwdOf(v, this.v4), 70); c.fov = 55; } },
          { dur: 3.2, line: LINES.act3Intro[1], cam: (t, c) => { c.pos.set(6, 3, -18).applyQuaternion(p.quat).add(p.pos); c.look.copy(v.pos); c.fov = 56; } },
        );
        break;
      }
    }
    this.target = this.quarry;
    // Power crystals: twelve along this act's route, some right on the racing line, some off to the
    // side among the rocks (worth the detour when you're hurting)
    let j = 0;
    for (const c of this.crystals) {
      const mine = c.act === n;
      c.alive = mine; // anything you didn't pick up in an act is gone
      c.obj.visible = mine;
      if (!mine) continue;
      c.alive = false; c.obj.visible = false; c.respawn = 99; // (they come out as you need them: see recycleCrystals)
      j++;
    }
    this.nextCrystalS = R.s + 900;
    const sirensOff = () => { if (n === 1) window.setTimeout(() => { sfx('siren', false); (this.station as unknown as { alarm?: (on: boolean) => void }).alarm?.(false); }, 7000); };
    if (intro.length && !this.seen['act' + n]) {
      this.seen['act' + n] = true;
      this.playCutscene(intro, () => { this.actBanner(n); sirensOff(); });
    } else { this.actBanner(n); sirensOff(); }
  }

  private actBanner(n: number) {
    this.banner(ACTS[n - 1].title, ACTS[n - 1].objective, 'info', 4);
    gsfx.wave();
  }

  private spawnBomberWave(i: number) {
    const waves: [number, AiKind[]][] = [[0, ['bomber', 'fighter', 'fighter']], [24, ['bomber', 'raider', 'raider']], [46, ['bomber', 'heavy', 'fighter']]];
    const [, kinds] = waves[i];
    const ang = -0.6 + i * 0.9;
    const base = new THREE.Vector3(Math.sin(ang) * 1700, rnd(-80, 160), -Math.cos(ang) * 1700);
    kinds.forEach((k, j) => {
      const pos = base.clone().add(this.v2.set((j - 1) * 60, j * 15, j * 40));
      const sh = this.spawnShip(k, 'enemy', pos, STATION_POS.clone().sub(pos).normalize(), k === 'bomber' ? 'bombRun' : 'run');
      if (k === 'bomber') sh.tag = 'bomber';
    });
    this.flags.wave = i + 1;
  }

  // ===========================================================================
  // Cutscenes: letterboxed camera shots with a line of dialogue each. Skippable.
  // ===========================================================================
  private playCutscene(shots: Shot[], onEnd: () => void) {
    if (!shots.length) { onEnd(); return; }
    this.cut = { shots, i: -1, t: 0, onEnd, snap: true };
    this.phase = 'cutscene';
    this.input.firing = false;
    this.nextShot();
  }

  private nextShot() {
    const c = this.cut;
    if (!c) return;
    c.i++;
    c.t = 0;
    c.snap = true;
    if (c.i >= c.shots.length) { this.endCutscene(); return; }
    const shot = c.shots[c.i];
    shot.start?.();
    const [speaker, text] = shot.line ?? [undefined, undefined];
    this.store.set({ phase: 'cutscene', cutscene: { speaker, text, skippable: true }, comms: null, banner: null });
    if (shot.line) {
      // The shot lasts as long as the line takes to say
      const d = voice.play(shot.line[1], 0.35);
      if (d) shot.dur = Math.max(shot.dur, d + 0.35);
      else gsfx.ui();
    }
  }

  private cutEndedAt = -1e9; // (Esc skips a cutscene, and the browser also lets go of the mouse on Esc)
  private endCutscene() {
    this.cutEndedAt = performance.now();
    this.hold = null; // (you carry on from where you were, at the speed you were going)
    const c = this.cut;
    if (!c) return;
    this.cut = null;
    this.phase = 'playing';
    this.last = performance.now();
    this.store.set({ phase: 'playing', cutscene: null });
    c.onEnd();
    this.mouseAim.yaw = this.mouseAim.pitch = 0;
  }

  skipCutscene() {
    const c = this.cut;
    if (!c) return;
    voice.stop();
    // Run any remaining shot starts (they set up the world), then finish
    for (let i = c.i + 1; i < c.shots.length; i++) c.shots[i].start?.();
    c.i = c.shots.length;
    this.endCutscene();
  }

  private updateCutscene(dt: number) {
    const c = this.cut;
    if (!c || this.phase !== 'cutscene') return;
    c.t += dt;
    const shot = c.shots[c.i];
    if (c.t >= shot.dur) this.nextShot();
  }

  // Jump between locations, in three beats: the drive spools up, you punch into a hyperspace tunnel
  // and ride it for a few seconds (the world is swapped out of sight behind it), then you drop out
  // at the destination. The camera rides rigidly with the ship throughout, so it never wobbles.
  private playJump(from: LocationId, to: LocationId, then: () => void, line?: [Speaker, string], viaWormhole = false) {
    const p = this.player;
    const smooth = THREE.MathUtils.smoothstep;
    this.store.set({ route: { from: LOCATION_INFO[from].name, to: LOCATION_INFO[to].name } });
    const shots: Shot[] = [
      {
        // Spool up: three-quarter view of the ship, the drive building, the view starting to stretch
        dur: 2.4, rigid: true,
        line: line ?? ['JUNO', `Course plotted for the ${LOCATION_INFO[to].name}. Punch it!`],
        start: () => { this.jumpSpool = 1; gsfx.charge(); },
        cam: (t, c) => {
          const e = smooth(t, 0, 1);
          c.pos.set(11 - e * 9, 3.2 + e * 0.6, -13 - e * 4).applyQuaternion(p.quat).add(p.pos);
          c.look.set(0, 0.5, 120).applyQuaternion(p.quat).add(p.pos);
          c.fov = 58 + e * e * 16;
          this.trauma = Math.max(this.trauma, smooth(t, 0.5, 1) * 0.42);
        },
      },
      {
        // Hyperspace: in the tunnel, behind the ship, the walls streaming past
        dur: this.hyper.dur, rigid: true,
        start: () => this.enterHyper(),
        cam: (t, c) => {
          const sway = Math.sin(t * 7.1) * 0.5;
          c.pos.set(sway, 3.4 + Math.sin(t * 5.3) * 0.25, -15.5 + Math.sin(t * 3.1) * 0.6).applyQuaternion(p.quat).add(p.pos);
          c.look.set(sway * 0.4, 1.2, 160).applyQuaternion(p.quat).add(p.pos);
          c.fov = 86 + Math.sin(t * Math.PI) * 4 + smooth(t, 0.8, 1) * 10;
          this.trauma = Math.max(this.trauma, 0.3);
        },
      },
      {
        // Drop out at the destination: the streaks collapse, the ship brakes hard, the new place resolves
        dur: 2.3, rigid: true,
        start: () => {
          this.exitHyper();
          this.clearHostiles();
          this.setLocation(to);
          this.placeForAct(this.act + 1);
          this.arrival = 1;
          this.dropped = false;
          this.flashFx = 0.9;
          this.trauma = Math.min(1, this.trauma + 0.5);
          gsfx.explosion(2.5);
          gsfx.boost();
          if (viaWormhole) {
            // ...out of a wormhole, which closes behind you
            this.portal?.dispose();
            const ex = new Portal(80, to === 'cinder' ? hdr(2.4, 0.9, 0.35) : hdr(0.45, 1.1, 2.6));
            const f = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
            ex.group.position.copy(p.pos).addScaledVector(f, -26);
            ex.group.lookAt(this.v2.copy(p.pos).addScaledVector(f, 200));
            ex.open = 1;
            ex.setOpen(true);
            this.scene.add(ex.group);
            this.portal = ex;
            this.portalTo = null;
            this.portalCloseAt = this.time + 1.4;
          }
        },
        cam: (t, c) => {
          const e = smooth(t, 0, 1);
          c.pos.set(0, 3.5 + e * 0.8, -16 - e * 3).applyQuaternion(p.quat).add(p.pos);
          c.look.set(0, 0, 200).applyQuaternion(p.quat).add(p.pos);
          c.fov = 66 + (1 - e) * 26;
        },
      },
    ];
    this.playCutscene(viaWormhole ? shots.slice(1) : shots, () => { this.jumpSpool = 0; this.exitHyper(); this.store.set({ route: null }); then(); });
    this.endRoute();
  }

  private enterHyper() {
    if (this.hyper.on) return;
    const h = this.hyper;
    h.on = true;
    h.t = 0;
    h.exit = 0;
    // Only the tunnel and your ship are drawn while you're inside (lights stay on so the ship is lit)
    h.bg = this.scene.background;
    this.scene.background = null;
    this.camera.layers.set(HYPER_LAYER);
    this.scene.traverse(o => { if ((o as THREE.Light).isLight) o.layers.enable(HYPER_LAYER); });
    this.playerRoot.traverse(o => o.layers.enable(HYPER_LAYER));
    this.flashFx = 0.85;
    this.trauma = Math.min(1, this.trauma + 0.55);
    gsfx.boost();
    gsfx.hyperspace(h.dur + 0.4);
  }

  private exitHyper() {
    const h = this.hyper;
    if (!h.on) return;
    h.on = false;
    h.level = 0;
    h.exit = 0;
    this.camera.layers.set(0);
    if (h.bg) this.scene.background = h.bg;
    h.bg = null;
    this.hyperFx.update(0, this.player.pos, this.player.quat, 0, 0);
  }

  private updateHyper(dt: number) {
    const h = this.hyper;
    if (!h.on) return;
    h.t += dt;
    h.level = Math.min(1, h.level + dt / 0.35);
    h.exit = THREE.MathUtils.smoothstep(h.t, h.dur - 1.1, h.dur);
    this.hyperFx.update(h.t, this.player.pos, this.player.quat, h.level, h.exit);
  }

  // ===========================================================================
  // Hangar: swap ships at the relay
  // ===========================================================================
  // The hangar showroom (from the main menu): ships on a turntable; the menu picks which one
  shipUnlocked(id: string) {
    const d = PLAYER_SHIPS.find(x => x.id === id);
    if (!d?.unlock) return true;
    try { return localStorage.getItem('rm-perihelion-beaten') === '1'; } catch { return false; }
  }

  openShowroom() {
    if (this.phase !== 'title') return;
    if (!this.showroom) {
      this.showroom = new Showroom(this.scene.environment);
      this.showroom.onGone(inst => this.disposeInstance(inst));
    }
    this.showroom.resize(this.width / this.height);
    this.renderPass.scene = this.showroom.scene;
    this.renderPass.camera = this.showroom.camera;
    const u = this.finalPass.uniforms;
    u.uSun.value.z = 0; u.uBlur.value = 0; u.uDamage.value = 0; u.uFlash.value = 0; u.uFade.value = 1;
    this.grade.set(1, 1, 1);
    this.phase = 'hangar';
    this.store.set({ phase: 'hangar' });
    score.play('hangar');
    this.showroomShow(Math.max(0, PLAYER_SHIPS.findIndex(x => x.id === this.shipId)), 0);
  }

  /** Show ship `index` on the platform, flying in from the left (-1) or right (1) */
  showroomShow(index: number, dir: number) {
    if (!this.showroom) return;
    const def = PLAYER_SHIPS[(index + PLAYER_SHIPS.length) % PLAYER_SHIPS.length];
    const made = playerShip(this.lib, this.assets, def);
    if (!this.shipUnlocked(def.id)) { made.inst.mat.color.setScalar(0.08); made.inst.paint(); }
    this.showroom.show(made.inst, made.template, dir);
    if (dir) sfx('shipSwap', dir) || gsfx.boost();
  }

  showroomDrag(dx: number) { this.showroom?.drag(dx); }
  showroomRelease() { this.showroom?.release(); }

  /** Leave the hangar, flying `id` from now on (if given and unlocked) */
  closeShowroom(id?: string) {
    if (this.phase !== 'hangar') return;
    if (id && this.shipUnlocked(id) && id !== this.shipId) this.selectShip(id);
    if (this.showroom) for (const inst of this.showroom.clear()) this.disposeInstance(inst);
    this.renderPass.scene = this.scene;
    this.renderPass.camera = this.camera;
    this.phase = 'title';
    this.last = performance.now();
    this.store.set({ phase: 'title' });
    score.play('menu');
  }

  private disposeInstance(inst: ShipInstance) {
    inst.mats.forEach(m => m.dispose());
    inst.flameMat.dispose();
    inst.coreMat.dispose();
    inst.glows.forEach(g => g.material.dispose());
  }

  private buildPlayerTrails() {
    this.playerTrails.forEach(t => { this.scene.remove(t.trail.mesh); t.trail.dispose(); });
    this.playerTrails = this.playerTemplate.engines.map(e => {
      const trail = new Ribbon(12, this.playerTemplate.length * 0.025, [0.22, 0.6, 1.5], 1.4);
      this.scene.add(trail.mesh);
      trail.reset(this.player.pos);
      return { trail, local: e.clone() };
    });
  }

  selectShip(id: string) {
    const choice = PLAYER_SHIPS.find(x => x.id === id);
    if (!choice) return;
    const p = this.player;
    const frac = p.hull / p.maxHull;
    this.bank.remove(this.playerInst.group);
    this.playerInst.mat.dispose();
    this.playerInst.mats.forEach(m => m.dispose());
    this.playerInst.flameMat.dispose();
    this.playerInst.coreMat.dispose();
    const made = playerShip(this.lib, this.assets, choice);
    this.playerInst = made.inst;
    this.playerInst.glows.forEach(g => g.material.color.multiplyScalar(0.4)); // the follow camera looks straight at your engines: keep them from hiding the ship
    this.bank.add(this.playerInst.group);
    this.playerTemplate = made.template;
    this.buildPlayerTrails();
    p.baseColor.copy(this.playerInst.mat.color);
    this.ship = { ...choice.mods };
    p.maxHull = 100 * choice.mods.hullMul;
    p.hull = this.phase === 'title' ? p.maxHull : Math.max(1, frac * p.maxHull);
    this.shipId = id;
    try { localStorage.setItem('rm-perihelion-ship', id); } catch { /* storage unavailable */ }
    this.store.set({ shipId: id });
    gsfx.upgrade?.();
  }

  // ===========================================================================
  // Chase hazards: rocks tumbling across your path in the belt (shoot them or dodge)
  // ===========================================================================
  private updateHazards(dt: number, playing: boolean) {
    const p = this.player;
    if (playing && this.act === 4 && this.flags.phase === 1 && this.location === 'belt' && !this.route) {
      this.hazardT -= dt;
      if (this.hazardT <= 0 && this.hazards.length < 6) {
        this.hazardT = rnd(3.5, 5.5);
        const fwd = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
        const right = this.v2.set(1, 0, 0).applyQuaternion(p.quat);
        const side = Math.random() < 0.5 ? -1 : 1;
        const at = this.v3.copy(p.pos).addScaledVector(fwd, 520).addScaledVector(right, side * 260).add(this.v4.set(0, rnd(-60, 60), 0));
        const r = rnd(7, 14);
        const mesh = new THREE.Mesh(this.assets.rockGeos[Math.floor(Math.random() * this.assets.rockGeos.length)], this.assets.rockMat);
        mesh.scale.setScalar(r);
        mesh.position.copy(at);
        this.scene.add(mesh);
        // Aimed to cross where you'll be in a few seconds
        const meet = this.v4.copy(p.pos).addScaledVector(p.vel, 3.2);
        const vel = meet.sub(at).divideScalar(3.2);
        this.hazards.push({ mesh, pos: mesh.position, vel: vel.clone(), r, hp: 3, alive: true, spin: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)) });
      }
    }
    for (const h of this.hazards) {
      h.pos.addScaledVector(h.vel, dt);
      h.mesh.rotation.x += h.spin.x * dt;
      h.mesh.rotation.y += h.spin.y * dt;
      if (playing && p.alive && p.invuln <= 0 && h.pos.distanceTo(p.pos) < h.r + 4) {
        this.damagePlayer(16, h.pos);
        this.damageHazard(h, 99);
        if (this.route) { p.speed *= 0.55; this.flags.bumped = 1; } // every rock you hit costs you ground
      }
      const ahead = this.v1.copy(h.pos).sub(p.pos).dot(this.v2.set(0, 0, 1).applyQuaternion(p.quat));
      if (ahead < -150 || h.pos.distanceTo(p.pos) > 2600) h.alive = false;
    }
    this.hazards = this.hazards.filter(h => { if (h.alive) return true; this.scene.remove(h.mesh); return false; });
  }

  private damageHazard(h: Hazard, amount: number) {
    if (!h.alive) return;
    h.hp -= amount;
    if (h.hp <= 0) {
      h.alive = false;
      this.explode(h.pos, h.r * 0.18, 'fire');
      this.debris.burst(h.pos, 10, 20, h.r * 0.15, [0.7, 0.6, 0.55]);
    }
  }

  private updateStory(dt: number) {
    this.actT += dt;
    // Comms queue
    if (this.phase === 'playing' && this.time > this.commsUntil && this.comms.length) {
      const c = this.comms.shift()!;
      const d = voice.play(c.text, 1);
      this.commsUntil = this.time + (d ? d + 0.45 : 1.6 + c.text.length * 0.03);
      this.store.set({ comms: { id: ++this.commsId, speaker: c.speaker, text: c.text } });
      if (!d) gsfx.ui();
    } else if (this.time > this.commsUntil && this.store.get().comms) this.store.set({ comms: null });
    if (this.store.get().banner && this.time > this.bannerUntil) this.store.set({ banner: null });
    this.jamT = Math.max(0, this.jamT - dt);
    // The score follows the action: the race, the lieutenants (boss theme), a fight, or the chase
    score.play(this.race ? 'race' : this.hunt.phase === 'lieutenants' ? 'boss' : this.ships.some(s => s.team === 'enemy' && s.alive && !s.chase && !s.lt) || this.dread ? 'battle' : 'chase');

    if (this.actDone) {
      if (this.time >= this.nextActAt && !this.comms.length && this.time > this.commsUntil - 1) this.advance();
      return;
    }
    if (this.race || (this.portal && this.portalArmed)) return; // the race and the wormhole run themselves
    const q = this.quarry;
    const R = this.route;
    if (!q || !R || this.phase !== 'playing') return;
    this.flags.t = (this.flags.t ?? 0) + dt; // time actually flying this act
    const T = this.flags.t;
    const frac = q.hp / q.maxHp;
    const down = q.dying >= 0 || !q.alive;
    const once = (k: string) => { if (this.flags[k]) return false; this.flags[k] = 1; return true; };
    const h = this.hunt;
    const n = this.act;
    // Shared: losing him (only while he's in sight), bumping rocks
    if (!down && h.phase !== 'lieutenants' && !this.tutorial) {
      if (R.dist > 1000 && T > (this.flags.loseAt ?? -99) + 16) {
        this.flags.loseAt = T;
        if (once('loseFirst')) this.say(n === 1 ? LINES.act1Lose : n === 2 ? LINES.act2Lose : LINES.act3Lose);
        else this.sayPick('lose');
      }
      if (R.farT > ESCAPE_TIME) { this.fail(R.cfg.lost); return; }
    }
    if (this.flags.bumped && once('hitSaid')) this.say(LINES.act1Hit);
    if (down && !this.flags.down) for (const e of this.ships) if (e.chase?.role === 'escort') e.chase.lead = 3; // escorts scatter
    if (n === 2) {
      if (R.s > DREAD_S - 1900 && once('flak')) this.say(LINES.act2Flak);
      if (this.dread && R.s > DREAD_S + 2600) this.removeDread();
    }

    // 1. The chase, until he calls in his lieutenants (he can't be finished off before then)
    if (h.phase === 'chase') {
      const callAt = [0.74, 0.7, 0.66][n - 1];
      q.floor = Math.round(q.maxHp * (callAt - 0.05));
      const trained = this.flags.trainedAt ?? 0;
      if (n === 1) {
        if (T > 0.8 && once('train')) {
          let done = false;
          try { done = localStorage.getItem(TUTORIAL_KEY) === '1'; } catch { /* storage unavailable */ }
          if (done) { this.say(LINES.act1Start); this.flags.trainedAt = T; } else this.startTutorial();
        }
        if (!this.tutorial && T > trained + 7 && once('rocks')) this.say(LINES.act1Rocks);
      } else if (n === 2) {
        if (T > 1.2 && once('start')) this.say(LINES.act2Start);
        if (T > 8 && once('fighters')) { this.say(LINES.act2Fighters); for (const ox of [-55, 55]) this.spawnChaser('fighter', 'escort', ox, -6, 0.5, 380); }
      } else if (n === 3) {
        if (T > 1.2 && once('start')) this.say(LINES.act3Start);
        if (T > 10 && once('mines')) this.say(LINES.act3Mines);
      }
      if (!this.tutorial && T > trained + 6 && (frac <= callAt || T > trained + 42)) this.callLieutenants();
      return;
    }
    // 2. His lieutenants: nothing to do but beat them (see lieutenantDown)
    if (h.phase === 'lieutenants') return;

    // 3. Back on his trail: run him down
    switch (n) {
      case 1:
        if (frac < 0.5 && once('taunt')) { this.flags.mines = 1; this.say(LINES.act1Taunt); }
        if (frac < 0.28 && once('plead')) this.say(LINES.act1Plead);
        if (frac <= 0.32 && once('gate')) this.openPortalAhead(ACT_LOCATION[n]);
        if (down && once('down')) this.endAct1(q);
        break;
      case 2:
        if (frac <= 0.32 && once('gate')) this.openPortalAhead(ACT_LOCATION[n]);
        if (down && once('down')) this.endAct2(q);
        break;
      case 3:
        // Voss doesn't go down here: with his shields failing he challenges you to a race
        if (frac < 0.45 && once('desperate')) this.say(LINES.act3Desperate);
        if (frac <= 0.27 && once('race')) this.raceChallenge(q);
        break;
    }
  }

  // ===========================================================================
  // Radio chatter from pools, so the same line doesn't come round again and again
  // ===========================================================================
  private sayPick(pool: 'lose' | 'kill' | 'hurt' | 'act4Ahead' | 'act4Behind' | 'ltTail' | 'ltPassed') {
    const lines = LINES[pool] as [Speaker, string][];
    let i = Math.floor(Math.random() * lines.length);
    if (lines.length > 1 && i === this.lastPick[pool]) i = (i + 1) % lines.length;
    this.lastPick[pool] = i;
    this.say([lines[i]]);
  }

  /** A line from a pool, now and then, never more often than every `gap` seconds */
  private bark(pool: 'kill' | 'hurt', chance: number, gap: number) {
    if (this.time < (this.barkAt[pool] ?? -99) || this.comms.length > 1 || Math.random() > chance) return;
    this.barkAt[pool] = this.time + gap;
    this.sayPick(pool);
  }

  private quarryShown() {
    const q = this.quarry;
    return !!q && q.alive && q.dying < 0 && q.obj.visible;
  }

  // ===========================================================================
  // Training: the first time you fly Act I, the game slows right down and shows you each control,
  // waiting until you try it (Tab skips)
  // ===========================================================================
  private tutorialSteps() {
    const touch = this.touch, pad = this.pad;
    const all = [
      { id: 'thrust', title: pad ? 'Hold RT to throttle up' : 'Hold W to throttle up', keys: pad ? ['RT'] : ['W'], hint: 'Speed is how you keep up with him. Let go and you ease back to cruise.' },
      { id: 'steer', title: touch ? 'Drag the left stick to steer' : pad ? 'Steer with the left stick' : 'Move the mouse to steer', keys: touch ? ['LEFT STICK'] : pad ? ['L-STICK'] : ['MOUSE', '↑ ↓ ← →'], hint: 'Up climbs, down dives, left and right turn.' },
      { id: 'fire', title: touch ? 'Hold FIRE to shoot' : pad ? 'Hold A to fire' : 'Hold the left mouse button or SPACE to fire', keys: touch ? ['FIRE'] : pad ? ['A'] : ['CLICK', 'SPACE'], hint: 'Put the crosshair on him. Hold to keep firing.' },
      { id: 'boost', title: touch ? 'Hold BOOST' : pad ? 'Hold X to boost' : 'Hold SHIFT to boost', keys: touch ? ['BOOST'] : pad ? ['X'] : ['SHIFT'], hint: 'Boost drains fast. Yellow crystals refill it.' },
      { id: 'missile', title: touch ? 'Hold MSL with him in your sights' : pad ? 'Hold B with him in your sights' : 'Hold E (or right-click) with him in your sights', keys: touch ? ['MSL'] : pad ? ['B'] : ['E', 'RIGHT-CLICK'], hint: 'Two bars close in on him; when they meet, the missile fires itself and never misses. F pops flares against his missiles.' },
    ];
    return touch ? all.filter(x => x.id !== 'thrust') : all; // (on touch the throttle is automatic)
  }

  private startTutorial() {
    this.tutorial = { step: 0, t: 0, acc: 0, shots: this.shots, missiles: 0, boostT: 0, thrustT: 0 };
    this.steerAcc = 0;
    this.showTutorial();
  }

  private tutorialSlow() {
    const id = this.tutorialSteps()[this.tutorial?.step ?? 0]?.id;
    return id === 'missile' ? 0.5 : 0.22;
  }

  private showTutorial() {
    const tu = this.tutorial;
    const steps = this.tutorialSteps();
    if (!tu || !steps[tu.step]) { this.store.set({ tutorial: null }); return; }
    const st = steps[tu.step];
    this.store.set({ tutorial: { step: tu.step + 1, total: steps.length, title: st.title, keys: st.keys, hint: st.hint } });
    sfx('tutorialPing') || gsfx.ui();
  }

  private updateTutorial(rdt: number) {
    const tu = this.tutorial!;
    const steps = this.tutorialSteps();
    const st = steps[tu.step];
    if (!st) { this.endTutorial(true); return; }
    tu.t += rdt;
    const k = this.input.keys, p = this.player;
    let done = false;
    switch (st.id) {
      case 'thrust': tu.thrustT += k.has('w') || k.has('arrowup') || this.input.padThrottle > 0.5 ? rdt : 0; done = tu.thrustT > 0.2; break;
      case 'steer': {
        const arrows = ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', '4', '5', '6', '8'].some(x => k.has(x));
        tu.acc += this.steerAcc + (Math.abs(this.input.stickX) + Math.abs(this.input.stickY) + (arrows ? 1 : 0)) * rdt * 1.6;
        this.steerAcc = 0;
        done = tu.acc > 0.5;
        break;
      }
      case 'fire': done = this.shots - tu.shots >= 3; break;
      case 'boost': tu.boostT += p.boosting ? rdt : 0; done = tu.boostT > 0.2; break;
      case 'missile': done = tu.missiles > 0 || tu.t > 15; break;
    }
    if (!done) return;
    tu.step++;
    tu.t = 0; tu.acc = 0; tu.shots = this.shots;
    gsfx.pickup();
    if (tu.step >= steps.length) this.endTutorial(true);
    else this.showTutorial();
  }

  private endTutorial(completed: boolean) {
    this.tutorial = null;
    this.store.set({ tutorial: null });
    try { localStorage.setItem(TUTORIAL_KEY, '1'); } catch { /* storage unavailable */ }
    this.say(completed ? LINES.act1TrainDone : LINES.act1Start);
    this.flags.trainedAt = this.flags.t ?? 0;
  }

  skipTutorial() { if (this.tutorial) this.endTutorial(false); }

  /** Move the training on (its Next button) */
  nextTutorial() {
    const tu = this.tutorial;
    if (!tu) return;
    tu.step++; tu.t = 0; tu.acc = 0; tu.shots = this.shots;
    gsfx.pickup();
    if (tu.step >= this.tutorialSteps().length) this.endTutorial(true); else this.showTutorial();
  }

  // Pressing the key the training shows moves it on straight away
  private tutorialKey(k: string) {
    const id = this.tutorialSteps()[this.tutorial!.step]?.id;
    const hit = (id === 'thrust' && (k === 'w' || k === 'arrowup')) || (id === 'steer' && ['arrowleft', 'arrowright', 'arrowup', 'arrowdown', 'a', 'd'].includes(k))
      || (id === 'fire' && k === ' ') || (id === 'boost' && k === 'shift') || (id === 'missile' && k === 'e');
    if (hit) window.setTimeout(() => { if (this.tutorial && this.tutorialSteps()[this.tutorial.step]?.id === id) this.nextTutorial(); }, 350);
  }

  /** Capture the mouse for aiming (call from a click, e.g. the Launch button) */
  captureMouse() { this.requestAim(); }

  /** Show the training again next time (from the settings) */
  resetTutorial() { try { localStorage.removeItem(TUTORIAL_KEY); } catch { /* storage unavailable */ } }

  // ===========================================================================
  // Lieutenants: the villain calls in two and runs. They make head-on attack runs from in front of
  // you, break away past you, swing wide and come back round ahead for another (Star Wars-style
  // jousting passes); they never sit on your tail. Beat both and you're back on his trail.
  // ===========================================================================
  private callLieutenants() {
    const n = this.act, q = this.quarry!, R = this.route!, p = this.player;
    this.hunt = { phase: 'lieutenants', lts: [], down: 0 };
    q.floor = q.hp;
    for (const e of this.ships) if (e.chase?.role === 'escort') e.chase.lead = 3; // his escorts scatter
    if (n === 1) this.say(LINES.act1Call);
    else if (n === 2) this.say(LINES.act2Call);
    else { this.say(LINES.act3Aces); this.say(LINES.act3Call); }
    const defs = LIEUTENANTS[n - 1];
    defs.forEach((def, i) => {
      const side = i === 0 ? -1 : 1;
      const pos = R.path.point(R.s + 650 + i * 70, side * 120, 25 + i * 30, new THREE.Vector3());
      const l = this.spawnShip(def.kind, 'enemy', pos, this.ta.copy(p.pos).sub(pos).normalize(), 'engage');
      l.hp = l.maxHp = Math.round(def.hp * this.diff.hp);
      l.spec = { ...l.spec, name: `${def.name} · ${def.title.toUpperCase()}`, score: 2000 };
      l.lt = { name: def.name, mode: 'ahead', t: -4 * i, side, burst: 0, burstT: 1.5 + i, off: 650 + i * 70, x: side * 120, y: 25 + i * 30, exposed: 0 };
      l.missileCd = 8 + i * 6;
      l.speed = 170;
      this.hunt.lts.push(l);
      this.flashes.spawn(pos, 90, [3, 2, 6], 0.5);
      this.shockwaves.spawn(pos, 80, [1.6, 1, 3.2], 0.7, this.camera.position);
    });
    sfx('lieutenantArrive') || gsfx.boost();
    const [a, b] = defs;
    this.banner(`${a.name} & ${b.name}`, `${a.title}s. Take them both down`, 'warn', 3.6);
    this.target = this.hunt.lts[0];
  }

  // Lieutenants are always out in front of you on the route through the asteroids, faster than you
  // cruise. Get close and they pull away (you can never catch them, so they never end up above or
  // below you); fall behind and they ease off a little. They fight with tail guns, bursts fired
  // backwards that you can see coming and dodge, and now and then a missile (flares, F, beat it).
  private updateLieutenant(s: Ship, dt: number) {
    const L = s.lt!, p = this.player, R = this.route;
    if (!R) return;
    L.t += dt;
    const playing = this.phase === 'playing';
    // How fast you're actually making progress along the route
    const mine = this.rsSpeed;
    const minGap = L.side < 0 ? 200 : 260;
    let v = 178; // faster than your cruise, slower than full throttle: hold W to close in
    if (L.off < minGap) v = Math.max(v, mine + (minGap - L.off) * 1.6); // too close: he pulls away
    else if (L.off > 520) v = Math.min(v, mine - 10); // far ahead: he waits for you
    L.off += (v - mine) * dt;
    L.off = Math.max(L.off, minGap * 0.7);
    const along = R.s + L.off;
    // Weave about the lane (and follow you if you stray off it)
    const fp = R.path.frame(R.s, this.chaseFrame);
    const rel = this.tb.copy(p.pos).sub(fp.pos);
    const px = rel.dot(fp.right), py = rel.dot(fp.up);
    const wx = px * 0.85 + L.side * 55 + 45 * Math.sin(L.t * 0.55 + L.side * 2) + 14 * Math.sin(L.t * 1.7);
    const wy = py * 0.85 + 18 * L.side + 26 * Math.sin(L.t * 0.47 + 1);
    L.x += (wx - L.x) * (1 - Math.exp(-dt * 1.5));
    L.y += (wy - L.y) * (1 - Math.exp(-dt * 1.5));
    const prev = this.ta.copy(s.pos);
    this.clearLine(s, along, L.x, L.y, dt);
    R.path.point(along, this.offX, this.offY, s.pos);
    s.vel.copy(s.pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
    s.speed = s.vel.length();
    const f = R.path.frame(along, this.chaseFrame);
    const lateral = clamp(s.vel.dot(f.right), -200, 200);
    const vertical = clamp(s.vel.dot(f.up), -200, 200);
    const roll = clamp(f.bank + lateral * 0.007, -0.9, 0.9);
    this.m1.lookAt(this.tb.copy(f.tan).addScaledVector(f.right, lateral * 0.0025).addScaledVector(f.up, vertical * 0.0025).normalize(), this.ZERO, this.tc.copy(f.up).multiplyScalar(Math.cos(roll)).addScaledVector(f.right, Math.sin(roll)));
    s.quat.setFromRotationMatrix(this.m1);
    this.shipEngines(s, dt, clamp(s.speed / 220, 0.4, 1), v > 240 ? 1 : 0);
    if (playing) {
      const d = s.pos.distanceTo(p.pos);
      s.fireCd -= dt;
      L.burstT -= dt;
      // Tail guns: a burst every couple of seconds, aimed back at you (dodge them)
      if (d < 1100) {
        if (L.burst <= 0 && L.burstT <= 0) L.burst = 3 + Math.floor(Math.random() * 3);
        if (L.burst > 0 && s.fireCd <= 0) {
          s.fireCd = 0.13;
          L.burst--;
          const tail = this.td.set(0, 0, -this.lib[s.kind].length * 0.5).applyQuaternion(s.quat).add(s.pos);
          this.turretShot(tail, this.playerTarget(), s.spec.dmg * 0.95, 0.02, 0);
          this.flashes.spawn(tail, 6, [5, 2.2, 1], 0.08);
          sfx('enemyBlaster', d) || gsfx.enemyShot();
          if (L.burst === 0) L.burstT = rnd(1.2, 2.1) / this.diff.fire;
        }
      }
      this.enemyMissile(s, dt);
    }
    this.shipDamageFx(s.pos, s.quat, s.hardpoints, 1 - s.hp / s.maxHp, dt, s, s.inst.mat, s.baseColor, s.hitFlash);
    for (const r of s.ribbons) r.trail.update(this.v4.copy(r.local).applyQuaternion(s.quat).add(s.pos), this.camera.position, 0.8);
  }

  // Enemy missiles: a lock warning first (a rising tone and "MISSILE LOCK"), then the missile comes
  // at you from behind his ship. Pop flares (F) before it arrives and it chases them instead.
  private enemyMissile(s: Ship, dt: number) {
    s.missileCd -= dt;
    const p = this.player;
    if (!s.obj.visible || s.pos.distanceTo(p.pos) > 1400) { s.missileCd = Math.max(s.missileCd, 3); return; }
    if (s.missileCd > 1.8) return;
    if (s.missileCd > 0) { this.lockWarnUntil = this.time + 0.2; return; }
    s.missileCd = rnd(13, 19) / this.diff.fire;
    if (s.pos.distanceTo(p.pos) > 1400 || !p.alive) return;
    const tail = this.td.set(0, 0, -this.lib[s.kind].length * 0.6).applyQuaternion(s.quat).add(s.pos);
    const dir = this.tc.copy(p.pos).sub(tail).normalize();
    this.spawnMissile(tail, dir.multiplyScalar(90).add(s.vel), this.playerTarget(), 'enemy');
    sfx('missileLaunch') || gsfx.missile();
  }

  /** Pop flares: enemy missiles chasing you go for them instead and burst short of you */
  /** Make a HUD row blink (out of missiles, no flares...) instead of a banner across the screen */
  private hudFlash(key: 'missiles' | 'flares' | 'boost' | 'guns') { this.store.set({ hudFlash: { key, at: performance.now() } }); }

  deployFlares() {
    const p = this.player;
    if (this.phase !== 'playing' || !p.alive || this.flareCd > 0) return;
    if (p.flares <= 0) { gsfx.ui(); this.hudFlash('flares'); return; }
    p.flares--;
    this.flareCd = 0.8;
    // throw them out towards the nearest missile coming for you, so it meets them well short of you
    let threat: Missile | null = null, td = Infinity;
    for (const m of this.missiles) if (m.team === 'enemy' && !m.decoyed) { const d = m.pos.distanceTo(p.pos); if (d < td) { td = d; threat = m; } }
    this.spawnFlares(p.pos, p.vel, 'ally', threat ? this.v4.copy(threat.pos).sub(p.pos).normalize() : undefined);
    sfx('flare') || gsfx.charge();
    // Every missile on its way to you goes for a flare instead (the nearest one to it) and bursts on it
    const fresh = this.flares.slice(-8);
    for (const m of this.missiles) {
      if (m.team !== 'enemy' || m.decoyed) continue;
      const d = m.pos.distanceTo(p.pos);
      if (d < 12) continue; // too late
      m.decoyed = true;
      let best = fresh[0], bd = Infinity;
      for (const f of fresh) { const fd = f.pos.distanceTo(m.pos); if (fd < bd) { bd = fd; best = f; } }
      m.target = best ? ({ pos: best.pos, alive: true, radius: 3 } as unknown as Target) : null;
      m.life = Math.min(m.life, 3);
    }
  }

  private lieutenantDown(s: Ship) {
    s.obj.updateMatrixWorld(true);
    const w = makeWreck(this.lib[s.kind], s.inst, s.inst.group.matrixWorld, s.vel, 8);
    this.scene.add(w.group);
    this.wrecks.push(w);
    this.explode(s.pos, 2.6, 'fire', this.v1.copy(s.vel).multiplyScalar(0.4));
    s.alive = false;
    if (this.target === s) this.target = null;
    this.addScore(2000, s.pos, `+${Math.round(2000 * this.diff.score).toLocaleString()} ${s.lt!.name}`);
    this.hunt.down++;
    const n = this.act;
    if (this.hunt.down === 1) {
      this.say(n === 1 ? LINES.act1LtDown : n === 2 ? LINES.act2LtDown : LINES.act3LtDown);
      const other = this.hunt.lts.find(x => x.alive && x !== s);
      if (other) this.target = other;
    } else this.bringBackQuarry();
  }

  private bringBackQuarry() {
    const q = this.quarry, R = this.route, n = this.act;
    this.hunt.phase = 'return';
    this.say(n === 1 ? LINES.act1LtBoth : n === 2 ? LINES.act2LtBoth : LINES.act3LtBoth);
    if (!q || !R) return;
    // You catch up with him: he's back in sight, a little way ahead
    R.qs = R.s + 760;
    R.qSpeed = R.cfg.pace;
    R.farT = 0;
    R.path.point(R.qs, 0, 20, q.pos);
    q.obj.visible = true;
    q.floor = n === 3 ? Math.round(q.maxHp * 0.25) : 0;
    this.flags.returnAt = this.flags.t ?? 0;
    this.target = q;
    this.banner('BACK ON HIS TRAIL', `${ACTS[n - 1].target} · ${Math.round(R.qs - R.s)} m ahead`, 'info', 3);
    if (n === 1) this.say(LINES.act1Resume);
    else if (n === 2) this.say(LINES.act2Half);
  }

  // ===========================================================================
  // Wreckage
  // ===========================================================================
  // On the title screen, relay fighters sweep past now and then, so the menu's backdrop is alive
  private traffic: { s: Ship; t: number; from: THREE.Vector3; to: THREE.Vector3 }[] = [];
  private trafficT = 2;
  private updateTraffic(dt: number) {
    if (this.phase === 'title') {
      this.trafficT -= dt;
      if (this.trafficT <= 0 && this.traffic.length < 3) {
        this.trafficT = rnd(4, 8);
        const c = this.camera.position;
        const side = Math.random() < 0.5 ? -1 : 1;
        const right = this.ta.set(1, 0, 0).applyQuaternion(this.camera.quaternion);
        const fwd = this.tb.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
        const depth = rnd(140, 320);
        const from = c.clone().addScaledVector(fwd, depth).addScaledVector(right, -side * 520).add(this.tc.set(0, rnd(-40, 60), 0));
        const to = c.clone().addScaledVector(fwd, depth * rnd(0.7, 1.3)).addScaledVector(right, side * 520).add(this.tc.set(0, rnd(-40, 60), 0));
        const n = Math.random() < 0.5 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          const off = this.td.set(rnd(-30, 30), rnd(-12, 12), i * 40);
          const s = this.spawnShip('wingman', 'ally', from.clone().add(off), to.clone().sub(from).normalize(), 'scripted');
          this.traffic.push({ s, t: -i * 0.35, from: from.clone().add(off), to: to.clone().add(off) });
        }
      }
    }
    for (const tr of this.traffic) {
      tr.t += dt;
      const k = Math.max(0, tr.t) / 5;
      tr.s.pos.lerpVectors(tr.from, tr.to, k);
      this.m1.lookAt(this.ta.copy(tr.to).sub(tr.from).normalize(), this.ZERO, this.UP);
      tr.s.quat.setFromRotationMatrix(this.m1).multiply(this.q1.setFromAxisAngle(this.tb.set(0, 0, 1), Math.sin(tr.t * 1.3) * 0.3));
      this.shipEngines(tr.s, dt, 1, 0.5);
      if (k >= 1 || this.phase !== 'title') tr.s.alive = false;
    }
    this.traffic = this.traffic.filter(tr => tr.s.alive);
  }

  private updateWrecks(dt: number) {
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      const alive = updateWreck(w, dt, (piece: WreckPiece) => {
        const at = piece.mesh.position;
        this.particles.burst(at, 1, 3, FIRE, 0.7 + piece.size * 0.15, 0.4, { fire: true, grow: 1.3, drag: 2, gain: 0.55 });
        this.particles.burst(at, 1, 2, SMOKE, 2 + piece.size * 0.45, 2.2, { grow: 2.4, drag: 1 });
      }, at => this.explode(this.v1.copy(at), 0.9, 'fire'));
      if (!alive) { disposeWreck(w); this.wrecks.splice(i, 1); if (w === this.deathWreck) this.deathWreck = null; }
    }
  }

  // ===========================================================================
  // Wormholes: between acts a portal tears open ahead; fly through it to travel on (like the rift
  // over New York in The Avengers). You come out of another one at the far end.
  // ===========================================================================
  private openPortal(to: LocationId) {
    const p = this.player;
    this.clearHostiles();
    this.portal?.dispose();
    const tint = to === 'cinder' ? hdr(2.4, 0.9, 0.35) : hdr(0.45, 1.1, 2.6);
    const portal = new Portal(90, tint);
    this.portalArmed = true;
    const fwd = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
    fwd.y *= 0.3;
    fwd.normalize();
    portal.group.position.copy(p.pos).addScaledVector(fwd, 720);
    portal.group.lookAt(p.pos);
    portal.setOpen(true);
    this.scene.add(portal.group);
    this.portal = portal;
    this.portalT = 0;
    this.portalTo = to;
    this.say(to === 'cinder' ? LINES.act1Portal : LINES.act2Portal);
    sfx('portalOpen') || gsfx.charge();
    sfx('portalLoop', true);
    this.flashes.spawn(portal.group.position, 300, [3, 4, 7], 0.7);
    this.shockwaves.spawn(portal.group.position, 260, [1.4, 2, 4], 0.9, this.camera.position);
    this.banner('A WORMHOLE IS OPEN', 'Fly through it before it closes', 'info', 3.4);
  }

  /** Near the end of an act, with the villain badly hurt, a wormhole opens far up the route: his way
   *  out. It stays ahead of him (he never makes it), and once he's beaten it's yours to fly through. */
  private portalArmed = true;
  private portalS = 0;
  private openPortalAhead(to: LocationId) {
    const R = this.route;
    if (!R || this.portal) return;
    const tint = to === 'cinder' ? hdr(2.4, 0.9, 0.35) : hdr(0.45, 1.1, 2.6);
    const portal = new Portal(90, tint);
    this.portalS = R.qs + 1600;
    this.placePortalOnRoute(portal);
    portal.setOpen(true);
    this.scene.add(portal.group);
    this.portal = portal;
    this.portalT = 0;
    this.portalTo = to;
    this.portalArmed = false;
    sfx('portalOpen') || gsfx.charge();
    sfx('portalLoop', true);
    this.flashes.spawn(portal.group.position, 300, [3, 4, 7], 0.7);
    this.banner('A WORMHOLE IS OPENING AHEAD', 'He\u2019s running for it. Finish him first!', 'warn', 3);
  }

  private placePortalOnRoute(P: Portal) {
    const R = this.route!;
    R.path.point(this.portalS, 0, 10, P.group.position);
    P.group.lookAt(R.path.point(this.portalS - 200, 0, 10, this.v1));
  }

  private updatePortal(dt: number, playing: boolean) {
    const P = this.portal;
    if (!P) return;
    P.update(dt, this.time);
    if (this.portalTo && !this.portalArmed) {
      // Still his: it keeps its distance ahead of him (he never quite reaches it)
      const R = this.route;
      if (R && !this.portalFixed && R.qs + 900 > this.portalS) { this.portalS = R.qs + 900; this.placePortalOnRoute(P); }
      // he's beaten and you're already there before the radio's done: straight through
      if (this.portalFixed && this.actDone && playing && this.player.alive && P.passedThrough(this.prevPos, this.player.pos)) {
        this.portalArmed = true; this.nextActAt = Infinity; this.clearHostiles(); this.enterPortal();
      }
      return;
    }
    // Closing: it shrinks as the time runs out. Miss it and the key is gone.
    if (this.portalTo && this.portalCloseT > 0 && playing && this.player.alive) {
      this.portalCloseT -= dt;
      const f = clamp(this.portalCloseT / this.portalTotal, 0, 1);
      P.setTarget(0.3 + 0.5 * f);
      if (this.portalCloseT <= 0) {
        P.setOpen(false);
        sfx('portalLoop', false);
        this.fail(this.act === 1 ? 'The wormhole closed before you reached it. Dax\u2019s key is gone.' : 'The wormhole closed before you reached it. Voss got away with the key.');
        return;
      }
    }
    if (!this.portalTo) {
      // The exit portal you came out of closes behind you
      if (this.time > this.portalCloseAt) P.setOpen(false);
      if (P.open <= 0.004 && this.time > this.portalCloseAt) { P.dispose(); this.portal = null; }
      return;
    }
    if (!playing || !this.player.alive) return;
    this.portalT += dt;
    const p = this.player;
    // Once you're close it draws you in a little, so it's easy to hit; if you dawdle, it pulls you in
    const toP = this.v1.copy(P.group.position).sub(p.pos);
    const d = toP.length();
    const pull = d < 420 ? 0.5 : 0;
    if (pull) {
      this.m1.lookAt(toP.normalize(), this.ZERO, this.UP);
      p.quat.rotateTowards(this.q1.setFromRotationMatrix(this.m1), dt * pull);
    }
    if (P.passedThrough(this.prevPos, p.pos)) this.enterPortal();
  }

  private portalCloseAt = 0;

  private enterPortal() {
    const to = this.portalTo!;
    const from = this.location;
    const n = this.act;
    this.portalTo = null;
    sfx('portalEnter') || gsfx.boost();
    sfx('portalLoop', false);
    this.portal?.setOpen(false);
    this.portalCloseAt = this.time;
    this.playJump(from, to, () => this.beginAct(n + 1, false), undefined, true);
  }

  // ===========================================================================
  // Act IV: the race to the jump gate. Rings down the trench give a burst of speed; weapons are
  // dead near the gate's field; first through the gate keeps the key.
  // ===========================================================================
  private setupRace(v: Ship) {
    const R = this.route!;
    // (no rings: just the asteroids between you and his gate)
    const ringGeo = new THREE.BufferGeometry();
    const rings: Race['rings'] = [];
    // The jump gate: a huge ring with its field shimmering inside it
    const gate = new THREE.Group();
    const frame = new THREE.Mesh(new THREE.TorusGeometry(150, 11, 24, 128), this.assets.hullMat);
    gate.add(frame);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const node = new THREE.Mesh(new THREE.BoxGeometry(26, 26, 34), this.assets.darkMat);
      node.position.set(Math.cos(a) * 150, Math.sin(a) * 150, 0);
      node.rotation.z = a;
      gate.add(node);
      const light = glowSprite(this.assets, i % 2 ? hdr(0.6, 2.4, 5) : hdr(5, 1, 0.6), 18);
      light.position.set(Math.cos(a) * 168, Math.sin(a) * 168, 0);
      gate.add(light);
    }
    const field = new Portal(140, hdr(0.5, 1.4, 3));
    field.setOpen(true);
    gate.add(field.group);
    R.path.point(RACE_LEN, 0, 0, gate.position);
    gate.lookAt(this.v1.copy(gate.position).sub(R.path.tangent(RACE_LEN, this.v2)));
    this.scene.add(gate);
    // Its power core, in the middle of the field: shoot it (guns and missiles) to blow the gate
    const core = glowSprite(this.assets, hdr(4, 1.6, 0.7), 70);
    gate.add(core);
    this.raceCore = { kind: 'torpedo', obj: core, pos: gate.position, vel: new THREE.Vector3(), hp: GATE_HP, maxHp: GATE_HP, alive: true, radius: 75, life: Infinity } as Torpedo & { maxHp: number };
    this.race = {
      voss: v, vs: R.s + 6, vSpeed: 0, vBurst: 0, x: 34, y: 0, rings, next: 0, vNext: 0, gate, countdown: 4.3,
      started: false, done: false, burst: 0, lead: 0, leadT: 0, said: {},
    };
    this.raceField = field;
    this.raceRingGeo = ringGeo;
    this.layoutField(true); // no rocks through the gate
  }

  private raceField: Portal | null = null;
  private raceCore: (Torpedo & { maxHp: number }) | null = null;

  /** The gate's core is destroyed: the whole gate goes up, right in front of Voss */
  private blowGate() {
    const r = this.race, c = this.raceCore;
    if (!r || !c || r.done) return;
    c.alive = false;
    this.explode(c.pos, 6, 'fire');
    this.explode(c.pos, 4, 'plasma');
    this.flashes.spawn(c.pos, 600, [5, 3, 2], 0.9);
    this.shockwaves.spawn(c.pos, 420, [3, 1.6, 1], 1.1, this.camera.position);
    this.trauma = Math.min(1, this.trauma + 0.6);
    this.addScore(5000, c.pos, '+5000 GATE DESTROYED');
    this.finishRace(true);
  }
  private raceRingGeo: THREE.BufferGeometry | null = null;

  private clearRace() {
    const r = this.race;
    if (!r) return;
    for (const g of r.rings) { this.scene.remove(g.obj); (g.obj.material as THREE.Material).dispose(); }
    this.raceRingGeo?.dispose();
    this.raceField?.dispose();
    this.raceCore = null;
    r.gate.removeFromParent();
    r.gate.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && m.geometry) m.geometry.dispose(); });
    this.race = null;
    this.raceField = null;
    this.store.set({ race: null });
  }

  /** Before the start: both ships on the grid, engines revving, the countdown */
  private raceGrid(dt: number) {
    const r = this.race!, p = this.player;
    p.speed = 0;
    p.vel.set(0, 0, 0);
    this.playerRoot.position.copy(p.pos);
    this.playerRoot.quaternion.copy(p.quat);
    const rev = this.input.keys.has('w') || this.input.padThrottle > 0.3 ? 1 : 0.15;
    driveEngines(this.playerInst, this.playerTemplate.length, this.time, dt, rev, 0, rev * 0.6);
    if (this.phase !== 'playing') return;
    const before = Math.ceil(r.countdown);
    r.countdown -= dt;
    const after = Math.ceil(r.countdown);
    if (after !== before && after >= 1 && after <= 3) { sfx('countdown', after) || gsfx.lock(); }
    if (r.countdown <= 0) {
      r.started = true;
      p.speed = HANDLING.cruise * 0.7;
      sfx('countdown', 0) || gsfx.wave();
      this.banner('GO!', 'Reach his gate first and blow it up', 'good', 2);
    }
  }

  private raceSnapshot(): Snapshot['race'] {
    const r = this.race, R = this.route;
    if (!r || !R) return null;
    return {
      place: R.s >= r.vs ? 1 : 2, gate: this.raceCore ? Math.max(0, this.raceCore.hp / this.raceCore.maxHp) : 0, toGate: Math.max(0, Math.round(RACE_LEN - R.s)),
      gap: Math.round(Math.abs(R.s - r.vs)), countdown: r.started ? null : Math.max(0, Math.ceil(r.countdown)), burst: r.burst > 0,
    };
  }

  private updateRace(dt: number, playing: boolean) {
    const r = this.race!, R = this.route, p = this.player, v = r.voss;
    this.raceField?.update(dt, this.time);
    if (!R) return;
    if (!r.started) {
      // On the grid beside you
      R.path.point(r.vs, r.x, r.y, v.pos);
      this.m1.lookAt(R.path.tangent(r.vs, this.v1), this.ZERO, this.UP);
      v.quat.setFromRotationMatrix(this.m1);
      this.shipEngines(v, dt, 0.25 + 0.2 * Math.max(0, Math.sin(this.time * 3)), 0);
      return;
    }
    r.burst = 0;
    if (r.done) return;
    // Voss: rides the trench, hitting most of the rings. The pace is set so a good run beats him:
    // he eases off when he's well ahead and pushes when he's behind, so it stays close.
    const gap = r.vs - R.s; // + he's ahead
    let want = 232 * [0.94, 1, 1.05][['cadet', 'pilot', 'ace'].indexOf(this.difficulty)];
    if (gap > 220) want -= Math.min(55, (gap - 220) * 0.12);
    else if (gap < -160) want += Math.min(50, (-160 - gap) * 0.14);
    r.vBurst = Math.max(0, r.vBurst - dt);
    if (r.vBurst > 0) want += 55;
    // now and then he lights his afterburner
    if (r.vBurst <= 0 && Math.random() < dt / 5) r.vBurst = 1.2;
    r.vSpeed += (want - r.vSpeed) * (1 - Math.exp(-dt * 1.2));
    r.vs += r.vSpeed * dt;
    const k = 1 - Math.exp(-dt * 1.3);
    r.x += (40 * Math.sin(this.time * 0.37) + 8 * Math.sin(this.time * 0.8) - r.x) * k;
    r.y += (18 * Math.sin(this.time * 0.29) - r.y) * k;
    const prev = this.v3.copy(v.pos);
    this.clearLine(v, r.vs, r.x, r.y, dt);
    R.path.point(r.vs, this.offX, this.offY, v.pos);
    v.vel.copy(v.pos).sub(prev).divideScalar(Math.max(dt, 1e-3));
    v.speed = v.vel.length();
    const f = R.path.frame(r.vs, this.chaseFrame);
    const lateral = clamp(v.vel.dot(f.right), -200, 200);
    const roll = clamp(f.bank + lateral * 0.008, -0.9, 0.9);
    this.m1.lookAt(this.v1.copy(f.tan).addScaledVector(f.right, lateral * 0.0025).normalize(), this.ZERO, this.v2.copy(f.up).multiplyScalar(Math.cos(roll)).addScaledVector(f.right, Math.sin(roll)));
    v.quat.setFromRotationMatrix(this.m1);
    this.shipEngines(v, dt, clamp(v.speed / 230, 0.4, 1), r.vBurst > 0 ? 1 : 0);
    for (const rb of v.ribbons) rb.trail.update(this.v4.copy(rb.local).applyQuaternion(v.quat).add(v.pos), this.camera.position, 0.8);
    if (!playing) return;
    // Chatter as the lead changes hands
    const lead: 1 | 2 = R.s >= r.vs ? 1 : 2;
    if (lead !== r.lead) { r.lead = lead; r.leadT = 0; }
    r.leadT += dt;
    if (r.leadT > 2.5 && this.time > (r.said.next ?? 0) && r.said.lastLead !== lead) {
      r.said.lastLead = lead;
      r.said.next = this.time + 9;
      this.sayPick(lead === 1 ? 'act4Ahead' : 'act4Behind');
    }
    const prog = R.s / RACE_LEN;
    if (prog > 0.6 && !r.said.taunt) { r.said.taunt = 1; this.say(LINES.act4Taunt); }
    if (prog > 0.85 && !r.said.final) { r.said.final = 1; this.say(LINES.act4Final); }
    if (prog > 0.75 && !r.said.shoot) { r.said.shoot = 1; this.banner('THE GATE IS IN RANGE', 'Shoot its core! Guns and missiles', 'warn', 2.6); }
    if (r.vs >= RACE_LEN - 40) this.finishRace(false); // he made it through
  }

  private finishRace(win: boolean) {
    const r = this.race!;
    r.done = true;
    this.hushRadio();
    if (!win) {
      // He's through first: the gate shuts behind him
      this.say(LINES.act4Lose);
      this.raceField?.setOpen(false);
      this.flashes.spawn(r.gate.position, 400, [2, 3, 6], 0.7);
      window.setTimeout(() => this.fail('Voss reached the gate first. The key is his.'), 2600);
      return;
    }
    // You're through first: the gate slams shut behind you, right in his face
    const p = this.player, v = r.voss, gate = r.gate;
    const R = this.route!;
    const tan = R.path.tangent(RACE_LEN, new THREE.Vector3());
    let blown = false;
    this.playCutscene([
      {
        dur: 2.8, line: LINES.act4Win[0],
        start: () => { this.raceField?.setOpen(false); sfx('portalLoop', false); gate.traverse(o => { if ((o as THREE.Mesh).isMesh) o.visible = false; }); },
        cam: (t, c) => {
          // From beyond the gate, looking back through it at Voss
          c.pos.copy(gate.position).addScaledVector(tan, 160).add(this.v1.set(0, 40, 0));
          c.look.copy(gate.position).addScaledVector(tan, -60);
          c.fov = 52;
          if (!blown && v.alive) {
            r.vs += r.vSpeed * 0.016;
            R.path.point(Math.min(r.vs, RACE_LEN - 4), r.x * 0.5, r.y * 0.5, v.pos);
          }
          if (t > 0.45 && !blown) {
            blown = true;
            v.obj.updateMatrixWorld(true);
            const w = makeWreck(this.lib.voss, v.inst, v.inst.group.matrixWorld, this.v2.copy(tan).multiplyScalar(60), 12);
            this.scene.add(w.group);
            this.wrecks.push(w);
            this.explode(v.pos, 4, 'fire');
            this.explode(v.pos, 3, 'plasma');
            this.flashes.spawn(gate.position, 420, [3, 4, 8], 0.8);
            v.alive = false;
          }
        },
      },
      { dur: 3.2, line: LINES.act4Win[1], cam: (t, c) => { c.pos.set(-8, 4, -22).applyQuaternion(p.quat).add(p.pos); c.look.copy(gate.position); c.fov = 54 - t * 4; } },
      { dur: 3.0, line: LINES.act4Win[2], cam: (t, c) => { c.pos.set(10, 3, 18 - t * 4).applyQuaternion(p.quat).add(p.pos); c.look.copy(p.pos); c.fov = 48; } },
      { dur: 4.2, line: LINES.act4Win[3], cam: (t, c) => { const a = t * 0.8; c.pos.copy(p.pos).add(this.v3.set(Math.sin(a) * 42, 11, Math.cos(a) * 42)); c.look.copy(p.pos); c.fov = 50; } },
    ], () => this.completeAct([], 0.3));
  }

  // Voss's shields fail at the end of Act III: rather than go down, he challenges you to a race
  private raceChallenge(v: Ship) {
    this.hushRadio();
    const p = this.player;
    v.floor = v.hp;
    const fwd = () => this.v4.set(0, 0, 1).applyQuaternion(v.quat);
    this.playCutscene([
      { dur: 3.0, line: LINES.act3Race[0], cam: (t, c) => { c.pos.copy(v.pos).add(this.v3.set(-18 + t * 6, 7, 34).applyQuaternion(v.quat)); c.look.copy(v.pos); c.fov = 46; } },
      { dur: 4.2, line: LINES.act3Race[1], cam: (t, c) => { c.pos.copy(v.pos).add(this.v3.set(28 - t * 8, 11, -44).applyQuaternion(v.quat)); c.look.copy(v.pos).addScaledVector(fwd(), 300); c.fov = 46; } },
      { dur: 3.4, line: LINES.act3Race[2], cam: (t, c) => { c.pos.set(-7, 4, -24).applyQuaternion(p.quat).add(p.pos); c.look.copy(v.pos); c.fov = 54; } },
      { dur: 3.4, line: LINES.act3Race[3], cam: (t, c) => { c.pos.set(9, 3, 18 - t * 4).applyQuaternion(p.quat).add(p.pos); c.look.copy(p.pos); c.fov = 50; } },
    ], () => this.completeAct([], 0.4));
  }

  // ---- End-of-act cutscenes ----
  private hushRadio() { this.comms = []; this.commsUntil = 0; this.store.set({ comms: null }); }

  /** At the end of an act: hold your ship right where it is through the cutscene, and fix the
   *  wormhole a fair (and tense) distance ahead of you */
  private holdForEnding() {
    const p = this.player, R = this.route;
    this.hold = { pos: p.pos.clone(), quat: p.quat.clone(), speed: Math.max(p.speed, 150) };
    if (R && this.portal && this.portalTo && !this.portalArmed) {
      this.portalS = R.s + 1500;
      this.placePortalOnRoute(this.portal);
      this.portalFixed = true;
    }
  }

  private endAct1(dax: Ship) {
    this.hushRadio();
    this.holdForEnding();
    const R = this.route!, p = this.player;
    let voss: Ship | null = null;
    const at = dax.pos.clone();
    const fwd = R.path.tangent(R.qs, new THREE.Vector3());
    this.playCutscene([
      { dur: 2.6, line: LINES.act1End[0], cam: (t, c) => { c.pos.copy(at).addScaledVector(fwd, 30 - t * 10).add(this.v3.set(22, 9, 0)); c.look.copy(dax.pos); c.fov = 48; } },
      { dur: 3.0, line: LINES.act1End[1], start: () => { this.launchPod(at, this.v1.copy(fwd).multiplyScalar(170), this.portal ? 99 : 2.2); this.podInto = this.portal; }, cam: (t, c) => { const pp = this.pod ? this.pod.position : at; c.pos.copy(pp).addScaledVector(fwd, -34 - t * 20).add(this.v3.set(-6, 9, 0)); c.look.copy(pp).addScaledVector(fwd, 30); c.fov = 52; } },
      { dur: 4.6, line: LINES.act1End[2], cam: (t, c) => { c.pos.set(-7, 3, -18).applyQuaternion(p.quat).add(p.pos); if (this.portal) c.look.copy(this.portal.group.position); else c.look.copy(p.pos).addScaledVector(fwd, 300); c.fov = 54; } },
      {
        // Cut to the Cinder Expanse: Voss waits in his flagship, and the pod drops out of hyperspace beside him
        dur: 4.6, line: LINES.act1End[3],
        start: () => {
          const home = this.v1.copy(LOC_CENTER.cinder).add(this.v2.set(0, 80, -2600));
          voss = this.spawnShip('voss', 'enemy', home.clone(), this.v2.set(0, 0, 1), 'scripted');
          voss.vel.set(0, 0, 14);
          this.removePod();
          this.launchPod(this.v3.copy(home).add(this.v4.set(-40, 6, 60)), this.v4.set(10, -1, -12), 99);
          this.flashes.spawn(this.v3, 220, [3, 6, 12], 0.5);
          this.shockwaves.spawn(this.v3, 120, [1, 2, 4], 0.6, this.camera.position);
          gsfx.boost();
          this.store.set({ location: LOCATION_INFO.cinder.name }); // (the cut is to another star system)
        },
        cam: (t, c) => {
          if (!voss) return;
          voss.pos.addScaledVector(voss.vel, 0.016);
          c.pos.copy(voss.pos).add(this.v1.set(-58 + t * 12, -8 + t * 5, 78 - t * 16));
          c.look.copy(voss.pos).add(this.v1.set(-14, 2, 6)); c.fov = 42;
        },
      },
    ], () => {
      this.removePod();
      const v = voss as Ship | null;
      if (v) { v.alive = false; this.ships = this.ships.filter(x => x !== v); this.removeShip(v); }
      this.store.set({ location: LOCATION_INFO[this.location].name });
      this.completeAct([], 0.6);
    });
  }

  private endAct2(gunship: Ship) {
    this.hushRadio();
    this.holdForEnding();
    const vStart = new THREE.Vector3();
    let vIn = false;
    const R = this.route!, p = this.player;
    const at = gunship.pos.clone();
    const fwd = R.path.tangent(R.qs, new THREE.Vector3());
    const right = this.v1.crossVectors(fwd, this.UP).normalize().clone();
    let v: Ship | null = null;
    const camHold = new THREE.Vector3(), camLook = new THREE.Vector3();
    const from = at.clone().addScaledVector(right, 260).addScaledVector(fwd, 260).add(new THREE.Vector3(0, 50, 0));
    this.playCutscene([
      // The pod tumbles free of the wreck...
      { dur: 2.8, line: LINES.act2End[0], start: () => this.launchPod(at, this.v2.copy(fwd).multiplyScalar(25), 99), cam: (t, c) => { const pp = this.pod ? this.pod.position : at; c.pos.copy(pp).addScaledVector(fwd, -32).addScaledVector(right, 14).add(this.v3.set(0, 8, 0)); c.look.copy(pp); c.fov = 48; } },
      // ...and Voss swoops in and takes it
      {
        dur: 2.4, line: LINES.act2End[1],
        start: () => { v = this.spawnShip('voss', 'enemy', from.clone(), at.clone().sub(from).normalize(), 'scripted'); },
        cam: (t, c) => {
          const pod = this.pod;
          if (v && pod) {
            const e = 1 - (1 - t) * (1 - t);
            v.pos.lerpVectors(from, pod.position, Math.min(1, e * 1.05));
            this.m1.lookAt(this.v2.copy(pod.position).sub(from).normalize(), this.ZERO, this.UP);
            v.quat.setFromRotationMatrix(this.m1);
            if (t > 0.9) { this.podVel.set(0, 0, 0); pod.position.copy(v.pos); }
          }
          // ride behind Voss as he dives at the pod
          const pp = this.pod ? this.pod.position : at; const dive = this.v3.copy(at).sub(from).normalize();
          if (v) { c.pos.copy(v.pos).addScaledVector(dive, -24).addScaledVector(right, 5).add(this.v4.set(0, 6, 0)); camHold.copy(c.pos); } else c.pos.copy(camHold);
          c.look.copy(pp); c.fov = 56;
        },
      },
      // He turns for the jump point and is gone
      {
        dur: 4.2, line: LINES.act2End[2],
        cam: (t, c) => {
          const P = this.portal;
          if (v && v.alive && P) {
            // ...straight into the wormhole he was running for
            if (!vIn) { vIn = true; vStart.copy(v.pos); }
            const e = clamp(t / 0.85, 0, 1);
            v.pos.lerpVectors(vStart, P.group.position, e * e * (1.6 - 0.6 * e));
            this.m1.lookAt(this.v2.copy(P.group.position).sub(vStart).normalize(), this.ZERO, this.UP); v.quat.slerp(this.q1.setFromRotationMatrix(this.m1), 0.12);
            if (this.pod) this.pod.position.copy(v.pos);
            if (t > 0.85) {
              this.flashes.spawn(P.group.position, 320, [8, 3, 9], 0.6); this.shockwaves.spawn(P.group.position, 200, [3, 1, 4], 0.7, this.camera.position); sfx('portalEnter') || gsfx.boost();
              P.setTarget(0.8);
              this.removePod(); v.alive = false; this.ships = this.ships.filter(x => x !== v); this.removeShip(v); v = null;
            }
          } else if (v && v.alive) {
            v.pos.addScaledVector(fwd, (60 + t * 500) * 0.016);
            this.m1.lookAt(fwd, this.ZERO, this.UP); v.quat.slerp(this.q1.setFromRotationMatrix(this.m1), 0.08);
            if (this.pod) this.pod.position.copy(v.pos);
            if (t > 0.8) {
              this.flashes.spawn(v.pos, 320, [8, 3, 9], 0.6); this.shockwaves.spawn(v.pos, 160, [3, 1, 4], 0.7, this.camera.position); gsfx.boost();
              this.removePod(); v.alive = false; this.ships = this.ships.filter(x => x !== v); this.removeShip(v); v = null;
            }
          }
          // follow him from the side until he jumps
          if (v) { c.pos.copy(v.pos).addScaledVector(right, -34).addScaledVector(fwd, -26).add(this.v3.set(0, 9, 0)); c.look.copy(v.pos).addScaledVector(fwd, 20); camHold.copy(c.pos); camLook.copy(c.look); } else { c.pos.copy(camHold); c.look.copy(camLook); }
          c.fov = 52;
        },
      },
      { dur: 2.6, line: LINES.act2End[3], cam: (t, c) => { c.pos.set(8, 2, 20 - t * 5).applyQuaternion(p.quat).add(p.pos); c.look.copy(p.pos); c.fov = 46; } },
    ], () => {
      this.removePod();
      if (v) { const vv: Ship = v; vv.alive = false; this.ships = this.ships.filter(x => x !== vv); this.removeShip(vv); }
      this.completeAct([], 0.6);
    });
  }

  private advance() {
    const n = this.act;
    this.nextActAt = Infinity; // (once)
    if (n >= ACTS.length) { this.win(); return; }
    // The race starts right there in the trench (a quick fade to the starting grid)
    if (n === 3) { this.fade = 0; this.beginAct(4, true); return; }
    // Otherwise the wormhole he was making for is yours (or, if it never opened, one opens ahead)
    if (this.portal && this.portalTo && !this.portalArmed) {
      this.portalArmed = true;
      this.portalT = 0;
      this.clearHostiles();
      this.startPortalClose();
      this.say(n === 1 ? LINES.act1Portal : LINES.act2Portal);
      this.banner('THE WORMHOLE IS YOURS', 'Fly through it before it closes', 'info', 3.4);
      return;
    }
    this.openPortal(ACT_LOCATION[n]);
    this.startPortalClose();
  }

  /** The wormhole starts closing: you get about as long as it takes to fly there flat out, plus a bit */
  private startPortalClose() {
    const P = this.portal, p = this.player;
    if (!P) return;
    const d = P.group.position.distanceTo(p.pos);
    this.portalTotal = this.portalCloseT = Math.max(9, d / 215 + 4);
    this.portalFixed = false;
  }

  private completeAct(lines: [Speaker, string][], delay: number) {
    if (this.actDone) return;
    this.actDone = true;
    this.say(lines);
    this.nextActAt = this.time + delay;
    const bonus = Math.round(1000 * this.act * this.diff.score);
    this.score += bonus;
    this.banner('OBJECTIVE COMPLETE', `+${bonus.toLocaleString()}`, 'good', 3);
    gsfx.wave();
  }

  private fail(reason: string) {
    if (this.phase !== 'playing') return;
    voice.stop();
    this.releaseAim();
    this.phase = 'failed';
    score.play('defeat', { then: 'menu' });
    this.input.firing = false;
    this.store.set({ phase: 'failed', failReason: reason, comms: null, banner: null });
  }

  private win() {
    this.releaseAim();
    this.phase = 'victory';
    score.play('victory', { then: 'menu' });
    this.input.firing = false;
    const accuracy = this.shots ? Math.min(100, Math.round((this.hits / this.shots) * 100)) : 0;
    const timeBonus = Math.max(0, Math.round((900 - this.runTime) * 10));
    this.score += timeBonus;
    const dmg = Math.round(this.player.damageTaken);
    const pts = this.score / 1000 + accuracy * 0.2 - dmg * 0.02 + this.skills.length;
    const rank = pts > 60 ? 'S' : pts > 45 ? 'A' : pts > 32 ? 'B' : pts > 20 ? 'C' : 'D';
    const { board, place } = submitScore({ score: this.score, wave: ACTS.length, difficulty: this.difficulty, rank, date: new Date().toISOString() });
    try { localStorage.removeItem(SAVE_KEY); localStorage.setItem('rm-perihelion-beaten', '1'); } catch { /* storage unavailable */ }
    this.store.set({
      phase: 'victory', comms: null, banner: null, checkpoint: 0, board, boardPlace: place,
      result: { score: this.score, time: Math.round(this.runTime), kills: this.kills, accuracy, damage: dmg, skills: this.skills.length, rank },
    });
  }

  private clearHostiles() {
    this.endRoute();
    this.quarry = null;
    this.removePod();
    this.hazards.forEach(h => this.scene.remove(h.mesh)); this.hazards = [];
    for (const s of this.ships) if (s.kind !== 'wingman') { s.alive = false; }
    this.ships = this.ships.filter(s => s.alive || (this.removeShip(s), false));
    this.voss = null;
    this.missiles.forEach(m => this.scene.remove(m.obj)); this.missiles = [];
    this.torpedoes.forEach(t => this.scene.remove(t.obj)); this.torpedoes = [];
    this.mines.forEach(m => this.scene.remove(m.obj)); this.mines = [];
    this.flares.forEach(f => this.scene.remove(f.sprite)); this.flares = [];
    this.playerBolts.clear();
    this.enemyBolts.clear();
    this.target = null;
  }

  private clearWorld() {
    this.clearHostiles();
    this.removeDread();
    this.clearRace();
    this.portal?.dispose();
    this.portal = null;
    this.portalTo = null;
    this.portalArmed = true;
    this.portalFixed = false;
    this.portalCloseT = 0;
    this.hold = null;
    for (const w of this.wrecks) disposeWreck(w);
    this.wrecks = [];
    this.deathWreck = null;
    this.tutorial = null;
    this.slowUntil = 0;
    this.timeScale = 1;
    this.playerRoot.visible = true;
    sfx('siren', false);
    sfx('portalLoop', false);
    (this.station as unknown as { alarm?: (on: boolean) => void }).alarm?.(false);
    this.comms = [];
    this.store.set({ comms: null, banner: null, objective: null, warning: null, tutorial: null, race: null, dying: false });
  }

  // The Lattice Key: a small armoured capsule with a cyan glow in its seams (slung under a ship)
  private keyCapsule(shipLen: number) {
    const g = new THREE.Group();
    const L = Math.max(2.2, shipLen * 0.11);
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(L * 0.22, L * 0.6, 6, 14), this.assets.darkMat);
    body.rotation.x = Math.PI / 2;
    const seam = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.235, L * 0.235, L * 0.08, 18), new THREE.MeshBasicMaterial({ color: hdr(0.8, 3.2, 5) }));
    seam.rotation.x = Math.PI / 2;
    const seam2 = seam.clone();
    seam.position.z = L * 0.18;
    seam2.position.z = -L * 0.18;
    g.add(body, seam, seam2);
    g.position.set(0, -shipLen * 0.13, -shipLen * 0.05);
    return g;
  }

  private addScore(base: number, at: THREE.Vector3, label?: string) {
    const pts = Math.round(base * this.diff.score);
    this.score += pts;
    this.popup(at, label ?? `+${pts}`, label ? '#facc15' : '#67e8f9');
  }

  private banner(title: string, sub: string | undefined, tone: 'info' | 'warn' | 'good', seconds = 2.6) {
    this.bannerUntil = this.time + seconds;
    this.store.set({ banner: { id: ++this.bannerId, title, sub, tone } });
  }

  private popup(world: THREE.Vector3, text: string, color: string) {
    const v = this.v4.copy(world).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 1 || Math.abs(v.y) > 1) return;
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;left:${((v.x + 1) / 2) * 100}%;top:${((1 - v.y) / 2) * 100}%;pointer-events:none;` +
      `font:700 ${text.length > 8 ? 13 : 16}px 'Fira Code',monospace;color:${color};text-shadow:0 0 12px ${color};white-space:nowrap;transform:translate(-50%,-50%)`;
    this.opts.popupLayer.appendChild(el);
    el.animate([
      { opacity: 1, transform: 'translate(-50%,-50%) scale(0.6)' },
      { opacity: 1, transform: 'translate(-50%,-130%) scale(1.1)', offset: 0.25 },
      { opacity: 0, transform: 'translate(-50%,-260%) scale(1)' },
    ], { duration: 1000, easing: 'cubic-bezier(.2,.8,.3,1)' }).onfinish = () => el.remove();
  }

  // ===========================================================================
  // Camera, post, dust
  // ===========================================================================
  private updateCamera(dt: number) {
    const p = this.player;
    const cam = this.camera;
    let fov = 68;
    if (this.phase === 'cutscene' && this.cut) {
      const shot = this.cut.shots[this.cut.i];
      if (shot) {
        shot.cam(clamp(this.cut.t / shot.dur, 0, 1), this.camShot);
        const snap = this.cut.snap;
        const k = snap || shot.rigid ? 1 : 1 - Math.exp(-dt * 8);
        this.cut.snap = false;
        this.camPos.lerp(this.camShot.pos, k);
        this.camLook.lerp(this.camShot.look, k);
        this.camUp.lerp(this.UP, 1 - Math.exp(-dt * 4));
        fov = this.camShot.fov;
        if (snap) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
      }
    } else if (this.phase === 'title' || this.phase === 'victory' || this.phase === 'failed' || !p.alive) {
      // Cinematic orbit
      const c = p.alive ? p.pos : this.deathWreck ? this.deathWreck.center : this.camLook;
      const ang = this.time * (p.alive ? 0.08 : 0.25);
      const r = this.phase === 'title' ? 26 : !p.alive ? 38 : 60;
      this.v1.set(c.x + Math.sin(ang) * r, c.y + 7, c.z + Math.cos(ang) * r);
      this.v2.copy(c);
      if (this.phase === 'title' && cam.aspect > 1) this.v2.addScaledVector(this.v3.set(Math.cos(ang), 0, -Math.sin(ang)), -7);
      this.camUp.lerp(this.UP, 1 - Math.exp(-dt * 2));
      fov = this.phase === 'title' ? 50 : 60;
      if (this.arrival > 0) {
        const a = THREE.MathUtils.smoothstep(this.arrival, 0.15, 0.85);
        this.v3.set(0, 3.5, -16).applyQuaternion(p.quat).add(p.pos);
        this.v1.lerp(this.v3, a);
        this.v3.set(0, 0, 200).applyQuaternion(p.quat).add(p.pos);
        this.v2.lerp(this.v3, a);
        fov += a * 40;
      }
      const k = 1 - Math.exp(-dt * (this.arrival > 0.5 ? 30 : 2.5));
      this.camPos.lerp(this.v1, k);
      this.camLook.lerp(this.v2, k);
    } else {
      // GTA-style follow camera: behind and a little above, swinging round after the ship with a lag
      // so you feel the turns. It keeps the horizon level (it doesn't roll with you) but follows you
      // through climbs, dives and loops. Hold C to look back, R frames the target, V changes the
      // distance, and the right stick looks around.
      const len = this.playerTemplate.length;
      const fwd = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
      const shipUp = this.v2.set(0, 1, 0).applyQuaternion(p.quat);
      const level = clamp(1 - Math.abs(fwd.y) * 1.15, 0, 1) * clamp(shipUp.y * 2 + 0.6, 0, 1);
      const upT = this.v3.copy(shipUp).lerp(this.UP, 0.85 * level).normalize();
      this.m1.lookAt(fwd, this.ZERO, upT);
      this.camQ.slerp(this.q1.setFromRotationMatrix(this.m1), 1 - Math.exp(-dt * 4.5));
      // Up and behind, looking down onto the ship (GTA's plane camera), so you see its back and
      // wings, not just its exhaust; it sits a little below the middle of the screen
      const dist = [1.9, 2.5, 3.3][this.camView] * len + 8 + Math.max(0, p.speed - HANDLING.cruise) * 0.03;
      const height = len * [0.98, 1.1, 1.3][this.camView] + 3; // high enough to see the whole top of the ship, like GTA's car camera
      const back = this.v4.set(0, height, -dist);
      const lx = this.input.lookX, ly = this.input.lookY;
      if (lx || ly) back.applyAxisAngle(this.v2.set(1, 0, 0), ly * 0.9).applyAxisAngle(this.v2.set(0, 1, 0), -lx * Math.PI * 0.9);
      back.applyQuaternion(this.camQ).add(p.pos);
      const look = this.v1.set(0, -len * 0.05, 46 + len * 1.4).applyQuaternion(this.camQ).add(p.pos);
      this.camPos.lerp(back, 1 - Math.exp(-dt * 14));
      this.camLook.lerp(look, 1 - Math.exp(-dt * 16));
      this.camUp.copy(this.v3.set(0, 1, 0).applyQuaternion(this.camQ));
      fov = 50 + (p.boosting ? 8 : 0) + Math.max(0, p.speed - HANDLING.cruise) * 0.02;
    }
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    // Shake: smooth, layered sine noise. Random jumps every frame read as the game stuttering.
    const sh = this.trauma * this.trauma;
    const st = this.time;
    this.v3.set(
      Math.sin(st * 31.7) * 0.6 + Math.sin(st * 17.3 + 1.7) * 0.4,
      Math.sin(st * 27.1 + 0.6) * 0.6 + Math.sin(st * 13.9 + 2.9) * 0.4,
      Math.sin(st * 23.3 + 4.1) * 0.6 + Math.sin(st * 11.1 + 0.3) * 0.4,
    );
    cam.position.copy(this.camPos).add(this.v3.multiplyScalar(sh * 1.4));
    cam.up.copy(this.camUp);
    cam.lookAt(this.camLook);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 3);
      cam.updateProjectionMatrix();
      this.particles.setScale((this.height * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))));
    }
    cam.updateMatrixWorld();
  }

  private updateDust() {
    const p = this.dustPos;
    const c = this.camera.position;
    const S = 300, H = 150;
    const vel = this.v1.copy(this.player.vel).multiplyScalar(this.arrival > 0 ? 0.25 + this.arrival * 0.9 : 0.045);
    for (let i = 0; i < p.length; i += 6) {
      // World-fixed specks, wrapped into a box around the camera
      let x = p[i], y = p[i + 1], z = p[i + 2];
      x = c.x + ((((x - c.x + H) % S) + S) % S) - H;
      y = c.y + ((((y - c.y + H) % S) + S) % S) - H;
      z = c.z + ((((z - c.z + H) % S) + S) % S) - H;
      p[i] = x; p[i + 1] = y; p[i + 2] = z;
      p[i + 3] = x - vel.x; p[i + 4] = y - vel.y; p[i + 5] = z - vel.z;
    }
    this.dust.geometry.attributes.position.needsUpdate = true;
  }

  private updatePost(dt: number) {
    const u = this.finalPass.uniforms;
    this.damageFx = Math.max(0, this.damageFx - dt * 1.6);
    this.flashFx = Math.max(0, this.flashFx - dt * 1.8);
    this.fade = Math.min(1, this.fade + dt * 0.9);
    const boost = this.player.boosting ? 1 : 0;
    u.uTime.value = this.time;
    u.uBlur.value = Math.max(boost * 0.8, Math.min(1.6, this.arrival * 2.2), this.hyper.level * 0.55);
    u.uAberration.value = 0.0016 + boost * 0.003 + this.trauma * 0.006;
    u.uDamage.value = this.damageFx + (this.player.hull < 30 && this.player.alive && this.phase === 'playing' ? 0.14 + 0.1 * Math.sin(this.time * 6) : 0);
    u.uFlash.value = this.flashFx;
    u.uFade.value = this.fade * this.fade;
    this.env.sunOnScreen(this.camera, u.uSun.value);
    if (this.hyper.on) u.uSun.value.z = 0;
  }

  // ===========================================================================
  // HUD
  // ===========================================================================
  private updateHud() {
    const p = this.player;
    const t = this.target;
    let target: Snapshot['target'] = null;
    if (t && t.alive) {
      const name = t.kind === 'torpedo' ? 'TORPEDO' : t.kind === 'core' || t.kind === 'turret' ? (t as Part).name : (t as Ship).spec?.name ?? '';
      const hp = t.kind === 'torpedo' ? 100 : 'maxHp' in t ? Math.round(((t as Ship).hp / (t as Ship).maxHp) * 100) : 100;
      target = { name: name.toUpperCase(), hp, dist: Math.round(t.pos.distanceTo(p.pos)), hostile: this.isHostile(t) };
    }
    const incoming = this.missiles.some(m => m.team === 'enemy' && !m.decoyed && m.target && m.target.pos === p.pos);
    if (incoming && this.time > this.incomingBeep) { this.incomingBeep = this.time + 0.35; gsfx.lock(); }
    let warning: string | null = null;
    if (this.phase === 'playing' && p.alive) {
      const R = this.route;
      if (!R && !this.portal && p.pos.distanceTo(this.zoneCenter) > ARENA) warning = this.outOfBoundsT > 2.5 ? 'AUTOPILOT: TURNING BACK' : 'LEAVING THE COMBAT ZONE';
      else if (R && this.quarryShown() && this.hunt.phase !== 'lieutenants' && !this.actDone && !this.tutorial && R.dist > 1000) warning = R.farT > 0.5 ? `LOSING HIM · CLOSE IN! ${Math.ceil(ESCAPE_TIME - R.farT)}` : 'HE\u2019S GETTING AWAY · FULL THROTTLE, BOOST!';
      else if (p.hull < p.maxHull * 0.25) warning = 'HULL CRITICAL · FLY THROUGH A GREEN CRYSTAL';
    }
    this.store.set({
      hull: Math.round(Math.max(0, (p.hull / p.maxHull) * 100)), shield: Math.round(Math.max(0, p.shield)), heat: Math.round(p.heat), overheated: p.overheated,
      boost: Math.round(p.energy * 100), speed: Math.round(p.speed), throttle: Math.round(p.throttle * 20) / 20, missiles: p.missiles, flares: p.flares,
      lock: p.lockT >= 1 ? 'locked' : p.lockT > 0.05 ? 'locking' : 'none', incoming, jammed: this.jamT > 0, repairing: p.repairing, warning, target,
      score: this.score, kills: this.kills, objective: this.objective(), pad: this.pad, padlock: this.padlock, lockWarn: this.time < this.lockWarnUntil, lockHold: this.lockHold,
      falling: this.hunt.phase === 'lieutenants' && this.hunt.lts.some(l => l.alive && l.lt!.off > 500),
      race: this.raceSnapshot(),
      chase: this.route && this.quarryShown() && this.hunt.phase !== 'lieutenants' && !this.actDone ? { range: clamp((this.route.dist - 150) / (ESCAPE_DIST - 150), 0, 1), danger: clamp(this.route.farT / ESCAPE_TIME, 0, 1) } : null,
    });
  }

  private objective(): Snapshot['objective'] {
    if (this.phase !== 'playing' || !this.act) return null;
    const n = this.act;
    if (this.portal && this.portalTo && this.portalArmed) return { title: this.portalCloseT > 0 ? `The wormhole is closing! Reach it in ${Math.ceil(this.portalCloseT)} s` : `Fly into the wormhole to follow him to the ${LOCATION_INFO[this.portalTo].name}`, count: `${Math.round(this.portal.group.position.distanceTo(this.player.pos))} m` };
    if (this.actDone) return { title: n >= ACTS.length ? 'Victory' : 'Objective complete. Stand by…' };
    if (this.race) {
      const R = this.route;
      return { title: 'Beat Voss to his jump gate and blow it up before he gets through', count: R ? `${Math.max(0, Math.round(RACE_LEN - R.s)).toLocaleString()} m to the gate` : undefined };
    }
    if (this.hunt.phase === 'lieutenants') {
      const [a, b] = LIEUTENANTS[n - 1];
      return {
        title: `Take down ${a.name} and ${b.name}. ${ACTS[n - 1].target.split(' ')[0]} has run`,
        bars: this.hunt.lts.map(l => ({ label: l.lt!.name, sub: LIEUTENANTS[n - 1].find(d => d.name === l.lt!.name)?.title, value: l.alive ? Math.max(0, Math.round((l.hp / l.maxHp) * 100)) : 0, tone: 'warn' as const })),
      };
    }
    const title = this.hunt.phase === 'return' ? `Back on his trail: ${ACTS[n - 1].objective.charAt(0).toLowerCase()}${ACTS[n - 1].objective.slice(1)}` : ACTS[n - 1].objective;
    const q = this.quarry;
    if (!q) return { title };
    return { title, count: `${Math.round(q.pos.distanceTo(this.player.pos))} m`, bar: { label: ACTS[n - 1].target, value: Math.max(0, Math.round((q.hp / q.maxHp) * 100)), tone: 'boss' } };
  }

  private mapBlips(): MapBlip[] {
    const out: MapBlip[] = [];
    const p = this.player, C = p.pos;
    const f = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
    const span = 3200;
    const add = (v: THREE.Vector3, b: Omit<MapBlip, 'x' | 'z'>) => { if (Math.abs(v.x - C.x) < span && Math.abs(v.z - C.z) < span) out.push({ x: v.x - C.x, z: v.z - C.z, ...b }); };
    const R = this.route;
    if (R) {
      const pts: [number, number][] = [];
      for (let s = Math.max(0, R.s - 2500); s < R.qs + 3000; s += 80) { const fr = R.path.frame(s, this.chaseFrame); pts.push([fr.pos.x - C.x, fr.pos.z - C.z]); }
      const qf = R.path.frame(R.qs, this.chaseFrame);
      out.push({ x: qf.pos.x - C.x, z: qf.pos.z - C.z, kind: 'route', pts, r: 900 });
    }
    if (this.location === 'relay') add(STATION_POS, { kind: 'station', label: 'PERIHELION RELAY' });
    if (this.dread) add(this.dread.group.position, { kind: 'capital', label: 'DREADNOUGHT' });
    for (const c of this.crystals) if (c.alive && c.obj.visible) add(c.pos, { kind: 'crystal', label: POWERS[c.power].name, color: POWERS[c.power].css });
    for (const m of this.mines) if (m.alive) add(m.pos, { kind: 'mine' });
    if (this.jamT <= 0) for (const s of this.ships) {
      if (!s.alive || s.dying >= 0) continue;
      if (s === this.quarry) { if (s.obj.visible) add(s.pos, { kind: 'target', label: ACTS[this.act - 1]?.target }); }
      else add(s.pos, { kind: s.team === 'ally' ? 'ally' : 'enemy', label: s.team === 'ally' ? 'JUNO' : undefined });
    }
    out.push({ x: 0, z: 0, kind: 'player', heading: Math.atan2(f.x, f.z) });
    return out;
  }

  // Per-frame HUD on the engine's own canvas: reticle, lead pip, brackets, markers, radar
  private drawOverlay() {
    const c = this.ctx;
    const W = this.width, H = this.height;
    c.clearRect(0, 0, W, H);
    if (this.phase !== 'playing' || !this.player.alive) return;
    const p = this.player;
    const proj = (w: THREE.Vector3) => {
      const v = this.v4.copy(w).project(this.camera);
      return { x: (v.x + 1) / 2 * W, y: (1 - v.y) / 2 * H, front: v.z < 1, nx: v.x, ny: v.y };
    };
    c.lineWidth = 1.5;
    c.font = "600 11px 'Fira Code', monospace";
    c.textAlign = 'center';

    // Where the guns point: a CS:GO-style crosshair (four ticks round a gap and a centre dot) at the
    // distance the guns converge, so what's under it is what you hit. The gap opens while firing.
    const aim = proj(this.v1.set(0, 0, this.aimDist).applyQuaternion(p.quat).add(p.pos));
    if (aim.front) {
      const firing = this.input.firing || this.input.keys.has(' ');
      this.spread += ((firing ? 1 : 0) - this.spread) * 0.25;
      const gap = 5 + this.spread * 5, len = 9;
      const col = this.onTarget ? '#f87171' : '#a5f3fc';
      c.lineCap = 'butt';
      for (const pass of [0, 1]) {
        c.strokeStyle = pass ? col : 'rgba(0,0,0,0.6)';
        c.lineWidth = pass ? 2 : 4;
        c.beginPath();
        c.moveTo(aim.x - gap - len, aim.y); c.lineTo(aim.x - gap, aim.y);
        c.moveTo(aim.x + gap, aim.y); c.lineTo(aim.x + gap + len, aim.y);
        c.moveTo(aim.x, aim.y - gap - len); c.lineTo(aim.x, aim.y - gap);
        c.moveTo(aim.x, aim.y + gap); c.lineTo(aim.x, aim.y + gap + len);
        c.stroke();
      }
      c.fillStyle = col;
      c.fillRect(aim.x - 1, aim.y - 1, 2, 2);
      // Hit marker: a quick X when your shots land
      if (this.hitMark > 0) {
        this.hitMark = Math.max(0, this.hitMark - 0.06);
        c.strokeStyle = `rgba(255,255,255,${Math.min(1, this.hitMark * 2)})`;
        c.lineWidth = 2;
        c.beginPath();
        for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { c.moveTo(aim.x + sx * 7, aim.y + sy * 7); c.lineTo(aim.x + sx * 13, aim.y + sy * 13); }
        c.stroke();
      }
      c.lineWidth = 1.5;
    }

    // Enemy brackets and off-screen arrows
    const drawArrow = (pt: { x: number; y: number; nx: number; ny: number; front: boolean }, color: string, label?: string) => {
      let dx = pt.nx, dy = -pt.ny;
      if (!pt.front) { dx = -dx; dy = -dy; }
      const a = Math.atan2(dy, dx);
      const r = Math.min(W, H) * 0.42;
      const x = W / 2 + Math.cos(a) * r, y = H / 2 + Math.sin(a) * r;
      c.fillStyle = color;
      c.save(); c.translate(x, y); c.rotate(a);
      c.beginPath(); c.moveTo(10, 0); c.lineTo(-6, -7); c.lineTo(-6, 7); c.closePath(); c.fill();
      c.restore();
      if (label) { c.fillText(label, x, y + 20); }
    };
    const onScreen = (pt: { x: number; y: number; front: boolean }) => pt.front && pt.x > 0 && pt.x < W && pt.y > 0 && pt.y < H;
    if (this.jamT <= 0) {
      for (const s of this.ships) {
        if (!s.alive || s.dying >= 0 || s === this.target) continue;
        const pt = proj(s.pos);
        const d = s.pos.distanceTo(p.pos);
        if (onScreen(pt)) {
          // A small marker floating above the ship (a box round it hides the ship's design)
          const up = clamp(1400 / d, 14, 60);
          c.fillStyle = s.team === 'ally' ? 'rgba(134,239,172,0.85)' : 'rgba(248,113,113,0.85)';
          c.beginPath(); c.moveTo(pt.x, pt.y - up + 6); c.lineTo(pt.x - 5, pt.y - up - 2); c.lineTo(pt.x + 5, pt.y - up - 2); c.closePath(); c.fill();
        } else if (s.team === 'enemy' && d < 900) drawArrow(pt, 'rgba(248,113,113,0.5)');
      }
      for (const t of this.torpedoes) {
        const pt = proj(t.pos);
        if (onScreen(pt)) { c.strokeStyle = 'rgba(251,146,60,0.95)'; c.beginPath(); c.arc(pt.x, pt.y, 10, 0, Math.PI * 2); c.stroke(); c.fillStyle = '#fb923c'; c.fillText('TORPEDO', pt.x, pt.y - 16); }
      }
    }
    // Current target: bracket, health, distance, lead pip, lock
    const t = this.target;
    if (t && t.alive) {
      const pt = proj(t.pos);
      const d = t.pos.distanceTo(p.pos);
      if (onScreen(pt)) {
        const sz = clamp(1100 / d, 12, 40);
        const up = clamp(1600 / d, 18, 70);
        const col = p.lockT >= 1 ? '#f87171' : 'rgba(255,255,255,0.75)';
        c.strokeStyle = col;
        c.fillStyle = col;
        c.lineWidth = 2;
        // Just his distance and health above him (no marker on the ship itself: it hides the design)
        c.fillText(`${Math.round(d)} m`, pt.x, pt.y - up - 10);
        if ('maxHp' in t) {
          const f = clamp((t as Ship).hp / (t as Ship).maxHp, 0, 1);
          c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(pt.x - 22, pt.y - up - 30, 44, 4);
          c.fillStyle = f > 0.5 ? '#86efac' : f > 0.25 ? '#fbbf24' : '#f87171'; c.fillRect(pt.x - 22, pt.y - up - 30, 44 * f, 4);
        }
        // Lock (like the EMP in NFS Hot Pursuit): while you hold the lock, two bars close in on him
        if (this.lockHold) {
          const gap = sz + 14 + (1 - p.lockT) * 70;
          c.lineWidth = 3;
          c.strokeStyle = p.lockT >= 1 ? '#f87171' : p.lockT > 0 ? '#fde68a' : 'rgba(253,230,138,0.4)';
          for (const sx of [-1, 1]) { c.beginPath(); c.moveTo(pt.x + sx * gap, pt.y - sz); c.lineTo(pt.x + sx * gap, pt.y + sz); c.stroke(); }
          c.fillStyle = c.strokeStyle;
          c.fillText(p.lockT > 0 ? `LOCKING ${Math.round(p.lockT * 100)}%` : 'AIM AT HIM', pt.x, pt.y + sz + 18);
        }
        c.lineWidth = 1.5;
        // Lead pip: shoot here
        if (this.isHostile(t) && this.lockHold) {
          const lp = proj(this.leadPoint(t, this.v2));
          if (lp.front) {
            c.fillStyle = 'rgba(254,240,138,0.95)';
            c.save(); c.translate(lp.x, lp.y); c.rotate(Math.PI / 4); c.fillRect(-4, -4, 8, 8); c.restore();
            c.strokeStyle = 'rgba(254,240,138,0.35)';
            c.beginPath(); c.moveTo(pt.x, pt.y); c.lineTo(lp.x, lp.y); c.stroke();
          }
        }
      } else drawArrow(pt, p.lockT >= 1 ? '#f87171' : 'rgba(255,255,255,0.75)', `${Math.round(d)} m`);
    }

    // Objective markers
    const marks: { pos: THREE.Vector3; label: string }[] = [];
    if (this.quarryShown()) marks.push({ pos: this.quarry!.pos, label: ACTS[this.act - 1]?.target ?? '' });
    for (const l of this.hunt.lts) if (l.alive) marks.push({ pos: l.pos, label: l.lt!.name });
    if (this.portal && this.portalTo && this.portalArmed) marks.push({ pos: this.portal.group.position, label: 'WORMHOLE' });
    if (this.race && !this.race.done) { const g = this.race.rings[this.race.next]; marks.push(g ? { pos: g.obj.position, label: `RING ${this.race.next + 1}` } : { pos: this.race.gate.position, label: 'GATE' }); }
    for (const m of marks) {
      const pt = proj(m.pos);
      const d = Math.round(m.pos.distanceTo(p.pos));
      if (onScreen(pt)) {
        if (m.label === 'WORMHOLE' || m.label.startsWith('RING') || m.label === 'GATE') {
          c.strokeStyle = '#facc15';
          c.save(); c.translate(pt.x, pt.y); c.rotate(Math.PI / 4); c.strokeRect(-7, -7, 14, 14); c.restore();
          c.fillStyle = '#facc15';
          c.fillText(`${m.label} ${d} m`, pt.x, pt.y + 22);
        }
      } else if (m.pos !== this.target?.pos) drawArrow(pt, m.label === 'WORMHOLE' || m.label === 'GATE' ? '#facc15' : 'rgba(255,255,255,0.7)', `${m.label} ${d} m`); // (the target has its own arrow)
    }

    // Incoming missiles
    for (const m of this.missiles) {
      if (m.team !== 'enemy' || m.decoyed) continue;
      const pt = proj(m.pos);
      if (!onScreen(pt)) drawArrow(pt, Math.floor(this.time * 8) % 2 ? '#ef4444' : '#fca5a5', 'MISSILE');
    }
    // Hit direction
    if (this.hitDirT > 0) {
      this.hitDirT = Math.max(0, this.hitDirT - 0.016);
      const pt = proj(this.v2.copy(p.pos).addScaledVector(this.hitDir, 50));
      let dx = pt.nx, dy = -pt.ny;
      if (!pt.front) { dx = -dx; dy = -dy; }
      const a = Math.atan2(dy, dx);
      c.strokeStyle = `rgba(239,68,68,${this.hitDirT})`;
      c.lineWidth = 6;
      c.beginPath(); c.arc(W / 2, H / 2, Math.min(W, H) * 0.3, a - 0.3, a + 0.3); c.stroke();
      c.lineWidth = 1.5;
    }
    this.drawRadar(c, W, H);
  }

  // GTA-style minimap, bottom left: it turns with you (your heading is always up), shows the asteroid
  // belt and a GPS line along the route to the target, and has hull, shield and boost bars beneath.
  private drawRadar(c: CanvasRenderingContext2D, W: number, H: number) {
    const p = this.player;
    // (On touch it sits top left and smaller, like GTA's mobile games, clear of your thumbs)
    const mw = this.touch ? 150 : 236, mh = this.touch ? 92 : 150;
    const x0 = this.touch ? 10 : 22, y0 = this.touch ? 10 : H - 22 - 34 - mh;
    const range = 900; // metres from the centre to the top edge
    const sc = (mh * 0.62) / range;
    const cx = x0 + mw / 2, cy = y0 + mh * 0.62;
    const fwd = this.v1.set(0, 0, 1).applyQuaternion(p.quat);
    const head = Math.atan2(fwd.x, fwd.z);
    const cosH = Math.cos(head), sinH = Math.sin(head);
    // world (x, z) -> minimap: rotate so your heading points up
    const to = (wx: number, wz: number) => {
      const dx = wx - p.pos.x, dz = wz - p.pos.z;
      const rx = dx * cosH - dz * sinH, rz = dx * sinH + dz * cosH;
      return [cx - rx * sc, cy - rz * sc] as const;
    };
    c.save();
    const rr = 10;
    c.beginPath();
    c.moveTo(x0 + rr, y0); c.arcTo(x0 + mw, y0, x0 + mw, y0 + mh, rr); c.arcTo(x0 + mw, y0 + mh, x0, y0 + mh, rr); c.arcTo(x0, y0 + mh, x0, y0, rr); c.arcTo(x0, y0, x0 + mw, y0, rr); c.closePath();
    c.fillStyle = 'rgba(10,16,28,0.86)';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.lineWidth = 1.5;
    c.stroke();
    c.clip();
    // grid (it turns with the map)
    c.strokeStyle = 'rgba(148,163,184,0.09)';
    c.lineWidth = 1;
    const g = 200;
    for (let i = -6; i <= 6; i++) {
      const gx = Math.floor(p.pos.x / g) * g + i * g, gz = Math.floor(p.pos.z / g) * g + i * g;
      let [ax, ay] = to(gx, p.pos.z - 1400); let [bx, by] = to(gx, p.pos.z + 1400);
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
      [ax, ay] = to(p.pos.x - 1400, gz); [bx, by] = to(p.pos.x + 1400, gz);
      c.beginPath(); c.moveTo(ax, ay); c.lineTo(bx, by); c.stroke();
    }
    const R = this.route;
    if (R && this.jamT <= 0) {
      // the asteroid belt along the route, then the GPS line to the target
      const pts: [number, number][] = [];
      for (let s = Math.max(0, R.s - 1200); s < R.s + 1800; s += 60) { const f = R.path.frame(s, this.chaseFrame); pts.push([...to(f.pos.x, f.pos.z)] as [number, number]); }
      c.lineCap = 'round'; c.lineJoin = 'round';
      c.strokeStyle = 'rgba(146,118,92,0.22)';
      c.lineWidth = 900 * sc;
      c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      const gps: [number, number][] = [[cx, cy]];
      const q = this.quarry;
      if (q && this.quarryShown()) {
        for (let s = R.s + 80; s < R.qs; s += 60) { const f = R.path.frame(s, this.chaseFrame); gps.push([...to(f.pos.x, f.pos.z)] as [number, number]); }
        gps.push([...to(q.pos.x, q.pos.z)] as [number, number]);
        c.strokeStyle = 'rgba(168,85,247,0.95)';
        c.lineWidth = 4;
        c.beginPath(); gps.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke();
      }
      // big rocks
      c.fillStyle = 'rgba(168,162,158,0.55)';
      for (const col of R.rockCol) for (let k = 0; k < col.length; k += 4) {
        if (col[k + 3] < 14) continue;
        const [x, y] = to(col[k], col[k + 2]);
        if (x < x0 || x > x0 + mw || y < y0 || y > y0 + mh) continue;
        c.beginPath(); c.arc(x, y, Math.max(1.2, col[k + 3] * sc), 0, Math.PI * 2); c.fill();
      }
    }
    const blip = (pos: THREE.Vector3, color: string, size: number, shape: 'dot' | 'square' | 'tri' | 'star' = 'dot', edge = false) => {
      let [x, y] = to(pos.x, pos.z);
      const inside = x > x0 + 6 && x < x0 + mw - 6 && y > y0 + 6 && y < y0 + mh - 6;
      if (!inside) { if (!edge) return; x = clamp(x, x0 + 7, x0 + mw - 7); y = clamp(y, y0 + 7, y0 + mh - 7); }
      c.fillStyle = color;
      c.strokeStyle = 'rgba(0,0,0,0.7)';
      c.lineWidth = 1.5;
      c.beginPath();
      if (shape === 'square') c.rect(x - size, y - size, size * 2, size * 2);
      else if (shape === 'tri') { c.moveTo(x, y - size * 1.3); c.lineTo(x - size, y + size); c.lineTo(x + size, y + size); c.closePath(); }
      else if (shape === 'star') { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r0 = i % 2 ? size * 0.45 : size; c.lineTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0); } c.closePath(); }
      else c.arc(x, y, size, 0, Math.PI * 2);
      c.stroke(); c.fill();
    };
    if (this.jamT <= 0) {
      for (const h of this.hazards) if (h.alive) blip(h.pos, '#a8a29e', 1.8);
      for (const m of this.mines) if (m.alive) blip(m.pos, '#ef4444', 2);
      for (const cr of this.crystals) if (cr.alive && cr.obj.visible) blip(cr.pos, POWERS[cr.power].css, 3.2, 'square');
      if (this.dread) blip(this.dread.group.position, '#f87171', 6, 'square', true);
      if (this.location === 'relay') blip(STATION_POS, '#67e8f9', 4.5, 'square');
      for (const sh of this.ships) {
        if (!sh.alive || sh.dying >= 0) continue;
        if (sh === this.quarry) continue;
        blip(sh.pos, sh.team === 'ally' ? '#4ade80' : '#ef4444', 3.4, sh.team === 'enemy' ? 'tri' : 'dot', sh.team === 'enemy');
      }
      const q = this.quarry;
      if (q && this.quarryShown()) {
        const pulse = 5 + 2 * Math.sin(this.time * 6);
        const [qx, qy] = to(q.pos.x, q.pos.z);
        if (qx > x0 && qx < x0 + mw && qy > y0 && qy < y0 + mh) { c.strokeStyle = 'rgba(250,204,21,0.6)'; c.lineWidth = 1.5; c.beginPath(); c.arc(qx, qy, pulse + 4, 0, Math.PI * 2); c.stroke(); }
        blip(q.pos, '#facc15', 6, 'star', true);
      }
    } else {
      for (let i = 0; i < 220; i++) { c.fillStyle = `rgba(165,243,252,${Math.random() * 0.5})`; c.fillRect(x0 + Math.random() * mw, y0 + Math.random() * mh, 2, 2); }
      c.fillStyle = '#fca5a5'; c.textAlign = 'center'; c.fillText('JAMMED', cx, y0 + mh / 2);
    }
    // You: a white arrow at the centre, pointing up
    c.fillStyle = '#fff';
    c.strokeStyle = 'rgba(0,0,0,0.8)';
    c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(cx, cy - 8); c.lineTo(cx - 6, cy + 6); c.lineTo(cx, cy + 3); c.lineTo(cx + 6, cy + 6); c.closePath(); c.stroke(); c.fill();
    // North marker on the rim
    const [nx0, ny0] = to(p.pos.x, p.pos.z + 5000);
    const nd = Math.hypot(nx0 - cx, ny0 - cy) || 1;
    const nk = Math.min((mw / 2 - 10) / Math.abs((nx0 - cx) / nd || 1e-3), (mh * 0.62 - 10) / Math.abs((ny0 - cy) / nd || 1e-3), nd);
    const nxp = clamp(cx + (nx0 - cx) / nd * nk, x0 + 10, x0 + mw - 10), nyp = clamp(cy + (ny0 - cy) / nd * nk, y0 + 10, y0 + mh - 10);
    c.fillStyle = 'rgba(0,0,0,0.6)'; c.beginPath(); c.arc(nxp, nyp, 7, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#e2e8f0'; c.font = "700 10px 'Fira Code', monospace"; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('N', nxp, nyp + 0.5); c.textBaseline = 'alphabetic';
    c.restore();
    // Bars under the map, GTA style: hull (green) and shield (blue) side by side, boost underneath
    const by = y0 + mh + 6, half = (mw - 4) / 2;
    const bar = (x: number, y: number, w: number, h: number, f: number, col: string, back: string) => {
      c.fillStyle = 'rgba(0,0,0,0.65)'; c.fillRect(x - 1, y - 1, w + 2, h + 2);
      c.fillStyle = back; c.fillRect(x, y, w, h);
      c.fillStyle = col; c.fillRect(x, y, w * clamp(f, 0, 1), h);
    };
    const hullF = p.hull / p.maxHull;
    bar(x0, by, half, 7, hullF, hullF < 0.3 && Math.floor(this.time * 4) % 2 ? '#fca5a5' : '#4ade80', 'rgba(74,222,128,0.18)');
    bar(x0 + half + 4, by, half, 7, p.shield / 100, '#38bdf8', 'rgba(56,189,248,0.18)');
    bar(x0, by + 12, mw, 5, p.energy, p.boosting ? '#fde047' : '#eab308', 'rgba(234,179,8,0.16)');
    c.font = "600 9px 'Fira Code', monospace";
    c.textAlign = 'left';
    c.fillStyle = 'rgba(255,255,255,0.6)';
    c.fillText(`HULL ${Math.max(0, Math.round(hullF * 100))}`, x0, by + 29);
    c.textAlign = 'center';
    c.fillText(`SHIELD ${Math.max(0, Math.round(p.shield))}`, x0 + mw / 2, by + 29);
    c.textAlign = 'right';
    c.fillText(this.touch ? 'BOOST' : 'BOOST [SHIFT]', x0 + mw, by + 29);
  }

  // ===========================================================================
  // Effects
  // ===========================================================================
  private light(p: THREE.Vector3, intensity: number, color = 0xffa860) {
    const l = this.lights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % this.lights.length;
    l.position.copy(p);
    l.color.set(color);
    l.intensity = intensity;
    l.userData.decay = intensity * 3;
  }

  private explode(p: THREE.Vector3, size: number, kind: 'fire' | 'plasma' | 'crystal', inherit?: THREE.Vector3) {
    if (!Number.isFinite(size) || !Number.isFinite(p.x + p.y + p.z)) {
      if ((import.meta as any).env?.DEV) console.warn('explode: bad input', size, p.toArray(), new Error().stack);
      return;
    }
    const dist = p.distanceTo(this.camera.position);
    const near = clamp(1 - dist / 400, 0, 1);
    const n = this.low ? 0.6 : 1;
    const dim = clamp(dist / 110, 0.2, 1);
    if (kind === 'fire') {
      this.flashes.spawn(p, 10 * size, [6 * dim, 3.8 * dim, 1.7 * dim], 0.22);
      this.particles.burst(p, Math.round(30 * size * n), 11 * size, FIRE, 3 * size, 0.85, { grow: 1.5, fire: true, drag: 2, inherit, gain: dim });
      this.particles.burst(p, Math.round(24 * size * n), 40 * size, SPARKS, 0.7, 1.0, { drag: 0.7, inherit });
      this.particles.burst(p, Math.round(14 * size * n), 6 * size, SMOKE, 4 * size, 2.2, { grow: 2, drag: 1.2, inherit });
      this.shockwaves.spawn(p, 12 * size, [3.5 * dim, 1.7 * dim, 0.7 * dim], 0.5, this.camera.position);
      this.debris.burst(p, Math.round(6 * size), 22 * size, 0.6 * Math.sqrt(size), [1, 1, 1], inherit);
      this.light(p, 6000 * size * dim);
      gsfx.explosion(Math.min(4, size));
    } else if (kind === 'plasma') {
      this.flashes.spawn(p, 10 * size, [2 * dim, 4 * dim, 7 * dim], 0.25);
      this.particles.burst(p, Math.round(40 * size * n), 22 * size, PLASMA, 1.6 * size, 0.8, { drag: 1.5, inherit, gain: dim });
      this.shockwaves.spawn(p, 10 * size, [1 * dim, 2.6 * dim, 5 * dim], 0.45, this.camera.position);
      this.light(p, 5000 * size, 0x66bbff);
      gsfx.explosion(Math.min(4, size));
    } else {
      this.flashes.spawn(p, 12, [2.2 * dim, 1.1 * dim, 4 * dim], 0.3);
      this.particles.burst(p, Math.round(60 * n), 20, CRYSTAL_FX, 1, 1.0, { drag: 1.4, gain: Math.max(0.45, dim) });
      this.light(p, 2400, 0xb070ff);
    }
    this.trauma = Math.min(1, this.trauma + size * 0.18 * near);
  }

  // ===========================================================================
  // Gamepad
  // ===========================================================================
  private pollGamepad(dt: number) {
    const pads = navigator.getGamepads?.();
    const pad = pads ? [...pads].find(Boolean) : null;
    if (!pad) return;
    this.pad = true;
    const b = pad.buttons.map(x => x.pressed || x.value > 0.4);
    const down = (i: number) => b[i] && !this.padPrev[i];
    const dz = (v: number) => (Math.abs(v) < 0.14 ? 0 : v);
    void dt;
    if (this.phase === 'playing') {
      // As GTA V lays out a controller for jets: left stick pitches and rolls (forward dives),
      // RT is thrust, LT brakes, LB/RB the rudder, the right stick looks around
      this.input.stickX = dz(pad.axes[0] ?? 0);
      this.input.stickY = -dz(pad.axes[1] ?? 0);
      this.input.lookX = dz(pad.axes[2] ?? 0);
      this.input.lookY = dz(pad.axes[3] ?? 0);
      const k = this.input.keys;
      if (b[4] !== !!this.padPrev[4]) { if (b[4]) k.add('a'); else k.delete('a'); }
      if (b[5] !== !!this.padPrev[5]) { if (b[5]) k.add('d'); else k.delete('d'); }
      this.input.padThrottle = pad.buttons[7]?.value ?? 0;
      this.input.padBrake = pad.buttons[6]?.value ?? 0;
      if (b[0] !== !!this.padPrev[0]) this.input.firing = !!b[0]; // A: guns
      if (b[2] !== !!this.padPrev[2]) this.input.boost = !!b[2]; // X: boost
      if (down(1)) this.setLock(true); // B (hold to lock)
      if (down(13)) this.deployFlares(); // D-pad down
      if (this.lockHold && !pad.buttons[1]?.pressed && !this.input.keys.has('e') && !this.rightHeld) this.setLock(false);
      if (down(3)) this.pickTarget(true); // Y
      if (down(15)) this.camView = (this.camView + 1) % 3; // d-pad right: camera distance
      if (down(9)) this.togglePause();
      if (down(8)) this.toggleMap();
    } else {
      if ((this.phase === 'paused' || this.phase === 'map') && (down(9) || down(1))) this.togglePause();
      if (this.phase === 'title' && down(0) && !this.store.get().arriving) this.start(1);
    }
    this.padPrev = b;
  }
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
