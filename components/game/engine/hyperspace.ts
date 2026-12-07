import * as THREE from 'three';

// The hyperspace tunnel you fly through between star systems: a swirling tube of light streaming
// past, with thousands of star streaks rushing by and the exit glowing ahead. It's drawn on its own
// layer, and while you're inside, the camera sees only that layer (plus your ship), so the world you
// left and the one you're heading for can be swapped behind it without a hitch.
// Everything moves in the shaders: no per-frame CPU work beyond a few uniforms.

export const HYPER_LAYER = 5;

const TUBE_R = 42;
const TUBE_LEN = 2600;
const STREAKS = 900;

const periodicNoise = /* glsl */ `
  float hash(vec2 p, float period){ p.x = mod(p.x, period); return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  // Value noise that wraps every 'period' units in x, so the tube has no seam
  float pnoise(vec2 p, float period){
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i, period), hash(i + vec2(1.0, 0.0), period), u.x),
               mix(hash(i + vec2(0.0, 1.0), period), hash(i + vec2(1.0, 1.0), period), u.x), u.y);
  }`;

export class Hyperspace {
  readonly group = new THREE.Group();
  private uniforms = { uTime: { value: 0 }, uLevel: { value: 0 }, uExit: { value: 0 }, uSpeed: { value: 1900 } };
  private disposables: { dispose(): void }[] = [];

  constructor(scene: THREE.Scene) {
    // ---- The tube: swirling bands of blue and violet light, streaked along its length ----
    const tubeGeo = new THREE.CylinderGeometry(TUBE_R, TUBE_R, TUBE_LEN, 96, 1, true);
    tubeGeo.rotateX(Math.PI / 2); // along +z (the ship's forward); uv.y runs from behind (0) to ahead (1)
    tubeGeo.translate(0, 0, TUBE_LEN / 2 - 320);
    const tubeMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uLevel, uExit;
        varying vec2 vUv;
        ${periodicNoise}
        void main(){
          float z = vUv.y;
          float a = vUv.x + z * 0.55 + uTime * 0.035; // a slow corkscrew
          // Fine streaks scrolling toward you, two speeds for depth
          float s1 = pnoise(vec2(a * 96.0, z * 7.0 + uTime * 8.5), 96.0);
          float s2 = pnoise(vec2(a * 220.0, z * 16.0 + uTime * 15.0), 220.0);
          float streak = pow(s1, 7.0) * 1.8 + pow(s2, 12.0) * 2.6;
          // Soft clouds of colour drifting along the walls
          float cloud = pnoise(vec2(a * 9.0, z * 3.0 + uTime * 2.2), 9.0) * 0.6 + pnoise(vec2(a * 18.0, z * 6.0 + uTime * 4.0), 18.0) * 0.3;
          float hue = pnoise(vec2(a * 5.0, z * 1.5 + uTime * 0.8), 5.0);
          vec3 tint = mix(vec3(0.25, 0.75, 1.6), vec3(0.95, 0.35, 1.7), hue);
          // Deep blue walls, so the bright streaks stand out against them
          vec3 col = vec3(0.012, 0.025, 0.15) * (0.4 + cloud) + tint * (streak * 1.15 + cloud * cloud * 0.14);
          // The exit: the far end glows, and floods the tunnel as you reach it
          float ahead = smoothstep(0.25, 1.0, z);
          col += vec3(0.55, 0.75, 1.3) * pow(ahead, 3.0) * (0.5 + uExit * 5.0);
          col += vec3(0.9, 0.95, 1.2) * uExit * uExit * 0.9;
          float alpha = smoothstep(0.0, 0.1, z) * uLevel;
          gl_FragColor = vec4(col * alpha, 1.0);
        }`,
    });
    const tube = new THREE.Mesh(tubeGeo, tubeMat);
    tube.frustumCulled = false;
    this.disposables.push(tubeGeo, tubeMat);

    // ---- Star streaks: lines rushing past inside the tube (positions are animated in the shader) ----
    const line = new Float32Array(STREAKS * 2 * 4);
    const end = new Float32Array(STREAKS * 2);
    const tint = new Float32Array(STREAKS * 2 * 3);
    const c = new THREE.Color();
    for (let i = 0; i < STREAKS; i++) {
      const ang = Math.random() * Math.PI * 2;
      const r = 7 + Math.pow(Math.random(), 0.6) * (TUBE_R - 9); // denser toward the walls
      const phase = Math.random();
      const speed = 0.65 + Math.random() * 0.7;
      c.setHSL(0.52 + Math.random() * 0.2, 0.7, 0.75 + Math.random() * 0.25);
      if (Math.random() < 0.35) c.setRGB(1, 1, 1);
      for (let e = 0; e < 2; e++) {
        const v = i * 2 + e;
        line.set([ang, r, phase, speed], v * 4);
        end[v] = e;
        tint.set([c.r, c.g, c.b], v * 3);
      }
    }
    const streakGeo = new THREE.BufferGeometry();
    streakGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STREAKS * 2 * 3), 3));
    streakGeo.setAttribute('aLine', new THREE.BufferAttribute(line, 4));
    streakGeo.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    streakGeo.setAttribute('aTint', new THREE.BufferAttribute(tint, 3));
    const streakMat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec4 aLine;
        attribute float aEnd;
        attribute vec3 aTint;
        uniform float uTime, uLevel, uSpeed;
        varying vec3 vCol;
        const float RANGE = 2300.0;
        const float NEAR = -240.0;
        void main(){
          // Each streak loops from far ahead to behind you; the head leads, the tail trails behind it
          float z = NEAR + mod(aLine.z * RANGE - uTime * uSpeed * aLine.w, RANGE);
          float len = (50.0 + 170.0 * aLine.w) * (0.3 + 0.7 * uLevel);
          float zz = z + (1.0 - aEnd) * len;
          vec3 p = vec3(cos(aLine.x) * aLine.y, sin(aLine.x) * aLine.y, zz);
          float fadeFar = 1.0 - smoothstep(RANGE * 0.45, RANGE * 0.95, z - NEAR);
          float fadeNear = smoothstep(NEAR, NEAR + 160.0, z);
          vCol = aTint * mix(0.12, 1.6, aEnd) * fadeFar * fadeNear * uLevel;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        varying vec3 vCol;
        void main(){ gl_FragColor = vec4(vCol, 1.0); }`,
    });
    const streaks = new THREE.LineSegments(streakGeo, streakMat);
    streaks.frustumCulled = false;
    this.disposables.push(streakGeo, streakMat);

    this.group.add(tube, streaks);
    this.group.traverse(o => o.layers.set(HYPER_LAYER));
    this.group.visible = false;
    scene.add(this.group);
  }

  /** level: 0 hidden .. 1 fully in; exit: 0 .. 1 as the way out floods the tunnel */
  update(time: number, pos: THREE.Vector3, quat: THREE.Quaternion, level: number, exit: number) {
    this.group.visible = level > 0.001;
    if (!this.group.visible) return;
    this.group.position.copy(pos);
    this.group.quaternion.copy(quat);
    this.uniforms.uTime.value = time;
    this.uniforms.uLevel.value = level;
    this.uniforms.uExit.value = exit;
  }

  dispose() {
    this.group.removeFromParent();
    this.disposables.forEach(d => d.dispose());
  }
}
