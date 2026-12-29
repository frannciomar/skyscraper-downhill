// Helicóptero da cambalhota: utilitário pesado de barriga plana, feito para ser pedalado de cabeça para baixo. Todo procedural, sem ninguém à vista.
// Frente = -Z, Y para cima, origem NO PLANO DA BARRIGA (y = 0), no meio da parte plana. L = comprimento plano, W = largura da faixa pedalável.
import * as THREE from 'three';
import { Mesh3, SWATCH } from './news-heli-model.js';

const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, mix = (a, b, k) => a + (b - a) * k, sm = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return mix(mix(hash(i, j), hash(i + 1, j), a), mix(hash(i, j + 1), hash(i + 1, j + 1), a), b); };
const ORG = [238, 92, 18], WHT = [232, 233, 231], BLK = [20, 22, 26];

export function flipDim(L, W) {
  const h = L / 2, w = W / 2 + .04; // meia-largura da chapa da barriga
  return { L, W, h, w, side: w + .26, nose: -h - 2.5, tailEnd: h + 7.6, rotorR: 7.6, rotorY: 3.62, skidX: w + .3, skidY: -.98, tail: [.42, 3.35, h + 7.15], tailR: 1.45, span: h + 11, mid: 1.35 };
}
// casco: seção = retângulo de cantos redondos; [z, topo, base, meia largura, raio de cima, raio de baixo]
function hullOf(d) {
  const { h, side: w } = d, T = [[d.nose, .95, .95, .001, 0, 0], [-h - 2.44, 1.2, .72, .35, .2, .2], [-h - 2.2, 1.45, .5, .72, .4, .32], [-h - 1.7, 1.78, .27, 1.1, .5, .3], [-h - 1, 2.12, .09, w - .16, .52, .3], [-h - .35, 2.32, .032, w - .03, .5, .28], [-h, 2.38, .03, w, .48, .26], [h, 2.38, .03, w, .48, .26], [h + .4, 2.37, .04, w - .02, .48, .28], [h + 1.3, 2.33, .5, w - .2, .5, .34], [h + 2.3, 2.27, 1.12, w * .62, .42, .32], [h + 3.1, 2.22, 1.42, .5, .36, .3], [h + 4.4, 2.18, 1.56, .34, .3, .28], [h + 7, 2.12, 1.76, .19, .17, .17], [d.tailEnd, 2.02, 1.88, .05, .05, .05]];
  const f = (z) => { let i = 0; while (i < T.length - 2 && z > T[i + 1][0]) i++; const a = T[i], b = T[i + 1], H = b[0] - a[0], u = clamp((z - a[0]) / H), o = [];
    for (let c = 1; c < 6; c++) { const q = (b[c] - a[c]) / H, l = i ? (a[c] - T[i - 1][c]) / (a[0] - T[i - 1][0]) : q * 1.7, r = i < T.length - 2 ? (T[i + 2][c] - b[c]) / (T[i + 2][0] - b[0]) : q, t0 = l * q > 0 ? 2 * l * q / (l + q) : 0, t1 = r * q > 0 ? 2 * r * q / (r + q) : 0; o.push((2 * u ** 3 - 3 * u * u + 1) * a[c] + (u ** 3 - 2 * u * u + u) * H * t0 + (3 * u * u - 2 * u ** 3) * b[c] + (u ** 3 - u * u) * H * t1); } return o; };
  const z0 = T[0][0], z1 = d.tailEnd, zAt = (t) => t < .3 ? mix(z0, -h, (t / .3) ** 1.5) : t < .62 ? mix(-h, h, (t - .3) / .32) : mix(h, z1, (t - .62) / .38);
  const ring = (z) => { const [top, bot, wd, r1, r0] = f(z), H = Math.max(.001, top - bot), rt = Math.min(r1, H * .49, wd * .98), rb = Math.min(r0, H * .49, wd * .98);
    return (v, o) => { const s = v <= .5 ? 1 : -1, k = (v <= .5 ? v : 1 - v) * 2; let x, y; // meia volta: base, canto, lado, canto, topo
      if (k < .16) { x = (wd - rb) * k / .16; y = bot; } else if (k < .32) { const a = (k - .16) / .16 * Math.PI / 2; x = wd - rb + rb * Math.sin(a); y = bot + rb - rb * Math.cos(a); } else if (k < .66) { const u = (k - .32) / .34; x = wd + .05 * Math.min(1, wd) * Math.sin(u * Math.PI); y = mix(bot + rb, top - rt, u); } else if (k < .84) { const a = (k - .66) / .18 * Math.PI / 2; x = wd - rt + rt * Math.cos(a); y = top - rt + rt * Math.sin(a); } else { x = (wd - rt) * (1 - (k - .84) / .16); y = top + .05 * (1 - (x / wd) ** 2) * Math.min(1, H); }
      o[0] = x * s; o[1] = y; o[2] = z; return o; }; };
  return { zAt, ring };
}
const RF = [0, .87];

export function flipBody(d, near = true) {
  const m = new Mesh3(), S = SWATCH, GR = [.13, .135, .145], AL = [.55, .56, .57], MB = [.03, .031, .034], OR = [1, .3, .045], { h, w, skidX: X, skidY: Y } = d;
  m.hull(hullOf(d), RF, near ? 84 : 30, near ? 50 : 24, 0, 1);
  // esquis: viram guarda-corpo; longarina dupla, travessas arqueadas saindo da quina (nunca sobre a faixa pedalável)
  const n = Math.max(3, Math.round(d.L / 2.6)), z0 = -h + .55, z1 = h - .55, sg = near ? 12 : 6;
  for (const s of [-1, 1]) {
    m.tube([[s * X, Y + .62, -h - 1.35, .012], [s * X, Y + .5, -h - 1.32, .05], [s * X, Y + .3, -h - 1.12, .058], [s * X, Y + .12, -h - .78, .06], [s * X, Y + .02, -h - .35, .06], [s * X, Y, -h, .06], [s * X, Y, h, .06], [s * X, Y, h + .35, .05], [s * X, Y, h + .36, .01]], S.accent, [1, 1, 1], sg);
    m.tube([[s * (X - .02), Y + .5, z0 - .1, .024], [s * (X - .02), Y + .5, z1 + .1, .024]], S.dull, GR, near ? 8 : 4);
    for (let k = 0; k < n; k++) { const z = mix(z0, z1, k / (n - 1)); m.tube([[s * (w + .1), .2, z, .05], [s * (w + .17), .02, z, .05], [s * (w + .24), -.22, z, .046], [s * (X - .01), -.6, z, .043], [s * X, Y, z, .042]], S.dull, GR, near ? 10 : 5, false);
      if (near) { m.tube([[s * (w + .17), .0, z, .085], [s * (w + .185), -.05, z, .085], [s * (w + .19), -.055, z, .05]], S.metal, AL, 12); m.tube([[s * X, Y, z - .1, .074], [s * X, Y, z + .1, .074]], S.metal, AL, 12); m.tube([[s * X, Y + .07, z - .05, .012], [s * X, Y + .09, z - .05, .012]], S.metal, AL, 6); m.tube([[s * X, Y + .07, z + .05, .012], [s * X, Y + .09, z + .05, .012]], S.metal, AL, 6); } }
    // borda da chapa: cantoneira parafusada
    m.box(Math.min(s * w, s * (w + .035)), -.022, -h, Math.max(s * w, s * (w + .035)), .03, h, S.metal, [.42, .43, .44]);
    if (near) for (let z = -h + 1.2; z < h - .8; z += 2.45) { const x = s * (w - .11); // antenas-lâmina, argolas e drenos: baixos e só na beirada
      m.wing({ p: [x, 0, z], c: .2, t: .022 }, { p: [x, -.1, z + .07], c: .1, t: .014 }, [1, 0, 0], S.paint, s > 0 ? [.75, .76, .76] : MB, 8); m.tube([[x, -.001, z + .7, .045], [x, -.02, z + .7, .043], [x, -.022, z + .7, .01]], S.metal, AL, 14); m.tube([[x + s * .03, 0, z + 1.25, .012], [x + s * .03, -.035, z + 1.27, .011], [x + s * .03, -.05, z + 1.31, .009]], S.metal, AL, 6); }
    // motores, entradas de ar e escapamentos
    m.tube([[s * .62, 2.78, -1.9, .3], [s * .62, 2.78, -1.95, .33], [s * .64, 2.76, -1.2, .4], [s * .64, 2.74, .9, .41], [s * .66, 2.72, 2, .3], [s * .72, 2.76, 2.5, .22]], S.livB, [1, 1, 1], near ? 20 : 10, false); m.tube([[s * .62, 2.78, -1.8, .29], [s * .62, 2.78, -1.79, .02]], S.matte, [.01, .01, .011], 16); m.tube([[s * .72, 2.76, 2.4, .21], [s * .82, 2.82, 2.95, .2], [s * .82, 2.82, 2.95, .17], [s * .74, 2.78, 2.55, .16]], S.hot, [.32, .27, .23], 18, false); m.tube([[s * .74, 2.78, 2.56, .165], [s * .74, 2.78, 2.57, .01]], S.matte, [.006, .006, .006], 12);
    m.wing({ p: [s * .12, 1.95, d.tailEnd - 1.5], c: .85, t: .08 }, { p: [s * 1.75, 2, d.tailEnd - 1.3], c: .55, t: .05 }, [0, s, 0], S.livB, [1, 1, 1]);
  }
  // capô do mastro, cabeça do rotor, deriva
  m.tube([[0, 2.55, -2.1, .05], [0, 2.62, -1.7, .4], [0, 2.7, -.9, .56], [0, 2.7, .7, .56], [0, 2.6, 2, .4], [0, 2.45, 2.9, .1]], S.livB, [1, 1, 1], near ? 22 : 10);
  m.tube([[0, 3, 0, .24], [0, 3.3, 0, .17], [0, 3.72, 0, .11]], S.metal, [.4, .41, .42], 14); m.tube([[0, 3.5, 0, .3], [0, 3.56, 0, .42], [0, 3.68, 0, .42], [0, 3.76, 0, .2], [0, 3.8, 0, .03]], S.dull, GR, 20); m.tube([[0, 3.18, 0, .32], [0, 3.24, 0, .34], [0, 3.27, 0, .22]], S.dull, GR, 18);
  if (near) for (let k = 0; k < 4; k++) { const a = k / 4 * TAU + .4; m.tube([[Math.cos(a) * .28, 3.22, Math.sin(a) * .28, .02], [Math.cos(a) * .33, 3.58, Math.sin(a) * .33, .02]], S.metal, AL, 6); }
  m.wing({ p: [0, 1.9, d.tailEnd - 1.9], c: 1.75, t: .17 }, { p: [0, 3.75, d.tailEnd - .55], c: .85, t: .1 }, [1, 0, 0], S.livA, [1, 1, 1]); m.tube([[-.05, d.tail[1], d.tail[2], .14], [.3, d.tail[1], d.tail[2], .12], [.46, d.tail[1], d.tail[2], .07]], S.dull, GR, 12);
  return m.geometry();
}
export const flipLights = (d) => [[[-1.75, 2, d.tailEnd - 1.1], [9, .5, .3], .15, 2], [[1.75, 2, d.tailEnd - 1.1], [.3, 8, 2], .15, 2], [[0, 3.85, d.tailEnd + .1], [26, 27, 30], .34, 3], [[0, .02, d.h + .55], [24, 1.6, .8], .26, 4], [[-.55, .33, -d.h - 1.95], [34, 32, 27], .34, 5], [[.55, .33, -d.h - 1.95], [34, 32, 27], .34, 5]];

// chapa da barriga: exatamente plana em y = 0 (é o piso). u atravessa, v acompanha o comprimento (0 = nariz)
export function bellyGeometry(d) {
  const g = new THREE.PlaneGeometry(d.w * 2, d.L, 1, Math.ceil(d.L)); g.rotateX(Math.PI / 2); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setY(i, 1 - u.getY(i)); return g; // face para -Y, linha 0 da pintura no nariz
}

// ---------- pintura ----------
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const F = (w, px) => `italic ${w} ${px}px "Arial Black", "Helvetica Neue", Arial, sans-serif`;
export async function paintFlipBody(d, { size = 1024, aniso = 4 } = {}) {
  const W = size, H = size >> 1, c = mk(W, H), q = mk(W, H), g = c.getContext('2d'), g2 = q.getContext('2d'), im = g.createImageData(W, H), or = g2.createImageData(W, H), M = im.data, O = or.data, HF = hullOf(d), o = [0, 0, 0], { h } = d, tx = (d.tailEnd - d.nose) / W;
  // letreiro lateral, plano
  const DW = 2048, DH = 220, k = DW / (d.tailEnd - d.nose), dc = mk(DW, DH), dg = dc.getContext('2d', { willReadFrequently: true }), dec = [];
  for (const flip of [false, true]) { dg.clearRect(0, 0, DW, DH); const X = (z) => (flip ? d.tailEnd - z : z - d.nose) * k, put = (t, a, b, y, s, col) => { dg.font = F(900, s * k); dg.textAlign = 'center'; dg.textBaseline = 'middle'; dg.fillStyle = col; dg.fillText(t, (X(a) + X(b)) / 2, (2.4 - y) * k, Math.abs(X(b) - X(a))); }; put('SKYSCRAPER', -h + .2, h - .6, .82, .62, '#fff'); put('EXTREME DOWNHILL', -h + .4, h - .8, .36, .22, '#fff'); put('SKYSCRAPER', h + 3.2, h + 5.8, 1.88, .24, '#fff'); dec.push(dg.getImageData(0, 0, DW, DH).data); }
  const box = (z, y, z0, y0, z1, y1, r) => { const a = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2 + r, b = Math.abs(y - (y0 + y1) / 2) - (y1 - y0) / 2 + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
  const rings = []; for (let u = 0; u < W; u++) rings.push(HF.ring(HF.zAt((u + .5) / W))); const nw = Math.max(2, Math.round((d.L - 1.2) / 1.25)); let t0 = performance.now();
  const jm = Math.min(H, Math.ceil(RF[1] * H) + 2); for (let j = 0; j < jm; j++) { if (performance.now() - t0 > 40) { await new Promise((r) => setTimeout(r)); t0 = performance.now(); } const v = clamp(((j + .5) / H - RF[0]) / (RF[1] - RF[0]));
    for (let u = 0; u < W; u++) { rings[u](v, o); const [x, y, z] = o, ax = Math.abs(x), i = (j * W + u) * 4, n = noise(z * 2.6 + 7, y * 4 + x * 2), n2 = noise(z * 21, y * 24 + x * 17);
      // vidro: para-brisa, portas da cabine, janelas da cabine de carga
      let gd = Math.max(z + h + .25 - (y - 1.2) * .5, 1.12 + Math.max(0, z + h + 1.7) * .12 - y, .035 - ax); gd = Math.min(gd, box(z, y, -h - .12, 1.12, -h + .62, 2, .12)); if (ax > d.side - .12) for (let e = 1; e < nw; e++) { const a = -h + 1.05 + e * 1.25; gd = Math.min(gd, box(z, y, a - .33, 1.32, a + .33, 1.95, .16)); } gd = Math.min(gd, Math.max(z + h + 1.5, y - .72, .3 - ax, .42 - y));
      const gl = clamp(.5 - gd / tx), fr = clamp(.5 - (gd - .04) / tx), wave = 1.16 + .5 * sm(h - 1, h + 3, z) - .55 * sm(-h - .5, -h - 2.4, z), a = clamp(.5 + (wave - y) / tx), st = clamp(.5 - (Math.abs(y - wave - .075) - .035) / tx), band = clamp(.5 - (Math.abs(z - (h + 6.5)) - .22) / tx);
      let s = 9; for (let e = -h - 1; e < h + 8; e += 1.25) s = Math.min(s, Math.abs(z - e)); s = Math.min(s, Math.abs(box(z, y, -h - .25, .3, -h + .75, 2.12, .15)), Math.abs(box(z, y, -.2, .28, 1.9, 2.1, .1)), Math.abs(y - 2.15) + (ax < .4 ? 1 : 0)); const ln = clamp(1 - s / tx) * .5, rv = s > .03 && s < .06 && ((y + z) / .07 % 1 + 1) % 1 < .4 ? .1 : 0, soot = sm(1.6, 2.4, z) * (1 - sm(h + 2, h + 6, z)) * sm(1.6, 2.3, y) * (.4 + .4 * n), dirt = sm(.6, 0, y) * (.12 + .3 * n), dk = (1 - ln) * (1 - rv) * (1 - soot) * (1 - dirt) * (.93 + .06 * n + .02 * n2);
      const D = dec[x > 0 ? 1 : 0], X = x > 0 ? (d.tailEnd - z) * k : (z - d.nose) * k, Y = (2.4 - y) * k, al = ax > .1 && y > .12 && Y >= 0 && Y < DH - 1 ? D[((Y | 0) * DW + clamp(X | 0, 0, DW - 1)) * 4 + 3] / 255 : 0, shine = 96 + 26 * sm(1.1, 1.9, y) - 34 * clamp(1 + gd / .05), GL = [shine * .84, shine * .97, shine * 1.1];
      for (let e = 0; e < 3; e++) { let col = mix(WHT[e], ORG[e], a); col = mix(col, BLK[e], Math.max(st, band)); col = mix(col, z > h + 3 && y > wave ? BLK[e] : 246, al); M[i + e] = mix(mix(col * dk, 15, fr), GL[e], gl); }
      M[i + 3] = O[i + 3] = 255; O[i] = 255; O[i + 1] = mix(mix(.27 + n * .08 + soot * .4 + dirt, .6, fr), .035, gl) * 255; O[i + 2] = .86 * gl * 255; } }
  const orm = [[.26, 0], [.32, .92], [.85, 0], [.05, .1], [.5, .55], [.55, .85], [.3, 0], [.3, 0], [.34, 0], [.5, 0]]; for (let j = jm; j < H; j++) for (let u = 0; u < W; u++) { const e = Math.min(9, u * 10 / W | 0), i = (j * W + u) * 4, col = e === 6 ? ORG : e === 7 ? WHT : e === 8 ? ORG : [255, 255, 255]; O[i] = 255; O[i + 1] = orm[e][0] * 255; O[i + 2] = orm[e][1] * 255; M[i] = col[0]; M[i + 1] = col[1]; M[i + 2] = col[2]; M[i + 3] = O[i + 3] = 255; }
  g.putImageData(im, 0, 0); g2.putImageData(or, 0, 0); return [c, q].map((e, i) => { const t = new THREE.CanvasTexture(e); t.anisotropy = aniso; if (!i) t.colorSpace = THREE.SRGBColorSpace; return t; });
}

// Barriga vista de perto: chapas rebitadas, tampas com trincos, dutos, avisos, marcas de pneu e a seta de sentido. sun = direção do sol no referencial do piso (x lateral do aparelho, y altura acima da chapa, z)
export async function paintBelly(d, { size = 2048, aniso = 8, sun = null } = {}) {
  const H = size, W = size >> 2, c = mk(W, H), b = mk(W, H), g = c.getContext('2d'), e = b.getContext('2d', { willReadFrequently: true }), kx = W / (d.w * 2), kz = H / d.L, X = (x) => (x + d.w) * kx, Z = (z) => (z + d.h) * kz, L = d.L; let sd = 5; const R = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
  const both = (f) => { f(g, 0); f(e, 1); }, rect = (q, x0, z0, x1, z1) => q.rect(X(x0), Z(z0), (x1 - x0) * kx, (z1 - z0) * kz);
  g.fillStyle = '#b9bbb8'; g.fillRect(0, 0, W, H); e.fillStyle = '#808080'; e.fillRect(0, 0, W, H);
  const P = []; for (let z = -d.h; z < d.h - .1; z += L / Math.round(L / 1.25)) P.push(z); P.push(d.h); const cols = [-d.w, -.46, .46, d.w];
  // tom de cada chapa e barriga levemente abaulada entre as cavernas
  for (let i = 0; i < P.length - 1; i++) for (let j = 0; j < 3; j++) { const v = 176 + R() * 20 | 0; g.fillStyle = `rgb(${v},${v + 1},${v - 2})`; g.beginPath(); rect(g, cols[j], P[i], cols[j + 1], P[i + 1]); g.fill(); const q = e.createRadialGradient(X((cols[j] + cols[j + 1]) / 2), Z((P[i] + P[i + 1]) / 2), 4, X((cols[j] + cols[j + 1]) / 2), Z((P[i] + P[i + 1]) / 2), kz * .7); q.addColorStop(0, 'rgba(138,138,138,1)'); q.addColorStop(1, 'rgba(128,128,128,1)'); e.fillStyle = q; e.beginPath(); rect(e, cols[j] + .02, P[i] + .02, cols[j + 1] - .02, P[i + 1] - .02); e.fill(); }
  // divisas laranja apontando para onde se pedala (do rabo para o nariz = -z) e letreiro lido por quem chega
  g.fillStyle = 'rgb(232,88,18)'; for (const s of [-1, 1]) { g.beginPath(); rect(g, Math.min(s * (d.w - .3), s * (d.w - .22)), -d.h, Math.max(s * (d.w - .3), s * (d.w - .22)), d.h); g.fill(); }
  const chev = (z) => { g.beginPath(); for (const [x, y] of [[-.9, z + .55], [0, z], [.9, z + .55], [.9, z + .9], [0, z + .35], [-.9, z + .9]]) g.lineTo(X(x), Z(y)); g.closePath(); g.fill(); }; for (const z of [d.h - 1.15, d.h - 1.85, d.h - 2.55]) chev(z); chev(-d.h + .25);
  // a face é vista por baixo do aparelho: x cresce para a esquerda de quem pedala, por isso o texto vai espelhado
  const text = (t, x, z, s, wd, col, q = g, rot = 0) => { q.save(); q.translate(X(x), Z(z)); q.rotate(rot); q.scale(-kx, kz); q.scale(.01, .01); q.font = F(900, s * 100); q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillStyle = col; q.fillText(t, 0, 0, wd * 100); q.restore(); };
  text('SKYSCRAPER', 0, -d.h * .18, .62, 1.98, 'rgb(26,28,32)'); text('EXTREME DOWNHILL', 0, -d.h * .18 + .5, .22, 1.98, 'rgb(232,88,18)');
  for (const [t, x, z] of [['DRENO', .7, -d.h + 1.7], ['PONTO DE IÇAMENTO', -.72, d.h * .55], ['ATERRAMENTO', .72, d.h * .2], ['NÃO PISE', -.7, -d.h * .55], ['ACESSO COMBUSTÍVEL', .7, -d.h * .6]]) text(t, x, z, .045, .5, 'rgba(150,24,16,.9)');
  // emendas, rebites, tampas com trinco
  const seam = (x0, z0, x1, z1) => both((q, k) => { q.strokeStyle = k ? 'rgb(70,70,70)' : 'rgba(40,40,42,.75)'; q.lineWidth = k ? 2.6 : 1.8; q.beginPath(); q.moveTo(X(x0), Z(z0)); q.lineTo(X(x1), Z(z1)); q.stroke(); }), rivet = (x, z, r = .0085) => { e.fillStyle = 'rgb(188,188,188)'; e.beginPath(); e.ellipse(X(x), Z(z), r * kx, r * kz, 0, 0, TAU); e.fill(); g.fillStyle = 'rgba(60,60,62,.38)'; g.beginPath(); g.ellipse(X(x), Z(z), r * 1.35 * kx, r * 1.35 * kz, 0, 0, TAU); g.fill(); g.fillStyle = 'rgba(214,215,212,.8)'; g.beginPath(); g.ellipse(X(x), Z(z), r * .8 * kx, r * .8 * kz, 0, 0, TAU); g.fill(); };
  for (const z of P) { seam(-d.w, z, d.w, z); for (const o of [-.032, .032]) for (let x = -d.w + .03; x < d.w; x += .05) rivet(x, z + o); } for (const x of cols) { seam(x, -d.h, x, d.h); for (const o of [-.032, .032]) for (let z = -d.h; z < d.h; z += .05) rivet(x + o, z); }
  const hatch = (x, z, w, l) => { both((q, k) => { q.lineWidth = 3; q.strokeStyle = k ? 'rgb(56,56,56)' : 'rgba(28,28,30,.85)'; q.beginPath(); q.roundRect(X(x - w / 2), Z(z - l / 2), w * kx, l * kz, 9); if (!k) { q.fillStyle = 'rgba(150,152,150,.5)'; q.fill(); } q.stroke(); }); for (const sx of [-1, 1]) for (const t of [-.3, .3]) { const a = x + sx * (w / 2 - .04), y = z + t * l; both((q, k) => { q.fillStyle = k ? 'rgb(96,96,96)' : 'rgb(96,98,100)'; q.beginPath(); q.roundRect(X(a - .022), Z(y - .035), .044 * kx, .07 * kz, 3); q.fill(); }); rivet(a, y, .01); } for (let t = -l / 2 + .03; t < l / 2; t += .08) { rivet(x - w / 2 - .022, z + t, .006); rivet(x + w / 2 + .022, z + t, .006); } };
  hatch(-.78, d.h * .36, .42, .5); hatch(.74, d.h * .02, .36, .62); hatch(-.76, -d.h * .4, .4, .4); hatch(.76, -d.h * .76, .34, .34); hatch(0, d.h * .42, .56, .6);
  // tomada de ar rebaixada e grade
  both((q, k) => { q.fillStyle = k ? 'rgb(24,24,24)' : 'rgb(16,17,18)'; q.beginPath(); const x = X(-.76), z = Z(-d.h * .72); q.moveTo(x - 4, z + .2 * kz); q.quadraticCurveTo(x - 6, z, x - .09 * kx, z - .14 * kz); q.lineTo(x + .09 * kx, z - .14 * kz); q.quadraticCurveTo(x + 6, z, x + 4, z + .2 * kz); q.fill(); for (let i = 0; i < 8; i++) { q.beginPath(); q.roundRect(X(.6), Z(d.h * .62 + i * .045), .26 * kx, .02 * kz, 2); q.fill(); } });
  // óleo escorrido, poeira, riscos e marcas de pneu
  for (let i = 0; i < 46; i++) { const x = (R() * 2 - 1) * d.w, z = (R() * 2 - 1) * d.h, l = .2 + R() * 1.5, q = g.createLinearGradient(0, Z(z), 0, Z(z + l)); q.addColorStop(0, `rgba(48,40,30,${.1 + R() * .22})`); q.addColorStop(1, 'rgba(48,40,30,0)'); g.fillStyle = q; g.fillRect(X(x), Z(z), (.008 + R() * .035) * kx, l * kz); }
  for (let i = 0; i < 90; i++) { const x = (R() * 2 - 1) * d.w, z = (R() * 2 - 1) * d.h, l = R() * .5, a = (R() - .5) * .35; g.strokeStyle = R() < .5 ? `rgba(240,240,238,${.15 + R() * .3})` : `rgba(50,50,50,${.1 + R() * .25})`; g.lineWidth = .6 + R(); g.beginPath(); g.moveTo(X(x), Z(z)); g.lineTo(X(x + a), Z(z + l)); g.stroke(); }
  for (let i = 0; i < 7; i++) { const x = (R() - .5) * 1, w = (R() - .5) * .5, a = d.h - R() * L * .3, l = L * (.3 + R() * .5); g.strokeStyle = `rgba(22,22,23,${.12 + R() * .16})`; g.lineWidth = .045 * kx; g.setLineDash([5, 2.4]); g.beginPath(); g.moveTo(X(x), Z(a)); g.quadraticCurveTo(X(x + w), Z(a - l / 2), X(x + w * .6), Z(a - l)); g.stroke(); } g.setLineDash([]);
  // beirada escurecida e, com o sol na direção conhecida do pouso, a sombra dos esquis
  for (const s of [0, 1]) { const q = g.createLinearGradient(s ? W : 0, 0, s ? W - .22 * kx : .22 * kx, 0); q.addColorStop(0, 'rgba(12,12,14,.5)'); q.addColorStop(1, 'rgba(12,12,14,0)'); g.fillStyle = q; g.fillRect(0, 0, W, H); }
  if (sun && sun.y > .12) { const a = -sun.x / sun.y, f = -sun.z / sun.y, n = Math.max(3, Math.round(L / 2.6)); g.save(); g.filter = 'blur(1.6px)'; g.strokeStyle = 'rgba(14,17,24,.55)'; for (const s of [-1, 1]) { const x = s * d.skidX; for (const [y, w] of [[-d.skidY, .12], [-d.skidY - .5, .05]]) { g.lineWidth = w * kx; g.beginPath(); g.moveTo(X(x + a * y), Z(-d.h - 1 + f * y)); g.lineTo(X(x + a * y), Z(d.h + 1 + f * y)); g.stroke(); } g.lineWidth = .09 * kx; for (let k = 0; k < n; k++) { const z = mix(-d.h + .55, d.h - .55, k / (n - 1)), y = -d.skidY; g.beginPath(); g.moveTo(X(s * (d.w + .17)), Z(z)); g.quadraticCurveTo(X(s * (d.w + .28) + a * y * .4), Z(z + f * y * .4), X(x + a * y), Z(z + f * y)); g.stroke(); } } g.restore(); }
  await new Promise((r) => setTimeout(r));
  // altura -> normal; aspereza pela sujeira
  const hd = e.getImageData(0, 0, W, H).data, N = e.createImageData(W, H), q = N.data; for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const k = (j * W + i) * 4, A = hd[(j * W + Math.min(W - 1, i + 1)) * 4] - hd[(j * W + Math.max(0, i - 1)) * 4], B = hd[(Math.min(H - 1, j + 1) * W + i) * 4] - hd[(Math.max(0, j - 1) * W + i) * 4], u = -A * .011, v = B * .011, l = 1 / Math.hypot(u, v, 1); q[k] = (u * l * .5 + .5) * 255; q[k + 1] = (v * l * .5 + .5) * 255; q[k + 2] = (l * .5 + .5) * 255; q[k + 3] = 255; } e.putImageData(N, 0, 0);
  return [c, b].map((t, i) => { const x = new THREE.CanvasTexture(t); x.anisotropy = aniso; if (!i) x.colorSpace = THREE.SRGBColorSpace; return x; });
}
