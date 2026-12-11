// GLSL for the sky, the planet, the effects and the final camera pass.

export const NOISE = /* glsl */ `
float hash31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash31(i), hash31(i + vec3(1,0,0)), f.x), mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x), mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float fbm(vec3 p){
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; }
  return s;
}
float fbm3(vec3 p){
  float a = 0.5, s = 0.0;
  for (int i = 0; i < 3; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(17.1, 3.7, 9.2); a *= 0.5; }
  return s;
}
`;

// ---------------------------------------------------------------------------
// Nebula: rendered once into a cube map, then reused as backdrop and reflections
// ---------------------------------------------------------------------------
export const nebulaVert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const nebulaFrag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir;
${NOISE}
void main(){
  vec3 d = normalize(vDir);
  vec3 p = d * 1.9;
  vec3 q = vec3(fbm(p), fbm(p + vec3(5.2, 1.3, 2.8)), fbm(p + vec3(1.7, 9.2, 3.1)));
  float f = fbm(p + 2.2 * q);
  float g = fbm(p * 2.3 - 1.7 * q + 4.0);

  vec3 bn = normalize(vec3(0.35, 0.9, 0.2));
  float bd = dot(d, bn) * 2.1;
  float band = exp(-bd * bd); // not pow(): a negative base is undefined in GLSL
  float dens = smoothstep(0.46, 0.9, f) * (0.12 + 0.88 * band);

  vec3 violet = vec3(0.22, 0.09, 0.62);
  vec3 magenta = vec3(0.62, 0.13, 0.42);
  vec3 cyan = vec3(0.05, 0.36, 0.72);
  vec3 col = mix(violet, magenta, smoothstep(0.42, 0.72, q.x));
  col = mix(col, cyan, smoothstep(0.44, 0.74, q.y));
  vec3 neb = col * dens * 0.2;
  neb += vec3(1.0, 0.75, 0.9) * pow(smoothstep(0.66, 0.97, f), 3.0) * band * 0.2;
  float lanes = smoothstep(0.46, 0.72, g);
  neb *= 1.0 - 0.9 * lanes;

  vec3 sky = vec3(0.002, 0.003, 0.008) + vec3(0.007, 0.005, 0.016) * band + neb;

  // Fine star dust (the bright stars are separate sprites so they stay sharp)
  vec3 sp = d * 240.0;
  vec3 id = floor(sp);
  float h = hash31(id);
  float star = step(0.988 - band * 0.012, h) * (1.0 - smoothstep(0.0, 0.45, length(fract(sp) - 0.5)));
  sky += star * (0.25 + 0.75 * hash31(id + 7.0)) * mix(vec3(0.7, 0.8, 1.0), vec3(1.0, 0.85, 0.7), hash31(id + 3.0)) * 0.6;

  // The sun, baked in so it shows up in reflections on the hull
  float sd = max(dot(d, normalize(uSunDir)), 0.0);
  sky += vec3(1.0, 0.86, 0.68) * (pow(sd, 2600.0) * 16.0 + pow(sd, 220.0) * 0.5 + pow(sd, 24.0) * 0.05);

  gl_FragColor = vec4(sky, 1.0);
}`;

// ---------------------------------------------------------------------------
// Stars
// ---------------------------------------------------------------------------
export const starVert = /* glsl */ `
attribute float aSize;
attribute vec3 aColor;
attribute float aPhase;
uniform float uTime;
uniform float uPixelRatio;
varying vec3 vColor;
void main(){
  float tw = 0.75 + 0.25 * sin(uTime * (1.0 + aPhase * 2.0) + aPhase * 40.0);
  vColor = aColor * tw;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = aSize * uPixelRatio;
}`;

export const starFrag = /* glsl */ `
precision highp float;
varying vec3 vColor;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 5.0) - 0.007;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

// ---------------------------------------------------------------------------
// Gas giant, its atmosphere and its rings
// ---------------------------------------------------------------------------
const RING = /* glsl */ `
const float RIN = 1.38;
const float ROUT = 2.5;
float ringDensity(float r){
  float x = (r - RIN) / (ROUT - RIN);
  if (x < 0.0 || x > 1.0) return 0.0;
  float d = 0.55 + 0.45 * sin(x * 96.0 + 3.0 * sin(x * 17.0));
  d *= 0.55 + 0.45 * vnoise(vec3(x * 150.0, 0.5, 0.5));
  d *= 0.3 + 0.7 * smoothstep(0.0, 0.45, x);
  d *= 0.08 + 0.92 * smoothstep(0.0, 0.035, abs(x - 0.63));
  d *= 0.3 + 0.7 * smoothstep(0.0, 0.012, abs(x - 0.31));
  d *= smoothstep(0.0, 0.03, x) * (1.0 - smoothstep(0.94, 1.0, x));
  return clamp(d, 0.0, 1.0);
}`;

export const planetVert = /* glsl */ `
varying vec3 vObj;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
void main(){
  vObj = position;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const planetFrag = /* glsl */ `
precision highp float;
varying vec3 vObj;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
uniform vec3 uSunDir;
uniform vec3 uCenter;
uniform vec3 uRingN;
uniform float uRadius;
uniform float uTime;
${NOISE}
${RING}
void main(){
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 L = normalize(uSunDir);
  vec3 p = normalize(vObj);

  // Turbulent latitude bands
  float turb = fbm(vec3(p.x * 3.0, p.y * 9.0, p.z * 3.0) + vec3(uTime * 0.003, 0.0, 0.0));
  float swirl = fbm(p * vec3(7.0, 16.0, 7.0) + turb * 2.0);
  float lat = p.y + (turb - 0.5) * 0.11 + (swirl - 0.5) * 0.04;
  float bands = fbm(vec3(lat * 10.0, 0.3, 0.7));
  float fine = fbm3(vec3(lat * 44.0, 1.7, 0.2));
  float t = bands * 0.72 + fine * 0.28;

  vec3 cA = vec3(0.05, 0.05, 0.20);
  vec3 cB = vec3(0.26, 0.17, 0.60);
  vec3 cC = vec3(0.70, 0.60, 0.88);
  vec3 cD = vec3(0.98, 0.78, 0.62);
  vec3 col = mix(cA, cB, smoothstep(0.26, 0.44, t));
  col = mix(col, cC, smoothstep(0.44, 0.60, t));
  col = mix(col, cD, smoothstep(0.62, 0.80, t));
  col *= 0.8 + 0.4 * swirl;

  // A long-lived storm
  vec3 sc = normalize(vec3(0.55, -0.30, 0.78));
  vec3 sd = p - sc;
  float storm = 1.0 - smoothstep(0.04, 0.20, length(sd * vec3(1.0, 2.3, 1.0)) + (swirl - 0.5) * 0.06);
  col = mix(col, vec3(1.0, 0.52, 0.40) * (0.7 + 0.6 * swirl), storm * 0.75);

  col *= mix(1.0, 0.5, smoothstep(0.55, 1.0, abs(p.y)));

  float ndl = dot(N, L);
  float day = smoothstep(-0.06, 0.55, ndl);
  vec3 lit = col * day * 1.35;
  // Warm light where the sun grazes the cloud tops
  lit += col * vec3(1.0, 0.42, 0.22) * smoothstep(-0.14, 0.04, ndl) * (1.0 - smoothstep(0.04, 0.3, ndl)) * 0.3;

  // Shadow cast by the rings
  float denom = dot(L, uRingN);
  if (abs(denom) > 0.0001) {
    float tt = dot(uCenter - vWorldPos, uRingN) / denom;
    if (tt > 0.0) {
      float r = length(vWorldPos + L * tt - uCenter) / uRadius;
      lit *= 1.0 - 0.72 * ringDensity(r);
    }
  }

  lit += col * 0.01;

  float fr = pow(1.0 - max(dot(N, V), 0.0), 3.2);
  lit += vec3(0.42, 0.50, 1.0) * fr * (0.08 + 0.92 * smoothstep(-0.25, 0.4, ndl)) * 1.1;

  gl_FragColor = vec4(lit, 1.0);
}`;

export const atmosphereFrag = /* glsl */ `
precision highp float;
varying vec3 vWorldPos;
varying vec3 vWorldNormal;
uniform vec3 uSunDir;
void main(){
  vec3 N = normalize(vWorldNormal);
  vec3 V = normalize(cameraPosition - vWorldPos);
  float rim = smoothstep(0.0, 0.3, -dot(N, V));
  rim = rim * rim;
  float sun = smoothstep(-0.35, 0.5, dot(N, normalize(uSunDir)));
  gl_FragColor = vec4(vec3(0.38, 0.48, 1.0) * rim * sun * 1.5, 1.0);
}`;

export const ringFrag = /* glsl */ `
precision highp float;
varying vec3 vObj;
varying vec3 vWorldPos;
uniform vec3 uSunDir;
uniform vec3 uCenter;
uniform vec3 uRingN;
uniform float uRadius;
${NOISE}
${RING}
void main(){
  float r = length(vObj.xy);
  float d = ringDensity(r);
  if (d < 0.004) discard;
  float x = (r - RIN) / (ROUT - RIN);
  vec3 L = normalize(uSunDir);
  vec3 V = normalize(cameraPosition - vWorldPos);

  vec3 col = mix(vec3(0.50, 0.40, 0.72), vec3(0.98, 0.86, 0.74), vnoise(vec3(x * 22.0, 3.0, 1.0)));
  col = mix(col, vec3(0.62, 0.74, 1.0), smoothstep(0.7, 1.0, x) * 0.6);

  float facing = abs(dot(uRingN, L));
  float light = 0.35 + 0.65 * facing;
  // Dust lights up when the sun is behind it
  float fwd = pow(max(dot(-V, L), 0.0), 6.0);
  light += fwd * 1.6;

  // Planet shadow across the rings
  vec3 oc = vWorldPos - uCenter;
  float b = dot(oc, L);
  float disc = b * b - (dot(oc, oc) - uRadius * uRadius);
  float shadow = step(b, 0.0) * smoothstep(0.0, uRadius * uRadius * 0.03, disc);
  light *= 1.0 - 0.94 * shadow;

  gl_FragColor = vec4(col * light * 0.95, d * 0.9);
}`;

// ---------------------------------------------------------------------------
// Particles
// ---------------------------------------------------------------------------
export const particleVert = /* glsl */ `
attribute vec3 aColor;
attribute float aSize;
uniform float uScale;
varying vec3 vColor;
void main(){
  vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uScale / max(-mv.z, 0.1), 220.0);
}`;

export const particleFrag = /* glsl */ `
precision highp float;
varying vec3 vColor;
void main(){
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 3.6) - 0.027;
  if (a <= 0.0) discard;
  gl_FragColor = vec4(vColor * a, 1.0);
}`;

// ---------------------------------------------------------------------------
// Engine exhaust
// ---------------------------------------------------------------------------
export const flameVert = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
void main(){
  vUv = uv;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

export const flameFrag = /* glsl */ `
precision highp float;
varying vec2 vUv;
varying vec3 vN;
varying vec3 vV;
uniform float uTime;
uniform float uPower;
uniform float uBoost; // 0 cruising .. 1 afterburner
uniform vec3 uCore;
uniform vec3 uEdge;
void main(){
  float t = vUv.y; // 0 at the nozzle, 1 at the tip
  float body = pow(clamp(1.0 - t, 0.0, 1.0), mix(1.7, 1.05, uBoost));
  // Turbulence rolling down the plume
  float a = vUv.x * 6.2832;
  float n = 0.55 * sin(uTime * 47.0 - t * 23.0 + a * 3.0) + 0.45 * sin(uTime * 29.0 - t * 37.0 + a * 5.0);
  float flicker = 0.8 + 0.2 * n;
  // Shock diamonds: faint when cruising, bright bands on afterburner
  float d = pow(0.5 + 0.5 * sin(t * mix(24.0, 36.0, uBoost) - uTime * mix(16.0, 34.0, uBoost)), 2.0);
  float diamonds = mix(0.88, 0.5, uBoost) + mix(0.12, 0.6, uBoost) * d * (1.0 - t);
  float facing = pow(abs(dot(normalize(vN), normalize(vV))), 1.2);
  // On afterburner the throat burns white-hot
  vec3 hot = mix(uCore, vec3(dot(uCore, vec3(0.33))) * vec3(1.0, 0.97, 0.92), uBoost * 0.55 * (1.0 - t));
  vec3 col = mix(uEdge, hot, clamp(body * facing * 1.25, 0.0, 1.0));
  gl_FragColor = vec4(col * body * flicker * diamonds * (0.3 + 0.7 * facing) * uPower, 1.0);
}`;

// ---------------------------------------------------------------------------
// Energy shield
// ---------------------------------------------------------------------------
export const shieldVert = /* glsl */ `
varying vec3 vObj;
varying vec3 vN;
varying vec3 vV;
void main(){
  vObj = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

export const shieldFrag = /* glsl */ `
precision highp float;
varying vec3 vObj;
varying vec3 vN;
varying vec3 vV;
uniform float uHit;
uniform vec3 uHitDir;
uniform vec3 uColor;
uniform float uTime;
float hex(vec2 p){
  p *= 9.0;
  vec2 r = vec2(1.0, 1.732);
  vec2 a = mod(p, r) - r * 0.5;
  vec2 b = mod(p - r * 0.5, r) - r * 0.5;
  vec2 g = dot(a, a) < dot(b, b) ? a : b;
  float e = max(abs(g.x), dot(abs(g), normalize(r)));
  return smoothstep(0.38, 0.5, e);
}
void main(){
  float fres = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
  vec2 uv = vec2(atan(vObj.z, vObj.x), asin(clamp(vObj.y, -1.0, 1.0)) * 1.6);
  float cells = hex(uv);
  float impact = exp(-distance(vObj, normalize(uHitDir)) * 2.2);
  float ripple = 0.5 + 0.5 * sin(distance(vObj, normalize(uHitDir)) * 22.0 - uTime * 26.0);
  // Mostly a rim glow; the hex cells only light up around the point of impact
  float a = (fres * 0.22 + cells * impact * 0.3 + impact * ripple * 0.12) * uHit;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

// ---------------------------------------------------------------------------
// Ribbon trails
// ---------------------------------------------------------------------------
export const trailVert = /* glsl */ `
attribute float aAlpha;
varying float vAlpha;
void main(){
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const trailFrag = /* glsl */ `
precision highp float;
varying float vAlpha;
uniform vec3 uColor;
void main(){
  gl_FragColor = vec4(uColor * vAlpha, 1.0);
}`;

// ---------------------------------------------------------------------------
// Keeps the HDR frame finite before bloom. A mirror-sharp highlight can overflow a
// half-float buffer, and one infinite pixel is enough for the blur to black out the frame.
// ---------------------------------------------------------------------------
export const ClampShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // min/max also flush NaN to a finite value
      gl_FragColor = vec4(min(max(c, vec3(0.0)), vec3(48.0)), 1.0);
    }`,
};

// ---------------------------------------------------------------------------
// Final camera pass: lens flare, motion blur, fringing, film response, grain
// ---------------------------------------------------------------------------
export const FinalShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uAspect: { value: 1 },
    uAberration: { value: 0.0015 },
    uBlur: { value: 0 },
    uSun: { value: [0.5, 0.5, 0] as any },
    uDamage: { value: 0 },
    uFlash: { value: 0 },
    uExposure: { value: 1.0 },
    uFade: { value: 1.0 },
    uGrade: { value: [1, 1, 1] as any },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D tDiffuse;
    uniform float uTime, uAspect, uAberration, uBlur, uDamage, uFlash, uExposure, uFade;
    uniform vec3 uSun;
    uniform vec3 uGrade;

    vec3 aces(vec3 x){
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }
    vec3 toSRGB(vec3 c){
      return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    }
    float hash12(vec2 p){
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }
    vec3 fringe(vec2 uv){
      vec2 off = (uv - 0.5) * (uAberration + uDamage * 0.012) * (0.4 + 2.2 * dot(uv - 0.5, uv - 0.5));
      return vec3(texture2D(tDiffuse, uv + off).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - off).b);
    }
    vec3 flare(vec2 uv, vec2 sun){
      vec2 d = uv - sun;
      float dist = length(d);
      vec3 c = vec3(0.0);
      // Anamorphic streak
      c += vec3(0.35, 0.55, 1.0) * exp(-abs(d.y) * 110.0) * exp(-abs(d.x) * 3.4) * 0.4;
      c += vec3(1.0, 0.8, 0.6) * exp(-abs(d.y) * 320.0) * exp(-abs(d.x) * 6.0) * 0.5;
      // Rays
      float ang = atan(d.y, d.x);
      float rays = pow(abs(sin(ang * 6.0 + 0.4)), 14.0) + 0.5 * pow(abs(sin(ang * 9.0 + 1.3)), 22.0);
      c += vec3(1.0, 0.85, 0.7) * rays * exp(-dist * 7.0) * 0.2;
      // Halo
      c += vec3(0.5, 0.3, 1.0) * (1.0 - smoothstep(0.0, 0.03, abs(dist - 0.36))) * 0.02;
      c += vec3(0.2, 0.7, 1.0) * (1.0 - smoothstep(0.0, 0.02, abs(dist - 0.385))) * 0.018;
      // Ghosts, mirrored through the centre of the lens
      vec2 g1 = uv + sun * 0.35;
      vec2 g2 = uv + sun * 0.8;
      vec2 g3 = uv - sun * 0.42;
      c += vec3(0.6, 0.3, 1.0) * (1.0 - smoothstep(0.03, 0.06, length(g1))) * 0.022;
      c += vec3(0.2, 0.8, 1.0) * (1.0 - smoothstep(0.012, 0.028, length(g2))) * 0.035;
      c += vec3(1.0, 0.6, 0.3) * (1.0 - smoothstep(0.02, 0.04, length(g3))) * 0.028;
      return c;
    }
    void main(){
      vec2 uv = vUv;
      vec3 col;
      if (uBlur > 0.002) {
        // Radial streaking when boosting
        vec2 dir = (uv - 0.5);
        float amt = uBlur * 0.11 * dot(dir, dir) * 4.0;
        col = vec3(0.0);
        float jitter = hash12(uv * 913.0 + uTime) - 0.5;
        for (int i = 0; i < 8; i++) {
          float k = (float(i) + jitter) / 8.0;
          col += fringe(uv - dir * amt * k);
        }
        col /= 8.0;
      } else {
        col = fringe(uv);
      }

      if (uSun.z > 0.001) {
        vec2 a = vec2(uAspect, 1.0);
        col += flare((uv - 0.5) * a, (uSun.xy - 0.5) * a) * uSun.z;
      }

      col *= uExposure * uGrade;
      col += vec3(1.0, 0.95, 0.9) * uFlash;
      col = aces(col);

      // Vignette, plus a red pulse when the hull takes a hit
      vec2 q = uv - 0.5;
      float vig = 1.0 - smoothstep(0.25, 0.95, length(q * vec2(1.0, 1.15)));
      col *= mix(0.55, 1.0, vig);
      col = mix(col, vec3(0.9, 0.08, 0.05), (1.0 - vig) * uDamage * 0.85);

      col = toSRGB(col);
      col += (hash12(uv * 1487.0 + fract(uTime) * 311.0) - 0.5) * 0.028;
      gl_FragColor = vec4(col * uFade, 1.0);
    }`,
};

// ---------------------------------------------------------------------------
// NOVA blast shell
// ---------------------------------------------------------------------------
export const novaVert = /* glsl */ `
varying vec3 vN;
varying vec3 vV;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalize(normalMatrix * normal);
  vV = normalize(-mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

export const novaFrag = /* glsl */ `
precision highp float;
varying vec3 vN;
varying vec3 vV;
uniform float uFade;
uniform vec3 uColor;
void main(){
  float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.5);
  gl_FragColor = vec4(uColor * (rim * 0.9 + 0.015) * uFade, 1.0);
}`;
