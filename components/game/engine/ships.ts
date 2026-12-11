import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { Assets, flameGeometry, flameMaterial, glowSprite } from './models';

const disposeObject = (o: THREE.Object3D) => o.traverse(c => {
  const m = c as THREE.Mesh;
  if (!m.isMesh) return;
  m.geometry.dispose();
  (Array.isArray(m.material) ? m.material : [m.material]).forEach(mat => {
    for (const v of Object.values(mat)) if ((v as THREE.Texture)?.isTexture) (v as THREE.Texture).dispose();
    mat.dispose();
  });
});

export function disposeLibrary(lib: ShipLibrary) {
  const seen = new Set<ShipTemplate>();
  for (const t of Object.values(lib)) {
    if (seen.has(t)) continue;
    seen.add(t);
    if (t.model) disposeObject(t.model);
    else {
      t.mesh.geometry.dispose();
      const m = t.mesh.material as THREE.MeshStandardMaterial;
      m.map?.dispose();
      m.dispose();
    }
    t.flameGeo.dispose();
  }
}

// Starfighters from Quaternius' "Ultimate Spaceships" pack (CC0 — public domain, free for any use).
// Files live in public/models (OBJ + a 1024px texture each).
// Flyable: Striker (interceptor), Challenger (heavy, also Juno's ship), Dispatcher (the Phantom). Every model is normalised here so its
// nose points down +Z and its length matches the role, then gets engine flames, glows, and a set of
// surface points where damage (smoke, fire, sparks) can break out.

export type ShipKind = 'player' | 'phantom' | 'wingman' | 'raider' | 'fighter' | 'heavy' | 'bomber' | 'ace' | 'voss';

const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

export const SHIP_SPECS: Record<ShipKind, { file: string; tex: string; length: number; flame: THREE.Color; edge: THREE.Color; tint?: number }> = {
  player: { file: 'Striker', tex: 'Striker_Blue', length: 13, flame: hdr(1.3, 2.9, 5.2), edge: hdr(1.1, 0.3, 3) },
  phantom: { file: 'Dispatcher', tex: 'Dispatcher_Purple', length: 26, flame: hdr(3.4, 1.2, 6), edge: hdr(1.6, 0.3, 3.4) },
  wingman: { file: 'Challenger', tex: 'Challenger_Green', length: 14, flame: hdr(1.2, 4, 2), edge: hdr(0.3, 1.6, 0.8) },
  raider: { file: 'Bob', tex: 'Bob_Orange', length: 18, flame: hdr(5, 2, 0.6), edge: hdr(2.4, 0.5, 0.1) },
  fighter: { file: 'Insurgent', tex: 'Insurgent_Red', length: 20, flame: hdr(5, 1.4, 0.6), edge: hdr(2.6, 0.3, 0.2) },
  heavy: { file: 'Spitfire', tex: 'Spitfire_Red', length: 22, flame: hdr(5, 1.4, 0.6), edge: hdr(2.6, 0.3, 0.2) },
  bomber: { file: 'Omen', tex: 'Omen_Orange', length: 44, flame: hdr(5, 2.2, 0.6), edge: hdr(2.4, 0.6, 0.1) },
  ace: { file: 'Zenith', tex: 'Zenith_Red', length: 23, flame: hdr(6, 0.8, 0.8), edge: hdr(3, 0.2, 0.4) },
  voss: { file: 'Executioner', tex: 'Executioner_Blue', length: 34, flame: hdr(6, 0.6, 1.6), edge: hdr(3, 0.1, 1.2), tint: 0x4a4452 },
};

// What you can fly (pick in the hangar). Every number here changes how the ship flies:
//  speedMul: top speed on thrust · boostMul: boost speed · accel: how quickly it gets there
//  agility: turn rate · hullMul: armour · damage: per bolt · fireRate: shots per second
//  boostCap: size of the boost tank (how long a boost lasts)
// Models shared with enemy ships get their own paint (`hue`: degrees round the colour wheel), so
// you never look like the people you're fighting.
export interface ShipMods { speedMul: number; boostMul: number; accel: number; agility: number; hullMul: number; damage: number; fireRate: number; boostCap: number }
export interface PlayerShipDef {
  id: string; kind: ShipKind; name: string; role: string; maker: string; blurb: string; length: number;
  hue?: number; sat?: number; unlock?: 'campaign'; mods: ShipMods;
}
export const PLAYER_SHIPS: PlayerShipDef[] = [
  { id: 'striker', kind: 'player', name: 'Striker', role: 'Interceptor', maker: 'Relay Defence Force', length: 13, blurb: 'The relay’s frontline fighter. Quick, nimble and easy to fly: the best all-rounder.', mods: { speedMul: 1, boostMul: 1, accel: 1, agility: 1, hullMul: 1, damage: 1, fireRate: 1, boostCap: 1 } },
  { id: 'phantom', kind: 'phantom', name: 'Phantom', role: 'Prototype strike craft', maker: 'Relay Skunkworks', length: 15, blurb: 'The prototype Dax stole has a twin. The fastest ship you can fly, but it can’t take a hit.', mods: { speedMul: 1.1, boostMul: 1.22, accel: 1.3, agility: 1.12, hullMul: 0.72, damage: 0.9, fireRate: 1.05, boostCap: 1.1 } },
  { id: 'zenith', kind: 'ace', name: 'Zenith', role: 'Duelist', maker: 'Captured Black Talon frame', length: 14, hue: 190, sat: 0.9, blurb: 'A captured Black Talon fighter in relay colours. Turns tighter than anything else out here.', mods: { speedMul: 1.04, boostMul: 1.05, accel: 1.1, agility: 1.32, hullMul: 0.9, damage: 1, fireRate: 1.15, boostCap: 0.95 } },
  { id: 'insurgent', kind: 'fighter', name: 'Insurgent', role: 'Raider', maker: 'Outer Colonies Militia', length: 14, hue: 235, sat: 0.85, blurb: 'Built for hit and run: the biggest boost tank and quick off the mark.', mods: { speedMul: 1.06, boostMul: 1.15, accel: 1.22, agility: 1.06, hullMul: 0.85, damage: 0.95, fireRate: 1.1, boostCap: 1.45 } },
  { id: 'challenger', kind: 'wingman', name: 'Challenger', role: 'Heavy fighter', maker: 'Relay Defence Force', length: 15, blurb: 'Juno’s ship. Thick armour and heavy cannons; slower to turn, but it hits like a truck.', mods: { speedMul: 0.93, boostMul: 0.92, accel: 0.88, agility: 0.86, hullMul: 1.5, damage: 1.5, fireRate: 0.95, boostCap: 1 } },
  { id: 'spitfire', kind: 'heavy', name: 'Spitfire', role: 'Gunship', maker: 'Kepler Mining Guild', length: 15, hue: 150, sat: 0.8, blurb: 'Four cannons and a deep magazine. Whatever’s in front of it is in trouble.', mods: { speedMul: 0.96, boostMul: 0.95, accel: 0.95, agility: 0.92, hullMul: 1.25, damage: 1.25, fireRate: 1.3, boostCap: 0.9 } },
  { id: 'bulldog', kind: 'raider', name: 'Bulldog', role: 'Brawler', maker: 'Kepler Mining Guild', length: 14, hue: 175, sat: 0.75, blurb: 'Mining-tug armour bolted to a fighter frame. Slow, ugly and almost impossible to kill.', mods: { speedMul: 0.9, boostMul: 0.94, accel: 0.95, agility: 0.95, hullMul: 1.75, damage: 1.1, fireRate: 1, boostCap: 1 } },
  { id: 'omen', kind: 'bomber', name: 'Omen', role: 'Gunboat', maker: 'Relay Defence Force', length: 22, hue: 165, sat: 0.7, blurb: 'A light gunboat. Massive armour and firepower, and you’ll have to plan your turns.', mods: { speedMul: 0.86, boostMul: 0.88, accel: 0.75, agility: 0.7, hullMul: 2.1, damage: 1.6, fireRate: 1.1, boostCap: 1.2 } },
  { id: 'nightfang', kind: 'voss', name: 'Nightfang', role: 'Warlord’s fighter', maker: 'Obsidian Armada', length: 17, unlock: 'campaign', blurb: 'Kael Voss’s own fighter. Beat him to the gate and it’s yours.', mods: { speedMul: 1.12, boostMul: 1.15, accel: 1.2, agility: 1.15, hullMul: 1.25, damage: 1.3, fireRate: 1.15, boostCap: 1.15 } },
];

// Real numbers for the hangar's stat panel (and a 0..1 rating against the rest of the fleet)
export const BASE_FLIGHT = { max: 215, boost: 300, turn: 77, hull: 100, shots: 11.8 };
export function shipStats(d: PlayerShipDef) {
  const m = d.mods;
  return [
    { key: 'speed', label: 'Top speed', value: Math.round(BASE_FLIGHT.max * m.speedMul), unit: 'm/s', raw: m.speedMul },
    { key: 'boost', label: 'Boost', value: Math.round(BASE_FLIGHT.boost * m.boostMul), unit: 'm/s', raw: m.boostMul * (0.6 + 0.4 * m.boostCap) },
    { key: 'accel', label: 'Acceleration', value: Math.round(m.accel * 100), unit: '', raw: m.accel },
    { key: 'handling', label: 'Handling', value: Math.round(BASE_FLIGHT.turn * m.agility), unit: '°/s', raw: m.agility },
    { key: 'armor', label: 'Armour', value: Math.round(BASE_FLIGHT.hull * m.hullMul), unit: 'hull', raw: m.hullMul },
    { key: 'firepower', label: 'Firepower', value: Math.round(BASE_FLIGHT.shots * m.fireRate * m.damage * 10), unit: 'dps', raw: m.damage * m.fireRate },
  ];
}
export function statRating(key: string, raw: number) {
  const all = PLAYER_SHIPS.map(d => shipStats(d).find(x => x.key === key)!.raw);
  const lo = Math.min(...all), hi = Math.max(...all);
  return hi > lo ? 0.12 + 0.88 * ((raw - lo) / (hi - lo)) : 0.6;
}

// A repaint: the model's own texture turned round the colour wheel (keeps all its shading and decals)
const liveries = new Map<string, THREE.Texture>();
export function livery(src: THREE.Texture, hue: number, sat = 1): THREE.Texture {
  const key = `${src.uuid}:${hue}:${sat}`;
  const hit = liveries.get(key);
  if (hit) return hit;
  const img = src.image as HTMLImageElement | ImageBitmap;
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img as CanvasImageSource, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height);
  const px = d.data;
  // Hue rotation in YIQ space, plus a saturation scale
  const a = (hue * Math.PI) / 180, cs = Math.cos(a) * sat, sn = Math.sin(a) * sat;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], gg = px[i + 1], b = px[i + 2];
    const y = 0.299 * r + 0.587 * gg + 0.114 * b;
    const ii = 0.596 * r - 0.274 * gg - 0.322 * b;
    const q = 0.211 * r - 0.523 * gg + 0.312 * b;
    const i2 = ii * cs - q * sn, q2 = ii * sn + q * cs;
    px[i] = y + 0.956 * i2 + 0.621 * q2;
    px[i + 1] = y - 0.272 * i2 - 0.647 * q2;
    px[i + 2] = y - 1.106 * i2 + 1.703 * q2;
  }
  g.putImageData(d, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.flipY = src.flipY;
  liveries.set(key, t);
  return t;
}

// A ship's template at another size (the player's ships are sized for the cockpit view, not for
// their enemy roles): geometry, engines, gun ports and damage points all scaled together
const scaled = new Map<string, ShipTemplate>();
export function scaledTemplate(t: ShipTemplate, length: number, key: string): ShipTemplate {
  const k = length / t.length;
  if (Math.abs(k - 1) < 1e-3) return t;
  const hit = scaled.get(key);
  if (hit) return hit;
  const sv = (v: THREE.Vector3) => v.clone().multiplyScalar(k);
  let out: ShipTemplate;
  if (t.model) {
    const g = new THREE.Group();
    g.add(t.model.clone(true));
    g.scale.setScalar(k);
    out = { ...t, group: g, model: g, length, radius: t.radius * k, engines: t.engines.map(sv), hardpoints: t.hardpoints.map(sv), muzzles: t.muzzles.map(sv), flameGeo: flameGeometry(length * 0.05) };
  } else {
    const geo = t.mesh.geometry.clone();
    geo.scale(k, k, k);
    geo.computeBoundingSphere();
    const mesh = new THREE.Mesh(geo, t.mesh.material);
    const group = new THREE.Group();
    group.add(mesh);
    out = { group, mesh, length, radius: t.radius * k, engines: t.engines.map(sv), hardpoints: t.hardpoints.map(sv), muzzles: t.muzzles.map(sv), flameGeo: flameGeometry(length * 0.05) };
  }
  scaled.set(key, out);
  return out;
}

/** The player's version of a ship: its size, and its own paint if the model is shared with enemies */
export function playerShip(lib: ShipLibrary, a: Assets, def: PlayerShipDef) {
  const t = scaledTemplate(lib[def.kind], def.length, def.id);
  const inst = spawnShip(lib, def.kind, a, t);
  if (def.hue && !t.model) {
    const src = (lib[def.kind].mesh.material as THREE.MeshStandardMaterial).map;
    if (src) { inst.mat.map = livery(src, def.hue, def.sat ?? 1); inst.mat.needsUpdate = true; }
  }
  return { template: t, inst };
}

export interface ShipTemplate {
  group: THREE.Group; // mesh + flames + glows, nose down +Z, centred
  mesh: THREE.Mesh;
  model?: THREE.Object3D; // a high-detail model (several meshes and materials), when one is installed
  length: number;
  radius: number;
  engines: THREE.Vector3[];
  hardpoints: THREE.Vector3[]; // points on the hull for damage effects
  muzzles: THREE.Vector3[];
  flameGeo: THREE.BufferGeometry;
}

export type ShipLibrary = Record<ShipKind, ShipTemplate>;

export interface ShipInstance {
  group: THREE.Group;
  // Per ship, so hits can flash and damage can char the paint. For a high-detail model it stands in
  // for all of the model's own materials: call paint() after changing its colour or emissive.
  mat: THREE.MeshStandardMaterial;
  paint: () => void;
  mats: THREE.Material[]; // the model's own (per-ship) materials, to dispose with the ship
  flames: THREE.Mesh[];
  cores: THREE.Mesh[]; // the short white-hot inner cone in each nozzle
  glows: THREE.Sprite[];
  flameMat: THREE.ShaderMaterial;
  coreMat: THREE.ShaderMaterial;
  glowSize: number;
  engine: { throttle: number; boost: number; accel: number }; // smoothed, for the exhaust
}

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// Engine exhaust that answers the throttle: a short flicker at idle, a long plume at full thrust, a
// longer white-hot one with bright shock diamonds on afterburner, and a surge while accelerating.
// throttle 0..1, boost 0..1, accel: change in speed (m/s per second) / ~60, -1..1. Call every frame.
export function driveEngines(inst: ShipInstance, len: number, time: number, dt: number, throttle: number, boost: number, accel: number, sputter = 1, reach = 1) {
  const e = inst.engine;
  e.throttle += (clamp(throttle, 0, 1) - e.throttle) * (1 - Math.exp(-dt * 7));
  e.boost += (clamp(boost, 0, 1) - e.boost) * (1 - Math.exp(-dt * (boost > e.boost ? 9 : 3.5)));
  e.accel += (clamp(accel, -1, 1) - e.accel) * (1 - Math.exp(-dt * 5));
  const surge = Math.max(0, e.accel);
  const power = (0.4 + 0.7 * e.throttle + 1.3 * e.boost * reach + 0.6 * surge) * sputter;
  const L = reach * len * (0.14 + 0.32 * e.throttle + 0.55 * e.boost + 0.2 * surge) * (0.95 + 0.05 * Math.sin(time * 41 + len));
  const w = 1 + 0.35 * e.boost + 0.15 * surge;
  for (const f of inst.flames) f.scale.set(w, w, L);
  for (const c of inst.cores) c.scale.set(0.5 * w, 0.5 * w, L * (0.38 + 0.12 * e.boost));
  const u = inst.flameMat.uniforms, cu = inst.coreMat.uniforms;
  u.uTime.value = cu.uTime.value = time;
  u.uPower.value = power;
  cu.uPower.value = power * 1.3;
  u.uBoost.value = cu.uBoost.value = e.boost;
  for (const g of inst.glows) {
    g.scale.setScalar(inst.glowSize * (0.55 + 0.3 * power));
    g.material.opacity = clamp(0.3 + 0.35 * power, 0, 1);
  }
}

// ---------------------------------------------------------------------------
// Optional high-detail models (CC-BY starfighters from Sketchfab; see scripts/ship-models.mjs).
// public/models/hd/manifest.json maps a ship kind to a GLB and how to turn it nose-first. Any kind
// without one keeps its Quaternius model.
// ---------------------------------------------------------------------------
interface HdManifest { ships: Partial<Record<ShipKind, { file: string; rotate?: [number, number, number] }>>; credits?: string[] }
// CC-BY asks for credit: "Title" by Author, shown on the game's title screen
let credits: string[] = [];
export const shipCredits = () => credits;

async function loadHdModels(base: string): Promise<Partial<Record<ShipKind, THREE.Object3D>>> {
  let manifest: HdManifest;
  try {
    const r = await fetch(`${base}hd/manifest.json`);
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) return {};
    manifest = await r.json();
  } catch { return {}; }
  credits = manifest.credits ?? [];
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);
  const out: Partial<Record<ShipKind, THREE.Object3D>> = {};
  await Promise.all(Object.entries(manifest.ships).map(async ([kind, e]) => {
    if (!e) return;
    try {
      const g = await loader.loadAsync(`${base}hd/${e.file}`);
      const r = e.rotate ?? [0, 0, 0];
      g.scene.rotation.set(THREE.MathUtils.degToRad(r[0]), THREE.MathUtils.degToRad(r[1]), THREE.MathUtils.degToRad(r[2]));
      out[kind as ShipKind] = g.scene;
    } catch (err) { console.warn(`HD model for ${kind} unavailable`, err); }
  }));
  draco.dispose();
  return out;
}

// Normalise a detailed model like the OBJ ones: nose down +Z, centred, `length` long. Returns it
// along with every vertex position (in the normalised space), for engines and damage points.
function normaliseModel(scene: THREE.Object3D, length: number) {
  const holder = new THREE.Group();
  holder.add(scene);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const s = length / size.z;
  const root = new THREE.Group();
  const inner = new THREE.Group();
  inner.add(holder);
  holder.position.copy(center).multiplyScalar(-1);
  inner.scale.setScalar(s);
  root.add(inner);
  root.updateMatrixWorld(true);
  const points: THREE.Vector3[] = [];
  const v = new THREE.Vector3();
  root.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.castShadow = false;
    const pos = m.geometry.attributes.position as THREE.BufferAttribute;
    const step = Math.max(1, Math.floor(pos.count / 4000));
    for (let i = 0; i < pos.count; i += step) points.push(v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).clone());
    (Array.isArray(m.material) ? m.material : [m.material]).forEach(mat => {
      const sm = mat as THREE.MeshStandardMaterial;
      if (sm.isMeshStandardMaterial) sm.envMapIntensity = 1.3;
    });
  });
  return { root, points, width: size.x * s, height: size.y * s };
}

// Engines (rearmost vertices clustered left / centre / right), damage points and gun muzzles,
// from a ship's vertices in its normalised space
function shipFeatures(points: THREE.Vector3[], len: number, width: number) {
  const half = len / 2;
  const rear = points.filter(p => p.z < -half + len * 0.06);
  const groups: Record<string, THREE.Vector3[]> = { l: [], c: [], r: [] };
  for (const p of rear) groups[p.x < -width * 0.12 ? 'l' : p.x > width * 0.12 ? 'r' : 'c'].push(p);
  const mean = (ps: THREE.Vector3[]) => ps.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(ps.length);
  const engines = groups.l.length > 4 && groups.r.length > 4 ? [mean(groups.l), mean(groups.r)] : [mean(rear.length ? rear : [new THREE.Vector3(0, 0, -half)])];
  for (const e of engines) e.z = -half + 0.05;
  const hardpoints: THREE.Vector3[] = [];
  for (let i = 0; i < 10; i++) hardpoints.push(points[Math.floor(((i + 0.5) / 10) * points.length)].clone().multiplyScalar(0.92));
  const muzzles = [new THREE.Vector3(-width * 0.18, 0, half * 0.6), new THREE.Vector3(width * 0.18, 0, half * 0.6)];
  return { engines, hardpoints, muzzles };
}

export async function loadShips(a: Assets, pause: () => Promise<void> = async () => {}, base = '/models/'): Promise<ShipLibrary> {
  const loader = new OBJLoader();
  const texLoader = new THREE.TextureLoader();
  const kinds = Object.keys(SHIP_SPECS) as ShipKind[];
  const out = {} as ShipLibrary;
  // Download everything in parallel, but parse one model per frame so the warp never hitches
  const [files, hd] = await Promise.all([
    Promise.all(kinds.map(kind => Promise.all([
      fetch(`${base}${SHIP_SPECS[kind].file}.obj`).then(r => { if (!r.ok) throw new Error(`model ${r.status}`); return r.text(); }),
      texLoader.loadAsync(`${base}${SHIP_SPECS[kind].tex}.jpg`),
    ]))),
    loadHdModels(base),
  ]);
  for (let k = 0; k < kinds.length; k++) {
    const kind = kinds[k];
    const spec = SHIP_SPECS[kind];
    const len = spec.length;
    await pause();
    const detailed = hd[kind];
    if (detailed) {
      const { root, points, width } = normaliseModel(detailed, len);
      const f = shipFeatures(points, len, width);
      // a stand-in mesh (never drawn) keeps the template's shape the same for both kinds of model
      const stand = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial());
      out[kind] = { group: root, mesh: stand, model: root, length: len, radius: Math.max(width, len) * 0.42, ...f, flameGeo: flameGeometry(len * 0.05) };
      continue;
    }
    const obj = loader.parse(files[k][0]);
    const tex = files[k][1];
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    let mesh: THREE.Mesh | null = null;
    obj.traverse(o => { if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh; });
    if (!mesh) throw new Error(`no mesh in ${spec.file}`);
    const m = mesh as THREE.Mesh;
    const geo = (m.geometry as THREE.BufferGeometry).clone();
    geo.computeBoundingBox();
    const box = geo.boundingBox!;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const s = len / size.z;
    geo.translate(-center.x, -center.y, -center.z);
    geo.scale(s, s, s);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.55, envMapIntensity: 1.3 });
    if (spec.tint) mat.color.setHex(spec.tint);
    const shipMesh = new THREE.Mesh(geo, mat);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const points: THREE.Vector3[] = [];
    for (let i = 0; i < pos.count; i++) points.push(new THREE.Vector3().fromBufferAttribute(pos, i));
    const width = size.x * s;
    const group = new THREE.Group();
    group.add(shipMesh);
    out[kind] = { group, mesh: shipMesh, length: len, radius: Math.max(width, len) * 0.42, ...shipFeatures(points, len, width), flameGeo: flameGeometry(len * 0.05) };
  }
  void a;
  return out;
}

// A ready-to-fly copy: shared geometry, its own paint (for hit flashes), flames and engine glow
export function spawnShip(lib: ShipLibrary, kind: ShipKind, a: Assets, template?: ShipTemplate): ShipInstance {
  const t = template ?? lib[kind];
  const spec = SHIP_SPECS[kind];
  const group = new THREE.Group();
  let mat: THREE.MeshStandardMaterial;
  let paint = () => {};
  const mats: THREE.Material[] = [];
  if (t.model) {
    // Detailed model: its own copy of every material, all driven by one stand-in (`mat`): the
    // stand-in's colour multiplies the paint (charring) and its emissive is added (hit flashes)
    const copy = t.model.clone(true);
    const parts: { m: THREE.MeshStandardMaterial; color: THREE.Color; emissive: THREE.Color }[] = [];
    copy.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const list = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).map(m0 => {
        const m1 = m0.clone() as THREE.MeshStandardMaterial;
        mats.push(m1);
        if (m1.color && m1.emissive) parts.push({ m: m1, color: m1.color.clone(), emissive: m1.emissive.clone() });
        return m1;
      });
      mesh.material = Array.isArray(mesh.material) ? list : list[0];
    });
    mat = new THREE.MeshStandardMaterial();
    const proxy = mat;
    paint = () => { for (const p of parts) { p.m.color.copy(p.color).multiply(proxy.color); p.m.emissive.copy(p.emissive).add(proxy.emissive); } };
    proxy.userData.paint = paint;
    group.add(copy);
  } else {
    mat = (t.mesh.material as THREE.MeshStandardMaterial).clone();
    mats.push(mat);
    group.add(new THREE.Mesh(t.mesh.geometry, mat));
  }
  const flameMat = flameMaterial(spec.flame.clone(), spec.edge.clone());
  // The inner core: near-white, tinted by the engine colour
  const coreMat = flameMaterial(spec.flame.clone().lerp(new THREE.Color().setRGB(6, 6, 6.5, THREE.LinearSRGBColorSpace), 0.6), spec.flame.clone().multiplyScalar(1.2));
  const fgeo = t.flameGeo;
  const flames: THREE.Mesh[] = [];
  const cores: THREE.Mesh[] = [];
  const glows: THREE.Sprite[] = [];
  // A small glow at each nozzle (kept small: a big bright sprite hides the ship behind a blob of light)
  const glowSize = t.length * 0.13;
  for (const e of t.engines) {
    const f = new THREE.Mesh(fgeo, flameMat);
    f.position.copy(e);
    f.rotation.y = Math.PI; // the flame geometry points +Z; engines face -Z
    f.scale.set(1, 1, t.length * 0.22);
    f.renderOrder = 6;
    group.add(f);
    flames.push(f);
    const c = new THREE.Mesh(fgeo, coreMat);
    c.position.copy(e);
    c.rotation.y = Math.PI;
    c.renderOrder = 7;
    group.add(c);
    cores.push(c);
    const g = glowSprite(a, spec.flame.clone().multiplyScalar(0.4), glowSize);
    g.position.copy(e);
    group.add(g);
    glows.push(g);
  }
  return { group, mat, paint, mats, flames, cores, glows, flameMat, coreMat, glowSize, engine: { throttle: 0.5, boost: 0, accel: 0 } };
}
