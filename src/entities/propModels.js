import { browserIO, parseGlb } from './assets.js';
import { PROP_TYPES } from '../world/props.js';

/** Loads the Poly Haven prop GLBs (public/models/props). A prop that fails to load is left out. */
export async function loadPropTemplates(io = { bytes: (n) => browserIO.bytes(`props/${n}`) }) {
  const out = {};
  await Promise.all(PROP_TYPES.map(async (t) => {
    try { out[t] = (await parseGlb(await io.bytes(`${t}.glb`))).scene; } catch (err) { console.warn(`prop ${t} unavailable`, err); }
  }));
  return out;
}
