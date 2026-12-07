import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';

// Detailed real-world spacecraft from NASA's 3D Resources (public domain; NASA asks only that its
// models aren't used to imply endorsement). Draco-compressed GLBs in public/models/nasa.
// (The Shuttle and Hubble models were dropped: up close they looked too plain next to the ships.)
export interface Props { iss: THREE.Group; voyager: THREE.Group }

// Centre a model and scale its longest side to `size` world units
const fit = (o: THREE.Object3D, size: number) => {
  const box = new THREE.Box3().setFromObject(o);
  const dims = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const s = size / Math.max(dims.x, dims.y, dims.z);
  const wrap = new THREE.Group();
  o.position.sub(center);
  wrap.add(o);
  wrap.scale.setScalar(s);
  o.traverse(m => {
    const mesh = m as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    mats.forEach(mat => { const sm = mat as THREE.MeshStandardMaterial; if (sm.isMeshStandardMaterial) { sm.envMapIntensity = 1.4; sm.roughness = Math.min(sm.roughness, 0.65); } });
  });
  return wrap;
};

export async function loadProps(low: boolean, pause: () => Promise<void>): Promise<Props> {
  const draco = new DRACOLoader();
  draco.setDecoderPath('/draco/');
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  const get = (f: string) => loader.loadAsync(`/models/nasa/${f}.glb`).then(g => g.scene);
  const [iss, voyager] = await Promise.all([get('iss'), get('voyager')]);
  await pause();
  draco.dispose();
  void low;
  return { iss: fit(iss, 300), voyager: fit(voyager, 40) };
}
