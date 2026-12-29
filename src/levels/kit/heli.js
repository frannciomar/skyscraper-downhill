// Helicóptero da largada, só a parte de fora (casca, portas corridas, esqui de trás, motor, cauda). O interior é assets/models/cabin.bin,
// feito em assets/models/_src/cabin.py e montado por src/rider/cabin.js. a (direita) é o comprimento (nariz à esquerda), b é a largura.
import { Builder, Frame } from './builder.js';

export const HELI = { pos: { x: 0, y: 614.6, z: -3 }, heading: 0, landS: 15, doorDist: 1.9, landSpeed: 9, rotor: { x: -.1, y: 2.98, z: -.3 } };
const OUT = [206, 74, 26], DK = [50, 52, 54];

export function buildHeli() {
  const { x, y, z } = HELI.pos, b = new Builder({ tubes: null, bounds: [x - 6, y - 2, z - 5, x + 5, y + 5, z + 5], seed: 5, vox: 0.25 });
  b.group = 'heli'; b.cell = 1000; b.f = new Frame(0, x, z);
  const F = -HELI.doorDist, B = 1.3, MID = (F + B) / 2, HW = (B - F) / 2, A0 = -2.05, A1 = 2.25, D0 = -1.2, D1 = 1.2, DH = 2.04; // vão da casca; a moldura de 1,12 m vem do interior
  // seção arredondada: ângulo por comprimento, da soleira ao teto
  const sec = [[HW, 0], [HW + .02, .5], [HW + .03, 1], [HW + .01, 1.45], [HW - .02, 1.75], [HW - .05, DH]], top = [];
  for (let k = 0; k <= 9; k++) { const t = k / 9 * Math.PI / 2; top.push([HW - .05 - .55 * (1 - Math.cos(t)), DH + .33 * Math.sin(t)]); } top.push([0, DH + .35]);
  const half = [...sec, ...top.slice(1)], roof = [...top.slice(0, -1).map(([w, h]) => [-w, h]), ...[...top].reverse()], full = [...half.slice(0, -1).map(([w, h]) => [-w, h]), ...[...half].reverse()];
  const shell = (prof, a0, a1, mat, tint, inside, o = {}) => { const n = Math.max(1, Math.ceil((a1 - a0) / .3)), rows = []; for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, g = o.g ? o.g(a) : [1, 0, 1, 0]; let d = 0; rows.push(prof.map(([w, h], j) => { if (j) d += Math.hypot(w - prof[j - 1][0], h - prof[j - 1][1]); const k = inside ? 1 : 1.035, H = inside ? h : h + (h > 1 ? .06 : 0); return { p: [x + a, y + g[3] + H * g[2], z + MID + w * k * g[0] + g[1]], uv: [a / 1.2, d / 1.2], tint: o.t?.(a, h) }; })); } b.strip(mat, rows, { tint, flip: inside }); };
  // casca: teto inteiro; laterais só fora do vão das portas
  b.fill(A0, y - .3, F, A1, y, B); b.box('skin', A0, y - .43, F + .25, A1, y - .12, B - .25, { faces: 'bk', tint: OUT, tess: .8, solid: false });
  shell(roof, A0, A1, 'skin', OUT, false);
  for (const s of [-1, 1]) for (const [p, q] of [[A0, D0], [D1, A1]]) { const side = (s > 0 ? [...sec].reverse() : sec).map(([w, h]) => [w * s, h]); shell(side, p, q, 'skin', OUT, false); }
  b.fill(A0, y + DH + .2, F, A1, y + DH + .55, B); for (const [p, q] of [[A0, D0], [D1, A1]]) { b.fill(p, y, F - .1, q, y + DH, F + .15); b.fill(p, y, B - .15, q, y + DH, B + .1); }
  for (const s of [-1, 1]) {
    b.beam('prop', [A0, y + DH + .02, MID + s * (HW + .1)], [A1 + 1.4, y + DH + .02, MID + s * (HW + .1)], .022, { k: 6, tint: DK });
    // porta corrida recuada para trás, por fora, com janela
    const dz = MID + s * (HW + .15), da = D1 + .06, L = 1.75; for (const [p, r0, q0, r1] of [[0, .05, L, .8], [0, 1.6, L, 1.9], [0, .8, .22, 1.6], [L - .22, .8, L, 1.6]]) b.box('skin', da + p, y + r0, dz - .025, da + q0, y + r1, dz + .025, { small: true, tint: OUT }); b.box('glass', da + .22, y + .8, dz - .006, da + L - .22, y + 1.6, dz + .006, { small: true, tint: [60, 70, 78], faces: 'fk', solid: false });
    if (s < 0) continue; // o esqui e o estribo da frente estão no interior
    // esqui: tubo longo com ponta curvada, travessas arqueadas e estribo
    const kz = MID + s * (HW + 1.27), ky = y - .56; b.tube('prop', [[-3.25, .42], [-3.15, .22], [-2.95, .07], [-2.65, 0], [-1.6, 0], [-.6, 0], [.4, 0], [1.4, 0], [2.4, 0], [2.42, 0]].map(([a, h], i) => ({ p: [a, ky + h, kz], r: i === 0 || i === 9 ? [.004, .004] : [.058, .058], t: [112, 116, 118] })), { seg: 12 });
    for (const a of [-1.62, 1.72]) b.tube('prop', [0, .2, .4, .6, .8, 1].map((t) => ({ p: [a, y - .3 - .26 * t * t, MID + s * (HW - .55 + 1.82 * t)], r: [.042, .042], t: [104, 108, 110] })), { seg: 10 });
    b.box('prop', D0 + .1, y - .36, MID + s * (HW + .34) - .1, D1 - .1, y - .33, MID + s * (HW + .34) + .1, { small: true, tint: [74, 76, 78] }); for (const a of [D0 + .16, .1, D1 - .16]) b.beam('prop', [a, y - .345, MID + s * (HW + .3)], [a, y - .3, MID + s * (HW - .3)], .018, { k: 6, tint: DK });
    for (let a = D0 + .16; a < D1 - .15; a += .11) b.box('prop', a, y - .33, MID + s * (HW + .34) - .085, a + .04, y - .326, MID + s * (HW + .34) + .085, { small: true, faces: 't', solid: false, tint: [30, 30, 30] });
  }
  const nose = (a) => { const t = Math.max(0, Math.min(1, (A0 - a) / 2.1)), c = Math.sqrt(Math.max(.02, 1 - t * t)); return [.35 + .65 * c, 0, .3 + .7 * c, .12 * t]; };
  // nariz: chapa embaixo e em cima, vidro na faixa das janelas (vê-se o céu de dentro da cabine)
  { const n = full.length, pick = (a, b) => full.slice(a, b), o = { g: nose }, A = A0 - 2.05, W = A0 - .3, GL = [60, 74, 84];
    shell(full, W, A0, 'skin', OUT, false, o); shell(pick(5, n - 5), A, W, 'skin', OUT, false, o);
    for (const [p, q] of [[0, 3], [n - 3, n]]) shell(pick(p, q), A, W, 'skin', OUT, false, o); for (const [p, q] of [[2, 6], [n - 6, n - 2]]) shell(pick(p, q), A, W, 'glass', GL, false, o); }
  // por fora: carenagem dos motores, mastro, cone e cauda com deriva
  b.f = new Frame(0, x, z); const R = HELI.rotor, T = (pts, tint, seg = 14) => b.tube('skin', pts.map(([a, h, q, r0, r1]) => ({ p: [a, y + h, MID + q], r: [r0, r1], t: tint })), { seg, probe: [0, y + 4.5, MID] });
  T([[-1.3, 2.54, 0, .02, .02], [-1.2, 2.56, 0, .5, .14], [-.7, 2.62, 0, .72, .24], [.6, 2.62, 0, .75, .26], [1.6, 2.54, 0, .6, .22], [2.3, 2.42, 0, .3, .12]], OUT); for (const s of [-1, 1]) T([[1.2, 2.62, s * .55, .13, .13], [1.9, 2.68, s * .62, .12, .12], [1.92, 2.68, s * .62, .09, .09]], DK, 10);
  b.beam('prop', [R.x, y + 2.6, R.z], [R.x, y + R.y + .1, R.z], .07, { k: 10, tint: DK }); b.tube('prop', [[0, .02], [.03, .3], [.1, .3], [.14, .05]].map(([h, r]) => ({ p: [R.x, y + R.y - .04 + h, R.z], r: [r, r], t: DK })), { seg: 12 });
  T([[A1 + .04, 1.15, 0, HW * .98, 1.12], [A1 + .5, 1.3, 0, HW * .82, .92], [A1 + 1.3, 1.55, 0, .8, .62], [A1 + 2.2, 1.75, 0, .42, .4], [A1 + 4.5, 1.9, 0, .28, .27], [A1 + 7, 2.05, 0, .19, .19], [A1 + 7.1, 2.05, 0, .02, .02]], OUT, 18);
  b.box('skin', A1 + 5.6, y + 1.95, MID - 1.1, A1 + 6.1, y + 1.99, MID + 1.1, { small: true, tint: OUT }); for (const [p, q] of [[[A1 + 6.4, y + 2.1, MID], [A1 + 7.5, y + 3.7, MID]]]) b.beam('skin', p, q, 0, { rect: [.75, .1], tint: OUT });
  b.finish(); return b;
}
