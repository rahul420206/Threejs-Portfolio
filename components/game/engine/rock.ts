import * as THREE from 'three';

// Procedural rock: geometry + tiling albedo/normal maps. Shared by the game and the portfolio
// background, so it lives in its own small module (the rest of the engine stays lazy-loaded).

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const hash3 = (x: number, y: number, z: number) => {
  let h = (x * 374761393 + y * 668265263 + z * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

export const smooth = (t: number) => t * t * (3 - 2 * t);

export function noise3(x: number, y: number, z: number) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = smooth(x - xi), yf = smooth(y - yi), zf = smooth(z - zi);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), xf), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), xf), yf),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), xf), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), xf), yf),
    zf
  );
}

export function fbm3(x: number, y: number, z: number, octaves = 5) {
  let amp = 0.5, sum = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise3(x, y, z);
    x = x * 2.03 + 17.1; y = y * 2.03 + 3.7; z = z * 2.03 + 9.2;
    amp *= 0.5;
  }
  return sum;
}

// 2D value noise that wraps every `period` cells, so textures tile seamlessly
export function tileNoise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = smooth(x - xi), yf = smooth(y - yi);
  const w = (v: number) => ((v % period) + period) % period;
  const a = hash3(w(xi), w(yi), seed), b = hash3(w(xi + 1), w(yi), seed);
  const c = hash3(w(xi), w(yi + 1), seed), d = hash3(w(xi + 1), w(yi + 1), seed);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

export function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number) {
  let amp = 0.5, sum = 0, p = basePeriod;
  for (let i = 0; i < octaves; i++) {
    sum += amp * tileNoise(u * p, v * p, p, seed + i * 31);
    p *= 2;
    amp *= 0.5;
  }
  return sum;
}

export function dataTexture(data: Uint8Array, size: number, srgb: boolean) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Height field (0..1, row-major, wrapping) -> tangent-space normal map
export function normalFromHeight(height: Float32Array, size: number, strength: number) {
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      out[i] = (-dx * inv * 0.5 + 0.5) * 255;
      out[i + 1] = (-dy * inv * 0.5 + 0.5) * 255;
      out[i + 2] = (inv * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return dataTexture(out, size, false);
}

export function makeRockTextures(size = 256) {
  const height = new Float32Array(size * size);
  const albedo = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const base = tileFbm(u, v, 4, 6, 11);
      // Ridged term gives cracks and sharp edges
      const ridge = 1 - Math.abs(tileFbm(u, v, 6, 4, 97) * 2 - 1);
      const pits = Math.pow(tileFbm(u, v, 12, 3, 53), 3);
      height[y * size + x] = base * 0.7 + ridge * ridge * 0.35 - pits * 0.5;
      const tone = 0.55 + base * 0.6 - pits * 0.5 + (hash3(x, y, 7) - 0.5) * 0.08;
      const warm = tileFbm(u, v, 3, 3, 200);
      const i = (y * size + x) * 4;
      albedo[i] = Math.min(255, 255 * tone * (0.92 + warm * 0.2));
      albedo[i + 1] = Math.min(255, 255 * tone * 0.93);
      albedo[i + 2] = Math.min(255, 255 * tone * (1.0 - warm * 0.12));
      albedo[i + 3] = 255;
    }
  }
  return { map: dataTexture(albedo, size, true), normalMap: normalFromHeight(height, size, 7) };
}

// A lumpy, cratered rock. Normals are welded across the UV seam so it shades as one surface.
export function makeRockGeometry(seed: number, seg = 16) {
  // A subdivided cube pushed out to a sphere: unlike a UV sphere it has no poles,
  // so the surface texture never pinches
  const geo = new THREE.BoxGeometry(2, 2, 2, seg, seg, seg);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const rand = mulberry32(seed);
  const ox = rand() * 100, oy = rand() * 100, oz = rand() * 100;
  const craters = Array.from({ length: 6 }, () => {
    const d = new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize();
    return { d, r: 0.25 + rand() * 0.4, depth: 0.07 + rand() * 0.15 };
  });
  const sx = 0.8 + rand() * 0.5, sy = 0.68 + rand() * 0.4, sz = 0.8 + rand() * 0.5;
  const v = new THREE.Vector3();
  let sum = 0;
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let d = 1 + (fbm3(v.x * 1.3 + ox, v.y * 1.3 + oy, v.z * 1.3 + oz, 4) - 0.5) * 0.95;
    d += (fbm3(v.x * 4.5 + oy, v.y * 4.5 + oz, v.z * 4.5 + ox, 3) - 0.5) * 0.2;
    for (const c of craters) {
      const t = v.distanceTo(c.d) / c.r;
      if (t < 1.25) d += t < 1 ? -c.depth * (1 - t * t) : c.depth * 0.35 * (1 - Math.abs(t - 1.1) / 0.15) * (t > 0.95 ? 1 : 0);
    }
    v.multiplyScalar(d);
    v.set(v.x * sx, v.y * sy, v.z * sz);
    sum += v.length();
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.scale(pos.count / sum, pos.count / sum, pos.count / sum);
  geo.computeVertexNormals();

  const normal = geo.attributes.normal as THREE.BufferAttribute;
  const acc = new Map<string, number[]>();
  const key = (i: number) => `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const n = acc.get(k) ?? [0, 0, 0];
    n[0] += normal.getX(i); n[1] += normal.getY(i); n[2] += normal.getZ(i);
    acc.set(k, n);
  }
  for (let i = 0; i < pos.count; i++) {
    const n = acc.get(key(i))!;
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    normal.setXYZ(i, n[0] / l, n[1] / l, n[2] / l);
  }
  geo.computeBoundingSphere();
  return geo;
}

