import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { openGame, ready } from './harness.mjs';

async function standOnRoad(page) {
  await page.evaluate(() => {
    const l = window.__game.ctx.layout;
    const n = l.roadNodes.reduce((a, b) => (Math.hypot(a.x, a.z) < Math.hypot(b.x, b.z) ? a : b));
    window.__game.teleport(n.x, n.z + 6);
    window.__game.setYaw(Math.PI); // look along +z, the road direction a spawned car faces
  });
  await page.waitForFunction(() => window.__game.player && !window.__game.player.pending && window.__game.player.grounded(), null, { timeout: 30000 });
}

test('player enters a car, drives it, and gets out beside it', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    await standOnRoad(g.page);
    await g.page.evaluate(() => { const p = window.__game.playerPos(); window.__game.spawnCar('sedan', p.x + 2, p.z + 1, 0); });
    await g.page.waitForTimeout(1500);
    await g.page.keyboard.press('KeyF');
    await g.page.waitForFunction(() => window.__game.inVehicle(), null, { timeout: 15000 });
    const start = await g.page.evaluate(() => window.__game.playerPos());
    await g.page.keyboard.down('KeyW');
    await g.page.waitForFunction((s) => Math.hypot(window.__game.playerPos().x - s.x, window.__game.playerPos().z - s.z) > 20, start, { timeout: 60000 });
    mkdirSync('tests/smoke/out', { recursive: true });
    await g.page.screenshot({ path: 'tests/smoke/out/drive.png' });
    await g.page.keyboard.up('KeyW');
    await g.page.keyboard.down('KeyS');
    await g.page.waitForFunction(() => window.__game.vehicleSpeed() < 1, null, { timeout: 60000 });
    await g.page.keyboard.up('KeyS');
    await g.page.keyboard.press('KeyF');
    await g.page.waitForFunction(() => !window.__game.inVehicle(), null, { timeout: 15000 });
    const gap = await g.page.evaluate(() => window.__game.distanceToNearestCar());
    assert.ok(gap < 3.5, `player is ${gap} m from the car`);
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});
