// Kavini Villa, traced from the working-set drawings (Ground Floor, First Floor).
// Source coordinates are pixels of the 2000px-wide plan render; 51.2 px = 1 m
// (calibrated from the 104'-6" / 31.85 m plot dimension). First-floor px are
// stored already aligned to the ground-floor sheet.
export const PX_PER_M = 51.2;
const m = (v) => +(v / PX_PER_M).toFixed(3);
const W = (x1, y1, x2, y2, e = {}) => ({ a: [m(x1), m(y1)], b: [m(x2), m(y2)], ...e });
const O = (type, x, y, e = {}) => ({ type, x: m(x), y: m(y), ...e });
const R = (x0, y0, x1, y1) => [m(x0), m(y0), m(x1), m(y1)];
const T = 0.23; // external wall
const win = (x, y, w, sill = 1.07, h = 1.2) => O('window', x, y, { w, sill, h });
const flw = (x, y, w) => O('window', x, y, { w, sill: 0.1, h: 2.1 });
const vent = (x, y) => O('window', x, y, { w: 1.52, sill: 1.8, h: 0.9 });
const dr = (x, y, w = 0.91) => O('door', x, y, { w });

export const UNDERLAY_OFFSETS = [[0, 0], [-52 / PX_PER_M, -30 / PX_PER_M]]; // plan2 sheet -> ground-aligned

export function villaPlan() {
  const ground = {
    name: 'Ground floor', elev: 0.76, wallH: 3.51,
    walls: [
      // envelope
      W(598, 198, 1340, 198, { t: T }), W(598, 198, 598, 466, { t: T }), W(583, 466, 583, 858, { t: T }),
      W(1340, 198, 1340, 858, { t: T }), W(583, 858, 935, 858, { t: T }), W(1090, 858, 1340, 858, { t: T }),
      // bedroom wing
      W(583, 466, 1226, 466),
      W(858, 198, 858, 466), W(962, 198, 962, 466), W(1052, 198, 1052, 466), W(1226, 198, 1226, 466),
      W(858, 390, 962, 390), W(962, 390, 1052, 390), W(1226, 302, 1340, 302),
      // store / utility
      W(775, 655, 935, 655), W(775, 655, 775, 858), W(935, 655, 935, 858), W(775, 750, 935, 750),
      // portico + home theatre
      W(935, 655, 1090, 655), W(952, 655, 952, 805), W(1090, 655, 1090, 858), W(1090, 668, 1340, 668),
      // compound wall
      W(318, 112, 1950, 112, { t: T, h: 1.8, base: 0 }), W(1950, 112, 1700, 948, { t: T, h: 1.8, base: 0 }),
      W(1700, 948, 60, 948, { t: T, h: 1.8, base: 0 }), W(60, 948, 318, 112, { t: T, h: 1.8, base: 0 }),
    ],
    openings: [
      flw(715, 198, 2.13), vent(910, 198), vent(1007, 198), flw(1137, 198, 1.83), vent(1285, 198),
      win(598, 321, 1.22),
      flw(583, 545, 1.83), win(583, 755, 1.22),
      win(640, 858, 1.22), dr(810, 858), win(885, 858, 1.22), win(1210, 858, 2.0, 0.9),
      dr(828, 466), dr(1203, 466), dr(885, 390, 0.76), dr(1005, 390, 0.76), dr(858, 425, 0.76),
      dr(1052, 430, 0.76), dr(1308, 302, 0.76),
      dr(775, 722, 0.76), dr(775, 775, 0.76),
      O('door', 1020, 655, { w: 1.22, h: 2.4 }), O('door', 1140, 668, { w: 1.5 }),
      O('gate', 607, 948, { w: 3 }), O('gate', 1020, 948, { w: 3.6 }), O('gate', 1380, 948, { w: 3 }),
    ],
    slabs: [R(583, 198, 1226, 470), R(1226, 198, 1340, 302), R(583, 470, 912, 858), R(1090, 470, 1340, 858), R(912, 595, 1090, 858)],
    roofs: [
      { r: R(583, 198, 800, 470), base: 4.42, rise: 1.6, over: 0.7 },
      { r: R(583, 705, 935, 862), base: 4.42, rise: 1.3, over: 0.7 },
      { r: R(1090, 705, 1340, 862), base: 4.42, rise: 1.3, over: 0.7 },
      { r: R(940, 705, 1100, 880), base: 4.42, rise: 1.0, over: 0.7 },
    ],
    posts: [],
  };
  const first = {
    name: 'First floor', elev: 4.42, wallH: 3.2,
    walls: [
      W(786, 202, 1340, 202, { t: T }), // top (stair/bed-2/toilet); deck side below
      W(786, 207, 967, 207, { h: 1.05, t: 0.1 }), W(786, 207, 786, 701, { h: 1.05, t: 0.1 }), // deck railing
      W(967, 202, 967, 493), W(1055, 202, 1055, 493),
      W(967, 355, 1055, 355),
      W(1233, 202, 1233, 493), W(1340, 202, 1340, 701, { t: T }),
      W(786, 493, 1233, 493),
      W(786, 701, 1340, 701, { h: 1.05, t: 0.1 }), // terrace railing
      // skylight low wall
      W(941, 536, 1100, 536, { h: 0.25 }), W(1100, 536, 1100, 633, { h: 0.25 }),
      W(1100, 633, 941, 633, { h: 0.25 }), W(941, 633, 941, 536, { h: 0.25 }),
    ],
    openings: [
      vent(1010, 202), flw(1141, 202, 1.83),
      dr(953, 493), dr(1200, 493), dr(1023, 355, 0.76), dr(1055, 443, 0.76),
    ],
    slabs: [R(786, 207, 1340, 493)],
    roofs: [{ r: R(786, 207, 1340, 493), base: 7.77, rise: 2.1, over: 1.0 }],
    posts: [[786, 207], [967, 207], [786, 493]].map(([x, y]) => [m(x), m(y)]),
  };
  const lights = [
    [728, 332, 0], [910, 290, 0], [1007, 290, 0], [1139, 332, 0], [730, 560, 0], [1215, 560, 0],
    [680, 757, 0], [855, 700, 0], [1215, 763, 0], [1020, 730, 0],
    [880, 350, 1], [1160, 350, 1], [1010, 280, 1],
  ].map(([x, y, l]) => [m(x), m(y), l]);
  return {
    levels: [ground, first],
    plinth: { r: R(583, 198, 1340, 858), h: 0.76 },
    ramps: [
      { x0: m(952), x1: m(1088), y0: m(905), y1: m(858), h0: 0, h1: 0.76 },
      { x0: m(770), x1: m(850), y0: m(900), y1: m(858), h0: 0, h1: 0.76 },
      { x0: m(1232), x1: m(1338), y0: m(466), y1: m(302), h0: 0.76, h1: 4.42 },
    ],
    plinthFront: [[m(935), m(858), m(952), m(858)]],
    blockers: [R(335, 450, 540, 805)],
    areas: [
      { r: R(335, 445, 540, 810), kind: 'stone', top: 0.05 },
      { r: R(345, 455, 530, 800), kind: 'water', top: 0.07 },
    ],
    lights,
    start: [m(1020), m(925)],
  };
}
