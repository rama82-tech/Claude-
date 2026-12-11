import { spawn } from 'node:child_process';
import { chromium } from 'playwright-core';

const PORT = 4173;
let server = null;
let users = 0;

async function waitForServer() {
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('preview server did not start');
}

export async function openGame(query = '', { width = 1280, height = 720 } = {}) {
  if (!server) {
    server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
    await waitForServer();
  }
  users++;
  const browser = await chromium.launch({
    executablePath: '/opt/pw-browsers/chromium',
    args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const page = await browser.newPage({ viewport: { width, height } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`http://localhost:${PORT}/${query}`);
  return {
    page, errors,
    async close() {
      await browser.close();
      if (--users === 0 && server) { server.kill(); server = null; }
    },
  };
}

export const ready = (page, timeout = 60000) =>
  page.waitForFunction(() => window.__game?.ready === true, null, { timeout });
