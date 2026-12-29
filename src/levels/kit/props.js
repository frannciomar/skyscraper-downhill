// Objetos de obra e de prova. Todos desenham em torno da origem do referencial atual (b.f), com y = piso.
import { Frame } from './builder.js';
import { SIGN } from './sign.js';

export const C = {
  galv: [168, 172, 174], dark: [52, 54, 56], black: [26, 27, 29], red: [176, 40, 28], orange: [222, 88, 24], yellow: [226, 170, 30], blue: [38, 84, 150], white: [224, 224, 218],
  wood: [172, 138, 94], grey: [130, 130, 126], green: [44, 104, 66], skin: [150, 104, 78], cement: [148, 144, 134], paper: [170, 152, 120], rubber: [34, 34, 35],
};
const j = (b, c, k = 0.12) => { const f = 1 - k + b.r() * 2 * k; return c.map((v) => Math.min(255, v * f)); };
export const place = (b, x, z, headingDeg) => { b.f = new Frame(headingDeg, x, z); return b.f; };

// medida real de cada objeto: meia largura, meia profundidade e altura (conferida em tests/malha.mjs)
export const FOOT = { escora: [.09, .09, 3.68], blocks: [.6, .55, 1.55], bags: [.6, .55, .8], rebar: [.5, .9, .3], lumber: [.55, 1.05, .45], ply: [.62, 1.22, .35], drum: [.31, .31, .9], bucket: [.16, .16, .33], cone: [.2, .2, .7], ladder: [.27, .56, 2.35], barrow: [.38, .95, .65], rubble: [.7, .7, .4], sand: [1.1, .95, .6], reel: [.36, .5, 1], gen: [.57, 1, 1.16], crate: [.5, .43, .63], lamp: [.47, .52, 2.13], scaffold: [1.05, .7, 2.1] };
export const P = {
  // escora metálica regulável
  escora(b, y, h, c = C.red) {
    const m = y + h * .52;
    b.beam('prop', [0, y, 0], [0, m, 0], .032, { k: 5, tint: j(b, c) }); b.beam('prop', [0, m, 0], [0, y + h, 0], .024, { k: 5, tint: C.galv });
    b.beam('prop', [0, m - .09, 0], [0, m + .05, 0], .046, { k: 6, tint: C.galv }); b.beam('prop', [-.09, m + .02, 0], [.09, m - .02, 0], .008, { k: 3, tint: C.galv });
    b.box('prop', -.07, y, -.07, .07, y + .012, .07, { small: true, tint: C.dark, faces: 'tlrfk' }); b.box('prop', -.08, y + h - .012, -.08, .08, y + h, .08, { small: true, tint: C.dark, faces: 'blrfk' });
  },
  pallet(b, y) { for (const z of [-.5, 0, .5]) b.box('prop', -.6, y, z - .05, .6, y + .1, z + .05, { small: true, tint: j(b, C.wood) }); b.box('prop', -.6, y + .1, -.55, .6, y + .14, .55, { small: true, tint: j(b, C.wood) }); },
  blocks(b, y, h = 1.2, loose = true) { P.pallet(b, y); b.box('block', -.58, y + .14, -.5, .58, y + .14 + h, .5, { off: [b.r() * 3, b.r() * 3] }); if (b.r() > .5 && loose) for (let i = 0; i < 3; i++) b.box('block', -.5 + i * .34, y + .14 + h, -.4 + b.r() * .3, -.2 + i * .34, y + .34 + h, -.1 + b.r() * .2, { small: true }); },
  bags(b, y) { P.pallet(b, y); for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) b.blob('prop', [(i % 2 ? .28 : -.28) + (b.r() - .5) * .05, y + .22 + k * .15, (i > 1 ? .26 : -.26)], .3, .1, .24, { tint: j(b, C.paper), seg: 8, rows: 4, yaw: (b.r() - .5) * .2 }); },
  rebar(b, y, L = 5) { for (const z of [-.3, .3]) b.box('prop', -.5, y, z * L - .05, .5, y + .09, z * L + .05, { small: true, tint: C.wood }); for (let i = 0; i < 16; i++) { const x = (i % 8) * .07 - .25 + b.r() * .02, h = y + .11 + (i >> 3) * .035, d = (b.r() - .5) * .5; b.beam('rust', [x, h, -L / 2 + d], [x + (b.r() - .5) * .06, h, L / 2 + d], .011, { k: 3, tint: [190, 140, 120] }); } },
  lumber(b, y, L = 3.2, foot = 1) { for (let k = 0; k < 4; k++) for (let i = 0; i < 5; i++) if (k < 3 || b.r() > .4) { const d = (b.r() - .5) * .35; b.box('plywood', -.5 + i * .2, y + .08 + k * .09, -L / 2 + d, -.33 + i * .2, y + .155 + k * .09, L / 2 + d, { small: true, off: [b.r() * 2, b.r() * 2], rotV: false, tint: j(b, [235, 215, 190], .18) }); } for (const z of [-foot, foot]) b.box('prop', -.55, y, z - .05, .55, y + .08, z + .05, { small: true, tint: C.wood }); },
  ply(b, y, n = 12) { b.box('plywood', -.62, y + .1, -1.22, .62, y + .1 + n * .02, 1.22, { rot: true, solid: false }); for (const z of [-.8, .8]) b.box('prop', -.6, y, z - .05, .6, y + .1, z + .05, { small: true, tint: C.wood }); },
  drum(b, y, c = C.blue) { b.beam('prop', [0, y, 0], [0, y + .88, 0], .29, { k: 12, tint: j(b, c), caps: true }); for (const h of [.02, .3, .58, .86]) b.beam('prop', [0, y + h - .012, 0], [0, y + h + .012, 0], .302, { k: 12, tint: j(b, c) }); },
  bucket(b, y) { b.beam('prop', [0, y, 0], [0, y + .32, 0], .15, { k: 9, tint: b.r() > .5 ? C.rubber : C.white }); b.beam('prop', [0, y + .26, 0], [0, y + .27, 0], .145, { k: 9, tint: C.cement, caps: true }); },
  cone(b, y) { b.box('prop', -.19, y, -.19, .19, y + .035, .19, { small: true, tint: C.rubber }); for (let i = 0; i < 4; i++) b.beam('prop', [0, y + .035 + i * .16, 0], [0, y + .195 + i * .16, 0], .13 - i * .03, { k: 9, tint: i % 2 ? C.white : C.orange }); },
  // escada de abrir (fica em pé sozinha)
  ladder(b, y, h = 2.3) { const d = .55; for (const s of [-1, 1]) for (const x of [-.2, .2]) b.beam('prop', [x * (s < 0 ? 1.15 : 1), y, d * s], [x * (s < 0 ? 1.15 : 1), y + h, .03 * s], .02, { rect: [.03, .06], tint: C.galv }); for (let i = 1; i < h / .3; i++) { const t = i * .3 / h, z = d + (.03 - d) * t; b.beam('prop', [-.2, y + t * h, z], [.2, y + t * h, z], .014, { k: 4, tint: C.galv }); } b.box('prop', -.24, y + h - .01, -.11, .24, y + h + .02, .11, { small: true, tint: C.orange }); for (const x of [-.215, .215]) b.beam('prop', [x, y + h * .5, -d * .51], [x, y + h * .5, d * .51], .009, { k: 3, tint: C.dark }); },
  barrow(b, y) { const two = (p, u, v) => { b.panel('prop', p, u, v, [0, 0, 1, 1], { tint: C.green }); b.panel('prop', p.map((x, i) => x + u[i]), u.map((x) => -x), v, [0, 0, 1, 1], { tint: C.green }); }; // chapa vista dos dois lados
    two([-.28, y + .32, -.45], [.56, 0, 0], [0, .06, .8]); for (const s of [-1, 1]) { two([s * .28, y + .32, -.45], [s * .1, .26, -.1], [0, .06, .85]); b.beam('prop', [s * .24, y + .3, -.7], [s * .28, y + .55, .95], .018, { k: 5, tint: C.dark }); b.beam('prop', [s * .24, y, .35], [s * .24, y + .33, .3], .016, { k: 4, tint: C.dark }); } b.beam('prop', [-.05, y + .19, -.72], [.05, y + .19, -.72], .19, { k: 11, tint: C.rubber, caps: true }); b.blob('prop', [0, y + .45, -.05], .26, .16, .36, { tint: C.cement }); },
  rubble(b, y, s = 1) { for (let i = 0; i < 14; i++) { const a = b.r() * 6.28, d = b.r() * .6 * s, q = (.05 + b.r() * .13) * s; b.blob('prop', [Math.cos(a) * d, y + q * .45 + (.6 * s - d) * .28 * b.r(), Math.sin(a) * d], q, q * .6, q * .8, { tint: j(b, C.cement, .25), seg: 5, rows: 3, yaw: b.r() * 3 }); } },
  sand(b, y, s = 1) { b.blob('dirt2', [0, y - .05, 0], 1.1 * s, .62 * s, .95 * s, { seg: 12, rows: 5, half: true }); },
  reel(b, y) { for (const x of [-.32, .32]) b.beam('plywood', [x - .025, y + .5, 0], [x + .025, y + .5, 0], .5, { k: 14, caps: true, tint: j(b, [230, 210, 180]) }); b.beam('prop', [-.3, y + .5, 0], [.3, y + .5, 0], .34, { k: 12, tint: C.black }); },
  gen(b, y) { b.box('prop', -.55, y + .12, -1, .55, y + 1.15, 1, { tint: C.yellow, solid: false, tess: 9 }); b.box('prop', -.45, y, -.8, .45, y + .12, .8, { small: true, tint: C.black }); for (let i = 0; i < 6; i++) b.box('prop', .55, y + .35 + i * .09, -.7, .565, y + .4 + i * .09, .2, { small: true, tint: C.black }); },
  crate(b, y) { b.box('plywood', -.5, y, -.4, .5, y + .62, .4, { small: true, off: [b.r() * 2, b.r() * 2] }); for (const x of [-.46, .46]) for (const z of [-.41, .41]) b.box('prop', x - .04, y, z - .015, x + .04, y + .62, z + .015, { small: true, tint: C.wood }); },
  // refletor de obra em tripé (a luz entra na luz assada)
  lamp(b, y, h = 1.9, power = 9) {
    for (let i = 0; i < 3; i++) { const a = i * 2.09 + .4; b.beam('prop', [Math.cos(a) * .5, y, Math.sin(a) * .5], [0, y + .9, 0], .014, { k: 4, tint: C.yellow }); }
    b.beam('prop', [0, y + .8, 0], [0, y + h, 0], .018, { k: 5, tint: C.yellow });
    for (const x of [-.2, .2]) { b.box('prop', x - .15, y + h, -.05, x + .15, y + h + .22, .06, { small: true, tint: C.black }); b.panel('glow', [x - .13, y + h + .02, -.056], [.26, 0, 0], [0, .18, 0], [0, 0, 1, 1], { tint: [255, 236, 200] }); }
    b.light(0, y + h + .1, -.5, [1, .86, .62], power);
  },
  // lâmpada pendurada / tubular
  tube(b, y, L = 1.2, power = 2.6) { b.box('prop', -.05, y, -L / 2, .05, y + .05, L / 2, { small: true, tint: C.white }); b.box('glow', -.018, y - .03, -L / 2 + .03, .018, y, L / 2 - .03, { small: true, tint: [236, 246, 255] }); b.light(0, y - .3, 0, [.86, .96, 1], power); },
  // módulo de andaime tubular (w x d x h), com plataforma opcional
  scaffold(b, y, w, d, h, { deck = true, c = C.galv, lift = 2 } = {}) {
    for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) { b.beam('prop', [x, y, z], [x, y + h, z], .026, { k: 5, tint: j(b, c, .06) }); b.box('prop', x - .07, y, z - .07, x + .07, y + .015, z + .07, { small: true, tint: C.dark }); }
    for (let q = lift; q <= h + .01; q += lift) {
      for (const z of [-d / 2, d / 2]) b.beam('prop', [-w / 2 - .1, y + q, z], [w / 2 + .1, y + q, z], .022, { k: 4, tint: c });
      for (const x of [-w / 2, w / 2]) b.beam('prop', [x, y + q, -d / 2 - .1], [x, y + q, d / 2 + .1], .022, { k: 4, tint: c });
      if (deck) b.box('plywood', -w / 2, y + q + .03, -d / 2, w / 2, y + q + .07, d / 2, { small: true, rot: true, off: [b.r() * 2, b.r() * 2] });
    }
    for (let q = 0; q + lift <= h + .01; q += lift) { const s = (q / lift) % 2 ? 1 : -1; for (const z of [-d / 2, d / 2]) b.beam('prop', [-w / 2 * s, y + q, z], [w / 2 * s, y + q + lift, z], .02, { k: 4, tint: c }); }
  },
  jersey(b, y, L = 2, c = C.orange) { b.box('prop', -.2, y, -L / 2, .2, y + .28, L / 2, { small: true, tint: c }); b.box('prop', -.1, y + .28, -L / 2, .1, y + .85, L / 2, { small: true, tint: c }); },
  // colchão de proteção em pé (face para -b), com a marca
  mat(b, y, w = 2, h = 1.2, c = C.blue, logo = false) { b.box('vinyl', -w / 2, y, 0, w / 2, y + h, .28, { small: true, tint: j(b, c, .06) }); for (const q of [.33, .66]) b.box('prop', -w / 2 - .005, y + h * q - .02, -.006, w / 2 + .005, y + h * q + .02, .285, { small: true, tint: C.white }); if (logo) b.panel('sign', [w * .46, y + h * .36, -.012], [-w * .92, 0, 0], [0, w * .23, 0], SIGN.logoDark); },
};
