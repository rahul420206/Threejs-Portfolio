import * as THREE from 'three';
import { ShipInstance, ShipTemplate, driveEngines } from './ships';

// The hangar showroom (like the garages in Asphalt and Need for Speed): your ship on a lit turntable
// in a dark hangar bay, the camera drifting round it. Switching ships is a little fly-by: the one on
// the platform lights its engines and shoots off one side, and the next flies in from the other,
// brakes hard and settles onto the turntable. Drag to turn the ship yourself.

const hdr = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

interface Shown { inst: ShipInstance; t: ShipTemplate; holder: THREE.Group; mode: 'in' | 'idle' | 'out'; time: number; dir: number }

export class Showroom {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(34, 1, 0.5, 4000);
  private table = new THREE.Group();
  private shown: Shown | null = null;
  private leaving: Shown[] = [];
  private yaw = 0.7;
  private spin = 0.12; // turntable speed (rad/s) while you're not dragging
  private dragV = 0;
  private dragging = false;
  private size = 14; // length of the ship on show, for framing
  private rest = 3;
  private dust: THREE.Points;
  private disposables: { dispose(): void }[] = [];
  private ringMat: THREE.MeshBasicMaterial;
  private onDone: ((s: Shown) => void) | null = null;

  constructor(env: THREE.Texture | null) {
    const sc = this.scene;
    sc.background = new THREE.Color(0x020308);
    sc.environment = env;
    sc.environmentIntensity = 0.35;
    sc.fog = new THREE.FogExp2(0x03050c, 0.0035);

    // ---- Floor: dark polished deck with a faint glowing grid ----
    const gridC = document.createElement('canvas');
    gridC.width = gridC.height = 512;
    const g = gridC.getContext('2d')!;
    g.fillStyle = '#05070d'; g.fillRect(0, 0, 512, 512);
    g.strokeStyle = 'rgba(80,150,255,0.45)'; g.lineWidth = 2;
    for (let i = 0; i <= 512; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); }
    g.strokeStyle = 'rgba(80,150,255,0.12)'; g.lineWidth = 1;
    for (let i = 0; i <= 512; i += 16) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, 512); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(512, i); g.stroke(); }
    const gridT = new THREE.CanvasTexture(gridC);
    gridT.wrapS = gridT.wrapT = THREE.RepeatWrapping;
    gridT.repeat.set(30, 30);
    gridT.colorSpace = THREE.SRGBColorSpace;
    gridT.anisotropy = 8;
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b0f18, roughness: 0.45, metalness: 0.7, emissive: 0xffffff, emissiveMap: gridT, emissiveIntensity: 0.35 });
    const floor = new THREE.Mesh(new THREE.CircleGeometry(900, 96), floorMat);
    floor.rotation.x = -Math.PI / 2;
    sc.add(floor);
    this.disposables.push(gridT, floorMat, floor.geometry);

    // ---- Turntable: a dark disc with glowing rings ----
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.04, 0.06, 96), new THREE.MeshStandardMaterial({ color: 0x0d1220, roughness: 0.55, metalness: 0.6 }));
    plate.position.y = 0.03;
    this.ringMat = new THREE.MeshBasicMaterial({ color: hdr(0.4, 1.5, 2.8) });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.02, 0.008, 8, 160), this.ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.065;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.004, 6, 140), new THREE.MeshBasicMaterial({ color: hdr(0.3, 1, 2) }));
    inner.rotation.x = Math.PI / 2;
    inner.position.y = 0.062;
    this.table.add(plate, ring, inner);
    sc.add(this.table);
    this.disposables.push(plate.geometry, plate.material as THREE.Material, ring.geometry, this.ringMat, inner.geometry, inner.material as THREE.Material);

    // ---- Back wall: a curved bulkhead with vertical light strips ----
    const wallC = document.createElement('canvas');
    wallC.width = 1024; wallC.height = 256;
    const w = wallC.getContext('2d')!;
    w.fillStyle = '#06080e'; w.fillRect(0, 0, 1024, 256);
    for (let x = 0; x < 1024; x += 64) {
      w.fillStyle = 'rgba(255,255,255,0.025)'; w.fillRect(x + 2, 0, 58, 256);
      w.fillStyle = (x / 64) % 4 === 0 ? 'rgba(120,200,255,0.9)' : 'rgba(255,255,255,0.05)';
      w.fillRect(x + 30, 30, 3, 196);
    }
    w.fillStyle = 'rgba(255,140,60,0.8)'; for (let x = 16; x < 1024; x += 128) w.fillRect(x, 236, 24, 3);
    const wallT = new THREE.CanvasTexture(wallC);
    wallT.wrapS = THREE.RepeatWrapping;
    wallT.repeat.set(4, 1);
    wallT.colorSpace = THREE.SRGBColorSpace;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x0a0d14, roughness: 0.6, metalness: 0.6, emissive: 0xffffff, emissiveMap: wallT, emissiveIntensity: 0.9, side: THREE.BackSide });
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(260, 260, 120, 96, 1, true), wallMat);
    wall.position.y = 60;
    sc.add(wall);
    this.disposables.push(wallT, wallMat, wall.geometry);

    // ---- Light shafts from the ceiling rig ----
    const shaftMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: hdr(0.035, 0.05, 0.08) } },
      vertexShader: /* glsl */ `varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: /* glsl */ `uniform vec3 uColor; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float edge = pow(1.0 - abs(dot(vN, vV)), 1.5); float a = (1.0 - edge) * smoothstep(0.0, 1.0, vY) * 0.5; gl_FragColor = vec4(uColor * a, 1.0); }`,
    });
    for (const [x, z] of [[0, 0], [-1.6, -0.8], [1.6, -0.8]] as [number, number][]) {
      const cone = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 1, 1, 48, 1, true), shaftMat);
      cone.userData.offset = new THREE.Vector2(x, z);
      cone.name = 'shaft';
      sc.add(cone);
      this.disposables.push(cone.geometry);
    }
    this.disposables.push(shaftMat);

    // ---- Dust drifting in the light ----
    const N = 500, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) pos.set([(Math.random() - 0.5) * 2, Math.random(), (Math.random() - 0.5) * 2], i * 3);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dm = new THREE.PointsMaterial({ color: hdr(0.9, 1, 1.2), size: 0.004, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending });
    this.dust = new THREE.Points(dg, dm);
    sc.add(this.dust);
    this.disposables.push(dg, dm);

    // ---- Lights: a key from above the camera, cool and warm rims behind, a dim fill ----
    const key = new THREE.SpotLight(0xffffff, 1, 0, 0.6, 0.6, 0);
    key.position.set(4, 14, 10);
    key.intensity = 3.2;
    const rimL = new THREE.DirectionalLight(0x66ccff, 3.2);
    rimL.position.set(-8, 5, -10);
    const rimR = new THREE.DirectionalLight(0xff7a3c, 2.0);
    rimR.position.set(9, 3, -8);
    const fill = new THREE.HemisphereLight(0x3a4a70, 0x05060a, 0.9);
    sc.add(key, key.target, rimL, rimL.target, rimR, rimR.target, fill);
    this.keyLight = key;
  }

  private keyLight: THREE.SpotLight;

  /** Put a ship on the platform. dir: -1/1 slides it in from the left/right (0: no animation). */
  show(inst: ShipInstance, t: ShipTemplate, dir: number) {
    if (this.shown) {
      const old = this.shown;
      old.mode = 'out';
      old.time = 0;
      old.dir = dir || 1;
      this.leaving.push(old);
    }
    const holder = new THREE.Group();
    holder.add(inst.group);
    inst.group.position.set(0, 0, 0);
    inst.group.quaternion.identity();
    for (const g of inst.glows) g.material.color.multiplyScalar(0.25);
    this.scene.add(holder);
    this.shown = { inst, t, holder, mode: dir ? 'in' : 'idle', time: 0, dir: dir || 1 };
    this.size = t.length;
    // How far the hull reaches below its centre, turned however the turntable turns it
    const box = new THREE.Box3().setFromObject(inst.group);
    const r = Math.max(Math.abs(box.min.y), (box.max.x - box.min.x) * 0.12, (box.max.z - box.min.z) * 0.05);
    this.rest = r + t.length * 0.06 + 0.08 * t.length * 0.62; // + the plate's thickness
    this.frameScale();
  }

  /** Called with each ship once it has left the stage (so it can be disposed) */
  onGone(cb: (inst: ShipInstance) => void) { this.onDone = s => cb(s.inst); }

  drag(dx: number) { this.dragging = true; this.dragV = dx * 0.008; this.yaw += dx * 0.008; }
  release() { this.dragging = false; }

  private frameScale() {
    const L = this.size;
    // Everything in the room is sized from the ship on show
    this.table.scale.set(L * 0.62, L * 0.62, L * 0.62);
    this.dust.scale.set(L * 2.2, L * 1.2, L * 2.2);
    this.dust.position.set(0, 0, 0);
    this.scene.traverse(o => {
      if (o.name !== 'shaft') return;
      const off = o.userData.offset as THREE.Vector2;
      o.scale.set(L * 0.5, L * 1.6, L * 0.5);
      o.position.set(off.x * L * 0.6, L * 0.8, off.y * L * 0.6);
    });
    this.keyLight.position.set(L * 0.25, L * 2.4, -L * 0.35); // overhead and a little behind: lights the top of the ship without a hot spot off the floor
    this.keyLight.distance = 0;
  }

  resize(aspect: number) { this.camera.aspect = aspect; this.camera.updateProjectionMatrix(); }

  update(dt: number, time: number) {
    const L = this.size;
    // Camera: a slow drift round the platform, a little above it
    const ca = 0.35 + Math.sin(time * 0.11) * 0.18;
    const dist = L * 2.15;
    this.camera.position.set(Math.sin(ca) * dist, L * 0.42 + Math.sin(time * 0.17) * L * 0.04, Math.cos(ca) * dist);
    this.camera.lookAt(0, L * 0.16, 0);
    // Turntable
    if (!this.dragging) { this.dragV *= Math.exp(-dt * 3); this.yaw += (this.spin * dt + this.dragV); }
    this.table.rotation.y = this.yaw;
    this.ringMat.color.setRGB(0.4, 1.5, 2.8, THREE.LinearSRGBColorSpace).multiplyScalar(0.8 + 0.2 * Math.sin(time * 2));
    const d = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < d.count; i++) { let y = d.getY(i) + dt * 0.012; if (y > 1) y = 0; d.setY(i, y); }
    d.needsUpdate = true;

    const s = this.shown;
    if (s) {
      s.time += dt;
      const h = s.holder;
      const rest = this.rest; // hover just above the plate (from the ship's own height, so it never sinks in)
      if (s.mode === 'in') {
        // Flies in from the side, nose first, braking hard, then turns onto the platform
        const k = Math.min(1, s.time / 1.15);
        const e = 1 - Math.pow(1 - k, 3);
        h.position.set(-s.dir * (1 - e) * L * 5, rest + (1 - e) * L * 0.35, (1 - e) * L * 0.6);
        h.rotation.set(0, THREE.MathUtils.lerp(s.dir * Math.PI / 2, this.yaw, e * e), -s.dir * 0.5 * (1 - e));
        driveEngines(s.inst, s.t.length, time, dt, 1 - e * 0.8, k < 0.5 ? 1 : 0, -1 + k * 2, 0.32, 0.45);
        if (k >= 1) { s.mode = 'idle'; s.time = 0; }
      } else {
        h.position.set(0, rest + Math.sin(time * 1.3) * L * 0.012, 0);
        h.rotation.set(Math.sin(time * 0.9) * 0.015, this.yaw, Math.sin(time * 0.7) * 0.02);
        driveEngines(s.inst, s.t.length, time, dt, 0.18 + 0.05 * Math.sin(time * 3), 0, 0, 0.22, 0.35);
      }
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const o = this.leaving[i];
      o.time += dt;
      // Lights its engines, turns away and shoots off the other side
      const k = o.time;
      const yawTo = o.dir * Math.PI / 2;
      o.holder.rotation.y = THREE.MathUtils.lerp(o.holder.rotation.y, yawTo, 1 - Math.exp(-dt * 7));
      o.holder.rotation.z = THREE.MathUtils.lerp(o.holder.rotation.z, o.dir * 0.45, 1 - Math.exp(-dt * 5));
      o.holder.position.x += o.dir * (k * k * L * 9) * dt;
      o.holder.position.y += dt * L * 0.15;
      driveEngines(o.inst, o.t.length, time, dt, 1, 1, 1, 0.35, 0.55);
      if (k > 1.2) { this.scene.remove(o.holder); this.leaving.splice(i, 1); this.onDone?.(o); }
    }
  }

  /** Remove everything (the caller disposes the ship instances it gets back) */
  clear(): ShipInstance[] {
    const out: ShipInstance[] = [];
    for (const o of this.leaving) { this.scene.remove(o.holder); out.push(o.inst); }
    this.leaving = [];
    if (this.shown) { this.scene.remove(this.shown.holder); out.push(this.shown.inst); this.shown = null; }
    return out;
  }

  dispose() {
    this.clear();
    this.disposables.forEach(d => d.dispose());
  }
}
