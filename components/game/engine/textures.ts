import * as THREE from 'three';
import { mulberry32, hash3, smooth, noise3, fbm3, tileNoise, tileFbm, dataTexture, normalFromHeight } from './rock';

export { mulberry32, noise3, fbm3, makeRockTextures } from './rock';

// Everything in the game is generated in code — there are no image or model files to download.

// Hull plating: recursively split the sheet into panels, then draw seams and rivets
export function makeHullTextures(size = 512, seed = 5) {
  const rand = mulberry32(seed);
  const hc = document.createElement('canvas');
  const ac = document.createElement('canvas');
  hc.width = hc.height = ac.width = ac.height = size;
  const h = hc.getContext('2d')!;
  const a = ac.getContext('2d')!;
  h.fillStyle = '#808080';
  h.fillRect(0, 0, size, size);
  a.fillStyle = '#d0d0d0';
  a.fillRect(0, 0, size, size);

  const panels: [number, number, number, number][] = [];
  const split = (x: number, y: number, w: number, hh: number, depth: number) => {
    if (depth <= 0 || (w < 46 && hh < 46) || (depth < 3 && rand() < 0.22)) {
      panels.push([x, y, w, hh]);
      return;
    }
    if (w > hh) {
      const cut = Math.round(w * (0.3 + rand() * 0.4));
      split(x, y, cut, hh, depth - 1);
      split(x + cut, y, w - cut, hh, depth - 1);
    } else {
      const cut = Math.round(hh * (0.3 + rand() * 0.4));
      split(x, y, w, cut, depth - 1);
      split(x, y + cut, w, hh - cut, depth - 1);
    }
  };
  split(0, 0, size, size, 6);

  for (const [x, y, w, hh] of panels) {
    const lift = 118 + Math.floor(rand() * 26);
    h.fillStyle = `rgb(${lift},${lift},${lift})`;
    h.fillRect(x, y, w, hh);
    const tint = 208 + Math.floor(rand() * 40);
    a.fillStyle = `rgb(${tint},${tint},${Math.min(255, tint + 6)})`;
    a.fillRect(x, y, w, hh);
    // Seams
    h.strokeStyle = '#2a2a2a';
    h.lineWidth = 2;
    h.strokeRect(x + 1, y + 1, w - 2, hh - 2);
    a.strokeStyle = 'rgba(20,20,26,0.5)';
    a.lineWidth = 1;
    a.strokeRect(x + 1, y + 1, w - 2, hh - 2);
    // Rivets in the corners of bigger panels
    if (w > 40 && hh > 40) {
      h.fillStyle = '#b4b4b4';
      for (const [rx, ry] of [[x + 7, y + 7], [x + w - 7, y + 7], [x + 7, y + hh - 7], [x + w - 7, y + hh - 7]]) {
        h.beginPath();
        h.arc(rx, ry, 1.6, 0, Math.PI * 2);
        h.fill();
      }
    }
    // Occasional vent grille
    if (rand() < 0.12 && w > 30 && hh > 24) {
      h.fillStyle = '#3c3c3c';
      a.fillStyle = 'rgba(30,30,36,0.8)';
      for (let k = 0; k < 4; k++) {
        h.fillRect(x + 8, y + 8 + k * 5, Math.min(w - 16, 26), 2);
        a.fillRect(x + 8, y + 8 + k * 5, Math.min(w - 16, 26), 2);
      }
    }
  }
  // Grime
  const img = a.getImageData(0, 0, size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = 0.9 + tileFbm(x / size, y / size, 8, 4, 300) * 0.2;
      const i = (y * size + x) * 4;
      img.data[i] *= n; img.data[i + 1] *= n; img.data[i + 2] *= n;
    }
  }
  a.putImageData(img, 0, 0);

  const hd = h.getImageData(0, 0, size, size).data;
  const height = new Float32Array(size * size);
  for (let i = 0; i < size * size; i++) height[i] = hd[i * 4] / 255;

  const map = new THREE.CanvasTexture(ac);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, normalMap: normalFromHeight(height, size, 2.2) };
}

// Lit windows for the capital ship
export function makeWindowTexture(size = 256, seed = 9) {
  const rand = mulberry32(seed);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  for (let row = 0; row < 16; row++) {
    if (rand() < 0.5) continue;
    // Long light strips now and then, otherwise scattered windows
    if (rand() < 0.12) {
      g.fillStyle = 'rgba(120,220,255,0.8)';
      g.fillRect(rand() * 120, row * 16 + 6, 60 + rand() * 70, 1.6);
      continue;
    }
    for (let col = 0; col < 40; col++) {
      if (rand() < 0.72) continue;
      const warm = rand() < 0.8;
      const l = 0.5 + rand() * 0.5;
      g.fillStyle = warm ? `rgba(255,${190 + rand() * 40},${120 + rand() * 60},${l})` : `rgba(120,220,255,${l})`;
      g.fillRect(col * 6.4 + 1.5, row * 16 + 6, 3.4, 2.2);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// Soft radial falloff used for flashes, glows and the sun
export function makeGlowTexture(size = 128, hardness = 0.25) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(hardness, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.55, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Aiming reticle
export function makeReticleTexture(kind: 'far' | 'near' | 'lock') {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  const m = size / 2;
  if (kind === 'far') {
    g.lineWidth = 3;
    g.beginPath(); g.arc(m, m, 30, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      g.beginPath();
      g.moveTo(m + Math.cos(a) * 38, m + Math.sin(a) * 38);
      g.lineTo(m + Math.cos(a) * 54, m + Math.sin(a) * 54);
      g.stroke();
    }
    g.fillStyle = '#fff';
    g.beginPath(); g.arc(m, m, 3, 0, Math.PI * 2); g.fill();
  } else if (kind === 'near') {
    g.lineWidth = 4;
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * Math.PI) / 2;
      g.beginPath(); g.arc(m, m, 44, a - 0.45, a + 0.45); g.stroke();
    }
  } else {
    g.lineWidth = 5;
    const s = 46, k = 16;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.beginPath();
      g.moveTo(m + sx * s, m + sy * (s - k));
      g.lineTo(m + sx * s, m + sy * s);
      g.lineTo(m + sx * (s - k), m + sy * s);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Floating name tag for a skill crystal
export function makeLabelTexture(text: string, theme: { fill: string; stroke: string; text: string } = { fill: 'rgba(40,12,80,0.72)', stroke: 'rgba(200,150,255,0.95)', text: '#f3e8ff' }) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = "600 44px 'Fira Code', ui-monospace, monospace";
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 56;
  c.width = w;
  c.height = 80;
  g.font = font;
  g.fillStyle = theme.fill;
  g.strokeStyle = theme.stroke;
  g.lineWidth = 3;
  const r = 36;
  g.beginPath();
  g.moveTo(r + 2, 4); g.lineTo(w - r - 2, 4);
  g.arc(w - r - 2, 40, r, -Math.PI / 2, Math.PI / 2);
  g.lineTo(r + 2, 76);
  g.arc(r + 2, 40, r, Math.PI / 2, -Math.PI / 2);
  g.closePath();
  g.fill();
  g.stroke();
  g.fillStyle = theme.text;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, w / 2, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: w / 80 };
}

// Sign above a jump gate: where it leads, and the upgrade it carries
export function makeGateTexture(title: string, reward: string, titleColor: string, rewardColor: string, hard: boolean, tag: string) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const W = 640, H = 230;
  c.width = W;
  c.height = H;
  const r = 28;
  g.fillStyle = 'rgba(6,8,20,0.78)';
  g.strokeStyle = titleColor;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(r, 4); g.lineTo(W - r, 4); g.quadraticCurveTo(W - 4, 4, W - 4, r);
  g.lineTo(W - 4, H - r); g.quadraticCurveTo(W - 4, H - 4, W - r, H - 4);
  g.lineTo(r, H - 4); g.quadraticCurveTo(4, H - 4, 4, H - r);
  g.lineTo(4, r); g.quadraticCurveTo(4, 4, r, 4);
  g.closePath();
  g.fill();
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (text: string, weight: number, size: number, max: number) => {
    let s = size;
    do { g.font = `${weight} ${s}px 'Inter', system-ui, sans-serif`; s -= 2; } while (g.measureText(text).width > max && s > 16);
  };
  g.fillStyle = titleColor;
  fit((hard ? '☠ ' : '') + title, 800, 54, W - 60);
  g.fillText((hard ? '☠ ' : '') + title, W / 2, 62);
  g.fillStyle = 'rgba(255,255,255,0.45)';
  g.font = "600 22px 'Fira Code', ui-monospace, monospace";
  g.fillText(tag, W / 2, 118);
  g.fillStyle = rewardColor;
  fit('+ ' + reward, 700, 44, W - 60);
  g.fillText('+ ' + reward, W / 2, 168);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: W / H };
}

// A power crystal's tag: a round badge with the power's symbol, and the skill's name underneath
export function makePowerLabel(symbol: 'shield' | 'hull' | 'boost' | 'missiles', text: string, theme: { fill: string; stroke: string; text: string }) {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = "600 40px 'Fira Code', ui-monospace, monospace";
  g.font = font;
  const w = Math.max(160, Math.ceil(g.measureText(text).width) + 40);
  c.width = w;
  c.height = 190;
  const cx = w / 2, cy = 62, R = 54;
  g.fillStyle = theme.fill; g.strokeStyle = theme.stroke; g.lineWidth = 5;
  g.beginPath(); g.arc(cx, cy, R, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = theme.text; g.strokeStyle = theme.text; g.lineWidth = 7; g.lineJoin = 'round'; g.lineCap = 'round';
  g.beginPath();
  if (symbol === 'shield') {
    g.moveTo(cx, cy - 32); g.lineTo(cx + 26, cy - 20); g.lineTo(cx + 22, cy + 8); g.quadraticCurveTo(cx + 14, cy + 26, cx, cy + 34); g.quadraticCurveTo(cx - 14, cy + 26, cx - 22, cy + 8); g.lineTo(cx - 26, cy - 20); g.closePath(); g.stroke();
  } else if (symbol === 'hull') {
    g.rect(cx - 9, cy - 30, 18, 60); g.rect(cx - 30, cy - 9, 60, 18); g.fill();
  } else if (symbol === 'boost') {
    g.moveTo(cx + 8, cy - 36); g.lineTo(cx - 20, cy + 6); g.lineTo(cx - 2, cy + 6); g.lineTo(cx - 8, cy + 36); g.lineTo(cx + 20, cy - 6); g.lineTo(cx + 2, cy - 6); g.closePath(); g.fill();
  } else {
    g.moveTo(cx, cy - 36); g.quadraticCurveTo(cx + 14, cy - 18, cx + 11, cy + 14); g.lineTo(cx - 11, cy + 14); g.quadraticCurveTo(cx - 14, cy - 18, cx, cy - 36); g.fill();
    g.beginPath(); g.moveTo(cx - 11, cy + 4); g.lineTo(cx - 22, cy + 24); g.lineTo(cx - 9, cy + 18); g.moveTo(cx + 11, cy + 4); g.lineTo(cx + 22, cy + 24); g.lineTo(cx + 9, cy + 18); g.stroke();
    g.beginPath(); g.moveTo(cx - 6, cy + 20); g.lineTo(cx, cy + 34); g.lineTo(cx + 6, cy + 20); g.fill();
  }
  g.font = font;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 8; g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(text, cx, 158);
  g.fillStyle = theme.text;
  g.fillText(text, cx, 158);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: w / 190 };
}
