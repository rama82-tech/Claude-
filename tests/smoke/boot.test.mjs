import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openGame, ready } from './harness.mjs';

test('game boots with no console errors', async () => {
  const g = await openGame();
  try {
    await ready(g.page);
    assert.deepEqual(g.errors, []);
  } finally { await g.close(); }
});

test('?fail=wasm shows a readable fatal message', async () => {
  const g = await openGame('?fail=wasm');
  try {
    await g.page.waitForSelector('#fatal', { state: 'visible', timeout: 15000 });
    const text = await g.page.textContent('#fatal');
    assert.ok(text && text.trim().length > 10);
  } finally { await g.close(); }
});
