import { emptyPlan, samplePlan, emptyLevel } from './plan.js';
import { villaPlan, PX_PER_M, UNDERLAY_OFFSETS } from './villa.js';
import { createEditor } from './editor.js';
import { createViewer } from './viewer.js';
import plan1 from './assets/plan1.jpg';
import plan2 from './assets/plan2.jpg';
import r1 from './assets/ref1.jpg'; import r2 from './assets/ref2.jpg'; import r3 from './assets/ref3.jpg';
import r4 from './assets/ref4.jpg'; import r5 from './assets/ref5.jpg'; import r6 from './assets/ref6.jpg';

const KEY = 'floorplan-v3';
const plan = { levels: [] };
let initial;
try { initial = JSON.parse(localStorage.getItem(KEY)); } catch { initial = null; }
Object.assign(plan, initial && initial.levels ? initial : villaPlan());
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(plan)); } catch {} };

const $ = (id) => document.getElementById(id);
const edCanvas = $('ed'), viewCanvas = $('view');
const setHint = (t) => ($('hint').textContent = t);
const editor = createEditor(edCanvas, plan, { changed: save });

// built-in tracing underlays (the drawings the villa was traced from)
const loadImg = (src) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = src; });
Promise.all([loadImg(plan1), loadImg(plan2)]).then(([a, b]) => {
  editor.state.under[0] = { img: a, ppm: PX_PER_M, ox: 0, oy: 0, alpha: 0.5 };
  editor.state.under[1] = { img: b, ppm: PX_PER_M, ox: UNDERLAY_OFFSETS[1][0], oy: UNDERLAY_OFFSETS[1][1], alpha: 0.5 };
  editor.draw();
});

let viewer = null;
function replacePlan(p, keepUnder = false) {
  Object.keys(plan).forEach((k) => delete plan[k]); Object.assign(plan, p);
  if (!keepUnder) editor.state.under.length = 0;
  editor.setLevel(0); renderLevels(); save();
}
function renderLevels() {
  const box = $('lvls'); box.innerHTML = '';
  plan.levels.forEach((l, i) => {
    const b = document.createElement('button'); b.textContent = l.name; b.className = i === editor.state.level ? 'on' : '';
    b.onclick = () => { editor.setLevel(i); renderLevels(); }; box.appendChild(b);
  });
  const add = document.createElement('button'); add.textContent = '+';
  add.title = 'Add a level above'; add.onclick = () => {
    const prev = plan.levels[plan.levels.length - 1];
    plan.levels.push(emptyLevel('Level ' + (plan.levels.length + 1), prev.elev + prev.wallH + 0.15)); save();
    editor.setLevel(plan.levels.length - 1); renderLevels();
  };
  box.appendChild(add);
}
renderLevels();

const HINTS = {
  wall: 'Wall: click points; double-click/Esc stops. Right-drag pans, wheel zooms. Faint image = original drawing.',
  door: 'Door: click on a wall.', window: 'Window: click on a wall.',
  start: 'Start point: click where the walkthrough begins.', erase: 'Erase: click an opening or a wall.',
};
document.querySelectorAll('#tools2d button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('#tools2d button').forEach((x) => x.classList.toggle('on', x === b));
  editor.setTool(b.dataset.tool); setHint(HINTS[b.dataset.tool]);
}));
$('img').addEventListener('change', (e) => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image(); img.onload = () => {
    editor.state.under[editor.state.level] = { img, ppm: +$('ppm').value || 40, ox: 0, oy: 0, alpha: +$('op').value }; editor.draw();
  }; img.src = URL.createObjectURL(f);
});
$('ppm').addEventListener('input', (e) => { const u = editor.state.under[editor.state.level]; if (u) { u.ppm = +e.target.value || 40; editor.draw(); } });
$('op').addEventListener('input', (e) => { const u = editor.state.under[editor.state.level]; if (u) { u.alpha = +e.target.value; editor.draw(); } });
$('villa').addEventListener('click', () => {
  replacePlan(villaPlan(), true);
  Promise.all([loadImg(plan1), loadImg(plan2)]).then(([a, b]) => {
    editor.state.under[0] = { img: a, ppm: PX_PER_M, ox: 0, oy: 0, alpha: 0.5 };
    editor.state.under[1] = { img: b, ppm: PX_PER_M, ox: UNDERLAY_OFFSETS[1][0], oy: UNDERLAY_OFFSETS[1][1], alpha: 0.5 }; editor.draw();
  });
});
$('sample').addEventListener('click', () => replacePlan(samplePlan()));
$('clear').addEventListener('click', () => replacePlan(emptyPlan(), true));

function mode3d(on) {
  $('go').style.display = on ? 'none' : ''; $('back').style.display = on ? '' : 'none';
  $('tools2d').style.display = on ? 'none' : ''; $('lvls').style.display = on ? 'none' : '';
  $('imgctl').style.display = on ? 'none' : '';
  edCanvas.style.display = on ? 'none' : 'block'; $('hud').style.display = on ? 'block' : 'none';
  if (on) {
    viewer ||= createViewer(viewCanvas, (l) => ($('hud').textContent = plan.levels[l]?.name || ''));
    viewer.build(plan); viewer.show(true); $('hud').textContent = plan.levels[0]?.name || '';
    setHint('Click view to capture mouse · WASD move · mouse look · Shift run · walk up the stair (east side) to the first floor');
  } else { viewer?.show(false); editor.resize(); setHint(HINTS.wall); }
}
$('go').addEventListener('click', () => mode3d(true));
$('back').addEventListener('click', () => mode3d(false));
window.addEventListener('resize', () => viewer?.resize());

// reference renders gallery
$('modalbody').innerHTML = [r1, r2, r3, r4, r5, r6].map((s) => `<img src="${s}" style="width:100%;border-radius:6px">`).join('');
$('gal').addEventListener('click', () => { const m = $('modal'); m.style.display = m.style.display === 'none' ? 'block' : 'none'; });
$('modal').addEventListener('click', () => ($('modal').style.display = 'none'));

editor.resize(); setHint(HINTS.wall);
window.__app = { plan, mode3d, get viewer() { return viewer; } };
