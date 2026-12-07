// Single source of truth for every moment in the film.
// The page (cues.js) and the audio synth (cues.json) both read this, so a sound
// and the picture it belongs to are the same number: a 60 fps frame time.
import fs from "node:fs";

export const FPS = 60;
export const BPM = 100;
export const BEAT = 60 / BPM; // 0.6 s = exactly 36 frames
export const DUR = 20;
const snap = (t) => Math.round(t * FPS) / FPS;
const S = snap;

// tiny seeded PRNG so typing rhythm is identical on every run
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rnd = mulberry32(20260);

// ---- scene landings: all on the beat (beat 6, 14, 22, 28)
export const land = { capture: S(6 * BEAT), connect: S(14 * BEAT), resurface: S(22 * BEAT), logo: S(28 * BEAT) };

const C = {};

// ---------- HOOK
C.hookDraw = [0, S(0.9)];
C.hookA = [0.10, 0.22, 0.34, 0.44, 0.56].map(S); // You write it all down.
C.hookB = [1.35, 1.48, 1.61, 1.75].map(S); // Then never look again.
C.count = { t0: S(0.10), t1: S(1.90), target: 1284, step: 64 };
// tick times: moment the eased value crosses each multiple of `step`
C.countTicks = [];
{
  const { t0, t1, target, step } = C.count;
  let k = 1;
  for (let f = Math.round(t0 * FPS); f <= Math.round(t1 * FPS); f++) {
    const t = f / FPS;
    const p = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
    const v = target * (1 - Math.pow(1 - p, 3));
    while (v >= k * step) { C.countTicks.push(S(t)); k++; }
  }
}

// ---------- T1: hook -> capture (the red line opens into the app)
C.t1 = [S(2.6), land.capture];
C.unfold = [S(2.6), land.capture];

// ---------- CAPTURE
C.capLabel = S(3.5);
C.capWords = [3.62, 3.72, 3.82, 3.92, 4.04].map(S); // Get it down in seconds.
C.caretMorph = [S(3.45), S(4.05)];
const TITLE = "Ask Maya about annual pricing";
const BODY = "Two months free?";
C.noteTitle = TITLE;
C.noteBody = BODY;
C.typeStart = S(4.35);
C.keys = []; // {t, ch, line, idx, kind}
{
  let t = C.typeStart;
  const push = (ch, line, idx) => {
    C.keys.push({ t: S(t), ch, line, idx, kind: ch === " " ? "space" : "key" });
  };
  for (let i = 0; i < TITLE.length; i++) {
    push(TITLE[i], 0, i);
    t += 0.046 + (TITLE[i] === " " ? 0.02 : 0) + (rnd() - 0.5) * 0.026;
  }
  // return key
  t += 0.04;
  C.returnKey = S(t);
  t += 0.2;
  for (let i = 0; i < BODY.length; i++) {
    push(BODY[i], 1, i);
    t += 0.046 + (BODY[i] === " " ? 0.02 : 0) + (rnd() - 0.5) * 0.026;
  }
}
C.typeEnd = C.keys[C.keys.length - 1].t;
C.saved = S(C.typeEnd + 0.2);
C.rowInsert = [C.saved, S(C.saved + 0.4)];

// ---------- T2: capture -> connect (the window lets go of its notes)
C.t2 = [S(7.5), land.connect];
C.cardLand = { A: S(8.1), B: S(8.2), D: S(8.3), C: S(8.4), hero: S(8.4) };

// ---------- CONNECT
C.connLabel = S(8.6);
C.connWords = [8.7, 8.8, 8.9, 9.0].map(S); // Related notes link themselves.
C.hopStart = S(8.7);
C.hops = { A: S(9.5), B: S(10.15), D: S(10.8), C: S(11.45) };
C.t3 = [S(12.3), land.resurface];

// ---------- RESURFACE
C.resWords = [13.2, 13.28, 13.36, 13.44, 13.52, 13.6, 13.7].map(S);
C.ringForm = [S(12.3), S(13.5)];
C.cardFly = [S(13.5), S(14.4)]; // lands on beat 24
C.resChip = S(14.5);
C.resPill = S(15.0);
C.flood = [S(16.0), land.logo];

// ---------- LOGO
C.logoLoop = [land.logo, S(17.5)];
C.logoLetters = { l: S(17.0), o: S(17.1), p: S(17.2) };
C.ringLock = S(17.5);
C.tagWords = [17.9, 18.02, 18.14, 18.26].map(S); // Notes that come back.
C.avail = S(18.7);

// ---------- audio-only helper cues (everything visible has a sound)
export const cues = C;
export const meta = { FPS, BPM, BEAT, DUR, land };

fs.writeFileSync("cues.json", JSON.stringify({ meta, C }, null, 1));
fs.writeFileSync("cues.js", "window.CUES=" + JSON.stringify({ meta, C }) + ";\n");
console.log("cues written; keys:", C.keys.length, "typeEnd", C.typeEnd, "saved", C.saved, "countTicks", C.countTicks.length);
