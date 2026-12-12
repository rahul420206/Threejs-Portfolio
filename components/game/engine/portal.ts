import * as THREE from 'three';

// A wormhole portal (think of the rift over New York in The Avengers): a round hole torn in space,
// with a crackling white-hot rim, lightning arcing round its edge, sparks being drawn in, and through
// it a swirl of deep space tinted like the place it leads to. Fly through it to travel there.
// It faces down its local +Z; the hole's plane is z = 0. Everything animates in shaders except the
// lightning (a few short polylines rebuilt every few frames).

const noise = /* glsl */ `
  float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p *= 2.03; a *= 0.5; } return s; }`;

export class Portal {
  readonly group = new THREE.Group();
  readonly radius: number;
  open = 0; // 0 shut .. 1 fully open
  private target = 0;
  private u: Record<string, THREE.IUniform>;
  private bolts: THREE.LineSegments;
  private boltT = 0;
  private disposables: { dispose(): void }[] = [];

  constructor(radius: number, tint: THREE.Color) {
    this.radius = radius;
    this.u = { uTime: { value: 0 }, uOpen: { value: 0 }, uTint: { value: tint }, uR: { value: radius } };
    const u = this.u;
    const R = radius;

    // ---- The view through the hole: swirling deep space receding into the distance ----
    const inner = new THREE.Mesh(new THREE.CircleGeometry(R * 1.02, 128), new THREE.ShaderMaterial({
      uniforms: u, side: THREE.DoubleSide, depthWrite: false, transparent: true,
      vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uOpen, uR; uniform vec3 uTint; varying vec2 vP;
        ${noise}
        void main(){
          vec2 q = vP / uR; float r = length(q); float a = atan(q.y, q.x);
          if (r > uOpen) discard;
          float rr = r / max(uOpen, 0.001);
          // Depth: rings flowing inward, a swirl that tightens toward the centre
          float swirl = a + 1.6 / (rr + 0.25) - uTime * 0.35;
          float depth = 1.0 / (rr + 0.12);
          float clouds = fbm(vec2(swirl * 1.6, depth * 0.9 - uTime * 0.9));
          float rings = pow(0.5 + 0.5 * sin(depth * 6.0 - uTime * 5.0), 6.0);
          // Stars on the far side
          vec2 sg = vec2(swirl * 9.0, depth * 7.0 - uTime * 2.0);
          float star = step(0.985, hash(floor(sg))) * smoothstep(0.5, 0.0, length(fract(sg) - 0.5));
          vec3 col = uTint * (0.05 + 0.5 * clouds * clouds) + vec3(0.5, 0.7, 1.1) * rings * 0.22 * (1.0 - rr);
          col += vec3(1.4, 1.5, 1.8) * star;
          col += uTint * 0.9 * pow(1.0 - rr, 4.0); // the far end, glowing faintly
          col *= smoothstep(1.0, 0.86, rr);
          gl_FragColor = vec4(col, 1.0);
        }`,
    }));
    inner.renderOrder = 4;

    // ---- The rim: turbulent white-blue energy, brightest at the edge of the hole ----
    const rim = new THREE.Mesh(new THREE.RingGeometry(R * 0.82, R * 1.45, 160, 1), new THREE.ShaderMaterial({
      uniforms: u, side: THREE.DoubleSide, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uOpen, uR; uniform vec3 uTint; varying vec2 vP;
        ${noise}
        void main(){
          vec2 q = vP / uR; float r = length(q); float a = atan(q.y, q.x);
          float edge = uOpen;
          float d = r - edge;
          float turb = fbm(vec2(a * 6.0 + uTime * 1.2, r * 8.0 - uTime * 3.0)) - 0.5;
          float band = exp(-pow((d - turb * 0.07) / 0.028, 2.0)); // the hot edge
          float glow = exp(-max(d, 0.0) / 0.07) * step(0.0, d + 0.02) * 0.16; // halo outside
          float inward = exp(-max(-d, 0.0) / 0.04) * step(d, 0.0) * 0.22;     // bleed into the hole
          float flick = 0.75 + 0.25 * sin(uTime * 37.0 + a * 11.0);
          vec3 hot = mix(vec3(2.6, 3.4, 5.5), vec3(5.0), 0.35);
          vec3 col = hot * band * flick * 0.75 + mix(uTint, vec3(1.2, 1.8, 3.2), 0.5) * (glow + inward);
          gl_FragColor = vec4(col * smoothstep(0.0, 0.08, uOpen), 1.0);
        }`,
    }));
    rim.renderOrder = 5;

    // ---- Sparks spiralling into the hole ----
    const N = 700;
    const seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) seed.set([Math.random() * Math.PI * 2, Math.random(), 0.5 + Math.random()], i * 3);
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
    sg.setAttribute('aSeed', new THREE.BufferAttribute(seed, 3));
    const sparks = new THREE.Points(sg, new THREE.ShaderMaterial({
      uniforms: u, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aSeed; uniform float uTime, uOpen, uR; varying float vA;
        void main(){
          float k = fract(aSeed.y + uTime * 0.18 * aSeed.z); // 0: far out .. 1: swallowed
          float r = uR * uOpen * mix(2.1, 0.75, k);
          float a = aSeed.x + k * 2.4;
          vec3 p = vec3(cos(a) * r, sin(a) * r, (1.0 - k) * uR * 0.35 * sin(aSeed.x * 3.0));
          vA = sin(k * 3.1416) * uOpen;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp(260.0 / -mv.z, 1.0, 6.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vA; uniform vec3 uTint;
        void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(mix(vec3(1.6, 2.0, 2.8), uTint, 0.3) * vA * (1.0 - d * 2.0), 1.0); }`,
    }));
    sparks.frustumCulled = false;

    // ---- Lightning crawling round the rim ----
    const SEG = 10, ARCS = 7;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ARCS * SEG * 2 * 3), 3));
    this.bolts = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: new THREE.Color().setRGB(2.2, 2.8, 4.5, THREE.LinearSRGBColorSpace), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.bolts.frustumCulled = false;

    this.group.add(inner, rim, sparks, this.bolts);
    this.disposables.push(inner.geometry, inner.material as THREE.Material, rim.geometry, rim.material as THREE.Material, sg, sparks.material as THREE.Material, bg, this.bolts.material as THREE.Material);
  }

  /** Open (true) or close (false) the portal; it animates there */
  setOpen(on: boolean) { this.target = on ? 1 : 0; }
  /** Ease to part open (0..1): a closing wormhole shrinks as its time runs out */
  setTarget(v: number) { this.target = Math.max(0, Math.min(1, v)); }

  update(dt: number, time: number) {
    // Tears open fast with a slight overshoot, closes faster
    const k = this.target > this.open ? 2.2 : this.target > 0 ? 1.6 : 4; // (shrinking part way is gentler than slamming shut)
    this.open += (this.target - this.open) * (1 - Math.exp(-dt * k));
    if (Math.abs(this.target - this.open) < 0.001) this.open = this.target;
    const wobble = this.open * (1 + 0.012 * Math.sin(time * 6.3) + 0.008 * Math.sin(time * 11.7));
    this.u.uTime.value = time;
    this.u.uOpen.value = wobble;
    this.group.visible = this.open > 0.003;
    this.boltT -= dt;
    if (this.boltT <= 0 && this.group.visible) {
      this.boltT = 0.06 + Math.random() * 0.05;
      const a = this.bolts.geometry.attributes.position as THREE.BufferAttribute;
      const R = this.radius * wobble;
      const SEG = 10;
      for (let arc = 0; arc < a.count / (SEG * 2); arc++) {
        let ang = Math.random() * Math.PI * 2;
        const len = 0.25 + Math.random() * 0.5;
        let px = Math.cos(ang) * R, py = Math.sin(ang) * R, pz = 0;
        for (let s = 0; s < SEG; s++) {
          ang += len / SEG;
          const rr = R * (1 + (Math.random() - 0.5) * 0.12);
          const nx = Math.cos(ang) * rr, ny = Math.sin(ang) * rr, nz = (Math.random() - 0.5) * R * 0.08;
          const i = (arc * SEG + s) * 2;
          a.setXYZ(i, px, py, pz); a.setXYZ(i + 1, nx, ny, nz);
          px = nx; py = ny; pz = nz;
        }
      }
      a.needsUpdate = true;
      (this.bolts.material as THREE.LineBasicMaterial).opacity = 0.5 + Math.random() * 0.5;
    }
  }

  /** Has `p` (world) just passed through the hole, moving from `prev`? */
  passedThrough(prev: THREE.Vector3, p: THREE.Vector3) {
    const inv = this.group.worldToLocal.bind(this.group);
    const a = inv(prev.clone()), b = inv(p.clone());
    if (Math.sign(a.z) === Math.sign(b.z) || a.z === b.z) return false;
    const t = a.z / (a.z - b.z);
    const x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t;
    return Math.hypot(x, y) < this.radius * this.open * 0.95;
  }

  dispose() {
    this.group.removeFromParent();
    this.disposables.forEach(d => d.dispose());
  }
}
