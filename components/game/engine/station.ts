import * as THREE from 'three';
import { Assets, glowSprite } from './models';

const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

// The Perihelion Relay: a comms station with a spinning habitat ring, a central spire carrying the
// big dish, solar wings, and running lights. About 220 units across.
export interface Station {
  group: THREE.Group;
  ring: THREE.Object3D; // spins
  dish: THREE.Object3D;
  beacons: THREE.Sprite[];
  radius: number;
  dispose: () => void;
}

export function buildStation(a: Assets, iss?: THREE.Group): Station {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  if (iss) {
    // The relay is NASA's International Space Station model, with running lights
    iss.rotation.set(0.25, 0.7, 0.1);
    group.add(iss);
    const beacons: THREE.Sprite[] = [];
    const pts: [number, number, number, boolean][] = [[0, 30, 0, true], [140, 0, 0, false], [-140, 0, 0, false], [0, -25, 60, true], [0, -25, -60, true]];
    for (const [x, y, z, red] of pts) {
      const b = glowSprite(a, red ? hdr(6, 0.6, 0.4) : hdr(1, 3, 6), 8);
      b.position.set(x, y, z).applyEuler(iss.rotation);
      group.add(b);
      beacons.push(b);
    }
    return { group, ring: new THREE.Group(), dish: new THREE.Group(), beacons, radius: 150, dispose: () => {} };
  }
  const geo = <T extends THREE.BufferGeometry>(g: T) => { disposables.push(g); return g; };
  const hull = a.hullMat, dark = a.darkMat;
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x223044, emissive: hdr(2.2, 1.7, 0.9), emissiveIntensity: 1, roughness: 0.6 });
  const panelMat = new THREE.MeshStandardMaterial({ color: 0x14203a, emissive: hdr(0.05, 0.12, 0.3), roughness: 0.25, metalness: 0.85, envMapIntensity: 2 });
  disposables.push(windowMat, panelMat);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = group) => { const mesh = new THREE.Mesh(g, m); parent.add(mesh); return mesh; };

  // Spire
  add(geo(new THREE.CylinderGeometry(9, 12, 150, 24)), hull);
  add(geo(new THREE.CylinderGeometry(16, 16, 22, 24)), dark).position.y = 20;
  add(geo(new THREE.CylinderGeometry(16.3, 16.3, 3, 24)), windowMat).position.y = 26;
  add(geo(new THREE.CylinderGeometry(16.3, 16.3, 3, 24)), windowMat).position.y = 14;
  add(geo(new THREE.SphereGeometry(18, 24, 16)), hull).position.y = -78;
  add(geo(new THREE.ConeGeometry(10, 28, 16)), hull).position.y = 89;

  // Habitat ring on four spokes
  const ring = new THREE.Group();
  ring.position.y = 20;
  group.add(ring);
  add(geo(new THREE.TorusGeometry(100, 9, 16, 96)), hull, ring).rotation.x = Math.PI / 2;
  const band = add(geo(new THREE.TorusGeometry(100, 9.3, 4, 96, Math.PI * 2)), windowMat, ring);
  band.rotation.x = Math.PI / 2;
  band.scale.set(1, 1, 0.12);
  for (let i = 0; i < 4; i++) {
    const spoke = add(geo(new THREE.CylinderGeometry(3, 3, 84, 10)), dark, ring);
    const ang = (i / 4) * Math.PI * 2;
    spoke.position.set(Math.cos(ang) * 55, 0, Math.sin(ang) * 55);
    spoke.rotation.set(0, -ang, Math.PI / 2);
  }
  // Greebles on the ring
  for (let i = 0; i < 24; i++) {
    const ang = (i / 24) * Math.PI * 2;
    const b = add(geo(new THREE.BoxGeometry(10, 6, 14)), i % 3 ? hull : dark, ring);
    b.position.set(Math.cos(ang) * 100, 9, Math.sin(ang) * 100);
    b.rotation.y = -ang;
  }

  // Solar wings
  for (const s of [1, -1]) {
    const truss = add(geo(new THREE.BoxGeometry(150, 3, 3)), dark);
    truss.position.set(s * 85, -40, 0);
    for (let k = 0; k < 4; k++) {
      const p = add(geo(new THREE.BoxGeometry(30, 0.8, 46)), panelMat);
      p.position.set(s * (40 + k * 34), -40, 0);
    }
  }

  // Comms dish on top
  const dish = new THREE.Group();
  dish.position.y = 108;
  group.add(dish);
  const bowl = add(geo(new THREE.SphereGeometry(26, 32, 12, 0, Math.PI * 2, 0, Math.PI * 0.32)), hull, dish);
  bowl.rotation.x = Math.PI;
  bowl.position.y = 22;
  add(geo(new THREE.CylinderGeometry(1.2, 1.2, 26, 8)), dark, dish).position.y = 12;
  const emitter = add(geo(new THREE.SphereGeometry(2.6, 12, 8)), a.cyanGlow, dish);
  emitter.position.y = 26;
  const eg = glowSprite(a, hdr(0.8, 2.6, 4), 26);
  eg.position.y = 26;
  dish.add(eg);
  dish.rotation.z = 0.5;

  // Blinking beacons
  const beacons: THREE.Sprite[] = [];
  const beaconAt = (x: number, y: number, z: number, red: boolean) => {
    const b = glowSprite(a, red ? hdr(6, 0.6, 0.4) : hdr(1, 3, 6), 9);
    b.position.set(x, y, z);
    group.add(b);
    beacons.push(b);
  };
  beaconAt(0, 104, 0, true);
  beaconAt(0, -97, 0, true);
  for (const s of [1, -1]) beaconAt(s * 160, -40, 0, false);
  for (let i = 0; i < 4; i++) { const ang = (i / 4) * Math.PI * 2 + 0.4; beaconAt(Math.cos(ang) * 110, 20, Math.sin(ang) * 110, i % 2 === 0); }

  return {
    group, ring, dish, beacons, radius: 115,
    dispose: () => disposables.forEach(d => d.dispose()),
  };
}
