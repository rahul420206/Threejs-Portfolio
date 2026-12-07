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
  player: { file: 'Striker', tex: 'Striker_Blue', length: 9, flame: hdr(1.3, 2.9, 5.2), edge: hdr(1.1, 0.3, 3) },
  phantom: { file: 'Dispatcher', tex: 'Dispatcher_Purple', length: 15, flame: hdr(3.4, 1.2, 6), edge: hdr(1.6, 0.3, 3.4) },
  wingman: { file: 'Challenger', tex: 'Challenger_Green', length: 10.5, flame: hdr(1.2, 4, 2), edge: hdr(0.3, 1.6, 0.8) },
  raider: { file: 'Bob', tex: 'Bob_Orange', length: 11, flame: hdr(5, 2, 0.6), edge: hdr(2.4, 0.5, 0.1) },
  fighter: { file: 'Insurgent', tex: 'Insurgent_Red', length: 13, flame: hdr(5, 1.4, 0.6), edge: hdr(2.6, 0.3, 0.2) },
  heavy: { file: 'Spitfire', tex: 'Spitfire_Red', length: 17, flame: hdr(5, 1.4, 0.6), edge: hdr(2.6, 0.3, 0.2) },
  bomber: { file: 'Omen', tex: 'Omen_Orange', length: 28, flame: hdr(5, 2.2, 0.6), edge: hdr(2.4, 0.6, 0.1) },
  ace: { file: 'Zenith', tex: 'Zenith_Red', length: 15, flame: hdr(6, 0.8, 0.8), edge: hdr(3, 0.2, 0.4) },
  voss: { file: 'Executioner', tex: 'Executioner_Blue', length: 20, flame: hdr(6, 0.6, 1.6), edge: hdr(3, 0.1, 1.2), tint: 0x4a4452 },
};

// What you can fly (swap at the relay's hangar)
export const PLAYER_SHIPS: { id: string; kind: ShipKind; name: string; role: string; blurb: string; stats: { speed: number; agility: number; armor: number; firepower: number }; mods: { agility: number; hullMul: number; damage: number; heatMul: number; speedMul: number; boostMul: number } }[] = [
  { id: 'striker', kind: 'player', name: 'Striker', role: 'Interceptor', blurb: 'Balanced and nimble. The relay\u2019s frontline fighter.', stats: { speed: 3, agility: 4, armor: 3, firepower: 3 }, mods: { agility: 1, hullMul: 1, damage: 1, heatMul: 1, speedMul: 1, boostMul: 1 } },
  { id: 'challenger', kind: 'wingman', name: 'Challenger', role: 'Heavy fighter', blurb: 'Thick armour and heavy cannons. Slower to turn, hits like a truck.', stats: { speed: 2, agility: 2, armor: 5, firepower: 5 }, mods: { agility: 0.82, hullMul: 1.5, damage: 1.6, heatMul: 1.2, speedMul: 0.92, boostMul: 0.9 } },
  { id: 'phantom', kind: 'phantom', name: 'Phantom', role: 'Strike craft', blurb: 'Fastest boost and coolest-running guns. Paper-thin armour.', stats: { speed: 5, agility: 5, armor: 2, firepower: 3 }, mods: { agility: 1.15, hullMul: 0.75, damage: 0.9, heatMul: 0.7, speedMul: 1.12, boostMul: 1.25 } },
];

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
  glows: THREE.Sprite[];
  flameMat: THREE.ShaderMaterial;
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
export function spawnShip(lib: ShipLibrary, kind: ShipKind, a: Assets): ShipInstance {
  const t = lib[kind];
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
  const fgeo = t.flameGeo;
  const flames: THREE.Mesh[] = [];
  const glows: THREE.Sprite[] = [];
  for (const e of t.engines) {
    const f = new THREE.Mesh(fgeo, flameMat);
    f.position.copy(e);
    f.rotation.y = Math.PI; // the flame geometry points +Z; engines face -Z
    f.scale.set(1, 1, t.length * 0.22);
    f.renderOrder = 6;
    group.add(f);
    flames.push(f);
    const g = glowSprite(a, spec.flame.clone().multiplyScalar(0.55), t.length * 0.28);
    g.position.copy(e);
    group.add(g);
    glows.push(g);
  }
  return { group, mat, paint, mats, flames, glows, flameMat };
}
