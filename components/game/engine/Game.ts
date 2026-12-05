import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { Assets, BossModel, PlayerShip, buildBoss, buildCrystal, buildDrone, buildHunter, buildLancer, buildMine, buildMissile, buildPickup, buildPlayerShip, buildWingman, createAssets } from './models';
import { DIFFICULTY, Difficulty, ROUTES, RouteKind, RouteOption, Stats, UPGRADES, UpgradeDef, computeStats, rankFor, rollRoutes, rollUpgrade, sectorInfo, submitScore, loadBoard } from './upgrades';
import { Environment } from './environment';
import { Bolts, Debris, Flashes, Particles, RGB, Shockwaves, Trail } from './fx';
import { ClampShader, FinalShader, novaFrag, novaVert, shieldFrag, shieldVert } from './shaders';
import { makeGateTexture, makeLabelTexture, makeReticleTexture } from './textures';
import { RouteCard, Snapshot, Store, Phase } from './store';
import { Soundtrack, gsfx } from './audio';

const BOUNDS_Y = 8.5;
const AIM_Z = -120;
const BOLT_SPEED = 330;
const CRUISE_SPEED = 72;
const BOOST_SPEED = 150;
const MAX_MISSILES = 4;
const BOSS_SCALE = 1.3;
const BOSS_Z = -150;
const HIGH_SCORE_KEY = 'rm-perihelion-highscore';
const DIFF_KEY = 'rm-perihelion-difficulty';
const OVERDRIVE_TIME = 8;

type PickupKind = 'shard' | 'repair' | 'overdrive' | 'missiles' | 'nova' | 'core';
interface Pickup { kind: PickupKind; obj: THREE.Object3D; pos: THREE.Vector3; vel: THREE.Vector3; t: number; alive: boolean }
// A jump gate: fly through it to pick the next route (and take the upgrade it carries)
interface Gate { obj: THREE.Group; pos: THREE.Vector3; option: RouteOption; mats: THREE.Material[]; tex: THREE.Texture; radius: number; fade: number }
const RARITY_CSS = { common: '#e5e7eb', rare: '#67e8f9', epic: '#e879f9' } as const;

interface Beam { tel: THREE.Mesh; core: THREE.Mesh; state: 'idle' | 'track' | 'lock' | 'fire'; t: number; aim: THREE.Vector3; hit: boolean }

const isLowEnd = () => matchMedia('(pointer: coarse)').matches || (navigator.hardwareConcurrency ?? 8) <= 4;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = THREE.MathUtils.clamp;
const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

const FIRE: RGB[] = [[9, 5, 1.6], [7, 2.6, 0.6], [10, 8, 5]];
const SPARKS: RGB[] = [[8, 5, 2], [8, 7, 6]];
const ROCK_DUST: RGB[] = [[1.1, 0.95, 0.8], [0.7, 0.62, 0.55], [1.6, 1.2, 0.8]];
const PLASMA: RGB[] = [[1.0, 4.5, 8], [3, 6, 9], [0.6, 2, 6]];
const CRYSTAL_FX: RGB[] = [[3.4, 1.0, 7], [0.6, 3.2, 5], [5, 3.5, 8]];

type TargetType = 'enemy' | 'rock' | 'crystal' | 'core';
interface Target {
  type: TargetType;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  radius: number;
  hp: number;
  alive: boolean;
}

interface Formation { cx: number; cy: number }

interface Enemy extends Target {
  type: 'enemy';
  kind: 'drone' | 'kamikaze' | 'hunter' | 'mine' | 'lancer';
  obj: THREE.Group;
  t: number;
  vz: number;
  fire: number;
  form: Formation;
  ox: number; oy: number; ax: number; ay: number; w: number; ph: number;
  burst: number;
  burstT: number;
  ring?: THREE.Object3D;
  armT?: number; // mines: fuse once triggered
  side?: number; // lancers: which edge they hold
  shots?: number;
  beam?: Beam;
  elite?: boolean; // tougher, drops an upgrade core
}

interface Rock extends Target {
  type: 'rock';
  mesh: THREE.Mesh;
  spin: THREE.Vector3;
}

interface Crystal extends Target {
  type: 'crystal';
  obj: THREE.Group;
  skill: string;
  label: THREE.Sprite;
}

interface Core extends Target {
  type: 'core';
  mesh: THREE.Group;
}

interface Missile {
  obj: THREE.Group;
  vel: THREE.Vector3;
  target: Target | null;
  life: number;
  lock: THREE.Sprite;
}

interface Boss {
  model: BossModel;
  tier: number;
  state: 'warp' | 'fight' | 'dying';
  t: number;
  cores: Core[];
  maxHp: number;
  attack: 'volley' | 'beam' | 'swarm' | 'spiral';
  attackT: number;
  volleyT: number;
  beamState: 'idle' | 'track' | 'lock' | 'fire';
  beamT: number;
  beamShots: number;
  beamAim: THREE.Vector3;
  beamHit: boolean;
  boomT: number;
  enraged: boolean;
  spiralT: number;
  spiralA: number;
}

export interface GameOptions {
  skills: string[];
  popupLayer: HTMLElement;
}

export class Game {
  readonly store: Store<Snapshot>;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.3, 14000);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private finalPass: ShaderPass;
  private assets: Assets;
  private env!: Environment; // built in its own step by create()
  private music = new Soundtrack();

  private low: boolean;
  private touch: boolean;
  private basePixelRatio: number;
  private resScale = 1;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private goodChecks = 0;
  private width = 1;
  private height = 1;
  private boundsX = 17;
  private baseFov = 62;

  private phase: Phase = 'title';
  private time = 0;
  private raf = 0;
  private last = 0;
  private disposed = false;
  private slowmo = 0;
  private slowScale = 1;
  private speed = 60;
  private boostAmt = 0;
  private trauma = 0;
  private damageFx = 0;
  private flashFx = 0;
  private fade = 1;
  private arrival = 0; // 1 -> 0 while dropping out of hyperspace
  private dropped = false;
  private extraWarm: THREE.Object3D[] = [];

  // Player
  private ship: PlayerShip;
  private shieldMesh: THREE.Mesh;
  private shieldMat: THREE.ShaderMaterial;
  private trails: Trail[] = [];
  private player = {
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    shield: 100,
    hull: 100,
    shieldDelay: 0,
    invuln: 0,
    rollT: -1,
    rollDir: 1,
    rollCd: 0,
    energy: 1,
    energyDelay: 0,
    boosting: false,
    fireCd: 0,
    missiles: MAX_MISSILES,
    missileTimer: 0,
    alive: true,
    deathT: 0,
  };
  private input = { aim: new THREE.Vector2(0, 0.1), keys: new Set<string>(), firing: false, boost: false };
  private raycaster = new THREE.Raycaster();
  private aimPoint = new THREE.Vector3(0, 0, AIM_Z);
  private aimAt = new THREE.Vector3(0, 0, AIM_Z);
  private aimTarget: Target | null = null;
  private reticleFar: THREE.Sprite;
  private reticleNear: THREE.Sprite;

  // Camera
  private camPos = new THREE.Vector3(8, 3, 9);
  private camLook = new THREE.Vector3();
  private camRate = 2;
  private orbitCenter = new THREE.Vector3();

  // World
  private enemies: Enemy[] = [];
  private rocks: Rock[] = [];
  private crystals: Crystal[] = [];
  private missiles: Missile[] = [];
  private boss: Boss | null = null;
  private targets: Target[] = [];
  private protoDrone: THREE.Group;
  private protoKamikaze: THREE.Group;
  private protoHunter: THREE.Group;
  private protoCrystal: THREE.Group;
  private protoMissile: THREE.Group;
  private lockTex: THREE.Texture;
  private labelCache = new Map<string, { tex: THREE.Texture; aspect: number }>();
  private beamTelegraph: THREE.Mesh;
  private beamCore: THREE.Mesh;

  // Effects
  private particles: Particles;
  private playerBolts: Bolts;
  private enemyBolts: Bolts;
  private shockwaves = new Shockwaves(12);
  private flashes: Flashes;
  private metalDebris: Debris;
  private rockDebris: Debris;
  private lights: THREE.PointLight[] = [];
  private lightCursor = 0;
  private extraDisposables: { dispose: () => void }[] = [];

  // Progression
  private stats: Stats = computeStats({});
  private levels: Record<string, number> = {};
  private difficulty: Difficulty = 'pilot';
  private diff = DIFFICULTY.pilot;
  private nova = 0;
  private novaT = -1;
  private novaHit = new Set<Target>();
  private novaMesh!: THREE.Mesh;
  private novaMat!: THREE.ShaderMaterial;
  private overdrive = 0;
  private wingmen: { obj: THREE.Group; cd: number }[] = [];
  private protoWingman!: THREE.Group;
  private protoMine!: THREE.Group;
  private protoLancer!: THREE.Group;
  private pickupProtos!: Record<Exclude<PickupKind, 'shard'>, THREE.Group>;
  private shardMat!: THREE.SpriteMaterial;
  private pickups: Pickup[] = [];
  private streak = 0;
  private lastKillT = -10;
  private bestCombo = 0;
  private hitMarker = 0;
  private lastTick = 0;
  private gates: Gate[] = [];
  private gatesAt = 0;
  private gatesResolved = false;
  private routeKind: RouteKind = 'assault';
  private nextRoute: RouteKind = 'assault';
  private toastUntil = 0;
  private toastKey = 0;
  private gateRingGeo = new THREE.TorusGeometry(1, 0.045, 10, 96);
  private gateDiscGeo = new THREE.CircleGeometry(1, 64);
  private grade = new THREE.Vector3(1, 1, 1);
  private gradeTarget = new THREE.Vector3(1, 1, 1);
  private padPrev: boolean[] = [];
  private padFire = false;
  private padBoost = false;

  // Run state
  private score = 0;
  private combo = 0;
  private comboTimer = 0;
  private wave = 0;
  private waveTime = 0;
  private events: { t: number; run: () => void }[] = [];
  private intermission = 0;
  private waveActive = false;
  private kills = 0;
  private shots = 0;
  private hits = 0;
  private skills: string[] = [];
  private damageTick = 0;
  private bannerId = 0;
  private bannerUntil = 0;
  private highScore = 0;

  private bossEmitter = new THREE.Vector3();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private q1 = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private m1 = new THREE.Matrix4();
  private readonly UP = new THREE.Vector3(0, 1, 0);
  private readonly FWD = new THREE.Vector3(0, 0, 1);

  /**
   * Builds the game in small steps so the page can keep animating (the portfolio is mid-warp
   * while this runs). Shader programs compile in parallel off the main thread.
   */
  static async create(canvas: HTMLCanvasElement, opts: GameOptions) {
    const frame = () => new Promise<void>(r => requestAnimationFrame(() => r()));
    const mark = (n: string) => performance.mark('perihelion:' + n);
    mark('start');
    await frame();
    const low = isLowEnd();
    const assets = await createAssets(low, frame);
    mark('assets');
    await frame();
    const game = new Game(canvas, opts, assets, low);
    mark('constructed');
    await frame();
    game.env = new Environment(game.renderer, game.scene, game.assets, game.low);
    mark('environment');
    await frame();
    await game.warmUp();
    mark('warm');
    return game;
  }

  private constructor(private canvas: HTMLCanvasElement, private opts: GameOptions, assets: Assets, low: boolean) {
    this.touch = matchMedia('(pointer: coarse)').matches;
    this.low = low;
    try { this.highScore = Number(localStorage.getItem(HIGH_SCORE_KEY)) || 0; } catch { /* storage unavailable */ }

    this.store = new Store<Snapshot>({
      phase: 'title', ready: false, arriving: false, score: 0, mult: 1, wave: 0, shield: 100, hull: 100, boost: 100,
      missiles: MAX_MISSILES, maxMissiles: MAX_MISSILES, rollReady: true, skills: [], totalSkills: opts.skills.length,
      banner: null, boss: null, kills: 0, shots: 0, hits: 0, highScore: this.highScore, isNewHigh: false,
      damageTick: 0, touch: this.touch,
      shieldMax: 100, hullMax: 100, nova: 0, overdrive: 0, routes: null, routeFocus: -1, routeName: '', toast: null, upgrades: [],
      difficulty: 'pilot', sectorName: '', bestCombo: 0, rank: '', board: loadBoard(), boardPlace: -1, pad: false,
    });
    try {
      const d = localStorage.getItem(DIFF_KEY) as Difficulty | null;
      if (d && d in DIFFICULTY) { this.difficulty = d; this.diff = DIFFICULTY[d]; this.store.set({ difficulty: d }); }
    } catch { /* storage unavailable */ }

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = THREE.NoToneMapping; // the final pass applies the film curve
    this.renderer.setClearColor(0x000000, 1);
    this.basePixelRatio = Math.min(window.devicePixelRatio || 1, this.low ? 1.5 : 1.75);

    this.assets = assets;

    // ---- HDR pipeline: scene -> bloom -> lens/film pass ----
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.low ? 0 : 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(new ShaderPass(ClampShader));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.55, 1.05);
    this.composer.addPass(this.bloom);
    this.finalPass = new ShaderPass(FinalShader);
    this.finalPass.uniforms.uSun.value = new THREE.Vector3(0.5, 0.5, 0);
    this.finalPass.uniforms.uGrade.value = this.grade;
    this.composer.addPass(this.finalPass);

    // ---- Player ----
    this.ship = buildPlayerShip(this.assets);
    this.scene.add(this.ship.group);
    this.shieldMat = new THREE.ShaderMaterial({
      uniforms: { uHit: { value: 0 }, uHitDir: { value: new THREE.Vector3(0, 0, -1) }, uColor: { value: new THREE.Vector3(0.5, 2.6, 5) }, uTime: { value: 0 } },
      vertexShader: shieldVert,
      fragmentShader: shieldFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.shieldMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 36, 24), this.shieldMat);
    this.shieldMesh.scale.set(3.6, 1.9, 3.8);
    this.shieldMesh.visible = false;
    this.ship.group.add(this.shieldMesh);
    for (let i = 0; i < 2; i++) {
      const t = new Trail(24, 0.03, [0.55, 0.85, 1.9], 0.4, 5);
      this.trails.push(t);
      this.scene.add(t.mesh);
    }

    const reticle = (kind: 'far' | 'near') => {
      const tex = makeReticleTexture(kind);
      const mat = new THREE.SpriteMaterial({ map: tex, color: hdr(0.5, 2.4, 3.4), depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending });
      const s = new THREE.Sprite(mat);
      s.renderOrder = 20;
      s.visible = false;
      this.scene.add(s);
      this.extraDisposables.push(tex, mat);
      return s;
    };
    this.reticleFar = reticle('far');
    this.reticleNear = reticle('near');
    this.lockTex = makeReticleTexture('lock');

    // ---- Effects ----
    this.particles = new Particles(this.low ? 3000 : 7000);
    this.scene.add(this.particles.points);
    const boltGeo = new THREE.CylinderGeometry(0.075, 0.075, 4.2, 6);
    boltGeo.rotateX(Math.PI / 2);
    this.playerBolts = new Bolts(220, boltGeo, hdr(0.7, 4.5, 8.5), true);
    this.enemyBolts = new Bolts(200, new THREE.IcosahedronGeometry(0.36, 1), hdr(7, 1.3, 0.3), false);
    this.scene.add(this.playerBolts.mesh, this.enemyBolts.mesh);
    this.flashes = new Flashes(this.assets.glowTex, 16);
    this.scene.add(this.shockwaves.group, this.flashes.group);
    const shardGeo = new THREE.TetrahedronGeometry(0.5, 0);
    const chunkGeo = new THREE.DodecahedronGeometry(0.5, 0);
    const shardMat = new THREE.MeshStandardMaterial({ color: 0x8a8f9c, roughness: 0.4, metalness: 0.9, flatShading: true });
    const chunkMat = new THREE.MeshStandardMaterial({ color: 0x9a9088, roughness: 0.95, metalness: 0.02, flatShading: true });
    this.metalDebris = new Debris(120, shardGeo, shardMat);
    this.rockDebris = new Debris(160, chunkGeo, chunkMat);
    this.scene.add(this.metalDebris.mesh, this.rockDebris.mesh);
    this.extraDisposables.push(shardGeo, chunkGeo, shardMat, chunkMat);
    for (let i = 0; i < 3; i++) {
      const l = new THREE.PointLight(0xffa860, 0, 220, 1.6);
      l.userData.decay = 1;
      this.lights.push(l);
      this.scene.add(l);
    }

    // Boss beam
    const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 16, 1, true);
    beamGeo.rotateX(Math.PI / 2);
    beamGeo.translate(0, 0, 0.5);
    const telMat = new THREE.MeshBasicMaterial({ color: hdr(6, 0.5, 0.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const coreMat = new THREE.MeshBasicMaterial({ color: hdr(10, 4, 9), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.beamTelegraph = new THREE.Mesh(beamGeo, telMat);
    this.beamCore = new THREE.Mesh(beamGeo, coreMat);
    this.beamTelegraph.visible = this.beamCore.visible = false;
    this.beamTelegraph.frustumCulled = this.beamCore.frustumCulled = false;
    this.scene.add(this.beamTelegraph, this.beamCore);
    this.extraDisposables.push(beamGeo, telMat, coreMat);

    this.protoDrone = buildDrone(this.assets);
    this.protoKamikaze = buildDrone(this.assets, true);
    this.protoHunter = buildHunter(this.assets);
    this.protoCrystal = buildCrystal(this.assets);
    this.protoMissile = buildMissile(this.assets);
    this.protoMine = buildMine(this.assets);
    this.protoLancer = buildLancer(this.assets);
    this.protoWingman = buildWingman(this.assets);
    this.pickupProtos = {
      repair: buildPickup(this.assets, hdr(0.4, 3.2, 1.2)),
      overdrive: buildPickup(this.assets, hdr(4, 2.4, 0.3)),
      missiles: buildPickup(this.assets, hdr(4, 1.1, 0.3)),
      nova: buildPickup(this.assets, hdr(2.6, 0.9, 5)),
      core: buildPickup(this.assets, hdr(6, 2.2, 7.5)),
    };
    this.pickupProtos.core.scale.setScalar(1.35);
    this.shardMat = new THREE.SpriteMaterial({ map: this.assets.glowTex, color: hdr(0.6, 2.8, 4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    this.novaMat = new THREE.ShaderMaterial({
      uniforms: { uFade: { value: 0 }, uColor: { value: new THREE.Vector3(1.6, 1.1, 4.5) } },
      vertexShader: novaVert, fragmentShader: novaFrag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.novaMesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), this.novaMat);
    this.novaMesh.visible = false;
    this.novaMesh.frustumCulled = false;
    this.scene.add(this.novaMesh);
    this.extraDisposables.push(this.shardMat, this.novaMat, this.gateRingGeo, this.gateDiscGeo);
    const gateWarm = new THREE.Mesh(this.gateRingGeo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.extraWarm.push(gateWarm);
    this.extraWarm.push(this.protoMine, this.protoLancer, this.protoWingman, ...Object.values(this.pickupProtos), new THREE.Sprite(this.shardMat));

    this.resize();
    for (const t of this.trails) t.reset(this.player.pos);
  }

  // Compile every shader the game will ever use (enemies, effects, post-processing) up front, in
  // parallel where the browser supports it, so neither the launch nor the first fight hitches.
  private async warmUp() {
    const r = this.renderer;
    // A throwaway dreadnought, so its hull material is compiled before the first boss fight
    const bossWarm = buildBoss(this.assets).group;
    const warm = [this.protoDrone, this.protoKamikaze, this.protoHunter, this.protoCrystal, this.protoMissile, bossWarm, ...this.extraWarm];
    warm.forEach(o => this.scene.add(o));
    // compile() only visits visible objects, so show everything for the duration
    const hidden: THREE.Object3D[] = [];
    this.scene.traverse(o => { if (!o.visible) { hidden.push(o); o.visible = true; } });

    // Post-processing materials, on full-screen quads
    const post = new THREE.Scene();
    const screen = new THREE.Scene();
    const quad = new THREE.PlaneGeometry(2, 2);
    const bloom = this.bloom as any;
    const postMats: THREE.Material[] = [
      bloom.materialHighPassFilter, ...(bloom.separableBlurMaterials ?? []), bloom.compositeMaterial, bloom.blendMaterial,
      ...this.composer.passes.map(p => (p as any).material).filter(Boolean),
      (this.composer as any).copyPass?.material,
    ].filter(Boolean);
    postMats.forEach(m => post.add(new THREE.Mesh(quad, m)));
    screen.add(new THREE.Mesh(quad, this.finalPass.material));
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    try {
      // Scene and intermediate passes draw into half-float targets; the last pass draws to the canvas.
      // The target matters: it is part of each shader program's identity.
      r.setRenderTarget(this.composer.readBuffer);
      await r.compileAsync(this.scene, this.camera);
      performance.mark('perihelion:compiled-scene');
      await r.compileAsync(post, ortho);
      r.setRenderTarget(null);
      await r.compileAsync(screen, ortho);
      performance.mark('perihelion:compiled-post');
    } catch {
      r.setRenderTarget(null);
      r.compile(this.scene, this.camera);
    }
    hidden.forEach(o => { o.visible = false; });
    warm.forEach(o => this.scene.remove(o));
    bossWarm.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    quad.dispose();
    if (this.disposed) return;

    this.bindInput();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    this.store.set({ ready: true });
  }

  /** Called as the game is revealed: it appears in hyperspace and drops out of warp at the ship. */
  arrive() {
    if ((import.meta as any).env?.DEV) (window as any).__game = this;
    performance.mark('perihelion:reveal');
    this.arrival = 1;
    this.dropped = false;
    this.fade = 1;
    this.store.set({ arriving: true });
  }

  // =========================================================================
  // Public API (called from the React HUD)
  // =========================================================================
  start() {
    this.resetRun();
    this.phase = 'playing';
    this.camRate = 1.6;
    this.music.start();
    this.music.intensity = 0;
    gsfx.start();
    this.flashFx = 0.25;
    this.store.set({ phase: 'playing', isNewHigh: false, sectorName: '' });
  }

  setDifficulty(d: Difficulty) {
    if (this.phase === 'playing' || this.phase === 'paused') return;
    this.difficulty = d;
    this.diff = DIFFICULTY[d];
    try { localStorage.setItem(DIFF_KEY, d); } catch { /* storage unavailable */ }
    this.store.set({ difficulty: d });
    gsfx.ui();
  }

  // Applied instantly, mid-flight: nothing ever pauses the game for an upgrade
  private grantUpgrade(def: UpgradeDef, source: string) {
    const id = def.id;
    this.levels[id] = Math.min(def.max, (this.levels[id] ?? 0) + 1);
    const prevMaxHull = this.stats.maxHull;
    this.stats = computeStats(this.levels);
    const p = this.player;
    if (id === 'plating') p.hull = this.stats.maxHull;
    else p.hull = Math.min(this.stats.maxHull, p.hull + (this.stats.maxHull - prevMaxHull));
    p.shield = this.stats.maxShield;
    if (id === 'racks') p.missiles = Math.min(this.stats.maxMissiles, p.missiles + 2);
    this.syncWingmen();
    gsfx.upgrade();
    this.particles.burst(p.pos, 50, 18, CRYSTAL_FX, 0.7, 0.7, { drag: 1.6, gain: 0.6 });
    this.toastUntil = this.time + 3.2;
    this.store.set({
      toast: { key: ++this.toastKey, id, name: def.name, desc: def.desc, level: this.levels[id], max: def.max, rarity: def.rarity, tag: def.tag, source },
      upgrades: UPGRADES.filter(u => this.levels[u.id]).map(u => ({ id: u.id, name: u.name, level: this.levels[u.id] })),
    });
  }

  fireNova() {
    if (this.phase !== 'playing' || !this.player.alive || this.nova < 100 || this.novaT >= 0) return;
    this.nova = 0;
    this.novaT = 0;
    this.novaHit.clear();
    this.enemyBolts.clear();
    this.novaMesh.position.copy(this.player.pos);
    this.novaMesh.visible = true;
    this.flashFx = 0.22;
    this.trauma = Math.min(1, this.trauma + 0.7);
    this.slowmo = 0.45;
    this.slowScale = 0.4;
    this.shockwaves.spawn(this.v1.copy(this.player.pos).add(this.v2.set(0, 0, -8)), 60, [1, 0.7, 3], 0.9, this.camera.position);
    this.particles.burst(this.v1, this.low ? 90 : 180, 80, CRYSTAL_FX, 0.9, 1.0, { drag: 0.6, gain: 0.35 });
    this.light(this.player.pos, 2500, 0x9a7bff);
    this.callout('NOVA', '#a5b4fc');
    gsfx.nova();
  }

  togglePause() {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.store.set({ phase: 'paused' });
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.last = performance.now();
      this.store.set({ phase: 'playing' });
    }
  }

  fireMissiles() {
    const p = this.player;
    if (this.phase !== 'playing' || !p.alive || p.missiles <= 0) return;
    // Pick the targets closest to where the player is aiming
    const ray = this.raycaster.ray;
    const picks = this.targets
      .filter(t => t.alive && t.type !== 'crystal' && t.pos.z < -8 && t.pos.z > -420)
      .map(t => ({ t, d: Math.sqrt(ray.distanceSqToPoint(t.pos)) / (20 + -t.pos.z * 0.25) }))
      .filter(x => x.d < 1.6)
      .sort((a, b) => a.d - b.d)
      .slice(0, 4)
      .map(x => x.t);
    const count = Math.min(p.missiles, Math.max(1, picks.length));
    for (let i = 0; i < count; i++) this.spawnMissile(picks.length ? picks[i % picks.length] : null, i);
    p.missiles -= count;
    gsfx.missile();
    if (picks.length) gsfx.lock();
  }

  roll(dir = 0) {
    const p = this.player;
    if (this.phase !== 'playing' || !p.alive || p.rollCd > 0) return;
    p.rollDir = dir || (Math.abs(p.vel.x) > 1 ? Math.sign(p.vel.x) : p.rollDir);
    p.rollT = 0;
    p.rollCd = this.stats.rollCooldown;
    p.vel.x += p.rollDir * 26;
    gsfx.roll();
  }

  setBoost(on: boolean) { this.input.boost = on; }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.unbindInput();
    this.music.stop();
    this.clearEntities();
    this.env?.dispose();
    this.particles.dispose();
    this.playerBolts.dispose();
    this.enemyBolts.dispose();
    this.shockwaves.dispose();
    this.flashes.dispose();
    this.metalDebris.dispose();
    this.rockDebris.dispose();
    this.trails.forEach(t => t.dispose());
    this.shieldMesh.geometry.dispose();
    this.shieldMat.dispose();
    this.ship.flameMat.dispose();
    this.lockTex.dispose();
    this.labelCache.forEach(l => l.tex.dispose());
    [this.protoMine, this.protoLancer, this.protoWingman, ...Object.values(this.pickupProtos)].forEach(o =>
      o.traverse(c => { const m = c as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose?.(); } }));
    this.novaMesh.geometry.dispose();
    this.extraDisposables.forEach(d => d.dispose());
    this.scene.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
    this.assets.dispose();
    this.bloom.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    if ((window as any).__game === this) delete (window as any).__game;
  }

  // =========================================================================
  // Setup helpers
  // =========================================================================
  private onResize = () => this.resize();

  private resize() {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.width = w;
    this.height = h;
    const aspect = w / h;
    const pr = this.basePixelRatio * this.resScale;
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.camera.aspect = aspect;
    // Portrait screens get a wider lens and a narrower playfield
    this.baseFov = aspect < 1 ? 78 : 62;
    this.boundsX = Math.min(17, 11.5 * aspect);
    this.camera.updateProjectionMatrix();
    this.finalPass.uniforms.uAspect.value = aspect;
    this.particles.setScale((h * pr) / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))));
  }

  private setAimFromPointer(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    let x = ((e.clientX - r.left) / r.width) * 2 - 1;
    let y = -(((e.clientY - r.top) / r.height) * 2 - 1);
    if (e.pointerType === 'touch') { y += 0.3; x *= 1.15; } // keep the ship visible above the thumb
    this.input.aim.set(clamp(x, -1, 1), clamp(y, -1, 1));
  }

  private onPointerMove = (e: PointerEvent) => {
    if (this.phase !== 'playing') return;
    if (e.pointerType === 'touch' && (e.target as HTMLElement)?.closest?.('[data-game-ui]')) return;
    this.setAimFromPointer(e);
  };

  private onPointerDown = (e: PointerEvent) => {
    if (this.phase !== 'playing') return;
    if ((e.target as HTMLElement)?.closest?.('[data-game-ui]')) return;
    this.setAimFromPointer(e);
    if (e.pointerType === 'mouse' && e.button === 2) this.fireMissiles();
    else if (e.button === 0) this.input.firing = true;
  };

  private onPointerUp = (e: PointerEvent) => {
    if (e.button === 0 || e.pointerType !== 'mouse') this.input.firing = false;
  };

  private onContextMenu = (e: Event) => {
    if (this.phase === 'playing') e.preventDefault();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement)?.closest?.('input, textarea, [contenteditable="true"]')) return;
    const k = e.key.toLowerCase();
    if (this.phase === 'playing') {
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) e.preventDefault();
      if (e.repeat) return;
      if (k === ' ') this.roll(this.input.keys.has('a') || this.input.keys.has('arrowleft') ? -1 : this.input.keys.has('d') || this.input.keys.has('arrowright') ? 1 : 0);
      if (k === 'e' || k === 'f') this.fireMissiles();
      if (k === 'q' || k === 'r') this.fireNova();
      if (k === 'shift') this.input.boost = true;
    }
    if (k === 'p' && !e.repeat) this.togglePause();
    this.input.keys.add(k);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    this.input.keys.delete(k);
    if (k === 'shift') this.input.boost = false;
  };

  private onBlur = () => {
    this.input.keys.clear();
    this.input.firing = false;
    this.input.boost = false;
    if (this.phase === 'playing') this.togglePause();
  };

  private onVisibility = () => { if (document.hidden) this.onBlur(); };

  private bindInput() {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    document.addEventListener('visibilitychange', this.onVisibility);
  }

  private unbindInput() {
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  private clearEntities() {
    this.enemies.forEach(e => this.scene.remove(e.obj));
    this.rocks.forEach(r => this.scene.remove(r.mesh));
    this.crystals.forEach(c => { this.scene.remove(c.obj); c.label.material.dispose(); });
    this.missiles.forEach(m => { this.scene.remove(m.obj); this.scene.remove(m.lock); m.lock.material.dispose(); });
    if (this.boss) this.scene.remove(this.boss.model.group);
    this.enemies.forEach(e => this.removeEnemyExtras(e));
    this.pickups.forEach(pk => this.scene.remove(pk.obj));
    this.pickups = [];
    this.removeGates();
    this.enemies = []; this.rocks = []; this.crystals = []; this.missiles = [];
    this.boss = null;
    this.playerBolts.clear();
    this.enemyBolts.clear();
    this.beamTelegraph.visible = this.beamCore.visible = false;
  }

  private resetRun() {
    this.clearEntities();
    const p = this.player;
    p.pos.set(0, 0, 0); p.vel.set(0, 0, 0);
    p.shield = 100; p.hull = 100; p.shieldDelay = 0; p.invuln = 1.5;
    p.rollT = -1; p.rollCd = 0; p.energy = 1; p.boosting = false; p.fireCd = 0;
    this.levels = {};
    this.stats = computeStats(this.levels);
    this.nova = 0; this.novaT = -1; this.novaMesh.visible = false;
    this.overdrive = 0; this.bestCombo = 0; this.streak = 0;
    this.gatesAt = 0; this.routeKind = 'assault'; this.nextRoute = 'assault'; this.toastUntil = 0;
    this.syncWingmen();
    p.missiles = this.stats.maxMissiles; p.missileTimer = 0; p.alive = true; p.deathT = 0;
    this.input.aim.set(0, 0.1);
    this.input.firing = false;
    this.ship.group.visible = true;
    this.trails.forEach(t => t.reset(p.pos));
    this.score = 0; this.combo = 0; this.comboTimer = 0;
    this.wave = 0; this.waveActive = false; this.intermission = 2.2; this.events = [];
    this.kills = 0; this.shots = 0; this.hits = 0; this.skills = [];
    this.slowmo = 0; this.trauma = 0; this.damageFx = 0;
    this.gradeTarget.set(1, 1, 1);
    this.store.set({ boss: null, banner: null, skills: [], upgrades: [], routes: null, routeFocus: -1, routeName: '', toast: null, rank: '', boardPlace: -1 });
  }

  // =========================================================================
  // Main loop
  // =========================================================================
  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const raw = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    if (this.phase !== 'paused') {
      this.update(raw);
      this.trackPerformance(raw);
    }
    this.composer.render();
  };

  // Drop resolution on slow GPUs, and creep back up when there is headroom
  private trackPerformance(dt: number) {
    this.fpsAcc += dt;
    this.fpsFrames++;
    if (this.fpsAcc < 1.5) return;
    const fps = this.fpsFrames / this.fpsAcc;
    this.fpsAcc = 0;
    this.fpsFrames = 0;
    let next = this.resScale;
    if (fps < 48 && this.resScale > 0.55) { next = Math.max(0.55, this.resScale * 0.85); this.goodChecks = 0; }
    else if (fps > 57 && this.resScale < 1) { if (++this.goodChecks >= 4) { next = Math.min(1, this.resScale / 0.9); this.goodChecks = 0; } }
    else this.goodChecks = 0;
    if (next !== this.resScale) { this.resScale = next; this.resize(); performance.mark('perihelion:res-' + next.toFixed(2)); }
  }

  private updateArrival(rawDt: number) {
    if (this.arrival <= 0) return;
    this.arrival = Math.max(0, this.arrival - rawDt / 2.1);
    if (!this.dropped && this.arrival < 0.42) {
      // Dropping out of hyperspace
      this.dropped = true;
      performance.mark('perihelion:dropout');
      this.flashFx = 0.55;
      this.trauma = Math.min(1, this.trauma + 0.45);
      this.shockwaves.spawn(this.player.pos, 26, [1.4, 2.6, 6], 0.8, this.camera.position);
      this.flashes.spawn(this.v1.copy(this.player.pos).add(this.v2.set(0, 0, -6)), 40, [2, 3, 6], 0.5);
      gsfx.boost();
      gsfx.explosion(1.5);
    }
    if (this.arrival === 0) { this.store.set({ arriving: false }); performance.mark('perihelion:arrived'); }
  }

  private update(rawDt: number) {
    this.pollGamepad(rawDt);
    this.updateArrival(rawDt);
    this.slowmo = Math.max(0, this.slowmo - rawDt);
    const dt = rawDt * (this.slowmo > 0 ? this.slowScale : 1);
    this.time += dt;
    const playing = this.phase === 'playing';

    this.updatePlayer(dt, playing);
    const scroll = this.speed * dt;

    if (playing) this.updateDirector(dt);
    this.updateEnemies(dt, scroll);
    this.updateRocks(dt, scroll);
    this.updateCrystals(dt, scroll);
    this.updateBoss(dt);
    this.updateMissiles(dt);
    this.updatePickups(dt, scroll);
    this.updateGates(dt, scroll);
    this.updateNova(dt);
    this.updateWingmen(dt);
    this.playerBolts.update(dt, this.time);
    this.enemyBolts.update(dt, this.time);
    this.collectTargets();
    if (playing) this.collide();

    this.particles.update(dt, scroll);
    this.shockwaves.update(dt, scroll);
    this.flashes.update(dt, scroll);
    this.metalDebris.update(dt, scroll);
    this.rockDebris.update(dt, scroll);
    for (const l of this.lights) {
      l.intensity = Math.max(0, l.intensity - dt * l.userData.decay);
      l.position.z += scroll;
    }

    this.updateCamera(dt, rawDt, playing);
    this.updateAim(playing);
    // In hyperspace the dust streaks race past far faster than the scenery
    const warp = this.arrival * this.arrival;
    this.env.update(dt, this.time, scroll, this.speed + warp * 3200, this.camera, this.renderer.getPixelRatio(), (this.speed + warp * 3200) * dt);
    this.updatePost(rawDt);
    this.updateHud();
    if (this.toastUntil && this.time > this.toastUntil) { this.toastUntil = 0; this.store.set({ toast: null }); }
  }

  // =========================================================================
  // Jump gates: the route choice between sectors, made by flying (Hades' reward doors, as flight)
  // =========================================================================
  private routeCard(o: RouteOption): RouteCard {
    const r = ROUTES[o.kind], u = o.upgrade;
    return {
      kind: o.kind, name: r.name, blurb: r.blurb, css: r.css, hard: !!r.hard,
      upgrade: u ? { id: u.id, name: u.name, desc: u.desc, level: (this.levels[u.id] ?? 0) + 1, max: u.max, rarity: u.rarity, tag: u.tag } : null,
    };
  }

  private spawnGates() {
    const options = rollRoutes(this.wave + 1, this.levels);
    const bx = this.boundsX;
    const xs = options.length === 3 ? [-0.62, 0, 0.62] : [-0.42, 0.42];
    const spacing = (options.length === 3 ? 0.62 : 0.84) * bx;
    const radius = clamp(spacing * 0.42, 2.4, 4.8);
    options.forEach((opt, i) => {
      const route = ROUTES[opt.kind];
      const col = hdr(...route.color);
      const ringMat = new THREE.MeshBasicMaterial({ color: col, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const discMat = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(0.08), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const g = new THREE.Group();
      const ring = new THREE.Mesh(this.gateRingGeo, ringMat);
      ring.scale.setScalar(radius);
      const outer = new THREE.Mesh(this.gateRingGeo, ringMat);
      outer.scale.setScalar(radius * 1.14);
      const disc = new THREE.Mesh(this.gateDiscGeo, discMat);
      disc.scale.setScalar(radius);
      const up = opt.upgrade;
      const { tex, aspect } = makeGateTexture(
        route.name.toUpperCase(), up ? up.name : 'Fully upgraded', route.css,
        up ? RARITY_CSS[up.rarity] : '#9ca3af', !!route.hard, up ? `${up.rarity.toUpperCase()} UPGRADE` : ''
      );
      const labelMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
      const label = new THREE.Sprite(labelMat);
      const h = Math.min(radius * 0.95, (spacing * 0.92) / aspect);
      label.scale.set(h * aspect, h, 1);
      label.position.y = radius * 1.14 + h * 0.62;
      label.renderOrder = 15;
      g.add(ring, outer, disc, label);
      g.position.set(xs[i] * bx, 0.4, -300);
      this.scene.add(g);
      this.gates.push({ obj: g, pos: g.position, option: opt, mats: [ringMat, discMat, labelMat], tex, radius, fade: 1 });
    });
    this.gatesResolved = false;
    this.store.set({ routes: options.map(o => this.routeCard(o)), routeFocus: -1 });
    gsfx.powerup();
  }

  private updateGates(dt: number, scroll: number) {
    if (!this.gates.length) return;
    const p = this.player;
    let focus = 0, best = 1e9;
    this.gates.forEach((g, i) => {
      g.pos.z += scroll;
      g.obj.children[0].rotation.z += dt * 0.9;
      g.obj.children[1].rotation.z -= dt * 0.5;
      const d = (p.pos.x - g.pos.x) ** 2 + (p.pos.y - g.pos.y) ** 2;
      if (d < best) { best = d; focus = i; }
    });
    this.gates.forEach((g, i) => {
      if (g.fade < 1) g.fade = Math.max(0, g.fade - dt * 2.4);
      const lit = !this.gatesResolved && i === focus;
      const pulse = lit ? 1 + Math.sin(this.time * 9) * 0.12 : 0.55;
      (g.mats[0] as THREE.MeshBasicMaterial).opacity = pulse * g.fade;
      (g.mats[1] as THREE.MeshBasicMaterial).opacity = (lit ? 1.6 : 0.7) * g.fade;
      (g.mats[2] as THREE.SpriteMaterial).opacity = (lit || this.gatesResolved ? 1 : 0.6) * g.fade;
      g.obj.scale.setScalar(0.6 + 0.4 * g.fade);
    });
    if (!this.gatesResolved && this.store.get().routeFocus !== focus) this.store.set({ routeFocus: focus });
    if (!this.gatesResolved && this.gates[0].pos.z >= p.pos.z - 0.5) {
      this.gatesResolved = true;
      this.takeRoute(this.gates[focus], Math.sqrt(best) < this.gates[focus].radius);
    }
    if (this.gatesResolved && this.gates[0].pos.z > 40) this.removeGates();
  }

  private takeRoute(g: Gate, clean: boolean) {
    const route = ROUTES[g.option.kind];
    this.nextRoute = g.option.kind;
    this.gates.forEach(o => { if (o !== g) o.fade = 0.999; });
    if (g.option.upgrade) this.grantUpgrade(g.option.upgrade, clean ? 'JUMP GATE' : 'AUTO-ROUTED');
    this.shockwaves.spawn(this.player.pos, g.radius * 4, route.color, 0.6, this.camera.position);
    this.flashFx = Math.max(this.flashFx, 0.22);
    this.trauma = Math.min(1, this.trauma + 0.25);
    this.light(this.player.pos, 1800, new THREE.Color().setRGB(...route.color.map(c => c / 6) as [number, number, number]).getHex());
    gsfx.boost();
    this.banner(`ROUTE LOCKED: ${route.name.toUpperCase()}`, route.blurb, 'good', 2);
    this.intermission = 1.8;
    this.store.set({ routes: null, routeFocus: -1 });
  }

  private removeGates() {
    for (const g of this.gates) {
      this.scene.remove(g.obj);
      g.mats.forEach(m => m.dispose());
      g.tex.dispose();
    }
    this.gates = [];
  }

  // =========================================================================
  // Player
  // =========================================================================
  private updatePlayer(dt: number, playing: boolean) {
    const p = this.player;
    const aim = this.input.aim;
    const keys = this.input.keys;

    if (this.phase === 'title') {
      aim.set(Math.sin(this.time * 0.35) * 0.22, 0.05 + Math.sin(this.time * 0.5) * 0.12);
    } else if (playing) {
      const kx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
      const ky = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
      if (kx || ky) aim.set(clamp(aim.x + kx * 1.9 * dt, -1, 1), clamp(aim.y + ky * 1.9 * dt, -1, 1));
    }

    // Spring towards the aim point: quick to respond, with a little overshoot for weight
    const tx = clamp(aim.x * this.boundsX, -this.boundsX, this.boundsX);
    const ty = clamp(aim.y * BOUNDS_Y - 0.6, -BOUNDS_Y, BOUNDS_Y);
    p.vel.x += ((tx - p.pos.x) * 44 - p.vel.x * 12) * dt;
    p.vel.y += ((ty - p.pos.y) * 44 - p.vel.y * 12) * dt;
    p.pos.x += p.vel.x * dt;
    p.pos.y += p.vel.y * dt;

    // Boost
    const wantBoost = playing && p.alive && (this.input.boost || this.padBoost) && p.energy > 0.01;
    if (wantBoost && !p.boosting && p.energy > 0.12) { p.boosting = true; gsfx.boost(); }
    if (!wantBoost) p.boosting = false;
    if (p.boosting) { p.energy = Math.max(0, p.energy - dt * this.stats.boostDrain); p.energyDelay = 0.9; }
    else { p.energyDelay -= dt; if (p.energyDelay <= 0) p.energy = Math.min(1, p.energy + dt * 0.2); }
    const targetSpeed = this.phase === 'over' ? 26 : this.phase === 'title' ? 58 + this.arrival * 220 : p.boosting ? BOOST_SPEED : CRUISE_SPEED;
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 2.6);
    this.boostAmt += ((p.boosting ? 1 : 0) - this.boostAmt) * Math.min(1, dt * 4);
    this.music.setEngine(clamp((this.speed - 40) / 110, 0, 1));

    // Timers
    p.invuln = Math.max(0, p.invuln - dt);
    p.rollCd = Math.max(0, p.rollCd - dt);
    p.fireCd -= dt;
    if (p.rollT >= 0) { p.rollT += dt / 0.55; if (p.rollT >= 1) p.rollT = -1; }
    if (playing && p.alive) {
      const st = this.stats;
      p.shieldDelay -= dt;
      if (p.shieldDelay <= 0 && p.shield < st.maxShield) p.shield = Math.min(st.maxShield, p.shield + st.shieldRegen * dt);
      if (st.hullRegen > 0) p.hull = Math.min(st.maxHull, p.hull + st.hullRegen * dt);
      if (p.missiles < st.maxMissiles) {
        p.missileTimer += dt;
        if (p.missileTimer >= st.missileReload) { p.missileTimer = 0; p.missiles++; }
      }
      this.overdrive = Math.max(0, this.overdrive - dt);
    }
    this.hitMarker = Math.max(0, this.hitMarker - dt * 7);
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }

    // Orientation: nose follows the aim point, wings bank into the turn
    const g = this.ship.group;
    g.position.copy(p.pos);
    this.m1.lookAt(p.pos, this.aimAt, this.UP);
    this.q1.setFromRotationMatrix(this.m1);
    let bank = clamp(-p.vel.x * 0.045, -1.0, 1.0);
    if (p.rollT >= 0) {
      const e = p.rollT * p.rollT * (3 - 2 * p.rollT);
      bank += -p.rollDir * e * Math.PI * 2;
    }
    this.q2.setFromAxisAngle(this.FWD, bank);
    g.quaternion.copy(this.q1).multiply(this.q2);
    g.updateMatrixWorld(true);

    // Engines
    const power = (this.phase === 'title' ? 0.85 : 1) + this.boostAmt * 1.3 + this.arrival * 2.2;
    this.ship.flameMat.uniforms.uTime.value = this.time;
    this.ship.flameMat.uniforms.uPower.value = power;
    for (const f of this.ship.flames) f.scale.z = 1.7 + (this.boostAmt + this.arrival * 1.5) * 3.6 + Math.sin(this.time * 47) * 0.1;
    for (const s of this.ship.engineGlows) s.scale.setScalar(1.0 + this.boostAmt * 1.3 + Math.sin(this.time * 39) * 0.06);

    if (p.alive) {
      for (let i = 0; i < 2; i++) {
        this.v1.copy(this.ship.wingtips[i]);
        g.localToWorld(this.v1);
        this.trails[i].update(this.v1, this.speed * dt, 0.1 + this.boostAmt * 0.45 + Math.min(0.6, Math.abs(p.vel.x) * 0.03));
      }
      if (this.boostAmt > 0.2) {
        for (const side of [1, -1]) {
          this.v1.set(0.74 * side, -0.02, 2.2);
          g.localToWorld(this.v1);
          this.particles.emit(this.v1.x, this.v1.y, this.v1.z, rnd(-1.5, 1.5), rnd(-1.5, 1.5), 10, [1.0, 2.6, 6.5], 0.4, 0.16, 1, 0);
        }
      }
    }
    for (const t of this.trails) t.mesh.visible = p.alive;

    // Shield bubble
    const u = this.shieldMat.uniforms;
    u.uHit.value = Math.max(0, u.uHit.value - dt * 3.4);
    u.uTime.value = this.time;
    const rolling = p.rollT >= 0;
    this.shieldMesh.visible = p.alive && (u.uHit.value > 0.01 || rolling);
    if (rolling) u.uHit.value = Math.max(u.uHit.value, 0.35);

    // Guns
    const wantsFire = playing && p.alive && (this.input.firing || this.padFire || this.touch || keys.has('x') || keys.has('enter'));
    if (wantsFire && p.fireCd <= 0) {
      const od = this.overdrive > 0;
      p.fireCd = 0.095 / (this.stats.fireRate * (od ? 1.6 : 1));
      const dmg = this.stats.damage * (od ? 1.25 : 1);
      const spread = this.stats.spread + (od ? 1 : 0);
      for (let i = 0; i < 2; i++) {
        this.v1.copy(this.ship.muzzles[i]);
        g.localToWorld(this.v1);
        this.v2.copy(this.aimAt).sub(this.v1).normalize();
        this.playerBolts.spawn(this.v1, this.v3.copy(this.v2).multiplyScalar(BOLT_SPEED), 1.5, dmg, this.stats.pierce);
        // Spread cannons fan extra bolts out to the sides
        for (let k = 1; k <= spread; k++) {
          const side = i === 0 ? -1 : 1;
          this.v3.copy(this.v2).applyAxisAngle(this.UP, side * 0.075 * k).multiplyScalar(BOLT_SPEED);
          this.playerBolts.spawn(this.v1, this.v3, 1.2, dmg * 0.8, this.stats.pierce);
        }
        this.particles.emit(this.v1.x, this.v1.y, this.v1.z, 0, 0, -18, od ? [6, 4, 1] : [1.5, 5, 9], 1.5, 0.06, 0, 0);
      }
      this.shots += 2 + spread * 2;
      gsfx.laser();
    }

    // Death sequence
    if (!p.alive && this.phase === 'playing') {
      p.deathT += dt;
      if (p.deathT > 0.75) this.endRun();
    }
  }

  private updateAim(playing: boolean) {
    const p = this.player;
    this.raycaster.setFromCamera(this.input.aim, this.camera);
    const ray = this.raycaster.ray;
    const t = (AIM_Z - ray.origin.z) / ray.direction.z;
    this.aimPoint.copy(ray.origin).addScaledVector(ray.direction, t);

    // Aim assist: snap to whatever sits under the reticle, leading its motion
    let best: Target | null = null;
    let bestScore = 1;
    if (playing && p.alive) {
      for (const tg of this.targets) {
        if (!tg.alive || tg.pos.z > -7 || tg.pos.z < -440) continue;
        const d = Math.sqrt(ray.distanceSqToPoint(tg.pos));
        const tol = tg.radius * 1.15 + 1.3 + -tg.pos.z * 0.022;
        const s = d / tol;
        if (s < bestScore) { bestScore = s; best = tg; }
      }
    }
    this.aimTarget = best;
    if (!playing) {
      // On the title card the camera orbits, so the nose just holds a gentle forward sway
      this.aimAt.set(p.pos.x + Math.sin(this.time * 0.4) * 14, p.pos.y + Math.sin(this.time * 0.53) * 6, AIM_Z);
    } else if (best) {
      const lead = best.pos.distanceTo(p.pos) / BOLT_SPEED;
      this.v1.copy(best.pos).addScaledVector(best.vel, lead);
      this.aimAt.lerp(this.v1, 0.6);
    } else {
      this.aimAt.lerp(this.aimPoint, 0.5);
    }

    const show = playing && p.alive;
    this.reticleFar.visible = this.reticleNear.visible = show;
    if (!show) return;
    const far = this.reticleFar, near = this.reticleNear;
    far.position.copy(best ? best.pos : this.aimPoint);
    const fd = far.position.distanceTo(this.camera.position);
    const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    far.scale.setScalar(fd * k * (best ? 0.125 : 0.1) * (1 + this.hitMarker * 0.25));
    far.material.rotation = best ? this.time * 2.5 : 0;
    if (this.hitMarker > 0.3) far.material.color.setRGB(6, 6, 6);
    else if (best) far.material.color.setRGB(5, 1.2, 0.4); else far.material.color.setRGB(0.5, 2.4, 3.4);
    near.position.copy(p.pos).addScaledVector(this.v2.copy(this.aimAt).sub(p.pos).normalize(), 30);
    near.scale.setScalar(near.position.distanceTo(this.camera.position) * k * 0.075);
    near.material.opacity = 0.6;
  }

  private damagePlayer(amount: number, from: THREE.Vector3) {
    const p = this.player;
    if (!p.alive || p.invuln > 0 || p.rollT >= 0 || this.phase !== 'playing') return;
    amount *= this.diff.dmg;
    p.invuln = 0.4;
    p.shieldDelay = 3.2;
    this.combo = Math.floor(this.combo / 2);
    const local = this.ship.group.worldToLocal(this.v3.copy(from)).normalize();
    if (p.shield > 0) {
      p.shield -= amount;
      this.shieldMat.uniforms.uHit.value = 1;
      (this.shieldMat.uniforms.uHitDir.value as THREE.Vector3).copy(local);
      this.trauma = Math.min(1, this.trauma + 0.3);
      gsfx.shieldHit();
      if (p.shield < 0) { p.hull += p.shield * 0.6; p.shield = 0; }
    } else {
      p.hull -= amount;
      this.damageFx = 1;
      this.damageTick++;
      this.trauma = Math.min(1, this.trauma + 0.6);
      gsfx.hullHit();
      this.particles.burst(p.pos, 30, 14, SPARKS, 0.6, 0.6, { drag: 1 });
    }
    if (p.hull <= 0) {
      p.hull = 0;
      p.alive = false;
      p.deathT = 0;
      this.ship.group.visible = false;
      this.orbitCenter.copy(p.pos);
      this.explode(p.pos, 3.2, 'fire');
      this.explode(this.v1.copy(p.pos).add(this.v2.set(1.5, 0.5, 0.5)), 2, 'plasma');
      this.slowmo = 1.6;
      this.slowScale = 0.3;
      this.flashFx = 0.8;
      this.trauma = 1;
      this.music.intensity = 0;
      gsfx.gameOver();
    }
  }

  private endRun() {
    this.phase = 'over';
    const isNew = this.score > this.highScore;
    if (isNew) {
      this.highScore = this.score;
      try { localStorage.setItem(HIGH_SCORE_KEY, String(this.score)); } catch { /* storage unavailable */ }
    }
    const accuracy = this.shots ? Math.min(100, Math.round((this.hits / this.shots) * 100)) : 0;
    const rank = rankFor(this.wave, accuracy, this.skills.length, this.bestCombo);
    const { board, place } = submitScore({ score: this.score, wave: this.wave, difficulty: this.difficulty, rank, date: new Date().toISOString().slice(0, 10) });
    this.camRate = 1.2;
    this.novaMesh.visible = false;
    this.store.set({ phase: 'over', highScore: this.highScore, isNewHigh: isNew, boss: null, banner: null, rank, board, boardPlace: place, bestCombo: this.bestCombo });
  }

  // =========================================================================
  // Camera and post
  // =========================================================================
  private updateCamera(dt: number, rawDt: number, playing: boolean) {
    const p = this.player.pos;
    const cam = this.camera;
    let fovTarget: number;
    if (!playing || !this.player.alive) {
      // Slow cinematic orbit for the title card and the mission report
      const c = this.phase === 'title' ? p : this.orbitCenter;
      const ang = 0.8 + Math.sin(this.time * 0.11) * 0.32;
      const portrait = cam.aspect < 1;
      const r = portrait ? 14 : 9.5;
      this.v1.set(c.x + Math.sin(ang) * r, c.y + 3.0 + Math.sin(this.time * 0.19) * 0.9, c.z + Math.cos(ang) * r);
      this.v2.set(c.x, c.y + 0.1, c.z - 0.4);
      if (!portrait && this.phase === 'title') {
        // Look a little to the left of the ship so it sits clear of the title text
        this.v3.set(Math.cos(ang), 0, -Math.sin(ang));
        this.v2.addScaledVector(this.v3, -3.2);
        this.v2.y -= 0.8;
      } else if (portrait) this.v2.y -= 2.2;
      fovTarget = portrait ? 60 : 44;
      if (this.arrival > 0) {
        // Arriving: start right behind the ship looking down the tunnel (matching the portfolio's
        // hyperspace view), then swing out to the cinematic orbit as we drop out of warp
        const a = THREE.MathUtils.smoothstep(this.arrival, 0.15, 0.85);
        this.v3.set(c.x, c.y + 1.6, c.z + 10.5);
        this.v1.lerp(this.v3, a);
        this.v3.set(c.x, c.y + 0.4, c.z - 80);
        this.v2.lerp(this.v3, a);
        fovTarget += a * 38;
      }
    } else {
      this.v1.set(p.x * 0.55, p.y * 0.55 + 2.5, 10.5 + this.boostAmt * 1.4);
      this.v2.set(p.x * 0.78, p.y * 0.78 + 0.9, -60);
      fovTarget = this.baseFov + this.boostAmt * 16;
    }
    this.camRate += ((playing ? 7 : this.arrival > 0 ? 5 : 1.5) - this.camRate) * Math.min(1, rawDt * 0.9);
    if (this.arrival > 0.6) { this.camPos.copy(this.v1); this.camLook.copy(this.v2); cam.fov = fovTarget; cam.updateProjectionMatrix(); }
    const k = 1 - Math.exp(-rawDt * this.camRate);
    this.camPos.lerp(this.v1, k);
    this.camLook.lerp(this.v2, k);

    this.trauma = Math.max(0, this.trauma - rawDt * 1.5);
    const sh = this.trauma * this.trauma;
    cam.position.set(this.camPos.x + rnd(-1, 1) * sh * 0.7, this.camPos.y + rnd(-1, 1) * sh * 0.7, this.camPos.z + rnd(-1, 1) * sh * 0.3);
    cam.lookAt(this.camLook);
    cam.rotateZ((playing ? -this.player.vel.x * 0.0032 : 0) + rnd(-1, 1) * sh * 0.035);
    if (Math.abs(cam.fov - fovTarget) > 0.01) {
      cam.fov += (fovTarget - cam.fov) * Math.min(1, rawDt * 3.5);
      cam.updateProjectionMatrix();
      this.particles.setScale((this.height * this.renderer.getPixelRatio()) / (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))));
    }
    cam.updateMatrixWorld();
  }

  private updatePost(rawDt: number) {
    const u = this.finalPass.uniforms;
    this.damageFx = Math.max(0, this.damageFx - rawDt * 1.6);
    this.flashFx = Math.max(0, this.flashFx - rawDt * 1.8);
    this.fade = Math.min(1, this.fade + rawDt * 0.9);
    u.uTime.value = this.time;
    u.uBlur.value = Math.max(this.boostAmt, Math.min(1.6, this.arrival * 2.2));
    u.uAberration.value = 0.0016 + this.boostAmt * 0.004 + this.trauma * 0.006;
    u.uDamage.value = this.damageFx + (this.player.hull < 30 && this.player.alive && this.phase === 'playing' ? 0.12 + 0.1 * Math.sin(this.time * 6) : 0);
    u.uFlash.value = this.flashFx;
    u.uFade.value = this.fade * this.fade;
    this.env.sunOnScreen(this.camera, u.uSun.value);
    this.grade.lerp(this.gradeTarget, Math.min(1, rawDt * 0.8));
    this.bloom.strength = 0.5 + this.boostAmt * 0.12;
  }

  private updateHud() {
    const p = this.player;
    if (this.store.get().banner && this.time > this.bannerUntil) this.store.set({ banner: null });
    const b = this.boss;
    let boss: Snapshot['boss'] = this.store.get().boss;
    if (b && b.state !== 'warp') {
      const hp = Math.round((b.cores.reduce((s, c) => s + Math.max(0, c.hp), 0) / b.maxHp) * 100);
      if (!boss || boss.hp !== hp) boss = { name: 'DREADNOUGHT', hp };
    } else if (boss) boss = null;
    this.store.set({
      score: this.score,
      mult: this.multiplier(),
      wave: this.wave,
      shield: Math.round(Math.max(0, p.shield) / this.stats.maxShield * 100),
      hull: Math.round(Math.max(0, p.hull) / this.stats.maxHull * 100),
      shieldMax: this.stats.maxShield,
      hullMax: this.stats.maxHull,
      maxMissiles: this.stats.maxMissiles,
      nova: Math.floor(this.nova),
      overdrive: Math.round((this.overdrive / OVERDRIVE_TIME) * 50) / 50,
      bestCombo: this.bestCombo,
      boost: Math.round(p.energy * 50) * 2,
      missiles: p.missiles,
      rollReady: p.rollCd <= 0,
      kills: this.kills,
      shots: this.shots,
      hits: this.hits,
      damageTick: this.damageTick,
      boss,
    });
  }

  private banner(title: string, sub: string | undefined, tone: 'info' | 'warn' | 'good', seconds = 2.6) {
    this.bannerUntil = this.time + seconds;
    this.store.set({ banner: { id: ++this.bannerId, title, sub, tone } });
  }

  // "+100 x2" style popups, done straight in the DOM so React never re-renders for them
  private popup(world: THREE.Vector3, text: string, color: string) {
    const v = this.v3.copy(world).project(this.camera);
    if (v.z > 1) return;
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;left:${((v.x + 1) / 2) * 100}%;top:${((1 - v.y) / 2) * 100}%;pointer-events:none;` +
      `font:700 ${text.length > 8 ? 13 : 17}px 'Fira Code',monospace;color:${color};text-shadow:0 0 12px ${color};white-space:nowrap;transform:translate(-50%,-50%)`;
    this.opts.popupLayer.appendChild(el);
    el.animate(
      [
        { opacity: 1, transform: 'translate(-50%,-50%) scale(0.6)' },
        { opacity: 1, transform: 'translate(-50%,-130%) scale(1.15)', offset: 0.25 },
        { opacity: 0, transform: 'translate(-50%,-280%) scale(1)' },
      ],
      { duration: 900, easing: 'cubic-bezier(.2,.8,.3,1)' }
    ).onfinish = () => el.remove();
  }

  private multiplier() { return Math.min(8, 1 + Math.floor(this.combo / 5)); }

  private award(base: number, at: THREE.Vector3, label?: string) {
    const before = this.multiplier();
    this.combo++;
    this.comboTimer = 3.2;
    this.bestCombo = Math.max(this.bestCombo, this.combo);
    if (this.multiplier() > before && (this.multiplier() === 4 || this.multiplier() === 8)) {
      this.callout(this.multiplier() === 8 ? 'UNSTOPPABLE  x8' : 'ON FIRE  x4', '#facc15');
    }
    const mult = this.multiplier() * (this.player.boosting ? 2 : 1);
    const pts = Math.round(base * mult * this.diff.score);
    this.score += pts;
    this.popup(at, label ?? (mult > 1 ? `+${pts} x${mult}` : `+${pts}`), mult > 1 ? '#facc15' : '#67e8f9');
  }

  // =========================================================================
  // Effects
  // =========================================================================
  private light(p: THREE.Vector3, intensity: number, color = 0xffa860) {
    const l = this.lights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % this.lights.length;
    l.position.copy(p);
    l.color.set(color);
    l.intensity = intensity;
    l.userData.decay = intensity * 3.5;
  }

  private explode(p: THREE.Vector3, size: number, kind: 'fire' | 'rock' | 'plasma' | 'crystal', inherit?: THREE.Vector3) {
    const dist = p.distanceTo(this.camera.position);
    const near = clamp(1 - dist / 220, 0, 1);
    const n = this.low ? 0.6 : 1;
    // A blast right in front of the lens would white out the frame, so close ones are dimmed
    const dim = clamp(dist / 95, 0.16, 1);
    if (kind === 'fire') {
      this.flashes.spawn(p, 8 * size, [6 * dim, 3.8 * dim, 1.7 * dim], 0.2);
      this.particles.burst(p, Math.round(26 * size * n), 9 * size, FIRE, 2.4 * size, 0.75, { grow: 1.4, fire: true, drag: 2.2, inherit, gain: dim });
      this.particles.burst(p, Math.round(22 * size * n), 34 * size, SPARKS, 0.55, 0.9, { drag: 0.7, inherit });
      this.shockwaves.spawn(p, 8 * size, [3.5 * dim, 1.7 * dim, 0.7 * dim], 0.45, this.camera.position);
      this.metalDebris.burst(p, Math.round(7 * size), 16 * size, 0.55 * Math.sqrt(size), [1, 1, 1], inherit);
      this.light(p, 2600 * size * dim);
      gsfx.explosion(size);
    } else if (kind === 'rock') {
      this.flashes.spawn(p, 5 * size, [4, 2.6, 1.4], 0.16);
      this.particles.burst(p, Math.round(20 * size * n), 7 * size, ROCK_DUST, 2.2 * size, 0.9, { grow: 2.2, drag: 2.4, inherit });
      this.particles.burst(p, Math.round(8 * size * n), 20 * size, SPARKS, 0.45, 0.6, { drag: 1, inherit });
      this.rockDebris.burst(p, Math.round(8 * size), 13 * size, 0.6 * size, [1, 1, 1], inherit);
      this.light(p, 900 * size);
      gsfx.explosion(size * 0.7);
    } else if (kind === 'plasma') {
      this.flashes.spawn(p, 8 * size, [2 * dim, 4 * dim, 7 * dim], 0.22);
      this.particles.burst(p, Math.round(34 * size * n), 18 * size, PLASMA, 1.2 * size, 0.7, { drag: 1.6, inherit, gain: dim });
      this.shockwaves.spawn(p, 7 * size, [1 * dim, 2.6 * dim, 5 * dim], 0.4, this.camera.position);
      this.light(p, 2000 * size, 0x66bbff);
      gsfx.explosion(size);
    } else {
      this.flashes.spawn(p, 9, [2.2 * dim, 1.1 * dim, 4 * dim], 0.3);
      this.particles.burst(p, Math.round(60 * n), 16, CRYSTAL_FX, 0.8, 1.0, { drag: 1.4, gain: Math.max(0.45, dim) });
      this.shockwaves.spawn(p, 10, [1.4, 0.6, 3.2], 0.5, this.camera.position);
      this.light(p, 1200, 0xb070ff);
    }
    this.trauma = Math.min(1, this.trauma + size * 0.22 * near);
  }

  private spark(p: THREE.Vector3, enemy = false) {
    this.particles.burst(p, 6, 16, enemy ? SPARKS : PLASMA, 0.45, 0.25, { drag: 1 });
  }

  // =========================================================================
  // Wave director
  // =========================================================================
  private updateDirector(dt: number) {
    if (!this.player.alive) return;
    if (!this.waveActive) {
      if (this.gatesAt && this.time >= this.gatesAt) { this.gatesAt = 0; this.spawnGates(); }
      if (this.gatesAt || (this.gates.length && !this.gatesResolved)) return; // waiting for a route
      this.intermission -= dt;
      if (this.intermission <= 0) this.beginWave(this.wave + 1);
      return;
    }
    this.waveTime += dt;
    while (this.events.length && this.events[0].t <= this.waveTime) this.events.shift()!.run();
    const hostile = this.enemies.length > 0 || this.boss !== null;
    this.music.intensity = hostile ? 1 : 0;
    if (!this.events.length && !hostile) {
      this.waveActive = false;
      this.intermission = 3.4;
      const bonus = Math.round(400 * this.wave * this.diff.score);
      this.score += bonus;
      this.banner(`SECTOR ${this.wave} CLEAR`, `+${bonus.toLocaleString()} bonus`, 'good', 2.4);
      gsfx.wave();
      this.gatesAt = this.time + 1.4;
      this.intermission = 1.8;
    }
  }

  private beginWave(n: number) {
    this.wave = n;
    const sector = sectorInfo(n);
    const route: RouteKind = n % 4 === 0 ? 'boss' : n === 1 ? 'assault' : this.nextRoute;
    this.routeKind = route;
    this.gradeTarget.set(...sector.grade);
    this.store.set({ sectorName: sector.name, routeName: ROUTES[route].name });
    this.waveTime = 0;
    this.waveActive = true;
    const ev: { t: number; run: () => void }[] = [];
    const add = (t: number, run: () => void) => ev.push({ t, run });

    if (route === 'boss') {
      const tier = Math.max(1, Math.floor(n / 4));
      add(0, () => { this.banner('WARNING', 'Dreadnought-class signature inbound', 'warn', 3.2); gsfx.warning(); });
      add(3.4, () => this.spawnBoss(tier));
      for (let t = 9; t < 200; t += 11) add(t, () => { if (this.boss?.state === 'fight') this.spawnRock(); });
      add(14, () => this.spawnCrystal());
      add(40, () => this.spawnCrystal());
      if (tier > 1) for (let t = 20; t < 200; t += 30) add(t, () => { if (this.boss?.state === 'fight') this.spawnLancer(); });
    } else {
      const hints = this.touch
        ? ['Drag to fly, the guns fire on their own. Fly through crystals and loot.', 'ROLL shrugs off fire. Mines detonate when you get close.', 'Kills charge NOVA. Tap it to wipe the screen.']
        : ['Hold click to fire. Fly through crystals and loot.', 'Space to barrel-roll through fire. Mines detonate when you get close.', 'Kills charge NOVA. Press Q to wipe the screen. E for missiles.'];
      const info = ROUTES[route];
      const sub = n <= 3 ? hints[n - 1] : `${info.name}: ${info.blurb}`;
      add(0, () => { this.banner(`SECTOR ${n} · ${sector.name.toUpperCase()}`, sub, 'info', 3); gsfx.wave(); });

      // How many fighter wings each route sends
      const density = { assault: 1, storm: 0.4, minefield: 0.6, elite: 0.5, salvage: 0.45 }[route];
      const groups = Math.max(1, Math.round((2 + Math.min(6, Math.floor(n * 0.8))) * density));
      const gap = Math.max(2.6, 4.4 - n * 0.14);
      let t = 2.2;
      for (let g = 0; g < groups; g++) {
        const roll = Math.random();
        if (n >= 2 && roll < 0.22) add(t, () => this.spawnKamikazes(2 + Math.min(3, Math.floor(n / 3))));
        else if (roll < 0.6) add(t, () => this.spawnFormation('v', 3 + Math.min(2, Math.floor(n / 3))));
        else if (roll < 0.82) add(t, () => this.spawnFormation('column', 4 + Math.min(2, Math.floor(n / 4))));
        else add(t, () => this.spawnFormation('pincer', 4));
        t += gap + Math.random();
      }
      const dur = Math.max(t, route === 'storm' ? 24 : route === 'elite' || route === 'minefield' ? 16 : 0);

      if (route === 'assault') {
        if (n >= 3) add(dur * 0.45, () => this.spawnHunter());
        if (n >= 6) add(dur * 0.8, () => this.spawnHunter());
        if (n >= 2) add(rnd(dur * 0.2, dur * 0.6), () => this.spawnMineField(4 + Math.min(6, n)));
        if (n >= 5) add(rnd(dur * 0.5, dur * 0.9), () => this.spawnMineField(5 + Math.min(6, n)));
        if (n >= 3) add(dur * 0.3, () => this.spawnLancer());
        if (n >= 6) add(dur * 0.65, () => this.spawnLancer());
      } else if (route === 'minefield') {
        for (let k = 0; k < 3 + Math.floor(n / 5); k++) add(1.5 + k * (dur / 3.5), () => this.spawnMineField(6 + Math.min(7, n)));
        for (let k = 0; k < 2 + Math.floor(n / 5); k++) add(3 + k * (dur / 3), () => this.spawnLancer());
      } else if (route === 'elite') {
        const elites = 2 + Math.floor(n / 4);
        for (let k = 0; k < elites; k++) add(2.5 + k * (dur / elites), () => (k % 2 ? this.spawnLancer(true) : this.spawnHunter(true)));
        if (n >= 5) add(dur * 0.5, () => this.spawnMineField(5 + Math.min(5, n)));
      } else if (route === 'salvage') {
        add(dur * 0.25, () => this.spawnSalvage());
        add(dur * 0.65, () => this.spawnSalvage());
        add(rnd(2, dur * 0.5), () => this.spawnCrystal());
      }

      // Rocks: the storm is a wall of them, with fat loot
      const rockGap = route === 'storm' ? Math.max(0.3, 0.62 - n * 0.02) : Math.max(1.0, 2.4 - n * 0.13) * (route === 'salvage' ? 1.4 : 1);
      for (let rt = 1.2; rt < dur + 1; rt += rockGap * rnd(0.7, 1.3)) add(rt, () => this.spawnRock(undefined, route === 'storm' && Math.random() < 0.35 ? rnd(3.6, 5.6) : undefined));
      add(rnd(3, dur * 0.5), () => this.spawnCrystal());
      add(rnd(dur * 0.5, dur), () => this.spawnCrystal());
    }
    ev.sort((a, b) => a.t - b.t);
    this.events = ev;
  }

  // Drifting supply crates: repairs, missiles and a cloud of shards
  private spawnSalvage() {
    const at = this.v3.set(rnd(-0.6, 0.6) * this.boundsX, rnd(-3, 4), -420);
    this.spawnPickup('repair', at);
    this.spawnPickup(Math.random() < 0.5 ? 'missiles' : 'overdrive', at.clone().add(this.v1.set(rnd(-4, 4), rnd(-2, 2), -20)));
    for (let i = 0; i < 10; i++) this.spawnPickup('shard', at);
  }

  // =========================================================================
  // Spawning
  // =========================================================================
  private makeEnemy(kind: Enemy['kind'], x: number, y: number, z: number, form: Formation): Enemy {
    const proto = { drone: this.protoDrone, kamikaze: this.protoKamikaze, hunter: this.protoHunter, mine: this.protoMine, lancer: this.protoLancer }[kind];
    const obj = proto.clone();
    obj.position.set(x, y, z);
    this.scene.add(obj);
    const scale = (1 + this.wave * 0.06) * this.diff.hp;
    const e: Enemy = {
      type: 'enemy', kind, obj, pos: obj.position, vel: new THREE.Vector3(), alive: true,
      radius: kind === 'hunter' ? 3.6 : kind === 'mine' ? 3.4 : kind === 'lancer' ? 4 : 2.8,
      hp: Math.max(1, Math.round({ hunter: 12, kamikaze: 2, drone: 3, mine: 2, lancer: 9 }[kind] * (kind === 'hunter' || kind === 'lancer' ? scale : this.diff.hp))),
      t: 0, vz: 170, fire: rnd(0.6, 2.2), form, ox: 0, oy: 0, ax: 0, ay: 0, w: 1, ph: 0, burst: 0, burstT: 0,
      ring: kind === 'hunter' ? obj.getObjectByName('ring') : undefined,
    };
    this.enemies.push(e);
    return e;
  }

  private spawnFormation(shape: 'v' | 'column' | 'pincer', count: number) {
    const bx = this.boundsX;
    const form: Formation = { cx: rnd(-bx * 0.5, bx * 0.5), cy: rnd(-3, 4) };
    for (let i = 0; i < count; i++) {
      const mid = (count - 1) / 2;
      const e = this.makeEnemy('drone', form.cx, form.cy, -520 - i * 4, form);
      if (shape === 'v') {
        e.ox = (i - mid) * 3.6; e.oy = Math.abs(i - mid) * 1.3; e.pos.z -= Math.abs(i - mid) * 10;
        e.ax = 2.2; e.ay = 1.4; e.w = 1.1; e.ph = i * 0.3;
      } else if (shape === 'column') {
        e.pos.z -= i * 16;
        e.ax = Math.min(9, bx * 0.6); e.ay = 3.2; e.w = 1.25; e.ph = i * 0.55;
      } else {
        const side = i % 2 ? 1 : -1;
        e.ox = side * (bx * 0.75 - Math.floor(i / 2) * 3); e.oy = Math.floor(i / 2) * 2.4 - 1;
        e.ax = 3; e.ay = 2; e.w = 0.9; e.ph = i;
        form.cx = 0;
      }
    }
  }

  private spawnKamikazes(count: number) {
    const form: Formation = { cx: 0, cy: 0 };
    for (let i = 0; i < count; i++) {
      const e = this.makeEnemy('kamikaze', rnd(-1, 1) * this.boundsX * 1.3, rnd(-6, 9), -500 - i * 30, form);
      e.vz = 95;
    }
  }

  private spawnHunter(elite = false) {
    const form: Formation = { cx: 0, cy: 2 };
    const e = this.makeEnemy('hunter', rnd(-10, 10), 14, -480, form);
    e.fire = 1.5;
    if (elite) this.makeElite(e);
  }

  // Elites: bigger, tougher, and carrying an upgrade core
  private makeElite(e: Enemy) {
    e.elite = true;
    e.hp = Math.round(e.hp * 1.7);
    e.radius *= 1.2;
    e.obj.scale.multiplyScalar(1.25);
  }

  private spawnRock(at?: THREE.Vector3, radius?: number, vel?: THREE.Vector3) {
    if (this.rocks.length > 44) return;
    const r = radius ?? (Math.random() < 0.25 ? rnd(3.4, 5.2) : rnd(1.5, 3.2));
    const geo = this.assets.rockGeos[(Math.random() * this.assets.rockGeos.length) | 0];
    const mesh = new THREE.Mesh(geo, this.assets.rockMat);
    mesh.scale.set(r * rnd(0.85, 1.15), r * rnd(0.85, 1.15), r);
    mesh.rotation.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
    if (at) mesh.position.copy(at);
    else {
      // Half of them are aimed at where the player is flying, so standing still is never safe
      const aimed = Math.random() < 0.5;
      const bx = this.boundsX;
      mesh.position.set(
        aimed ? clamp(this.player.pos.x + rnd(-5, 5), -bx, bx) : rnd(-bx * 1.2, bx * 1.2),
        aimed ? this.player.pos.y + rnd(-3, 3) : rnd(-BOUNDS_Y * 1.2, BOUNDS_Y * 1.2),
        -560
      );
    }
    this.scene.add(mesh);
    this.rocks.push({
      type: 'rock', mesh, pos: mesh.position, alive: true, radius: r, hp: Math.max(2, Math.round(r * 1.7)),
      vel: vel ? vel.clone() : new THREE.Vector3(rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(4, 26)),
      spin: new THREE.Vector3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)),
    });
  }

  private spawnCrystal() {
    const onField = new Set(this.crystals.map(c => c.skill));
    const pool = this.opts.skills.filter(s => !this.skills.includes(s) && !onField.has(s));
    if (!pool.length) return;
    const skill = pool[(Math.random() * pool.length) | 0];
    const obj = this.protoCrystal.clone();
    obj.position.set(rnd(-0.7, 0.7) * this.boundsX, rnd(-0.6, 0.7) * BOUNDS_Y, -520);
    let cached = this.labelCache.get(skill);
    if (!cached) { cached = makeLabelTexture(skill); this.labelCache.set(skill, cached); }
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: cached.tex, transparent: true, depthWrite: false, depthTest: false }));
    label.scale.set(1.5 * cached.aspect, 1.5, 1);
    label.position.y = -3.4;
    label.renderOrder = 15;
    obj.add(label);
    this.scene.add(obj);
    this.crystals.push({ type: 'crystal', obj, pos: obj.position, vel: new THREE.Vector3(), radius: 2.2, hp: 1, alive: true, skill, label });
  }

  private spawnMissile(target: Target | null, index: number) {
    const obj = this.protoMissile.clone();
    const side = index % 2 ? 1 : -1;
    obj.position.copy(this.player.pos).add(this.v1.set(side * 1.2, -0.5, 0));
    this.scene.add(obj);
    const lock = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.lockTex, color: hdr(6, 1.2, 0.3), depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
    lock.renderOrder = 19;
    lock.visible = false;
    this.scene.add(lock);
    this.missiles.push({
      obj, target, life: 3.6, lock,
      vel: new THREE.Vector3(side * (10 + index * 5), -7 + index * 2, -45),
    });
  }

  private spawnBoss(tier: number) {
    const model = buildBoss(this.assets);
    model.group.position.set(0, -4, -1500);
    model.group.rotation.x = 0.2;
    this.scene.add(model.group);
    const hp = 30 + tier * 12;
    const cores: Core[] = model.cores.map(c => ({
      type: 'core', mesh: c.mesh, pos: new THREE.Vector3(0, 0, -1500), vel: new THREE.Vector3(), radius: 4.4 * BOSS_SCALE, hp, alive: true,
    }));
    this.boss = {
      model, tier, state: 'warp', t: 0, cores, maxHp: hp * cores.length,
      attack: 'volley', attackT: 0, volleyT: 1.5, beamState: 'idle', beamT: 0, beamShots: 0,
      beamAim: new THREE.Vector3(), beamHit: false, boomT: 0, enraged: false, spiralT: 0, spiralA: 0,
    };
    this.flashFx = 0.5;
    this.trauma = Math.min(1, this.trauma + 0.5);
    gsfx.explosion(3);
  }

  // =========================================================================
  // Entities
  // =========================================================================
  private fireAtPlayer(from: THREE.Vector3, speed: number, spread: number) {
    const p = this.player;
    const lead = from.distanceTo(p.pos) / speed;
    this.v1.set(p.pos.x + p.vel.x * lead * 0.55 + rnd(-spread, spread), p.pos.y + p.vel.y * lead * 0.55 + rnd(-spread, spread), p.pos.z);
    this.v1.sub(from).normalize().multiplyScalar(speed);
    this.enemyBolts.spawn(from, this.v1, 6);
  }

  private updateEnemies(dt: number, scroll: number) {
    const p = this.player;
    const hostile = this.phase === 'playing' && p.alive;
    const boltSpeed = Math.min(120, 78 + this.wave * 3);
    const fireRate = Math.max(0.5, 1 - this.wave * 0.05) / this.diff.fire;

    for (const e of this.enemies) {
      e.t += dt;
      const prevX = e.pos.x, prevY = e.pos.y, prevZ = e.pos.z;

      if (e.kind === 'drone') {
        const z = e.pos.z;
        const vzTarget = z < -175 ? 175 : z < -42 ? 24 : 95;
        e.vz += (vzTarget - e.vz) * Math.min(1, dt * 2.6);
        e.pos.z += e.vz * dt;
        e.form.cx += (p.pos.x * 0.7 - e.form.cx) * 0.3 * dt / Math.max(1, this.enemies.length * 0.3);
        const leaving = z > -42;
        if (leaving) e.oy += 16 * dt;
        e.pos.x = e.form.cx + e.ox + Math.sin(e.t * e.w + e.ph) * e.ax;
        e.pos.y = e.form.cy + e.oy + Math.sin(e.t * e.w * 0.7 + e.ph * 1.3) * e.ay;
        if (leaving) e.obj.lookAt(this.v1.set(e.pos.x, e.pos.y + 0.3, e.pos.z + 10));
        else e.obj.lookAt(p.pos);
        e.obj.rotateZ(clamp(-(e.pos.x - prevX) / Math.max(dt, 0.001) * 0.05, -0.9, 0.9));
        e.fire -= dt;
        if (hostile && e.fire <= 0 && z > -200 && z < -40) {
          e.fire = rnd(1.5, 3.2) * fireRate;
          this.fireAtPlayer(e.pos, boltSpeed, 1.4);
          gsfx.enemyShot();
        }
      } else if (e.kind === 'mine') {
        this.updateMine(e, dt, scroll, hostile);
      } else if (e.kind === 'lancer') {
        this.updateLancer(e, dt, hostile);
      } else if (e.kind === 'kamikaze') {
        // Steers at the player, accelerating the whole way in
        e.vz = Math.min(135, e.vz + 16 * dt);
        this.v1.copy(p.pos).sub(e.pos);
        const ahead = e.pos.z < p.pos.z - 4;
        if (ahead && hostile) {
          this.v1.normalize().multiplyScalar(e.vz);
          e.vel.lerp(this.v1, Math.min(1, dt * 2.2));
        } else if (e.vel.lengthSq() < 1) e.vel.set(0, 0, e.vz);
        e.pos.addScaledVector(e.vel, dt);
        e.obj.lookAt(this.v2.copy(e.pos).add(e.vel));
        e.obj.rotateZ(e.t * 5);
        if (Math.random() < 0.6) this.particles.emit(e.pos.x, e.pos.y, e.pos.z, rnd(-1, 1), rnd(-1, 1), -e.vz * 0.2, [6, 2, 0.4], 1.1, 0.35, 1, 0.5, true);
      } else {
        // Hunter: hangs back, strafes and fires bursts
        const hold = e.t < 17;
        if (hold) {
          e.pos.z += (-(78 + Math.sin(e.t * 0.5) * 8) - e.pos.z) * Math.min(1, dt * 1.6);
          const tx = p.pos.x + Math.sin(e.t * 0.8 + e.ph) * 11;
          const ty = p.pos.y * 0.6 + 1.5 + Math.cos(e.t * 0.6) * 5;
          e.pos.x += (tx - e.pos.x) * Math.min(1, dt * 1.1);
          e.pos.y += (ty - e.pos.y) * Math.min(1, dt * 1.1);
        } else {
          e.pos.z += 110 * dt;
          e.pos.y += 22 * dt;
        }
        e.obj.lookAt(p.pos);
        if (e.ring) e.ring.rotation.z += dt * (e.burst > 0 ? 9 : 1.6);
        e.fire -= dt;
        if (hostile && hold && e.pos.z > -130 && e.fire <= 0) { e.fire = 2.7 * fireRate; e.burst = 3 + Math.min(3, Math.floor(this.wave / 3)); e.burstT = 0; }
        if (e.burst > 0) {
          e.burstT -= dt;
          if (e.burstT <= 0) {
            e.burstT = 0.13;
            e.burst--;
            if (hostile) { this.fireAtPlayer(e.pos, boltSpeed * 1.1, 0.6); gsfx.enemyShot(); }
          }
        }
      }

      if (e.kind !== 'kamikaze') e.vel.set((e.pos.x - prevX) / Math.max(dt, 0.001), (e.pos.y - prevY) / Math.max(dt, 0.001), (e.pos.z - prevZ) / Math.max(dt, 0.001));
      if (e.pos.z > 24 || e.pos.y > 60) e.alive = false;
    }
    this.sweep(this.enemies, e => { this.scene.remove(e.obj); this.removeEnemyExtras(e); });
  }

  private updateRocks(dt: number, scroll: number) {
    for (const r of this.rocks) {
      r.pos.addScaledVector(r.vel, dt);
      r.pos.z += scroll;
      r.mesh.rotation.x += r.spin.x * dt;
      r.mesh.rotation.y += r.spin.y * dt;
      if (r.pos.z > 30) r.alive = false;
    }
    this.sweep(this.rocks, r => this.scene.remove(r.mesh));
  }

  private updateCrystals(dt: number, scroll: number) {
    const p = this.player;
    for (const c of this.crystals) {
      c.pos.z += scroll * 0.8;
      c.vel.set(0, 0, this.speed * 0.8);
      const core = c.obj.children[0], shell = c.obj.children[1];
      core.rotation.y += dt * 1.6;
      shell.rotation.y -= dt * 0.9;
      shell.rotation.x += dt * 0.5;
      if (c.pos.z > -90 && p.alive) {
        // Pulled towards the ship once it is close
        const pull = Math.min(1, dt * 1.8);
        c.pos.x += (p.pos.x - c.pos.x) * pull;
        c.pos.y += (p.pos.y - c.pos.y) * pull;
      }
      if (p.alive && this.phase === 'playing' && c.pos.distanceTo(p.pos) < 3.6) this.collectCrystal(c);
      else if (c.pos.z > 14) c.alive = false;
    }
    this.sweep(this.crystals, c => { this.scene.remove(c.obj); c.label.material.dispose(); });
  }

  private collectCrystal(c: Crystal) {
    if (!c.alive) return;
    c.alive = false;
    if (!this.skills.includes(c.skill)) this.skills = [...this.skills, c.skill];
    const p = this.player;
    p.hull = Math.min(this.stats.maxHull, p.hull + this.stats.maxHull * 0.18);
    p.shield = this.stats.maxShield;
    p.missiles = this.stats.maxMissiles;
    this.addNova(15);
    this.explode(c.pos, 1, 'crystal');
    this.award(250, c.pos, `+250 ${c.skill} recovered`);
    gsfx.pickup();
    this.store.set({ skills: this.skills });
  }

  private updateMissiles(dt: number) {
    for (const m of this.missiles) {
      m.life -= dt;
      if (m.target && !m.target.alive) {
        // Retarget to the nearest enemy still alive
        let best: Target | null = null, bd = 1e9;
        for (const t of this.targets) {
          if (!t.alive || t.type === 'crystal' || t.type === 'rock' || t.pos.z > -5) continue;
          const d = t.pos.distanceToSquared(m.obj.position);
          if (d < bd) { bd = d; best = t; }
        }
        m.target = best;
      }
      const speed = Math.min(250, m.vel.length() + 260 * dt);
      if (m.target) {
        this.v1.copy(m.target.pos).sub(m.obj.position).normalize().multiplyScalar(speed);
        m.vel.lerp(this.v1, Math.min(1, dt * (3 + (3.6 - m.life) * 5)));
      } else {
        this.v1.set(0, 0, -speed);
        m.vel.lerp(this.v1, Math.min(1, dt * 3));
      }
      m.vel.setLength(speed);
      m.obj.position.addScaledVector(m.vel, dt);
      m.obj.lookAt(this.v2.copy(m.obj.position).add(m.vel));
      const mp = m.obj.position;
      this.particles.emit(mp.x, mp.y, mp.z, rnd(-1, 1), rnd(-1, 1), rnd(-1, 1), [7, 3.5, 1.2], 0.9, 0.3, 1, 0.6, true);
      this.particles.emit(mp.x, mp.y, mp.z, rnd(-1.5, 1.5), rnd(-1.5, 1.5), rnd(-1.5, 1.5), [0.5, 0.5, 0.62], 1.1, 0.9, 1, 2.2);

      const lock = m.lock;
      lock.visible = !!m.target;
      if (m.target) {
        lock.position.copy(m.target.pos);
        const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
        lock.scale.setScalar(lock.position.distanceTo(this.camera.position) * k * 0.11);
        lock.material.rotation = -this.time * 3;
        if (mp.distanceTo(m.target.pos) < m.target.radius + 1.6) {
          this.explode(mp, 1.6, 'fire');
          for (const t of this.targets) {
            if (!t.alive || t.type === 'crystal') continue;
            const d = t.pos.distanceTo(mp);
            if (t === m.target) this.damageTarget(t, 9, mp);
            else if (d < 10 + t.radius) this.damageTarget(t, 4, mp);
          }
          m.life = 0;
        }
      }
      if (m.life <= 0 && m.life > -1) { if (mp.z < -400 || !m.target) this.explode(mp, 0.8, 'fire'); m.life = -2; }
    }
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      if (m.life > 0) continue;
      this.scene.remove(m.obj);
      this.scene.remove(m.lock);
      m.lock.material.dispose();
      this.missiles.splice(i, 1);
    }
  }

  // =========================================================================
  // Loot
  // =========================================================================
  private spawnPickup(kind: PickupKind, at: THREE.Vector3) {
    let obj: THREE.Object3D;
    if (kind === 'shard') {
      const s = new THREE.Sprite(this.shardMat);
      s.scale.setScalar(rnd(0.9, 1.4));
      obj = s;
    } else {
      obj = this.pickupProtos[kind].clone();
    }
    obj.position.copy(at);
    this.scene.add(obj);
    const burst = kind === 'shard' ? 14 : 4;
    this.pickups.push({ kind, obj, pos: obj.position, vel: new THREE.Vector3(rnd(-burst, burst), rnd(-burst, burst), rnd(-burst, burst * 0.5)), t: 0, alive: true });
  }

  private dropLoot(at: THREE.Vector3, shards: number, powerChance: number) {
    for (let i = 0; i < shards; i++) this.spawnPickup('shard', at);
    if (Math.random() < powerChance) {
      const r = Math.random();
      const p = this.player;
      // Lean towards what the pilot needs right now
      const hurt = p.hull < this.stats.maxHull * 0.5;
      const kind: PickupKind = r < (hurt ? 0.5 : 0.3) ? 'repair' : r < 0.62 ? 'overdrive' : r < 0.88 ? 'missiles' : 'nova';
      this.spawnPickup(kind, at);
    }
  }

  private updatePickups(dt: number, scroll: number) {
    const p = this.player;
    const reach = 16 * this.stats.magnet;
    for (const pk of this.pickups) {
      pk.t += dt;
      const d = pk.pos.distanceTo(p.pos);
      const pulled = p.alive && this.phase === 'playing' && (d < reach || ((pk.kind === 'shard' || pk.kind === 'core') && pk.t > 0.6));
      if (pulled) {
        // Home in, faster the closer it gets
        this.v1.copy(p.pos).sub(pk.pos).normalize().multiplyScalar(Math.min(220, 30 + (reach * 6) / Math.max(1, d) + pk.t * 40));
        pk.vel.lerp(this.v1, Math.min(1, dt * 6));
      } else {
        pk.vel.multiplyScalar(Math.max(0, 1 - dt * 2));
        pk.pos.z += scroll * 0.6;
      }
      pk.pos.addScaledVector(pk.vel, dt);
      if (pk.kind !== 'shard') {
        const gem = pk.obj.children[0], halo = pk.obj.children[1];
        gem.rotation.y += dt * 2.5;
        halo.rotation.x = Math.PI / 2 + Math.sin(pk.t * 2) * 0.4;
        halo.rotation.z += dt * 1.5;
        pk.obj.scale.setScalar(1 + Math.sin(pk.t * 6) * 0.08);
      }
      if (p.alive && d < 2.8) this.collectPickup(pk);
      else if (pk.pos.z > 20 || pk.t > 14) pk.alive = false;
    }
    this.sweep(this.pickups, pk => this.scene.remove(pk.obj));
  }

  private collectPickup(pk: Pickup) {
    pk.alive = false;
    const p = this.player;
    switch (pk.kind) {
      case 'shard':
        this.score += Math.round(10 * this.diff.score);
        this.addNova(0.6);
        if (this.time - this.lastTick > 0.04) { gsfx.shard(); this.lastTick = this.time; }
        return;
      case 'repair':
        p.hull = Math.min(this.stats.maxHull, p.hull + this.stats.maxHull * 0.3);
        this.popup(p.pos, '+HULL REPAIRED', '#4ade80');
        break;
      case 'overdrive':
        this.overdrive = OVERDRIVE_TIME;
        this.callout('OVERDRIVE', '#fbbf24');
        break;
      case 'missiles':
        p.missiles = this.stats.maxMissiles;
        this.popup(p.pos, '+MISSILES', '#fb923c');
        break;
      case 'nova':
        this.addNova(40);
        this.popup(p.pos, '+NOVA CHARGE', '#a5b4fc');
        break;
      case 'core': {
        const def = rollUpgrade(this.levels, [], 'rare');
        if (def) this.grantUpgrade(def, 'UPGRADE CORE');
        else { this.score += Math.round(1000 * this.diff.score); this.popup(p.pos, '+1000 ALL SYSTEMS MAXED', '#e879f9'); }
        break;
      }
    }
    this.particles.burst(p.pos, 30, 12, CRYSTAL_FX, 0.6, 0.5, { drag: 2 });
    gsfx.powerup();
  }

  private addNova(amount: number) {
    const before = this.nova;
    this.nova = Math.min(100, this.nova + amount * this.stats.novaRate);
    if (before < 100 && this.nova >= 100) { gsfx.novaReady(); this.popup(this.player.pos, 'NOVA READY  [Q]', '#a5b4fc'); }
  }

  // =========================================================================
  // NOVA: expanding blast that wipes everything around the ship
  // =========================================================================
  private updateNova(dt: number) {
    if (this.novaT < 0) return;
    this.novaT += dt / 1.1;
    const t = Math.min(1, this.novaT);
    const r = (1 - Math.pow(1 - t, 3)) * 190;
    this.novaMesh.position.copy(this.player.pos);
    this.novaMesh.scale.setScalar(Math.max(0.1, r));
    this.novaMat.uniforms.uFade.value = (1 - t) * (1 - t);
    for (const tg of this.targets) {
      if (!tg.alive || this.novaHit.has(tg)) continue;
      if (tg.pos.distanceTo(this.player.pos) > r + tg.radius) continue;
      this.novaHit.add(tg);
      if (tg.type === 'core') this.damageTarget(tg, 12, tg.pos);
      else this.damageTarget(tg, 999, tg.pos);
    }
    if (t >= 1) { this.novaT = -1; this.novaMesh.visible = false; }
  }

  // =========================================================================
  // Wingmen
  // =========================================================================
  private syncWingmen() {
    while (this.wingmen.length > this.stats.wingmen) this.scene.remove(this.wingmen.pop()!.obj);
    while (this.wingmen.length < this.stats.wingmen) {
      const obj = this.protoWingman.clone();
      obj.position.copy(this.player.pos);
      this.scene.add(obj);
      this.wingmen.push({ obj, cd: 0.3 });
    }
  }

  private updateWingmen(dt: number) {
    const p = this.player;
    this.wingmen.forEach((w, i) => {
      const side = i === 0 ? -1 : 1;
      this.v1.set(p.pos.x + side * 5.2, p.pos.y + 0.6 + Math.sin(this.time * 2 + i) * 0.4, p.pos.z - 2.5);
      w.obj.position.lerp(this.v1, Math.min(1, dt * 8));
      w.obj.visible = p.alive;
      const ring = w.obj.children[1];
      ring.rotation.z += dt * 4;
      // Pick the nearest threat ahead and shoot at it
      let best: Target | null = null, bd = 1e9;
      for (const t of this.targets) {
        if (!t.alive || t.type === 'crystal' || t.pos.z > -12 || t.pos.z < -230) continue;
        const d = t.pos.distanceToSquared(w.obj.position);
        if (d < bd) { bd = d; best = t; }
      }
      if (best) w.obj.lookAt(best.pos); else w.obj.lookAt(this.v2.set(w.obj.position.x, w.obj.position.y, -100));
      w.cd -= dt;
      if (best && w.cd <= 0 && this.phase === 'playing' && p.alive) {
        w.cd = 0.32 / (this.overdrive > 0 ? 1.5 : 1);
        const lead = Math.sqrt(bd) / BOLT_SPEED;
        this.v2.copy(best.pos).addScaledVector(best.vel, lead).sub(w.obj.position).normalize().multiplyScalar(BOLT_SPEED);
        this.playerBolts.spawn(w.obj.position, this.v2, 1.2, this.stats.damage * 0.7, 0);
      }
    });
  }

  // =========================================================================
  // Juice: kill streaks, callouts, gamepad
  // =========================================================================
  private callout(text: string, color: string) {
    const el = document.createElement('div');
    el.textContent = text;
    el.style.cssText = `position:absolute;left:50%;top:36%;pointer-events:none;font:800 ${text.length > 12 ? 30 : 42}px 'Inter',sans-serif;` +
      `letter-spacing:0.18em;color:${color};text-shadow:0 0 24px ${color},0 0 60px ${color};white-space:nowrap;transform:translate(-50%,-50%)`;
    this.opts.popupLayer.appendChild(el);
    el.animate(
      [
        { opacity: 0, transform: 'translate(-50%,-50%) scale(1.8)', letterSpacing: '0.5em' },
        { opacity: 1, transform: 'translate(-50%,-50%) scale(1)', letterSpacing: '0.18em', offset: 0.18 },
        { opacity: 1, transform: 'translate(-50%,-50%) scale(1.02)', offset: 0.7 },
        { opacity: 0, transform: 'translate(-50%,-70%) scale(0.96)' },
      ],
      { duration: 1300, easing: 'cubic-bezier(.2,.8,.3,1)' }
    ).onfinish = () => el.remove();
  }

  private onKill(t: Target) {
    const charge = t.type === 'core' ? 20 : t.type === 'rock' ? 1.5 : (t as Enemy).kind === 'hunter' || (t as Enemy).kind === 'lancer' ? 9 : 4;
    this.addNova(charge);
    if (t.type === 'rock') return;
    // A chain keeps going while kills land within 1.2s of each other
    this.streak = this.time - this.lastKillT < 1.2 ? this.streak + 1 : 1;
    this.lastKillT = this.time;
    const n = this.streak;
    const calls: Record<number, [string, number]> = { 3: ['TRIPLE KILL', 150], 6: ['MULTI KILL', 400], 10: ['RAMPAGE', 800], 16: ['ANNIHILATION', 1500] };
    if (calls[n]) {
      const [text, bonus] = calls[n];
      this.score += Math.round(bonus * this.diff.score);
      this.callout(`${text}  +${bonus}`, n >= 8 ? '#f472b6' : '#67e8f9');
      gsfx.streak();
    }
  }

  private pollGamepad(dt: number) {
    const pads = navigator.getGamepads?.();
    const pad = pads ? [...pads].find(Boolean) : null;
    if (!pad) { this.padFire = this.padBoost = false; return; }
    if (!this.store.get().pad) this.store.set({ pad: true });
    const b = pad.buttons.map(x => x.pressed || x.value > 0.4);
    const down = (i: number) => b[i] && !this.padPrev[i];
    const dz = (v: number) => (Math.abs(v) < 0.15 ? 0 : v);
    const ax = dz(pad.axes[0] ?? 0), ay = dz(pad.axes[1] ?? 0);
    const aim = this.input.aim;
    if (this.phase === 'playing') {
      if (ax || ay) aim.set(clamp(aim.x + ax * 2.6 * dt, -1, 1), clamp(aim.y - ay * 2.6 * dt, -1, 1));
      this.padFire = !!(b[7] || b[2]);
      this.padBoost = !!(b[5] || b[6]);
      if (down(0)) this.roll(ax < -0.3 ? -1 : ax > 0.3 ? 1 : 0);
      if (down(1) || down(4)) this.fireMissiles();
      if (down(3)) this.fireNova();
      if (down(9)) this.togglePause();
    } else {
      this.padFire = this.padBoost = false;
      if (this.phase === 'paused' && (down(9) || down(0))) this.togglePause();
      if ((this.phase === 'title' || this.phase === 'over') && (down(0) || down(9)) && !this.store.get().arriving) this.start();
    }
    this.padPrev = b;
  }

  // =========================================================================
  // Mines and Lancers
  // =========================================================================
  private spawnMineField(count: number) {
    const cx = rnd(-0.5, 0.5) * this.boundsX, cy = rnd(-3, 3);
    for (let i = 0; i < count; i++) {
      const e = this.makeEnemy('mine', cx + rnd(-1, 1) * this.boundsX * 0.8, cy + rnd(-5, 5), -540 - i * rnd(8, 30), { cx: 0, cy: 0 });
      e.ph = rnd(0, 6);
    }
  }

  private spawnLancer(elite = false) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const e = this.makeEnemy('lancer', side * this.boundsX * 1.6, rnd(-4, 6), -520, { cx: 0, cy: 0 });
    if (elite) this.makeElite(e);
    e.side = side;
    e.shots = 0;
    e.fire = 1.2;
    const telMat = (this.beamTelegraph.material as THREE.MeshBasicMaterial).clone();
    const coreMat = (this.beamCore.material as THREE.MeshBasicMaterial).clone();
    telMat.color.setRGB(1.5, 0.3, 2.6);
    coreMat.color.setRGB(2.2, 1.3, 3.4);
    const tel = new THREE.Mesh(this.beamTelegraph.geometry, telMat);
    const core = new THREE.Mesh(this.beamTelegraph.geometry, coreMat);
    tel.visible = core.visible = false;
    tel.frustumCulled = core.frustumCulled = false;
    this.scene.add(tel, core);
    e.beam = { tel, core, state: 'idle', t: 0, aim: new THREE.Vector3(), hit: false };
  }

  private removeEnemyExtras(e: Enemy) {
    if (!e.beam) return;
    this.scene.remove(e.beam.tel, e.beam.core);
    (e.beam.tel.material as THREE.Material).dispose();
    (e.beam.core.material as THREE.Material).dispose();
    e.beam = undefined;
  }

  // Mines blow up with an area blast that also sets off their neighbours
  private detonateMine(e: Enemy, byPlayer: boolean) {
    e.alive = false;
    this.explode(e.pos, 2.2, 'fire');
    this.shockwaves.spawn(e.pos, 22, [5, 1.2, 0.5], 0.5, this.camera.position);
    if (byPlayer) this.award(120, e.pos);
    const p = this.player;
    if (p.alive && e.pos.distanceTo(p.pos) < 9) this.damagePlayer(28, e.pos);
    for (const t of this.targets) {
      if (t === e || !t.alive || t.type === 'crystal' || t.type === 'core') continue;
      if (t.pos.distanceTo(e.pos) < 13 + t.radius) this.damageTarget(t, 8, e.pos);
    }
  }

  private updateMine(e: Enemy, dt: number, scroll: number, hostile: boolean) {
    const p = this.player;
    e.pos.z += scroll * 0.95;
    e.pos.x += Math.sign(p.pos.x - e.pos.x) * Math.min(Math.abs(p.pos.x - e.pos.x), 2.2 * dt);
    e.pos.y += Math.sign(p.pos.y - e.pos.y) * Math.min(Math.abs(p.pos.y - e.pos.y), 1.6 * dt);
    e.obj.rotation.x += dt * 0.7;
    e.obj.rotation.y += dt * 0.9;
    const armed = e.armT !== undefined;
    const blink = armed ? Math.sin(this.time * 40) > 0 : Math.sin(this.time * 4 + e.ph) > 0.6;
    e.obj.children.forEach(c => {
      if (c.name === 'light') c.visible = blink;
      if (c.name === 'glow') c.scale.setScalar(blink ? (armed ? 9 : 6) : 3);
    });
    if (hostile && !armed && e.pos.distanceTo(p.pos) < 8.5) { e.armT = 0.45; gsfx.mineArm(); }
    if (armed) { e.armT! -= dt; if (e.armT! <= 0) this.detonateMine(e, false); }
  }

  private updateLancer(e: Enemy, dt: number, hostile: boolean) {
    const p = this.player;
    const bm = e.beam!;
    const leaving = (e.shots ?? 0) >= 3 && bm.state === 'idle';
    if (leaving) {
      e.pos.z += 90 * dt;
      e.pos.y += 18 * dt;
      e.obj.lookAt(this.v1.set(e.pos.x, e.pos.y + 4, e.pos.z + 20));
    } else {
      e.pos.z += (-105 - e.pos.z) * Math.min(1, dt * 1.4);
      e.pos.x += (e.side! * this.boundsX * 0.95 - e.pos.x) * Math.min(1, dt * 1.2);
      e.pos.y += Math.sin(e.t * 0.7) * 2 * dt;
      e.obj.lookAt(bm.state === 'idle' ? p.pos : bm.aim);
    }
    const tip = this.v3.set(0, 0, 6.9);
    e.obj.localToWorld(tip);
    const reach = tip.distanceTo(bm.aim) + 6;
    const place = (m: THREE.Mesh, radius: number) => {
      m.position.copy(tip);
      m.lookAt(bm.aim);
      m.scale.set(radius, radius, reach);
      m.visible = true;
    };
    bm.t -= dt;
    e.fire -= dt;
    if (bm.state === 'idle') {
      bm.tel.visible = bm.core.visible = false;
      if (hostile && !leaving && e.fire <= 0 && e.pos.z > -130) { bm.state = 'track'; bm.t = 1.1; bm.aim.copy(p.pos); gsfx.lancerCharge(); }
    } else if (bm.state === 'track') {
      bm.aim.lerp(p.pos, Math.min(1, dt * 4));
      place(bm.tel, 0.08);
      (bm.tel.material as THREE.MeshBasicMaterial).opacity = 0.4 + 0.4 * Math.sin(this.time * 34);
      if (bm.t <= 0) { bm.state = 'lock'; bm.t = 0.38; }
    } else if (bm.state === 'lock') {
      place(bm.tel, 0.16);
      (bm.tel.material as THREE.MeshBasicMaterial).opacity = 1;
      if (bm.t <= 0) { bm.state = 'fire'; bm.t = 0.32; bm.hit = false; gsfx.lancerFire(); }
    } else {
      const f = Math.max(0, bm.t / 0.32);
      place(bm.core, 0.55 * f + 0.08);
      place(bm.tel, 1.0 * f);
      (bm.tel.material as THREE.MeshBasicMaterial).opacity = 0.5;
      this.v1.copy(bm.aim).sub(tip).normalize();
      this.v2.copy(p.pos).sub(tip);
      const along = this.v2.dot(this.v1);
      const off = this.v2.addScaledVector(this.v1, -along).length();
      if (hostile && !bm.hit && along > 0 && off < 1.8) { bm.hit = true; this.damagePlayer(22, tip); }
      if (bm.t <= 0) { bm.state = 'idle'; e.shots = (e.shots ?? 0) + 1; e.fire = 2.6 / this.diff.fire; }
    }
  }

  private sweep<T extends { alive: boolean }>(list: T[], onRemove: (item: T) => void) {
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].alive) continue;
      onRemove(list[i]);
      list.splice(i, 1);
    }
  }

  // =========================================================================
  // Boss
  // =========================================================================
  private updateBoss(dt: number) {
    const b = this.boss;
    if (!b) return;
    const g = b.model.group;
    const p = this.player;
    b.t += dt;

    if (b.state === 'warp') {
      // Drops out of warp: streaks in, then slams to a halt
      const k = Math.min(1, b.t / 1.1);
      const e = 1 - Math.pow(1 - k, 4);
      g.position.z = -1500 + (1500 + BOSS_Z) * e;
      g.scale.set(BOSS_SCALE, BOSS_SCALE, BOSS_SCALE * (1 + (1 - e) * 7));
      if (k >= 1) {
        b.state = 'fight';
        b.t = 0;
        b.attackT = 0;
        this.trauma = Math.min(1, this.trauma + 0.7);
        this.flashFx = 0.35;
        this.shockwaves.spawn(this.v1.set(0, g.position.y, g.position.z + 60), 160, [3, 2, 8], 1.1, this.camera.position);
        this.banner('DREADNOUGHT', 'Destroy the four reactor cores', 'warn', 3);
      }
    } else if (b.state === 'fight') {
      g.position.x = Math.sin(b.t * 0.3) * 9;
      g.position.y = -4 + Math.sin(b.t * 0.23) * 3;
      g.rotation.z = Math.sin(b.t * 0.2) * 0.05;
      g.scale.setScalar(BOSS_SCALE);
    }
    g.updateMatrixWorld(true);
    for (const c of b.cores) {
      c.mesh.getWorldPosition(c.pos);
      if (c.alive) {
        c.mesh.children[1].rotation.z += dt * 1.5;
        c.mesh.children[2].rotation.y += dt * 1.1;
      }
    }
    const pulse = 1 + Math.sin(this.time * 4) * 0.08;
    b.model.reactor.scale.setScalar(pulse);

    if (b.state === 'fight' && this.phase === 'playing' && p.alive) {
      const alive = b.cores.filter(c => c.alive);
      b.attackT += dt;
      const emitter = g.localToWorld(this.bossEmitter.copy(b.model.emitter));

      if (b.attack === 'volley') {
        b.volleyT -= dt;
        if (b.volleyT <= 0 && alive.length) {
          b.volleyT = Math.max(0.3, 0.62 - b.tier * 0.06);
          const c = alive[(Math.random() * alive.length) | 0];
          this.fireAtPlayer(c.pos, 95 + b.tier * 6, 1.2);
          if (b.tier > 1 || alive.length < 3) this.fireAtPlayer(c.pos, 88, 4);
          gsfx.enemyShot();
        }
        if (b.attackT > 6.5) { b.attack = 'beam'; b.attackT = 0; b.beamShots = b.enraged ? 4 : 3; b.beamState = 'idle'; b.beamT = 0.4; }
      } else if (b.attack === 'beam') {
        b.beamT -= dt;
        const tel = this.beamTelegraph, core = this.beamCore;
        const place = (m: THREE.Mesh, radius: number) => {
          m.position.copy(emitter);
          m.lookAt(b.beamAim);
          m.scale.set(radius, radius, 420);
          m.visible = true;
        };
        if (b.beamState === 'idle' && b.beamT <= 0) {
          if (b.beamShots <= 0) { b.attack = b.enraged ? 'spiral' : 'swarm'; b.attackT = 0; b.spiralT = 0; tel.visible = core.visible = false; }
          else { b.beamState = 'track'; b.beamT = 1.0; b.beamShots--; gsfx.charge(); }
        } else if (b.beamState === 'track') {
          b.beamAim.lerp(p.pos, Math.min(1, dt * 5));
          place(tel, 0.1);
          (tel.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.4 * Math.sin(this.time * 30);
          if (b.beamT <= 0) { b.beamState = 'lock'; b.beamT = 0.42; }
        } else if (b.beamState === 'lock') {
          place(tel, 0.22);
          (tel.material as THREE.MeshBasicMaterial).opacity = 1;
          if (b.beamT <= 0) {
            b.beamState = 'fire'; b.beamT = 0.5; b.beamHit = false;
            this.trauma = Math.min(1, this.trauma + 0.5);
            this.flashFx = 0.25;
            gsfx.beam();
          }
        } else if (b.beamState === 'fire') {
          const f = b.beamT / 0.5;
          place(core, 2.0 * Math.sin(Math.min(1, f * 1.4) * Math.PI * 0.5) + 0.2);
          place(tel, 3.2 * f);
          (tel.material as THREE.MeshBasicMaterial).opacity = 0.5;
          // Distance from the ship to the beam axis
          this.v1.copy(b.beamAim).sub(emitter).normalize();
          this.v2.copy(p.pos).sub(emitter);
          const along = this.v2.dot(this.v1);
          const off = this.v2.addScaledVector(this.v1, -along).length();
          if (!b.beamHit && off < 2.5) { b.beamHit = true; this.damagePlayer(34, emitter); }
          for (let i = 0; i < 4; i++) {
            const d = rnd(0, 170);
            this.particles.emit(emitter.x + this.v1.x * d, emitter.y + this.v1.y * d, emitter.z + this.v1.z * d, rnd(-9, 9), rnd(-9, 9), rnd(-9, 9), [9, 3, 8], 1.1, 0.4, 1.5);
          }
          if (b.beamT <= 0) { b.beamState = 'idle'; b.beamT = 0.35; tel.visible = core.visible = false; }
        }
      } else if (b.attack === 'spiral') {
        // Rotating arms of plasma: weave through the gaps
        b.spiralT -= dt;
        if (b.spiralT <= 0) {
          b.spiralT = 0.11;
          b.spiralA += 0.42;
          const arms = 5;
          this.v1.copy(p.pos).sub(emitter).normalize();
          const right = this.v2.crossVectors(this.v1, this.UP).normalize();
          const up = this.v3.crossVectors(right, this.v1).normalize();
          for (let k = 0; k < arms; k++) {
            const a = b.spiralA + (k / arms) * Math.PI * 2;
            const vel = new THREE.Vector3().copy(this.v1).multiplyScalar(62)
              .addScaledVector(right, Math.cos(a) * 15).addScaledVector(up, Math.sin(a) * 9);
            this.enemyBolts.spawn(emitter, vel, 6);
          }
          gsfx.enemyShot();
        }
        if (b.attackT > 4.2) { b.attack = 'swarm'; b.attackT = 0; }
      } else {
        if (b.attackT > 0.4 && b.attackT - dt <= 0.4) {
          const n = 2 + Math.min(3, b.tier);
          for (let i = 0; i < n; i++) {
            const e = this.makeEnemy('kamikaze', g.position.x + rnd(-30, 30), g.position.y + rnd(0, 12), g.position.z + 40, { cx: 0, cy: 0 });
            e.vz = 70;
          }
        }
        if (b.attackT > 3.2) { b.attack = 'volley'; b.attackT = 0; b.volleyT = 0.6; }
      }

      const hpLeft = b.cores.reduce((s, c) => s + Math.max(0, c.hp), 0) / b.maxHp;
      if (!b.enraged && hpLeft < 0.5 && alive.length) {
        b.enraged = true;
        (b.model.reactor.material as THREE.MeshBasicMaterial).color.setRGB(10, 1.2, 0.6);
        this.banner('DREADNOUGHT ENRAGED', 'Plasma spirals incoming. Weave through the gaps', 'warn', 2.8);
        gsfx.warning();
        this.trauma = Math.min(1, this.trauma + 0.5);
        this.shockwaves.spawn(emitter, 90, [8, 1.5, 1], 0.8, this.camera.position);
      }

      if (!alive.length) {
        b.state = 'dying';
        b.t = 0;
        b.boomT = 0;
        this.beamTelegraph.visible = this.beamCore.visible = false;
        this.enemyBolts.clear();
        this.slowmo = 0.5;
        this.slowScale = 0.35;
      }
    } else if (b.state === 'dying') {
      b.boomT -= dt;
      g.rotation.z += dt * 0.05;
      g.position.y -= dt * 2.5;
      if (b.boomT <= 0) {
        b.boomT = 0.11;
        this.v1.set(rnd(-50, 50), rnd(-4, 10), rnd(-45, 60));
        g.localToWorld(this.v1);
        this.explode(this.v1, rnd(1.6, 3.4), Math.random() < 0.3 ? 'plasma' : 'fire');
      }
      if (b.t > 2.6) {
        const c = g.position;
        this.explode(c, 5, 'plasma');
        this.flashes.spawn(c, 320, [12, 9, 14], 0.9);
        this.shockwaves.spawn(c, 260, [6, 3, 12], 1.4, this.camera.position);
        this.particles.burst(c, this.low ? 160 : 420, 90, FIRE, 5, 2.2, { drag: 0.9, grow: 1.2, fire: true });
        this.metalDebris.burst(c, 90, 80, 2.4, [1, 1, 1]);
        this.flashFx = 1.4;
        this.trauma = 1;
        this.slowmo = 0.9;
        this.slowScale = 0.25;
        gsfx.explosion(5);
        this.score += 5000 * b.tier;
        this.popup(c, `+${(5000 * b.tier).toLocaleString()} DREADNOUGHT DESTROYED`, '#facc15');
        this.kills++;
        for (let i = 0; i < 2; i++) this.spawnPickup('core', c);
        this.scene.remove(g);
        g.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
        this.boss = null;
        // The boss sector's remaining reinforcements were only ever for the fight
        this.events = [];
      }
    }
  }

  // =========================================================================
  // Collisions
  // =========================================================================
  private collectTargets() {
    const t = this.targets;
    t.length = 0;
    for (const e of this.enemies) t.push(e);
    for (const r of this.rocks) t.push(r);
    for (const c of this.crystals) t.push(c);
    if (this.boss && this.boss.state === 'fight') for (const c of this.boss.cores) if (c.alive) t.push(c);
  }

  private damageTarget(t: Target, amount: number, at: THREE.Vector3) {
    if (!t.alive) return;
    if (t.type === 'crystal') { this.collectCrystal(t as Crystal); return; }
    t.hp -= amount;
    if (t.hp > 0) return;
    t.alive = false;
    this.kills++;
    this.onKill(t);
    if (t.type === 'enemy') {
      const e = t as Enemy;
      if (e.kind === 'mine') { this.detonateMine(e, true); this.dropLoot(e.pos, 2, 0.04); return; }
      const big = e.kind === 'hunter' || e.kind === 'lancer';
      this.explode(e.pos, big ? 2.4 : 1.25, 'fire', this.v2.copy(e.vel).multiplyScalar(0.3));
      this.award({ hunter: 500, lancer: 400, kamikaze: 150, drone: 100, mine: 120 }[e.kind], e.pos);
      this.dropLoot(e.pos, big ? 12 : 3, big ? 0.45 : 0.07);
      if (e.elite || (e.kind === 'hunter' && Math.random() < 0.12)) this.spawnPickup('core', e.pos);
      if (big) { this.slowmo = 0.12; this.slowScale = 0.3; }
    } else if (t.type === 'rock') {
      const r = t as Rock;
      this.explode(r.pos, Math.max(0.8, r.radius * 0.45), 'rock', r.vel);
      this.award(r.radius > 3.3 ? 60 : 25, r.pos);
      const rich = this.routeKind === 'storm' ? 3 : 1;
      this.dropLoot(r.pos, (r.radius > 3.3 ? 3 : 1) * rich, r.radius > 3.3 ? 0.06 : 0.015);
      if (r.radius > 3.3) {
        // Big rocks break apart
        for (let i = 0; i < 2; i++) {
          const side = i ? 1 : -1;
          this.spawnRock(
            this.v1.copy(r.pos).add(this.v3.set(side * r.radius * 0.5, rnd(-1, 1), 0)),
            r.radius * 0.55,
            this.v3.set(r.vel.x + side * rnd(5, 10), r.vel.y + rnd(-6, 6), r.vel.z)
          );
        }
      }
    } else {
      const c = t as Core;
      c.mesh.visible = false;
      this.explode(c.pos, 3.2, 'fire');
      this.explode(c.pos, 2, 'plasma');
      this.award(1000, c.pos, '+1000 CORE DESTROYED');
      this.dropLoot(c.pos, 16, 1);
      this.slowmo = 0.18;
      this.slowScale = 0.25;
      this.flashFx = 0.3;
    }
    void at;
  }

  private collide() {
    const p = this.player;
    const pb = this.playerBolts;
    const targets = this.targets;
    const boss = this.boss;

    // Player bolts: swept against every target so fast shots never tunnel through
    for (let i = 0; i < pb.max; i++) {
      if (pb.life[i] <= 0) continue;
      const k = i * 3;
      const ax = pb.prev[k], ay = pb.prev[k + 1], az = pb.prev[k + 2];
      const bx = pb.pos[k], by = pb.pos[k + 1], bz = pb.pos[k + 2];
      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const len2 = dx * dx + dy * dy + dz * dz || 1;
      let hit: Target | null = null;
      for (const t of targets) {
        if (!t.alive || t === pb.lastHit[i]) continue;
        const r = t.radius + 0.45;
        if (t.pos.z < Math.min(az, bz) - r || t.pos.z > Math.max(az, bz) + r) continue;
        const u = clamp(((t.pos.x - ax) * dx + (t.pos.y - ay) * dy + (t.pos.z - az) * dz) / len2, 0, 1);
        const cx = ax + dx * u - t.pos.x, cy = ay + dy * u - t.pos.y, cz = az + dz * u - t.pos.z;
        if (cx * cx + cy * cy + cz * cz < r * r) { hit = t; break; }
      }
      if (hit) {
        if (pb.pierce[i] > 0) { pb.pierce[i]--; pb.lastHit[i] = hit; } else pb.kill(i);
        this.hits++;
        this.hitMarker = 1;
        if (hit.type !== 'crystal' && this.time - this.lastTick > 0.05) { gsfx.hitTick(); this.lastTick = this.time; }
        this.v1.set(bx, by, bz);
        this.spark(this.v1);
        this.damageTarget(hit, pb.dmg[i], this.v1);
        continue;
      }
      // Armour plating soaks up shots that miss the cores
      if (boss && boss.state === 'fight') {
        this.v1.set(bx, by, bz);
        boss.model.group.worldToLocal(this.v1);
        for (const box of boss.model.boxes) {
          if (box.containsPoint(this.v1)) {
            pb.kill(i);
            this.spark(this.v2.set(bx, by, bz), true);
            break;
          }
        }
      }
    }

    if (!p.alive) return;

    // Enemy fire
    const eb = this.enemyBolts;
    for (let i = 0; i < eb.max; i++) {
      if (eb.life[i] <= 0) continue;
      const k = i * 3;
      const dx = eb.pos[k] - p.pos.x, dy = eb.pos[k + 1] - p.pos.y, dz = eb.pos[k + 2] - p.pos.z;
      if (dz > 14) { eb.kill(i); continue; }
      // Swept along z, since bolts cover several units per frame
      const pz = eb.prev[k + 2] - p.pos.z;
      if (dx * dx + dy * dy < 1.9 && ((dz > -1.6 && dz < 1.6) || (pz < 0 && dz > 0))) {
        eb.kill(i);
        this.v1.set(eb.prev[k], eb.prev[k + 1], eb.prev[k + 2]);
        if (p.rollT >= 0) { this.spark(this.v1, true); this.shieldMat.uniforms.uHit.value = 1; }
        else this.damagePlayer(13, this.v1);
      }
    }

    // Ramming
    for (const t of targets) {
      if (!t.alive || t.type === 'crystal' || t.type === 'core') continue;
      const reach = t.radius * 0.85 + 1.0;
      if (Math.abs(t.pos.z - p.pos.z) > reach || t.pos.distanceToSquared(p.pos) > reach * reach) continue;
      if (t.type === 'rock') {
        this.damagePlayer(16 + t.radius * 5, t.pos);
        t.hp = 0;
        this.damageTarget(t, 99, t.pos);
      } else {
        const e = t as Enemy;
        this.damagePlayer(e.kind === 'kamikaze' ? 30 : 22, t.pos);
        this.damageTarget(t, 99, t.pos);
      }
    }
  }
}
