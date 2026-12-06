import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { Assets, flameGeometry, flameMaterial, glowSprite } from './models';

export function disposeLibrary(lib: ShipLibrary) {
  for (const t of Object.values(lib)) {
    t.mesh.geometry.dispose();
    const m = t.mesh.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.dispose();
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
  phantom: { file: 'Dispatcher', tex: 'Dispatcher_Purple', length: 10, flame: hdr(3.4, 1.2, 6), edge: hdr(1.6, 0.3, 3.4) },
  wingman: { file: 'Challenger', tex: 'Challenger_Green', length: 9.5, flame: hdr(1.2, 4, 2), edge: hdr(0.3, 1.6, 0.8) },
  raider: { file: 'Bob', tex: 'Bob_Orange', length: 7, flame: hdr(5, 2, 0.6), edge: hdr(2.4, 0.5, 0.1) },
  fighter: { file: 'Insurgent', tex: 'Insurgent_Red', length: 9, flame: hdr(5, 1.4, 0.6), edge: hdr(2.6, 0.3, 0.2) },
  heavy: { file: 'Spitfire', tex: 'Spitfire_Red', length: 12, flame: hdr(5, 1.4, 0.6), edge: hdr(2.6, 0.3, 0.2) },
  bomber: { file: 'Omen', tex: 'Omen_Orange', length: 18, flame: hdr(5, 2.2, 0.6), edge: hdr(2.4, 0.6, 0.1) },
  ace: { file: 'Zenith', tex: 'Zenith_Red', length: 11, flame: hdr(6, 0.8, 0.8), edge: hdr(3, 0.2, 0.4) },
  voss: { file: 'Executioner', tex: 'Executioner_Blue', length: 14, flame: hdr(6, 0.6, 1.6), edge: hdr(3, 0.1, 1.2), tint: 0x4a4452 },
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
  mat: THREE.MeshStandardMaterial; // per ship, so hits can flash and damage can char the paint
  flames: THREE.Mesh[];
  glows: THREE.Sprite[];
  flameMat: THREE.ShaderMaterial;
}

export async function loadShips(a: Assets, pause: () => Promise<void> = async () => {}, base = '/models/'): Promise<ShipLibrary> {
  const loader = new OBJLoader();
  const texLoader = new THREE.TextureLoader();
  const kinds = Object.keys(SHIP_SPECS) as ShipKind[];
  const out = {} as ShipLibrary;
  // Download everything in parallel, but parse one model per frame so the warp never hitches
  const files = await Promise.all(kinds.map(kind => Promise.all([
    fetch(`${base}${SHIP_SPECS[kind].file}.obj`).then(r => { if (!r.ok) throw new Error(`model ${r.status}`); return r.text(); }),
    texLoader.loadAsync(`${base}${SHIP_SPECS[kind].tex}.jpg`),
  ])));
  for (let k = 0; k < kinds.length; k++) {
    const kind = kinds[k];
    const spec = SHIP_SPECS[kind];
    await pause();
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
    const s = spec.length / size.z;
    geo.translate(-center.x, -center.y, -center.z);
    geo.scale(s, s, s);
    if (!geo.attributes.normal) geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5, metalness: 0.55, envMapIntensity: 1.3 });
    if (spec.tint) mat.color.setHex(spec.tint);
    const shipMesh = new THREE.Mesh(geo, mat);

    // Engines: cluster the rearmost vertices into left / centre / right
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const len = spec.length, half = len / 2;
    const rear: THREE.Vector3[] = [];
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      if (v.z < -half + len * 0.06) rear.push(v.clone());
    }
    const width = size.x * s;
    const groups: Record<string, THREE.Vector3[]> = { l: [], c: [], r: [] };
    for (const p of rear) groups[p.x < -width * 0.12 ? 'l' : p.x > width * 0.12 ? 'r' : 'c'].push(p);
    const mean = (ps: THREE.Vector3[]) => ps.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(ps.length);
    let engines: THREE.Vector3[] = [];
    if (groups.l.length > 4 && groups.r.length > 4) engines = [mean(groups.l), mean(groups.r)];
    else engines = [mean(rear.length ? rear : [new THREE.Vector3(0, 0, -half)])];
    for (const e of engines) { e.z = -half + 0.05; }

    // Hardpoints: a spread of surface points away from the nose
    const hardpoints: THREE.Vector3[] = [];
    for (let i = 0; i < 10; i++) {
      v.fromBufferAttribute(pos, Math.floor(((i + 0.5) / 10) * pos.count));
      hardpoints.push(v.clone().multiplyScalar(0.92));
    }
    const muzzles = [new THREE.Vector3(-width * 0.18, 0, half * 0.6), new THREE.Vector3(width * 0.18, 0, half * 0.6)];

    const group = new THREE.Group();
    group.add(shipMesh);
    out[kind] = { group, mesh: shipMesh, length: len, radius: Math.max(width, len) * 0.42, engines, hardpoints, muzzles, flameGeo: flameGeometry(len * 0.05) };
  }
  void a;
  return out;
}

// A ready-to-fly copy: shared geometry, its own paint (for hit flashes), flames and engine glow
export function spawnShip(lib: ShipLibrary, kind: ShipKind, a: Assets): ShipInstance {
  const t = lib[kind];
  const spec = SHIP_SPECS[kind];
  const group = new THREE.Group();
  const mat = (t.mesh.material as THREE.MeshStandardMaterial).clone();
  const mesh = new THREE.Mesh(t.mesh.geometry, mat);
  group.add(mesh);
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
  return { group, mat, flames, glows, flameMat };
}
