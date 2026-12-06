import * as THREE from 'three';
import { Assets, makeRockGeometry } from './models';
import { mulberry32 } from './textures';
import { atmosphereFrag, nebulaFrag, nebulaVert, planetFrag, planetVert, ringFrag, starFrag, starVert } from './shaders';

export const SUN_DIR = new THREE.Vector3(0.6, 0.33, -0.73).normalize();

const SKY_DISTANCE = 6000;
const PLANET_POS = new THREE.Vector3(-1450, -900, -2750);
const PLANET_RADIUS = 1050;
const RING_NORMAL = new THREE.Vector3(0.3, 0.93, 0.22).normalize();

// The backdrop (nebula, stars, sun, planet) sits "at infinity": it follows the camera's position
// but not its rotation. The asteroid belt and dust live in the world and stream past.
export class Environment {
  private sky = new THREE.Group();
  private disposables: { dispose: () => void }[] = [];
  private starMat: THREE.ShaderMaterial;
  private planetMat: THREE.ShaderMaterial;
  private planet: THREE.Mesh;
  private moon: THREE.Mesh;
  private rocks: THREE.InstancedMesh[] = [];
  private rockData: Float32Array[] = [];
  private dust: THREE.LineSegments;
  private dustPos: Float32Array;
  private dustCount: number;
  private tmpV = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private tmpE = new THREE.Euler();
  private tmpS = new THREE.Vector3();
  private tmpM = new THREE.Matrix4();
  private envRT: THREE.WebGLRenderTarget;
  private cubeRT: THREE.WebGLCubeRenderTarget;

  constructor(renderer: THREE.WebGLRenderer, private scene: THREE.Scene, assets: Assets, low: boolean) {
    const rand = mulberry32(2026);

    // ---- Nebula, baked once ----
    this.cubeRT = new THREE.WebGLCubeRenderTarget(low ? 512 : 1024, { type: THREE.HalfFloatType });
    const bakeScene = new THREE.Scene();
    const bakeMat = new THREE.ShaderMaterial({
      uniforms: { uSunDir: { value: SUN_DIR } },
      vertexShader: nebulaVert,
      fragmentShader: nebulaFrag,
      side: THREE.BackSide,
      depthWrite: false,
    });
    const bakeBox = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), bakeMat);
    bakeScene.add(bakeBox);
    new THREE.CubeCamera(0.1, 10, this.cubeRT).update(renderer, bakeScene);
    bakeMat.dispose();
    bakeBox.geometry.dispose();
    scene.background = this.cubeRT.texture;
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.envRT = pmrem.fromCubemap(this.cubeRT.texture);
    pmrem.dispose();
    scene.environment = this.envRT.texture;
    scene.environmentIntensity = 1.0;

    scene.add(this.sky);

    // ---- Bright stars ----
    const starCount = low ? 1400 : 2800;
    const sp = new Float32Array(starCount * 3), sc = new Float32Array(starCount * 3);
    const ss = new Float32Array(starCount), sph = new Float32Array(starCount);
    for (let i = 0; i < starCount; i++) {
      const u = rand() * 2 - 1, t = rand() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      sp.set([r * Math.cos(t) * SKY_DISTANCE, u * SKY_DISTANCE, r * Math.sin(t) * SKY_DISTANCE], i * 3);
      const big = Math.pow(rand(), 7);
      ss[i] = 1.4 + big * 5.5;
      const temp = rand();
      const lum = 0.5 + big * 3.5 + rand() * 0.4;
      sc.set([lum * (temp < 0.3 ? 1.0 : 0.75), lum * 0.85, lum * (temp < 0.3 ? 0.7 : 1.0)], i * 3);
      sph[i] = rand();
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    starGeo.setAttribute('aColor', new THREE.BufferAttribute(sc, 3));
    starGeo.setAttribute('aSize', new THREE.BufferAttribute(ss, 1));
    starGeo.setAttribute('aPhase', new THREE.BufferAttribute(sph, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uPixelRatio: { value: 1 } },
      vertexShader: starVert,
      fragmentShader: starFrag,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const stars = new THREE.Points(starGeo, this.starMat);
    stars.frustumCulled = false;
    this.sky.add(stars);
    this.disposables.push(starGeo, this.starMat);

    // ---- Sun ----
    const sunMat = new THREE.SpriteMaterial({
      map: assets.glowTex,
      color: new THREE.Color().setRGB(2.6, 2.1, 1.5, THREE.LinearSRGBColorSpace),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    const sun = new THREE.Sprite(sunMat);
    sun.position.copy(SUN_DIR).multiplyScalar(SKY_DISTANCE * 0.95);
    sun.scale.setScalar(420);
    this.sky.add(sun);
    this.disposables.push(sunMat);

    // ---- Planet ----
    const shared = {
      uSunDir: { value: SUN_DIR },
      uCenter: { value: new THREE.Vector3() },
      uRingN: { value: RING_NORMAL },
      uRadius: { value: PLANET_RADIUS },
      uTime: { value: 0 },
    };
    this.planetMat = new THREE.ShaderMaterial({ uniforms: shared, vertexShader: planetVert, fragmentShader: planetFrag });
    const sphere = new THREE.SphereGeometry(1, low ? 64 : 128, low ? 40 : 80);
    this.planet = new THREE.Mesh(sphere, this.planetMat);
    this.planet.position.copy(PLANET_POS);
    this.planet.scale.setScalar(PLANET_RADIUS);
    this.planet.rotation.set(0.22, 0.6, -0.3);
    this.planet.frustumCulled = false;
    this.sky.add(this.planet);

    const atmoMat = new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: planetVert,
      fragmentShader: atmosphereFrag,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const atmo = new THREE.Mesh(sphere, atmoMat);
    atmo.position.copy(PLANET_POS);
    atmo.scale.setScalar(PLANET_RADIUS * 1.05);
    atmo.renderOrder = 1;
    atmo.frustumCulled = false;
    this.sky.add(atmo);

    const ringGeo = new THREE.RingGeometry(1.38, 2.5, low ? 128 : 256, 1);
    const ringMat = new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: planetVert,
      fragmentShader: ringFrag,
      side: THREE.DoubleSide,
      transparent: true,
      depthWrite: false,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(PLANET_POS);
    ring.scale.setScalar(PLANET_RADIUS);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), RING_NORMAL);
    ring.renderOrder = 2;
    ring.frustumCulled = false;
    this.sky.add(ring);
    this.disposables.push(sphere, this.planetMat, atmoMat, ringGeo, ringMat);

    // ---- A cratered moon ----
    const moonGeo = makeRockGeometry(404, 40);
    const moonMat = assets.rockMat.clone();
    moonMat.color.set(0xb8b0c4);
    this.moon = new THREE.Mesh(moonGeo, moonMat);
    this.moon.position.set(520, 330, -2300);
    this.moon.scale.set(105, 98, 105);
    this.sky.add(this.moon);
    this.disposables.push(moonGeo, moonMat);

    // ---- Lights ----
    const sunLight = new THREE.DirectionalLight(new THREE.Color(1.0, 0.93, 0.84), 3.3);
    sunLight.position.copy(SUN_DIR).multiplyScalar(100);
    scene.add(sunLight);
    const bounce = new THREE.DirectionalLight(new THREE.Color(0.45, 0.4, 1.0), 0.7);
    bounce.position.copy(PLANET_POS).normalize().multiplyScalar(100);
    scene.add(bounce);
    scene.add(new THREE.HemisphereLight(new THREE.Color(0.3, 0.25, 0.6), new THREE.Color(0.1, 0.05, 0.2), 0.35));
    // Soft light from above and behind the camera, so the ship's top side reads in the chase view
    const fill = new THREE.DirectionalLight(new THREE.Color(0.72, 0.8, 1.0), 1.25);
    fill.position.set(-0.25, 0.8, 0.6).multiplyScalar(100);
    scene.add(fill);

    // ---- Asteroid belt (scenery only; the ones you can hit are spawned by the game) ----
    const perMesh = low ? 120 : 240;
    for (let m = 0; m < assets.rockGeos.length; m++) {
      const mesh = new THREE.InstancedMesh(assets.rockGeos[m], assets.rockMat, perMesh);
      mesh.frustumCulled = false;
      // x, y, z, scale, rx, ry, rz, spinX, spinY, sx, sy
      const data = new Float32Array(perMesh * 11);
      for (let i = 0; i < perMesh; i++) {
        this.placeRock(data, i, rand, true);
        const shade = 0.55 + rand() * 0.6;
        mesh.setColorAt(i, new THREE.Color(shade * (0.95 + rand() * 0.1), shade * 0.96, shade * (0.92 + rand() * 0.14)));
      }
      mesh.instanceColor!.needsUpdate = true;
      this.rocks.push(mesh);
      this.rockData.push(data);
      scene.add(mesh);
    }
    this.rockRand = rand;

    // ---- Dust streaks, for a sense of speed ----
    this.dustCount = low ? 220 : 520;
    this.dustPos = new Float32Array(this.dustCount * 6);
    const dustCol = new Float32Array(this.dustCount * 6);
    for (let i = 0; i < this.dustCount; i++) {
      const k = i * 6;
      this.dustPos[k] = (rand() * 2 - 1) * 70;
      this.dustPos[k + 1] = (rand() * 2 - 1) * 40;
      this.dustPos[k + 2] = -260 + rand() * 290;
      const b = 0.25 + rand() * 0.55;
      dustCol.set([b * 0.7, b * 0.8, b, 0, 0, 0], k);
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute('position', new THREE.BufferAttribute(this.dustPos, 3));
    dustGeo.setAttribute('color', new THREE.BufferAttribute(dustCol, 3));
    const dustMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.dust = new THREE.LineSegments(dustGeo, dustMat);
    this.dust.frustumCulled = false;
    scene.add(this.dust);
    this.disposables.push(dustGeo, dustMat);
  }

  private rockRand: () => number;

  private placeRock(data: Float32Array, i: number, rand: () => number, initial: boolean) {
    const k = i * 11;
    let x = 0, y = 0;
    // A wide, thin sheet of rocks with a clear corridor down the middle
    const size = 1.2 + Math.pow(rand(), 3.2) * 20;
    // Keep a clear corridor for the fight; the bigger the rock, the further out it sits
    do {
      x = (rand() * 2 - 1) * 640;
      y = (rand() * 2 - 1) * (40 + Math.abs(x) * 0.22) + Math.abs(x) * 0.05;
    } while (Math.abs(x) < 44 + size * 2.5 && Math.abs(y) < 28 + size * 2);
    data[k] = x;
    data[k + 1] = y;
    data[k + 2] = initial ? -1150 + rand() * 1230 : -1100 - rand() * 150;
    data[k + 3] = size;
    data[k + 4] = rand() * 6.28; data[k + 5] = rand() * 6.28; data[k + 6] = rand() * 6.28;
    data[k + 7] = (rand() - 0.5) * 0.5; data[k + 8] = (rand() - 0.5) * 0.5;
    data[k + 9] = 0.75 + rand() * 0.5; data[k + 10] = 0.75 + rand() * 0.5;
  }

  update(dt: number, time: number, scroll: number, speed: number, camera: THREE.PerspectiveCamera, pixelRatio: number, dustScroll = scroll) {
    this.sky.position.copy(camera.position);
    this.starMat.uniforms.uTime.value = time;
    this.starMat.uniforms.uPixelRatio.value = pixelRatio;
    this.planetMat.uniforms.uTime.value = time;
    (this.planetMat.uniforms.uCenter.value as THREE.Vector3).copy(PLANET_POS).add(camera.position);
    this.planet.rotation.y += dt * 0.004;
    this.moon.rotation.y += dt * 0.01;

    for (let m = 0; m < this.rocks.length; m++) {
      const mesh = this.rocks[m], data = this.rockData[m];
      for (let i = 0; i < mesh.count; i++) {
        const k = i * 11;
        data[k + 2] += scroll;
        if (data[k + 2] > 90) this.placeRock(data, i, this.rockRand, false);
        data[k + 4] += data[k + 7] * dt;
        data[k + 5] += data[k + 8] * dt;
        const s = data[k + 3];
        // Grow in from nothing so new rocks never pop
        const fadeIn = THREE.MathUtils.clamp((data[k + 2] + 1100) / 140, 0.001, 1);
        this.tmpE.set(data[k + 4], data[k + 5], data[k + 6]);
        this.tmpQ.setFromEuler(this.tmpE);
        this.tmpV.set(data[k], data[k + 1], data[k + 2]);
        this.tmpS.set(s * data[k + 9] * fadeIn, s * data[k + 10] * fadeIn, s * fadeIn);
        mesh.setMatrixAt(i, this.tmpM.compose(this.tmpV, this.tmpQ, this.tmpS));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    const len = THREE.MathUtils.clamp(speed * 0.05, 0.6, 140);
    const p = this.dustPos;
    for (let i = 0; i < this.dustCount; i++) {
      const k = i * 6;
      let z = p[k + 2] + dustScroll;
      if (z > 30) {
        // Spread respawns over this frame's travel, so at hyperspace speeds they don't arrive as one sheet
        z = -260 - Math.random() * Math.max(30, Math.min(dustScroll, 260));
        p[k] = camera.position.x + (Math.random() * 2 - 1) * 70;
        p[k + 1] = camera.position.y + (Math.random() * 2 - 1) * 40;
      }
      p[k + 2] = z;
      p[k + 3] = p[k]; p[k + 4] = p[k + 1]; p[k + 5] = z - len;
    }
    this.dust.geometry.attributes.position.needsUpdate = true;
  }

  /** The scrolling rocks and dust belong to the old rail mode; free flight brings its own */
  setRail(on: boolean) {
    this.rocks.forEach(r => { r.visible = on; });
    this.dust.visible = on;
  }

  // Where the sun lands on screen (uv) and how visible it is — drives the lens flare
  sunOnScreen(camera: THREE.PerspectiveCamera, out: THREE.Vector3) {
    this.tmpV.copy(SUN_DIR).multiplyScalar(SKY_DISTANCE).add(camera.position).project(camera);
    const behind = this.tmpV.z > 1;
    const edge = Math.max(Math.abs(this.tmpV.x), Math.abs(this.tmpV.y));
    const vis = behind ? 0 : THREE.MathUtils.clamp((1.25 - edge) / 0.35, 0, 1);
    return out.set(this.tmpV.x * 0.5 + 0.5, this.tmpV.y * 0.5 + 0.5, vis);
  }

  dispose() {
    this.disposables.forEach(d => d.dispose());
    this.rocks.forEach(r => r.dispose());
    this.envRT.dispose();
    this.cubeRT.dispose();
    this.scene.background = null;
    this.scene.environment = null;
  }
}
