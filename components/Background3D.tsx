import React, { useRef, useMemo, useState, useEffect, useCallback } from 'react';
import { Canvas, useFrame, useThree, ThreeEvent } from '@react-three/fiber';
import * as THREE from 'three';
import { makeRockGeometry, makeRockTextures } from './game/engine/rock';
import { warpDrive } from './WarpContext';
import { useGame } from './game/GameContext';
import { sfx } from '../utils/sound';

// ==========================================
// HYPERSPACE MODEL
// The stars on screen ARE the warp effect. We fly forward through them: every star sits at its
// real 3D position, and the view-space depth is shifted by the distance travelled (wrapping, so
// stars that pass the camera reappear far ahead). Each star is drawn as a motion-blurred segment
// between where it is now and where it was a moment ago, so near-centre stars stay short and
// edge stars streak — exactly what forward motion looks like.
// Every jump travels a whole number of wrap lengths, so when you land every star is back where
// it started: same sky before and after, and a different-looking jump every time.
// ==========================================
const STAR_COUNT = 5000;
const Z0 = -47; // wrap window in view space: [Z0, Z0 + ZL)
const ZL = 92;
const VMAX = 420; // world units per second at full warp
const SHUTTER = 0.034; // seconds of motion blur
const ACC_A = 60; // acceleration: a gentle push...
const ACC_B = 7; // ...that runs away exponentially (the "snap" into hyperspace)

const starVert = /* glsl */ `
attribute vec2 aCorner;   // x: 0 tail / 1 head, y: -1 / +1 side
attribute vec2 aInfo;     // x: size factor, y: brightness
attribute vec3 aColor;
uniform float uTravel, uShutter, uMotion, uScale, uSize, uPx;
uniform vec2 uRes;
varying vec2 vLocal;
varying float vLen, vHw, vAlpha;
varying vec3 vTail, vHead;
const float Z0 = ${Z0.toFixed(1)};
const float ZL = ${ZL.toFixed(1)};
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  float z = mod(mv.z + uTravel - Z0, ZL) + Z0;
  if (z > -0.6) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vAlpha = 0.0; return; }
  float zt = clamp(z - uShutter, Z0, z);
  vec4 h = projectionMatrix * vec4(mv.xy, z, 1.0);
  vec4 t = projectionMatrix * vec4(mv.xy, zt, 1.0);
  vec2 hs = h.xy / h.w * 0.5 * uRes;
  vec2 ts = t.xy / t.w * 0.5 * uRes;
  vec2 axis = hs - ts;
  float len = length(axis);
  vec2 dir = len > 0.001 ? axis / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);

  // At rest: perspective-sized points. In motion: a constant on-screen width (no swelling stars)
  float restPx = uSize * aInfo.x * uScale / -z;
  float streakPx = uPx * (1.0 + 0.8 * aInfo.x);
  float m = smoothstep(0.0, 0.2, uMotion);
  float sizePx = mix(max(restPx, uPx), streakPx, m);
  float hw = sizePx * 0.5;
  float pad = hw + uPx * 1.5;
  float along = aCorner.x * len + (aCorner.x * 2.0 - 1.0) * pad;
  vec2 p = ts + dir * along + nrm * aCorner.y * pad;
  // Pinned to the far plane: stars are infinitely far away, so every asteroid covers them
  gl_Position = vec4(p / (0.5 * uRes) * h.w, h.w * 0.99999, h.w);
  vLocal = vec2(along, aCorner.y * pad);
  vLen = len;
  vHw = hw;

  float fadeNear = smoothstep(-0.6, -5.0, z);
  float fadeFar = mix(1.0, smoothstep(Z0, Z0 + 12.0, z), clamp(uMotion * 4.0, 0.0, 1.0));
  float energy = pow(clamp(28.0 * uPx / max(len, 1.0), 0.0, 1.0), 0.4);   // long smears spread their light
  float cover = mix(clamp(restPx / uPx, 0.3, 1.0), 1.0, m);                // sub-pixel stars are dimmer, not bigger
  vAlpha = aInfo.y * fadeNear * fadeFar * mix(1.0, energy, m) * cover * (1.0 + 1.2 * uMotion);
  // Light ahead of you is blue-shifted; the smear trails off into violet
  vHead = mix(aColor, vec3(0.74, 0.88, 1.0), uMotion * 0.7);
  vTail = mix(aColor, vec3(0.55, 0.45, 1.0), uMotion * 0.75);
}`;

const starFrag = /* glsl */ `
varying vec2 vLocal;
varying float vLen, vHw, vAlpha;
varying vec3 vTail, vHead;
void main(){
  if (vAlpha <= 0.0) discard;
  float dx = max(max(-vLocal.x, vLocal.x - vLen), 0.0);
  float d = length(vec2(dx, vLocal.y));
  float core = 1.0 - smoothstep(vHw - 0.5, vHw + 0.7, d);
  float glow = exp(-d * d / max(vHw * vHw * 3.0, 0.6)) * 0.3;
  float t = vLen > 0.5 ? clamp(vLocal.x / vLen, 0.0, 1.0) : 1.0;
  float fall = mix(1.0, mix(0.06, 1.0, t * t), smoothstep(1.0, 12.0, vLen));
  vec3 col = mix(vTail, vHead, t);
  gl_FragColor = vec4(col * vAlpha * (core + glow) * fall, 1.0);
}`;

// Sonic-boom pressure ring + flash when we break into hyperspace, and tunnel vision at speed
const boomVert = /* glsl */ `
varying vec2 vP;
void main(){ vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const boomFrag = /* glsl */ `
uniform float uT, uAspect, uMotion;
varying vec2 vP;
void main(){
  vec2 p = vP * vec2(uAspect, 1.0);
  float r = length(p);
  // A fast, thin pressure front (it should be felt more than seen) and a brief white-out at the centre
  float R = 0.06 + uT * 5.5;
  float w = 0.012 + uT * 0.09;
  float ring = exp(-pow((r - R) / w, 2.0)) * exp(-uT * 6.0);
  float inner = exp(-pow((r - R * 0.93) / (w * 0.8), 2.0)) * exp(-uT * 7.0);
  float flash = exp(-uT * 13.0) * exp(-r * r * 2.2);
  vec3 add = vec3(0.8, 0.9, 1.0) * ring * 0.32 + vec3(0.55, 0.42, 1.0) * inner * 0.16 + vec3(0.92, 0.95, 1.0) * flash * 0.38;
  float vignette = smoothstep(0.55, 1.5, r) * uMotion * 0.55;   // the edges close in at speed
  gl_FragColor = vec4(add, vignette);
}`;

const mulberry32 = (seed: number) => () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const StarField = () => {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Mesh>(null);
  const boom = useRef<THREE.Mesh>(null);
  const { camera, size, gl, pointer } = useThree();
  const ctl = useRef({ plan: null as null | { p0: number; S: number; T: number; m0: number; t: number }, last: 0, boomed: false, boomT: 99, time: 0 });

  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: {
      uTravel: { value: 0 }, uShutter: { value: 0 }, uMotion: { value: 0 },
      uScale: { value: 500 }, uSize: { value: 0.08 }, uPx: { value: 1 }, uRes: { value: new THREE.Vector2(1, 1) },
    },
    vertexShader: starVert,
    fragmentShader: starFrag,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide, // quads are wound relative to each streak's direction
  }), []);

  const boomMat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uT: { value: 99 }, uAspect: { value: 1 }, uMotion: { value: 0 } },
    vertexShader: boomVert,
    fragmentShader: boomFrag,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Premultiplied: rgb adds light, alpha darkens what is behind (tunnel vision)
    blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneMinusSrcAlphaFactor,
  }), []);

  const geo = useMemo(() => {
    const rnd = mulberry32(7);
    const pos = new Float32Array(STAR_COUNT * 4 * 3);
    const corner = new Float32Array(STAR_COUNT * 4 * 2);
    const info = new Float32Array(STAR_COUNT * 4 * 2);
    const color = new Float32Array(STAR_COUNT * 4 * 3);
    const index = new Uint32Array(STAR_COUNT * 6);
    const corners = [[0, -1], [0, 1], [1, -1], [1, 1]];
    for (let i = 0; i < STAR_COUNT; i++) {
      const theta = 2 * Math.PI * rnd();
      const phi = Math.acos(2 * rnd() - 1);
      const r = 20 + rnd() * 25;
      const x = r * Math.sin(phi) * Math.cos(theta), y = r * Math.sin(phi) * Math.sin(theta), z = r * Math.cos(phi);
      // Real skies: mostly white, some blue-white giants, some warm K/M stars; a few bright ones
      const k = rnd();
      const c = k < 0.14 ? [0.75, 0.85, 1.0] : k < 0.28 ? [1.0, 0.86, 0.7] : [1, 0.97, 0.94];
      const sizeF = 0.7 + Math.pow(rnd(), 3) * 1.1;
      const bright = 0.55 + rnd() * 0.45;
      for (let q = 0; q < 4; q++) {
        const v = i * 4 + q;
        pos.set([x, y, z], v * 3);
        corner.set(corners[q], v * 2);
        info.set([sizeF, bright], v * 2);
        color.set(c, v * 3);
      }
      const b = i * 4;
      index.set([b, b + 1, b + 2, b + 1, b + 3, b + 2], i * 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('aCorner', new THREE.BufferAttribute(corner, 2));
    g.setAttribute('aInfo', new THREE.BufferAttribute(info, 2));
    g.setAttribute('aColor', new THREE.BufferAttribute(color, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
  }, []);

  const quad = useMemo(() => new THREE.PlaneGeometry(2, 2), []);
  useEffect(() => () => { geo.dispose(); mat.dispose(); boomMat.dispose(); quad.dispose(); }, [geo, mat, boomMat, quad]);

  useFrame((state, rawDelta) => {
    const dt = Math.min(rawDelta, 0.05);
    const c = ctl.current;
    c.time += dt;

    // ---- Drive: accelerate while engaged; otherwise glide to the next "home" point ----
    let v = warpDrive.level * VMAX;
    const kicked = warpDrive.level !== c.last;
    if (warpDrive.target > 0.5) {
      c.plan = null;
      v = Math.min(VMAX, v + (ACC_A + ACC_B * v) * dt);
      warpDrive.travel = (warpDrive.travel + v * dt) % ZL;
      if (!c.boomed && v > VMAX * 0.45) { c.boomed = true; c.boomT = 0; sfx.warpBoom(); }
    } else {
      c.boomed = false;
      const p = warpDrive.travel % ZL;
      if ((!c.plan || kicked) && (v > 0.05 || p > 1e-3)) {
        // Cubic Hermite from (here, current speed) to the next whole wrap, arriving at zero speed
        const tmin = warpDrive.settle;
        const S = Math.max(ZL, Math.ceil((p + v * tmin / 3) / ZL) * ZL);
        const T = THREE.MathUtils.clamp((3 * (S - p)) / Math.max(v, 1e-3), tmin, tmin * 1.6);
        c.plan = { p0: p, S, T, m0: v * T, t: 0 };
      }
      if (c.plan) {
        const P = c.plan;
        P.t += dt;
        const s = Math.min(1, P.t / P.T), D = P.S - P.p0;
        warpDrive.travel = P.p0 + D * (3 * s * s - 2 * s * s * s) + P.m0 * (s * s * s - 2 * s * s + s);
        v = Math.max(0, (D * (6 * s - 6 * s * s) + P.m0 * (3 * s * s - 4 * s + 1)) / P.T);
        if (s >= 1) { warpDrive.travel = 0; v = 0; c.plan = null; }
      }
    }
    warpDrive.level = v / VMAX;
    c.last = warpDrive.level;
    const m = warpDrive.level;

    // ---- Uniforms ----
    const dpr = state.gl.getPixelRatio();
    const u = mat.uniforms;
    u.uTravel.value = warpDrive.travel;
    u.uShutter.value = v * SHUTTER;
    u.uMotion.value = m;
    u.uScale.value = size.height * dpr * 0.5;
    u.uPx.value = Math.min(dpr, 2);
    (u.uRes.value as THREE.Vector2).set(size.width * dpr, size.height * dpr);

    // ---- Sky drift + pointer parallax (frozen while jumping) ----
    if (inner.current) {
      inner.current.rotation.x -= 0.055 * dt * (1 - m);
      inner.current.rotation.y -= 0.028 * dt * (1 - m);
    }
    if (outer.current && m < 0.02) {
      const o = outer.current.rotation;
      const k = 1 - Math.exp(-2 * dt);
      o.x += (-pointer.y * 0.03 - o.x) * k;
      o.y += (pointer.x * 0.045 - o.y) * k;
    }

    // ---- Camera: wind-up squeeze, then the lens opens out; buffeting at speed ----
    const cam = camera as THREE.PerspectiveCamera;
    const windup = THREE.MathUtils.smoothstep(m, 0, 0.08) * (1 - THREE.MathUtils.smoothstep(m, 0.08, 0.3));
    const fov = 60 - 5 * windup + 24 * m * m;
    if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    const shake = 0.0045 * THREE.MathUtils.smoothstep(m, 0.25, 1) + (c.boomT < 0.4 ? 0.012 * (1 - c.boomT / 0.4) : 0);
    cam.rotation.set(
      shake * Math.sin(c.time * 41.3) * Math.sin(c.time * 7.1),
      shake * Math.sin(c.time * 37.7 + 1.3) * 0.8,
      shake * 1.4 * Math.sin(c.time * 29.1 + 0.4)
    );

    // ---- Boom ring / tunnel vision ----
    c.boomT += dt;
    const bu = boomMat.uniforms;
    bu.uT.value = c.boomT;
    bu.uAspect.value = size.width / size.height;
    bu.uMotion.value = m;
    if (boom.current) boom.current.visible = c.boomT < 1.2 || m > 0.01;
  });

  return (
    <>
      <group ref={outer}>
        <mesh ref={inner} geometry={geo} material={mat} frustumCulled={false} renderOrder={1} />
      </group>
      <mesh ref={boom} geometry={quad} material={boomMat} frustumCulled={false} renderOrder={20} visible={false} />
    </>
  );
};

// ==========================================
// ASTEROIDS
// Procedural rocks: fractal-noise lumps, impact craters with raised rims, and albedo that follows
// the terrain (dark crater floors, bright rims). Lit like space: one hard key light, a violet rim,
// almost no fill. Click one to shatter it.
// ==========================================
// The same generator as the game's asteroids (rock.ts): a noise-displaced cube-sphere, squashed and
// stretched per rock, with craters, plus tiling albedo and normal maps for cracks and grit.
// Every rock that appears gets a brand-new random seed, so no two are ever the same shape.
let rockMat: THREE.MeshStandardMaterial | null = null;
const getRockMaterial = () => {
  if (!rockMat) {
    const tex = makeRockTextures(256);
    tex.map.repeat.set(2, 2);
    tex.normalMap.repeat.set(2, 2);
    rockMat = new THREE.MeshStandardMaterial({
      color: 0x8f867d, map: tex.map, normalMap: tex.normalMap, normalScale: new THREE.Vector2(1.6, 1.6),
      roughness: 0.93, metalness: 0.02,
    });
  }
  return rockMat;
};
const newSeed = () => Math.floor(Math.random() * 1e9);

// Every live rock, so the text-glow lights can find the ones near violet text
const rockRegistry = new Set<THREE.Mesh>();
// One shared impact flash: adding/removing lights would make three.js recompile every material
const impactLight = new THREE.PointLight('#ffb070', 0, 14, 2);

// Light from the page: violet headings and accents cast a glow on asteroids that drift near them
const TextGlow = () => {
  const { camera, size } = useThree();
  const lights = useMemo(() => [0, 1].map(() => new THREE.PointLight('#a78bfa', 0, 9, 1.6)), []);
  const sources = useRef<DOMRect[]>([]);
  const tmp = useMemo(() => ({ v: new THREE.Vector3(), dir: new THREE.Vector3() }), []);
  useEffect(() => {
    let raf = 0;
    const scan = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const els = document.querySelectorAll<HTMLElement>('main .text-primary, main [class*="from-primary"], main .bg-primary, nav .text-primary');
        const out: DOMRect[] = [];
        els.forEach(el => {
          const r = el.getBoundingClientRect();
          if (r.width > 2 && r.bottom > -200 && r.top < window.innerHeight + 200) out.push(r);
        });
        sources.current = out;
      });
    };
    scan();
    const id = window.setInterval(scan, 400);
    window.addEventListener('scroll', scan, { passive: true });
    window.addEventListener('resize', scan);
    return () => { window.clearInterval(id); window.removeEventListener('scroll', scan); window.removeEventListener('resize', scan); cancelAnimationFrame(raf); };
  }, []);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    // Score each rock by how close it is (on screen) to violet text
    const picks: { rock: THREE.Mesh; glow: number; dx: number; dy: number }[] = [];
    rockRegistry.forEach(rock => {
      tmp.v.copy(rock.position).project(camera);
      if (tmp.v.z > 1) return;
      const sx = (tmp.v.x + 1) / 2 * size.width, sy = (1 - tmp.v.y) / 2 * size.height;
      let best = 1e9, bx = 0, by = 0;
      for (const r of sources.current) {
        const cx = Math.max(r.left, Math.min(sx, r.right)), cy = Math.max(r.top, Math.min(sy, r.bottom));
        const d = Math.hypot(sx - cx, sy - cy);
        if (d < best) { best = d; bx = cx; by = cy; }
      }
      const glow = 1 - THREE.MathUtils.smoothstep(best, 30, 260);
      if (glow > 0) picks.push({ rock, glow, dx: bx - sx, dy: by - sy });
    });
    picks.sort((a, b) => b.glow - a.glow);
    lights.forEach((l, i) => {
      const p = picks[i];
      const target = p ? p.glow * 28 : 0;
      l.intensity += (target - l.intensity) * (1 - Math.exp(-dt * 3)); // fades in and out, never pops
      if (p) {
        const r = Math.max(p.rock.scale.x, p.rock.scale.y);
        // Sit the light on the side of the rock that faces the text, a little towards the camera
        tmp.dir.set(p.dx, -p.dy, 0).normalize();
        l.position.copy(p.rock.position).addScaledVector(tmp.dir, r * 1.5);
        l.position.z += r * 1.1;
      }
    });
  });
  return <>{lights.map((l, i) => <primitive key={i} object={l} />)}</>;
};

const isUiTarget = (e: ThreeEvent<MouseEvent | PointerEvent>) =>
  !!(e.nativeEvent.target as HTMLElement | null)?.closest?.('a, button, input, textarea, select, label, [role="button"], nav');

interface Burst { id: number; pos: THREE.Vector3; vel: THREE.Vector3; scale: number }

const Rock = ({ intro, onDone, onShatter }: { intro?: boolean; onDone: () => void; onShatter: (b: Omit<Burst, 'id'>) => void }) => {
  const ref = useRef<THREE.Mesh>(null);
  const { viewport, camera } = useThree();
  const geometry = useMemo(() => makeRockGeometry(newSeed(), intro ? 24 : 18), [intro]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const s = useMemo(() => (intro ? 1.3 : 0.8 + Math.random() * 0.7), [intro]);
  // Potato, peanut or slab: stretch each rock differently on top of its own noise
  const scale = useMemo(() => {
    const k = Math.random();
    const long = k < 0.4 ? 1.35 + Math.random() * 0.4 : 1 + Math.random() * 0.3;
    return [s * long, s * (0.75 + Math.random() * 0.3), s * (0.85 + Math.random() * 0.3)] as [number, number, number];
  }, [s]);
  const vel = useRef(new THREE.Vector3());
  const spin = useRef(new THREE.Vector3((Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.4));
  const limit = useRef(40);
  const gone = useRef(false);

  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    rockRegistry.add(m);
    m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    if (intro) {
      // Out of the centre of deep space, straight at the camera
      m.position.set((Math.random() - 0.5) * viewport.width * 0.5, (Math.random() - 0.5) * viewport.height * 0.5, -60);
      vel.current.set(0, 0, 10);
      spin.current.set(0.5, 0.5, 0.1);
      return () => { rockRegistry.delete(m); };
    }
    const zDepth = -18 - Math.random() * 10;
    const vFov = THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov);
    const height = 2 * Math.tan(vFov / 2) * (camera.position.z - zDepth);
    const width = height * viewport.aspect;
    const xb = width / 2 + 4, yb = height / 2 + 4;
    const speed = 1.6 + Math.random() * 2;
    // From the sides (or occasionally from above), always drifting a little downwards
    switch (Math.floor(Math.random() * 5)) {
      case 0: case 1: m.position.set(-xb, Math.random() * height * 0.45, zDepth); vel.current.set(speed, -(0.25 + Math.random() * 0.6), 0); break;
      case 2: case 3: m.position.set(xb, Math.random() * height * 0.45, zDepth); vel.current.set(-speed, -(0.25 + Math.random() * 0.6), 0); break;
      default: m.position.set((Math.random() - 0.5) * width * 0.8, yb, zDepth); vel.current.set((Math.random() - 0.5) * 1.2, -speed * 0.8, 0);
    }
    limit.current = Math.max(xb, yb) + 8;
    return () => { rockRegistry.delete(m); };
  }, [intro, viewport, camera]);

  useFrame((_, raw) => {
    const m = ref.current;
    if (!m || gone.current) return;
    const dt = Math.min(raw, 0.05);
    m.position.addScaledVector(vel.current, dt);
    m.position.z += warpDrive.level * VMAX * dt; // in hyperspace, rocks whip past with the stars
    m.rotation.x += spin.current.x * dt;
    m.rotation.y += spin.current.y * dt;
    m.rotation.z += spin.current.z * dt;
    if (Math.abs(m.position.x) > limit.current || Math.abs(m.position.y) > limit.current || m.position.z > 4) {
      gone.current = true;
      rockRegistry.delete(m);
      onDone();
    }
  });

  const shatter = (e: ThreeEvent<MouseEvent>) => {
    if (isUiTarget(e) || gone.current || !ref.current) return;
    e.stopPropagation();
    gone.current = true;
    document.body.style.cursor = '';
    rockRegistry.delete(ref.current);
    onShatter({ pos: ref.current.position.clone(), vel: vel.current.clone(), scale: s });
    onDone();
  };

  return (
    <mesh
      ref={ref}
      scale={scale}
      geometry={geometry}
      material={getRockMaterial()}
      onClick={shatter}
      onPointerOver={e => { if (!isUiTarget(e)) document.body.style.cursor = 'crosshair'; }}
      onPointerOut={() => { document.body.style.cursor = ''; }}
    />
  );
};

const Shatter = ({ burst, onDone }: { burst: Burst; onDone: (id: number) => void }) => {
  const group = useRef<THREE.Group>(null);
  const age = useRef(0);
  const mat = useMemo(() => { const m = getRockMaterial().clone(); m.transparent = true; return m; }, []);
  const pieces = useMemo(() => Array.from({ length: 7 + Math.floor(Math.random() * 4) }, () => {
    const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    const sc = burst.scale * (0.16 + Math.random() * 0.22);
    return {
      geo: makeRockGeometry(newSeed(), 5),
      off: dir.clone().multiplyScalar(burst.scale * 0.4),
      vel: dir.multiplyScalar(2.5 + Math.random() * 5).add(burst.vel),
      spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(8),
      scale: [sc * (0.8 + Math.random() * 0.5), sc, sc * (0.7 + Math.random() * 0.5)] as [number, number, number],
    };
  }), [burst]);
  const dust = useMemo(() => {
    const n = 90, p = new Float32Array(n * 3), vel: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) vel.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(1 + Math.random() * 4.5));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const m = new THREE.PointsMaterial({ color: '#b9b0c9', size: 0.07, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    return { g, m, vel };
  }, []);

  useEffect(() => {
    sfx.rockBreak(Math.min(3, 1 + burst.scale));
    return () => { mat.dispose(); dust.g.dispose(); dust.m.dispose(); pieces.forEach(pc => pc.geo.dispose()); };
  }, [burst, mat, dust, pieces]);

  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    age.current += dt;
    const a = age.current;
    const g = group.current;
    if (!g) return;
    g.children.forEach((child, i) => {
      const pc = pieces[i];
      if (!pc) return;
      child.position.copy(burst.pos).add(pc.off).addScaledVector(pc.vel, a);
      child.position.z += warpDrive.level * VMAX * dt;
      child.rotation.x += pc.spin.x * dt;
      child.rotation.y += pc.spin.y * dt;
    });
    mat.opacity = 1 - THREE.MathUtils.smoothstep(a, 1.8, 2.8);
    const p = dust.g.getAttribute('position') as THREE.BufferAttribute;
    const drift = 1 - Math.exp(-a * 1.6);
    dust.vel.forEach((dv, i) => p.setXYZ(i, burst.pos.x + dv.x * drift, burst.pos.y + dv.y * drift, burst.pos.z + dv.z * drift));
    p.needsUpdate = true;
    dust.m.opacity = 0.8 * Math.exp(-a * 1.4);
    impactLight.position.copy(burst.pos);
    impactLight.intensity = 60 * Math.exp(-a * 9);
    if (a > 2.9) onDone(burst.id);
  });

  return (
    <>
      <group ref={group}>
        {pieces.map((pc, i) => <mesh key={i} geometry={pc.geo} material={mat} scale={pc.scale} position={burst.pos} />)}
      </group>
      <points geometry={dust.g} material={dust.m} frustumCulled={false} />
    </>
  );
};

const AsteroidManager = () => {
  const [rocks, setRocks] = useState<{ id: number; intro?: boolean }[]>([{ id: 0, intro: true }]);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const nextId = useRef(1);

  // When the sky is clear, wait a few seconds and send in one rock (sometimes a pair)
  useEffect(() => {
    if (rocks.length) return;
    const t = window.setTimeout(() => {
      const n = Math.random() < 0.3 ? 2 : 1;
      setRocks(Array.from({ length: n }, () => ({ id: nextId.current++ })));
    }, 3000 + Math.random() * 3000);
    return () => window.clearTimeout(t);
  }, [rocks.length]);

  const removeRock = useCallback((id: number) => setRocks(r => r.filter(x => x.id !== id)), []);
  const addBurst = useCallback((b: Omit<Burst, 'id'>) => setBursts(list => [...list, { ...b, id: nextId.current++ }]), []);
  const removeBurst = useCallback((id: number) => setBursts(list => list.filter(b => b.id !== id)), []);

  return (
    <>
      <ambientLight intensity={0.05} />
      <hemisphereLight args={['#7f95ff', '#140b22', 0.22]} />
      {/* Grazing key light: the terminator runs across the rocks and shows off the relief */}
      <directionalLight position={[14, 7, 3]} intensity={3.2} color="#fff1e0" />
      {/* A faint violet rim; most of the violet now comes from the page's own headings */}
      <directionalLight position={[-10, 3, -9]} intensity={0.55} color="#8b5cf6" />
      <primitive object={impactLight} />
      <TextGlow />
      {rocks.map(r => <Rock key={r.id} intro={r.intro} onDone={() => removeRock(r.id)} onShatter={addBurst} />)}
      {bursts.map(b => <Shatter key={b.id} burst={b} onDone={removeBurst} />)}
    </>
  );
};

// ==========================================
// COMETS (the movie kind)
// A white-hot head with an anamorphic flare and a long, straight, tapered streak that fades
// through blue to violet, shedding a few sparks. Fast, on a downward diagonal, and rare.
// ==========================================
const streakVert = /* glsl */ `
attribute float aT;     // 0 at the head, 1 at the end of the tail
attribute float aSide;  // -1 / +1 across the streak
varying float vT;
varying float vSide;
void main(){
  vT = aT; vSide = aSide;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const streakFrag = /* glsl */ `
uniform float uAlpha;
uniform float uCore;
varying float vT;
varying float vSide;
void main(){
  float across = 1.0 - vSide * vSide;
  float along = pow(1.0 - vT, uCore);
  vec3 hot = vec3(1.0, 0.98, 0.95);
  vec3 cyan = vec3(0.55, 0.85, 1.0);
  vec3 violet = vec3(0.55, 0.4, 1.0);
  vec3 col = mix(mix(hot, cyan, smoothstep(0.0, 0.35, vT)), violet, smoothstep(0.35, 1.0, vT));
  gl_FragColor = vec4(col * along * across * uAlpha, 1.0);
}`;

const makeStreak = (alpha: number, core: number) => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 3), 3));
  g.setAttribute('aT', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 1]), 1));
  g.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array([-1, 1, -1, 1]), 1));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  const m = new THREE.ShaderMaterial({
    uniforms: { uAlpha: { value: alpha }, uCore: { value: core } },
    vertexShader: streakVert, fragmentShader: streakFrag,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
};

const glowTexture = (stops: [number, string][]) => {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => grad.addColorStop(o, col));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
};

const Comet = ({ onDone }: { onDone: () => void }) => {
  const { camera, viewport } = useThree();
  const head = useRef<THREE.Group>(null);
  const sparks = useRef<THREE.Points>(null);
  const st = useMemo(() => {
    const z = -32 - Math.random() * 6;
    const dist = camera.position.z - z;
    const h = 2 * Math.tan(THREE.MathUtils.degToRad((camera as THREE.PerspectiveCamera).fov / 2)) * dist;
    const w = h * viewport.aspect;
    const fromLeft = Math.random() < 0.5;
    // Enter high on one side, leave low on the other: always falling
    const start = new THREE.Vector3((fromLeft ? -1 : 1) * (w / 2 + 6), h * (0.22 + Math.random() * 0.25), z);
    const drop = THREE.MathUtils.degToRad(16 + Math.random() * 18);
    const dir = new THREE.Vector3((fromLeft ? 1 : -1) * Math.cos(drop), -Math.sin(drop), 0).normalize();
    const crossing = w + 40;
    const duration = 1.7 + Math.random() * 0.9;
    return { pos: start, dir, speed: crossing / duration, duration, t: 0, len: 22 + Math.random() * 10, head: 0 };
  }, [camera, viewport]);

  const parts = useMemo(() => {
    const glow = makeStreak(0.22, 1.2);
    const core = makeStreak(1.0, 2.2);
    const headTex = glowTexture([[0, 'rgba(255,255,255,1)'], [0.12, 'rgba(235,245,255,0.95)'], [0.35, 'rgba(140,200,255,0.35)'], [1, 'rgba(80,120,255,0)']]);
    const flareTex = glowTexture([[0, 'rgba(200,225,255,0.9)'], [0.5, 'rgba(120,170,255,0.18)'], [1, 'rgba(80,120,255,0)']]);
    const headMat = new THREE.SpriteMaterial({ map: headTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const flareMat = new THREE.SpriteMaterial({ map: flareTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.7 });
    const N = 90;
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    const sm = new THREE.PointsMaterial({ color: '#cfe6ff', size: 0.09, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const sp = Array.from({ length: N }, () => ({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 }));
    return { glow, core, headMat, flareMat, headTex, flareTex, sg, sm, sp };
  }, []);
  useEffect(() => () => {
    [parts.glow, parts.core].forEach(m => { m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
    [parts.headMat, parts.flareMat, parts.sm].forEach(m => m.dispose());
    [parts.headTex, parts.flareTex].forEach(t => t.dispose());
    parts.sg.dispose();
  }, [parts]);

  const v = useMemo(() => ({ a: new THREE.Vector3(), b: new THREE.Vector3(), perp: new THREE.Vector3(), view: new THREE.Vector3() }), []);
  const setStreak = (mesh: THREE.Mesh, headPos: THREE.Vector3, len: number, w0: number, w1: number) => {
    const pos = mesh.geometry.attributes.position as THREE.BufferAttribute;
    v.view.copy(camera.position).sub(headPos).normalize();
    v.perp.crossVectors(st.dir, v.view).normalize();
    v.b.copy(headPos).addScaledVector(st.dir, -len);
    pos.setXYZ(0, headPos.x - v.perp.x * w0, headPos.y - v.perp.y * w0, headPos.z - v.perp.z * w0);
    pos.setXYZ(1, headPos.x + v.perp.x * w0, headPos.y + v.perp.y * w0, headPos.z + v.perp.z * w0);
    pos.setXYZ(2, v.b.x - v.perp.x * w1, v.b.y - v.perp.y * w1, v.b.z - v.perp.z * w1);
    pos.setXYZ(3, v.b.x + v.perp.x * w1, v.b.y + v.perp.y * w1, v.b.z + v.perp.z * w1);
    pos.needsUpdate = true;
  };

  useFrame((state, raw) => {
    const dt = Math.min(raw, 0.05);
    st.t += dt;
    st.pos.addScaledVector(st.dir, st.speed * dt);
    const fade = (1 - THREE.MathUtils.smoothstep(warpDrive.level, 0, 0.1)) * THREE.MathUtils.smoothstep(st.t, 0, 0.15);
    // The tail draws out behind the head as it streaks in
    const len = st.len * THREE.MathUtils.smoothstep(st.t, 0, 0.35);
    setStreak(parts.core, st.pos, len, 0.3, 0.02);
    setStreak(parts.glow, st.pos, len * 0.85, 1.3, 0.1);
    (parts.core.material as THREE.ShaderMaterial).uniforms.uAlpha.value = 1.1 * fade;
    (parts.glow.material as THREE.ShaderMaterial).uniforms.uAlpha.value = 0.22 * fade;
    if (head.current) {
      head.current.position.copy(st.pos);
      const flicker = 1 + Math.sin(state.clock.elapsedTime * 40) * 0.06;
      head.current.children[0].scale.setScalar(3.2 * flicker);
      head.current.children[1].scale.set(14 * flicker, 0.4, 1);
      parts.headMat.opacity = fade;
      parts.flareMat.opacity = 0.65 * fade;
    }
    // A few sparks peel off the head (no smoke)
    const pos = parts.sg.attributes.position as THREE.BufferAttribute;
    if (Math.random() < dt * 40) {
      const q = parts.sp[st.head];
      st.head = (st.head + 1) % parts.sp.length;
      q.p.copy(st.pos);
      q.v.copy(st.dir).multiplyScalar(-st.speed * 0.15).add(v.a.set((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, 0));
      q.life = 0.5;
    }
    parts.sp.forEach((q, i) => {
      q.life -= dt;
      if (q.life <= 0) { pos.setXYZ(i, 0, 0, 1e5); return; }
      q.p.addScaledVector(q.v, dt);
      pos.setXYZ(i, q.p.x, q.p.y, q.p.z);
    });
    pos.needsUpdate = true;
    parts.sm.opacity = 0.9 * fade;
    if (st.t > st.duration + 0.6) onDone();
  });

  return (
    <>
      <primitive object={parts.glow} />
      <primitive object={parts.core} />
      <group ref={head}>
        <sprite material={parts.headMat} />
        <sprite material={parts.flareMat} />
      </group>
      <points ref={sparks} geometry={parts.sg} material={parts.sm} frustumCulled={false} />
    </>
  );
};

const CometManager = () => {
  const [comet, setComet] = useState(0);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (visible) return;
    // Rare on purpose: the first one a while after you arrive, then every few minutes
    const quick = new URLSearchParams(window.location.search).has('comet'); // ?comet: show one right away (handy for previews)
    const delay = quick && comet === 0 ? 2500 : comet === 0 ? 25000 + Math.random() * 20000 : 120000 + Math.random() * 120000;
    const t = window.setTimeout(() => { setComet(c => c + 1); setVisible(true); }, delay);
    return () => window.clearTimeout(t);
  }, [visible, comet]);
  return visible ? <Comet key={comet} onDone={() => setVisible(false)} /> : null;
};

// ==========================================
// WORMHOLE: the trip into the game. After the jump to lightspeed you're pulled into a tunnel of
// lensed light (think Interstellar): swirling gas walls, starlight streaming past, an Einstein ring
// and the light at the end. Coming back out runs it in reverse.
// ==========================================
const wormFrag = /* glsl */ `
uniform float uT, uI, uAspect;
varying vec2 vP;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 1.7; a *= 0.5; } return s; }
void main(){
  vec2 p = vP * vec2(uAspect, 1.0);
  float r = length(p);
  float ang = atan(p.y, p.x);
  float z = 0.32 / max(r, 0.015);             // depth down the tunnel
  float t = uT;
  // Angle wrapped to 0..1 and every lookup blended with its neighbour one turn away: no seam
  float w = fract(ang / 6.2831853 + z * 0.045 + t * 0.06);
  float y = z * 0.9 + t * 2.4;
  float gas = mix(fbm(vec2(w * 7.0, y * 0.55)), fbm(vec2((w - 1.0) * 7.0, y * 0.55)), w);
  float fil = pow(mix(fbm(vec2(w * 18.2, y * 0.2) + 4.2), fbm(vec2((w - 1.0) * 18.2, y * 0.2) + 4.2), w), 3.0) * 2.2;
  float sy = floor(z * 2.0 + t * 5.0);
  float streak = smoothstep(0.93, 1.0, mix(vnoise(vec2(w * 160.0, sy)), vnoise(vec2((w - 1.0) * 160.0, sy)), w));
  vec3 blue = vec3(0.22, 0.42, 1.0), violet = vec3(0.62, 0.36, 1.0), gold = vec3(1.0, 0.68, 0.36);
  vec3 col = mix(blue, violet, smoothstep(0.3, 0.8, gas)) * gas * 1.25 + gold * fil * 0.9;
  col += vec3(0.85, 0.92, 1.0) * streak * 1.6;
  col *= smoothstep(0.02, 0.3, r) * (1.0 - smoothstep(1.0, 1.7, r));
  float core = exp(-r * r * 120.0) * 2.2;
  float ring = exp(-pow((r - 0.12 - 0.012 * sin(t * 2.7)) / 0.014, 2.0)) * 0.9;
  col += vec3(1.0, 0.96, 0.9) * core + vec3(0.78, 0.86, 1.0) * ring;
  float a = uI * (0.55 + 0.4 * smoothstep(0.1, 0.9, r));
  gl_FragColor = vec4(col * uI, a);
}`;

const Wormhole = () => {
  const { size } = useThree();
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => new THREE.ShaderMaterial({
    uniforms: { uT: { value: 0 }, uI: { value: 0 }, uAspect: { value: 1 } },
    vertexShader: boomVert, fragmentShader: wormFrag,
    transparent: true, depthTest: false, depthWrite: false,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  }), []);
  const quad = useMemo(() => new THREE.PlaneGeometry(2, 2), []);
  useEffect(() => () => { mat.dispose(); quad.dispose(); }, [mat, quad]);
  useFrame((_, raw) => {
    const dt = Math.min(raw, 0.05);
    // Opens once you're already at lightspeed; closes as you arrive back
    const target = warpDrive.portal > 0.5 && warpDrive.level > 0.55 ? 1 : 0;
    const rate = target > warpDrive.portalLevel ? 1.1 : 0.75;
    warpDrive.portalLevel += (target - warpDrive.portalLevel) * (1 - Math.exp(-rate * dt));
    if (warpDrive.portalLevel < 0.002 && target === 0) warpDrive.portalLevel = 0;
    const I = warpDrive.portalLevel;
    mat.uniforms.uI.value = THREE.MathUtils.smoothstep(I, 0, 1);
    mat.uniforms.uT.value += dt * (0.4 + I * 1.2);
    mat.uniforms.uAspect.value = size.width / size.height;
    if (mesh.current) mesh.current.visible = I > 0.002;
  });
  return <mesh ref={mesh} geometry={quad} material={mat} frustumCulled={false} renderOrder={30} visible={false} />;
};

// Pointer events come from the whole page (the content sits above the canvas), but not during the game
const EventGate = ({ enabled }: { enabled: boolean }) => {
  const setEvents = useThree(s => s.setEvents);
  useEffect(() => { setEvents({ enabled }); }, [enabled, setEvents]);
  return null;
};

const Background3D = () => {
  const { active, launching } = useGame();
  // Keep drawing for a moment after the game appears, so the streaks underneath its fade-in keep moving
  const [asleep, setAsleep] = useState(false);
  useEffect(() => {
    if (!active) { setAsleep(false); return; }
    const t = window.setTimeout(() => setAsleep(true), 750);
    return () => window.clearTimeout(t);
  }, [active]);

  return (
    <div className="fixed inset-0 z-[-1]">
      <Canvas
        // The game has its own renderer, so this one sleeps while it is open
        frameloop={asleep ? 'never' : 'always'}
        camera={{ position: [0, 0, 1], fov: 60 }}
        gl={{ antialias: true, alpha: true }}
        dpr={[1, 2]}
        eventSource={document.getElementById('root') ?? undefined}
        eventPrefix="client"
      >
        <color attach="background" args={['#000000']} />
        <EventGate enabled={!active && !launching} />
        <StarField />
        <Wormhole />
        <CometManager />
        <AsteroidManager />
      </Canvas>
      <div className="absolute inset-0 bg-gradient-to-b from-transparent via-transparent to-black/60 pointer-events-none" />
    </div>
  );
};

export default Background3D;
