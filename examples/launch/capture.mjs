// Screenshots of the real Strata Studio for the launch film (the film shows the actual editor, not a mock-up).
// Run: node capture.mjs  (writes studio-*.png here)
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { startStudio } from '../../src/studio/server.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const browser = await chromium.launch({ executablePath: process.env.STRATA_CHROMIUM_PATH || undefined });

async function shoot(scene, frame, layer, shots) {
  const srv = await startStudio(join(HERE, '../course-poster', scene), { port: 0 });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  await page.goto(srv.url);
  await page.waitForTimeout(2500);
  // Select the layer by its name in the timeline, then step to the frame with the arrow keys.
  const row = page.locator('#timeline, body').getByText(layer, { exact: true }).last();
  await row.scrollIntoViewIfNeeded();
  await row.click();
  await page.locator('canvas.view').click({ position: { x: 5, y: 5 } }).catch(() => {});
  for (let i = 0; i < frame; i++) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(2500);
  for (const [name, tab] of shots) {
    if (tab) await page.getByRole('button', { name: tab, exact: true }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: join(HERE, name) });
  }
  await page.close();
  await srv.close();
}
await shoot('poster.json', 240, 'mark', [['studio-props.png', null], ['studio-json.png', 'JSON']]);
await shoot('poster-comic.json', 158, 'misreg', [['studio-comic.png', null]]);
await browser.close();
