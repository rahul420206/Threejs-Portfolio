import * as THREE from 'three';
import type { ShipInstance, ShipTemplate } from './ships';

// A ship breaking apart: its hull is cut into chunks (k-means on the triangles, so each chunk is a
// solid-looking piece of the real model), which fly apart tumbling, burning and trailing smoke, with
// secondary blasts. Used when you're shot down (instead of the ship just vanishing) and for the
// lieutenants' deaths.

const cache = new WeakMap<THREE.BufferGeometry, { geo: THREE.BufferGeometry; center: THREE.Vector3 }[]>();

function chunkGeometry(src: THREE.BufferGeometry, n: number) {
  const hit = cache.get(src);
  if (hit) return hit;
  const g = src.index ? src.toNonIndexed() : src;
  const pos = g.attributes.position as THREE.BufferAttribute;
  const tris = Math.floor(pos.count / 3);
  const cen = new Float32Array(tris * 3);
  for (let t = 0; t < tris; t++) {
    for (let k = 0; k < 3; k++) cen[t * 3 + k] = (pos.getComponent(t * 3, k) + pos.getComponent(t * 3 + 1, k) + pos.getComponent(t * 3 + 2, k)) / 3;
  }
  // Seed the centres far apart (farthest-point sampling), then a few k-means passes
  const centers: number[][] = [];
  centers.push([cen[0], cen[1], cen[2]]);
  const dist = new Float32Array(tris).fill(Infinity);
  while (centers.length < Math.min(n, tris)) {
    const c = centers[centers.length - 1];
    let far = 0, best = -1;
    for (let t = 0; t < tris; t++) {
      const d = (cen[t * 3] - c[0]) ** 2 + (cen[t * 3 + 1] - c[1]) ** 2 + (cen[t * 3 + 2] - c[2]) ** 2;
      if (d < dist[t]) dist[t] = d;
      if (dist[t] > best) { best = dist[t]; far = t; }
    }
    centers.push([cen[far * 3], cen[far * 3 + 1], cen[far * 3 + 2]]);
  }
  const owner = new Uint16Array(tris);
  for (let pass = 0; pass < 6; pass++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (let t = 0; t < tris; t++) {
      let bi = 0, bd = Infinity;
      for (let i = 0; i < centers.length; i++) {
        const c = centers[i];
        const d = (cen[t * 3] - c[0]) ** 2 + (cen[t * 3 + 1] - c[1]) ** 2 + (cen[t * 3 + 2] - c[2]) ** 2;
        if (d < bd) { bd = d; bi = i; }
      }
      owner[t] = bi;
      const s = sum[bi];
      s[0] += cen[t * 3]; s[1] += cen[t * 3 + 1]; s[2] += cen[t * 3 + 2]; s[3]++;
    }
    sum.forEach((s, i) => { if (s[3]) centers[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  const names = Object.keys(g.attributes);
  const out = centers.map((c, i) => {
    const mine: number[] = [];
    for (let t = 0; t < tris; t++) if (owner[t] === i) mine.push(t);
    const geo = new THREE.BufferGeometry();
    for (const name of names) {
      const a = g.attributes[name] as THREE.BufferAttribute;
      const arr = new Float32Array(mine.length * 3 * a.itemSize);
      mine.forEach((t, j) => { for (let v = 0; v < 3; v++) for (let k = 0; k < a.itemSize; k++) arr[(j * 3 + v) * a.itemSize + k] = a.getComponent(t * 3 + v, k); });
      geo.setAttribute(name, new THREE.BufferAttribute(arr, a.itemSize));
    }
    const center = new THREE.Vector3(c[0], c[1], c[2]);
    geo.translate(-center.x, -center.y, -center.z); // each piece spins about its own middle
    geo.computeBoundingSphere();
    return { geo, center };
  }).filter(p => (p.geo.attributes.position as THREE.BufferAttribute).count > 0);
  cache.set(src, out);
  return out;
}

export interface WreckPiece { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; burn: number; size: number; fxT: number }
export interface Wreck { group: THREE.Group; pieces: WreckPiece[]; t: number; mat: THREE.MeshStandardMaterial; blasts: number[]; center: THREE.Vector3 }

/** Break `inst` (drawn with `world`, its full world matrix) into burning pieces flying apart */
export function makeWreck(t: ShipTemplate, inst: ShipInstance, world: THREE.Matrix4, vel: THREE.Vector3, pieces = 9): Wreck {
  const group = new THREE.Group();
  // Scorched paint that glows like hot metal at first and cools
  const mat = (inst.mat.clone() as THREE.MeshStandardMaterial);
  mat.color.multiplyScalar(0.55);
  mat.emissive.setRGB(0.55, 0.13, 0.03);
  mat.emissiveIntensity = 1;
  mat.transparent = true;
  const pos = new THREE.Vector3(), quat = new THREE.Quaternion(), scl = new THREE.Vector3();
  world.decompose(pos, quat, scl);
  const list: WreckPiece[] = [];
  const add = (geo: THREE.BufferGeometry, local: THREE.Vector3, m: THREE.Material) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.copy(local).multiply(scl).applyQuaternion(quat).add(pos);
    mesh.quaternion.copy(quat);
    mesh.scale.copy(scl);
    group.add(mesh);
    const out = local.clone().normalize();
    if (!Number.isFinite(out.x)) out.set(0, 1, 0);
    out.applyQuaternion(quat);
    const r = geo.boundingSphere?.radius ?? 1;
    list.push({
      mesh,
      vel: vel.clone().multiplyScalar(0.55).addScaledVector(out, 10 + Math.random() * 22).add(new THREE.Vector3((Math.random() - 0.5) * 10, (Math.random() - 0.2) * 10, (Math.random() - 0.5) * 10)),
      spin: new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4).multiplyScalar(6 / (2 + r)),
      burn: 1.5 + Math.random() * 2.5,
      size: r * Math.max(scl.x, scl.y, scl.z),
      fxT: Math.random() * 0.1,
    });
  };
  if (t.model) {
    // A detailed model: each of its meshes becomes a piece
    t.model.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(t.model.matrixWorld).invert();
    t.model.traverse(o => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const geo = m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      geo.computeBoundingBox();
      const c = geo.boundingBox!.getCenter(new THREE.Vector3());
      geo.translate(-c.x, -c.y, -c.z);
      geo.computeBoundingSphere();
      add(geo, c, mat);
    });
  } else {
    for (const p of chunkGeometry(t.mesh.geometry, pieces)) add(p.geo, p.center, mat);
  }
  const blasts = [0.25 + Math.random() * 0.2, 0.7 + Math.random() * 0.3, 1.3 + Math.random() * 0.4];
  return { group, pieces: list, t: 0, mat, blasts, center: pos.clone() };
}

/** Moves the pieces; returns false once the wreck has burned out and faded */
export function updateWreck(w: Wreck, dt: number, onFire: (p: WreckPiece) => void, onBlast: (at: THREE.Vector3) => void): boolean {
  w.t += dt;
  w.center.set(0, 0, 0);
  for (const p of w.pieces) {
    p.vel.multiplyScalar(Math.exp(-dt * 0.35));
    p.mesh.position.addScaledVector(p.vel, dt);
    p.mesh.rotation.x += p.spin.x * dt;
    p.mesh.rotation.y += p.spin.y * dt;
    p.mesh.rotation.z += p.spin.z * dt;
    w.center.add(p.mesh.position);
    p.burn -= dt;
    p.fxT -= dt;
    if (p.burn > 0 && p.fxT <= 0) { p.fxT = 0.09 + Math.random() * 0.05; onFire(p); }
  }
  if (w.pieces.length) w.center.divideScalar(w.pieces.length);
  while (w.blasts.length && w.t >= w.blasts[0]) {
    w.blasts.shift();
    const p = w.pieces[Math.floor(Math.random() * w.pieces.length)];
    if (p) onBlast(p.mesh.position);
  }
  // The glow cools, then everything fades out
  const cool = Math.exp(-w.t * 0.9);
  w.mat.emissive.setRGB(0.55 * cool, 0.13 * cool, 0.03 * cool);
  w.mat.opacity = 1 - THREE.MathUtils.smoothstep(w.t, 7, 9);
  return w.t < 9;
}

export function disposeWreck(w: Wreck) {
  w.group.removeFromParent();
  w.mat.dispose();
  for (const p of w.pieces) p.mesh.geometry.dispose();
}
