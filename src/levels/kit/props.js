// Objetos de obra e de prova. Todos desenham em torno da origem do referencial atual (b.f), com y = piso.
import { Frame } from './builder.js';
import { SIGN } from './tex.js';

export const C = {
  galv: [168, 172, 174], dark: [52, 54, 56], black: [26, 27, 29], red: [176, 40, 28], orange: [222, 88, 24], yellow: [226, 170, 30], blue: [38, 84, 150], white: [224, 224, 218],
  wood: [172, 138, 94], grey: [130, 130, 126], green: [44, 104, 66], skin: [150, 104, 78], cement: [148, 144, 134], paper: [170, 152, 120], rubber: [34, 34, 35],
};
const j = (b, c, k = 0.12) => { const f = 1 - k + b.r() * 2 * k; return c.map((v) => Math.min(255, v * f)); };
export const place = (b, x, z, headingDeg) => { b.f = new Frame(headingDeg, x, z); return b.f; };

export const P = {
  // escora metálica regulável
  escora(b, y, h, c = C.red) {
    const m = y + h * .52;
    b.beam('prop', [0, y, 0], [0, m, 0], .032, { k: 5, tint: j(b, c) }); b.beam('prop', [0, m, 0], [0, y + h, 0], .024, { k: 5, tint: C.galv });
    b.beam('prop', [0, m - .09, 0], [0, m + .05, 0], .046, { k: 6, tint: C.galv }); b.beam('prop', [-.09, m + .02, 0], [.09, m - .02, 0], .008, { k: 3, tint: C.galv });
    b.box('prop', -.07, y, -.07, .07, y + .012, .07, { small: true, tint: C.dark, faces: 'tlrfk' }); b.box('prop', -.08, y + h - .012, -.08, .08, y + h, .08, { small: true, tint: C.dark, faces: 'blrfk' });
  },
  pallet(b, y) { for (const z of [-.5, 0, .5]) b.box('prop', -.6, y, z - .05, .6, y + .1, z + .05, { small: true, tint: j(b, C.wood) }); b.box('prop', -.6, y + .1, -.55, .6, y + .14, .55, { small: true, tint: j(b, C.wood) }); },
  blocks(b, y, h = 1.2) { P.pallet(b, y); b.box('block', -.58, y + .14, -.5, .58, y + .14 + h, .5, { off: [b.r() * 3, b.r() * 3] }); if (b.r() > .5) for (let i = 0; i < 3; i++) b.box('block', -.5 + i * .34, y + .14 + h, -.4 + b.r() * .3, -.2 + i * .34, y + .34 + h, -.1 + b.r() * .2, { small: true }); },
  bags(b, y) { P.pallet(b, y); for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) b.blob('prop', [(i % 2 ? .28 : -.28) + (b.r() - .5) * .05, y + .22 + k * .15, (i > 1 ? .26 : -.26)], .3, .1, .24, { tint: j(b, C.paper), seg: 8, rows: 4, yaw: (b.r() - .5) * .2 }); },
  rebar(b, y, L = 5) { for (const z of [-.3, .3]) b.box('prop', -.5, y, z * L - .05, .5, y + .09, z * L + .05, { small: true, tint: C.wood }); for (let i = 0; i < 16; i++) { const x = (i % 8) * .07 - .25 + b.r() * .02, h = y + .11 + (i >> 3) * .035, d = (b.r() - .5) * .5; b.beam('rust', [x, h, -L / 2 + d], [x + (b.r() - .5) * .06, h, L / 2 + d], .011, { k: 3, tint: [190, 140, 120] }); } },
  lumber(b, y, L = 3.2) { for (let k = 0; k < 4; k++) for (let i = 0; i < 5; i++) if (k < 3 || b.r() > .4) { const d = (b.r() - .5) * .35; b.box('plywood', -.5 + i * .2, y + .08 + k * .09, -L / 2 + d, -.33 + i * .2, y + .155 + k * .09, L / 2 + d, { small: true, off: [b.r() * 2, b.r() * 2], rotV: false, tint: j(b, [235, 215, 190], .18) }); } for (const z of [-1, 1]) b.box('prop', -.55, y, z - .05, .55, y + .08, z + .05, { small: true, tint: C.wood }); },
  ply(b, y, n = 12) { b.box('plywood', -.62, y + .1, -1.22, .62, y + .1 + n * .02, 1.22, { rot: true, solid: false }); for (const z of [-.8, .8]) b.box('prop', -.6, y, z - .05, .6, y + .1, z + .05, { small: true, tint: C.wood }); },
  drum(b, y, c = C.blue) { b.beam('prop', [0, y, 0], [0, y + .88, 0], .29, { k: 12, tint: j(b, c), caps: true }); for (const h of [.02, .3, .58, .86]) b.beam('prop', [0, y + h - .012, 0], [0, y + h + .012, 0], .302, { k: 12, tint: j(b, c) }); },
  bucket(b, y) { b.beam('prop', [0, y, 0], [0, y + .32, 0], .15, { k: 9, tint: b.r() > .5 ? C.rubber : C.white }); b.beam('prop', [0, y + .26, 0], [0, y + .27, 0], .145, { k: 9, tint: C.cement, caps: true }); },
  cone(b, y) { b.box('prop', -.19, y, -.19, .19, y + .035, .19, { small: true, tint: C.rubber }); for (let i = 0; i < 4; i++) b.beam('prop', [0, y + .035 + i * .16, 0], [0, y + .195 + i * .16, 0], .13 - i * .03, { k: 9, tint: i % 2 ? C.white : C.orange }); },
  ladder(b, y, h = 3) { for (const x of [-.2, .2]) b.beam('prop', [x, y, .7], [x, y + h, 0], .02, { rect: [.03, .06], tint: C.galv }); for (let i = 1; i < h / .3; i++) { const t = i * .3 / h; b.beam('prop', [-.2, y + t * h, .7 * (1 - t)], [.2, y + t * h, .7 * (1 - t)], .014, { k: 4, tint: C.galv }); } },
  barrow(b, y) { b.panel('prop', [-.28, y + .32, -.45], [.56, 0, 0], [0, .06, .8], [0, 0, 1, 1], { tint: C.green }); for (const s of [-1, 1]) { b.panel('prop', [s * .28, y + .32, -.45], [s * .1, .26, -.1], [0, .06, .85], [0, 0, 1, 1], { tint: C.green }); b.beam('prop', [s * .24, y + .3, -.7], [s * .28, y + .55, .95], .018, { k: 5, tint: C.dark }); b.beam('prop', [s * .24, y, .35], [s * .24, y + .33, .3], .016, { k: 4, tint: C.dark }); } b.beam('prop', [-.05, y + .19, -.72], [.05, y + .19, -.72], .19, { k: 11, tint: C.rubber, caps: true }); b.blob('prop', [0, y + .45, -.05], .26, .16, .36, { tint: C.cement }); },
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
  // pessoa. pose: 0 parada, 1 braços para cima, 2 filmando, 3 agachada, 4 encostada
  // gente: 0 em pé, 1 braços erguidos, 2 filmando, 3 sentado, 4 mãos na cintura, 5 aplaudindo. Volumes lisos, roupa folgada; balanço no shader (material gente).
  person(b, y, pose = 0, o = {}) {
    const r = b.r, pk = (a) => a[r() * a.length | 0], v = (c, k) => c.map((x) => Math.min(255, x * k)), work = o.vest || r() > .42, s = .95 + r() * .1, ph = r(), pr = [0, y + 1, 0], sit = pose === 3;
    const skin = pk([[196, 146, 116], [160, 112, 82], [118, 78, 56], [92, 60, 44], [206, 160, 130]]), hair = pk([[30, 24, 22], [48, 34, 26], [70, 52, 38], [96, 92, 90]]);
    const vest = o.vest || (work ? pk([[232, 104, 22], [206, 214, 40]]) : pk([[210, 208, 200], [52, 60, 74], [126, 40, 36], [58, 88, 74], [40, 42, 46], [120, 136, 156]])), leg = o.leg || pk([[44, 54, 78], [92, 84, 70], [58, 58, 60], [70, 82, 104]]), arm = o.arm || (work ? pk([[70, 86, 112], [96, 94, 88], [58, 62, 72]]) : vest), hat = o.hat || pk([[232, 232, 226], [230, 176, 26], [38, 92, 168], [206, 52, 34]]);
    const T = (pts, seg = 8) => b.tube('gente', pts.map(([p, a, c, t, w]) => ({ p: [p[0] * s, y + p[1] * s, p[2] * s], r: [a * s, c * s], t, w: w ?? Math.min(.78, Math.max(0, p[1] - .2) / 1.3) })), { seg, probe: pr, phase: ph });
    const dy = sit ? -.42 : 0, sx = sit ? 0 : (r() - .5) * .05, fw = r() > .5 ? 1 : -1;
    // pernas e botas
    for (const x of [-1, 1]) {
      const open = sit ? 0 : .02 + r() * .05, z0 = sit ? -.44 : x * fw * (.03 + r() * .05), ax = x * (.1 + open), hipP = [x * .085 + sx, .9 + dy, 0], kn = sit ? [x * .13, .5, -.42] : [x * (.1 + open * .6) + sx * .5, .49, z0 * .5 - .025], an = [ax, .1, z0];
      const mid = (a, c, k, e = 0) => [a[0] + (c[0] - a[0]) * k, a[1] + (c[1] - a[1]) * k, a[2] + (c[2] - a[2]) * k + e], boot = [44, 36, 30], L2 = v(leg, .86);
      T([[[hipP[0], hipP[1] + .05, 0], .088, .1, leg], [mid(hipP, kn, .25), .09, .1, leg], [mid(hipP, kn, .6), .075, .082, leg], [mid(hipP, kn, .9), .064, .068, L2], [kn, .062, .066, leg], [mid(kn, an, .12), .06, .064, L2], [mid(kn, an, .4, .012), .063, .067, leg], [mid(kn, an, .75, .006), .058, .06, leg], [mid(kn, an, .92), .062, .066, L2], [mid(kn, an, 1.02), .064, .07, v(leg, .7)], [mid(kn, an, 1.03), .02, .02, boot]], 9);
      const t = x * .1; T([[[ax - t * -.06, .062, z0 + .085], .012, .02, boot], [[ax, .058, z0 + .075], .034, .045, boot], [[ax, .062, z0 + .02], .042, .06, boot], [[ax + t * .1, .052, z0 - .06], .046, .05, boot], [[ax + t * .2, .042, z0 - .13], .046, .038, boot], [[ax + t * .3, .034, z0 - .175], .034, .026, boot], [[ax + t * .32, .032, z0 - .19], .008, .008, boot]], 8);
    }
    // tronco: barra do casaco, cintura, peito, ombros; faixas refletivas no colete
    const g = [222, 224, 214], Y = (h) => h + dy, lz = pose === 2 ? .02 : 0, w = [[.86, .15, .108, leg], [.93, .168, .118, leg], [.94, .176, .126, v(vest, .7)], [1.0, .17, .122, vest], [1.07, .16, .116, vest]];
    if (work) w.push([1.09, .161, .117, vest], [1.092, .164, .12, g], [1.14, .167, .123, g], [1.142, .164, .12, vest], [1.22, .172, .126, vest], [1.222, .176, .13, g], [1.27, .18, .131, g], [1.272, .177, .128, vest]); else w.push([1.16, .163, .119, vest], [1.26, .175, .126, vest]);
    w.push([1.34, .182, .124, vest], [1.4, .172, .108, vest], [1.445, .135, .088, vest], [1.475, .085, .07, v(vest, .8)], [1.48, .06, .062, v(arm, .8)], [1.49, .05, .054, skin]);
    T(w.map(([h, a, c, t]) => [[sx * (1.5 - h), Y(h), lz * (h - .9)], a, c, t]), 13);
    // pescoço, cabeça, nariz, orelhas, cabelo, óculos
    const H = [0, Y(0), -.012 + lz]; const hp = (x, h, z) => [H[0] + x, H[1] + h, H[2] + z];
    T([[hp(0, 1.45, .02), .052, .056, skin], [hp(0, 1.53, .012), .05, .054, skin], [hp(0, 1.56, .004), .05, .06, skin]], 8);
    T([[hp(0, 1.52, -.05), .012, .012, skin], [hp(0, 1.528, -.045), .034, .032, skin], [hp(0, 1.555, -.022), .054, .066, skin], [hp(0, 1.6, -.008), .067, .086, skin], [hp(0, 1.65, 0), .073, .094, skin], [hp(0, 1.7, .004), .074, .096, work ? skin : hair], [hp(0, 1.745, .01), .06, .08, hair], [hp(0, 1.772, .012), .03, .04, hair], [hp(0, 1.777, .012), .004, .004, hair]], 11);
    T([[hp(0, 1.655, -.09), .006, .006, skin], [hp(0, 1.63, -.1), .011, .012, skin], [hp(0, 1.605, -.108), .016, .014, skin], [hp(0, 1.595, -.096), .008, .008, skin]], 6);
    for (const x of [-1, 1]) T([[hp(x * .073, 1.6, .008), .006, .008, skin], [hp(x * .079, 1.63, .012), .01, .019, skin], [hp(x * .078, 1.66, .014), .006, .012, skin]], 6);
    T([[hp(0, 1.585, .035), .06, .06, hair], [hp(0, 1.65, .024), .071, .08, hair], [hp(0, 1.71, .018), .071, .085, hair]], 9);
    if (r() > .35 || o.vest) T([[hp(-.07, 1.662, -.045), .012, .008, C.black], [hp(-.05, 1.658, -.082), .017, .008, C.black], [hp(0, 1.662, -.098), .012, .006, C.black], [hp(.05, 1.658, -.082), .017, .008, C.black], [hp(.07, 1.662, -.045), .012, .008, C.black]], 6);
    if (r() > .6) T([[hp(0, 1.525, -.054), .02, .012, hair], [hp(0, 1.545, -.052), .045, .036, hair], [hp(0, 1.575, -.05), .052, .046, hair]], 9);
    if (o.phones) { T([[hp(0, 1.6, .012), .09, .1, hat], [hp(0, 1.66, .012), .1, .118, hat], [hp(0, 1.72, .012), .098, .12, hat], [hp(0, 1.775, .014), .075, .095, hat], [hp(0, 1.81, .014), .03, .04, hat], [hp(0, 1.814, .014), .004, .004, hat]], 12); }
    else if (work) { T([[hp(0, 1.685, 0), .096, .116, v(hat, .75)], [hp(0, 1.692, 0), .101, .124, hat], [hp(0, 1.73, .004), .098, .12, hat], [hp(0, 1.775, .006), .08, .1, hat], [hp(0, 1.805, .008), .048, .062, hat], [hp(0, 1.815, .008), .006, .006, hat]], 13); T([[hp(-.07, 1.69, -.1), .006, .02, hat], [hp(0, 1.688, -.142), .007, .034, hat], [hp(.07, 1.69, -.1), .006, .02, hat]], 6); }
    else if (r() > .45) { T([[hp(0, 1.695, .002), .08, .102, hat], [hp(0, 1.74, .006), .077, .098, hat], [hp(0, 1.78, .008), .05, .064, hat], [hp(0, 1.79, .008), .005, .005, hat]], 11); T([[hp(-.055, 1.698, -.09), .005, .024, hat], [hp(0, 1.7, -.13), .006, .046, hat], [hp(.055, 1.698, -.09), .005, .024, hat]], 6); }
    // braços: ombro, cotovelo, punho, mão
    for (const x of [-1, 1]) {
      const S = [x * .172 + sx * .1, Y(1.395), 0]; let E, K, up = 0;
      if (pose === 1) { E = [x * .3, Y(1.6), -.06]; K = [x * (.2 + r() * .12), Y(1.86), -.1]; up = 1; } else if (pose === 2) { E = [x * .23, Y(1.2), -.2]; K = [x * .05, Y(1.56), -.3]; } else if (sit) { E = [x * .23, Y(1.15), -.1]; K = [x * .13, Y(1.02), -.32]; }
      else if (pose === 4) { E = [x * .335, Y(1.17), .07]; K = [x * .185, Y(1.0), -.05]; } else if (pose === 5) { E = [x * .24, Y(1.17), -.12]; K = [x * .035, Y(1.36), -.3]; up = .5; } else { E = [x * (.225 + r() * .02), Y(1.12), .02 - r() * .02]; K = [x * (.225 + r() * .03), Y(.87), -.06 - r() * .08]; }
      const M = (a, c, k) => a.map((q, j) => q + (c[j] - q) * k), sl = work || r() > .6 ? arm : skin, sh = arm, W = (k) => .78 + up * k, d = Math.hypot(K[0] - E[0], K[1] - E[1], K[2] - E[2]), F = (k) => K.map((q, j) => q + (q - E[j]) / d * k);
      T([[M(S, E, -.12), .03, .03, sh, W(0)], [M(S, E, -.02), .056, .06, sh, W(0)], [M(S, E, .2), .059, .062, sh, W(.1)], [M(S, E, .5), .052, .055, sh, W(.25)], [M(S, E, .52), .046, .05, sl, W(.25)], [M(S, E, .85), .043, .046, sl, W(.45)], [E, .042, .044, sl, W(.5)], [M(E, K, .2), .042, .044, sl, W(.6)], [M(E, K, .6), .036, .038, sl, W(.8)], [M(E, K, .93), .03, .032, sl, W(1)], [M(E, K, .95), .024, .026, skin, W(1)], [K, .023, .025, skin, W(1)], [F(.04), .03, .024, skin, W(1)], [F(.09), .034, .02, skin, W(1.05)], [F(.13), .028, .017, skin, W(1.1)], [F(.165), .016, .012, skin, W(1.1)], [F(.172), .003, .003, skin, W(1.1)]], 8);
    }
    if (pose === 2) b.box('prop', -.04 * s, y + (1.6 + dy) * s, -.385 * s, .04 * s, y + (1.76 + dy) * s, -.375 * s, { small: true, tint: C.black });
  },
};
