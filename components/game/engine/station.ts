import * as THREE from 'three';
import { Assets } from './models';
import { mulberry32 } from './rock';
import { MARKS, makeStationTextures } from './stationTextures';

// =============================================================================================
// THE PERIHELION RELAY — the last comms link to the outer colonies, and where the game begins.
// A procedural orbital port about 1.3 km across the habitat ring (1.8 km across the solar wings):
//
//   • a habitat ring (1.28 km diameter) spinning on six spokes, its walls lit by ~50,000 windows,
//     a glass canopy over a park on its inner face, structural ribs, pipes and greebles;
//   • a non-spinning spine through the hub: forward, a docking module with eight lit hangar mouths
//     (traffic flies in and out) and two docked freighters; at the very front, the armoured VAULT,
//     whose round blast door swings open when the alarm goes off (Dax leaves through it, along +Z);
//   • aft, a long truss with radiators, a 1.76 km solar array, a reactor and the big relay dish.
//
// Everything is merged per material (about 30 draw calls in all), repeats are instanced, and all
// textures are drawn in code (see stationTextures.ts). Lights are cheap: running lights and beacons
// are one Points draw per group with an animated shader; floodlights and the rotating alarm
// beacons light the hull through a small array of "station lights" evaluated only in the station's
// own materials, so no real three.js lights are added (except one, for the vault's red alarm glow).
//
// Station-local axes: +Z points out of the vault bay (toward the asteroid field), Y is up.
// =============================================================================================

export interface Station {
  group: THREE.Group;
  radius: number; // bounding radius
  colliders: { center: THREE.Vector3; radius: number }[]; // spheres in station-local space, coarse, for ship collisions
  anchors: {
    vaultBay: { pos: THREE.Vector3; dir: THREE.Vector3 }; // exit point of the vault bay and the direction a ship flies out
    playerStart: { pos: THREE.Vector3; dir: THREE.Vector3 }; // a good spot for the player's ship near the station, outside colliders
    cameraIntro: { pos: THREE.Vector3; look: THREE.Vector3 }; // establishing shot of the whole station with the vault visible
  };
  update(dt: number, time: number): void; // spin the ring, blink lights, move traffic, animate the alarm
  alarm(on: boolean): void;
  dispose(): void;
}

type RGB = [number, number, number];
const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const TAU = Math.PI * 2;

// ---- Layout -----------------------------------------------------------------------------------
const UVM = 40; // metres per plating tile (geometry UVs are metres / UVM)
const UVS = 1 / UVM;
const RING_R = 640, RING_HH = 30, RING_HW = 60; // ring centre radius, half height (radial), half width (axial)
const RING_SEGS = 36, RING_SUB = 6;
const SPOKES = 6;
const SPIN = 0.035; // rad/s: a turn every three minutes
const OCT = 1 / Math.cos(Math.PI / 8); // octagon circumradius / apothem
const OCT0 = Math.PI / 8; // octagon start angle: flat faces face 0°, 45°, 90°...
const DOCK_AP = 100; // docking module apothem
const VAULT_AP = 74;
const BAY_R = 21;
const VAULT_FRONT = 222; // z of the vault's front face
const HINGE = new THREE.Vector3(37, 0, 228); // the vault door's hinge
const ST_N = 16; // station lights

// Colours (linear)
const C = {
  white: [0.62, 0.63, 0.66] as RGB, light: [0.46, 0.47, 0.5] as RGB, mid: [0.25, 0.26, 0.29] as RGB,
  dark: [0.075, 0.08, 0.09] as RGB, black: [0.03, 0.032, 0.036] as RGB, rust: [0.42, 0.17, 0.06] as RGB,
  navy: [0.06, 0.09, 0.18] as RGB, gold: [0.5, 0.34, 0.09] as RGB, teal: [0.06, 0.25, 0.26] as RGB,
  red: [0.45, 0.05, 0.04] as RGB, yellow: [0.6, 0.42, 0.05] as RGB,
};

// =============================================================================================
// Geometry builder: appends primitives straight into plain arrays (fast; no BufferGeometry per
// part), one builder per material, merged into one mesh at the end.
// =============================================================================================
interface SweepOpts { flat?: boolean; smooth?: boolean; uR?: number; u0?: number; v0?: number; vEdge?: boolean; uRep?: number; vRep?: number }
type V3 = [number, number, number];
const FACES: { n: V3; u: V3; v: V3 }[] = [
  { n: [1, 0, 0], u: [0, 1, 0], v: [0, 0, 1] }, { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  { n: [0, 1, 0], u: [0, 0, 1], v: [1, 0, 0] }, { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] }, { n: [0, 0, -1], u: [0, 1, 0], v: [1, 0, 0] },
];

class Geo {
  p: number[] = []; n: number[] = []; t: number[] = []; c: number[] = []; ix: number[] = [];
  vc = 0;
  private cr = 1; private cg = 1; private cb = 1; private ca = 1;
  constructor(readonly rgba = false, private rand: () => number = mulberry32(7)) {}
  col(r: number, g: number, b: number, a = 1) { this.cr = r; this.cg = g; this.cb = b; this.ca = a; return this; }
  rgb(c: RGB, k = 1) { return this.col(c[0] * k, c[1] * k, c[2] * k); }
  tone(c: RGB, j = 0.07) { return this.rgb(c, 1 + (this.rand() * 2 - 1) * j); }

  v(m: THREE.Matrix4 | null, x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, w: number) {
    if (m) {
      const e = m.elements;
      const X = e[0] * x + e[4] * y + e[8] * z + e[12], Y = e[1] * x + e[5] * y + e[9] * z + e[13], Z = e[2] * x + e[6] * y + e[10] * z + e[14];
      const NX = e[0] * nx + e[4] * ny + e[8] * nz, NY = e[1] * nx + e[5] * ny + e[9] * nz, NZ = e[2] * nx + e[6] * ny + e[10] * nz;
      const l = 1 / (Math.sqrt(NX * NX + NY * NY + NZ * NZ) || 1);
      this.p.push(X, Y, Z); this.n.push(NX * l, NY * l, NZ * l);
    } else { this.p.push(x, y, z); this.n.push(nx, ny, nz); }
    this.t.push(u, w);
    if (this.rgba) this.c.push(this.cr, this.cg, this.cb, this.ca); else this.c.push(this.cr, this.cg, this.cb);
    return this.vc++;
  }
  quad(a: number, b: number, c: number, d: number) { this.ix.push(a, b, c, a, c, d); }

  // Four corners, counter-clockwise seen from the front. uv: explicit rect, or metric (null)
  quad4(m: THREE.Matrix4 | null, A: V3, B: V3, Cc: V3, D: V3, uv: [number, number, number, number] | null = null) {
    const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2];
    const vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1); nx *= l; ny *= l; nz *= l;
    let r = uv;
    if (!r) { const ou = this.rand(), ov = this.rand(); r = [ou, ov, ou + Math.hypot(ux, uy, uz) * UVS, ov + Math.hypot(vx, vy, vz) * UVS]; }
    const a = this.v(m, A[0], A[1], A[2], nx, ny, nz, r[0], r[1]);
    const b = this.v(m, B[0], B[1], B[2], nx, ny, nz, r[2], r[1]);
    const c = this.v(m, Cc[0], Cc[1], Cc[2], nx, ny, nz, r[2], r[3]);
    const d = this.v(m, D[0], D[1], D[2], nx, ny, nz, r[0], r[3]);
    this.quad(a, b, c, d);
  }

  // Centred box. uv: metres scale, or 'unit' (0..1 per face). inside: faces point inward (a room); skip: a face index
  box(m: THREE.Matrix4 | null, sx: number, sy: number, sz: number, uv: number | 'unit' = UVS, inside = false, skip = -1) {
    const h = [sx / 2, sy / 2, sz / 2];
    const ou = this.rand(), ov = this.rand();
    for (let f = 0; f < 6; f++) {
      if (f === skip) continue;
      const F = FACES[f];
      const hn = Math.abs(F.n[0]) * h[0] + Math.abs(F.n[1]) * h[1] + Math.abs(F.n[2]) * h[2];
      const hu = Math.abs(F.u[0]) * h[0] + Math.abs(F.u[1]) * h[1] + Math.abs(F.u[2]) * h[2];
      const hv = Math.abs(F.v[0]) * h[0] + Math.abs(F.v[1]) * h[1] + Math.abs(F.v[2]) * h[2];
      const s = inside ? -1 : 1;
      const corner = (cu: number, cv: number) => {
        const x = F.n[0] * hn + F.u[0] * hu * cu + F.v[0] * hv * cv;
        const y = F.n[1] * hn + F.u[1] * hu * cu + F.v[1] * hv * cv;
        const z = F.n[2] * hn + F.u[2] * hu * cu + F.v[2] * hv * cv;
        const u = uv === 'unit' ? (cu + 1) / 2 : ou + (cu + 1) * hu * uv;
        const w = uv === 'unit' ? (cv + 1) / 2 : ov + (cv + 1) * hv * uv;
        return this.v(m, x, y, z, F.n[0] * s, F.n[1] * s, F.n[2] * s, u, w);
      };
      const a = corner(-1, -1), b = corner(1, -1), c = corner(1, 1), d = corner(-1, 1);
      if (inside) this.quad(a, d, c, b); else this.quad(a, b, c, d);
    }
  }

  // A plate with bevelled edges: base w x h at z = 0, top inset by `inset` at z = d (no bottom face)
  slab(m: THREE.Matrix4 | null, w: number, h: number, d: number, inset: number) {
    const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2, i = inset;
    const B: V3[] = [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]];
    const T: V3[] = [[x0 + i, y0 + i, d], [x1 - i, y0 + i, d], [x1 - i, y1 - i, d], [x0 + i, y1 - i, d]];
    this.quad4(m, T[0], T[1], T[2], T[3]);
    for (let k = 0; k < 4; k++) { const k1 = (k + 1) % 4; this.quad4(m, B[k], B[k1], T[k1], T[k]); }
  }

  // Sweep a polyline profile of (r, z) points around local Z, from angle a0 to a1. Profiles run so
  // that (dz, -dr) is the outward normal of each edge. Every edge is its own strip (hard edges)
  // unless `smooth`; `flat` gives faceted sides (octagons).
  sweep(m: THREE.Matrix4 | null, pts: number[], a0: number, a1: number, segs: number, o: SweepOpts = {}) {
    const np = pts.length / 2;
    const en: number[] = [], el: number[] = [];
    for (let e = 0; e < np - 1; e++) {
      const dr = pts[e * 2 + 2] - pts[e * 2], dz = pts[e * 2 + 3] - pts[e * 2 + 1];
      const l = Math.hypot(dr, dz) || 1;
      en.push(dz / l, -dr / l); el.push(l);
    }
    const closed = np > 2 && pts[0] === pts[np * 2 - 2] && pts[1] === pts[np * 2 - 1];
    const pn = (e: number, end: boolean): [number, number] => {
      if (!o.smooth) return [en[e * 2], en[e * 2 + 1]];
      let o2 = end ? e + 1 : e - 1;
      if (o2 < 0) o2 = closed ? np - 2 : -1;
      if (o2 > np - 2) o2 = closed ? 0 : -1;
      if (o2 < 0) return [en[e * 2], en[e * 2 + 1]];
      const x = en[e * 2] + en[o2 * 2], y = en[e * 2 + 1] + en[o2 * 2 + 1];
      const l = Math.hypot(x, y) || 1;
      return [x / l, y / l];
    };
    let vacc = 0;
    for (let e = 0; e < np - 1; e++) {
      const r0 = pts[e * 2], z0 = pts[e * 2 + 1], r1 = pts[e * 2 + 2], z1 = pts[e * 2 + 3];
      const len = el[e];
      const uR = o.uR ?? (r0 + r1) / 2;
      const [nr0, nz0] = pn(e, false), [nr1, nz1] = pn(e, true);
      let v0: number, v1: number;
      if (o.vRep !== undefined) { v0 = 0; v1 = o.vRep; }
      else if (o.vEdge) { v0 = o.v0 ?? 0; v1 = v0 + len * UVS; }
      else { v0 = (o.v0 ?? 0) + vacc * UVS; v1 = v0 + len * UVS; }
      vacc += len;
      for (let s = 0; s < segs; s++) {
        const tA = a0 + ((a1 - a0) * s) / segs, tB = a0 + ((a1 - a0) * (s + 1)) / segs;
        const nA = o.flat ? (tA + tB) / 2 : tA, nB = o.flat ? (tA + tB) / 2 : tB;
        const uA = o.uRep !== undefined ? (s / segs) * o.uRep : (tA - a0) * uR * UVS + (o.u0 ?? 0);
        const uB = o.uRep !== undefined ? ((s + 1) / segs) * o.uRep : (tB - a0) * uR * UVS + (o.u0 ?? 0);
        const cA = Math.cos(tA), sA = Math.sin(tA), cB = Math.cos(tB), sB = Math.sin(tB);
        const cnA = Math.cos(nA), snA = Math.sin(nA), cnB = Math.cos(nB), snB = Math.sin(nB);
        const i0 = this.v(m, r0 * cA, r0 * sA, z0, nr0 * cnA, nr0 * snA, nz0, uA, v0);
        const i1 = this.v(m, r0 * cB, r0 * sB, z0, nr0 * cnB, nr0 * snB, nz0, uB, v0);
        const i2 = this.v(m, r1 * cB, r1 * sB, z1, nr1 * cnB, nr1 * snB, nz1, uB, v1);
        const i3 = this.v(m, r1 * cA, r1 * sA, z1, nr1 * cnA, nr1 * snA, nz1, uA, v1);
        this.quad(i0, i1, i2, i3);
      }
    }
  }

  // A (possibly tapered) tube from a to b
  tube(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, sides: number, caps = false, o: SweepOpts = {}) {
    const m = frameAlong(a, b);
    const len = a.distanceTo(b);
    this.sweep(m, caps ? [0, 0, r0, 0, r1, len, 0, len] : [r0, 0, r1, len], 0, TAU, sides, o);
  }

  // A lit room seen through its open +z side (x wide, y tall, z deep), with explicit UVs per wall
  room(m: THREE.Matrix4, w: number, h: number, d: number) {
    const x = w / 2, y = h / 2, z = d / 2;
    this.quad4(m, [-x, -y, -z], [x, -y, -z], [x, y, -z], [-x, y, -z], [0, 0, 1, 1]); // back
    this.quad4(m, [-x, -y, z], [-x, -y, -z], [-x, y, -z], [-x, y, z], [0, 0, 1, 1]); // left
    this.quad4(m, [x, -y, -z], [x, -y, z], [x, y, z], [x, y, -z], [0, 0, 1, 1]); // right
    this.quad4(m, [-x, -y, z], [x, -y, z], [x, -y, -z], [-x, -y, -z], [0, 0.01, 1, 0.12]); // floor
    this.quad4(m, [-x, y, -z], [x, y, -z], [x, y, z], [-x, y, z], [0, 0.93, 1, 0.99]); // ceiling
  }

  // Append a temporary three.js geometry (disposed afterwards)
  temp(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, uvScale = 1) { this.geometry(g, m, uvScale); g.dispose(); }

  geometry(g: THREE.BufferGeometry, m: THREE.Matrix4 | null, uvScale = 1) {
    const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
    const base = this.vc;
    for (let k = 0; k < P.count; k++) {
      this.v(m, P.getX(k), P.getY(k), P.getZ(k), N.getX(k), N.getY(k), N.getZ(k), U ? U.getX(k) * uvScale : 0, U ? U.getY(k) * uvScale : 0);
    }
    if (g.index) { const I = g.index; for (let k = 0; k < I.count; k++) this.ix.push(base + I.getX(k)); }
    else for (let k = 0; k < P.count; k++) this.ix.push(base + k);
  }

  build() {
    if (!this.vc) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, this.rgba ? 4 : 3));
    g.setIndex(this.vc > 65535 ? new THREE.Uint32BufferAttribute(this.ix, 1) : new THREE.Uint16BufferAttribute(this.ix, 1));
    g.computeBoundingSphere();
    this.p = []; this.n = []; this.t = []; this.c = []; this.ix = [];
    return g;
  }
}

// Matrix helpers (build time only)
const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3();
function frameAlong(a: THREE.Vector3, b: THREE.Vector3) {
  _z.subVectors(b, a).normalize();
  _x.set(0, 1, 0);
  if (Math.abs(_z.y) > 0.9) _x.set(1, 0, 0);
  _x.cross(_z).normalize();
  _y.crossVectors(_z, _x);
  return new THREE.Matrix4().makeBasis(_x, _y, _z).setPosition(a);
}
// A frame at angle `th` around the station axis, radius r, height z: x radial, y tangential, z axial
function polar(th: number, r: number, z: number, roll = 0) {
  const m = new THREE.Matrix4().makeRotationZ(th);
  if (roll) m.multiply(new THREE.Matrix4().makeRotationX(roll));
  return m.setPosition(r * Math.cos(th), r * Math.sin(th), z);
}
const at = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
// Frame whose +Z looks along `dir` (unit), with +Y as close to `up` as possible
function facing(pos: THREE.Vector3, dir: THREE.Vector3, up = new THREE.Vector3(0, 1, 0)) {
  const z = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(up, z);
  if (x.lengthSq() < 1e-6) x.set(1, 0, 0);
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos);
}
const vec = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// =============================================================================================
// Lights: one Points cloud per group, animated in the shader
// mode 0 steady · 1 blink · 2 strobe · 3 rotating alarm beacon · 4 alarm-only flash · 5 dark in alarm · 6 chase
// =============================================================================================
class LightSet {
  p: number[] = []; c: number[] = []; s: number[] = []; q: number[] = []; ax: number[] = [];
  add(x: number, y: number, z: number, col: RGB, size: number, mode = 0, a = 1, b = 0, duty = 0.5, axis: V3 = [0, 1, 0]) {
    this.p.push(x, y, z); this.c.push(col[0], col[1], col[2]); this.s.push(size); this.q.push(mode, a, b, duty); this.ax.push(axis[0], axis[1], axis[2]);
  }
  addV(v: THREE.Vector3, col: RGB, size: number, mode = 0, a = 1, b = 0, duty = 0.5, axis: V3 = [0, 1, 0]) { this.add(v.x, v.y, v.z, col, size, mode, a, b, duty, axis); }
  get count() { return this.s.length; }
  build(mat: THREE.ShaderMaterial, dynamic = false) {
    const g = new THREE.BufferGeometry();
    const pos = new THREE.Float32BufferAttribute(this.p, 3);
    if (dynamic) pos.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pos);
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('aSize', new THREE.Float32BufferAttribute(this.s, 1));
    g.setAttribute('aMode', new THREE.Float32BufferAttribute(this.q, 4));
    g.setAttribute('aAxis', new THREE.Float32BufferAttribute(this.ax, 3));
    g.computeBoundingSphere();
    const pts = new THREE.Points(g, mat);
    pts.renderOrder = 5;
    return pts;
  }
}

const lightVert = /* glsl */ `
uniform float uTime, uAlarm, uScale, uMinPx;
attribute vec3 aColor;
attribute float aSize;
attribute vec4 aMode;
attribute vec3 aAxis;
varying vec3 vCol;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec4 mv = viewMatrix * wp;
  gl_Position = projectionMatrix * mv;
  float mode = aMode.x;
  float f = fract(uTime / aMode.y + aMode.z);
  float I = 1.0;
  vec3 col = aColor;
  if (mode > 0.5 && mode < 1.5) {
    I = 0.03 + smoothstep(0.0, 0.015, f) * (1.0 - smoothstep(aMode.w, aMode.w + 0.03, f));
  } else if (mode > 1.5 && mode < 2.5) {
    I = 0.02 + 2.2 * (exp(-f * 70.0) + exp(-abs(f - 0.1) * 70.0));
  } else if (mode > 2.5 && mode < 3.5) {
    vec3 A = normalize(mat3(modelMatrix) * aAxis);
    vec3 ref = abs(A.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 e1 = normalize(cross(A, ref));
    vec3 e2 = cross(A, e1);
    float ph = uTime * aMode.y + aMode.z;
    vec3 beam = cos(ph) * e1 + sin(ph) * e2;
    float k = abs(dot(beam, normalize(cameraPosition - wp.xyz)));
    I = uAlarm * (0.45 + 6.0 * pow(k, 14.0));
  } else if (mode > 3.5 && mode < 4.5) {
    I = uAlarm * (0.08 + step(f, aMode.w));
  } else if (mode > 4.5 && mode < 5.5) {
    I = 1.0 - uAlarm;
  } else if (mode > 5.5) {
    I = 0.1 + 1.7 * exp(-f * 8.0);
    col = mix(col, vec3(4.0, 0.3, 0.12), uAlarm);
  }
  float px = aSize * uScale / max(1.0, -mv.z);
  float draw = clamp(px, uMinPx, 90.0);
  I *= max(px / draw, 0.22);
  gl_PointSize = draw * 4.0;
  vCol = col * I;
  if (I < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}`;
const lightFrag = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(q, q);
  if (d2 > 1.0) discard;
  gl_FragColor = vec4(vCol * (exp(-d2 * 36.0) + exp(-d2 * 7.0) * 0.1), 1.0);
}`;

// =============================================================================================
// Station lights: floodlights and alarm beacons that light the hull (station materials only)
// =============================================================================================
interface StUniforms {
  uStPos: { value: THREE.Vector3[] }; uStDir: { value: THREE.Vector3[] }; uStCol: { value: THREE.Vector4[] }; uStCone: { value: THREE.Vector4[] };
  uStMacro: { value: THREE.Texture };
}
function stationShader(mat: THREE.MeshStandardMaterial, u: StUniforms, key: string, macro = true) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vStWorld;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 stWp = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          stWp = instanceMatrix * stWp;
        #endif
        vStWorld = (modelMatrix * stWp).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        #define ST_N ${ST_N}
        varying vec3 vStWorld;
        uniform vec3 uStPos[ST_N];
        uniform vec3 uStDir[ST_N];
        uniform vec4 uStCol[ST_N];
        uniform vec4 uStCone[ST_N];
        uniform sampler2D uStMacro;`)
      .replace('#include <map_fragment>', macro ? `#include <map_fragment>
        #ifdef USE_MAP
          float stMac = texture2D(uStMacro, vMapUv * 0.073).r;
          diffuseColor.rgb *= 0.86 + 0.28 * stMac;
        #endif` : '#include <map_fragment>')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        {
          vec3 stN = inverseTransformDirection(normal, viewMatrix);
          vec3 stV = normalize(cameraPosition - vStWorld);
          float stSh = exp2(10.0 * (1.0 - material.roughness) + 1.0);
          for (int stI = 0; stI < ST_N; stI++) {
            vec4 stC = uStCol[stI];
            if (stC.w <= 0.0) continue;
            vec3 stL = uStPos[stI] - vStWorld;
            float stD = length(stL);
            if (stD > stC.w) continue;
            stL /= max(stD, 0.001);
            float stCos = dot(-stL, uStDir[stI]);
            stCos = uStCone[stI].z > 0.5 ? abs(stCos) : stCos;
            float stSpot = smoothstep(uStCone[stI].x, uStCone[stI].y, stCos);
            float stFall = 1.0 - stD / stC.w;
            float stNdl = max(dot(stN, stL), 0.0);
            vec3 stIrr = stC.rgb * (stSpot * stFall * stFall * stNdl);
            reflectedLight.directDiffuse += stIrr * BRDF_Lambert(material.diffuseColor);
            vec3 stH = normalize(stL + stV);
            reflectedLight.directSpecular += stIrr * material.specularColor * pow(max(dot(stN, stH), 0.0), stSh) * (stSh + 8.0) * 0.04;
          }
        }`);
  };
  mat.customProgramCacheKey = () => 'perihelion-station-' + key;
}

// =============================================================================================
// Build
// =============================================================================================
export function buildStation(a: Assets): Station;
export function buildStation(a: Assets, pause: () => Promise<void>): Promise<Station>;
export function buildStation(a: Assets, pause?: () => Promise<void>): Station | Promise<Station> {
  const steps = construct(a);
  if (!pause) {
    let r = steps.next();
    while (!r.done) r = steps.next();
    return r.value;
  }
  return (async () => {
    let r = steps.next();
    while (!r.done) { await pause(); r = steps.next(); }
    return r.value;
  })();
}

function* construct(a: Assets): Generator<void, Station, void> {
  const t0 = performance.now();
  const rand = mulberry32(1977);
  const rnd = (lo: number, hi: number) => lo + rand() * (hi - lo);
  const disposables: { dispose: () => void }[] = [];
  const group = new THREE.Group();
  group.name = 'perihelion-relay';

  const tex = makeStationTextures();
  disposables.push(...tex.all);
  tex.windows.repeat.set(UVM / 256, UVM / 64);
  tex.canopy.repeat.set(UVM / 64, UVM / 64);
  tex.solar.repeat.set(UVM / 16, UVM / 16);
  tex.radiator.repeat.set(3, 1);
  tex.radiatorGlow.repeat.set(3, 1);
  tex.bay.repeat.set(1, 1);
  const tBuildTex = performance.now() - t0;
  yield;

  // ---- Materials ------------------------------------------------------------------------------
  const st: StUniforms = {
    uStPos: { value: Array.from({ length: ST_N }, () => new THREE.Vector3()) },
    uStDir: { value: Array.from({ length: ST_N }, () => new THREE.Vector3(0, 0, -1)) },
    uStCol: { value: Array.from({ length: ST_N }, () => new THREE.Vector4(0, 0, 0, 0)) },
    uStCone: { value: Array.from({ length: ST_N }, () => new THREE.Vector4(-2, -1, 0, 0)) },
    uStMacro: { value: tex.macro },
  };
  const std = (p: THREE.MeshStandardMaterialParameters, key: string, macro = true) => {
    const m = new THREE.MeshStandardMaterial(p);
    stationShader(m, st, key, macro);
    disposables.push(m);
    return m;
  };
  const plating = { map: tex.plateMap, normalMap: tex.plateNormal, roughnessMap: tex.plateRM, metalnessMap: tex.plateRM, roughness: 1, metalness: 1, vertexColors: true };
  const hullMat = std({ ...plating, envMapIntensity: 1.15, normalScale: new THREE.Vector2(1.1, 1.1) }, 'hull');
  const habMat = std({ ...plating, envMapIntensity: 1.15, emissiveMap: tex.windows, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 3.4 }, 'hab');
  const canopyMat = std({ color: 0x0b1216, metalness: 1, roughness: 0.12, envMapIntensity: 1.6, emissiveMap: tex.canopy, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 2.8, vertexColors: true }, 'canopy', false);
  const solarMat = std({ map: tex.solar, metalness: 0.35, roughness: 0.26, envMapIntensity: 2.4, vertexColors: true }, 'solar', false);
  const radMat = std({ map: tex.radiator, metalness: 0.2, roughness: 0.55, envMapIntensity: 0.9, emissiveMap: tex.radiatorGlow, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.6, vertexColors: true }, 'rad', false);
  const hangarMat = std({ map: tex.hangar, color: 0x8a8f99, metalness: 0.3, roughness: 0.6, emissiveMap: tex.hangar, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.6, vertexColors: true }, 'hangar', false);
  const vaultBayMat = std({ map: tex.bay, color: 0x8a8f99, metalness: 0.4, roughness: 0.5, emissiveMap: tex.bay, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 1.5, vertexColors: true }, 'vbay', false);
  const marksMat = std({ map: tex.marks, emissiveMap: tex.marks, emissive: new THREE.Color(0.32, 0.32, 0.32), metalness: 0.1, roughness: 0.55, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }, 'marks', false);
  const hazardMat = std({ map: tex.hazard, metalness: 0.1, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6, vertexColors: true }, 'hazard', false);
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true });
  const fxMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
  const beamMat = fxMat.clone();
  const lightMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uAlarm: { value: 0 }, uScale: { value: 800 }, uMinPx: { value: 1.6 } },
    vertexShader: lightVert, fragmentShader: lightFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  disposables.push(glowMat, fxMat, beamMat, lightMat);

  // ---- Builders ----
  const g = (rgba = false) => new Geo(rgba, mulberry32(Math.floor(rand() * 1e9)));
  const S = { hull: g(), hab: g(), solar: g(), rad: g(), hangar: g(), vbay: g(), glow: g(), marks: g(), hazard: g(), fx: g(true) };
  const R = { hull: g(), hab: g(), canopy: g(), glow: g(), marks: g() };
  const D = { hull: g(), hazard: g(), glow: g() };
  const LS = new LightSet(); // static lights
  const LR = new LightSet(); // ring lights
  const colliders: Station['colliders'] = [];
  const col = (x: number, y: number, z: number, r: number) => { const c = { center: new THREE.Vector3(x, y, z), radius: r }; colliders.push(c); return c; };

  // Light presets
  const WARM: RGB = [2.4, 1.8, 1.1], COOL: RGB = [1.4, 1.9, 2.8], REDL: RGB = [5, 0.35, 0.18], GREENL: RGB = [0.3, 4, 0.9], STROBE: RGB = [6, 6, 7], AMBER: RGB = [4, 2, 0.4], CYAN: RGB = [0.6, 3, 5];

  // =============================================================================================
  // 1. The habitat ring (spins)
  // =============================================================================================
  const ring = new THREE.Group();
  ring.name = 'ring';
  group.add(ring);
  const ro = RING_R + RING_HH, ri = RING_R - RING_HH, w = RING_HW;
  const segA = TAU / RING_SEGS;
  for (let s = 0; s < RING_SEGS; s++) {
    const a0 = s * segA, a1 = a0 + segA;
    const swp = (geo: Geo, pts: number[], o: SweepOpts = {}) => geo.sweep(null, pts, a0, a1, RING_SUB, o);
    const uo = rand() * 10, wo = rand() * 1.4; // plating and window offsets, different for every segment
    const paint = rand() < 0.75 ? C.white : C.light;
    R.hull.tone(paint, 0.04);
    swp(R.hull, [ro, -w + 4, ro, w - 4], { u0: uo });
    swp(R.hull, [ro, w - 4, ro - 4, w], { u0: uo });
    swp(R.hull, [RING_R + 3, w, RING_R + 3, w + 4, RING_R - 3, w + 4, RING_R - 3, w], { u0: uo });
    swp(R.hull, [ri + 4, w, ri, w - 4, ri, 40, ri + 6, 36], { u0: uo });
    swp(R.hull, [ri + 6, -36, ri, -40, ri, -w + 4, ri + 4, -w], { u0: uo });
    swp(R.hull, [RING_R - 3, -w, RING_R - 3, -w - 4, RING_R + 3, -w - 4, RING_R + 3, -w], { u0: uo });
    swp(R.hull, [ro - 4, -w, ro, -w + 4], { u0: uo });
    // Window walls (decks counted from each edge)
    R.hab.tone(paint, 0.03);
    swp(R.hab, [ro - 4, w, RING_R + 3, w], { uR: RING_R, u0: wo * 8, vEdge: true, v0: 0.02 });
    swp(R.hab, [RING_R - 3, w, ri + 4, w], { uR: RING_R, u0: wo * 8 + 3.1, vEdge: true, v0: 1.4 });
    swp(R.hab, [ri + 4, -w, RING_R - 3, -w], { uR: RING_R, u0: wo * 8 + 5.3, vEdge: true, v0: 0.6 });
    swp(R.hab, [RING_R + 3, -w, ro - 4, -w], { uR: RING_R, u0: wo * 8 + 7.7, vEdge: true, v0: 2.1 });
    // Glass canopy over the park
    R.canopy.col(1, 1, 1);
    swp(R.canopy, [ri + 6, 36, ri + 6, -36], { uR: ri + 6, u0: rand() * 20 });

    // Rib at the start of the segment: a frame around the whole section
    R.hull.tone(C.mid, 0.05);
    R.hull.box(polar(a0, ro + 1.5, 0), 3, 5, 2 * w + 8);
    R.hull.box(polar(a0, ri - 1.5, 0), 3, 5, 2 * w + 8);
    R.hull.box(polar(a0, RING_R, w + 5.5), ro - ri + 6, 5, 3);
    R.hull.box(polar(a0, RING_R, -w - 5.5), ro - ri + 6, 5, 3);
    // Light ribs between
    for (const f of [0.34, 0.67]) R.hull.box(polar(a0 + segA * f, ro + 0.7, 0), 1.4, 2, 2 * w - 4);

    // Outer-face greebles: plant, tanks, hatches
    for (let k = 0; k < 26; k++) {
      const th = a0 + segA * rnd(0.06, 0.94);
      const z = rnd(-w + 8, w - 8);
      const hgt = rnd(0.8, 4.5), tw = rnd(3, 16), az = rnd(3, 16);
      R.hull.tone(rand() < 0.55 ? C.light : rand() < 0.6 ? C.mid : C.dark, 0.06);
      R.hull.box(polar(th, ro + hgt / 2, z), hgt, tw, az);
    }
    for (let k = 0; k < 2; k++) {
      const th = a0 + segA * rnd(0.15, 0.85);
      R.hull.tone(rand() < 0.5 ? C.white : C.light);
      const z = rnd(-25, 25), hgt = rnd(5, 9);
      R.hull.slab(polar(th, ro, z, 0).multiply(new THREE.Matrix4().makeRotationY(Math.PI / 2)), rnd(18, 30), rnd(14, 26), hgt, 2);
    }
    // Side-wall equipment between the window decks (on the ledge)
    for (let k = 0; k < 6; k++) {
      const th = a0 + segA * rnd(0.08, 0.92), side = rand() < 0.5 ? 1 : -1;
      R.hull.tone(C.mid);
      R.hull.box(polar(th, RING_R, side * (w + 5 + 0.75)), 5, rnd(3, 9), 1.5);
    }
    // Running lights along the rims
    for (let k = 0; k < 8; k++) {
      const th = a0 + (segA * (k + 0.5)) / 8;
      const c = Math.cos(th), sn = Math.sin(th);
      for (const side of [1, -1]) {
        const blink = k === 3;
        LR.add(c * (ro - 1.2), sn * (ro - 1.2), side * (w - 0.6), blink ? STROBE : WARM, blink ? 2.6 : 1.5, blink ? 2 : 0, 2.2, rand(), 0.5);
        if (k % 2 === 0) LR.add(c * (ri + 1.2), sn * (ri + 1.2), side * (w - 0.6), COOL, 1.2);
      }
    }
    // Aviation lights on the rib tips
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    for (const side of [1, -1]) LR.add(c0 * (ro + 3.4), s0 * (ro + 3.4), side * (w + 6), REDL, 2.6, 1, 1.7, (s % 4) * 0.25, 0.14);
    LR.add(c0 * (RING_R + 3.5), s0 * (RING_R + 3.5), w + 7.2, AMBER, 1.6);
  }
  // Conduits running right round the outer face
  for (const [zc, rp, h] of [[-44, 1.3, 1.6], [-14, 2.1, 2.4], [14, 2.1, 2.4], [44, 1.3, 1.6]] as [number, number, number][]) {
    const pts: number[] = [];
    for (let k = 0; k <= 8; k++) { const f = (k / 8) * TAU; pts.push(ro + h + Math.cos(f) * rp, zc + Math.sin(f) * rp); }
    R.hull.tone(C.mid);
    R.hull.sweep(null, pts, 0, TAU, RING_SEGS * RING_SUB, { smooth: true });
  }
  // Ring name boards: PERIHELION RELAY, three times round the front wall
  for (const thc of [Math.PI / 6, (5 * Math.PI) / 6, (3 * Math.PI) / 2]) {
    const span = 240 / RING_R, r0 = RING_R - 15, r1 = RING_R + 15, z = w + 7.7, n = 24;
    const [u0, v0, u1, v1] = MARKS.name;
    for (let k = 0; k < n; k++) {
      const ta = thc - span / 2 + (span * k) / n, tb = ta + span / n;
      const ua = u0 + ((u1 - u0) * k) / n, ub = u0 + ((u1 - u0) * (k + 1)) / n;
      R.marks.quad4(null, [r1 * Math.cos(ta), r1 * Math.sin(ta), z], [r1 * Math.cos(tb), r1 * Math.sin(tb), z], [r0 * Math.cos(tb), r0 * Math.sin(tb), z], [r0 * Math.cos(ta), r0 * Math.sin(ta), z], [ua, v0, ub, v1]);
    }
    // backing plate and floodlight bars under the board
    R.hull.tone(C.dark);
    for (let k = 0; k < 6; k++) R.hull.box(polar(thc - span / 2 + (span * (k + 0.5)) / 6, RING_R, w + 6.2), 28, 6, 1.4);
    for (let k = 0; k < 5; k++) {
      const th = thc - span / 2 + (span * (k + 0.5)) / 5;
      R.glow.col(2.6, 2.4, 2.1);
      R.glow.box(polar(th, r1 + 1.2, z + 0.3), 0.6, 10, 0.6);
    }
  }
  yield;

  // ---- Spokes ----
  const spokeCols: { c: { center: THREE.Vector3; radius: number }; r: number; th: number; z: number }[] = [];
  for (let k = 0; k < SPOKES; k++) {
    const th = (k / SPOKES) * TAU;
    const c = Math.cos(th), sn = Math.sin(th);
    const P = (r: number, z = 0) => vec(c * r, sn * r, z);
    R.hull.tone(C.white, 0.03);
    R.hull.tube(P(86), P(ri + 1), 9, 9, 18, false, { u0: rand() });
    for (let r = 120; r < ri - 20; r += 62) { R.hull.tone(C.mid); R.hull.tube(P(r), P(r + 4), 11.6, 11.6, 18, true); }
    for (const zs of [-17, 17]) {
      R.hull.tone(C.light);
      R.hull.tube(P(96, zs), P(ri + 1, zs), 3.4, 3.4, 10);
      for (let r = 120; r < ri - 20; r += 62) { R.hull.tone(C.dark); R.hull.box(polar(th, r + 2, zs / 2), 2.5, 2.5, 17); }
    }
    // Junctions
    R.hull.tone(C.light);
    R.hull.box(polar(th, ri - 14, 0), 28, 46, 56);
    R.hull.tone(C.mid);
    R.hull.box(polar(th, ri - 2, 0), 6, 54, 64);
    R.hull.tone(C.light);
    R.hull.box(polar(th, 94, 0), 18, 32, 46);
    // A lit corridor stripe down the spoke and lights at both ends
    R.glow.col(2.4, 1.9, 1.2);
    R.glow.box(polar(th, (100 + ri) / 2, 9.15), ri - 110, 1.0, 0.35);
    for (let r = 140; r < ri - 30; r += 46) LR.addV(P(r, -9.6), COOL, 1.3);
    for (const z of [-28, 28]) LR.addV(P(ri - 28, z), REDL, 2.2, 1, 1.9, k * 0.13, 0.15);
    for (let r = 120; r <= 600; r += 40) {
      const cc = col(c * r, sn * r, 0, 24);
      spokeCols.push({ c: cc, r, th, z: 0 });
    }
  }
  // Elevator cars (instanced, they ride the shafts)
  const carGeo = (() => { const gg = new Geo(); gg.rgb(C.white); gg.box(null, 10, 8, 8); gg.rgb(C.dark); gg.box(at(0, 0, 4.2), 8.5, 6, 0.6); return gg.build()!; })();
  const carGlowGeo = (() => { const gg = new Geo(); gg.col(2.6, 2.0, 1.3); gg.box(at(0, 0, 4.4), 7, 1.2, 0.4); gg.box(at(0, 0, -4.4), 7, 1.2, 0.4); return gg.build()!; })();
  disposables.push(carGeo, carGlowGeo);
  const CARS = SPOKES * 2;
  const cars = new THREE.InstancedMesh(carGeo, hullMat, CARS);
  const carGlow = new THREE.InstancedMesh(carGlowGeo, glowMat, CARS);
  cars.frustumCulled = carGlow.frustumCulled = false;
  ring.add(cars, carGlow);

  // ---- Hub drum (spins with the ring) ----
  {
    R.hull.tone(C.light);
    R.hull.sweep(null, [56, -80, 78, -74, 85, -70, 85, -62], 0, TAU, 40);
    R.hull.sweep(null, [85, 62, 85, 70, 78, 74, 56, 80], 0, TAU, 40);
    R.hull.tone(C.mid);
    R.hull.sweep(null, [85, -62, 89, -60, 89, -50, 85, -48], 0, TAU, 40);
    R.hull.sweep(null, [85, 48, 89, 50, 89, 60, 85, 62], 0, TAU, 40);
    R.hab.tone(C.white, 0.02);
    R.hab.sweep(null, [85, -48, 85, 48], 0, TAU, 40, { uR: 85, u0: 2.2 });
    for (let k = 0; k < 12; k++) {
      const th = (k / 12) * TAU + Math.PI / 12;
      R.hull.tone(C.mid);
      R.hull.box(polar(th, 86.6, 0), 3.2, 4, 96);
      LR.add(Math.cos(th) * 89.5, Math.sin(th) * 89.5, 55, WARM, 1.4);
      LR.add(Math.cos(th) * 89.5, Math.sin(th) * 89.5, -55, WARM, 1.4);
    }
    col(0, 0, -50, 100); col(0, 0, 0, 100); col(0, 0, 50, 100);
  }
  yield;

  // =============================================================================================
  // 2. The spine (does not spin): bearings, docking module, vault
  // =============================================================================================
  // Bearings: a lit groove marks where the spinning hub meets the fixed spine
  for (const s of [1, -1]) {
    S.hull.tone(C.dark);
    S.hull.sweep(null, s > 0 ? [50, 79, 62, 81, 62, 92, 48, 95] : [48, -95, 62, -92, 62, -81, 50, -79], 0, TAU, 40);
    S.glow.col(0.7, 2.6, 3.8);
    S.glow.sweep(null, s > 0 ? [62.3, 84, 62.3, 88] : [62.3, -88, 62.3, -84], 0, TAU, 40);
  }
  S.hull.tone(C.mid);
  S.hull.sweep(null, [48, -96, 48, 96], 0, TAU, 32);

  // ---- Docking module: an octagon with a lit hangar in each face ----
  const DZ0 = 104, DZ1 = 150, HZ = 127, HW = 40, HH = 20, HD = 34;
  S.hull.tone(C.white, 0.03);
  S.hull.sweep(null, [52, 96, DOCK_AP * OCT, DZ0], OCT0, OCT0 + TAU, 8, { flat: true });
  S.hull.sweep(null, [DOCK_AP * OCT, DZ1, 86 * OCT, 158, 60, 158], OCT0, OCT0 + TAU, 8, { flat: true });
  const faceW = 2 * DOCK_AP * Math.tan(Math.PI / 8);
  const hangarMouths: { n: THREE.Vector3; mouth: THREE.Vector3; inside: THREE.Vector3; t: THREE.Vector3 }[] = [];
  for (let k = 0; k < 8; k++) {
    const ph = (k / 8) * TAU;
    const n = vec(Math.cos(ph), Math.sin(ph), 0), t = vec(-Math.sin(ph), Math.cos(ph), 0);
    const P = (tt: number, z: number, r = DOCK_AP): V3 => [n.x * r + t.x * tt, n.y * r + t.y * tt, z];
    const fw = faceW / 2;
    S.hull.tone(k % 2 ? C.white : C.light, 0.03);
    // the face around the hangar mouth
    S.hull.quad4(null, P(-fw, DZ0), P(-HW / 2, DZ0), P(-HW / 2, DZ1), P(-fw, DZ1));
    S.hull.quad4(null, P(HW / 2, DZ0), P(fw, DZ0), P(fw, DZ1), P(HW / 2, DZ1));
    S.hull.quad4(null, P(-HW / 2, DZ0), P(HW / 2, DZ0), P(HW / 2, HZ - HH / 2), P(-HW / 2, HZ - HH / 2));
    S.hull.quad4(null, P(-HW / 2, HZ + HH / 2), P(HW / 2, HZ + HH / 2), P(HW / 2, DZ1), P(-HW / 2, DZ1));
    // the hangar: a lit room behind the mouth
    const m = new THREE.Matrix4().makeBasis(t, vec(0, 0, 1), n).setPosition(n.x * (DOCK_AP - HD / 2), n.y * (DOCK_AP - HD / 2), HZ);
    S.hangar.col(1, 1, 1);
    S.hangar.room(m, HW, HH, HD);
    // a docked shuttle inside
    if (k % 3 !== 1) shuttle(S.hull, S.glow, new THREE.Matrix4().makeBasis(t, vec(0, 0, 1), n).setPosition(n.x * (DOCK_AP - 19) + t.x * (k % 2 ? 7 : -6), n.y * (DOCK_AP - 19) + t.y * (k % 2 ? 7 : -6), HZ - HH / 2 + 2.6), 1.1);
    // frame, light bar, hazard lip, number board
    S.hull.tone(C.dark);
    const fm = (tt: number, z: number) => new THREE.Matrix4().makeBasis(t, vec(0, 0, 1), n).setPosition(n.x * (DOCK_AP + 1.2) + t.x * tt, n.y * (DOCK_AP + 1.2) + t.y * tt, z);
    S.hull.box(fm(0, HZ + HH / 2 + 1.5), HW + 6, 3, 2.4);
    S.hull.box(fm(0, HZ - HH / 2 - 1.5), HW + 6, 3, 2.4);
    S.hull.box(fm(-HW / 2 - 1.5, HZ), 3, HH, 2.4);
    S.hull.box(fm(HW / 2 + 1.5, HZ), 3, HH, 2.4);
    S.glow.col(2.8, 2.7, 2.5);
    S.glow.box(fm(0, HZ + HH / 2 + 3.4), HW, 0.6, 0.8);
    S.hazard.col(1, 1, 1);
    S.hazard.quad4(null, P(-HW / 2 - 3, HZ - HH / 2 - 3, DOCK_AP + 2.45), P(HW / 2 + 3, HZ - HH / 2 - 3, DOCK_AP + 2.45), P(HW / 2 + 3, HZ - HH / 2, DOCK_AP + 2.45), P(-HW / 2 - 3, HZ - HH / 2, DOCK_AP + 2.45), [0, 0, 8, 1]);
    const [du0, dv0, du1, dv1] = MARKS.dock(k);
    S.marks.quad4(null, P(-8, 141, DOCK_AP + 0.5), P(8, 141, DOCK_AP + 0.5), P(8, 149, DOCK_AP + 0.5), P(-8, 149, DOCK_AP + 0.5), [du0, dv0, du1, dv1]);
    // force field across the mouth
    S.fx.col(0.05, 0.16, 0.28, 1);
    S.fx.quad4(null, P(-HW / 2, HZ - HH / 2, DOCK_AP - 0.6), P(HW / 2, HZ - HH / 2, DOCK_AP - 0.6), P(HW / 2, HZ + HH / 2, DOCK_AP - 0.6), P(-HW / 2, HZ + HH / 2, DOCK_AP - 0.6), [0, 0, 1, 1]);
    // guide booms with chase lights running into the hangar
    for (const side of [-1, 1]) {
      const b0 = vec(n.x * DOCK_AP + t.x * side * (HW / 2 + 4), n.y * DOCK_AP + t.y * side * (HW / 2 + 4), HZ - HH / 2 - 2);
      const b1 = b0.clone().addScaledVector(n, 36);
      S.hull.tone(C.mid);
      S.hull.tube(b0, b1, 0.9, 0.6, 6);
      for (let q = 0; q < 7; q++) LS.addV(b0.clone().addScaledVector(n, 34 - q * 5.2), [0.4, 3.6, 1.2], 1.6, 6, 1.6, 1 - q / 7);
    }
    // corner lights
    LS.addV(vec(...P(fw - 1, DZ1 - 1, DOCK_AP + 0.6)), WARM, 1.6);
    LS.addV(vec(...P(-fw + 1, DZ1 - 1, DOCK_AP + 0.6)), WARM, 1.6);
    hangarMouths.push({ n, t, mouth: vec(n.x * DOCK_AP, n.y * DOCK_AP, HZ), inside: vec(n.x * (DOCK_AP - 26), n.y * (DOCK_AP - 26), HZ) });
    col(n.x * 82 * 1, n.y * 82, HZ, 44);
  }
  // Collar between the docking module and the vault
  S.hull.tone(C.mid);
  S.hull.sweep(null, [62, 156, 66, 158, 66, 162, 60, 164], 0, TAU, 32);
  yield;

  // ---- The vault: an armoured octagon with a round blast door ----
  const VZ0 = 162, VZ1 = VAULT_FRONT;
  S.hull.tone(C.light, 0.02);
  S.hull.sweep(null, [58, VZ0, VAULT_AP * OCT, 168], OCT0, OCT0 + TAU, 8, { flat: true });
  S.hull.sweep(null, [VAULT_AP * OCT, 178, VAULT_AP * OCT, 206], OCT0, OCT0 + TAU, 8, { flat: true });
  S.hull.sweep(null, [VAULT_AP * OCT, 216, 68 * OCT, VZ1, 30 * OCT, VZ1], OCT0, OCT0 + TAU, 8, { flat: true });
  S.hull.tone(C.dark);
  S.hull.sweep(null, [VAULT_AP * OCT, 168, 80 * OCT, 170, 80 * OCT, 176, VAULT_AP * OCT, 178], OCT0, OCT0 + TAU, 8, { flat: true });
  S.hull.sweep(null, [VAULT_AP * OCT, 206, 80 * OCT, 208, 80 * OCT, 214, VAULT_AP * OCT, 216], OCT0, OCT0 + TAU, 8, { flat: true });
  // Armour slabs with bolts, three per face
  const vFaceW = 2 * VAULT_AP * Math.tan(Math.PI / 8);
  for (let k = 0; k < 8; k++) {
    const ph = (k / 8) * TAU;
    const n = vec(Math.cos(ph), Math.sin(ph), 0), t = vec(-Math.sin(ph), Math.cos(ph), 0);
    for (let j = -1; j <= 1; j++) {
      const sw = vFaceW / 3 - 1.6;
      const m = new THREE.Matrix4().makeBasis(t, vec(0, 0, 1), n).setPosition(n.x * VAULT_AP + t.x * j * (vFaceW / 3), n.y * VAULT_AP + t.y * j * (vFaceW / 3), 192);
      S.hull.tone(j === 0 ? C.mid : C.light, 0.04);
      S.hull.slab(m, sw, 26, 3.4, 1.6);
      S.hull.tone(C.dark);
      for (const [bx, by] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) S.hull.box(m.clone().multiply(at(bx * (sw / 2 - 2.6), by * 10.4, 3.6)), 1.1, 1.1, 0.8);
    }
    // radial ribs across the front face
    const ph2 = ph + Math.PI / 8;
    S.hull.tone(C.dark);
    S.hull.box(polar(ph2, 50, VZ1 + 1.2), 32, 3.4, 2.4);
    LS.add(Math.cos(ph2) * 66, Math.sin(ph2) * 66, VZ1 + 1, REDL, 2, 0, 1);
    col(Math.cos(ph) * 56, Math.sin(ph) * 56, 192, 36);
  }
  // Door collar, hazard ring and the bay tunnel
  S.hull.tone(C.dark);
  S.hull.sweep(null, [34, VZ1, 34, VZ1 + 3, 21, VZ1 + 3, 21, VZ1], 0, TAU, 48);
  S.hazard.col(1, 1, 1);
  S.hazard.sweep(null, [33, VZ1 + 3.05, 28, VZ1 + 3.05], 0, TAU, 48, { uRep: 14, vRep: 1 });
  S.vbay.col(1, 1, 1);
  S.vbay.sweep(null, [BAY_R, VZ1, BAY_R, 170], 0, TAU, 40, { uRep: 5, vRep: 2.4, smooth: true });
  S.vbay.sweep(null, [BAY_R, 170, 0, 170], 0, TAU, 40, { uRep: 5, vRep: 0.4 });
  // The empty cradle where the Lattice Key sat
  for (let k = 0; k < 4; k++) {
    const th = (k / 4) * TAU + Math.PI / 4;
    S.hull.tone(C.dark);
    S.hull.box(polar(th, 14.5, 181), 5, 3.4, 18);
    S.glow.col(3.6, 0.3, 0.15);
    S.glow.box(polar(th, 11.8, 190.5), 0.5, 1.6, 0.6);
  }
  for (let k = 0; k < 12; k++) { const th = (k / 12) * TAU; col(Math.cos(th) * 28, Math.sin(th) * 28, VZ1 + 1, 7); }
  col(0, 0, 158, 14);
  // Hinge
  S.hull.tone(C.dark);
  S.hull.tube(vec(HINGE.x, -24, HINGE.z), vec(HINGE.x, 24, HINGE.z), 3.6, 3.6, 16, true);
  for (const y of [-21, 21]) S.hull.box(at(HINGE.x - 3, y, VZ1 + 3), 8, 5, 6);
  // Signs on backing plates: VAULT 07 above the door, RESTRICTED below
  {
    const z = VZ1 + 2.75;
    S.hull.tone(C.black);
    S.hull.box(at(0, 40.9, VZ1 + 2.45), 61.5, 5, 0.5);
    S.hull.box(at(0, -41.25, VZ1 + 2.45), 37.5, 5.5, 0.5);
    const [u0, v0, u1, v1] = MARKS.vault;
    S.marks.quad4(null, [-30, 39, z], [30, 39, z], [30, 42.75, z], [-30, 42.75, z], [u0, v0, u1, v1]);
    const [r0, r1, r2, r3] = MARKS.restricted;
    S.marks.quad4(null, [-18, -43.5, z], [18, -43.5, z], [18, -39, z], [-18, -39, z], [r0, r1, r2, r3]);
  }
  // Floodlight housings on the front face (they light the door; see station lights 0-3)
  const floods: { pos: THREE.Vector3; aim: THREE.Vector3; color: THREE.Color; power: number; range: number; cone: [number, number] }[] = [
    { pos: vec(-46, -46, VZ1 + 4), aim: vec(-4, 0, VZ1 + 4), color: hdr(1.0, 0.92, 0.8), power: 7, range: 110, cone: [0.8, 0.96] },
    { pos: vec(46, -46, VZ1 + 4), aim: vec(4, 0, VZ1 + 4), color: hdr(1.0, 0.92, 0.8), power: 7, range: 110, cone: [0.8, 0.96] },
    { pos: vec(-36, 54, VZ1 + 4), aim: vec(-6, 40, VZ1), color: hdr(1.0, 0.95, 0.88), power: 4, range: 70, cone: [0.7, 0.94] },
    { pos: vec(36, 54, VZ1 + 4), aim: vec(6, 40, VZ1), color: hdr(1.0, 0.95, 0.88), power: 4, range: 70, cone: [0.7, 0.94] },
  ];
  for (const f of floods) {
    const dir = f.aim.clone().sub(f.pos).normalize();
    const m = facing(f.pos, dir);
    S.hull.tone(C.dark);
    S.hull.box(m, 5, 3.4, 3);
    S.hull.tube(f.pos.clone().setZ(VZ1), f.pos, 0.6, 0.6, 6);
    S.glow.col(5, 4.6, 4);
    S.glow.box(m.clone().multiply(at(0, 0, 1.55)), 4.2, 2.6, 0.2);
    // a faint beam
    const len = f.range * 0.55, rad = len * 0.36;
    const base = S.fx.vc;
    for (let q = 0; q <= 12; q++) {
      const ang = (q / 12) * TAU;
      S.fx.col(0.09, 0.085, 0.075, 1);
      S.fx.v(m, 0, 0, 1.6, 0, 0, 1, 0, 0);
      S.fx.col(0, 0, 0, 0);
      S.fx.v(m, Math.cos(ang) * rad, Math.sin(ang) * rad, len, 0, 0, 1, 0, 1);
    }
    for (let q = 0; q < 12; q++) S.fx.ix.push(base + q * 2, base + q * 2 + 1, base + q * 2 + 3, base + q * 2, base + q * 2 + 3, base + q * 2 + 2);
  }
  yield;

  // ---- The vault door (hinged; swings open when the alarm sounds) ----
  const doorPivot = new THREE.Group();
  doorPivot.position.copy(HINGE);
  group.add(doorPivot);
  const doorCols: { c: { center: THREE.Vector3; radius: number }; local: THREE.Vector3 }[] = [];
  {
    const dm = at(-HINGE.x, 0, 0.6); // door centre in pivot space (front face at local z +3.5)
    D.hull.tone(C.mid, 0.02);
    D.hull.sweep(dm, [0, -3.5, 27, -3.5, 27, 2, 25.5, 3.5, 19, 3.5], 0, TAU, 56);
    D.hull.tone(C.light, 0.02);
    D.hull.sweep(dm, [19, 3.5, 19, 2.8, 12, 2.8, 12, 4.2, 5, 4.2, 5, 5.6, 0, 5.6], 0, TAU, 56);
    D.hazard.col(1, 1, 1);
    D.hazard.sweep(dm, [25.2, 3.56, 21.5, 3.56], 0, TAU, 56, { uRep: 12, vRep: 1 });
    // Locking bolts round the rim, the wheel and its spokes
    D.hull.tone(C.dark);
    for (let k = 0; k < 16; k++) {
      const th = (k / 16) * TAU;
      D.hull.box(dm.clone().multiply(polar(th, 28.6, -0.4)), 3.4, 2.6, 4.2);
    }
    D.hull.tone(C.mid);
    D.hull.temp(new THREE.TorusGeometry(9.5, 0.9, 10, 40), dm.clone().multiply(at(0, 0, 6.6)), 0.25);
    for (let k = 0; k < 4; k++) D.hull.box(dm.clone().multiply(polar((k / 4) * TAU + Math.PI / 4, 5.5, 6.6)), 8, 1.2, 1.2);
    // hinge arms
    D.hull.tone(C.dark);
    for (const y of [-15, 15]) D.hull.box(at(-6, y, 0.6), 14, 5, 6);
    D.glow.col(3.6, 0.35, 0.18);
    for (let k = 0; k < 12; k++) { const th = (k / 12) * TAU; D.glow.box(dm.clone().multiply(polar(th, 22.3, 3.75)), 0.9, 0.9, 0.5); }
    // collision spheres across the door
    const pts: [number, number][] = [[0, 0]];
    for (let k = 0; k < 6; k++) pts.push([Math.cos((k / 6) * TAU) * 17, Math.sin((k / 6) * TAU) * 17]);
    for (const [x, y] of pts) {
      const local = vec(x - HINGE.x, y, 0.6);
      doorCols.push({ c: col(HINGE.x + local.x, local.y, HINGE.z + local.z, 9.5), local });
    }
  }
  yield;

  // =============================================================================================
  // 3. Docked freighters (static) on arms at two corners of the docking module
  // =============================================================================================
  const containerPalette: RGB[] = [C.rust, C.teal, C.white, C.red, C.yellow, C.navy, [0.3, 0.32, 0.36], [0.5, 0.22, 0.05]];
  for (const ph of [OCT0 + Math.PI / 2, OCT0 + (3 * Math.PI) / 2]) {
    const n = vec(Math.cos(ph), Math.sin(ph), 0);
    const tdir = vec(-Math.sin(ph), Math.cos(ph), 0);
    S.hull.tone(C.mid);
    S.hull.box(polar(ph, DOCK_AP * OCT + 26, 130), 52, 8, 8);
    S.hull.box(polar(ph, DOCK_AP * OCT + 26, 70), 52, 8, 8);
    const m = new THREE.Matrix4().makeBasis(tdir.clone().negate(), n, vec(0, 0, 1)).setPosition(n.x * 172, n.y * 172, 100);
    freighter(S.hull, S.glow, m, containerPalette);
    for (let z = 40; z <= 160; z += 30) col(n.x * 172, n.y * 172, z, 24);
    LS.addV(vec(n.x * 190, n.y * 190, 166), STROBE, 2.6, 2, 2.6, rand());
    LS.addV(vec(n.x * 172 + tdir.x * 22, n.y * 172 + tdir.y * 22, 158), REDL, 2, 0);
    LS.addV(vec(n.x * 172 - tdir.x * 22, n.y * 172 - tdir.y * 22, 158), GREENL, 2, 0);
  }

  // =============================================================================================
  // 4. Aft: truss, radiators, solar array, reactor, relay dish, antennas
  // =============================================================================================
  // Aft transition from the hub to the truss
  S.hull.tone(C.light);
  S.hull.sweep(null, [16, -134, 40, -126, 40, -106, 50, -98], 0, TAU, 32);
  // Main truss
  const TZ0 = -126, TZ1 = -598, TH = 13, BAYL = 12;
  const truss = (p0: THREE.Vector3, p1: THREE.Vector3, half: number, bay: number, rl: number, rs: number) => {
    const m = frameAlong(p0, p1);
    const len = p0.distanceTo(p1);
    const ex = vec(m.elements[0], m.elements[1], m.elements[2]), ey = vec(m.elements[4], m.elements[5], m.elements[6]);
    const corner = (k: number, along: number) => p0.clone().lerp(p1, along / len).addScaledVector(ex, (k === 0 || k === 3 ? -1 : 1) * half).addScaledVector(ey, (k < 2 ? -1 : 1) * half);
    S.hull.tone(C.mid);
    for (let k = 0; k < 4; k++) S.hull.tube(corner(k, 0), corner(k, len), rl, rl, 8);
    S.hull.tone(C.dark);
    const n = Math.max(1, Math.round(len / bay));
    for (let b = 0; b <= n; b++) {
      const s0 = (b / n) * len;
      for (let k = 0; k < 4; k++) S.hull.tube(corner(k, s0), corner((k + 1) % 4, s0), rs, rs, 5);
      if (b < n) {
        const s1 = ((b + 1) / n) * len;
        for (let k = 0; k < 4; k++) {
          const flip = (b + k) % 2 === 0;
          S.hull.tube(corner(k, flip ? s0 : s1), corner((k + 1) % 4, flip ? s1 : s0), rs * 0.8, rs * 0.8, 5);
        }
      }
    }
  };
  truss(vec(0, 0, TZ0), vec(0, 0, TZ1), TH, BAYL, 1.5, 0.75);
  S.hull.tone(C.white);
  S.hull.tube(vec(0, 0, TZ0), vec(0, 0, TZ1), 6.5, 6.5, 16);
  S.glow.col(2.4, 1.9, 1.3);
  S.glow.box(at(0, 6.55, (TZ0 + TZ1) / 2), 0.8, 0.3, TZ0 - TZ1 - 10);
  for (const [x, y] of [[17, 4], [-17, -4], [4, -17]] as [number, number][]) { S.hull.tone(C.light); S.hull.tube(vec(x, y, TZ0), vec(x, y, TZ1), 1.7, 1.7, 8); }
  for (let z = TZ0 - 10; z > TZ1; z -= 34) col(0, 0, z, 22);
  for (let z = TZ0, q = 0; z > TZ1; z -= 48, q++) for (const [x, y] of [[TH, TH], [-TH, -TH]]) LS.add(x, y, z, q % 2 ? REDL : WARM, 1.5, q % 2 ? 1 : 0, 1.5, q * 0.1, 0.15);

  // Radiators: three fins above and three below, glowing at the root
  for (const s of [1, -1]) {
    for (let k = 0; k < 3; k++) {
      const z0 = -150 - k * 62, z1 = z0 - 52, y0 = s * 16, y1 = s * 166;
      const face = (x: number, flip: boolean) => {
        const A: V3 = [x, y0, z0], B: V3 = [x, y0, z1], Cc: V3 = [x, y1, z1], Dd: V3 = [x, y1, z0];
        if (flip) S.rad.quad4(null, B, A, Dd, Cc, [0, 0, 1, 1]); else S.rad.quad4(null, A, B, Cc, Dd, [0, 0, 1, 1]);
      };
      S.rad.col(1, 1, 1);
      face(s * 0.5, false);
      face(-s * 0.5, true);
      S.hull.tone(C.mid);
      S.hull.box(at(0, (y0 + y1) / 2, z0 + 0.8), 2.2, 150, 1.6);
      S.hull.box(at(0, (y0 + y1) / 2, z1 - 0.8), 2.2, 150, 1.6);
      S.hull.box(at(0, y1 + s * 0.8, (z0 + z1) / 2), 2.2, 1.6, 54);
      S.hull.box(at(0, y0 + s * 1.5, (z0 + z1) / 2), 4, 3, 54);
      for (let yy = 40; yy < 160; yy += 30) col(0, s * yy, (z0 + z1) / 2, 28);
      LS.add(0, y1 + s * 2, z0, REDL, 2.2, 1, 2, k * 0.3 + (s > 0 ? 0 : 0.5), 0.12);
    }
  }

  // Solar array: a transverse truss with eight double wings, the cells bifacial
  const SZ = -420, SX = 880;
  truss(vec(-SX, 0, SZ), vec(SX, 0, SZ), 7, 14, 1.0, 0.5);
  S.hull.tone(C.light);
  S.hull.box(at(0, 0, SZ), 34, 34, 34);
  for (const s of [1, -1]) { S.hull.tone(C.mid); S.hull.tube(vec(s * 140, 0, SZ), vec(s * 152, 0, SZ), 11, 11, 20, true); }
  for (let x = -SX; x <= SX; x += 32) col(x, 0, SZ, 13);
  const sunPlane = vec(0, 0.73, 0.33).normalize(); // blankets turned to catch the sun
  for (const s of [1, -1]) {
    for (const wx of [230, 400, 570, 740]) {
      const x = s * wx;
      S.hull.tone(C.dark);
      S.hull.box(at(x, 0, SZ), 12, 12, 12);
      for (const dir of [1, -1]) {
        const u = sunPlane.clone().multiplyScalar(dir);
        const m = new THREE.Matrix4().makeBasis(vec(1, 0, 0), u, vec(1, 0, 0).cross(u)).setPosition(x, 0, SZ);
        for (const off of [-12.5, 12.5]) {
          S.solar.col(1, 1, 1);
          S.solar.box(m.clone().multiply(at(off, 88, 0)), 21, 150, 0.5);
          S.hull.tone(C.light);
          S.hull.box(m.clone().multiply(at(off, 163.6, 0)), 22, 1.2, 1.4);
        }
        S.hull.tone(C.mid);
        S.hull.box(m.clone().multiply(at(0, 88, 0)), 1.6, 152, 1.6);
        for (let yy = 30; yy <= 150; yy += 30) { const p = vec(0, yy, 0).applyMatrix4(m); col(p.x, p.y, p.z, 22); }
        const tip = vec(0, 165, 0).applyMatrix4(m);
        LS.addV(tip, s > 0 ? GREENL : REDL, 2.4, wx === 740 ? 1 : 0, 1.4, wx * 0.001, 0.2);
      }
    }
    LS.add(s * (SX + 2), 0, SZ, STROBE, 3.2, 2, 2.1, s > 0 ? 0 : 0.5);
  }

  // Reactor with glowing coolant bands, and its tanks
  S.hull.tone(C.light);
  S.hull.sweep(null, [38, -618, 38, -604, 16, -598], 0, TAU, 36);
  for (let k = 0; k < 3; k++) {
    const z = -618 - k * 20;
    S.glow.col(0.5, 2.8, 4.6);
    S.glow.sweep(null, [38.4, z - 4, 38.4, z], 0, TAU, 36);
    S.hull.tone(k % 2 ? C.white : C.light);
    S.hull.sweep(null, [38, z - 20, 38, z - 4], 0, TAU, 36);
  }
  S.hull.tone(C.mid);
  S.hull.sweep(null, [0, -699, 16, -697, 30, -690, 38, -678], 0, TAU, 36, { smooth: true });
  const sph = new THREE.SphereGeometry(15, 20, 14);
  for (let k = 0; k < 4; k++) {
    const th = (k / 4) * TAU + Math.PI / 4;
    S.hull.tone(k % 2 ? C.gold : C.white, 0.03);
    S.hull.geometry(sph, at(Math.cos(th) * 58, Math.sin(th) * 58, -640), 0.6);
    S.hull.tone(C.dark);
    S.hull.tube(vec(Math.cos(th) * 36, Math.sin(th) * 36, -640), vec(Math.cos(th) * 46, Math.sin(th) * 46, -640), 2.5, 2.5, 8);
    LS.add(Math.cos(th) * 74, Math.sin(th) * 74, -640, WARM, 1.6);
  }
  sph.dispose();
  for (let k = 0; k < 12; k++) { const th = (k / 12) * TAU; LS.add(Math.cos(th) * 39.5, Math.sin(th) * 39.5, -638, CYAN, 2, 0); }
  col(0, 0, -630, 62); col(0, 0, -672, 46);
  yield;

  // The relay dish: 230 m across, aimed off toward the outer colonies
  const dishes: { pos: THREE.Vector3; dir: THREE.Vector3; R: number; depth: number }[] = [
    { pos: vec(0, 0, -792), dir: vec(0.78, 0.52, -0.34).normalize(), R: 115, depth: 26 },
    { pos: vec(-76, 32, -650), dir: vec(-0.7, 0.6, -0.4).normalize(), R: 28, depth: 7 },
    { pos: vec(62, -54, -660), dir: vec(0.5, -0.75, -0.43).normalize(), R: 22, depth: 6 },
  ];
  S.hull.tone(C.mid);
  S.hull.tube(vec(0, 0, -698), vec(0, 0, -786), 6, 6, 14);
  for (let z = -712; z > -780; z -= 16) S.hull.tube(vec(0, 0, z), vec(0, 0, z - 3), 8, 8, 14, true);
  S.hull.tone(C.dark);
  S.hull.box(at(0, 0, -792), 16, 16, 14);
  S.hull.tube(vec(-30, 24, -650), vec(-76, 32, -650), 2, 2, 8);
  S.hull.tube(vec(25, -29, -660), vec(62, -54, -660), 2, 2, 8);
  for (const [di, d] of dishes.entries()) {
    const m = facing(d.pos.clone().addScaledVector(d.dir, di === 0 ? 10 : 3), d.dir);
    const f = (d.R * d.R) / (4 * d.depth);
    const prof: number[] = [];
    const N = 12;
    for (let k = N; k >= 0; k--) { const r = (d.R * k) / N; prof.push(r, (r * r) / (4 * f)); }
    S.hull.tone(C.white, 0.02);
    S.hull.sweep(m, prof, 0, TAU, di === 0 ? 64 : 32, { smooth: true }); // the dish face
    const back: number[] = [];
    for (let k = 0; k <= N; k++) { const r = (d.R * k) / N; back.push(r, (r * r) / (4 * f) - d.R * 0.02); }
    S.hull.tone(C.light);
    S.hull.sweep(m, back, 0, TAU, di === 0 ? 64 : 32, { smooth: true });
    S.hull.tone(C.mid);
    S.hull.sweep(m, [d.R, d.depth - d.R * 0.02, d.R, d.depth], 0, TAU, di === 0 ? 64 : 32);
    // Backing ribs and the feed on a tripod
    S.hull.tone(C.dark);
    const ribs = di === 0 ? 16 : 8;
    for (let k = 0; k < ribs; k++) {
      const th = (k / ribs) * TAU;
      const p0 = vec(Math.cos(th) * d.R * 0.15, Math.sin(th) * d.R * 0.15, -d.R * 0.06).applyMatrix4(m);
      const p1 = vec(Math.cos(th) * d.R * 0.98, Math.sin(th) * d.R * 0.98, d.depth - d.R * 0.05).applyMatrix4(m);
      S.hull.tube(p0, p1, d.R * 0.012, d.R * 0.008, 5);
    }
    const focus = vec(0, 0, f).applyMatrix4(m);
    for (let k = 0; k < 3; k++) {
      const th = (k / 3) * TAU + 0.5;
      S.hull.tube(vec(Math.cos(th) * d.R * 0.92, Math.sin(th) * d.R * 0.92, d.depth * 0.95).applyMatrix4(m), focus, d.R * 0.012, d.R * 0.008, 6);
    }
    S.hull.tone(C.light);
    S.hull.tube(vec(0, 0, f - d.R * 0.12).applyMatrix4(m), focus, d.R * 0.05, d.R * 0.035, 12, true);
    S.glow.col(0.8, 3.4, 5.5);
    S.glow.temp(new THREE.SphereGeometry(d.R * 0.03, 12, 8), facing(focus, d.dir));
    LS.addV(focus, CYAN, d.R * 0.08, 1, 2.8, di * 0.3, 0.5);
    for (let k = 0; k < 8; k++) { const th = (k / 8) * TAU; LS.addV(vec(Math.cos(th) * d.R, Math.sin(th) * d.R, d.depth + 0.5).applyMatrix4(m), REDL, di === 0 ? 2.4 : 1.4, 1, 2.2, k * 0.125, 0.12); }
    if (di === 0) { const c = vec(0, 0, d.depth * 0.6).applyMatrix4(m); col(c.x, c.y, c.z, d.R * 0.95); }
  }

  // Antenna farm on the aft dome and the transition, red-tipped masts
  for (let k = 0; k < 26; k++) {
    const th = rand() * TAU;
    const onAft = k < 14;
    const r = onAft ? rnd(14, 32) : 40;
    const z = onAft ? -699 + r * 0.3 : rnd(-122, -110);
    const base = vec(Math.cos(th) * r, Math.sin(th) * r, z);
    const dir = onAft ? vec(Math.cos(th) * 0.8, Math.sin(th) * 0.8, -0.6).normalize() : vec(Math.cos(th), Math.sin(th), rnd(-0.3, 0.1)).normalize();
    const len = onAft ? rnd(12, 40) : rnd(18, 70);
    const tip = base.clone().addScaledVector(dir, len);
    S.hull.tone(C.light);
    S.hull.tube(base, tip, 0.9, 0.35, 6);
    if (rand() < 0.5) { S.hull.tone(C.mid); S.hull.box(facing(base.clone().addScaledVector(dir, len * 0.7), dir), rnd(6, 14), 0.5, 0.5); }
    LS.addV(tip, REDL, 1.8, 1, 1.3 + rand() * 0.6, rand(), 0.16);
  }
  // Lattice comm towers off the aft transition
  for (const s of [1, -1]) {
    const p0 = vec(s * 42, 0, -116), p1 = vec(s * 170, 0, -116);
    truss(p0, p1, 3, 8, 0.5, 0.25);
    LS.addV(p1.clone().add(vec(s * 2, 0, 0)), REDL, 2.4, 1, 1.5, s > 0 ? 0 : 0.4, 0.15);
    for (let x = 60; x <= 170; x += 30) col(s * x, 0, -116, 8);
  }
  yield;

  // =============================================================================================
  // 5. Alarm beacons (rotating; red beams; they light the vault's armour)
  // =============================================================================================
  const beacons: { pos: THREE.Vector3; axis: THREE.Vector3; e1: THREE.Vector3; e2: THREE.Vector3; speed: number; phase: number; light: number }[] = [];
  const addBeacon = (pos: THREE.Vector3, axis: THREE.Vector3, light: number) => {
    const A = axis.clone().normalize();
    const ref = Math.abs(A.y) < 0.9 ? vec(0, 1, 0) : vec(1, 0, 0);
    const e1 = new THREE.Vector3().crossVectors(A, ref).normalize();
    const e2 = new THREE.Vector3().crossVectors(A, e1);
    const speed = 3.6 + (beacons.length % 3) * 0.35, phase = beacons.length * 1.3;
    beacons.push({ pos, axis: A, e1, e2, speed, phase, light });
    // housing: a mast and a red dome
    S.hull.tone(C.dark);
    S.hull.tube(pos.clone().addScaledVector(A, -3.2), pos.clone().addScaledVector(A, -0.6), 0.7, 0.7, 6);
    S.glow.col(1.4, 0.07, 0.04);
    S.glow.temp(new THREE.SphereGeometry(1.2, 10, 8), facing(pos, A));
    LS.addV(pos, [7, 0.5, 0.25], 4.5, 3, speed, phase, 0, [A.x, A.y, A.z]);
  };
  for (let k = 0; k < 4; k++) { const th = Math.PI / 4 + (k * Math.PI) / 2; addBeacon(vec(Math.cos(th) * 58, Math.sin(th) * 58, VZ1 + 3.4), vec(0, 0, 1), 5 + k); }
  for (let k = 0; k < 4; k++) { const th = (k * Math.PI) / 2; addBeacon(vec(Math.cos(th) * (80 + 3.5), Math.sin(th) * (80 + 3.5), 211), vec(Math.cos(th), Math.sin(th), 0), 9 + k); }
  for (let k = 0; k < 4; k++) { const th = Math.PI / 8 + (k * Math.PI) / 2; addBeacon(vec(Math.cos(th) * 80, Math.sin(th) * 80, 160.5), vec(0, 0, 1), -1); }
  for (let k = 0; k < 4; k++) { const th = (k * Math.PI) / 2 + Math.PI / 4; addBeacon(vec(Math.cos(th) * 65.4, Math.sin(th) * 65.4, 91), vec(Math.cos(th), Math.sin(th), 0), -1); }
  for (const s of [1, -1]) addBeacon(vec(s * 18, 18, -134), vec(0, 0, -1), -1);
  // the beams (a double cone each, instanced and spun on the CPU to match the shader's flashes)
  const beamGeo = (() => {
    const gg = new Geo(true);
    const L = 46, Rr = 10, N = 14;
    for (const sgn of [1, -1]) {
      const base = gg.vc;
      for (let q = 0; q <= N; q++) {
        const ang = (q / N) * TAU;
        gg.col(1.6, 0.08, 0.04, 1);
        gg.v(null, sgn * 0.8, 0, 0, 0, 1, 0, 0, 0);
        gg.col(0, 0, 0, 0);
        gg.v(null, sgn * L, Math.cos(ang) * Rr * 0.8, Math.sin(ang) * Rr * 0.8, 0, 1, 0, 0, 1);
      }
      for (let q = 0; q < N; q++) gg.ix.push(base + q * 2, base + q * 2 + 1, base + q * 2 + 3, base + q * 2, base + q * 2 + 3, base + q * 2 + 2);
    }
    return gg.build()!;
  })();
  disposables.push(beamGeo);
  const beams = new THREE.InstancedMesh(beamGeo, beamMat, beacons.length);
  beams.frustumCulled = false;
  beams.visible = false;
  beams.renderOrder = 4;
  group.add(beams);

  // =============================================================================================
  // 6. Traffic: shuttles in and out of the hangars, a ring patrol, freighters far off
  // =============================================================================================
  const shipGeo = (() => { const h = new Geo(), gl = new Geo(); shuttle(h, gl, null, 1); return [h.build()!, gl.build()!]; })();
  disposables.push(...shipGeo);
  interface Lane { pts: Float32Array; step: number; len: number; closed: boolean }
  const makeLane = (ctrl: THREE.Vector3[], closed = false): Lane => {
    const curve = new THREE.CatmullRomCurve3(ctrl, closed, 'centripetal');
    const len = curve.getLength();
    const n = Math.max(8, Math.ceil(len / 8));
    const pts = new Float32Array((n + 1) * 3);
    const v = new THREE.Vector3();
    for (let k = 0; k <= n; k++) { curve.getPointAt(k / n, v); pts[k * 3] = v.x; pts[k * 3 + 1] = v.y; pts[k * 3 + 2] = v.z; }
    return { pts, step: len / n, len, closed };
  };
  const lanes: Lane[] = [];
  const ships: { lane: number; s0: number; speed: number; scale: number; dir: 1 | -1 }[] = [];
  for (let k = 0; k < 8; k++) {
    const hm = hangarMouths[k];
    const n = hm.n;
    const sideways = hm.t.clone().multiplyScalar((k % 3) - 1);
    const ctrl = [
      hm.inside.clone(),
      hm.mouth.clone().addScaledVector(n, 2),
      hm.mouth.clone().addScaledVector(n, 70).setZ(140),
      n.clone().multiplyScalar(340).add(sideways.clone().multiplyScalar(60)).setZ(250),
      n.clone().multiplyScalar(760).add(sideways.clone().multiplyScalar(180)).setZ(560),
      n.clone().multiplyScalar(1500).add(sideways.clone().multiplyScalar(300)).setZ(1150 + k * 40),
    ];
    lanes.push(makeLane(ctrl));
    const inbound = k % 2 === 0;
    for (let q = 0; q < 3; q++) ships.push({ lane: lanes.length - 1, s0: (q / 3) * lanes[lanes.length - 1].len + rand() * 60, speed: rnd(26, 40), scale: rnd(0.8, 1.3), dir: inbound ? -1 : 1 });
  }
  {
    const ctrl: THREE.Vector3[] = [];
    for (let k = 0; k < 12; k++) { const th = (k / 12) * TAU; ctrl.push(vec(Math.cos(th) * 820, Math.sin(th) * 820, 170 + Math.sin(th * 2) * 30)); }
    lanes.push(makeLane(ctrl, true));
    for (let q = 0; q < 6; q++) ships.push({ lane: lanes.length - 1, s0: (q / 6) * lanes[lanes.length - 1].len, speed: 44, scale: rnd(0.9, 1.2), dir: 1 });
  }
  lanes.push(makeLane([vec(-3600, 950, -1500), vec(0, 820, -1700), vec(3600, 700, -1500)]));
  ships.push({ lane: lanes.length - 1, s0: 2200, speed: 30, scale: 7, dir: 1 });
  lanes.push(makeLane([vec(3200, -900, 2400), vec(0, -1100, 2100), vec(-3200, -1000, 1500)]));
  ships.push({ lane: lanes.length - 1, s0: 1500, speed: 34, scale: 6, dir: 1 });
  const traffic = new THREE.InstancedMesh(shipGeo[0], hullMat, ships.length);
  const trafficGlow = new THREE.InstancedMesh(shipGeo[1], glowMat, ships.length);
  traffic.frustumCulled = trafficGlow.frustumCulled = false;
  group.add(traffic, trafficGlow);
  const LT = new LightSet();
  for (let k = 0; k < ships.length; k++) { LT.add(0, 0, 0, STROBE, 2.2, 2, 1.6 + (k % 3) * 0.3, rand()); LT.add(0, 0, 0, [1.2, 2.6, 4.4], 3.2); }
  yield;

  // =============================================================================================
  // 7. Meshes
  // =============================================================================================
  let tris = 0;
  const meshes: THREE.Object3D[] = [];
  const mesh = (geo: Geo, mat: THREE.Material, parent: THREE.Object3D, order = 0) => {
    const gg = geo.build();
    if (!gg) return null;
    disposables.push(gg);
    tris += gg.index!.count / 3;
    const m = new THREE.Mesh(gg, mat);
    m.renderOrder = order;
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    parent.add(m);
    meshes.push(m);
    return m;
  };
  mesh(R.hull, hullMat, ring); mesh(R.hab, habMat, ring); mesh(R.canopy, canopyMat, ring); mesh(R.glow, glowMat, ring); mesh(R.marks, marksMat, ring);
  mesh(S.hull, hullMat, group); mesh(S.hab, habMat, group); mesh(S.solar, solarMat, group); mesh(S.rad, radMat, group);
  mesh(S.hangar, hangarMat, group); mesh(S.vbay, vaultBayMat, group); mesh(S.glow, glowMat, group); mesh(S.marks, marksMat, group);
  mesh(S.hazard, hazardMat, group); mesh(S.fx, fxMat, group, 3);
  mesh(D.hull, hullMat, doorPivot); mesh(D.hazard, hazardMat, doorPivot); mesh(D.glow, glowMat, doorPivot);
  const ringLights = LR.build(lightMat);
  const statLights = LS.build(lightMat);
  const trafficLights = LT.build(lightMat, true);
  trafficLights.frustumCulled = false;
  ring.add(ringLights);
  group.add(statLights, trafficLights);
  for (const p of [ringLights, statLights, trafficLights]) disposables.push(p.geometry);
  const lightCount = LR.count + LS.count + LT.count;
  tris += (carGeo.index!.count / 3) * CARS + (carGlowGeo.index!.count / 3) * CARS + (beamGeo.index!.count / 3) * beacons.length + ((shipGeo[0].index!.count + shipGeo[1].index!.count) / 3) * ships.length;
  // Point size depends on the viewport: set it from whichever camera renders the lights
  const vpSize = new THREE.Vector2();
  statLights.onBeforeRender = (renderer, _s, camera) => {
    const rt = renderer.getRenderTarget();
    const h = rt ? rt.height : renderer.getDrawingBufferSize(vpSize).y;
    const fov = (camera as THREE.PerspectiveCamera).fov ?? 60;
    lightMat.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    lightMat.uniforms.uMinPx.value = Math.max(1.4, h / 620);
  };
  ringLights.onBeforeRender = trafficLights.onBeforeRender = statLights.onBeforeRender;

  // One real light: the vault's red alarm glow (lights ships leaving the bay too). Always present,
  // dark until the alarm, so it never changes the scene's light count.
  const alarmLight = new THREE.PointLight(0xff2a1a, 0, 360, 2);
  alarmLight.position.set(0, 0, VAULT_FRONT + 22);
  group.add(alarmLight);

  // Station lights: 0-3 floods, 4 the bay, 5-12 the vault's alarm beacons
  for (let k = 0; k < floods.length; k++) {
    const f = floods[k];
    st.uStPos.value[k].copy(f.pos);
    st.uStDir.value[k].copy(f.aim).sub(f.pos).normalize();
    st.uStCol.value[k].set(f.color.r * f.power, f.color.g * f.power, f.color.b * f.power, f.range);
    st.uStCone.value[k].set(f.cone[0], f.cone[1], 0, 0);
  }
  st.uStPos.value[4].set(0, 0, 196);
  st.uStCone.value[4].set(-2, -1.5, 0, 0);
  st.uStCol.value[4].set(0.5, 0.7, 1.0, 70);
  for (const b of beacons) if (b.light >= 0) { st.uStPos.value[b.light].copy(b.pos); st.uStCone.value[b.light].set(0.8, 0.97, 1, 0); }

  // =============================================================================================
  // Animation
  // =============================================================================================
  let alarmOn = false, alarmLvl = 0, doorT = 0;
  const tmpM = new THREE.Matrix4(), tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpC = new THREE.Color();
  const habBase = new THREE.Color(1, 1, 1), habAlarm = new THREE.Color(1.0, 0.32, 0.24);
  const hangBase = new THREE.Color(1, 0.97, 0.92), hangAlarm = new THREE.Color(2.2, 0.28, 0.1);
  const bayBase = new THREE.Color(0.85, 0.95, 1.15), bayAlarm = new THREE.Color(3.2, 0.12, 0.06);
  const trafficPos = trafficLights.geometry.attributes.position as THREE.BufferAttribute;
  const ease = (t: number) => t * t * (3 - 2 * t);
  const UPV = new THREE.Vector3(0, 1, 0);

  const update = (dt: number, time: number) => {
    // Spin
    ring.rotation.z += dt * SPIN;
    const ra = ring.rotation.z;
    for (const sc of spokeCols) { const th = sc.th + ra; sc.c.center.set(Math.cos(th) * sc.r, Math.sin(th) * sc.r, sc.z); }

    // Alarm level and the door
    alarmLvl += ((alarmOn ? 1 : 0) - alarmLvl) * Math.min(1, dt * (alarmOn ? 6 : 1.2));
    doorT = Math.min(1, Math.max(0, doorT + (alarmOn ? dt / 2.2 : -dt / 6)));
    doorPivot.rotation.y = ease(doorT) * 1.78;
    const dc = Math.cos(doorPivot.rotation.y), ds = Math.sin(doorPivot.rotation.y);
    for (const d of doorCols) d.c.center.set(HINGE.x + d.local.x * dc + d.local.z * ds, d.local.y, HINGE.z - d.local.x * ds + d.local.z * dc);
    const pulse = 0.5 + 0.5 * Math.sin(time * TAU * 0.85);
    const p2 = pulse * pulse;
    lightMat.uniforms.uTime.value = time;
    lightMat.uniforms.uAlarm.value = alarmLvl;
    habMat.emissive.copy(habBase).lerp(tmpC.copy(habAlarm).multiplyScalar(0.7 + 0.3 * pulse), alarmLvl * 0.55);
    hangarMat.emissive.copy(hangBase).lerp(tmpC.copy(hangAlarm).multiplyScalar(0.25 + 0.75 * p2), alarmLvl * 0.9);
    vaultBayMat.emissive.copy(bayBase).lerp(tmpC.copy(bayAlarm).multiplyScalar(0.2 + 0.8 * p2), alarmLvl);
    alarmLight.intensity = alarmLvl * (0.3 + 0.7 * p2) * 6000;
    const bayL = st.uStCol.value[4];
    bayL.set(0.5 + alarmLvl * (6 * p2 - 0.5), 0.7 - alarmLvl * 0.65, 1.0 - alarmLvl * 0.96, 70);

    // Beacons: beams and the lights they throw on the armour
    beams.visible = alarmLvl > 0.01;
    beamMat.color.setScalar(alarmLvl);
    for (let k = 0; k < beacons.length; k++) {
      const b = beacons[k];
      const ph = time * b.speed + b.phase;
      const c = Math.cos(ph), s = Math.sin(ph);
      tmpV.copy(b.e1).multiplyScalar(c).addScaledVector(b.e2, s); // beam
      if (b.light >= 0) {
        st.uStDir.value[b.light].copy(tmpV);
        st.uStCol.value[b.light].set(9 * alarmLvl, 0.5 * alarmLvl, 0.25 * alarmLvl, alarmLvl > 0.01 ? 95 : 0);
      }
      if (beams.visible) {
        tmpV2.crossVectors(tmpV, b.axis);
        tmpM.makeBasis(tmpV, b.axis, tmpV2).setPosition(b.pos);
        beams.setMatrixAt(k, tmpM);
      }
    }
    if (beams.visible) beams.instanceMatrix.needsUpdate = true;

    // Elevator cars
    for (let k = 0; k < CARS; k++) {
      const sp = k >> 1, th = (sp / SPOKES) * TAU;
      const r = 150 + 400 * (0.5 + 0.5 * Math.sin(time * 0.045 + k * 1.7));
      tmpM.makeRotationZ(th).setPosition(Math.cos(th) * r, Math.sin(th) * r, k % 2 ? 17 : -17);
      cars.setMatrixAt(k, tmpM);
      carGlow.setMatrixAt(k, tmpM);
    }
    cars.instanceMatrix.needsUpdate = true;
    carGlow.instanceMatrix.needsUpdate = true;

    // Traffic
    for (let k = 0; k < ships.length; k++) {
      const sh = ships[k], L = lanes[sh.lane];
      let s = (sh.s0 + time * sh.speed) % L.len;
      if (sh.dir < 0) s = L.len - s;
      const fi = s / L.step;
      const n = L.pts.length / 3 - 1;
      const i0 = Math.min(n - 1, Math.floor(fi)), f = Math.min(1, fi - i0);
      const P = L.pts;
      tmpV.set(P[i0 * 3] + (P[i0 * 3 + 3] - P[i0 * 3]) * f, P[i0 * 3 + 1] + (P[i0 * 3 + 4] - P[i0 * 3 + 1]) * f, P[i0 * 3 + 2] + (P[i0 * 3 + 5] - P[i0 * 3 + 2]) * f);
      tmpV2.set(P[i0 * 3 + 3] - P[i0 * 3], P[i0 * 3 + 4] - P[i0 * 3 + 1], P[i0 * 3 + 5] - P[i0 * 3 + 2]).multiplyScalar(sh.dir).normalize();
      // fade in and out at the ends of open lanes (they vanish inside the hangars / far away)
      const u = s / L.len;
      const fade = L.closed ? 1 : Math.min(1, Math.min(u, 1 - u) / 0.035);
      tmpM.lookAt(tmpV2, ZERO, UPV);
      tmpQ.setFromRotationMatrix(tmpM);
      tmpS.setScalar(sh.scale * Math.max(0.001, fade));
      tmpM.compose(tmpV, tmpQ, tmpS);
      traffic.setMatrixAt(k, tmpM);
      trafficGlow.setMatrixAt(k, tmpM);
      // nav lights: a strobe on top, the engine glow behind
      const e = tmpM.elements;
      if (fade > 0.05) {
        trafficPos.setXYZ(k * 2, tmpV.x + e[4] * 1.8, tmpV.y + e[5] * 1.8, tmpV.z + e[6] * 1.8);
        trafficPos.setXYZ(k * 2 + 1, tmpV.x - tmpV2.x * 7 * sh.scale, tmpV.y - tmpV2.y * 7 * sh.scale, tmpV.z - tmpV2.z * 7 * sh.scale);
      } else { trafficPos.setXYZ(k * 2, 0, 1e7, 0); trafficPos.setXYZ(k * 2 + 1, 0, 1e7, 0); }
    }
    trafficPos.needsUpdate = true;
    traffic.instanceMatrix.needsUpdate = true;
    trafficGlow.instanceMatrix.needsUpdate = true;
  };
  const ZERO = new THREE.Vector3();
  update(0, 0);

  // Bounding radius from the colliders
  let radius = 0;
  for (const c of colliders) radius = Math.max(radius, c.center.length() + c.radius);

  const buildMs = performance.now() - t0;
  const station: Station & { stats: Record<string, number> } = {
    group,
    radius,
    colliders,
    anchors: {
      vaultBay: { pos: vec(0, 0, 250), dir: vec(0, 0, 1) },
      playerStart: { pos: vec(-70, 28, 640), dir: vec(0, 0, 1) },
      cameraIntro: { pos: vec(1350, 430, 1750), look: vec(-60, 10, -140) },
    },
    update,
    alarm: (on: boolean) => { alarmOn = on; },
    dispose: () => {
      disposables.forEach(d => d.dispose());
      cars.dispose(); carGlow.dispose(); beams.dispose(); traffic.dispose(); trafficGlow.dispose();
      alarmLight.dispose();
      group.removeFromParent();
    },
    stats: { buildMs, texMs: tBuildTex, triangles: Math.round(tris), lights: lightCount, colliders: colliders.length, meshes: meshes.length },
  };
  return station;
}

// ---------------------------------------------------------------------------------------------
// Small craft and freighters
// ---------------------------------------------------------------------------------------------
// A shuttle about 15 m long, nose +Z
function shuttle(h: Geo, gl: Geo, m: THREE.Matrix4 | null, s: number) {
  const M = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => (m ? m.clone() : new THREE.Matrix4()).multiply(at(x * s, y * s, z * s, rx, ry, rz));
  h.rgb(C.white); h.box(M(0, 0, 0), 4 * s, 3 * s, 11 * s);
  h.rgb(C.light); h.slab(M(0, 0, 5.5), 4 * s, 3 * s, 2.6 * s, 1.2 * s);
  h.rgb(C.mid); h.box(M(0, -0.6, -1), 12 * s, 0.5 * s, 4.5 * s);
  h.rgb(C.light);
  for (const x of [-2.9, 2.9]) h.box(M(x, -0.2, -3.2), 1.6 * s, 1.6 * s, 5 * s);
  h.rgb(C.mid); h.box(M(0, 2.1, -3.8), 0.4 * s, 2.4 * s, 3 * s);
  h.rgb(C.rust); h.box(M(0, 1.52, 1), 4.05 * s, 0.1 * s, 3 * s);
  gl.col(0.9, 2.2, 4.0);
  for (const x of [-2.9, 2.9]) gl.box(M(x, -0.2, -5.75), 1.2 * s, 1.2 * s, 0.2 * s);
  gl.col(2.4, 1.9, 1.2); gl.box(M(0, 0.95, 6.3), 3 * s, 0.5 * s, 0.6 * s);
  gl.col(4, 0.3, 0.2); gl.box(M(-6, -0.6, -1), 0.4 * s, 0.4 * s, 0.4 * s);
  gl.col(0.3, 4, 0.8); gl.box(M(6, -0.6, -1), 0.4 * s, 0.4 * s, 0.4 * s);
}

// A container freighter about 140 m long: local +Z forward, +Y away from the station
function freighter(h: Geo, gl: Geo, m: THREE.Matrix4, palette: RGB[]) {
  const rand = mulberry32(Math.floor(m.elements[12] * 13 + 999));
  const M = (x: number, y: number, z: number) => m.clone().multiply(at(x, y, z));
  h.rgb(C.mid); h.box(M(0, 0, 0), 7, 7, 136);
  h.rgb(C.white); h.box(M(0, 2, 62), 18, 12, 14);
  h.rgb(C.light); h.slab(M(0, 2, 69), 16, 10, 4, 2);
  gl.col(2.6, 2.0, 1.3); gl.box(M(0, 5.2, 69.2), 12, 1.2, 0.4);
  h.rgb(C.light); h.box(M(0, 0, -60), 22, 20, 16);
  h.rgb(C.dark);
  for (const [x, y] of [[-6, -5], [6, -5], [0, 5]]) h.box(M(x, y, -69.5), 6, 6, 3);
  gl.col(1.2, 2.4, 4.2);
  for (const [x, y] of [[-6, -5], [6, -5], [0, 5]]) gl.box(M(x, y, -71.1), 4.6, 4.6, 0.3);
  for (let z = -45; z <= 48; z += 13.4) {
    for (const x of [-12.2, 0, 12.2]) {
      for (const y of [-6.2, 6.2]) {
        if (rand() < 0.14) continue;
        const c = palette[Math.floor(rand() * palette.length)];
        h.tone(c, 0.12);
        h.box(M(x, y, z), 11.6, 11.6, 12.6);
      }
    }
  }
}
