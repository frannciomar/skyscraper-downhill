// Helicóptero da largada: utilitário com as duas portas laterais corridas abertas. A bike sai de lado, pela porta à frente;
// a (direita) é o comprimento da fuselagem (nariz à esquerda), b é a largura.
import { Builder, Frame } from './builder.js';
import { P, C, place } from './props.js';
import { SIGN } from './tex.js';

export const HELI = { pos: { x: 0, y: 614.6, z: -3 }, heading: 0, landS: 15, doorDist: 1.9, landSpeed: 9, rotor: { x: -.1, y: 2.98, z: -.3 } };
const IN = [186, 190, 184], RIB = [150, 155, 150], OUT = [206, 74, 26], DK = [50, 52, 54], BLK = [28, 29, 31], QUILT = [122, 128, 122];

export function buildHeli() {
  const { x, y, z } = HELI.pos, b = new Builder({ tubes: null, bounds: [x - 6, y - 2, z - 5, x + 5, y + 5, z + 5], seed: 5, vox: 0.25 });
  b.group = 'heli'; b.cell = 1000; b.f = new Frame(0, x, z);
  const F = -HELI.doorDist, B = 1.3, MID = (F + B) / 2, HW = (B - F) / 2, A0 = -2.05, A1 = 2.25, D0 = -1.32, D1 = 1.5, DH = 2.04; // porta: de D0 a D1, altura DH
  // seção arredondada: ângulo por comprimento, da soleira ao teto
  const sec = [[HW, 0], [HW + .02, .5], [HW + .03, 1], [HW + .01, 1.45], [HW - .02, 1.75], [HW - .05, DH]], top = [];
  for (let k = 0; k <= 9; k++) { const t = k / 9 * Math.PI / 2; top.push([HW - .05 - .55 * (1 - Math.cos(t)), DH + .33 * Math.sin(t)]); } top.push([0, DH + .35]);
  const half = [...sec, ...top.slice(1)], roof = [...top.slice(0, -1).map(([w, h]) => [-w, h]), ...[...top].reverse()], full = [...half.slice(0, -1).map(([w, h]) => [-w, h]), ...[...half].reverse()];
  const shell = (prof, a0, a1, mat, tint, inside, o = {}) => { const n = Math.max(1, Math.ceil((a1 - a0) / .3)), rows = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, g = o.g ? o.g(a) : [1, 0, 1, 0]; let d = 0; rows.push(prof.map(([w, h], j) => { if (j) d += Math.hypot(w - prof[j - 1][0], h - prof[j - 1][1]); const k = inside ? 1 : 1.035, H = inside ? h : h + (h > 1 ? .06 : 0); return { p: [x + a, y + g[3] + H * g[2], z + MID + w * k * g[0] + g[1]], uv: [a / 1.2, d / 1.2], tint: o.t?.(a, h) }; })); } b.strip(mat, rows, { tint, flip: inside }); };
  // piso: chapa clara, trilhos de carga, soleira com faixa amarela e preta
  b.box('skin', A0, y - .12, F, A1, y, B, { faces: 'tbfk', tint: [196, 198, 194], tess: .4 });
  b.box('skin', A0, y - .42, F + .25, A1, y - .12, B - .25, { faces: 'bfk', tint: OUT, tess: .8 });
  for (const [p, q] of [[A0, D0], [D1, A1]]) for (const [e, w] of [[F - .07, F + .02], [B - .02, B + .07]]) b.box('skin', p - .03, y - .12, e, q + .03, y + .02, w, { tint: IN, solid: false });
  for (const q of [-1.42, -.72, .12, .82]) b.box('prop', A0, y, q - .035, A1, y + .012, q + .035, { small: false, solid: false, tint: C.galv, tess: .5 });
  for (const q of [F, B - .09]) { b.box('prop', D0, y, q, D1, y + .016, q + .09, { solid: false, tint: C.yellow, tess: .4 }); for (let a = D0 + .05; a < D1 - .1; a += .24) b.panel('prop', [a, y + .018, q + .09], [.1, 0, 0], [.08, 0, -.09], [0, 0, 1, 1], { tint: BLK }); }
  for (const q of [F - .015, B + .015]) b.beam('prop', [A0, y - .05, q], [A1, y - .05, q], .03, { k: 8, tint: BLK });
  // casca: teto inteiro; laterais só fora do vão das portas
  shell(roof, A0, A1, 'skin', IN, true); shell(roof, A0, A1, 'skin', OUT, false);
  for (const s of [-1, 1]) for (const [p, q] of [[A0, D0], [D1, A1]]) { const side = (s > 0 ? [...sec].reverse() : sec).map(([w, h]) => [w * s, h]); shell(side, p, q, 'skin', IN, true); shell(side, p, q, 'skin', OUT, false); }
  b.fill(A0, y + DH + .2, F, A1, y + DH + .55, B); for (const [p, q] of [[A0, D0], [D1, A1]]) { b.fill(p, y, F - .1, q, y + DH, F + .15); b.fill(p, y, B - .15, q, y + DH, B + .1); }
  // batentes com cantos arredondados, borracha e trilho da porta corrida
  const at = (s, w, h) => [MID + s * w, y + h];
  for (const s of [-1, 1]) {
    for (const [a, e] of [[D0, 1], [D1, -1]]) {
      const pts = sec.filter(([, h]) => h < DH - .25).map(([w, h]) => { const q = at(s, w - .02, h); return { p: [a, q[1], q[0]], r: [.05, .06], t: IN }; });
      for (let k = 0; k <= 5; k++) { const t = k / 5 * Math.PI / 2, q = at(s, HW - .06, DH - .2 + .17 * Math.sin(t)); pts.push({ p: [a + e * .17 * (1 - Math.cos(t)), q[1], q[0]], r: [.05, .06], t: IN }); }
      b.tube('prop', pts, { seg: 10 }); b.tube('prop', pts.map((q) => ({ p: [q.p[0] + e * .045, q.p[1] - .02, q.p[2]], r: [.014, .014], t: BLK })), { seg: 6 });
    }
    const q = at(s, HW - .05, DH - .03); b.beam('prop', [D0 + .1, q[1], q[0]], [D1 - .1, q[1], q[0]], .055, { k: 12, tint: IN }); b.beam('prop', [D0 + .15, q[1] - .055, q[0]], [D1 - .15, q[1] - .055, q[0]], .014, { k: 6, tint: BLK });
    b.beam('prop', [A0, y + DH + .02, MID + s * (HW + .1)], [A1 + 1.4, y + DH + .02, MID + s * (HW + .1)], .022, { k: 6, tint: DK });
    // barra de apoio dentro do vão e alça amarela no batente
    b.tube('prop', [[D1 + .1, .75, .1], [D1 + .1, .78, .17], [D1 + .1, 1.0, .19], [D1 + .1, 1.35, .19], [D1 + .1, 1.57, .17], [D1 + .1, 1.6, .1]].map(([a, h, d]) => ({ p: [a, y + h, MID + s * (HW - d)], r: [.016, .016], t: C.yellow })), { seg: 8 });
    // porta corrida recuada para trás, por fora, com janela
    const dz = MID + s * (HW + .15), da = D1 + .06, L = 1.75; for (const [p, r0, q0, r1] of [[0, .05, L, .8], [0, 1.6, L, 1.9], [0, .8, .22, 1.6], [L - .22, .8, L, 1.6]]) b.box('skin', da + p, y + r0, dz - .025, da + q0, y + r1, dz + .025, { small: true, tint: OUT }); b.box('glass', da + .22, y + .8, dz - .006, da + L - .22, y + 1.6, dz + .006, { small: true, tint: [60, 70, 78], faces: 'fk', solid: false });
    // esqui: tubo longo com ponta curvada, travessas arqueadas e estribo
    const kz = MID + s * (HW + 1.27), ky = y - .56; b.tube('prop', [[-3.25, .42], [-3.15, .22], [-2.95, .07], [-2.65, 0], [-1.6, 0], [-.6, 0], [.4, 0], [1.4, 0], [2.4, 0], [2.42, 0]].map(([a, h], i) => ({ p: [a, ky + h, kz], r: i === 0 || i === 9 ? [.004, .004] : [.058, .058], t: [112, 116, 118] })), { seg: 12 });
    for (const a of [-1.62, 1.72]) b.tube('prop', [0, .2, .4, .6, .8, 1].map((t) => ({ p: [a, y - .3 - .26 * t * t, MID + s * (HW - .55 + 1.82 * t)], r: [.042, .042], t: [104, 108, 110] })), { seg: 10 });
    b.box('prop', D0 + .1, y - .36, MID + s * (HW + .34) - .1, D1 - .1, y - .33, MID + s * (HW + .34) + .1, { small: true, tint: [74, 76, 78] }); for (const a of [D0 + .16, .1, D1 - .16]) b.beam('prop', [a, y - .345, MID + s * (HW + .3)], [a, y - .3, MID + s * (HW - .3)], .018, { k: 6, tint: DK });
    for (let a = D0 + .16; a < D1 - .15; a += .11) b.box('prop', a, y - .33, MID + s * (HW + .34) - .085, a + .04, y - .326, MID + s * (HW + .34) + .085, { small: true, faces: 't', solid: false, tint: [30, 30, 30] });
  }
  // cavernas arqueadas no teto, manta acolchoada entre elas, console central, chicotes e alças
  for (const a of [-1.98, D0, -.38, .56, D1, 2.18]) b.tube('skin', roof.map(([w, h]) => ({ p: [a, y + h - .025, MID + w * .985], r: [.035, .03], t: RIB })), { seg: 6 });
  for (const [p, q] of [[-1.9, D0 - .08], [D0 + .08, -.46], [-.3, .48], [.64, D1 - .08], [D1 + .08, 2.1]]) b.strip('duct', roof.map(([w, h], i) => [0, .2, .4, .6, .8, 1].map((t) => ({ p: [x + q - (q - p) * t, y + h - .02 - .022 * Math.sin(t * 3.1416) - .008 * Math.sin(i * 2.1), z + MID + w * .975], uv: [t * (q - p) / .9, i / 9] }))), { tint: QUILT, flip: true });
  b.box('prop', D0, y + DH + .2, MID - .17, D1, y + DH + .3, MID + .17, { small: true, tint: [96, 100, 100] });
  for (const [q, r, t] of [[-.26, .016, BLK], [-.3, .01, C.orange], [.25, .02, BLK], [.29, .01, C.galv]]) b.tube('prop', [-1.9, -1.2, -.4, .5, 1.4, 2.1].map((a, i) => ({ p: [a, y + DH + .27 - (i % 2) * .012, MID + q], r: [r, r], t })), { seg: 6 });
  for (const a of [-.85, .1, 1.05]) b.tube('tarp', [[-.06, 0], [-.075, -.1], [-.055, -.2], [0, -.23], [.055, -.2], [.075, -.1], [.06, 0]].map(([d, h]) => ({ p: [a + d, y + DH + .27 + h, F + .42], r: [.02, .005], t: [170, 42, 30] })), { seg: 6 });
  b.box('glow', .5, y + DH + .185, MID - .09, .72, y + DH + .2, MID + .09, { small: true, tint: [150, 150, 140] }); b.light(.6, y + DH - .1, MID, [1, .95, .85], .22); b.box('glow', D1 - .3, y + DH - .13, F + .13, D1 - .22, y + DH - .08, F + .16, { small: true, tint: [60, 200, 80] });
  // antepara traseira: manta, lona com a marca, bancos dobráveis, extintor e primeiros socorros
  b.box('skin', A1 - .02, y - .05, F - .08, A1 + .02, y + DH + .3, B + .08, { tint: IN, tess: .4 }); b.panel('duct', [A1 - .04, y + 1.02, F + .25], [0, 0, 2.7], [0, .95, 0], [0, 0, 2.7, .95], { tint: QUILT, nu: 9, nv: 3, probe: [A1 - .3, y + 1.4, MID] });
  b.panel('sign', [A1 - .07, y + 1.2, F + .52], [0, 0, 2.2], [0, .55, 0], SIGN.logoOrange, { nu: 4, probe: [A1 - .3, y + 1.4, MID] });
  for (const q of [F + .35, F + 1.05, F + 1.75, F + 2.45]) { b.box('tarp', A1 - .5, y + .45, q - .23, A1 - .08, y + .49, q + .23, { small: true, tint: [150, 36, 28] }); b.beam('prop', [A1 - .5, y + .47, q - .24], [A1 - .5, y + .47, q + .24], .018, { k: 8, tint: C.galv }); b.panel('tarp', [A1 - .07, y + .5, q - .24], [0, 0, .48], [0, .5, 0], [0, 0, .3, .3], { tint: [150, 36, 28], probe: [A1 - .3, y + 1, q] }); for (const e of [-.23, .23]) b.beam('prop', [A1 - .5, y + .48, q + e], [A1 - .1, y + .02, q + e], .012, { k: 6, tint: C.galv }); }
  // antepara da cabine de pilotagem (aberta no meio), painel, para-brisa e dois pilotos sentados
  for (const s of [-1, 1]) { b.box('skin', A0 - .02, y, MID + s * HW * .62 - .5, A0 + .02, y + 1.25, MID + s * HW * .62 + .5, { tint: IN, tess: .4 }); b.beam('prop', [A0, y + 1.25, MID + s * .5], [A0, y + 1.25, MID + s * 1.5], .022, { k: 8, tint: RIB }); b.beam('prop', [A0, y, MID + s * .48], [A0, y + DH + .3, MID + s * .48], .025, { k: 8, tint: RIB }); }
  const nose = (a) => { const t = Math.max(0, Math.min(1, (A0 - a) / 2.1)), c = Math.sqrt(Math.max(.02, 1 - t * t)); return [.35 + .65 * c, 0, .3 + .7 * c, .12 * t]; };
  shell(full, A0 - 2.05, A0, 'skin', OUT, false, { g: nose, t: (a, h) => a < A0 - .35 && h > .95 && h < 2.15 ? [40, 48, 54] : OUT }); shell(full, A0 - 2.05, A0, 'skin', DK, true, { g: nose, t: (a, h) => a < A0 - .35 && h > .95 && h < 2.15 ? [120, 150, 170] : DK });
  b.box('skin', A0 - 1.9, y - .12, F + .2, A0, y, B - .2, { tint: DK }); b.box('prop', A0 - 1.55, y + .5, MID - 1, A0 - 1.35, y + 1.08, MID + 1, { small: true, tint: BLK }); for (let i = 0; i < 12; i++) b.box('glow', A0 - 1.348, y + .72 + (i % 3) * .1, MID - .85 + i * .15, A0 - 1.34, y + .78 + (i % 3) * .1, MID - .76 + i * .15, { small: true, tint: i % 4 ? [70, 150, 100] : [200, 120, 50] });
  const crew = { vest: [62, 70, 60], leg: [62, 70, 60], arm: [62, 70, 60], hat: [214, 216, 210], phones: true };
  for (const s of [-1, 1]) { b.f = new Frame(0, x, z); const q = MID + s * .68; b.box('prop', A0 - .95, y + .2, q - .25, A0 - .42, y + .37, q + .25, { small: true, tint: BLK }); b.tube('tarp', [[.38, .4], [.32, .7], [.28, 1.1], [.28, 1.3]].map(([a, h], i) => ({ p: [A0 - a, y + h, q], r: i === 3 ? [.03, .15] : [.05, .24], t: [54, 56, 58] })), { seg: 10 }); place(b, x + A0 - .62, z + q, 270); P.person(b, y - .03, 3, crew); }
  // por fora: carenagem dos motores, mastro, cone e cauda com deriva
  b.f = new Frame(0, x, z); const R = HELI.rotor, T = (pts, tint, seg = 14) => b.tube('skin', pts.map(([a, h, q, r0, r1]) => ({ p: [a, y + h, MID + q], r: [r0, r1], t: tint })), { seg, probe: [0, y + 4.5, MID] });
  T([[-1.3, 2.42, 0, .02, .02], [-1.2, 2.44, 0, .5, .14], [-.7, 2.5, 0, .72, .24], [.6, 2.5, 0, .75, .26], [1.6, 2.42, 0, .6, .22], [2.3, 2.3, 0, .3, .12]], OUT); for (const s of [-1, 1]) T([[1.2, 2.5, s * .55, .13, .13], [1.9, 2.56, s * .62, .12, .12], [1.92, 2.56, s * .62, .09, .09]], DK, 10);
  b.beam('prop', [R.x, y + 2.6, R.z], [R.x, y + R.y + .1, R.z], .07, { k: 10, tint: DK }); b.tube('prop', [[0, .02], [.03, .3], [.1, .3], [.14, .05]].map(([h, r]) => ({ p: [R.x, y + R.y - .04 + h, R.z], r: [r, r], t: DK })), { seg: 12 });
  T([[A1 + .04, 1.15, 0, HW * .98, 1.12], [A1 + .5, 1.3, 0, HW * .82, .92], [A1 + 1.3, 1.55, 0, .8, .62], [A1 + 2.2, 1.75, 0, .42, .4], [A1 + 4.5, 1.9, 0, .28, .27], [A1 + 7, 2.05, 0, .19, .19], [A1 + 7.1, 2.05, 0, .02, .02]], OUT, 18);
  b.box('skin', A1 + 5.6, y + 1.95, MID - 1.1, A1 + 6.1, y + 1.99, MID + 1.1, { small: true, tint: OUT }); for (const [p, q] of [[[A1 + 6.4, y + 2.1, MID], [A1 + 7.5, y + 3.7, MID]]]) b.beam('skin', p, q, 0, { rect: [.75, .1], tint: OUT });
  b.finish(); return b;
}
