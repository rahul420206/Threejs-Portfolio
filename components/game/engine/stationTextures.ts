import * as THREE from 'three';
import { mulberry32, tileFbm } from './rock';

// Every surface texture of the Perihelion Relay, drawn in code (no downloads). All of them are
// canvas textures (flipY on), so maps drawn on the same canvas layout line up with each other.
//
// Scales (the geometry's UVs are in metres / UVM; each map's repeat sets its own size):
//   plating   1 tile = 40 m     panels, seams, rivets, hatches, vents (albedo + normal + rough/metal)
//   windows   2048 x 512 = 256 m x 64 m, 16 decks of lit windows (emissive)
//   canopy    64 m tile of glass mullions over a lit park (emissive)
//   solar     16 m tile of cells
//   hangar / bay / radiator use 0..1 UVs per face

export interface StationTextures {
  plateMap: THREE.Texture;
  plateNormal: THREE.Texture;
  plateRM: THREE.Texture; // G = roughness, B = metalness
  macro: THREE.Texture; // large-scale grime, sampled at a second, larger scale in the shader
  windows: THREE.Texture;
  canopy: THREE.Texture;
  hangar: THREE.Texture;
  bay: THREE.Texture;
  solar: THREE.Texture;
  radiator: THREE.Texture;
  radiatorGlow: THREE.Texture;
  marks: THREE.Texture;
  hazard: THREE.Texture;
  all: THREE.Texture[];
}

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: false })!];
};

const toTex = (c: HTMLCanvasElement, srgb: boolean, wrap = true, aniso = 8) => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (wrap) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
};

const grey = (v: number) => { const k = Math.round(Math.max(0, Math.min(1, v)) * 255); return `rgb(${k},${k},${k})`; };

// ---------------------------------------------------------------------------------------------
// Hull plating: recursive panels with seams, rivets, hatches, vents and grime
// ---------------------------------------------------------------------------------------------
function makePlating(size: number, seed: number) {
  const rand = mulberry32(seed);
  const [hc, h] = canvas(size, size); // height
  const [ac, a] = canvas(size, size); // albedo
  const [rc, r] = canvas(size, size); // roughness (G) / metalness (B)
  h.fillStyle = grey(0.5); h.fillRect(0, 0, size, size);
  a.fillStyle = '#b8bac0'; a.fillRect(0, 0, size, size);
  r.fillStyle = 'rgb(0,150,100)'; r.fillRect(0, 0, size, size);

  const panels: [number, number, number, number][] = [];
  const split = (x: number, y: number, w: number, hh: number, depth: number) => {
    if (depth <= 0 || (w < 70 && hh < 70) || (depth < 4 && rand() < 0.2)) { panels.push([x, y, w, hh]); return; }
    // Prefer cuts on a 16 px grid, so panels line up like real plating
    const snap = (v: number) => Math.max(16, Math.round(v / 16) * 16);
    if (w > hh * (0.8 + rand() * 0.4)) {
      const cut = Math.min(w - 16, snap(w * (0.25 + rand() * 0.5)));
      split(x, y, cut, hh, depth - 1);
      split(x + cut, y, w - cut, hh, depth - 1);
    } else {
      const cut = Math.min(hh - 16, snap(hh * (0.25 + rand() * 0.5)));
      split(x, y, w, cut, depth - 1);
      split(x, y + cut, w, hh - cut, depth - 1);
    }
  };
  split(0, 0, size, size, 8);

  for (const [x, y, w, hh] of panels) {
    const kind = rand();
    // Albedo tone: mostly light paint, some bare metal, a few dark or tinted panels
    let col: string, rough: number, metal: number;
    // Kept close in tone: from a distance the hull should read as one painted surface, with the
    // panel pattern only showing up close
    if (kind < 0.66) { const v = 0.76 + rand() * 0.08; col = grey(v); rough = 0.5 + rand() * 0.16; metal = 0.12 + rand() * 0.12; }
    else if (kind < 0.86) { const v = 0.66 + rand() * 0.08; col = `rgb(${Math.round(v * 250)},${Math.round(v * 252)},${Math.round(v * 255)})`; rough = 0.36 + rand() * 0.12; metal = 0.4 + rand() * 0.2; }
    else if (kind < 0.93) { const v = 0.55 + rand() * 0.06; col = grey(v); rough = 0.6 + rand() * 0.15; metal = 0.25; }
    else if (kind < 0.97) { col = `rgb(${206 + Math.round(rand() * 24)},${190 + Math.round(rand() * 16)},${158 + Math.round(rand() * 16)})`; rough = 0.55; metal = 0.2; }
    else { col = `rgb(${170 + Math.round(rand() * 16)},${184 + Math.round(rand() * 16)},${200 + Math.round(rand() * 16)})`; rough = 0.45; metal = 0.35; }
    a.fillStyle = col; a.fillRect(x, y, w, hh);
    r.fillStyle = `rgb(0,${Math.round(rough * 255)},${Math.round(metal * 255)})`; r.fillRect(x, y, w, hh);
    const lift = 0.47 + rand() * 0.08;
    h.fillStyle = grey(lift); h.fillRect(x, y, w, hh);

    // Seams (drawn on all four sides, so neighbours and the tile edges meet in a 4 px groove)
    h.fillStyle = grey(0.18);
    h.fillRect(x, y, w, 2); h.fillRect(x, y + hh - 2, w, 2); h.fillRect(x, y, 2, hh); h.fillRect(x + w - 2, y, 2, hh);
    a.fillStyle = 'rgba(30,32,38,0.55)';
    a.fillRect(x, y, w, 2); a.fillRect(x, y + hh - 2, w, 2); a.fillRect(x, y, 2, hh); a.fillRect(x + w - 2, y, 2, hh);
    r.fillStyle = 'rgb(0,235,40)';
    r.fillRect(x, y, w, 2); r.fillRect(x, y + hh - 2, w, 2); r.fillRect(x, y, 2, hh); r.fillRect(x + w - 2, y, 2, hh);

    // Rivet lines along the edges of bigger panels
    if (w >= 48 && hh >= 48 && rand() < 0.65) {
      const step = 10 + Math.floor(rand() * 6);
      h.fillStyle = grey(0.72);
      a.fillStyle = 'rgba(70,72,80,0.35)';
      for (let k = x + 7; k < x + w - 5; k += step) { h.fillRect(k, y + 5, 2, 2); h.fillRect(k, y + hh - 7, 2, 2); a.fillRect(k, y + 5, 2, 2); a.fillRect(k, y + hh - 7, 2, 2); }
      for (let k = y + 7 + step; k < y + hh - 5 - step; k += step) { h.fillRect(x + 5, k, 2, 2); h.fillRect(x + w - 7, k, 2, 2); a.fillRect(x + 5, k, 2, 2); a.fillRect(x + w - 7, k, 2, 2); }
    }
    const d = rand();
    if (d < 0.13 && w > 40 && hh > 40) {
      // Recessed hatch with a bevel and a handle
      const iw = Math.min(w - 20, 26 + Math.floor(rand() * 30)), ih = Math.min(hh - 20, 20 + Math.floor(rand() * 30));
      const ix = x + Math.floor((w - iw) / 2), iy = y + Math.floor((hh - ih) / 2);
      h.fillStyle = grey(0.66); h.fillRect(ix - 2, iy - 2, iw + 4, ih + 4);
      h.fillStyle = grey(0.36); h.fillRect(ix, iy, iw, ih);
      h.fillStyle = grey(0.6); h.fillRect(ix + iw / 2 - 6, iy + ih / 2 - 1, 12, 3);
      a.fillStyle = 'rgba(40,42,48,0.35)'; a.fillRect(ix, iy, iw, ih);
    } else if (d < 0.24 && w > 34 && hh > 28) {
      // Vent grille
      const vw = Math.min(w - 14, 20 + Math.floor(rand() * 34));
      const n = 3 + Math.floor(rand() * 5);
      for (let k = 0; k < n; k++) {
        h.fillStyle = grey(0.2); h.fillRect(x + 8, y + 8 + k * 5, vw, 2);
        a.fillStyle = 'rgba(20,20,24,0.8)'; a.fillRect(x + 8, y + 8 + k * 5, vw, 2);
      }
    } else if (d < 0.34 && w > 30 && hh > 30) {
      // Raised doubler plate
      h.fillStyle = grey(0.62); h.fillRect(x + 6, y + 6, w - 12, hh - 12);
      h.fillStyle = grey(lift + 0.1); h.fillRect(x + 8, y + 8, w - 16, hh - 16);
    } else if (d < 0.42 && w > 60) {
      // Thin sub-panel lines
      h.fillStyle = grey(0.3);
      const n = 1 + Math.floor(rand() * 3);
      for (let k = 1; k <= n; k++) h.fillRect(x + Math.floor((w * k) / (n + 1)), y + 4, 1, hh - 8);
    } else if (d < 0.46 && w > 40 && hh > 16) {
      // Stencilled warning label
      a.fillStyle = rand() < 0.5 ? 'rgba(210,160,40,0.85)' : 'rgba(170,40,30,0.8)';
      a.fillRect(x + 6, y + 6, Math.min(30, w - 12), 7);
    }
  }

  // Grime: low-resolution tiling noise blown up (smooth), multiplied over the paint
  const gs = 64;
  const [gc, g] = canvas(gs, gs);
  const gimg = g.createImageData(gs, gs);
  for (let y = 0; y < gs; y++) {
    for (let x = 0; x < gs; x++) {
      const n = tileFbm(x / gs, y / gs, 4, 4, 913);
      const v = Math.round(255 * Math.min(1, 0.62 + n * 0.55));
      const i = (y * gs + x) * 4;
      gimg.data[i] = v; gimg.data[i + 1] = v; gimg.data[i + 2] = Math.min(255, v + 4); gimg.data[i + 3] = 255;
    }
  }
  g.putImageData(gimg, 0, 0);
  a.globalCompositeOperation = 'multiply';
  a.imageSmoothingEnabled = true;
  a.globalAlpha = 0.7;
  // draw 3x3 so the blown-up noise wraps without a seam
  for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) a.drawImage(gc, ox * size, oy * size, size, size);
  // Streaks running "down" the plating
  a.globalAlpha = 1;
  for (let i = 0; i < 70; i++) {
    const x = rand() * size, y = rand() * size, len = 30 + rand() * 160, w = 2 + rand() * 6;
    const grad = a.createLinearGradient(0, y, 0, y + len);
    grad.addColorStop(0, `rgba(80,74,70,${0.18 + rand() * 0.2})`);
    grad.addColorStop(1, 'rgba(80,74,70,0)');
    a.fillStyle = grad;
    a.fillRect(x, y, w, len);
  }
  a.globalCompositeOperation = 'source-over';

  // Normal map from the height canvas (Sobel-free central differences, wrapping)
  const hd = h.getImageData(0, 0, size, size).data;
  const [nc, nctx] = canvas(size, size);
  const nimg = nctx.createImageData(size, size);
  const out = nimg.data;
  const k = 3.2 / 255;
  const m = size - 1;
  for (let y = 0; y < size; y++) {
    const yu = ((y - 1) & m) * size, yd = ((y + 1) & m) * size, yc = y * size;
    for (let x = 0; x < size; x++) {
      const xl = (x - 1) & m, xr = (x + 1) & m;
      const nx = -(hd[(yc + xr) * 4] - hd[(yc + xl) * 4]) * k;
      const ny = (hd[(yd + x) * 4] - hd[(yu + x) * 4]) * k; // canvas y runs down = -v
      const inv = 1 / Math.sqrt(nx * nx + ny * ny + 1);
      const i = (yc + x) * 4;
      out[i] = (nx * inv * 0.5 + 0.5) * 255;
      out[i + 1] = (ny * inv * 0.5 + 0.5) * 255;
      out[i + 2] = (inv * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  nctx.putImageData(nimg, 0, 0);
  return { map: toTex(ac, true), normal: toTex(nc, false), rm: toTex(rc, false) };
}

// Large-scale discolouration (sampled at ~1/14 of the plating scale in the shader)
function makeMacro(size: number) {
  const [c, g] = canvas(size, size);
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = tileFbm(x / size, y / size, 3, 4, 77);
      const v = Math.round(255 * Math.min(1, Math.max(0, (n - 0.2) * 1.6)));
      const i = (y * size + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return toTex(c, false, true, 2);
}

// ---------------------------------------------------------------------------------------------
// Habitat windows: 16 decks, rooms of varying length lit warm, white, cool or dark
// ---------------------------------------------------------------------------------------------
function makeWindows(seed: number) {
  const W = 2048, H = 512, DECK = 32, PITCH = 16;
  const rand = mulberry32(seed);
  const [c, g] = canvas(W, H);
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  const warm = [[255, 214, 168], [255, 200, 150], [255, 226, 190]];
  const white = [[255, 244, 226], [240, 240, 236]];
  const cool = [[200, 226, 255], [170, 214, 255]];
  const cyan = [[120, 230, 255]];
  const pick = (a: number[][]) => a[Math.floor(rand() * a.length)];
  for (let d = 0; d < H / DECK; d++) {
    const y = d * DECK + 11;
    const service = rand() < 0.1;
    if (service) {
      // A service deck: long thin light strips with gaps
      let x = 0;
      while (x < W) {
        const len = 40 + rand() * 300;
        if (rand() < 0.7) { const [r, gg, b] = pick(white); g.fillStyle = `rgba(${r},${gg},${b},${0.45 + rand() * 0.35})`; g.fillRect(x, y + 4, len, 3); }
        x += len + 10 + rand() * 60;
      }
      continue;
    }
    let col = 0;
    const cols = W / PITCH;
    while (col < cols) {
      const run = Math.min(cols - col, 3 + Math.floor(rand() * 18));
      const s = rand();
      const lit = s < 0.66;
      const palette = s < 0.38 ? warm : s < 0.52 ? white : s < 0.62 ? cool : cyan;
      const base = 0.45 + rand() * 0.55;
      const wide = rand() < 0.08; // panoramic lounge windows
      for (let k = 0; k < run; k++) {
        const x = (col + k) * PITCH + 3;
        const on = lit ? rand() > 0.12 : rand() < 0.05;
        if (!on) continue;
        const [r, gg, b] = pick(palette);
        const l = Math.min(1, base * (0.75 + rand() * 0.4) * (rand() < 0.04 ? 1.6 : 1));
        g.fillStyle = `rgba(${r},${gg},${b},${l})`;
        if (wide) g.fillRect(x - 3, y - 1, PITCH, 13);
        else g.fillRect(x, y, 10, 11);
      }
      col += run;
    }
  }
  const t = toTex(c, true);
  return t;
}

// Glass canopy over the ring's park: mullions and soft, uneven light below
function makeCanopy(seed: number) {
  const S = 512;
  const rand = mulberry32(seed);
  const [c, g] = canvas(S, S);
  g.fillStyle = 'rgb(14,20,16)'; g.fillRect(0, 0, S, S);
  // Dim parkland, then pools of light (lamps, lit paths, buildings under the glass)
  const blob = (x: number, y: number, rr: number, c: string) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, rr);
    grad.addColorStop(0, c);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) g.fillRect(x - rr + ox, y - rr + oy, rr * 2, rr * 2);
  };
  for (let i = 0; i < 40; i++) blob(rand() * S, rand() * S, 40 + rand() * 80, 'rgba(60,90,50,0.35)');
  for (let i = 0; i < 260; i++) {
    const r = rand();
    blob(rand() * S, rand() * S, 2 + rand() * (r < 0.8 ? 7 : 22), r < 0.75 ? `rgba(255,${200 + Math.round(rand() * 30)},150,${0.5 + rand() * 0.4})` : 'rgba(200,235,255,0.6)');
  }
  // Mullions every 2 m (16 px), heavier frames every 16 m
  g.fillStyle = 'rgba(4,6,8,0.85)';
  for (let k = 0; k < S; k += 16) { g.fillRect(k, 0, 1, S); g.fillRect(0, k, S, 1); }
  g.fillStyle = 'rgb(4,5,6)';
  for (let k = 0; k < S; k += 128) { g.fillRect(k, 0, 5, S); g.fillRect(0, k, S, 5); }
  return toTex(c, true);
}

// Hangar interior (0..1 per wall): ribbed walls, ceiling light bar, a control-room window band, floor lights
function makeHangar(seed: number) {
  const S = 512;
  const rand = mulberry32(seed);
  const [c, g] = canvas(S, S);
  const grad = g.createLinearGradient(0, 0, 0, S);
  grad.addColorStop(0, 'rgb(70,78,92)');
  grad.addColorStop(0.5, 'rgb(34,38,46)');
  grad.addColorStop(1, 'rgb(46,50,58)');
  g.fillStyle = grad; g.fillRect(0, 0, S, S);
  // Ribs
  for (let x = 0; x < S; x += 64) { g.fillStyle = 'rgb(16,18,22)'; g.fillRect(x, 0, 10, S); g.fillStyle = 'rgb(90,96,108)'; g.fillRect(x + 10, 0, 2, S); }
  // Ceiling light bar and the glow under it
  g.fillStyle = 'rgb(255,250,240)'; g.fillRect(0, 14, S, 14);
  const glow = g.createLinearGradient(0, 28, 0, 150);
  glow.addColorStop(0, 'rgba(220,230,255,0.55)');
  glow.addColorStop(1, 'rgba(220,230,255,0)');
  g.fillStyle = glow; g.fillRect(0, 28, S, 122);
  // Control-room windows
  for (let x = 6; x < S; x += 20) {
    if (rand() < 0.15) continue;
    g.fillStyle = rand() < 0.7 ? 'rgb(255,214,160)' : 'rgb(170,220,255)';
    g.fillRect(x, 220, 14, 22);
  }
  // Lamp rows
  for (let x = 32; x < S; x += 64) { g.fillStyle = 'rgb(255,240,210)'; g.fillRect(x - 6, 320, 12, 6); }
  // Floor guide lights and markings
  for (let x = 8; x < S; x += 32) { g.fillStyle = 'rgb(255,190,60)'; g.fillRect(x, 470, 12, 8); }
  g.fillStyle = 'rgba(255,200,40,0.6)'; g.fillRect(0, 492, S, 6);
  return toTex(c, true);
}

// Vault bay tunnel (u around, v along): rings of light between heavy panels
function makeBay() {
  const S = 256;
  const [c, g] = canvas(S, S);
  g.fillStyle = 'rgb(28,30,36)'; g.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 32) { g.fillStyle = 'rgb(12,13,16)'; g.fillRect(x, 0, 4, S); }
  for (let y = 0; y < S; y += 64) {
    g.fillStyle = 'rgb(255,255,255)'; g.fillRect(0, y + 26, S, 10);
    const gr = g.createLinearGradient(0, y + 8, 0, y + 54);
    gr.addColorStop(0, 'rgba(200,210,230,0)'); gr.addColorStop(0.45, 'rgba(200,210,230,0.35)'); gr.addColorStop(0.55, 'rgba(200,210,230,0.35)'); gr.addColorStop(1, 'rgba(200,210,230,0)');
    g.fillStyle = gr; g.fillRect(0, y + 8, S, 46);
  }
  return toTex(c, true);
}

function makeSolar(seed: number) {
  const S = 512, CELL = 32;
  const rand = mulberry32(seed);
  const [c, g] = canvas(S, S);
  for (let y = 0; y < S; y += CELL) {
    for (let x = 0; x < S; x += CELL) {
      const v = rand();
      g.fillStyle = `rgb(${14 + Math.round(v * 14)},${26 + Math.round(v * 16)},${64 + Math.round(v * 40)})`;
      g.fillRect(x, y, CELL, CELL);
      // the faint diagonal sheen of a cell
      g.fillStyle = 'rgba(120,150,255,0.07)';
      g.fillRect(x + 4, y + 4, CELL - 8, 6);
    }
  }
  g.fillStyle = 'rgb(150,158,175)';
  for (let k = 0; k < S; k += CELL) { g.fillRect(k, 0, 2, S); g.fillRect(0, k, S, 2); }
  g.fillStyle = 'rgb(200,205,215)';
  for (let k = 0; k < S; k += CELL * 8) { g.fillRect(k, 0, 5, S); g.fillRect(0, k, S, 5); }
  return toTex(c, true);
}

function makeRadiator() {
  const W = 256, H = 256;
  const [c, g] = canvas(W, H);
  g.fillStyle = 'rgb(214,218,224)'; g.fillRect(0, 0, W, H);
  for (let x = 0; x < W; x += 16) { g.fillStyle = 'rgb(150,154,162)'; g.fillRect(x + 6, 0, 4, H); g.fillStyle = 'rgb(240,242,246)'; g.fillRect(x + 10, 0, 1, H); }
  g.fillStyle = 'rgb(90,94,100)'; g.fillRect(0, H - 14, W, 14); // manifold at the root (v = 0 is the bottom row)
  const [gc, gg] = canvas(W, H);
  const grad = gg.createLinearGradient(0, H, 0, 0);
  grad.addColorStop(0, 'rgb(255,150,80)');
  grad.addColorStop(0.35, 'rgb(120,40,14)');
  grad.addColorStop(1, 'rgb(0,0,0)');
  gg.fillStyle = grad; gg.fillRect(0, 0, W, H);
  gg.globalCompositeOperation = 'multiply';
  for (let x = 0; x < W; x += 16) { gg.fillStyle = 'rgb(40,40,40)'; gg.fillRect(x, 0, 6, H); gg.fillRect(x + 11, 0, 5, H); }
  return { map: toTex(c, true), glow: toTex(gc, true) };
}

// Signage atlas. Regions (in UV, v up) are exported as MARKS.
export const MARKS = {
  name: [0, 0.75, 1, 1] as [number, number, number, number], // PERIHELION RELAY, 8:1
  vault: [0, 0.625, 1, 0.75] as [number, number, number, number], // 16:1
  restricted: [0, 0.5, 0.5, 0.625] as [number, number, number, number], // 8:1
  link: [0.5, 0.5, 1, 0.625] as [number, number, number, number], // 8:1
  dock: (i: number) => [(i % 8) / 8, 0.375, (i % 8) / 8 + 1 / 8, 0.5] as [number, number, number, number], // 2:1 each
  chevron: [0, 0.25, 0.25, 0.375] as [number, number, number, number], // 4:1
};

function makeMarks() {
  const W = 2048, H = 1024;
  const [c, g] = canvas(W, H);
  g.clearRect(0, 0, W, H);
  // canvas y = (1 - v) * H
  const region = (r: [number, number, number, number]) => ({ x: r[0] * W, y: (1 - r[3]) * H, w: (r[2] - r[0]) * W, h: (r[3] - r[1]) * H });
  const font = (px: number, weight = 800) => `${weight} ${px}px "Arial Black", "Helvetica Neue", Arial, system-ui, sans-serif`;
  const plate = (r: [number, number, number, number], bg: string, stripe: string | null, text: string, fg: string, px: number, spacing = 0) => {
    const { x, y, w, h } = region(r);
    g.fillStyle = bg; g.fillRect(x + 2, y + 2, w - 4, h - 4);
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 3; g.strokeRect(x + 6, y + 6, w - 12, h - 12);
    if (stripe) { g.fillStyle = stripe; g.fillRect(x + 6, y + h - 6 - h * 0.12, w - 12, h * 0.12); }
    g.fillStyle = fg;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = font(px);
    (g as any).letterSpacing = `${spacing}px`;
    let size = px;
    while (g.measureText(text).width > w - 60 && size > 10) { size -= 4; g.font = font(size); }
    g.fillText(text, x + w / 2, y + h / 2 - (stripe ? h * 0.05 : 0));
    (g as any).letterSpacing = '0px';
  };
  plate(MARKS.name, 'rgb(28,30,36)', 'rgb(230,120,30)', 'PERIHELION  RELAY', 'rgb(236,238,242)', 170, 18);
  plate(MARKS.vault, 'rgb(140,22,20)', null, 'VAULT 07  ·  LATTICE ARCHIVE  ·  AUTHORISED CRAFT ONLY', 'rgb(250,240,230)', 80, 6);
  plate(MARKS.restricted, 'rgb(230,180,30)', null, 'RESTRICTED  ZONE', 'rgb(20,18,14)', 86, 6);
  plate(MARKS.link, 'rgb(24,40,60)', 'rgb(60,200,255)', 'OUTER COLONIES LINK', 'rgb(220,240,255)', 80, 4);
  for (let i = 0; i < 8; i++) plate(MARKS.dock(i), 'rgb(26,28,34)', 'rgb(60,200,255)', `D${i + 1}`, 'rgb(240,242,246)', 92, 4);
  // Approach chevrons
  {
    const { x, y, w, h } = region(MARKS.chevron);
    g.fillStyle = 'rgb(230,180,30)';
    for (let k = 0; k < 4; k++) {
      const cx = x + 40 + k * (w / 4);
      g.beginPath(); g.moveTo(cx, y + 10); g.lineTo(cx + 60, y + h / 2); g.lineTo(cx, y + h - 10); g.lineTo(cx + 30, y + h - 10); g.lineTo(cx + 90, y + h / 2); g.lineTo(cx + 30, y + 10); g.closePath(); g.fill();
    }
  }
  const t = toTex(c, true, false);
  t.generateMipmaps = true;
  return t;
}

function makeHazard() {
  const [c, g] = canvas(128, 32);
  g.fillStyle = 'rgb(232,180,28)'; g.fillRect(0, 0, 128, 32);
  g.fillStyle = 'rgb(22,20,18)';
  for (let k = -32; k < 160; k += 32) { g.beginPath(); g.moveTo(k, 32); g.lineTo(k + 16, 32); g.lineTo(k + 48, 0); g.lineTo(k + 32, 0); g.closePath(); g.fill(); }
  return toTex(c, true);
}

export function makeStationTextures(): StationTextures {
  const plate = makePlating(1024, 31);
  const macro = makeMacro(128);
  const windows = makeWindows(5);
  const canopy = makeCanopy(8);
  const hangar = makeHangar(12);
  const bay = makeBay();
  const solar = makeSolar(4);
  const rad = makeRadiator();
  const marks = makeMarks();
  const hazard = makeHazard();
  const all = [plate.map, plate.normal, plate.rm, macro, windows, canopy, hangar, bay, solar, rad.map, rad.glow, marks, hazard];
  return {
    plateMap: plate.map, plateNormal: plate.normal, plateRM: plate.rm, macro, windows, canopy, hangar, bay, solar,
    radiator: rad.map, radiatorGlow: rad.glow, marks, hazard, all,
  };
}
