import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { scene, tmp, decode } from './helpers/png.js';

let client;
before(async () => {
  client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: 'node', args: [new URL('../src/mcp.js', import.meta.url).pathname], env: { ...process.env } }));
});
after(() => client.close());

const good = () => scene([{ id: 'r', type: 'solid', color: '#ff0000' }]);

test('lists the tools', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['export_lottie', 'export_timeline', 'fill_object', 'import_psd', 'matte_object', 'preview_frames', 'render_batch', 'render_video', 'scene_format', 'sequence_layers', 'text_to_shapes', 'track_point', 'validate_scene']);
});

test('validate_scene returns errors for a bad scene', async () => {
  const r = await client.callTool({ name: 'validate_scene', arguments: { scene: { version: 1, main: 'x', compositions: {} } } });
  assert.equal(r.isError, true);
  assert.match(r.content[0].text, /main: unknown composition/);
  const ok = await client.callTool({ name: 'validate_scene', arguments: { scene: good() } });
  assert.ok(!ok.isError);
  assert.match(ok.content[0].text, /^ok/);
});

test('preview_frames returns an image', async () => {
  const r = await client.callTool({ name: 'preview_frames', arguments: { scene: good(), frames: [0, 10] } });
  assert.ok(!r.isError, r.content?.[0]?.text);
  const img = r.content.find((c) => c.type === 'image');
  assert.equal(img.mimeType, 'image/png');
  assert.ok(decode(Buffer.from(img.data, 'base64')).width > 0);
});

test('render_video writes a file', async () => {
  const out = join(tmp(), 'x.mp4');
  const r = await client.callTool({ name: 'render_video', arguments: { scene: good(), output: out, to: 5 } });
  assert.ok(!r.isError, r.content?.[0]?.text);
  assert.ok(existsSync(out));
});

test('scene_format returns the guide', async () => {
  const r = await client.callTool({ name: 'scene_format', arguments: {} });
  assert.match(r.content[0].text, /keyframes/);
});

test('text_to_shapes and sequence_layers edit the scene file', async () => {
  const { writeFileSync, readFileSync, mkdtempSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { tmpdir } = await import('node:os');
  const f = join(mkdtempSync(join(tmpdir(), 'strata-mcp-')), 's.json');
  const font = new URL('../examples/step6/fonts/DMSans-Regular.ttf', import.meta.url).pathname;
  writeFileSync(f, JSON.stringify({ version: 1, main: 'main', assets: { f: { type: 'font', src: font, family: 'DM Sans' } },
    compositions: { main: { width: 200, height: 100, fps: 30, duration: 30, layers: [{ id: 'w', type: 'text', text: 'OK', fontFamily: 'DM Sans' }] } } }));
  const a = await client.callTool({ name: 'text_to_shapes', arguments: { scenePath: f, layer: 'w' } });
  assert.match(a.content[0].text, /w-O, w-K/);
  await client.callTool({ name: 'sequence_layers', arguments: { scenePath: f, children: 'w', step: 4 } });
  const L = JSON.parse(readFileSync(f, 'utf8')).compositions.main.layers;
  assert.equal(L.find((l) => l.id === 'w-K').startOffset, 4);
});
