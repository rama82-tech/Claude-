import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { openGame, ready } from './harness.mjs';

test('world streams chunks around the focus point', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    const first = await g.page.evaluate(() => window.__game.loadedChunks());
    assert.ok(first >= 9, `expected >= 9 chunks at start, got ${first}`);
    await g.page.evaluate(() => window.__game.teleport(800, 0));
    await g.page.waitForFunction(() => window.__game.hasChunkAt(800, 0), null, { timeout: 30000 });
    await g.page.waitForTimeout(2000);
    const after = await g.page.evaluate(() => ({ n: window.__game.loadedChunks(), max: window.__game.maxChunks() }));
    assert.ok(after.n <= after.max, `loaded ${after.n} > max ${after.max}`);
    await g.page.evaluate(() => window.__game.teleport(0, 0));
    await g.page.waitForFunction(() => window.__game.hasChunkAt(0, 0), null, { timeout: 30000 });
    await g.page.waitForTimeout(1500);
    mkdirSync('tests/smoke/out', { recursive: true });
    await g.page.screenshot({ path: 'tests/smoke/out/city.png' });
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});

test('physics ground exists under loaded chunks', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    const y = await g.page.evaluate(() => {
      const n = window.__game.ctx.layout.roadNodes.reduce((a, b) => (Math.hypot(a.x, a.z) < Math.hypot(b.x, b.z) ? a : b));
      return window.__game.groundY(n.x, n.z);
    });
    assert.ok(y !== null && Math.abs(y - 2) < 0.5, `ground y at the road node nearest the origin was ${y}`);
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});
