// Batch rendering: one template, a table of values (CSV or JSON), one output per row. Every row is checked before
// anything renders, so a typo on row 40 fails in a second instead of after 39 renders.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import { loadScene } from './load.js';
import { resolveControls } from './controls.js';
import { validateScene } from './validate.js';
import { renderScene, formatFor } from './render.js';
import { openEngine } from './engine.js';

/** RFC 4180 CSV: quoted fields, "" for a quote, commas and newlines inside quotes, CRLF or LF. */
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], field = '', q = false, i = 0, quotedField = false;
  const endField = () => { row.push(field); field = ''; quotedField = false; };
  const endRow = () => { endField(); if (row.length > 1 || row[0] !== '') rows.push(row); row = []; };
  while (i < text.length) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        q = false; i++; continue;
      }
      field += c; i++; continue;
    }
    if (c === '"' && field === '' && !quotedField) { q = true; quotedField = true; i++; continue; }
    if (c === ',') { endField(); i++; continue; }
    if (c === '\r' && text[i + 1] === '\n') { endRow(); i += 2; continue; }
    if (c === '\n' || c === '\r') { endRow(); i++; continue; }
    field += c; i++;
  }
  if (q) throw new Error('CSV: a quoted field is never closed');
  if (field !== '' || row.length) endRow();
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  const dupe = head.find((h, k) => head.indexOf(h) !== k);
  if (dupe) throw new Error(`CSV: column "${dupe}" appears twice`);
  return rows.slice(1).map((r, n) => {
    if (r.length !== head.length) throw new Error(`CSV row ${n + 1}: ${r.length} fields, the header has ${head.length}`);
    return Object.fromEntries(head.map((h, k) => [h, r[k]]));
  });
}

/** Reads rows from a .csv or .json file (a JSON array of objects). */
export async function readRows(file) {
  const text = await readFile(file, 'utf8').catch((e) => { throw new Error(`${file}: cannot read file (${e.code ?? e.message})`); });
  if (extname(file).toLowerCase() === '.csv') return parseCsv(text);
  let rows;
  try { rows = JSON.parse(text); } catch (e) { throw new Error(`${file}: invalid JSON: ${e.message}`); }
  if (!Array.isArray(rows) || rows.some((r) => !r || typeof r !== 'object' || Array.isArray(r))) throw new Error(`${file}: expected a JSON array of objects, one per version`);
  return rows;
}

const safe = (v) => String(v).replace(/[\\/:*?"<>|\x00-\x1f]+/g, '-').replace(/^[.\s]+|\s+$/g, '').slice(0, 120) || '_';

/** Fills an output pattern: {{column}} for a value, {{#}} for the row number (1-based, zero-padded to the row count). */
export function outputFor(pattern, row, n, count) {
  return pattern.replace(/\{\{\s*(#|[\w-]+)\s*\}\}/g, (m, k) => {
    if (k === '#') return String(n + 1).padStart(String(count).length, '0');
    if (!(k in row)) throw new Error(`output pattern: no column "${k}" (columns: ${Object.keys(row).join(', ')})`);
    return safe(row[k]);
  });
}

/**
 * Checks every row and works out its scene and output, without rendering.
 * @param {object} raw the template scene
 * @param {object[]} rows one object per version: control name -> value (strings are coerced like --set)
 * @param {{baseDir: string, dataDir?: string, output: string}} opts image paths in rows resolve against dataDir
 * @returns {{ jobs: {row:number, output:string, scene:object, values:object}[], errors: string[] }}
 */
export function planBatch(raw, rows, { baseDir, dataDir = process.cwd(), output }) {
  const errors = [];
  if (!raw.controls || !Object.keys(raw.controls).length) return { jobs: [], errors: ['this scene has no controls, so every row would render the same thing; add "controls" to make it a template'] };
  if (!rows.length) return { jobs: [], errors: ['no rows: the data has a header but no versions'] };
  if (!/\{\{\s*(#|[\w-]+)\s*\}\}/.test(output)) errors.push(`output "${output}" has no {{column}} or {{#}}, so every version would overwrite the same file`);
  const jobs = [];
  const seen = new Map();
  rows.forEach((row, n) => {
    const where = `row ${n + 1}`;
    const given = {};
    for (const [k, v] of Object.entries(row)) {
      if (k.startsWith('_')) continue; // _columns are for the output pattern and notes only
      const c = raw.controls[k];
      if (c?.type === 'image' && typeof v === 'string' && v && !isAbsolute(v)) given[k] = resolve(dataDir, v);
      else given[k] = v;
    }
    const r = resolveControls(raw, given);
    for (const e of r.errors) errors.push(`${where}: ${e.replace(/^--set /, '')}`);
    if (r.errors.length) return;
    const v = validateScene(r.scene, { baseDir });
    if (!v.ok) { for (const e of v.errors) errors.push(`${where}: ${e}`); return; }
    let out;
    try { out = resolve(outputFor(output, row, n, rows.length)); } catch (e) { errors.push(`${where}: ${e.message}`); return; }
    if (seen.has(out)) { errors.push(`${where}: writes ${out}, the same file as row ${seen.get(out) + 1}; add a column to the output pattern`); return; }
    seen.set(out, n);
    jobs.push({ row: n + 1, output: out, scene: r.scene, values: r.values });
  });
  return { jobs, errors };
}

/**
 * Renders one version per row.
 * @param {string} templateFile the template scene
 * @param {{data?: string, rows?: object[], output: string, frame?: number, scale?: number, from?: number, to?: number,
 *          onProgress?: (row:number, rows:number, done:number, total:number) => void}} opts
 *   data: a .csv or .json file (image paths in it are relative to it); or rows inline.
 *   output: a path pattern; ".png" renders one still (frame, default 0) per row, other formats as `strata render`.
 * @returns {Promise<{ outputs: {row:number, output:string}[] }>}
 */
export async function renderBatch(templateFile, { data, rows, output, frame = 0, scale = 1, from, to, onProgress } = {}) {
  if (!output) throw new Error('batch: needs an output pattern, like "out/{{name}}.mp4"');
  if (!data && !rows) throw new Error('batch: needs data (a .csv or .json file) or rows');
  const { raw, baseDir } = await loadScene(templateFile);
  const list = rows ?? (await readRows(data));
  const dataDir = data ? dirname(resolve(data)) : process.cwd();
  const { jobs, errors } = planBatch(raw, list, { baseDir, dataDir, output });
  if (errors.length) throw new Error(`batch: ${errors.length} problem(s), nothing rendered\n  ${errors.join('\n  ')}`);
  const still = extname(output).toLowerCase() === '.png';
  if (!still) formatFor(jobs[0].output);
  const outputs = [];
  for (const [i, job] of jobs.entries()) {
    const progress = (d, t) => onProgress?.(i + 1, jobs.length, d, t);
    if (still) {
      const engine = await openEngine(job.scene, { baseDir });
      try {
        const f = Math.max(0, Math.min(engine.comp.duration - 1, frame));
        await mkdir(dirname(job.output), { recursive: true });
        await writeFile(job.output, await engine.renderPng(f, { scale }));
        progress(1, 1);
      } finally { await engine.close(); }
    } else {
      await renderScene(job.scene, { baseDir, output: job.output, from, to, scale, onProgress: progress });
    }
    outputs.push({ row: job.row, output: job.output });
  }
  return { outputs };
}
