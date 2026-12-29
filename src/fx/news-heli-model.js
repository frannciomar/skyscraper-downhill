// Modelo do helicóptero de reportagem (utilitário leve de 3 pás), todo procedural. Frente = -Z, Y para cima, origem no mastro, na altura do teto.
// Pintura calculada texel a texel a partir da posição 3D na fuselagem: janelas, letreiro e emendas não deformam.
// Chamadas de desenho por aparelho: corpo + bola da câmera + (rotores e luzes num shader só) = 3; de longe, 2.
import * as THREE from 'three';

export const HELI_DIM = { rotorR: 5.35, rotorY: 1.62, skidY: -1.76, ball: [0, -1.2, -2.72], tail: [.3, .78, 6.78], tailR: .93 };
const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, sm = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); }, mixv = (a, b, k) => a + (b - a) * k;

// [z, topo, base, meia largura, expoente da seção]
const FUS = [[-3.5, -.4, -.4, .001, 2], [-3.46, -.27, -.53, .17, 2], [-3.33, -.12, -.67, .34, 2.05], [-3.08, .07, -.79, .52, 2.15], [-2.7, .3, -.89, .7, 2.3], [-2.2, .53, -.97, .85, 2.45], [-1.6, .7, -1.02, .94, 2.6], [-.9, .78, -1.05, .98, 2.75], [0, .79, -1.05, .98, 2.75], [.8, .75, -1.02, .94, 2.6], [1.45, .68, -.88, .81, 2.4], [2, .6, -.62, .59, 2.2], [2.5, .55, -.33, .41, 2.1], [3.1, .52, -.09, .285, 2], [4, .49, .02, .235, 2], [5.4, .46, .11, .185, 2], [6.75, .44, .18, .14, 2], [6.95, .38, .24, .075, 2], [7, .31, .31, .001, 2]];
const COW = [[-1.18, .7, .5, .05, 2], [-1.08, .88, .5, .3, 2.2], [-.8, 1.06, .5, .45, 2.4], [-.3, 1.18, .5, .53, 2.6], [.4, 1.22, .5, .55, 2.7], [1.1, 1.19, .5, .52, 2.6], [1.75, 1.08, .45, .43, 2.3], [2.3, .93, .42, .3, 2.1], [2.8, .75, .4, .17, 2], [3.05, .6, .4, .02, 2]];
const spline = (T) => (z) => { // Hermite com tangente limitada (sem ondular entre as cavernas)
  let i = 0; while (i < T.length - 2 && z > T[i + 1][0]) i++; const a = T[i], b = T[i + 1], h = b[0] - a[0], u = clamp((z - a[0]) / h), o = [];
  for (let c = 1; c < 5; c++) { const d = (b[c] - a[c]) / h, dl = i ? (a[c] - T[i - 1][c]) / (a[0] - T[i - 1][0]) : d * 1.6, dr = i < T.length - 2 ? (T[i + 2][c] - b[c]) / (T[i + 2][0] - b[0]) : d * 1.6, t0 = dl * d > 0 ? 2 * dl * d / (dl + d) : 0, t1 = dr * d > 0 ? 2 * dr * d / (dr + d) : 0;
    o.push((2 * u ** 3 - 3 * u * u + 1) * a[c] + (u ** 3 - 2 * u * u + u) * h * t0 + (3 * u * u - 2 * u ** 3) * b[c] + (u ** 3 - u * u) * h * t1); }
  return o;
};
// casco: t (0..1 pelo comprimento do contorno) x v (0..1 em volta, começando embaixo) -> posição
function hull(T) {
  const f = spline(T), z0 = T[0][0], z1 = T[T.length - 1][0], N = 600, L = [0], Z = [z0]; let p = f(z0);
  for (let i = 1; i <= N; i++) { const z = z0 + (z1 - z0) * i / N, q = f(z); L.push(L[i - 1] + Math.hypot((z1 - z0) / N, q[2] - p[2], q[0] - p[0])); Z.push(z); p = q; }
  const zAt = (t) => { const l = t * L[N]; let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; if (L[m] <= l) a = m; else b = m; } return mixv(Z[a], Z[b], (l - L[a]) / (L[b] - L[a] || 1)); };
  const ring = (z) => { const [top, bot, w, n] = f(z), e = 2 / n, my = (top + bot) / 2, h = (top - bot) / 2; return (v, o) => { const a = v * TAU, s = Math.sin(a), c = -Math.cos(a); o[0] = w * Math.sign(s) * Math.abs(s) ** e; o[1] = my + h * Math.sign(c) * Math.abs(c) ** e; o[2] = z; return o; }; };
  return { zAt, ring, length: L[N] };
}
const HF = hull(FUS), HC = hull(COW);

// ---------- malha ----------
// faixa do atlas (v de cima para baixo): fuselagem 0..0,62; carenagem 0,63..0,87; amostras 0,88..1
const RF = [0, .62], RC = [.632, .868], SW0 = .885, SW1 = .995;
export const SWATCH = { paint: 0, metal: 1, matte: 2, lens: 3, dull: 4, hot: 5, livA: 6, livB: 7, accent: 8 };
const swUV = (k) => [(k + .5) / 10, 1 - (SW0 + SW1) / 2];

export class Mesh3 {
  constructor() { this.p = []; this.uv = []; this.c = []; this.i = []; }
  v(x, y, z, u, w, c = [1, 1, 1]) { this.p.push(x, y, z); this.uv.push(u, w); this.c.push(...c); return this.p.length / 3 - 1; }
  grid(rows, cols, fn, flip = false) { const o = this.p.length / 3; for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) fn(i / rows, j / cols); for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = o + i * (cols + 1) + j, b = a + 1, c = a + cols + 1, d = c + 1; flip ? this.i.push(a, c, b, b, c, d) : this.i.push(a, b, c, b, d, c); } }
  hull(H, R, rows, cols, u0, u1) { const o = [0, 0, 0]; this.grid(rows, cols, (t, v) => { H.ring(H.zAt(t))(v, o); this.v(o[0], o[1], o[2], mixv(u0, u1, t), 1 - mixv(R[0], R[1], v)); }); }
  // tubo por pontos [x,y,z,r]
  tube(pts, sw, col, seg = 10, cap = true) {
    const P = pts.map((q) => new THREE.Vector3(q[0], q[1], q[2])), up = new THREE.Vector3(), n = new THREE.Vector3(), b = new THREE.Vector3(), t = new THREE.Vector3(), [u, w] = swUV(sw), rows = P.length - 1, o = this.p.length / 3;
    for (let i = 0; i <= rows; i++) { t.copy(P[Math.min(rows, i + 1)]).sub(P[Math.max(0, i - 1)]).normalize(); if (!i) up.set(Math.abs(t.y) > .9 ? 1 : 0, Math.abs(t.y) > .9 ? 0 : 1, 0); n.copy(up).addScaledVector(t, -up.dot(t)).normalize(); up.copy(n); b.crossVectors(t, n); const r = pts[i][3]; for (let j = 0; j <= seg; j++) { const a = j / seg * TAU, c = Math.cos(a) * r, s = Math.sin(a) * r; this.v(P[i].x + n.x * c + b.x * s, P[i].y + n.y * c + b.y * s, P[i].z + n.z * c + b.z * s, u, w, col); } }
    for (let i = 0; i < rows; i++) for (let j = 0; j < seg; j++) { const a = o + i * (seg + 1) + j, c = a + seg + 1; this.i.push(a, a + 1, c, a + 1, c + 1, c); }
    if (cap) for (const [i, s] of [[0, 1], [rows, 0]]) { const k = o + i * (seg + 1), m = this.v(...P[i].toArray(), u, w, col), q = []; for (let j = 0; j <= seg; j++) q.push(this.v(this.p[(k + j) * 3], this.p[(k + j) * 3 + 1], this.p[(k + j) * 3 + 2], u, w, col)); for (let j = 0; j < seg; j++) s ? this.i.push(m, q[j + 1], q[j]) : this.i.push(m, q[j], q[j + 1]); }
  }
  // empenagem: seção de aerofólio da raiz à ponta. a/b = {p:[x,y,z] do bordo de ataque, c: corda, t: espessura}; d = direção da espessura
  wing(a, b, d, sw, col, seg = 12) {
    const [u, w] = swUV(sw), sec = (q, k) => { const g = k * TAU, x = (1 - Math.cos(g)) / 2, th = Math.sin(g) * q.t * (1.5 * Math.sqrt(x) * (1 - x) + .06); return [q.p[0] + d[0] * th, q.p[1] + d[1] * th, q.p[2] + q.c * x]; };
    const flip = d[0] ? b.p[1] < a.p[1] : b.p[0] > a.p[0];
    this.grid(1, seg, (t, k) => { const A = sec(a, k), B = sec(b, k); this.v(mixv(A[0], B[0], t), mixv(A[1], B[1], t), mixv(A[2], B[2], t), u, w, col); }, flip);
    const o = this.p.length / 3; for (let k = 0; k <= seg; k++) this.v(...sec(b, k / seg), u, w, col); const m = this.v(b.p[0], b.p[1], b.p[2] + b.c / 2, u, w, col); for (let k = 0; k < seg; k++) flip ? this.i.push(m, o + k, o + k + 1) : this.i.push(m, o + k + 1, o + k);
  }
  box(x0, y0, z0, x1, y1, z1, sw, col) { const [u, w] = swUV(sw); for (const [a, b, c, d] of [[[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]]) { const q = [a, b, c, d].map((e) => this.v(...e, u, w, col)); this.i.push(q[0], q[1], q[2], q[0], q[2], q[3]); } }
  ball(x, y, z, r, sw, col, seg = 14, k = [1, 1, 1]) { const [u, w] = swUV(sw); this.grid(seg >> 1, seg, (t, v) => { const a = t * Math.PI, b = v * TAU; this.v(x + r * k[0] * Math.sin(a) * Math.cos(b), y + r * k[1] * Math.cos(a), z + r * k[2] * Math.sin(a) * Math.sin(b), u, w, col); }); }
  geometry() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(this.c.map((v) => clamp(v) * 255)), 3, true)); g.setIndex(this.i); g.computeVertexNormals(); weld(g); g.computeBoundingSphere(); return g; }
}
// normal contínua na emenda do casco (primeira e última coluna coincidem)
function weld(g) { const p = g.attributes.position, n = g.attributes.normal, m = new Map(); for (let i = 0; i < p.count; i++) { const k = `${Math.round(p.getX(i) * 2e3)},${Math.round(p.getY(i) * 2e3)},${Math.round(p.getZ(i) * 2e3)}`; (m.get(k) || m.set(k, []).get(k)).push(i); } const a = new THREE.Vector3(), b = new THREE.Vector3(); const src = n.array.slice(); for (const l of m.values()) if (l.length > 1) for (const i of l) { a.fromArray(src, i * 3); const o = a.clone(); for (const j of l) if (j !== i) { b.fromArray(src, j * 3); if (b.dot(o) > .55) a.add(b); } a.normalize(); n.setXYZ(i, a.x, a.y, a.z); } }

export function bodyGeometry(lod = 0) {
  const m = new Mesh3(), S = SWATCH, near = !lod, BLK = [.022, .023, .026], GR = [.2, .21, .22], AL = [.55, .56, .57], D = HELI_DIM;
  m.hull(HF, RF, near ? 76 : 26, near ? 44 : 16, 0, 1); m.hull(HC, RC, near ? 30 : 10, near ? 28 : 10, 0, 1);
  // esquis: ponta curvada, travessas arqueadas, estribos
  const sg = near ? 10 : 5, y = D.skidY;
  for (const s of [-1, 1]) {
    m.tube([[s * 1.12, y + .44, -3.03, .01], [s * 1.12, y + .42, -3.025, .034], [s * 1.12, y + .3, -2.96, .044], [s * 1.12, y + .19, -2.86, .046], [s * 1.12, y + .1, -2.73, .046], [s * 1.12, y + .04, -2.55, .046], [s * 1.12, y + .01, -2.35, .046], [s * 1.12, y, -2.1, .046], [s * 1.12, y, 1.6, .046], [s * 1.12, y, 1.95, .04]], S.dull, GR, sg);
    for (const z of [-1.55, .95]) m.tube((near ? [0, .16, .33, .5, .66, .83, 1] : [0, .5, 1]).map((t) => [s * (.35 + .77 * t), -1.02 - .7 * t ** 1.7, z, .036]), S.dull, GR, near ? 8 : 4, false);
    if (near) { m.box(Math.min(s * .98, s * 1.2), y + .3, -1.35, Math.max(s * .98, s * 1.2), y + .325, -.35, S.matte, BLK); for (const z of [-1.3, -.4]) m.tube([[s * 1.09, y + .3, z, .012], [s * 1.12, y + .02, z, .012]], S.dull, GR, 5, false); m.tube([[s * 1.12, y - .045, -2.1, .012], [s * 1.12, y - .045, 1.6, .012]], S.metal, AL, 5); }
  }
  // empenagem
  const F = S.livA; m.wing({ p: [0, .36, 5.95], c: .98, t: .1 }, { p: [0, 1.62, 6.72], c: .56, t: .07 }, [1, 0, 0], F, [1, 1, 1]); m.wing({ p: [0, .22, 6.1], c: .8, t: .09 }, { p: [0, -.72, 6.62], c: .42, t: .06 }, [1, 0, 0], F, [1, 1, 1]);
  for (const s of [-1, 1]) { m.wing({ p: [s * .12, .3, 4.72], c: .52, t: .07 }, { p: [s * 1.28, .3, 4.76], c: .48, t: .055 }, [0, s, 0], S.paint, [.8, .81, .82]); m.wing({ p: [s * 1.28, .3, 4.72], c: .56, t: .035 }, { p: [s * 1.28, .62, 4.86], c: .4, t: .025 }, [1, 0, 0], S.accent, [1, 1, 1], 8); m.wing({ p: [s * 1.28, .3, 4.72], c: .56, t: .035 }, { p: [s * 1.28, .06, 4.84], c: .4, t: .025 }, [1, 0, 0], S.accent, [1, 1, 1], 8); }
  // mastro, prato cíclico, cabeça do rotor, escapamento
  m.tube([[0, 1.1, 0, .13], [0, 1.3, 0, .1], [0, 1.7, 0, .075]], S.metal, [.4, .41, .42], near ? 14 : 6); m.tube([[0, 1.3, 0, .2], [0, 1.36, 0, .21], [0, 1.38, 0, .16]], S.dull, GR, near ? 18 : 8);
  m.tube([[0, 1.57, 0, .17], [0, 1.6, 0, .25], [0, 1.66, 0, .25], [0, 1.72, 0, .12], [0, 1.74, 0, .02]], S.dull, [.13, .135, .14], near ? 18 : 8);
  m.tube([[0, .86, 2.0, .155], [0, .99, 2.45, .16], [0, 1.1, 2.82, .165], [0, 1.1, 2.82, .14], [0, 1.02, 2.55, .13]], S.hot, [.3, .25, .21], near ? 18 : 8, false); m.tube([[0, 1.0, 2.5, .135], [0, 1.03, 2.58, .135]], S.matte, [.006, .006, .006], 10);
  // caixa do rotor de cauda, proteção
  m.tube([[-.06, .78, 6.78, .09], [.12, .78, 6.78, .1], [.24, .78, 6.78, .06], [.33, .78, 6.78, .045]], S.dull, GR, near ? 12 : 6);
  if (!near) { m.ball(...D.ball, .24, S.paint, [.7, .71, .72], 8); return m.geometry(); }
  for (let k = 0; k < 3; k++) { const a = k / 3 * TAU + .5; m.tube([[Math.cos(a) * .17, 1.34, Math.sin(a) * .17, .014], [Math.cos(a) * .2, 1.6, Math.sin(a) * .2, .014]], S.metal, AL, 6); }
  m.tube([[0, .16, 6.85, .02], [0, -.35, 7.2, .02], [0, -.78, 7.24, .02]], S.dull, GR, 6);
  // suporte da câmera giroestabilizada, link de micro-ondas, holofote, antenas, corta-fios, pitot, luz de pouso
  const [bx, by, bz] = D.ball; m.tube([[bx, -.8, bz, .1], [bx, -.9, bz, .15], [bx, by + .3, bz, .17], [bx, by + .26, bz, .13]], S.matte, [.05, .052, .056], 16); m.tube([[-.24, -.86, bz + .3, .018], [-.09, by + .33, bz, .018]], S.dull, GR, 6); m.tube([[.24, -.86, bz + .3, .018], [.09, by + .33, bz, .018]], S.dull, GR, 6);
  m.tube([[0, -1.02, .25, .14], [0, -1.16, .25, .15], [0, -1.33, .25, .15], [0, -1.41, .25, .11], [0, -1.44, .25, .02]], S.paint, [.82, .83, .83], 16); m.tube([[0, -.9, 1.25, .07], [0, -1.14, 1.3, .06], [0, -1.18, 1.3, .02]], S.matte, BLK, 10);
  m.tube([[-1.02, -1.34, -.95, .1], [-1.02, -1.34, -1.08, .135], [-1.02, -1.34, -1.36, .14], [-1.02, -1.34, -1.37, .115]], S.matte, [.035, .036, .04], 16); m.ball(-1.02, -1.34, -1.34, .112, S.lens, [.5, .52, .55], 12, [1, 1, .4]); m.tube([[-1.02, -1.2, -1.2, .02], [-.72, -1.12, -1.35, .02]], S.dull, GR, 6);
  m.tube([[0, .72, -1.72, .02], [0, .98, -1.62, .014], [0, 1.02, -1.45, .012]], S.matte, BLK, 6); m.tube([[0, -.86, -3.0, .018], [0, -1.06, -3.02, .012]], S.matte, BLK, 6);
  for (const s of [-1, 1]) m.tube([[s * .3, -.62, -3.14, .013], [s * .32, -.68, -3.3, .012], [s * .32, -.68, -3.62, .009]], S.metal, AL, 6);
  m.tube([[0, .5, 3.7, .012], [0, .9, 3.92, .005]], S.matte, BLK, 5); m.tube([[.0, -.02, 3.4, .012], [0, -.5, 3.75, .005]], S.matte, BLK, 5); m.box(-.012, .52, 4.25, .012, .72, 4.42, S.paint, [.8, .8, .8]);
  m.ball(0, 1.18, .95, .075, S.lens, [.5, .03, .02], 10); m.ball(0, -.77, -3.05, .085, S.lens, [.65, .67, .7], 12);
  // espelho, maçanetas, dobradiças
  for (const s of [-1, 1]) { m.box(Math.min(s * .97, s * .995), -.42, -.86, Math.max(s * .97, s * .995), -.39, -.72, S.metal, AL); m.box(Math.min(s * .97, s * .995), -.42, .24, Math.max(s * .97, s * .995), -.39, .38, S.metal, AL); }
  return m.geometry();
}
// bola da câmera: olha para -Z (gira inteira, estabilizada)
export function ballGeometry() {
  const m = new Mesh3(), S = SWATCH; m.ball(0, 0, 0, .245, S.paint, [.74, .75, .76], 26); m.tube([[-.262, 0, 0, .1], [.262, 0, 0, .1]], S.dull, [.18, .185, .19], 16);
  m.tube([[0, .01, -.13, .2], [0, .01, -.238, .186], [0, .01, -.262, .176], [0, .01, -.262, .162], [0, .01, -.25, .158]], S.matte, [.02, .021, .023], 28, false); m.tube([[0, .01, -.2, .16], [0, .01, -.252, .16]], S.lens, [.012, .014, .02], 28);
  for (const [x, y, r, c] of [[-.045, .045, .074, [.05, .035, .12]], [.088, .055, .036, [.14, .05, .03]], [.066, -.05, .046, [.03, .07, .055]], [-.03, -.085, .026, [.02, .02, .02]]]) { m.tube([[x, y, -.245, r], [x, y, -.262, r], [x, y, -.262, r * .86], [x, y, -.254, r * .8]], S.matte, [.035, .035, .038], 20, false); m.ball(x, y, -.253, r * .84, S.lens, c, 14, [1, 1, .22]); }
  return m.geometry();
}

// ---------- pintura ----------
// Emissoras fictícias.
export const LIVERY = [
  { name: 'PRUMO', tag: 'TV', sub: 'JORNALISMO AÉREO', base: [236, 238, 239], a: [15, 34, 78], b: [226, 41, 38], text: '#ffffff', no: '02' },
  { name: 'RASANTE', tag: '24H', sub: 'NOTÍCIAS DO ALTO', base: [30, 33, 38], a: [244, 168, 20], b: [240, 240, 238], text: '#16181c', no: '07' },
];
const rbox = (z, y, z0, y0, z1, y1, r, sk = 0) => { const cx = (z0 + z1) / 2, cy = (y0 + y1) / 2, dx = Math.abs(z - cx - (y - cy) * sk) - (z1 - z0) / 2 + r, dy = Math.abs(y - cy) - (y1 - y0) / 2 + r; return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r; };
// distância assinada (m) ao vidro mais próximo
function glassD(x, y, z) {
  const ax = Math.abs(x); let d = Math.max(z - (-1.78 + (y - .1) * .34), -.17 + Math.max(0, z + 2.6) * -.02 - y - .0, y - (.66 + (z + 1.9) * .1), .022 - ax, z < -3.35 ? .1 : -1); // para-brisa com montante central
  d = Math.min(d, rbox(z, y, -1.63, -.33, -.76, .56, .1, .2)); d = Math.min(d, rbox(z, y, -.58, -.3, .42, .56, .11)); d = Math.min(d, rbox(z, y, .56, -.12, 1.08, .5, .1, -.25)); // portas e janela traseira
  d = Math.min(d, Math.max(rbox(z, ax, -1.95, .1, -1.25, .52, .08), .62 - y)); // claraboias
  d = Math.min(d, Math.max(rbox(z, y, -3.12, -.74, -2.5, -.45, .1, -.5), .2 - ax)); // janelas do queixo
  return d;
}
const seams = (x, y, z) => { let d = Math.min(Math.abs(rbox(z, y, -1.73, -.88, -.67, .66, .13, .1)), Math.abs(rbox(z, y, -.64, -.88, .5, .66, .1)), Math.abs(rbox(z, y, 1.15, -.42, 1.85, .22, .06))); if (Math.abs(x) < .4 * Math.min(1, 1.2)) d = Math.max(d, .2); for (const q of [2.62, 3.55, 4.5, 5.5, 6.2]) d = Math.min(d, Math.abs(z - q)); return Math.min(d, Math.max(Math.abs(y + .93), z - 1.3, -2.4 - z)); };
const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
const vnoise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return mixv(mixv(hash(i, j), hash(i + 1, j), a), mixv(hash(i, j + 1), hash(i + 1, j + 1), a), b); };

function decal(L) { // vista lateral plana: z de -3,5 a 7, y de -1,1 a 0,9; canal alfa = tinta
  const W = 2048, H = 390, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }), X = (z) => (z + 3.5) / 10.5 * W, Y = (y) => (.9 - y) / 2 * H, k = W / 10.5;
  const draw = (flip) => { g.save(); if (flip) { g.translate(W, 0); g.scale(-1, 1); } const x = (z) => flip ? W - X(z) : X(z); g.textBaseline = 'middle';
    // letreiro na porta/cabine inferior e no cone de cauda (lê-se da esquerda para a direita nos dois lados)
    const put = (t, z0, z1, y, h, col, w = 900, it = '') => { g.fillStyle = col; g.font = `${it} ${w} ${h * k}px "Arial Black", "Helvetica Neue", Arial, sans-serif`; const a = Math.min(x(z0), x(z1)), b = Math.max(x(z0), x(z1)); g.textAlign = 'center'; g.fillText(t, (a + b) / 2, Y(y), b - a); };
    put(L.name, 2.7, 6, .31, .27, 'rgb(1,1,255)', 900, 'italic'); put(L.name + ' ' + L.tag, -1.7, 1.15, -.62, .34, 'rgb(1,1,255)', 900, 'italic'); put(L.sub, -.62, .5, -.375, .06, 'rgb(1,255,1)', 700); put(L.no, 1.2, 1.8, -.05, .3, 'rgb(1,255,1)', 900, 'italic'); g.restore(); };
  const out = []; for (const f of [false, true]) { g.clearRect(0, 0, W, H); draw(f); out.push(g.getImageData(0, 0, W, H).data); } const at = (side, z, y) => { const i = clamp(X(z) | 0, 0, W - 1), j = clamp(Y(y) | 0, 0, H - 1); return (j * W + i) * 4; };
  return { at, right: out[1], left: out[0] };
}
// Pinta todas as emissoras numa passada (posição, emendas, desgaste e vidro são os mesmos) -> { maps: [...], orm } ; orm: rugosidade no verde, metal no azul
export async function paintAtlas(Ls, { size = 1024, aniso = 4 } = {}) {
  const W = size, H = size, mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }, tx = 10.8 / W, cs = [...Ls.map(mk), mk()], gs = cs.map((c) => c.getContext('2d')), im = gs.map((g) => g.createImageData(W, H)), nL = Ls.length, O = im[nL].data;
  const P = Ls.map((L, k) => ({ L, D: decal(L), M: im[k].data, dark: L.base[0] < 90 })), o = [0, 0, 0], c = [0, 0, 0], ink = [18, 19, 22], white = [255, 255, 255]; let t0 = performance.now();
  const region = async (HH, R, fus) => { const j0 = Math.floor(R[0] * H), j1 = Math.min(H, Math.ceil(R[1] * H) + 2), rows = []; for (let u = 0; u < W; u++) rows.push(HH.ring(HH.zAt((u + .5) / W)));
    for (let j = j0; j < j1; j++) { const v = clamp(((j + .5) / H - R[0]) / (R[1] - R[0])); if (performance.now() - t0 > 60) { await new Promise((r) => setTimeout(r)); t0 = performance.now(); }
      for (let u = 0; u < W; u++) { rows[u](v, o); const x = o[0], y = o[1], z = o[2], i = (j * W + u) * 4, n = vnoise(z * 3.1 + 9, y * 4 + x * 3), n2 = vnoise(z * 23, y * 27 + x * 19);
        // esquema de cores: base, onda da cor principal subindo para a cauda, filete
        const wave = -.33 + .62 * sm(.1, 2.6, z) + .1 * Math.sin(z * .9 + .6) * (1 - sm(1, 3, z)), wv = fus ? y - (z > 2.6 ? 1 : wave) : z > .9 + (1.2 - y) * 1.4 ? -1 : 1, p = clamp(.5 - wv / tx / 1.2), st = fus ? (z < 2.55 ? clamp(.5 - (Math.abs(wv - .055) - .028) / tx) : 0) : clamp(.5 - (Math.abs(z - .82 - (1.2 - y) * 1.4) - .035) / tx), band = fus ? clamp(.5 - (Math.abs(z - 6.0) - .16) / tx) : 0;
        // emendas, rebites, desgaste, fuligem
        const s = fus ? seams(x, y, z) : Math.min(Math.abs(z + .52), Math.abs(z - .3), Math.abs(z - 1.25), Math.abs(y - .78) + (z > 1.6 ? 1 : 0)), ln = clamp(1 - s / (tx * 1.1)), rv = s > .025 && s < .045 && ((z / .055) % 1 + 1) % 1 < .4 && (((y + x) / .055) % 1 + 1) % 1 < .4 ? .16 : 0, soot = fus ? sm(1.6, 2.6, z) * (1 - sm(3.4, 5.6, z)) * sm(.12, .5, y) * (.35 + .4 * n) : sm(1.6, 2.6, z) * .45, belly = fus ? sm(-.82, -1.03, y) * (.25 + .3 * n) : 0, dk = (1 - rv) * (.93 + n * .07 + n2 * .03) * (1 - soot - belly);
        let ro = .24 + n * .08 + soot * .5 + belly * .4, me = 0, gl = 0, fr = 0, gr = 0, gg = 0, gb = 0;
        if (fus) { const d = glassD(x, y, z); fr = clamp(.5 - (d - .024) / tx); gl = clamp(.5 - d / tx); ro = mixv(ro, .62, fr); if (gl > 0) { // vidro fumê: por trás, o escuro da cabine com a claridade das janelas do outro lado
              const far = z > -1.7 && z < 1.1 && Math.abs(x) > .3 ? clamp(1 - Math.abs(y - .12) / .3) * (.55 + .45 * Math.sin(z * 5.4 + 1.1)) : 0, q = 108 + 22 * Math.max(0, far) - 12 * sm(-.05, -.3, y) - 30 * clamp(1 + d / .05); gr = q * .84; gg = q * .97; gb = q * 1.1; ro = mixv(ro, .03 + n2 * .012, gl); me = .86 * gl; } }
        else { const q = Math.min(rbox(z, y, -.42, .82, .16, 1.02, .05), rbox(z, y, .42, .86, 1.05, 1, .04)); if (q < .02) { fr = .75; gl = clamp(.5 - q / tx); gr = gg = gb = ((z / .045) % 1 + 1) % 1 < .5 ? 9 : 34; ro = .8; } }
        O[i] = 255; O[i + 1] = ro * 255; O[i + 2] = me * 255; O[i + 3] = 255;
        for (const { L, D, M, dark } of P) { for (let k = 0; k < 3; k++) c[k] = mixv(mixv(mixv(L.base[k], L.a[k], p), L.b[k], st), L.b[k], band); let line = ln;
          if (fus && (x > .08 || x < -.08)) { const T = x > 0 ? D.right : D.left, q = D.at(x, z, y), a = T[q + 3] / 255; if (a > 0) { const small = T[q + 1] > 128, e = small ? (dark ? L.b : wv < 0 ? white : L.a) : wv < 0 ? (dark ? ink : white) : L.a; for (let k = 0; k < 3; k++) c[k] = mixv(c[k], e[k], a); line *= 1 - a * .55; } }
          const m = dk * (1 - line * .72); M[i] = mixv(mixv(c[0] * m, 17, fr), gr, gl); M[i + 1] = mixv(mixv(c[1] * m, 17, fr), gg, gl); M[i + 2] = mixv(mixv(c[2] * m, 17, fr), gb, gl); M[i + 3] = 255; } } } };
  await region(HF, RF, true); await region(HC, RC, false);
  const orm = [[.26, 0], [.3, .92], [.85, 0], [.05, .1], [.52, .55], [.55, .85], [.27, 0], [.27, 0], [.27, 0], [.5, 0]];
  for (let j = Math.floor((SW0 - .012) * H); j < H; j++) for (let u = 0; u < W; u++) { const k = Math.min(9, u * 10 / W | 0), i = (j * W + u) * 4; O[i] = 255; O[i + 1] = orm[k][0] * 255; O[i + 2] = orm[k][1] * 255; O[i + 3] = 255; for (const { L, M } of P) { const e = k === 6 ? L.a : k === 7 ? L.base : k === 8 ? L.b : white; M[i] = e[0]; M[i + 1] = e[1]; M[i + 2] = e[2]; M[i + 3] = 255; } }
  const T = cs.map((q, k) => { gs[k].putImageData(im[k], 0, 0); const t = new THREE.CanvasTexture(q); t.anisotropy = aniso; if (k < nL) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; });
  return { maps: T.slice(0, nL), orm: T[nL] };
}

// ---------- rotores e luzes num desenho só ----------
export const ROT_HZ = 6.5;
const LIGHTS = [[[-1.3, .45, 4.9], [9, .5, .3], .13, 2], [[1.3, .45, 4.9], [.3, 8, 2], .13, 2], [[0, 1.66, 7.2], [26, 27, 30], .3, 3], [[0, 1.27, .95], [22, 1.6, .8], .24, 4], [[0, -.8, -3.16], [34, 32, 27], .3, 5]];
export function rotorGeometry(low = false, D = HELI_DIM, lights = LIGHTS) {
  const p = [], hub = [], q = [], col = [], ix = [], put = (a, h, u, c) => { p.push(...a); hub.push(...h); q.push(...u); col.push(...c); return p.length / 3 - 1; };
  const N = low ? 28 : 56, c0 = put([0, D.rotorY, 0], [0, 0, 0], [0, 0, 0, D.rotorR], [0, 0, 0]);
  for (const r of [.55, 1]) for (let i = 0; i <= N; i++) { const a = i / N * TAU, x = Math.cos(a) * r, z = Math.sin(a) * r; put([x * D.rotorR, D.rotorY + (r ** 1.6) * .3, z * D.rotorR], [0, 0, 0], [x, z, 0, D.rotorR], [0, 0, 0]); }
  for (let i = 0; i < N; i++) { const a = c0 + 1 + i, b = a + N + 1; ix.push(c0, a, a + 1, a, b, a + 1, a + 1, b, b + 1); }
  const t0 = put([D.tail[0], D.tail[1], D.tail[2]], [0, 0, 0], [0, 0, 1, D.tailR], [0, 0, 0]), n = 24; for (let i = 0; i <= n; i++) { const a = i / n * TAU, y = Math.cos(a), z = Math.sin(a); put([D.tail[0], D.tail[1] + y * D.tailR, D.tail[2] + z * D.tailR], [0, 0, 0], [y, z, 1, D.tailR], [0, 0, 0]); } for (let i = 0; i < n; i++) ix.push(t0, t0 + 1 + i, t0 + 2 + i);
  // luzes: [posição, cor HDR, raio, modo] modo 2 fixa, 3 pisca forte (branca), 4 pulsa (vermelha), 5 farol de frente
  for (const [P, c, r, k] of lights) { const o = p.length / 3; for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) put(P, [a * r, b * r, 0], [a, b, k, r], c); ix.push(o, o + 1, o + 2, o, o + 2, o + 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('off', new THREE.Float32BufferAttribute(hub, 3)); g.setAttribute('q', new THREE.Float32BufferAttribute(q, 4)); g.setAttribute('col', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(ix); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 1), D.span || 8); return g;
}
export function rotorMaterial(sunDir, sunE, { blades = 3, hz = ROT_HZ, chord = 1, paint = '' } = {}) {
  return new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uA: { value: 0 }, uT: { value: 0 }, uShut: { value: 1 / 85 }, uSun: { value: sunDir.clone() }, uE: { value: sunE.clone() }, uHaze: { value: new THREE.Color(.7, .7, .68) }, uFog: { value: .00026 }, uPx: { value: .0016 } },
    vertexShader: `attribute vec3 off, col; attribute vec4 q; uniform float uT, uPx; varying vec4 vQ; varying vec3 vC, vN, vV; varying float vZ;
      void main(){ vQ = q; vC = col; vec4 m = modelViewMatrix * vec4( position, 1. ); vZ = length( m.xyz ); vV = ( modelMatrix * vec4( position, 1. ) ).xyz - cameraPosition; vN = mat3( modelMatrix ) * ( q.z < .5 ? vec3( 0., 1., 0. ) : vec3( 1., 0., 0. ) );
        if( q.z > 1.5 ){ float k = 1.; if( q.z > 4.5 ){ vec3 f = normalize( mat3( modelViewMatrix ) * vec3( 0., -.12, -1. ) ); k = pow( max( dot( f, - normalize( m.xyz ) ), 1e-3 ), 10. ); } else if( q.z > 3.5 ){ k = pow( max( .5 + .5 * sin( uT * 5.2 ), 1e-3 ), 6. ); } else if( q.z > 2.5 ){ float t = fract( uT * .85 ); k = step( t, .05 ) + step( abs( t - .13 ), .022 ); }
          float s = max( 1., uPx * vZ / q.w * 2.2 ); vC *= k / ( s * .5 + .5 ); m.xy += off.xy * s; m.xyz -= normalize( m.xyz ) * .25; if( k < .004 ) m = vec4( 0., 0., 9., 1. ); }
        gl_Position = projectionMatrix * m; }`,
    fragmentShader: `uniform float uA, uShut, uFog; uniform vec3 uSun, uE, uHaze; varying vec4 vQ; varying vec3 vC, vN, vV; varying float vZ;
      // fração do tempo de obturador em que uma pá cobre este ângulo (borrão exato de uma pá girando)
      float cov( float k, float h, float w ){ return max( 0., min( k + h, w ) - max( k - h, 0. ) ) / w; }
      void main(){ float fg = exp( - uFog * uFog * vZ * vZ );
        if( vQ.z > 1.5 ){ float d = length( vQ.xy ), g = exp( - d * d * 26. ) + .13 * exp( - d * d * 5. ) * ( 1. - smoothstep( .7, 1., d ) ); gl_FragColor = vec4( vC * g * fg, 0. ); return; }
        float r = length( vQ.xy ), a = atan( vQ.y, vQ.x ), al; vec3 c; vec3 n = normalize( vN ), v = normalize( vV ); if( dot( n, v ) > 0. ) n = - n; float lit = max( dot( n, uSun ), 0. );
        if( r > 1. ) discard;
        if( vQ.z < .5 ){ float S = ${(TAU / blades).toFixed(4)}, w = ${(hz * TAU).toFixed(3)} * uShut, h = ${chord.toFixed(2)} * mix( .07, .175, smoothstep( .08, .2, r ) ) / max( r * vQ.w, .2 ); float k = mod( uA - a, S ); al = cov( k, h, w ) + cov( k - S, h, w ) + cov( k + S, h, w ); al *= smoothstep( .03, .05, r ); al = min( 1., al * mix( 1.75, 1., abs( dot( n, v ) ) ) );
          c = mix( vec3( .05, .052, .056 ), vec3( .75, .5, .06 ), step( .925, r ) * step( r, .965 ) ); ${paint} }
        else { al = min( .85, .17 / ( r * 6.2832 * vQ.w ) * 2. ) * ( .85 + .15 * cos( 2. * ( a + uA * 1.7 ) ) ); al *= smoothstep( .05, .1, r ); c = mix( vec3( .16 ), mix( vec3( .8 ), vec3( .7, .03, .02 ), step( .82, r ) ), step( .66, r ) ); }
        vec3 rr = reflect( v, n ); vec3 L = c * ( uE * lit * .318 + vec3( .62, .7, .8 ) * ( .35 + .65 * step( 0., n.y ) ) ) + uE * .05 * pow( max( dot( rr, uSun ), 1e-3 ), 24. ) + vec3( .5, .6, .7 ) * .06 * pow( max( 1. - abs( dot( n, v ) ), 1e-3 ), 3. );
        gl_FragColor = vec4( mix( uHaze, L, fg ) * al, al ); }` });
}
