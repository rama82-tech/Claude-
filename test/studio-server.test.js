import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startStudio } from '../src/studio/server.js';
import { tmp, scene } from './helpers/png.js';

const servers = [];
after(() => Promise.all(servers.map((s) => s.close())));

async function start(s = scene([{ id: 'r', type: 'solid', color: '#ff0000' }])) {
  const dir = tmp();
  const file = join(dir, 'scene.json');
  writeFileSync(file, JSON.stringify(s, null, 2));
  const srv = await startStudio(file, { port: 0 });
  servers.push(srv);
  return { srv, file, url: srv.url };
}

test('serves the app and the scene', async () => {
  const { url } = await start();
  const html = await (await fetch(url)).text();
  assert.match(html, /Strata Studio/);
  const j = await (await fetch(`${url}api/scene`)).json();
  assert.equal(j.scene.compositions.main.layers[0].id, 'r');
  assert.deepEqual(j.errors, []);
  assert.ok(j.manifest.assets);
  const mod = await fetch(`${url}src/renderer/render.js`);
  assert.equal(mod.status, 200);
  assert.equal((await fetch(`${url}src/../package.json`)).status, 404);
});

test('save validates first', async () => {
  const { url, file } = await start();
  const bad = await fetch(`${url}api/scene`, { method: 'PUT', body: JSON.stringify({ scene: { version: 1, main: 'x', compositions: {} } }) });
  assert.equal(bad.status, 422);
  assert.match((await bad.json()).errors[0], /main: unknown composition/);
  const s = scene([{ id: 'g', type: 'solid', color: '#00ff00' }]);
  const ok = await fetch(`${url}api/scene`, { method: 'PUT', body: JSON.stringify({ scene: s }) });
  assert.equal(ok.status, 200);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).compositions.main.layers[0].id, 'g');
});

test('external edits are pushed as events; own saves are not', async () => {
  const { url, file } = await start();
  const ctrl = new AbortController();
  const res = await fetch(`${url}api/events`, { signal: ctrl.signal });
  const reader = res.body.getReader();
  const seen = [];
  const pump = (async () => {
    const dec = new TextDecoder();
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }));
      if (done) return;
      seen.push(dec.decode(value));
    }
  })();
  await new Promise((r) => setTimeout(r, 150));
  await fetch(`${url}api/scene`, { method: 'PUT', body: JSON.stringify({ scene: scene([{ id: 'own', type: 'null' }]) }) });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!seen.join('').includes('event: changed'), 'own save must not echo');
  writeFileSync(file, JSON.stringify(scene([{ id: 'agent', type: 'solid', color: '#0000ff' }])));
  for (let i = 0; i < 30 && !seen.join('').includes('event: changed'); i++) await new Promise((r) => setTimeout(r, 100));
  ctrl.abort();
  await pump;
  assert.match(seen.join(''), /event: changed/);
});

test('render endpoint writes a file and reports progress', async () => {
  const { url, file } = await start();
  const r = await fetch(`${url}api/render`, { method: 'POST', body: JSON.stringify({ output: 'out/a.gif', to: 4 }) });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.match(j.output, /out\/a\.gif$/);
  assert.equal(j.frames, 4);
  assert.ok(readFileSync(j.output).length > 0);
  assert.ok(j.output.startsWith(join(file, '..')));
});
