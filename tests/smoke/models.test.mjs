import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { openGame, ready } from './harness.mjs';

async function standOnRoad(page) {
  await page.evaluate(() => {
    const l = window.__game.ctx.layout;
    const n = l.roadNodes.reduce((a, b) => (Math.hypot(a.x, a.z) < Math.hypot(b.x, b.z) ? a : b));
    window.__game.teleport(n.x, n.z);
    window.__game.setYaw(-Math.PI / 2);
  });
  await page.waitForFunction(() => window.__game.player && !window.__game.player.pending, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__game.player.grounded(), null, { timeout: 30000 });
}

test('walking swings the code-built legs and vehicles use code-built meshes', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    assert.equal(await g.page.evaluate(() => window.__game.vehicleModelSource()), 'code');
    await standOnRoad(g.page);
    await g.page.keyboard.down('KeyW');
    const angles = new Set();
    for (let i = 0; i < 12; i++) {
      await g.page.waitForTimeout(150);
      angles.add((await g.page.evaluate(() => window.__game.player.model.jointAngle('leftLeg'))).toFixed(2));
    }
    await g.page.keyboard.up('KeyW');
    assert.ok(angles.size >= 4, `leg angle should change while walking, saw ${[...angles]}`);
    assert.ok([...angles].some((a) => Math.abs(Number(a)) > 0.1), `leg angle non-zero: ${[...angles]}`);
    mkdirSync('tests/smoke/out', { recursive: true });
    await g.page.screenshot({ path: 'tests/smoke/out/models.png' });
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});

test('city surfaces use the Poly Haven PBR textures', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    for (const n of ['road', 'sidewalk', 'brick', 'concrete', 'roof', 'grass']) {
      assert.equal(await g.page.evaluate((k) => window.__game.textureSource(k), n), 'polyhaven', n);
    }
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});

test('Poly Haven props and trees are placed in the streamed chunks', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    const n = await g.page.evaluate(() => window.__game.propInstances());
    assert.ok(n >= 20, `expected street props around the spawn, got ${n}`);
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});

test('default style is PS2: low internal resolution, no real-time shadows', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    assert.equal(await g.page.evaluate(() => window.__game.style), 'ps2');
    assert.ok((await g.page.evaluate(() => window.__game.renderHeight())) <= 480);
    assert.equal(await g.page.evaluate(() => window.__game.shadowsEnabled()), false);
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});
