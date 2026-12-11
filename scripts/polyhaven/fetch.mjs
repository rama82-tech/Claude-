// Downloads the curated Poly Haven (CC0) models at 1k into build/polyhaven/<id>/ (cached; git-ignored).
// Usage: node scripts/polyhaven/fetch.mjs [assetId ...]
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { POLYHAVEN_ASSETS } from './assets.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE = join(ROOT, 'build', 'polyhaven');
const UA = { 'User-Agent': 'game-asset-pipeline/1.0' };
const exists = (p) => access(p).then(() => true, () => false);

async function download(url, file) {
  if (await exists(file)) return;
  const res = await fetch(url, { headers: UA });
  if (!res.ok) throw new Error(`${url} -> ${res.status}`);
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
}

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(POLYHAVEN_ASSETS);
for (const id of ids) {
  if (!POLYHAVEN_ASSETS[id]) throw new Error(`unknown asset ${id}`);
  const res = await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA });
  if (!res.ok) throw new Error(`files/${id} -> ${res.status}`);
  const entry = (await res.json()).gltf['1k'].gltf;
  const dir = join(CACHE, id);
  await download(entry.url, join(dir, `${id}_1k.gltf`));
  for (const [rel, f] of Object.entries(entry.include)) await download(f.url, join(dir, rel));
  console.log(`fetched ${id}`);
}
