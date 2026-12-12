// Bundle ../main.js with three.js into ../game.min.js (minified, only the parts the game uses).
import { build } from 'esbuild';
await build({
  entryPoints: ['../main.js'],
  bundle: true, minify: true, format: 'esm', target: 'es2020',
  nodePaths: ['./node_modules'],
  outfile: '../game.min.js', legalComments: 'eof', logLevel: 'info',
});
