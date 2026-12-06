import * as THREE from 'three';
import { particleFrag, particleVert, trailFrag, trailVert } from './shaders';

export type RGB = [number, number, number];

// ---------------------------------------------------------------------------
// Additive point particles in a ring buffer. HDR colours, so hot ones bloom.
// ---------------------------------------------------------------------------
export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private vel: Float32Array;
  private base: Float32Array;
  private baseSize: Float32Array;
  private life: Float32Array;
  private maxLife: Float32Array;
  private drag: Float32Array;
  private grow: Float32Array;
  private fire: Uint8Array;
  private cursor = 0;
  private mat: THREE.ShaderMaterial;

  constructor(private max: number) {
    this.pos = new Float32Array(max * 3).fill(1e6);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.base = new Float32Array(max * 3);
    this.baseSize = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max).fill(1);
    this.drag = new Float32Array(max);
    this.grow = new Float32Array(max);
    this.fire = new Uint8Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 600 } },
      vertexShader: particleVert,
      fragmentShader: particleFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  setScale(v: number) { this.mat.uniforms.uScale.value = v; }

  // fire = true makes the particle cool from white-hot through orange to red
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: RGB, size: number, life: number, drag = 1.5, grow = 0, fire = false) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.base[k] = c[0]; this.base[k + 1] = c[1]; this.base[k + 2] = c[2];
    this.baseSize[i] = size;
    this.life[i] = this.maxLife[i] = life;
    this.drag[i] = drag;
    this.grow[i] = grow;
    this.fire[i] = fire ? 1 : 0;
  }

  burst(p: THREE.Vector3, count: number, speed: number, palette: RGB[], size: number, life: number, opts: { drag?: number; grow?: number; fire?: boolean; inherit?: THREE.Vector3; gain?: number } = {}) {
    const gain = opts.gain ?? 1;
    for (let n = 0; n < count; n++) {
      const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const s = speed * (0.25 + Math.random() * 0.95);
      const pc = palette[(Math.random() * palette.length) | 0];
      const c: RGB = gain === 1 ? pc : [pc[0] * gain, pc[1] * gain, pc[2] * gain];
      this.emit(
        p.x, p.y, p.z,
        r * Math.cos(t) * s + (opts.inherit?.x ?? 0), r * Math.sin(t) * s + (opts.inherit?.y ?? 0), u * s + (opts.inherit?.z ?? 0),
        c, size * (0.5 + Math.random()), life * (0.5 + Math.random() * 0.8), opts.drag ?? 1.6, opts.grow ?? 0, opts.fire ?? false
      );
    }
  }

  update(dt: number, scroll: number) {
    const { pos, col, vel, base, life, maxLife } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      const k = i * 3;
      life[i] -= dt;
      if (life[i] <= 0) {
        pos[k] = pos[k + 1] = pos[k + 2] = 1e6;
        this.size[i] = 0;
        continue;
      }
      pos[k] += vel[k] * dt;
      pos[k + 1] += vel[k + 1] * dt;
      pos[k + 2] += vel[k + 2] * dt + scroll;
      const d = Math.max(0, 1 - this.drag[i] * dt);
      vel[k] *= d; vel[k + 1] *= d; vel[k + 2] *= d;
      const f = life[i] / maxLife[i];
      if (this.fire[i]) {
        col[k] = base[k] * f;
        col[k + 1] = base[k + 1] * f * f;
        col[k + 2] = base[k + 2] * f * f * f;
      } else {
        col[k] = base[k] * f; col[k + 1] = base[k + 1] * f; col[k + 2] = base[k + 2] * f;
      }
      this.size[i] = this.baseSize[i] * (1 + this.grow[i] * (1 - f));
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = true;
    a.aColor.needsUpdate = true;
    a.aSize.needsUpdate = true;
  }

  dispose() {
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}

// ---------------------------------------------------------------------------
// Energy bolts: one instanced mesh per side
// ---------------------------------------------------------------------------
export class Bolts {
  readonly mesh: THREE.InstancedMesh;
  readonly pos: Float32Array;
  readonly prev: Float32Array;
  readonly vel: Float32Array;
  readonly life: Float32Array;
  readonly dmg: Float32Array;
  readonly pierce: Uint8Array;
  readonly lastHit: unknown[];
  private o = new THREE.Object3D();
  private v = new THREE.Vector3();

  constructor(readonly max: number, geo: THREE.BufferGeometry, color: THREE.Color, private stretch: boolean) {
    this.dmg = new Float32Array(max);
    this.pierce = new Uint8Array(max);
    this.lastHit = new Array(max).fill(null);
    this.pos = new Float32Array(max * 3);
    this.prev = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.o.scale.setScalar(0);
    this.o.updateMatrix();
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.o.matrix);
  }

  spawn(p: THREE.Vector3, v: THREE.Vector3, life: number, dmg = 1, pierce = 0) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] > 0) continue;
      const k = i * 3;
      this.dmg[i] = dmg;
      this.pierce[i] = pierce;
      this.lastHit[i] = null;
      this.pos[k] = this.prev[k] = p.x; this.pos[k + 1] = this.prev[k + 1] = p.y; this.pos[k + 2] = this.prev[k + 2] = p.z;
      this.vel[k] = v.x; this.vel[k + 1] = v.y; this.vel[k + 2] = v.z;
      this.life[i] = life;
      return i;
    }
    return -1;
  }

  kill(i: number) { this.life[i] = 0; }

  clear() { this.life.fill(0); }

  update(dt: number, time: number) {
    const o = this.o;
    for (let i = 0; i < this.max; i++) {
      const k = i * 3;
      if (this.life[i] > 0) {
        this.life[i] -= dt;
        this.prev[k] = this.pos[k]; this.prev[k + 1] = this.pos[k + 1]; this.prev[k + 2] = this.pos[k + 2];
        this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      }
      if (this.life[i] > 0) {
        o.position.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
        if (this.stretch) {
          o.lookAt(this.v.set(this.pos[k] + this.vel[k], this.pos[k + 1] + this.vel[k + 1], this.pos[k + 2] + this.vel[k + 2]));
          o.scale.setScalar(1);
        } else {
          o.rotation.set(0, 0, 0);
          o.scale.setScalar(1 + 0.25 * Math.sin(time * 30 + i));
        }
      } else {
        o.scale.setScalar(0);
      }
      o.updateMatrix();
      this.mesh.setMatrixAt(i, o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

// ---------------------------------------------------------------------------
// Expanding shockwave rings and bright flash sprites
// ---------------------------------------------------------------------------
export class Shockwaves {
  readonly group = new THREE.Group();
  private rings: THREE.Mesh[] = [];
  private age: number[] = [];
  private dur: number[] = [];
  private size: number[] = [];
  private cursor = 0;
  private geo = new THREE.RingGeometry(0.94, 1, 64);

  constructor(count = 10) {
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      }));
      m.visible = false;
      m.renderOrder = 4;
      this.rings.push(m);
      this.age.push(-1); this.dur.push(1); this.size.push(1);
      this.group.add(m);
    }
  }

  spawn(p: THREE.Vector3, size: number, color: RGB, duration = 0.5, facing?: THREE.Vector3) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.rings.length;
    const m = this.rings[i];
    m.position.copy(p);
    if (facing) m.lookAt(facing);
    (m.material as THREE.MeshBasicMaterial).color.setRGB(color[0], color[1], color[2], THREE.LinearSRGBColorSpace);
    this.age[i] = 0; this.dur[i] = duration; this.size[i] = size;
  }

  update(dt: number, scroll: number) {
    for (let i = 0; i < this.rings.length; i++) {
      const m = this.rings[i];
      if (this.age[i] < 0) continue;
      this.age[i] += dt;
      const t = this.age[i] / this.dur[i];
      if (t >= 1) { this.age[i] = -1; m.visible = false; continue; }
      m.visible = true;
      m.position.z += scroll;
      const e = 1 - Math.pow(1 - t, 3);
      m.scale.setScalar(this.size[i] * (0.2 + e * 1.0));
      (m.material as THREE.MeshBasicMaterial).opacity = (1 - t) * (1 - t);
    }
  }

  dispose() {
    this.geo.dispose();
    this.rings.forEach(r => (r.material as THREE.Material).dispose());
  }
}

export class Flashes {
  readonly group = new THREE.Group();
  private sprites: THREE.Sprite[] = [];
  private age: number[] = [];
  private dur: number[] = [];
  private size: number[] = [];
  private cursor = 0;

  constructor(tex: THREE.Texture, count = 14) {
    for (let i = 0; i < count; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      s.visible = false;
      s.renderOrder = 6;
      this.sprites.push(s);
      this.age.push(-1); this.dur.push(1); this.size.push(1);
      this.group.add(s);
    }
  }

  spawn(p: THREE.Vector3, size: number, color: RGB, duration = 0.22) {
    const i = this.cursor;
    this.cursor = (i + 1) % this.sprites.length;
    const s = this.sprites[i];
    s.position.copy(p);
    s.material.color.setRGB(color[0], color[1], color[2], THREE.LinearSRGBColorSpace);
    this.age[i] = 0; this.dur[i] = duration; this.size[i] = size;
  }

  update(dt: number, scroll: number) {
    for (let i = 0; i < this.sprites.length; i++) {
      const s = this.sprites[i];
      if (this.age[i] < 0) continue;
      this.age[i] += dt;
      const t = this.age[i] / this.dur[i];
      if (t >= 1) { this.age[i] = -1; s.visible = false; continue; }
      s.visible = true;
      s.position.z += scroll;
      s.scale.setScalar(this.size[i] * (0.5 + t * 0.9));
      s.material.opacity = (1 - t) * (1 - t);
    }
  }

  dispose() {
    this.sprites.forEach(s => s.material.dispose());
  }
}

// ---------------------------------------------------------------------------
// Tumbling debris chunks
// ---------------------------------------------------------------------------
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private pos: Float32Array;
  private vel: Float32Array;
  private rot: Float32Array;
  private spin: Float32Array;
  private scale: Float32Array;
  private life: Float32Array;
  private cursor = 0;
  private o = new THREE.Object3D();
  private c = new THREE.Color();

  constructor(private max: number, geo: THREE.BufferGeometry, mat: THREE.Material) {
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.rot = new Float32Array(max * 3);
    this.spin = new Float32Array(max * 3);
    this.scale = new Float32Array(max);
    this.life = new Float32Array(max);
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.o.scale.setScalar(0);
    this.o.updateMatrix();
    for (let i = 0; i < max; i++) {
      this.mesh.setMatrixAt(i, this.o.matrix);
      this.mesh.setColorAt(i, this.c.setRGB(1, 1, 1));
    }
  }

  burst(p: THREE.Vector3, count: number, speed: number, size: number, tint: RGB, inherit?: THREE.Vector3) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (i + 1) % this.max;
      const k = i * 3;
      const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const s = speed * (0.35 + Math.random() * 0.9);
      this.pos[k] = p.x; this.pos[k + 1] = p.y; this.pos[k + 2] = p.z;
      this.vel[k] = r * Math.cos(t) * s + (inherit?.x ?? 0);
      this.vel[k + 1] = r * Math.sin(t) * s + (inherit?.y ?? 0);
      this.vel[k + 2] = u * s + (inherit?.z ?? 0);
      this.rot[k] = Math.random() * 6; this.rot[k + 1] = Math.random() * 6; this.rot[k + 2] = Math.random() * 6;
      this.spin[k] = (Math.random() - 0.5) * 14; this.spin[k + 1] = (Math.random() - 0.5) * 14; this.spin[k + 2] = (Math.random() - 0.5) * 14;
      this.scale[i] = size * (0.4 + Math.random() * 0.9);
      this.life[i] = 1.1 + Math.random() * 1.2;
      const shade = 0.7 + Math.random() * 0.5;
      this.mesh.setColorAt(i, this.c.setRGB(tint[0] * shade, tint[1] * shade, tint[2] * shade));
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  update(dt: number, scroll: number) {
    const o = this.o;
    for (let i = 0; i < this.max; i++) {
      const k = i * 3;
      if (this.life[i] > 0) {
        this.life[i] -= dt;
        this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt + scroll;
        this.rot[k] += this.spin[k] * dt; this.rot[k + 1] += this.spin[k + 1] * dt; this.rot[k + 2] += this.spin[k + 2] * dt;
      }
      if (this.life[i] > 0) {
        o.position.set(this.pos[k], this.pos[k + 1], this.pos[k + 2]);
        o.rotation.set(this.rot[k], this.rot[k + 1], this.rot[k + 2]);
        o.scale.setScalar(this.scale[i] * Math.min(1, this.life[i] * 3));
      } else {
        o.scale.setScalar(0);
      }
      o.updateMatrix();
      this.mesh.setMatrixAt(i, o.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() { this.mesh.dispose(); }
}

// ---------------------------------------------------------------------------
// Ribbon trail that hangs in the world while the ship moves on
// ---------------------------------------------------------------------------
export class Trail {
  readonly mesh: THREE.Mesh;
  private pts: Float32Array; // x, y, z per point, newest first
  private positions: Float32Array;
  private alphas: Float32Array;
  private travelled = 0;
  private mat: THREE.ShaderMaterial;

  // `length` is how far behind the head the ribbon stays visible, in world units
  constructor(private count: number, private width: number, color: RGB, private spacing = 1.0, private length = 10) {
    this.pts = new Float32Array(count * 3);
    this.positions = new Float32Array(count * 2 * 3);
    this.alphas = new Float32Array(count * 2);
    const index: number[] = [];
    for (let i = 0; i < count - 1; i++) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setIndex(index);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Vector3(color[0], color[1], color[2]) } },
      vertexShader: trailVert,
      fragmentShader: trailFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  reset(head: THREE.Vector3) {
    for (let i = 0; i < this.count; i++) this.pts.set([head.x, head.y, head.z], i * 3);
  }

  update(head: THREE.Vector3, scroll: number, strength: number) {
    const p = this.pts;
    for (let i = 1; i < this.count; i++) p[i * 3 + 2] += scroll;
    this.travelled += scroll;
    if (this.travelled >= this.spacing) {
      this.travelled = 0;
      p.copyWithin(3, 0, (this.count - 1) * 3);
    }
    p[0] = head.x; p[1] = head.y; p[2] = head.z;
    for (let i = 0; i < this.count; i++) {
      // Fade by distance travelled rather than by sample index, so the ribbon keeps
      // the same length at any speed or frame rate
      const t = Math.min(1, Math.abs(p[i * 3 + 2] - head.z) / this.length);
      const w = this.width * (1 - t * 0.7);
      const k = i * 3, o = i * 6;
      this.positions[o] = p[k] - w; this.positions[o + 1] = p[k + 1]; this.positions[o + 2] = p[k + 2];
      this.positions[o + 3] = p[k] + w; this.positions[o + 4] = p[k + 1]; this.positions[o + 5] = p[k + 2];
      const a = Math.pow(1 - t, 1.8) * Math.min(1, t * 8) * strength;
      this.alphas[i * 2] = this.alphas[i * 2 + 1] = a;
    }
    const at = this.mesh.geometry.attributes;
    at.position.needsUpdate = true;
    at.aAlpha.needsUpdate = true;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

// ---------------------------------------------------------------------------
// Engine trail for free flight: a camera-facing ribbon that follows a ship through any manoeuvre,
// thin and hot at the nozzle, tapering and fading behind (the Star Wars-style streak)
// ---------------------------------------------------------------------------
export class Ribbon {
  readonly mesh: THREE.Mesh;
  private pts: Float32Array;
  private positions: Float32Array;
  private alphas: Float32Array;
  private mat: THREE.ShaderMaterial;
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();

  constructor(private count: number, private width: number, color: RGB, private spacing = 1.6) {
    this.pts = new Float32Array(count * 3);
    this.positions = new Float32Array(count * 2 * 3);
    this.alphas = new Float32Array(count * 2);
    const index: number[] = [];
    for (let i = 0; i < count - 1; i++) { const k = i * 2; index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphas, 1));
    geo.setIndex(index);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Vector3(color[0], color[1], color[2]) } },
      vertexShader: trailVert, fragmentShader: trailFrag,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
  }

  reset(head: THREE.Vector3) { for (let i = 0; i < this.count; i++) this.pts.set([head.x, head.y, head.z], i * 3); }

  update(head: THREE.Vector3, cam: THREE.Vector3, strength: number) {
    const p = this.pts;
    // Teleported (respawn, jump, or frozen during a cutscene): start the trail afresh
    const jx = head.x - p[0], jy = head.y - p[1], jz = head.z - p[2];
    if (jx * jx + jy * jy + jz * jz > 3600) this.reset(head);
    // Lay points down at a fixed spacing, so the trail is the same length at any frame rate
    for (let guard = 0; guard < this.count; guard++) {
      const dx = head.x - p[3], dy = head.y - p[4], dz = head.z - p[5];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < this.spacing) break;
      const k = this.spacing / d;
      const nx = p[3] + dx * k, ny = p[4] + dy * k, nz = p[5] + dz * k;
      p.copyWithin(6, 3, (this.count - 1) * 3);
      p[3] = nx; p[4] = ny; p[5] = nz;
    }
    p[0] = head.x; p[1] = head.y; p[2] = head.z;
    const n = this.count;
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1) * 3, i1 = Math.min(n - 1, i + 1) * 3, k = i * 3;
      this.a.set(p[i0] - p[i1], p[i0 + 1] - p[i1 + 1], p[i0 + 2] - p[i1 + 2]); // along the trail
      this.b.set(cam.x - p[k], cam.y - p[k + 1], cam.z - p[k + 2]); // towards the camera
      this.c.crossVectors(this.a, this.b);
      const l = this.c.length() || 1;
      const t = i / (n - 1);
      const w = this.width * (1 - t * 0.85) / l;
      const o = i * 6;
      this.positions[o] = p[k] - this.c.x * w; this.positions[o + 1] = p[k + 1] - this.c.y * w; this.positions[o + 2] = p[k + 2] - this.c.z * w;
      this.positions[o + 3] = p[k] + this.c.x * w; this.positions[o + 4] = p[k + 1] + this.c.y * w; this.positions[o + 5] = p[k + 2] + this.c.z * w;
      // Fade out near the camera so a trail never smears across the screen
      const camFade = Math.min(1, Math.max(0, (this.b.length() - 20) / 45));
      const alpha = Math.pow(1 - t, 1.7) * Math.min(1, i * 0.6) * strength * camFade;
      this.alphas[i * 2] = this.alphas[i * 2 + 1] = alpha;
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }

  dispose() { this.mesh.geometry.dispose(); this.mat.dispose(); }
}
