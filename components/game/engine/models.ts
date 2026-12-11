import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm3, mulberry32, makeGlowTexture, makeHullTextures, makeRockTextures, makeWindowTexture } from './textures';
import { makeRockGeometry } from './rock';
export { makeRockGeometry };
import { flameFrag, flameVert } from './shaders';

// Colours above 1.0 are intentional: the frame is rendered in HDR and anything bright blooms.
const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

export interface Assets {
  rockGeos: THREE.BufferGeometry[];
  rockMat: THREE.MeshStandardMaterial;
  hullMat: THREE.MeshStandardMaterial;
  darkMat: THREE.MeshStandardMaterial;
  enemyMat: THREE.MeshStandardMaterial;
  bossMat: THREE.MeshStandardMaterial;
  glassMat: THREE.MeshPhysicalMaterial;
  glowTex: THREE.Texture;
  violetGlow: THREE.MeshBasicMaterial;
  cyanGlow: THREE.MeshBasicMaterial;
  redGlow: THREE.MeshBasicMaterial;
  orangeGlow: THREE.MeshBasicMaterial;
  dispose: () => void;
}

const scaleUV = (geo: THREE.BufferGeometry, su: number, sv: number) => {
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return geo;
};

// `pause` lets the caller hand control back to the browser between the slower steps
export async function createAssets(lowDetail: boolean, pause: () => Promise<void> = async () => {}): Promise<Assets> {
  const rock = makeRockTextures(lowDetail ? 128 : 256);
  rock.map.repeat.set(2, 2);
  rock.normalMap.repeat.set(2, 2);
  await pause();
  const hull = makeHullTextures(lowDetail ? 256 : 512);
  const windows = makeWindowTexture();
  const glowTex = makeGlowTexture();
  await pause();

  const rockGeos = [1, 2, 3].map(s => makeRockGeometry(s * 37, lowDetail ? 10 : 16));

  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x8f867d, map: rock.map, normalMap: rock.normalMap, normalScale: new THREE.Vector2(1.5, 1.5),
    roughness: 0.93, metalness: 0.02, envMapIntensity: 0.5,
  });
  const hullMat = new THREE.MeshStandardMaterial({
    color: 0x8389a0, map: hull.map, normalMap: hull.normalMap, normalScale: new THREE.Vector2(0.7, 0.7),
    roughness: 0.38, metalness: 0.9, envMapIntensity: 2.4, side: THREE.DoubleSide,
  });
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x14151c, roughness: 0.5, metalness: 0.8, envMapIntensity: 1.0, side: THREE.DoubleSide,
  });
  const enemyMat = new THREE.MeshStandardMaterial({
    // Enemies face the player with the sun behind them, so a faint self-glow keeps them readable
    color: 0xa07880, map: hull.map, normalMap: hull.normalMap, roughness: 0.42, metalness: 0.75,
    emissive: 0x3a0c12, emissiveIntensity: 1.0, envMapIntensity: 2.2, side: THREE.DoubleSide, flatShading: true,
  });
  const bossMat = new THREE.MeshStandardMaterial({
    color: 0x565a6a, map: hull.map, normalMap: hull.normalMap, roughness: 0.55, metalness: 0.75,
    emissive: 0xffffff, emissiveMap: windows, emissiveIntensity: 2.0, envMapIntensity: 1.3,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x05060c, roughness: 0.16, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12,
    envMapIntensity: 2.6, emissive: 0x0a2a44, emissiveIntensity: 0.6,
  });
  const violetGlow = new THREE.MeshBasicMaterial({ color: hdr(3.4, 1.1, 7.5) });
  const cyanGlow = new THREE.MeshBasicMaterial({ color: hdr(0.5, 4.2, 7.0) });
  const redGlow = new THREE.MeshBasicMaterial({ color: hdr(9.0, 0.7, 0.35) });
  const orangeGlow = new THREE.MeshBasicMaterial({ color: hdr(8.0, 2.6, 0.4) });

  const dispose = () => {
    [rock.map, rock.normalMap, hull.map, hull.normalMap, windows, glowTex].forEach(t => t.dispose());
    rockGeos.forEach(g => g.dispose());
    [rockMat, hullMat, darkMat, enemyMat, bossMat, glassMat, violetGlow, cyanGlow, redGlow, orangeGlow].forEach(m => m.dispose());
  };

  return { rockGeos, rockMat, hullMat, darkMat, enemyMat, bossMat, glassMat, glowTex, violetGlow, cyanGlow, redGlow, orangeGlow, dispose };
}

export function flameMaterial(core: THREE.Color, edge: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uPower: { value: 1 }, uBoost: { value: 0 }, uCore: { value: core }, uEdge: { value: edge } },
    vertexShader: flameVert,
    fragmentShader: flameFrag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

export function flameGeometry(radius: number) {
  const g = new THREE.CylinderGeometry(radius * 0.08, radius, 1, 14, 1, true);
  g.translate(0, 0.5, 0);
  g.rotateX(Math.PI / 2); // wide end at z = 0, tip at z = +1
  return g;
}

export function glowSprite(a: Assets, color: THREE.Color, size: number) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({
    map: a.glowTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }));
  s.scale.setScalar(size);
  return s;
}

// ---------------------------------------------------------------------------
// Player fighter. Nose points down -Z.
// ---------------------------------------------------------------------------
export interface PlayerShip {
  group: THREE.Group;
  muzzles: THREE.Vector3[];
  wingtips: THREE.Vector3[];
  flames: THREE.Mesh[];
  flameMat: THREE.ShaderMaterial;
  engineGlows: THREE.Sprite[];
}

export function buildPlayerShip(a: Assets): PlayerShip {
  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = group) => {
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  };

  // Fuselage: a lathed spline, flattened into a lifting body
  const profile = new THREE.SplineCurve([
    [0.001, -1.95], [0.3, -1.9], [0.44, -1.2], [0.54, -0.3], [0.5, 0.55], [0.39, 1.35], [0.23, 2.1], [0.09, 2.62], [0.001, 2.78],
  ].map(([r, y]) => new THREE.Vector2(r, y))).getPoints(36);
  const fus = new THREE.LatheGeometry(profile, 32);
  fus.rotateX(-Math.PI / 2);
  fus.scale(1.18, 0.62, 1);
  scaleUV(fus, 2, 2);
  add(fus, a.hullMat);

  const canopy = add(new THREE.SphereGeometry(0.36, 28, 18), a.glassMat);
  canopy.scale.set(0.82, 0.66, 2.35);
  canopy.position.set(0, 0.23, -0.95);

  // Dorsal spine and belly intake
  add(new THREE.BoxGeometry(0.16, 0.12, 1.9), a.darkMat).position.set(0, 0.29, 0.75);
  add(new THREE.BoxGeometry(0.62, 0.16, 1.3), a.darkMat).position.set(0, -0.27, 0.1);
  const nose = add(new THREE.SphereGeometry(0.05, 10, 8), a.cyanGlow);
  nose.position.set(0, 0.0, -2.76);

  const muzzles: THREE.Vector3[] = [];
  const wingtips: THREE.Vector3[] = [];
  const flames: THREE.Mesh[] = [];
  const engineGlows: THREE.Sprite[] = [];
  const flameMat = flameMaterial(hdr(1.3, 2.9, 5.2), hdr(1.1, 0.3, 3.0));

  const wingShape = new THREE.Shape();
  wingShape.moveTo(0.3, -0.95);
  wingShape.lineTo(2.75, 0.95);
  wingShape.lineTo(2.9, 1.55);
  wingShape.lineTo(1.5, 1.22);
  wingShape.lineTo(0.3, 1.5);
  wingShape.closePath();
  const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.07, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.04, bevelSegments: 2 });
  scaleUV(wingGeo, 0.32, 0.32); // extrusions get UVs in world units; bring them to panel scale
  wingGeo.rotateX(Math.PI / 2);

  const finShape = new THREE.Shape();
  finShape.moveTo(0.55, 0.05);
  finShape.lineTo(1.78, 0.05);
  finShape.lineTo(2.02, 1.0);
  finShape.lineTo(1.62, 1.0);
  finShape.closePath();
  const finGeo = new THREE.ExtrudeGeometry(finShape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  scaleUV(finGeo, 0.32, 0.32);
  finGeo.rotateY(-Math.PI / 2);

  const nacelleGeo = new THREE.CylinderGeometry(0.27, 0.32, 2.1, 20);
  nacelleGeo.rotateX(Math.PI / 2);
  scaleUV(nacelleGeo, 3, 2);
  const nozzleGeo = new THREE.TorusGeometry(0.25, 0.05, 10, 24);
  const exhaustGeo = new THREE.CircleGeometry(0.22, 20);
  const intakeGeo = new THREE.CircleGeometry(0.27, 20);
  const gunGeo = new THREE.CylinderGeometry(0.045, 0.06, 1.5, 10);
  gunGeo.rotateX(Math.PI / 2);
  const stripeGeo = new THREE.BoxGeometry(3.05, 0.025, 0.05);
  const sideGeo = new THREE.BoxGeometry(0.025, 0.03, 2.3);
  const flameGeo = flameGeometry(0.21);
  const lightGeo = new THREE.SphereGeometry(0.05, 8, 6);

  for (const side of [1, -1]) {
    const half = new THREE.Group();
    half.scale.x = side;
    group.add(half);

    const wing = new THREE.Group();
    wing.rotation.z = -0.08; // slight anhedral
    wing.position.y = 0.03;
    half.add(wing);
    add(wingGeo, a.hullMat, wing);
    const stripe = add(stripeGeo, a.violetGlow, wing);
    stripe.position.set(1.52, 0.05, 0.01);
    stripe.rotation.y = -Math.atan2(1.9, 2.45);
    add(lightGeo, side > 0 ? a.cyanGlow : a.violetGlow, wing).position.set(2.9, 0.0, 1.3);
    const gun = add(gunGeo, a.darkMat, wing);
    gun.position.set(1.4, -0.14, -0.1);

    add(nacelleGeo, a.hullMat, half).position.set(0.74, -0.02, 0.8);
    add(nozzleGeo, a.darkMat, half).position.set(0.74, -0.02, 1.86);
    add(exhaustGeo, a.cyanGlow, half).position.set(0.74, -0.02, 1.84);
    const intake = add(intakeGeo, a.darkMat, half);
    intake.position.set(0.74, -0.02, -0.26);
    intake.rotation.y = Math.PI;
    const fin = add(finGeo, a.hullMat, half);
    fin.position.set(0.8, 0.12, 0);
    fin.rotation.z = -0.42;
    add(sideGeo, a.violetGlow, half).position.set(0.5, 0.12, 0.2);

    const flame = add(flameGeo, flameMat, half);
    flame.position.set(0.74, -0.02, 1.86);
    flame.scale.z = 2.4;
    flames.push(flame);

    const glow = glowSprite(a, hdr(0.5, 1.4, 3.2), 1.0);
    glow.position.set(0.74 * side, -0.02, 2.0);
    group.add(glow);
    engineGlows.push(glow);

    // Approximate local positions after the wing's anhedral
    muzzles.push(new THREE.Vector3(1.4 * side, -0.22, -0.95));
    wingtips.push(new THREE.Vector3(2.9 * side, -0.2, 1.4));
  }

  return { group, muzzles, wingtips, flames, flameMat, engineGlows };
}

// ---------------------------------------------------------------------------
// Enemies. Noses point down +Z so Object3D.lookAt aims them.
// ---------------------------------------------------------------------------
export function buildDrone(a: Assets, kamikaze = false) {
  const g = new THREE.Group();
  const glow = kamikaze ? a.orangeGlow : a.redGlow;
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), a.enemyMat);
  body.scale.set(0.58, 0.4, 1.55);
  g.add(body);

  const blade = new THREE.Shape();
  blade.moveTo(0.3, -0.9);
  blade.lineTo(0.3, 0.25);
  blade.lineTo(2.1, 1.75);
  blade.lineTo(1.5, -0.3);
  blade.closePath();
  const bladeGeo = new THREE.ExtrudeGeometry(blade, { depth: 0.07, bevelEnabled: false });
  scaleUV(bladeGeo, 0.32, 0.32);
  bladeGeo.rotateX(Math.PI / 2);
  const edgeGeo = new THREE.BoxGeometry(0.1, 0.05, 2.3);
  for (const side of [1, -1]) {
    const half = new THREE.Group();
    half.scale.x = side;
    half.rotation.z = side * 0.22;
    g.add(half);
    half.add(new THREE.Mesh(bladeGeo, a.enemyMat));
    const edge = new THREE.Mesh(edgeGeo, glow);
    edge.position.set(1.22, 0.02, 1.0);
    edge.rotation.y = Math.atan2(1.8, 1.5);
    half.add(edge);
  }
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 8), glow);
  eye.position.set(0, 0.06, 1.25);
  g.add(eye);
  const eyeGlow = glowSprite(a, kamikaze ? hdr(4, 1.3, 0.2) : hdr(3.5, 0.3, 0.15), kamikaze ? 2.2 : 1.3);
  eyeGlow.position.copy(eye.position);
  g.add(eyeGlow);
  const engine = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12), a.orangeGlow);
  engine.position.set(0, 0, -1.36);
  engine.rotation.y = Math.PI;
  g.add(engine);
  g.scale.setScalar(kamikaze ? 1.7 : 2.1);
  return g;
}

export function buildHunter(a: Assets) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.15, 1), a.enemyMat));
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 12), a.orangeGlow);
  eye.position.z = 0.85;
  g.add(eye);
  const eg = glowSprite(a, hdr(4, 1.2, 0.15), 3);
  eg.position.z = 1.0;
  g.add(eg);

  const ring = new THREE.Group();
  ring.name = 'ring';
  ring.add(new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.17, 8, 36), a.enemyMat));
  const prongGeo = new THREE.BoxGeometry(0.22, 1.5, 0.22);
  const tipGeo = new THREE.BoxGeometry(0.3, 0.3, 0.9);
  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i / 3) * Math.PI * 2;
    const prong = new THREE.Mesh(prongGeo, a.enemyMat);
    prong.position.y = 1.5;
    arm.add(prong);
    const tip = new THREE.Mesh(tipGeo, a.redGlow);
    tip.position.set(0, 2.25, 0.45);
    arm.add(tip);
    ring.add(arm);
  }
  g.add(ring);
  g.scale.setScalar(1.45);
  return g;
}

// A power crystal. `tint` is its glow colour (HDR); `base` the colour of the crystal itself.
export function buildCrystal(a: Assets, tint: [number, number, number] = [1.6, 0.5, 4.5], base = 0x7c3aed) {
  const g = new THREE.Group();
  const coreMat = new THREE.MeshStandardMaterial({
    color: base, emissive: hdr(tint[0], tint[1], tint[2]), emissiveIntensity: 1, roughness: 0.15, metalness: 0.2, flatShading: true, envMapIntensity: 2,
  });
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(1.0, 0), coreMat);
  core.scale.set(0.8, 1.35, 0.8);
  core.name = 'core';
  g.add(core);
  const shell = new THREE.Mesh(
    new THREE.OctahedronGeometry(1.0, 0),
    new THREE.MeshBasicMaterial({ color: hdr(tint[0] * 0.6, tint[1] * 0.6, tint[2] * 0.6), wireframe: true, transparent: true, opacity: 0.7 })
  );
  shell.scale.set(1.3, 2.0, 1.3);
  shell.name = 'shell';
  g.add(shell);
  g.add(glowSprite(a, hdr(tint[0] * 0.8, tint[1] * 0.8, tint[2] * 0.8), 9));
  return g;
}

export function buildMissile(a: Assets) {
  const g = new THREE.Group();
  const body = new THREE.CylinderGeometry(0.09, 0.09, 0.9, 8);
  body.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(body, a.darkMat));
  const tip = new THREE.ConeGeometry(0.09, 0.3, 8);
  tip.rotateX(Math.PI / 2);
  tip.translate(0, 0, 0.6);
  g.add(new THREE.Mesh(tip, a.cyanGlow));
  const glow = glowSprite(a, hdr(6, 3, 1), 2.2);
  glow.position.z = -0.6;
  g.add(glow);
  return g;
}

// ---------------------------------------------------------------------------
// Dreadnought: a twin-hulled capital ship with four exposed reactor cores
// ---------------------------------------------------------------------------
export interface BossModel {
  group: THREE.Group;
  cores: { mesh: THREE.Group; local: THREE.Vector3 }[];
  emitter: THREE.Vector3;
  boxes: THREE.Box3[];
  reactor: THREE.Mesh;
}

export function buildBoss(a: Assets): BossModel {
  const group = new THREE.Group();
  const rand = mulberry32(77);
  const parts: THREE.BufferGeometry[] = [];
  const boxes: THREE.Box3[] = [];
  const UV = 1 / 16; // one tile of plating and window lights per 16 units keeps the ship reading as huge

  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    scaleUV(g, Math.max(1, Math.round(Math.max(w, d) * UV)), Math.max(1, Math.round(h * UV)));
    g.translate(x, y, z);
    parts.push(g.toNonIndexed());
    g.dispose();
  };
  // A slab cut from a top-down outline (x, z), `height` thick and centred on y0
  const slab = (pts: [number, number][], height: number, y0: number, bevel = 1.2) => {
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: height - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
    scaleUV(g, UV, UV);
    g.rotateX(Math.PI / 2);
    g.translate(0, y0 + height / 2 - bevel, 0);
    parts.push(g);
  };
  const at = (pts: [number, number][], cx: number, flip: number): [number, number][] => pts.map(([x, z]) => [cx + x * flip, z]);

  for (const s of [1, -1]) {
    const cx = s * 31;
    // Dagger-shaped hull
    slab(at([[0, 68], [5.5, 44], [8, 20], [8, -40], [5, -48], [-5, -48], [-8, -40], [-8, 20], [-5.5, 44]], cx, 1), 11, 0, 1.6);
    slab(at([[0, 32], [4.5, 16], [4.5, -36], [-4.5, -36], [-4.5, 16]], cx, 1), 5, 8);
    box(4, 8, 9, cx, 14.5, -28);
    box(0.6, 9, 0.6, cx, 23, -30);
    // Swept outrigger and its pod
    slab(at([[7, 12], [26, -14], [26, -32], [7, -36]], cx, s), 2.5, -1, 0.8);
    slab(at([[24.5, 6], [27.5, -4], [27.5, -40], [24.5, -44], [21.5, -40], [21.5, -4]], cx, s), 4, -1, 1);
    // Mount for the forward core
    box(8, 5, 12, s * 20, 0, 21);
    boxes.push(new THREE.Box3(new THREE.Vector3(cx - 8, -5.5, -48), new THREE.Vector3(cx + 8, 5.5, 44)));
  }
  // Bridge between the hulls
  slab([[-23, 0], [-16, 8], [16, 8], [23, 0], [23, -26], [16, -30], [-16, -30], [-23, -26]], 7, 0);
  slab([[-9, -4], [9, -4], [11, -24], [-11, -24]], 5, 6);
  slab([[-14, 8], [14, 8], [9, 17], [-9, 17]], 3, -3, 0.8);
  box(7, 9, 7, 0, 12, -20);
  box(0.6, 12, 0.6, 2, 20, -21);
  boxes.push(new THREE.Box3(new THREE.Vector3(-23, -3.5, -30), new THREE.Vector3(23, 3.5, 8)));

  // Greebles: small blocks break up the flat decks and catch the light
  for (let i = 0; i < 120; i++) {
    const w = 0.8 + rand() * 3, h = 0.4 + rand() * 1.6, d = 1.5 + rand() * 6;
    if (rand() < 0.7) {
      const s = rand() < 0.5 ? 1 : -1;
      const outer = rand() < 0.5;
      const x = s * 31 + (outer ? 1 : -1) * (5 + rand() * 1.8);
      box(w, h, d, x, 5.5 + h / 2, -38 + rand() * 60);
    } else {
      box(w, h, d, (rand() < 0.5 ? 1 : -1) * (12 + rand() * 9), 3.5 + h / 2, -26 + rand() * 28);
    }
  }
  const hull = new THREE.Mesh(mergeGeometries(parts)!, a.bossMat);
  parts.forEach(p => p.dispose());
  group.add(hull);

  // Engines
  for (const s of [1, -1]) {
    for (const y of [-2.3, 2.3]) {
      const e = new THREE.Mesh(new THREE.CircleGeometry(1.9, 20), a.cyanGlow);
      e.position.set(s * 31, y, -48.3);
      e.rotation.y = Math.PI;
      group.add(e);
    }
    const eg = glowSprite(a, hdr(1, 3, 7), 40);
    eg.position.set(s * 31, 0, -52);
    group.add(eg);
  }

  // Central reactor
  const reactor = new THREE.Mesh(new THREE.SphereGeometry(5, 24, 16), new THREE.MeshBasicMaterial({ color: hdr(5, 1.4, 8) }));
  reactor.position.set(0, 1.5, 14);
  group.add(reactor);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(8, 0.8, 10, 40), a.darkMat);
  halo.position.copy(reactor.position);
  group.add(halo);
  const rg = glowSprite(a, hdr(3, 0.8, 6), 44);
  rg.position.copy(reactor.position);
  group.add(rg);

  const cores: BossModel['cores'] = [];
  const coreGeo = new THREE.IcosahedronGeometry(3.1, 2);
  const cageGeo = new THREE.TorusGeometry(4.2, 0.4, 8, 28);
  for (const [x, y, z] of [[-20, 6.5, 21], [20, 6.5, 21], [-17, 7.5, -13], [17, 7.5, -13]] as [number, number, number][]) {
    const c = new THREE.Group();
    c.position.set(x, y, z);
    c.add(new THREE.Mesh(coreGeo, a.orangeGlow));
    const cage = new THREE.Mesh(cageGeo, a.darkMat);
    cage.rotation.x = Math.PI / 2;
    c.add(cage);
    const cage2 = new THREE.Mesh(cageGeo, a.darkMat);
    c.add(cage2);
    c.add(glowSprite(a, hdr(6, 1.6, 0.3), 22));
    group.add(c);
    cores.push({ mesh: c, local: c.position.clone() });
  }

  return { group, cores, emitter: reactor.position.clone(), boxes, reactor };
}

// ---------------------------------------------------------------------------
// Space mine: a dark core studded with spikes, with a warning light
// ---------------------------------------------------------------------------
export function buildMine(a: Assets) {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.3, 1), a.darkMat));
  const spike = new THREE.ConeGeometry(0.28, 1.3, 6);
  spike.translate(0, 1.6, 0);
  const dirs = new THREE.IcosahedronGeometry(1, 0).attributes.position as THREE.BufferAttribute;
  const seen = new Set<string>();
  const v = new THREE.Vector3();
  for (let i = 0; i < dirs.count; i++) {
    v.fromBufferAttribute(dirs, i).normalize();
    const k = v.toArray().map(n => n.toFixed(2)).join();
    if (seen.has(k)) continue;
    seen.add(k);
    const m = new THREE.Mesh(spike, a.enemyMat);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
    g.add(m);
  }
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 8), a.redGlow);
  light.name = 'light';
  g.add(light);
  const glow = glowSprite(a, hdr(3, 0.35, 0.15), 4);
  glow.name = 'glow';
  g.add(glow);
  // A red rim so the mine reads against dark space
  const rim = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.07, 6, 32), a.redGlow);
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  g.scale.setScalar(1.9);
  return g;
}

// ---------------------------------------------------------------------------
// Lancer: a long needle-ship that charges a beam
// ---------------------------------------------------------------------------
export function buildLancer(a: Assets) {
  const g = new THREE.Group();
  const body = new THREE.CylinderGeometry(0.35, 0.9, 7, 8);
  body.rotateX(Math.PI / 2);
  g.add(new THREE.Mesh(body, a.enemyMat));
  const needle = new THREE.ConeGeometry(0.35, 3.4, 8);
  needle.rotateX(Math.PI / 2);
  needle.translate(0, 0, 5.2);
  g.add(new THREE.Mesh(needle, a.darkMat));
  const finShape = new THREE.Shape();
  finShape.moveTo(0, -2.5); finShape.lineTo(3.2, -3.4); finShape.lineTo(0.6, 0.8); finShape.closePath();
  const fin = new THREE.ExtrudeGeometry(finShape, { depth: 0.1, bevelEnabled: false });
  fin.rotateX(Math.PI / 2);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(fin, a.enemyMat);
    m.rotation.z = (i / 3) * Math.PI * 2;
    g.add(m);
  }
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.45, 12, 8), a.violetGlow);
  tip.position.z = 6.9;
  tip.name = 'tip';
  g.add(tip);
  const tg = glowSprite(a, hdr(2.4, 0.8, 5), 5);
  tg.position.z = 6.9;
  tg.name = 'tipGlow';
  g.add(tg);
  // Glowing seams along the hull
  const seam = new THREE.BoxGeometry(0.08, 0.08, 6.2);
  for (let i = 0; i < 3; i++) {
    const m = new THREE.Mesh(seam, a.violetGlow);
    const a2 = (i / 3) * Math.PI * 2 + Math.PI / 3;
    m.position.set(Math.cos(a2) * 0.62, Math.sin(a2) * 0.62, 0);
    g.add(m);
  }
  g.scale.setScalar(1.6);
  return g;
}

// ---------------------------------------------------------------------------
// Wingman escort drone
// ---------------------------------------------------------------------------
export function buildWingman(a: Assets) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), a.hullMat);
  body.scale.set(1, 0.6, 1.8);
  g.add(body);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.035, 6, 24), new THREE.MeshBasicMaterial({ color: hdr(0.25, 1.1, 1.8) }));
  ring.name = 'ring';
  g.add(ring);
  const glow = glowSprite(a, hdr(0.3, 1.0, 2), 0.9);
  glow.position.z = 0.9;
  g.add(glow);
  g.scale.setScalar(0.85);
  return g;
}

// Glowing gem used for loot pickups (tinted per kind)
export function buildPickup(a: Assets, color: THREE.Color) {
  const g = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color });
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), mat);
  gem.name = 'gem';
  g.add(gem);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.07, 6, 28), mat);
  halo.name = 'halo';
  g.add(halo);
  g.add(glowSprite(a, color.clone().multiplyScalar(0.7), 4.5));
  return g;
}
