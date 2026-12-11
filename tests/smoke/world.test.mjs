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
    await g.page.screenshot({ path: 'tests/smoke/out/world.png' });
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});
