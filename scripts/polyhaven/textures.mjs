// Downloads the CC0 Poly Haven PBR textures used for the city (diffuse, GL normal, roughness at 1k),
// shrinks them to 512 px JPEGs and writes public/textures/<name>/{diff,nor,rough}.jpg.
// Usage: node scripts/polyhaven/textures.mjs
import { mkdir, writeFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { POLYHAVEN_TEXTURES, TEXTURE_PX } from './assets.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'public', 'textures');
const UA = { 'User-Agent': 'game-asset-pipeline/1.0' };
const MAPS = { diff: 'Diffuse', nor: 'nor_gl', rough: 'Rough' };

for (const [name, id] of Object.entries(POLYHAVEN_TEXTURES)) {
  const files = await (await fetch(`https://api.polyhaven.com/files/${id}`, { headers: UA })).json();
  await mkdir(join(OUT, name), { recursive: true });
  for (const [short, key] of Object.entries(MAPS)) {
    const entry = files[key]?.['1k']?.jpg;
    if (!entry) throw new Error(`${id}: no 1k jpg for ${key}`);
    const buf = Buffer.from(await (await fetch(entry.url, { headers: UA })).arrayBuffer());
    const out = await sharp(buf).resize(TEXTURE_PX, TEXTURE_PX).jpeg({ quality: short === 'nor' ? 88 : 80 }).toBuffer();
    await writeFile(join(OUT, name, `${short}.jpg`), out);
  }
  console.log(`${name} <- ${id}`);
}
