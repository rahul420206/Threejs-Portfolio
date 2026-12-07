// Installs the game's high-detail starfighters: CC-BY 4.0 models from Sketchfab, downloaded,
// slimmed down for the web (fewer triangles, 1024px WebP textures, meshopt compression) and
// written to public/models/hd with a manifest the game reads. Ships without a model here keep
// their Quaternius (CC0) one.
//
// Sketchfab only lets signed-in users download, so this needs your own free account's API token
// (sketchfab.com > Settings > Password & API). Keep it out of the chat and out of git:
//
//   SKETCHFAB_TOKEN=xxxxxxxx node scripts/ship-models.mjs
//
// Or download each model yourself ("Download 3D model" > glTF or GLB) into one folder, named after
// its ship kind (raider.glb, or raider.zip as downloaded), and pass that folder:
//
//   node scripts/ship-models.mjs ~/Downloads/ships
//
// Downloads and unpacked files stay in that folder (or a temporary one), never in the project.
// CC-BY requires credit: the manifest carries it and the game shows it on its title screen.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const MODELS = {
  // kind: [Sketchfab uid, max triangles]
  player: ['7862be0a14a4455cb51e78db16c13ba7', 45000], // "Space Fighter" by pirate8888: the Striker
  phantom: ['e766136d4871441289d37d44a4bbcd3b', 45000], // "Space Fighter" by Comrade1280: Dax's stolen Phantom
  wingman: ['a45170bb77fc4c568b7d94050ecbf54c', 40000], // "Northstar fighter ship" by Mark Bai: Juno's Challenger
  raider: ['303d3e5b8d544653bfde45189ca10c73', 30000], // "Second Hand Star Fighter" by Tom: raiders
  fighter: ['ecc16e103e79448faf9730f172a1d7e8', 30000], // "AJF-12 Dvergr" by Star Conflict: Armada fighters
  ace: ['844ff0b32ff24cffb1c523fcd03f1edc', 45000], // "XGS-1000 Schnell Geist" by Vaportrash: Black Talon aces
  bomber: ['050dae751a404f3087aac9241958e2b1', 60000], // "Colony Tactical Ship" by R-LAB: the Armada gunship
  voss: ['5a01a2fc03cf4b53b530cdcca5a8582b', 60000], // "Space Fighter Aircraft with Animated Wings" by Inditrion Dradnon: Voss
};

const root = resolve(import.meta.dirname, '..');
const raw = process.argv[2] ? resolve(process.argv[2]) : join(tmpdir(), 'perihelion-ship-models');
const work = join(raw, 'unpacked');
const out = join(root, 'public', 'models', 'hd');
mkdirSync(raw, { recursive: true });
mkdirSync(work, { recursive: true });
mkdirSync(out, { recursive: true });
// The token can also live in .env.local (git ignores *.local): SKETCHFAB_TOKEN=xxxxxxxx
const envLocal = join(root, '.env.local');
const fromFile = existsSync(envLocal) ? (readFileSync(envLocal, 'utf8').match(/^SKETCHFAB_TOKEN\s*=\s*["']?([^"'\s]+)/m)?.[1] ?? '') : '';
const token = process.env.SKETCHFAB_TOKEN || fromFile;
const api = (path, auth) => fetch(`https://api.sketchfab.com/v3${path}`, { headers: auth ? { Authorization: `Token ${token}` } : {} });
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit', cwd: root });

const manifest = { ships: {}, credits: [] };
for (const [kind, [uid, maxTris]] of Object.entries(MODELS)) {
  const info = await (await api(`/models/${uid}`)).json();
  const credit = `"${info.name}" by ${info.user.displayName}`;
  if (!info.license?.label?.startsWith('CC Attribution') || info.license.label.includes('NonCommercial')) {
    console.warn(`skip ${kind}: ${credit} is "${info.license?.label}", not CC-BY`);
    continue;
  }
  // Find or fetch the source
  let src = ['glb', 'gltf', 'zip'].map(e => join(raw, `${kind}.${e}`)).find(existsSync);
  if (!src && token) {
    const dl = await (await api(`/models/${uid}/download`, true)).json();
    const pick = dl.glb ?? dl.gltf;
    if (!pick) { console.warn(`skip ${kind}: no download offered (${JSON.stringify(dl).slice(0, 120)})`); continue; }
    src = join(raw, `${kind}.${dl.glb ? 'glb' : 'zip'}`);
    const res = await fetch(pick.url);
    writeFileSync(src, Buffer.from(await res.arrayBuffer()));
    console.log(`downloaded ${kind}: ${credit}`);
  }
  if (!src) { console.warn(`skip ${kind}: no ${kind}.glb or ${kind}.zip in ${raw} (download it, or set SKETCHFAB_TOKEN)`); continue; }
  // A zipped glTF: unpack it and find the .gltf
  if (src.endsWith('.zip')) {
    const dir = join(work, kind);
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    run('unzip', ['-q', '-o', src, '-d', dir]);
    const find = d => readdirSync(d).flatMap(f => { const p = join(d, f); return statSync(p).isDirectory() ? find(p) : p.endsWith('.gltf') || p.endsWith('.glb') ? [p] : []; });
    src = find(dir)[0];
    if (!src) { console.warn(`skip ${kind}: no glTF in the zip`); continue; }
  }
  const ratio = Math.min(1, maxTris / Math.max(1, info.faceCount ?? maxTris));
  const file = `${kind}.glb`;
  run('npx', ['-y', '@gltf-transform/cli@4', 'optimize', src, join(out, file),
    '--compress', 'meshopt', '--texture-compress', 'webp', '--texture-size', '1024',
    '--simplify', ratio < 1 ? 'true' : 'false', '--simplify-ratio', ratio.toFixed(3), '--simplify-error', '0.002']);
  manifest.ships[kind] = { file, rotate: [0, 0, 0] };
  manifest.credits.push(credit);
  console.log(`installed ${kind} (${Math.round(statSync(join(out, file)).size / 1024)} KB)`);
}
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
writeFileSync(join(out, 'CREDITS.txt'), [
  'High-detail starfighters, CC Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/), from Sketchfab.',
  'Reduced in triangle count and texture size for the web (gltf-transform).',
  ...manifest.credits.map(c => `- ${c}`), '',
].join('\n'));
console.log(`\n${Object.keys(manifest.ships).length} ships installed. Each model may need turning nose-first: set "rotate" (degrees) in public/models/hd/manifest.json.`);
