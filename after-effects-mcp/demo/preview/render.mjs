// Renders demo/out/scene.json to an MP4 (or stills with --stills 0,60,120) in headless Chromium.
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)("playwright");
import { fontFile } from "../../test/mock-ae.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "../out");
const scene = JSON.parse(fs.readFileSync(path.join(out, "scene.json"), "utf8"));
const stillsArg = process.argv.indexOf("--stills");
const stills = stillsArg > 0 ? process.argv[stillsArg + 1].split(",").map(Number) : null;

const fonts = new Set();
const walk = (n) => { if (n?.value?.font) fonts.add(n.value.font); n?.keys?.forEach((k) => k.v?.font && fonts.add(k.v.font)); n?.children?.forEach(walk); };
scene.layers.forEach((l) => walk(l.root));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 400, height: 400 } });
await page.setContent(`<canvas id="c"></canvas><script>${fs.readFileSync(path.join(here, "renderer.js"), "utf8")}</script>`);
for (const ps of fonts) {
  const file = fontFile(ps);
  if (!file) { console.warn(`font not found: ${ps}`); continue; }
  await page.evaluate(async ([name, b64]) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const face = new FontFace(name, bytes); await face.load(); document.fonts.add(face);
  }, [ps, fs.readFileSync(file).toString("base64")]);
}
await page.evaluate((s) => window.loadScene(s), scene);

const grab = async (f) => {
  const url = await page.evaluate((n) => { window.renderFrame(n); return document.getElementById("c").toDataURL("image/png"); }, f);
  return Buffer.from(url.split(",")[1], "base64");
};

if (stills) {
  for (const f of stills) fs.writeFileSync(path.join(out, `still_${String(f).padStart(3, "0")}.png`), await grab(f));
  console.log(`stills: ${stills.join(", ")}`);
} else {
  const frames = Math.round(scene.duration * scene.fps);
  const mp4 = path.join(out, "ostra-spot.mp4");
  const ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-framerate", String(scene.fps), "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "24", "-preset", "slow", "-tune", "grain", "-movflags", "+faststart", mp4], { stdio: ["pipe", "inherit", "inherit"] });
  for (let f = 0; f < frames; f++) {
    const buf = await grab(f);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (f % 60 === 0) process.stdout.write(`frame ${f}/${frames}\n`);
  }
  ff.stdin.end();
  await new Promise((r) => ff.on("close", r));
  console.log(`wrote ${mp4}`);
}
await browser.close();
