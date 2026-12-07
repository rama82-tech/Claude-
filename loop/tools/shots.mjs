// Fast frame grabber: loads index.html, calls renderAt(t), screenshots. Usage: node tools/shots.mjs outdir t1 t2 ...
import puppeteer from "puppeteer-core";
import http from "node:http"; import fs from "node:fs"; import path from "node:path";
const root = path.resolve(import.meta.dirname, "..");
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
let times = process.argv.slice(3).map(Number);
if (times.length === 1 && process.env.RANGE) { const [a,b,s]=process.env.RANGE.split(",").map(Number); times=[]; for(let t=a;t<=b+1e-9;t+=s) times.push(+t.toFixed(3)); }
const mime = { ".html": "text/html", ".js": "text/javascript", ".woff2": "font/woff2", ".json": "application/json" };
const srv = http.createServer((q, r) => { let f = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (f.endsWith("/")) f += "index.html";
  fs.readFile(f, (e, d) => { if (e) { r.statusCode = 404; r.end(); return; } r.setHeader("content-type", mime[path.extname(f)] || "application/octet-stream"); r.end(d); }); });
await new Promise((r) => srv.listen(0, r));
const port = srv.address().port;
const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: "new", args: ["--no-sandbox", "--force-color-profile=srgb", "--hide-scrollbars"] });
const pg = await b.newPage(); await pg.setViewport({ width: 1920, height: 1080 });
pg.on("console", (m) => console.log("[page]", m.text())); pg.on("pageerror", (e) => console.log("[pageerror]", e.message));
await pg.goto(`http://127.0.0.1:${port}/index.html`);
await pg.waitForFunction("window.__ready===true", { timeout: 20000 });
for (const t of times) {
  await pg.evaluate((t) => window.__renderAt(t), t);
  await pg.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const name = path.join(out, "t" + t.toFixed(2).padStart(6, "0") + ".png");
  await pg.screenshot({ path: name });
}
await b.close(); srv.close();
console.log("done", times.length);
