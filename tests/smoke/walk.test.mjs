import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { openGame, ready } from './harness.mjs';

// Position on the arterial road node nearest the origin, facing +x along the road.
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

test('player walks forward on foot and stays on the ground', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    await standOnRoad(g.page);
    const start = await g.page.evaluate(() => window.__game.playerPos());
    await g.page.keyboard.down('KeyW');
    await g.page.waitForFunction((s) => Math.hypot(window.__game.playerPos().x - s.x, window.__game.playerPos().z - s.z) >= 5, start, { timeout: 40000 });
    await g.page.keyboard.up('KeyW');
    const end = await g.page.evaluate(() => ({ p: window.__game.playerPos(), ground: window.__game.ctx.layout.heightAt(window.__game.playerPos().x, window.__game.playerPos().z) }));
    assert.ok(Math.abs(end.p.y - end.ground) < 0.5, `y ${end.p.y} vs ground ${end.ground}`);
    mkdirSync('tests/smoke/out', { recursive: true });
    await g.page.screenshot({ path: 'tests/smoke/out/walk.png' });
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});

test('player below the world is returned to the last safe point', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    await standOnRoad(g.page);
    const safe = await g.page.evaluate(() => window.__game.playerPos());
    await g.page.evaluate(() => window.__game.dropPlayerBelowWorld());
    await g.page.waitForFunction(() => window.__game.playerPos().y > -3, null, { timeout: 30000 });
    const back = await g.page.evaluate(() => ({ p: window.__game.playerPos(), ground: window.__game.ctx.layout.heightAt(window.__game.playerPos().x, window.__game.playerPos().z) }));
    assert.ok(back.p.y > back.ground - 1 && back.p.y < back.ground + 3, `respawned at y=${back.p.y}`);
    assert.ok(Math.hypot(back.p.x - safe.x, back.p.z - safe.z) < 60);
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});
