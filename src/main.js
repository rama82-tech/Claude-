import { emptyPlan, samplePlan } from './plan.js';
import { createEditor } from './editor.js';
import { createViewer } from './viewer.js';

const KEY = 'floorplan-v1';
let plan = emptyPlan();
try { plan = JSON.parse(localStorage.getItem(KEY)) || samplePlan(); } catch { plan = samplePlan(); }
const save = () => localStorage.setItem(KEY, JSON.stringify(plan));

const $ = (id) => document.getElementById(id);
const hint = $('hint');
const edCanvas = $('ed'), viewCanvas = $('view');
const editor = createEditor(edCanvas, plan, { changed: save });
let viewer = null;

function replacePlan(p) { Object.keys(plan).forEach((k) => delete plan[k]); Object.assign(plan, p); save(); editor.draw(); }
const setHint = (t) => (hint.textContent = t);
const HINTS = {
  wall: 'Wall: click to place points, double-click/Esc to stop. Right-drag pans, wheel zooms.',
  door: 'Door: click on a wall.', window: 'Window: click on a wall.',
  start: 'Start point: click where the walkthrough begins.', erase: 'Erase: click an opening or a wall.',
};
document.querySelectorAll('#tools2d button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#tools2d button').forEach((x) => x.classList.toggle('on', x === b));
  editor.setTool(b.dataset.tool); setHint(HINTS[b.dataset.tool]);
}));

$('img').addEventListener('change', (e) => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image(); img.onload = () => editor.setImage(img); img.src = URL.createObjectURL(f);
});
$('ppm').addEventListener('input', (e) => { editor.state.imgPpm = +e.target.value || 40; editor.draw(); });
$('op').addEventListener('input', (e) => { editor.state.imgAlpha = +e.target.value; editor.draw(); });
$('sample').addEventListener('click', () => replacePlan(samplePlan()));
$('clear').addEventListener('click', () => replacePlan(emptyPlan()));

function mode3d(on) {
  $('go').style.display = on ? 'none' : ''; $('back').style.display = on ? '' : 'none';
  $('tools2d').style.display = on ? 'none' : ''; $('imgctl').style.display = on ? 'none' : '';
  edCanvas.style.display = on ? 'none' : 'block';
  if (on) {
    viewer ||= createViewer(viewCanvas);
    viewer.build(plan); viewer.show(true);
    setHint('Click view to capture mouse · WASD move · mouse look · Shift run · Esc release');
  } else { viewer?.show(false); editor.resize(); setHint(HINTS.wall); }
}
$('go').addEventListener('click', () => mode3d(true));
$('back').addEventListener('click', () => mode3d(false));
window.addEventListener('resize', () => viewer?.resize());

editor.resize(); setHint(HINTS.wall);
window.__app = { plan, mode3d, get viewer() { return viewer; } };
