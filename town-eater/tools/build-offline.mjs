// Builds a single-file copy of Town Eater that runs by double-clicking it
// (file://, no server): three.js and the loaders are bundled into the page
// and every model is embedded as base64.
//
//   npm i esbuild            (once)
//   node town-eater/tools/build-offline.mjs [outDir]
//
// Output: <outDir>/Town Eater.html plus CREDITS.md (default outDir: dist/town-eater).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const esbuild = require(process.env.ESBUILD_PATH || 'esbuild');

const game = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.resolve(process.argv[2] || path.join(game, '..', 'dist', 'town-eater'));

const html = fs.readFileSync(path.join(game, 'index.html'), 'utf8');
const m = html.match(/<script type="importmap">[\s\S]*?<\/script>\s*<script type="module">([\s\S]*?)<\/script>/);
if (!m) throw new Error('game script not found');

const bundle = await esbuild.build({
  stdin: { contents: m[1], resolveDir: game, loader: 'js', sourcefile: 'game.js' },
  alias: { three: path.join(game, 'vendor', 'three.module.min.js') },
  bundle: true, format: 'esm', minify: true, write: false, target: 'es2020',
  legalComments: 'none', logLevel: 'warning',
});
const js = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');

const modelDir = path.join(game, 'assets', 'models');
const glb = {};
for (const f of fs.readdirSync(modelDir).filter((f) => f.endsWith('.glb')).sort()) {
  glb[f.replace(/\.glb$/, '')] = fs.readFileSync(path.join(modelDir, f)).toString('base64');
}

const banner = '<!-- Town Eater, offline single-file build. three.js (MIT, see THREE-LICENSE.txt), PeerJS (MIT, see PEERJS-LICENSE.txt), '
  + 'meshoptimizer (MIT). 3D models from the Polyfork catalog, CC BY 4.0, re-encoded; see CREDITS.md. -->\n';
// A function replacement, so `$&`-like sequences in the bundle stay literal.
const out = html.replace(m[0], () =>
  `<script>globalThis.TE_GLB=${JSON.stringify(glb)};</script>\n<script type="module">${js}</script>`)
  .replace(/<html[^>]*>/, (t) => t + '\n' + banner);

fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'Town Eater.html'), out);
fs.copyFileSync(path.join(game, 'CREDITS.md'), path.join(outDir, 'CREDITS.md'));
for (const f of ['THREE-LICENSE.txt', 'PEERJS-LICENSE.txt']) fs.copyFileSync(path.join(game, 'vendor', f), path.join(outDir, f));
console.log(`${path.join(outDir, 'Town Eater.html')}: ${(out.length / 1048576).toFixed(2)} MB`);
