import * as THREE from 'three';

// A pursuit route: an endless path with only gentle bends (never a hairpin or a 90-degree turn),
// built a little ahead of the player as they fly, like the on-rails levels of Star Fox or the
// trench in Star Wars. Heading and climb are smooth waves, so the route meanders but never doubles
// back. Optional calm stretches are dead straight (for set pieces such as flying past a dreadnought).

const STEP = 8;
const UP = new THREE.Vector3(0, 1, 0);

export interface Frame { pos: THREE.Vector3; tan: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; bank: number }
export const newFrame = (): Frame => ({ pos: new THREE.Vector3(), tan: new THREE.Vector3(0, 0, 1), right: new THREE.Vector3(-1, 0, 0), up: new THREE.Vector3(0, 1, 0), bank: 0 });

export class ChasePath {
  private data: number[] = []; // per frame: pos(3) tan(3) right(3) up(3) bank(1)
  private x: number; private y: number; private z: number;
  private n = 0;
  private ph: number[];
  private tmp = newFrame();
  private tmp2 = newFrame();

  constructor(start: THREE.Vector3, private yaw: number, seed: number, private calm: [number, number][] = []) {
    this.x = start.x; this.y = start.y; this.z = start.z;
    let s = seed;
    const rnd = () => { s = (s * 16807) % 2147483647; return (s % 10000) / 10000; };
    this.ph = [rnd() * 6.28, rnd() * 6.28, rnd() * 6.28, rnd() * 6.28];
  }

  // 0 inside a calm stretch, 1 elsewhere, with smooth ramps either side
  private wild(s: number) {
    let w = 1;
    for (const [a, b] of this.calm) {
      const ramp = 1400;
      if (s > a - ramp && s < b + ramp) {
        const t = s < a ? (a - s) / ramp : s > b ? (s - b) / ramp : 0;
        w = Math.min(w, t * t * (3 - 2 * t));
      }
    }
    return w;
  }

  // Heading and climb along the route. Max turn rate ~0.0006 rad per unit: a turn radius of
  // 1600+ units, a few degrees a second at chase speed.
  private heading(s: number) { return this.wild(s) * (0.5 * Math.sin(s / 1800 + this.ph[0]) + 0.24 * Math.sin(s / 720 + this.ph[1])); }
  private climb(s: number) { return this.wild(s) * (0.11 * Math.sin(s / 1300 + this.ph[2]) + 0.04 * Math.sin(s / 610 + this.ph[3])); }

  private grow(until: number) {
    const d = this.data;
    while (this.n * STEP <= until + STEP * 2) {
      const s = this.n * STEP;
      const h = this.yaw + this.heading(s), v = this.climb(s);
      const tx = Math.sin(h) * Math.cos(v), ty = Math.sin(v), tz = Math.cos(h) * Math.cos(v);
      // right = tan x up; up = right x tan (keeps the horizon level)
      let rx = ty * UP.z - tz * UP.y, ry = tz * UP.x - tx * UP.z, rz = tx * UP.y - ty * UP.x;
      const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
      const ux = ry * tz - rz * ty, uy = rz * tx - rx * tz, uz = rx * ty - ry * tx;
      // Bank into turns (for the camera and ships): rate of heading change
      const turn = (this.heading(s + STEP) - this.heading(s - STEP)) / (2 * STEP);
      d.push(this.x, this.y, this.z, tx, ty, tz, rx, ry, rz, ux, uy, uz, Math.max(-0.32, Math.min(0.32, -turn * 420)));
      this.x += tx * STEP; this.y += ty * STEP; this.z += tz * STEP;
      this.n++;
    }
  }

  frame(s: number, out: Frame): Frame {
    s = Math.max(0, s);
    this.grow(s);
    const i = Math.floor(s / STEP), f = s / STEP - i;
    const d = this.data, a = i * 13, b = a + 13;
    const L = (k: number) => d[a + k] + (d[b + k] - d[a + k]) * f;
    out.pos.set(L(0), L(1), L(2));
    out.tan.set(L(3), L(4), L(5)).normalize();
    out.right.set(L(6), L(7), L(8)).normalize();
    out.up.set(L(9), L(10), L(11)).normalize();
    out.bank = L(12);
    return out;
  }

  // A point in the lane: s along the route, x to the right, y up
  point(s: number, x: number, y: number, out: THREE.Vector3): THREE.Vector3 {
    const f = this.frame(s, this.tmp);
    return out.copy(f.pos).addScaledVector(f.right, x).addScaledVector(f.up, y);
  }

  // Direction of the route at s
  tangent(s: number, out: THREE.Vector3): THREE.Vector3 { return out.copy(this.frame(s, this.tmp2).tan); }
}
