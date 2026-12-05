import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import { EffectComposer, Bloom } from '@react-three/postprocessing';
import * as THREE from 'three';
import { useGame, ALL_SKILLS } from './GameContext';
import { sfx } from '../../utils/sound';

// ------------------------------------
// TUNING
// ------------------------------------
const MAX_ROCKS = 96;
const MAX_PARTICLES = 2000;
const MAX_RINGS = 10;
const MAX_LASERS = 6;
const SPAWN_Z = -70;
const DAMAGE_Z = -4; // a rock that gets this close hits the ship
const ROCK_RADIUS = [0, 0.9, 1.5, 2.4]; // by tier: 1 = small, 2 = medium, 3 = big
const ROCK_POINTS = [0, 100, 50, 20];
const CRYSTAL_RADIUS = 1.1;
const CRYSTAL_POINTS = 250;
const COMBO_WINDOW = 1.6; // seconds between kills to keep a combo alive

const isMobile = () => typeof window !== 'undefined' && (window.innerWidth < 768 || matchMedia('(pointer: coarse)').matches);
const prefersReducedMotion = () => typeof window !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const waveRockCount = (wave: number) => (isMobile() ? 3 + wave : 4 + wave * 2);
const waveSpeed = (wave: number) => Math.min(26, 9 + wave * 1.6);
const waveInterval = (wave: number) => Math.max(0.45, 2.2 - wave * 0.15);
const comboMultiplier = (combo: number) => Math.min(5, 1 + Math.floor(combo / 4));

// Reticle cursor (inline SVG so there are no extra assets)
const RETICLE = `url("data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'><circle cx='16' cy='16' r='10' fill='none' stroke='#22d3ee' stroke-width='1.5'/><circle cx='16' cy='16' r='1.5' fill='#22d3ee'/><path d='M16 1v7M16 24v7M1 16h7M24 16h7' stroke='#a855f7' stroke-width='1.5'/></svg>`
)}") 16 16, crosshair`;

// Lumpy rock geometry — same idea as the ambient asteroid, a bit more irregular
function useGameRockGeometry() {
  return useMemo(() => {
    const geometry = new THREE.DodecahedronGeometry(1, 1);
    const pos = geometry.attributes.position;
    const v = new THREE.Vector3();
    // Distort per unique vertex position so the faces stay closed
    const offsets = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const key = `${v.x.toFixed(3)},${v.y.toFixed(3)},${v.z.toFixed(3)}`;
      if (!offsets.has(key)) offsets.set(key, 1 + (Math.random() - 0.5) * 0.35);
      v.normalize().multiplyScalar(offsets.get(key)!);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geometry.computeVertexNormals();
    return geometry;
  }, []);
}

// Soft round sprite for particles
function useGlowTexture() {
  return useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 64;
    const c = canvas.getContext('2d')!;
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.6)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(canvas);
  }, []);
}

// "+100" style score popups, done imperatively in the DOM so they never re-render React
function popup(x: number, y: number, text: string, color: string) {
  const el = document.createElement('div');
  el.textContent = text;
  el.style.cssText = `position:fixed;left:${x}px;top:${y}px;transform:translate(-50%,-50%);pointer-events:none;z-index:40;` +
    `font:700 ${text.length > 6 ? 14 : 18}px 'Fira Code',monospace;color:${color};text-shadow:0 0 12px ${color};white-space:nowrap`;
  document.body.appendChild(el);
  el.animate(
    [
      { opacity: 1, transform: 'translate(-50%,-50%) scale(0.6)' },
      { opacity: 1, transform: 'translate(-50%,-120%) scale(1.15)', offset: 0.25 },
      { opacity: 0, transform: 'translate(-50%,-260%) scale(1)' },
    ],
    { duration: 900, easing: 'cubic-bezier(.2,.8,.3,1)' }
  ).onfinish = () => el.remove();
}

type Crystal = { id: number; skill: string };
type CrystalData = { skill: string; pos: THREE.Vector3; vel: THREE.Vector3; spin: number; gone: boolean };

const GameScene = () => {
  const game = useGame();
  const gameRef = useRef(game);
  gameRef.current = game;

  const { camera, gl, size } = useThree();
  const rockGeometry = useGameRockGeometry();
  const glowTexture = useGlowTexture();

  // ---------- Rocks (one InstancedMesh, pooled) ----------
  const rocksRef = useRef<THREE.InstancedMesh>(null);
  const rocks = useMemo(() => ({
    active: new Uint8Array(MAX_ROCKS),
    tier: new Uint8Array(MAX_ROCKS),
    pos: new Float32Array(MAX_ROCKS * 3),
    vel: new Float32Array(MAX_ROCKS * 3),
    rot: new Float32Array(MAX_ROCKS * 3),
    spin: new Float32Array(MAX_ROCKS * 3),
    shape: new Float32Array(MAX_ROCKS * 3),
  }), []);

  // ---------- Particles ----------
  const particlesRef = useRef<THREE.Points>(null);
  const particles = useMemo(() => {
    const positions = new Float32Array(MAX_PARTICLES * 3).fill(9999);
    return {
      positions,
      colors: new Float32Array(MAX_PARTICLES * 3),
      vel: new Float32Array(MAX_PARTICLES * 3),
      base: new Float32Array(MAX_PARTICLES * 3),
      life: new Float32Array(MAX_PARTICLES),
      maxLife: new Float32Array(MAX_PARTICLES).fill(1),
      cursor: 0,
    };
  }, []);

  // ---------- Shockwave rings & laser beams ----------
  const ringRefs = useRef<(THREE.Mesh | null)[]>([]);
  const ringAge = useRef(new Float32Array(MAX_RINGS).fill(-1));
  const ringSize = useRef(new Float32Array(MAX_RINGS));
  const ringCursor = useRef(0);
  const laserRefs = useRef<(THREE.Mesh | null)[]>([]);
  const laserAge = useRef(new Float32Array(MAX_LASERS).fill(-1));
  const laserCursor = useRef(0);
  const flashLight = useRef<THREE.PointLight>(null);

  // ---------- Skill crystals (few, so plain React components) ----------
  const [crystals, setCrystals] = useState<Crystal[]>([]);
  const crystalData = useRef(new Map<number, CrystalData>());
  const crystalMeshes = useRef(new Map<number, THREE.Group>());
  const crystalId = useRef(0);

  // ---------- Game loop state ----------
  const engine = useRef({
    phase: 'intermission' as 'intermission' | 'active',
    timer: 1.6,
    wave: 0,
    toSpawn: 0,
    spawnTimer: 0,
    crystalsLeft: 0,
    crystalTimer: 0,
    combo: 0,
    lastKill: -10,
    trauma: 0,
    flash: 0,
    gun: 0,
    time: 0,
  });

  const reducedMotion = useMemo(prefersReducedMotion, []);
  const tmp = useMemo(() => ({
    obj: new THREE.Object3D(),
    v: new THREE.Vector3(),
    v2: new THREE.Vector3(),
    color: new THREE.Color(),
    up: new THREE.Vector3(0, 1, 0),
    ray: new THREE.Raycaster(),
    ndc: new THREE.Vector2(),
  }), []);

  // Per-instance rock tint + hide all instances initially
  useLayoutEffect(() => {
    const mesh = rocksRef.current;
    if (!mesh) return;
    tmp.obj.scale.setScalar(0);
    tmp.obj.updateMatrix();
    for (let i = 0; i < MAX_ROCKS; i++) {
      mesh.setMatrixAt(i, tmp.obj.matrix);
      const shade = 0.45 + Math.random() * 0.35;
      tmp.color.setRGB(shade * 1.05, shade * 0.95, shade * 0.88);
      mesh.setColorAt(i, tmp.color);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [tmp]);

  // Visible half-height of the view at a given z (camera looks down -Z)
  const halfHeightAt = (z: number) => {
    const cam = camera as THREE.PerspectiveCamera;
    return Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * (cam.position.z - z);
  };

  // ---------- Spawning ----------
  const spawnRock = (tier: number, x: number, y: number, z: number, vx: number, vy: number, vz: number) => {
    const i = rocks.active.indexOf(0);
    if (i === -1) return;
    rocks.active[i] = 1;
    rocks.tier[i] = tier;
    rocks.pos.set([x, y, z], i * 3);
    rocks.vel.set([vx, vy, vz], i * 3);
    rocks.rot.set([Math.random() * 6, Math.random() * 6, Math.random() * 6], i * 3);
    const spin = 0.4 + Math.random() * 1.2;
    rocks.spin.set([(Math.random() - 0.5) * spin * 2, (Math.random() - 0.5) * spin * 2, (Math.random() - 0.5) * spin], i * 3);
    rocks.shape.set([0.8 + Math.random() * 0.45, 0.75 + Math.random() * 0.4, 0.8 + Math.random() * 0.4], i * 3);
  };

  // Pick a start point inside the far view and aim near the ship, so every rock is a threat
  const incoming = (speed: number) => {
    const h = halfHeightAt(SPAWN_Z) * 0.75;
    const w = h * (size.width / size.height);
    const start = tmp.v.set((Math.random() * 2 - 1) * w, (Math.random() * 2 - 1) * h, SPAWN_Z);
    const target = tmp.v2.set((Math.random() * 2 - 1) * 2.5, (Math.random() * 2 - 1) * 1.5, 0);
    const vel = target.sub(start).normalize().multiplyScalar(speed);
    return { x: start.x, y: start.y, z: start.z, vx: vel.x, vy: vel.y, vz: vel.z };
  };

  const spawnWaveRock = () => {
    const e = engine.current;
    const tier = e.wave > 2 && Math.random() < 0.3 ? 2 : 3;
    const s = incoming(waveSpeed(e.wave) * (tier === 2 ? 1.15 : 1) * (0.85 + Math.random() * 0.3));
    spawnRock(tier, s.x, s.y, s.z, s.vx, s.vy, s.vz);
  };

  const spawnCrystal = () => {
    const onScreen = new Set([...crystalData.current.values()].map(c => c.skill));
    const pool = ALL_SKILLS.filter(s => !gameRef.current.skills.includes(s) && !onScreen.has(s));
    if (!pool.length) return;
    const skill = pool[Math.floor(Math.random() * pool.length)];
    const id = ++crystalId.current;
    const s = incoming(waveSpeed(engine.current.wave) * 0.7);
    crystalData.current.set(id, {
      skill,
      pos: new THREE.Vector3(s.x, s.y, s.z),
      vel: new THREE.Vector3(s.vx, s.vy, s.vz),
      spin: 1 + Math.random(),
      gone: false,
    });
    setCrystals(prev => [...prev, { id, skill }]);
  };

  const removeCrystal = (id: number) => {
    const data = crystalData.current.get(id);
    if (!data || data.gone) return;
    data.gone = true;
    setCrystals(prev => prev.filter(c => c.id !== id));
    // Data is dropped once React has unmounted the mesh
    setTimeout(() => crystalData.current.delete(id), 0);
  };

  // ---------- Effects ----------
  const burst = (x: number, y: number, z: number, count: number, speed: number, palette: [number, number, number][], life = 0.9) => {
    const p = particles;
    for (let n = 0; n < count; n++) {
      const i = p.cursor;
      p.cursor = (p.cursor + 1) % MAX_PARTICLES;
      // Random direction on a sphere
      const u = Math.random() * 2 - 1;
      const t = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - u * u);
      const s = speed * (0.3 + Math.random() * 0.9);
      p.positions.set([x, y, z], i * 3);
      p.vel.set([r * Math.cos(t) * s, r * Math.sin(t) * s, u * s], i * 3);
      const c = palette[Math.floor(Math.random() * palette.length)];
      p.base.set(c, i * 3);
      p.maxLife[i] = p.life[i] = life * (0.5 + Math.random() * 0.7);
    }
  };

  const ring = (x: number, y: number, z: number, radius: number, color: string) => {
    const i = ringCursor.current;
    ringCursor.current = (i + 1) % MAX_RINGS;
    const mesh = ringRefs.current[i];
    if (!mesh) return;
    mesh.position.set(x, y, z);
    mesh.lookAt(camera.position);
    (mesh.material as THREE.MeshBasicMaterial).color.set(color).multiplyScalar(3);
    ringAge.current[i] = 0;
    ringSize.current[i] = radius;
  };

  const laser = (from: THREE.Vector3, to: THREE.Vector3) => {
    const i = laserCursor.current;
    laserCursor.current = (i + 1) % MAX_LASERS;
    const mesh = laserRefs.current[i];
    if (!mesh) return;
    const dir = tmp.v.copy(to).sub(from);
    const len = dir.length();
    mesh.position.copy(from).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(tmp.up, dir.normalize());
    mesh.scale.set(1, len, 1);
    laserAge.current[i] = 0;
  };

  const flash = (x: number, y: number, z: number, strength: number) => {
    flashLight.current?.position.set(x, y, z + 2);
    engine.current.flash = Math.max(engine.current.flash, strength);
  };

  const shake = (amount: number) => {
    if (!reducedMotion) engine.current.trauma = Math.min(1, engine.current.trauma + amount);
  };

  const FIRE: [number, number, number][] = [[4, 2.2, 0.6], [3, 1.2, 0.3], [2.5, 2.5, 2.2], [1.5, 0.5, 0.2]];
  const CRYSTAL_FX: [number, number, number][] = [[2.2, 0.8, 4], [0.6, 2.6, 3.2], [3, 2.5, 4]];
  const DAMAGE_FX: [number, number, number][] = [[4, 0.4, 0.3], [3, 1, 0.4]];

  // ---------- Shooting ----------
  useEffect(() => {
    const canvas = gl.domElement;
    canvas.style.cursor = RETICLE;
    canvas.style.touchAction = 'none';

    const onPointerDown = (ev: PointerEvent) => {
      const g = gameRef.current;
      if (g.status !== 'playing') return;
      const rect = canvas.getBoundingClientRect();
      const px = ev.clientX - rect.left;
      const py = ev.clientY - rect.top;
      const cam = camera as THREE.PerspectiveCamera;
      const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
      const slack = ev.pointerType === 'touch' ? 24 : 10;

      // Screen-space hit test: forgiving, and cheap for a few dozen targets
      let best = -1;
      let bestCrystal = -1;
      let bestDist = Infinity;
      const test = (x: number, y: number, z: number, radius: number) => {
        const v = tmp.v.set(x, y, z);
        const dist = v.distanceTo(cam.position);
        v.project(cam);
        if (v.z > 1) return Infinity;
        const sx = (v.x + 1) / 2 * rect.width;
        const sy = (1 - v.y) / 2 * rect.height;
        const pr = (radius / (dist * tanHalf)) * (rect.height / 2);
        return Math.hypot(sx - px, sy - py) < pr * 1.15 + slack ? dist : Infinity;
      };
      for (let i = 0; i < MAX_ROCKS; i++) {
        if (!rocks.active[i]) continue;
        const d = test(rocks.pos[i * 3], rocks.pos[i * 3 + 1], rocks.pos[i * 3 + 2], ROCK_RADIUS[rocks.tier[i]]);
        if (d < bestDist) { bestDist = d; best = i; bestCrystal = -1; }
      }
      crystalData.current.forEach((c, id) => {
        if (c.gone) return;
        const d = test(c.pos.x, c.pos.y, c.pos.z, CRYSTAL_RADIUS);
        if (d < bestDist) { bestDist = d; bestCrystal = id; best = -1; }
      });

      // Alternate between two "guns" at the bottom corners of the screen
      const e = engine.current;
      e.gun = 1 - e.gun;
      tmp.ray.setFromCamera(tmp.ndc.set(e.gun ? 0.55 : -0.55, -0.9), cam);
      const gunPos = tmp.ray.ray.at(1.2, new THREE.Vector3());
      tmp.ray.setFromCamera(tmp.ndc.set((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1), cam);

      sfx.laser();
      g.registerShot();

      if (best !== -1) {
        const hit = new THREE.Vector3(rocks.pos[best * 3], rocks.pos[best * 3 + 1], rocks.pos[best * 3 + 2]);
        laser(gunPos, hit);
        destroyRock(best, ev.clientX, ev.clientY);
      } else if (bestCrystal !== -1) {
        const c = crystalData.current.get(bestCrystal)!;
        laser(gunPos, c.pos.clone());
        destroyCrystal(bestCrystal, ev.clientX, ev.clientY);
      } else {
        laser(gunPos, tmp.ray.ray.at(80, new THREE.Vector3()));
        e.combo = 0;
        g.registerMiss();
      }
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.style.cursor = 'auto';
      canvas.style.touchAction = '';
    };
  }, [gl, camera]); // eslint-disable-line react-hooks/exhaustive-deps

  const destroyRock = (i: number, sx: number, sy: number) => {
    const e = engine.current;
    const tier = rocks.tier[i];
    const [x, y, z] = [rocks.pos[i * 3], rocks.pos[i * 3 + 1], rocks.pos[i * 3 + 2]];
    rocks.active[i] = 0;

    e.combo = e.time - e.lastKill < COMBO_WINDOW ? e.combo + 1 : 1;
    e.lastKill = e.time;
    const mult = comboMultiplier(e.combo);
    const points = ROCK_POINTS[tier] * mult;
    gameRef.current.registerKill(points, e.combo);
    popup(sx, sy, mult > 1 ? `+${points} x${mult}` : `+${points}`, mult > 1 ? '#facc15' : '#22d3ee');

    burst(x, y, z, 30 + tier * 25, 4 + tier * 3, FIRE);
    ring(x, y, z, ROCK_RADIUS[tier], '#fb923c');
    flash(x, y, z, 0.6 + tier * 0.4);
    shake(0.08 * tier);
    sfx.explosion(tier);

    // Classic Asteroids: big rocks break into two smaller ones
    if (tier > 1) {
      const vx = rocks.vel[i * 3], vy = rocks.vel[i * 3 + 1], vz = rocks.vel[i * 3 + 2];
      for (let k = 0; k < 2; k++) {
        const side = k === 0 ? 1 : -1;
        const spread = 4 + Math.random() * 3;
        spawnRock(tier - 1,
          x + side * 0.6, y + (Math.random() - 0.5), z,
          vx * 0.85 + side * spread, vy * 0.85 + (Math.random() - 0.5) * spread, vz * 0.9);
      }
    }
  };

  const destroyCrystal = (id: number, sx: number, sy: number) => {
    const c = crystalData.current.get(id);
    if (!c || c.gone) return;
    const skill = c.skill;
    gameRef.current.collectSkill(skill, CRYSTAL_POINTS);
    popup(sx, sy, `+${CRYSTAL_POINTS} ${skill} unlocked`, '#c084fc');
    burst(c.pos.x, c.pos.y, c.pos.z, 120, 9, CRYSTAL_FX, 1.3);
    ring(c.pos.x, c.pos.y, c.pos.z, 1.5, '#a855f7');
    flash(c.pos.x, c.pos.y, c.pos.z, 1.5);
    shake(0.15);
    sfx.collect();
    removeCrystal(id);
  };

  // Restore camera when leaving the game
  useEffect(() => () => { camera.position.set(0, 0, 1); }, [camera]);

  // ---------- Main loop ----------
  useFrame((_, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05); // avoid huge jumps after a tab switch
    const e = engine.current;
    const g = gameRef.current;
    const playing = g.status === 'playing';
    e.time += dt;

    // Wave director
    if (playing) {
      if (e.phase === 'intermission') {
        e.timer -= dt;
        if (e.timer <= 0) {
          e.wave += 1;
          e.phase = 'active';
          e.toSpawn = waveRockCount(e.wave);
          e.spawnTimer = 0.4;
          e.crystalsLeft = e.wave === 1 ? 1 : 2;
          e.crystalTimer = 1.5 + Math.random() * 2.5;
          g.setWave(e.wave);
          sfx.wave();
        }
      } else {
        e.spawnTimer -= dt;
        if (e.toSpawn > 0 && e.spawnTimer <= 0) {
          spawnWaveRock();
          e.toSpawn -= 1;
          e.spawnTimer = waveInterval(e.wave) * (0.6 + Math.random() * 0.8);
        }
        e.crystalTimer -= dt;
        if (e.crystalsLeft > 0 && e.crystalTimer <= 0) {
          spawnCrystal();
          e.crystalsLeft -= 1;
          e.crystalTimer = 3 + Math.random() * 3;
        }
      }
    }

    // Rocks
    const mesh = rocksRef.current;
    let activeRocks = 0;
    if (mesh) {
      const o = tmp.obj;
      for (let i = 0; i < MAX_ROCKS; i++) {
        const k = i * 3;
        if (rocks.active[i]) {
          rocks.pos[k] += rocks.vel[k] * dt;
          rocks.pos[k + 1] += rocks.vel[k + 1] * dt;
          rocks.pos[k + 2] += rocks.vel[k + 2] * dt;
          rocks.rot[k] += rocks.spin[k] * dt;
          rocks.rot[k + 1] += rocks.spin[k + 1] * dt;
          rocks.rot[k + 2] += rocks.spin[k + 2] * dt;

          if (rocks.pos[k + 2] > DAMAGE_Z) {
            rocks.active[i] = 0;
            if (playing) {
              g.takeDamage();
              sfx.hit();
              shake(0.7);
              burst(rocks.pos[k], rocks.pos[k + 1], DAMAGE_Z - 2, 60, 6, DAMAGE_FX);
            }
          } else if (Math.abs(rocks.pos[k]) > 90 || Math.abs(rocks.pos[k + 1]) > 90) {
            rocks.active[i] = 0;
          }
        }

        if (rocks.active[i]) {
          activeRocks++;
          const r = ROCK_RADIUS[rocks.tier[i]];
          o.position.set(rocks.pos[k], rocks.pos[k + 1], rocks.pos[k + 2]);
          o.rotation.set(rocks.rot[k], rocks.rot[k + 1], rocks.rot[k + 2]);
          o.scale.set(rocks.shape[k] * r, rocks.shape[k + 1] * r, rocks.shape[k + 2] * r);
        } else {
          o.scale.setScalar(0);
        }
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // Crystals
    crystalData.current.forEach((c, id) => {
      if (c.gone) return;
      c.pos.addScaledVector(c.vel, dt);
      const group = crystalMeshes.current.get(id);
      if (group) {
        group.position.copy(c.pos);
        group.rotation.y += c.spin * dt;
        group.rotation.x += c.spin * 0.5 * dt;
      }
      // Missed crystals just fly past — no damage, but the skill stays locked
      if (c.pos.z > DAMAGE_Z) removeCrystal(id);
    });
    const activeCrystals = [...crystalData.current.values()].filter(c => !c.gone).length;

    if (playing && e.phase === 'active' && e.toSpawn === 0 && e.crystalsLeft === 0 && activeRocks === 0 && activeCrystals === 0) {
      e.phase = 'intermission';
      e.timer = 2.5;
    }

    // Particles
    const p = particles;
    const drag = Math.max(0, 1 - 1.8 * dt);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const k = i * 3;
      if (p.life[i] <= 0) continue;
      p.life[i] -= dt;
      if (p.life[i] <= 0) {
        p.positions[k] = p.positions[k + 1] = p.positions[k + 2] = 9999;
        p.colors[k] = p.colors[k + 1] = p.colors[k + 2] = 0;
        continue;
      }
      p.positions[k] += p.vel[k] * dt;
      p.positions[k + 1] += p.vel[k + 1] * dt;
      p.positions[k + 2] += p.vel[k + 2] * dt;
      p.vel[k] *= drag; p.vel[k + 1] *= drag; p.vel[k + 2] *= drag;
      const fade = p.life[i] / p.maxLife[i];
      p.colors[k] = p.base[k] * fade;
      p.colors[k + 1] = p.base[k + 1] * fade * fade; // cools from white-hot to red
      p.colors[k + 2] = p.base[k + 2] * fade * fade;
    }
    if (particlesRef.current) {
      const geo = particlesRef.current.geometry;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
    }

    // Rings
    for (let i = 0; i < MAX_RINGS; i++) {
      const m = ringRefs.current[i];
      if (!m) continue;
      if (ringAge.current[i] < 0) { m.visible = false; continue; }
      ringAge.current[i] += dt;
      const t = ringAge.current[i] / 0.55;
      if (t >= 1) { ringAge.current[i] = -1; m.visible = false; continue; }
      m.visible = true;
      m.scale.setScalar(ringSize.current[i] * (1 + t * 4));
      (m.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.9;
    }

    // Lasers
    for (let i = 0; i < MAX_LASERS; i++) {
      const m = laserRefs.current[i];
      if (!m) continue;
      if (laserAge.current[i] < 0) { m.visible = false; continue; }
      laserAge.current[i] += dt;
      const t = laserAge.current[i] / 0.16;
      if (t >= 1) { laserAge.current[i] = -1; m.visible = false; continue; }
      m.visible = true;
      (m.material as THREE.MeshBasicMaterial).opacity = 1 - t;
    }

    // Impact light
    e.flash = Math.max(0, e.flash - dt * 4);
    if (flashLight.current) flashLight.current.intensity = e.flash * 120;

    // Screen shake (trauma^2 feels better than linear)
    e.trauma = Math.max(0, e.trauma - dt * 1.6);
    const s = e.trauma * e.trauma;
    camera.position.set(
      (Math.random() * 2 - 1) * s * 0.35,
      (Math.random() * 2 - 1) * s * 0.35,
      1
    );
  });

  return (
    <>
      <ambientLight intensity={0.35} />
      <directionalLight position={[15, 10, 5]} intensity={1.6} />
      <directionalLight position={[-10, -5, -5]} intensity={0.6} color="#6366f1" />
      <pointLight ref={flashLight} color="#ffb366" intensity={0} distance={40} decay={1.5} />

      <instancedMesh ref={rocksRef} args={[rockGeometry, undefined, MAX_ROCKS]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.95} metalness={0.05} flatShading />
      </instancedMesh>

      {crystals.map(c => (
        <group
          key={c.id}
          ref={el => { if (el) crystalMeshes.current.set(c.id, el); else crystalMeshes.current.delete(c.id); }}
          position={crystalData.current.get(c.id)?.pos ?? [0, 0, SPAWN_Z]}
        >
          <mesh>
            <octahedronGeometry args={[CRYSTAL_RADIUS * 0.8, 0]} />
            <meshStandardMaterial color="#7c3aed" emissive="#a855f7" emissiveIntensity={2.2} toneMapped={false} flatShading />
          </mesh>
          <mesh scale={1.35}>
            <octahedronGeometry args={[CRYSTAL_RADIUS * 0.8, 0]} />
            <meshBasicMaterial color="#22d3ee" wireframe transparent opacity={0.5} />
          </mesh>
          <Html center position={[0, -CRYSTAL_RADIUS * 1.7, 0]} style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
            <div className="px-2 py-0.5 rounded-full border border-purple-400/60 bg-purple-900/60 backdrop-blur text-[11px] font-mono text-purple-100 whitespace-nowrap shadow-[0_0_12px_rgba(168,85,247,0.7)]">
              {c.skill}
            </div>
          </Html>
        </group>
      ))}

      <points ref={particlesRef} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[particles.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[particles.colors, 3]} />
        </bufferGeometry>
        <pointsMaterial
          map={glowTexture}
          size={0.45}
          sizeAttenuation
          vertexColors
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          toneMapped={false}
        />
      </points>

      {Array.from({ length: MAX_RINGS }, (_, i) => (
        <mesh key={`ring-${i}`} ref={el => { ringRefs.current[i] = el; }} visible={false}>
          <ringGeometry args={[0.85, 1, 48]} />
          <meshBasicMaterial transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} side={THREE.DoubleSide} />
        </mesh>
      ))}

      {Array.from({ length: MAX_LASERS }, (_, i) => (
        <mesh key={`laser-${i}`} ref={el => { laserRefs.current[i] = el; }} visible={false} frustumCulled={false}>
          {/* Thin at the gun, wider at the target so it reads at any depth */}
          <cylinderGeometry args={[0.06, 0.008, 1, 8, 1, true]} />
          <meshBasicMaterial color={[0.6, 3, 3.5]} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
        </mesh>
      ))}

      <EffectComposer multisampling={0}>
        <Bloom mipmapBlur intensity={1.1} luminanceThreshold={1} luminanceSmoothing={0.2} />
      </EffectComposer>
    </>
  );
};

export default GameScene;
