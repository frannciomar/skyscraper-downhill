// Construtor de geometria estática: caixas, lajes e paredes recortadas pelo "tubo" da pista, tubos/vigas,
// tudo mesclado por material e região. Também assa a luz indireta (caminhos difusos em voxels) por vértice.
import { rng } from './rng.js';

export const BAKE_MAX = 5;                       // irradiância máxima representada (codificada em raiz)
const VOX = 0.5;
export const SCALE = { floor: 5.2, wall: 4.8, plywood: 2.44, rust: 2.2, tarp: 3, block: 3.2, plate: 1.2, carpet: 3, dirt: 4, net: 2.4, mesh: 1, prop: 1.5, skin: 1.2, duct: 1.5, vinyl: 2, dirt2: 1, glass: 1, glow: 1, paint: 1 };

export class Frame { // eixo a = direita, b = "para trás" (com yaw 0: a = +x, b = +z)
  constructor(yawDeg = 0, ox = 0, oz = 0) { const h = yawDeg * Math.PI / 180; this.yaw = h; this.c = Math.cos(h); this.s = Math.sin(h); this.ox = ox; this.oz = oz; }
  x(a, b) { return this.ox + a * this.c - b * this.s; }
  z(a, b) { return this.oz + a * this.s + b * this.c; }
  a(x, z) { return (x - this.ox) * this.c + (z - this.oz) * this.s; }
  b(x, z) { return -(x - this.ox) * this.s + (z - this.oz) * this.c; }
}
class Chunk {
  constructor(mat, key) { this.mat = mat; this.key = key; this.p = []; this.n = []; this.uv = []; this.col = []; this.probe = []; this.idx = []; this.count = 0; }
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

// materiais com poucos triângulos: blocos maiores, menos chamadas
const SPARSE = new Set(['sign', 'paint', 'glow', 'net', 'mesh', 'glass', 'carpet', 'dirt', 'dirt2', 'vinyl', 'block', 'rust']);
export class Builder {
  constructor({ tubes, bounds, cell = 28, seed = 1, vox = VOX }) {
    this.tubes = tubes; this.cell = cell; this.chunks = new Map(); this.f = new Frame(); this.r = rng(seed);
    this.group = 'x'; this.detail = false; this.tint = [255, 255, 255]; this.lights = []; this.V = vox; this.split = new Set(); this.shell = false; this.obst = 0; this.solids = null; this.things = new Map(); this.mute = this.pass = false;
    const [x0, y0, z0, x1, y1, z1] = bounds;
    this.vx0 = x0; this.vy0 = y0; this.vz0 = z0;
    this.nx = Math.ceil((x1 - x0) / vox); this.ny = Math.ceil((y1 - y0) / vox); this.nz = Math.ceil((z1 - z0) / vox);
    this.bits = new Uint32Array(Math.ceil(this.nx * this.ny * this.nz / 32) + 1);
  }
  // ---- voxels
  occ(x, y, z) {
    const V = this.V, i = Math.floor((x - this.vx0) / V), j = Math.floor((y - this.vy0) / V), k = Math.floor((z - this.vz0) / V);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return false;
    const q = (j * this.nz + k) * this.nx + i; return (this.bits[q >>> 5] >>> (q & 31)) & 1;
  }
  fill(a0, y0, b0, a1, y1, b1) {
    const f = this.f, V = this.V, m = V * (f.s ? 0.68 : 0.52), ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, cy = (y0 + y1) / 2;
    const ha = Math.max(m, (a1 - a0) / 2), hb = Math.max(m, (b1 - b0) / 2), hy = Math.max(V * 0.52, (y1 - y0) / 2);
    const cx = f.x(ca, cb), cz = f.z(ca, cb), ex = Math.abs(f.c) * ha + Math.abs(f.s) * hb, ez = Math.abs(f.s) * ha + Math.abs(f.c) * hb;
    const i0 = Math.max(0, Math.floor((cx - ex - this.vx0) / V)), i1 = Math.min(this.nx - 1, Math.floor((cx + ex - this.vx0) / V));
    const k0 = Math.max(0, Math.floor((cz - ez - this.vz0) / V)), k1 = Math.min(this.nz - 1, Math.floor((cz + ez - this.vz0) / V));
    const j0 = Math.max(0, Math.ceil((cy - hy - this.vy0) / V - 0.5)), j1 = Math.min(this.ny - 1, Math.floor((cy + hy - this.vy0) / V - 0.5));
    for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
      const x = this.vx0 + (i + 0.5) * V, z = this.vz0 + (k + 0.5) * V;
      if (Math.abs(f.a(x, z) - ca) > ha || Math.abs(f.b(x, z) - cb) > hb) continue;
      for (let j = j0; j <= j1; j++) { const q = (j * this.nz + k) * this.nx + i; this.bits[q >>> 5] |= 1 << (q & 31); }
    }
  }
  supported(a, b, y) { const x = this.f.x(a, b), z = this.f.z(a, b); return this.occ(x, y - 0.2, z) && !this.occ(x, y + 0.3, z) && !this.occ(x, y + 0.8, z); }
  // ---- peças já desenhadas: quem chega depois pergunta se cabe, em vez de atravessar o que já está lá.
  // Pano, tubo e caixa entram pela medida real; lajes, pisos e tablados ficam de fora (são o chão de todo mundo).
  thing(q) { if (this.mute) return; q.pass = this.pass; const e = q.r === undefined ? [q.x, q.z, Math.abs(q.c) * q.hu + Math.abs(q.s) * q.hv, Math.abs(q.s) * q.hu + Math.abs(q.c) * q.hv] : [(q.p[0] + q.q[0]) / 2, (q.p[2] + q.q[2]) / 2, Math.abs(q.p[0] - q.q[0]) / 2 + q.r, Math.abs(q.p[2] - q.q[2]) / 2 + q.r]; for (let i = Math.floor((e[0] - e[2]) / 3); i <= (e[0] + e[2]) / 3; i++) for (let k = Math.floor((e[1] - e[3]) / 3); k <= (e[1] + e[3]) / 3; k++) { const h = i * 100003 + k, L = this.things.get(h); L ? L.push(q) : this.things.set(h, [q]); } }
  // a caixa (no referencial atual) está vazia? through: paredes divisórias não contam (tubo de forro passa por elas)
  room(a0, y0, b0, a1, y1, b1, through = false) {
    const f = this.f, ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, x = f.x(ca, cb), z = f.z(ca, cb), hu = (a1 - a0) / 2, hv = (b1 - b0) / 2, ex = Math.abs(f.c) * hu + Math.abs(f.s) * hv, ez = Math.abs(f.s) * hu + Math.abs(f.c) * hv;
    for (let i = Math.floor((x - ex) / 3); i <= (x + ex) / 3; i++) for (let k = Math.floor((z - ez) / 3); k <= (z + ez) / 3; k++) for (const q of this.things.get(i * 100003 + k) || []) {
      if (through && q.pass) continue;
      if (q.r === undefined) { if (q.y1 <= y0 || q.y0 >= y1) continue; const dx = q.x - x, dz = q.z - z, c = Math.abs(f.c * q.c + f.s * q.s), s = Math.abs(f.c * q.s - f.s * q.c); if (Math.abs(dx * f.c + dz * f.s) < hu + q.hu * c + q.hv * s && Math.abs(-dx * f.s + dz * f.c) < hv + q.hu * s + q.hv * c && Math.abs(dx * q.c + dz * q.s) < q.hu + hu * c + hv * s && Math.abs(-dx * q.s + dz * q.c) < q.hv + hu * s + hv * c) return false; continue; }
      let t0 = 0, t1 = 1; const P = q.p, Q = q.q, A = [f.a(P[0], P[2]) - ca, P[1] - (y0 + y1) / 2, f.b(P[0], P[2]) - cb], D = [f.a(Q[0], Q[2]) - ca - A[0], Q[1] - P[1], f.b(Q[0], Q[2]) - cb - A[2]], H = [hu + q.r, (y1 - y0) / 2 + q.r, hv + q.r]; for (let e = 0; e < 3 && t0 <= t1; e++) { if (Math.abs(D[e]) < 1e-9) { if (Math.abs(A[e]) > H[e]) t0 = 2; continue; } const u = (-H[e] - A[e]) / D[e], v = (H[e] - A[e]) / D[e]; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } if (t0 <= t1) return false;
    }
    return true;
  }
  // o ponto (a, y, b) está dentro de alguma caixa desenhada?
  // reserva um espaço vazio (frente de uma faixa) para que nada seja posto ali depois
  keep(a0, y0, b0, a1, y1, b1) { const f = this.f, a = (a0 + a1) / 2, c = (b0 + b1) / 2; this.thing({ x: f.x(a, c), z: f.z(a, c), c: f.c, s: f.s, hu: (a1 - a0) / 2, hv: (b1 - b0) / 2, y0, y1 }); }
  inside(a, y, b) { return !this.room(a - .01, y - .01, b - .01, a + .01, y + .01, b + .01); }
  roomLine(p, q, r = .02, through = false) { const f = this.f; this.f = new Frame(); const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) / .2); let ok = true; for (let i = 0; i <= n && ok; i++) { const t = i / n, v = p.map((x, e) => x + (q[e] - x) * t); ok = this.room(v[0] - r, v[1] - r, v[2] - r, v[0] + r, v[1] + r, v[2] + r, through); } this.f = f; return ok; }
  // ---- pista
  hits(a0, y0, b0, a1, y1, b1, extra = 0) {
    if (!this.tubes) return [];
    const f = this.f, ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
    return this.tubes.query(f.x(ca, cb), f.z(ca, cb), f.c, f.s, (a1 - a0) / 2, (b1 - b0) / 2, y0, y1, extra);
  }
  free(a0, y0, b0, a1, y1, b1, extra = 0) { return this.hits(a0, y0, b0, a1, y1, b1, extra).length === 0; }
  // ---- emissão
  chunk(mat, x, y, z) {
    // interiores: por pavimento; lajes de casca e coberturas: juntas, em regiões maiores
    const lv = Math.floor((y + 0.35) / 4), split = this.split.has(this.group) && !this.shell, C = split ? this.cell * (SPARSE.has(mat) ? 1.7 : 1) : this.cell * 1.7, lk = split ? lv : this.shell ? 's' : 'r';
    const k = `${mat}|${this.group}|${this.obst ? 'o' : this.detail ? 'd' : 's'}|${Math.floor(x / C)}|${lk}|${Math.floor(z / C)}`;
    let c = this.chunks.get(k);
    if (!c) { c = new Chunk(mat, k); c.detail = this.detail; c.obst = !!this.obst; c.group = this.group; c.level = split ? lv : null; this.chunks.set(k, c); }
    return c;
  }
  // face plana subdividida: origem p, lados u e v, normal n, uv = [u0,v0, du/ds,dv/ds, du/dt,dv/dt]
  quad(mat, p, u, v, n, uv, { tess = 2.2, probe = null, tint = this.tint } = {}) {
    const nu = Math.max(1, Math.ceil(Math.hypot(...u) / tess)), nv = Math.max(1, Math.ceil(Math.hypot(...v) / tess));
    const c = this.chunk(mat, p[0] + (u[0] + v[0]) / 2, p[1] + (u[1] + v[1]) / 2, p[2] + (u[2] + v[2]) / 2), base = c.count;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = i / nu, t = j / nv;
      c.p.push(p[0] + u[0] * s + v[0] * t, p[1] + u[1] * s + v[1] * t, p[2] + u[2] * s + v[2] * t);
      c.n.push(n[0], n[1], n[2]); c.uv.push(uv[0] + uv[2] * s + uv[4] * t, uv[1] + uv[3] * s + uv[5] * t);
      c.col.push(tint[0], tint[1], tint[2]);
      if (probe) c.probe.push(probe[0], probe[1], probe[2]); else c.probe.push(NaN, 0, 0);
    }
    const w = cross(u, v), ccw = w[0] * n[0] + w[1] * n[1] + w[2] * n[2] > 0;
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = base + j * (nu + 1) + i, r = q + 1, s = q + nu + 2, t = q + nu + 1; ccw ? c.idx.push(q, r, s, q, s, t) : c.idx.push(q, s, r, q, t, s); }
    c.count += (nu + 1) * (nv + 1);
  }
  // caixa no referencial atual. faces: 'tb' (topo/base) 'lr' (-a/+a) 'fk' (-b/+b). rot: gira o veio; small: luz de um ponto só
  box(mat, a0, y0, b0, a1, y1, b1, o = {}) {
    const f = this.f, S = o.scale || SCALE[mat] || 2, faces = o.faces || 'tblrfk', off = o.off || [0, 0];
    const P = (a, y, b) => [f.x(a, b), y, f.z(a, b)], da = a1 - a0, dy = y1 - y0, db = b1 - b0;
    const U = [f.c * da, 0, f.s * da], W = [-f.s * db, 0, f.c * db], Y = [0, dy, 0];
    const opt = { tess: o.tess || 2.2, tint: o.tint || this.tint, probe: o.small ? P((a0 + a1) / 2, (y0 + y1) / 2, (b0 + b1) / 2) : null };
    const a = (a0 + off[0]) / S, b = (b0 + off[1]) / S, y = (y0 + off[1]) / S, A = da / S, B = db / S, H = dy / S, R = o.rot;
    const flat = R ? [b, a, 0, A, B, 0] : [a, -b, A, 0, 0, -B], side = (s0, L) => o.rotV ? [y, s0, 0, L, H, 0] : [s0, y, L, 0, 0, H];
    if (faces.includes('t')) this.quad(o.top || mat, P(a0, y1, b0), U, W, [0, 1, 0], flat, opt);
    if (faces.includes('b')) this.quad(o.bottom || mat, P(a0, y0, b0), U, W, [0, -1, 0], flat, opt);
    if (faces.includes('l')) this.quad(mat, P(a0, y0, b0), W, Y, [-f.c, 0, -f.s], side(b, B), opt);
    if (faces.includes('r')) this.quad(mat, P(a1, y0, b0), W, Y, [f.c, 0, f.s], side(-b, -B), opt);
    if (faces.includes('f')) this.quad(mat, P(a0, y0, b0), U, Y, [f.s, 0, -f.c], side(-a, -A), opt);
    if (faces.includes('k')) this.quad(mat, P(a0, y0, b1), U, Y, [-f.s, 0, f.c], side(a, A), opt);
    if (mat !== 'paint') this.thing({ x: f.x((a0 + a1) / 2, (b0 + b1) / 2), z: f.z((a0 + a1) / 2, (b0 + b1) / 2), c: f.c, s: f.s, hu: Math.abs(da) / 2, hv: Math.abs(db) / 2, y0, y1 });
    if (o.solid ?? !o.small) this.fill(a0, y0, b0, a1, y1, b1);
  }
  // prisma entre dois pontos (a,y,b); r = raio com k lados, ou rect = [largura, altura]
  beam(mat, p, q, r, { k = 5, tint = this.tint, rect = null, caps = false, probe, scale } = {}) {
    const f = this.f, S = scale || SCALE[mat] || 2, w = (v) => [f.x(v[0], v[2]), v[1], f.z(v[0], v[2])], A = w(p), B = w(q);
    let d = [B[0] - A[0], B[1] - A[1], B[2] - A[2]]; const L = Math.hypot(...d); if (L < 1e-5) return; this.thing({ p: A, q: B, r: rect ? Math.min(...rect) / 2 : r }); d = d.map((x) => x / L);
    let u = Math.abs(d[1]) > 0.95 ? [f.c, 0, f.s] : [0, 1, 0], s = cross(d, u); const ls = Math.hypot(...s); s = s.map((x) => x / ls); u = cross(s, d);
    const mid = probe ? w(probe) : [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2], c = this.chunk(mat, ...mid), ring = [];
    if (rect) { const [W, H] = rect, C = [[W / 2, H / 2], [-W / 2, H / 2], [-W / 2, -H / 2], [W / 2, -H / 2]], M = [[0, 1], [-1, 0], [0, -1], [1, 0]]; for (let i = 0; i < 4; i++) ring.push([C[i], C[(i + 1) % 4], M[i], M[i]]); }
    else for (let i = 0; i < k; i++) { const t0 = i / k * 6.28318, t1 = (i + 1) / k * 6.28318, a = [Math.cos(t0), Math.sin(t0)], b = [Math.cos(t1), Math.sin(t1)]; ring.push([[a[0] * r, a[1] * r], [b[0] * r, b[1] * r], a, b]); }
    let vv = 0;
    for (const [a, b, na, nb] of ring) {
      const base = c.count, wd = Math.hypot(a[0] - b[0], a[1] - b[1]);
      for (const [e, t] of [[A, 0], [B, L]]) for (const [m, nm, vo] of [[a, na, 0], [b, nb, wd]]) {
        for (let i = 0; i < 3; i++) c.p.push(e[i] + s[i] * m[0] + u[i] * m[1]);
        for (let i = 0; i < 3; i++) c.n.push(s[i] * nm[0] + u[i] * nm[1]);
        c.uv.push(t / S, (vv + vo) / S); c.col.push(...tint); c.probe.push(...mid);
      }
      c.idx.push(base, base + 3, base + 1, base, base + 2, base + 3); c.count += 4; vv += wd; // face para fora
    }
    if (caps) for (const [e, sg] of [[A, -1], [B, 1]]) {
      const base = c.count, n = d.map((x) => x * sg);
      ring.forEach(([a]) => { for (let i = 0; i < 3; i++) c.p.push(e[i] + s[i] * a[0] + u[i] * a[1]); c.n.push(...n); c.uv.push(a[0] / S, a[1] / S); c.col.push(...tint); c.probe.push(...mid); });
      for (let i = 1; i < ring.length - 1; i++) sg < 0 ? c.idx.push(base, base + i, base + i + 1) : c.idx.push(base, base + i + 1, base + i);
      c.count += ring.length;
    }
  }
  // tubo liso por anéis elípticos: pts = [{p:[a,y,b], r:[ra,rb], t:cor, w}], uv = (fase, balanço)
  tube(mat, pts, { seg = 8, probe, phase = 0, w = 0 } = {}) {
    const f = this.f, W = (v) => [f.x(v[0], v[2]), v[1], f.z(v[0], v[2])], N = (v) => [v[0] * f.c - v[2] * f.s, v[1], v[0] * f.s + v[2] * f.c], m = W(probe || pts[pts.length >> 1].p), c = this.chunk(mat, ...m), base = c.count, n = pts.length;
    const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); }, dir = pts.map((_, i) => { let a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return unit(pts[b].p.map((x, k) => x - pts[a].p[k])); });
    const worst = (e) => Math.max(...dir.map((d) => Math.abs(d[0] * e[0] + d[1] * e[1] + d[2] * e[2]))), ref = worst([1, 0, 0]) <= worst([0, 0, 1]) ? [1, 0, 0] : [0, 0, -1];
    pts.forEach((q, i) => {
      const d = dir[i], k = ref[0] * d[0] + ref[1] * d[1] + ref[2] * d[2], s = unit(ref.map((x, j) => x - k * d[j])), u = cross(d, s), a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)], L = Math.hypot(...b.p.map((x, j) => x - a.p[j])) || 1, sl = Math.max(-3, Math.min(3, ((a.r[0] + a.r[1]) - (b.r[0] + b.r[1])) / 2 / L));
      for (let j = 0; j <= seg; j++) { const th = j / seg * 6.28318, C = Math.cos(th), S = Math.sin(th), x = C * q.r[0], y = S * q.r[1]; c.p.push(...W([0, 1, 2].map((h) => q.p[h] + s[h] * x + u[h] * y)));
        const nn = N(unit([0, 1, 2].map((h) => s[h] * C * q.r[1] + u[h] * S * q.r[0] + d[h] * sl * Math.min(q.r[0], q.r[1])))); c.n.push(...nn); c.uv.push(phase, q.w ?? w); c.col.push(...(q.t || this.tint)); c.probe.push(...m); }
    });
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const q = base + i * (seg + 1) + j; c.idx.push(q, q + 1, q + seg + 2, q, q + seg + 2, q + seg + 1); }
    c.count += n * (seg + 1);
  }
  // elipsoide de baixa contagem (capacetes, sacos, corpos)
  blob(mat, p, rx, ry, rz, { tint = this.tint, seg = 7, rows = 5, probe, yaw = 0, half = false } = {}) {
    const f = this.f, m = probe || p, mid = [f.x(m[0], m[2]), m[1], f.z(m[0], m[2])], c = this.chunk(mat, ...mid), base = c.count, cy = Math.cos(yaw), sy = Math.sin(yaw); this.thing({ x: f.x(p[0], p[2]), z: f.z(p[0], p[2]), c: f.c, s: f.s, hu: rx * .8, hv: rz * .8, y0: p[1] - (half ? 0 : ry), y1: p[1] + ry });
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) {
      const th = (j / rows) * Math.PI * (half ? 0.55 : 1), ph = i / seg * 6.28318, n = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)];
      const la = n[0] * rx, lb = n[2] * rz, a = p[0] + la * cy - lb * sy, b = p[2] + la * sy + lb * cy;
      c.p.push(f.x(a, b), p[1] + n[1] * ry, f.z(a, b));
      const na = n[0] / rx, ny = n[1] / ry, nb = n[2] / rz, l = Math.hypot(na, ny, nb), ra = (na * cy - nb * sy) / l, rb = (na * sy + nb * cy) / l;
      c.n.push(ra * f.c - rb * f.s, ny / l, ra * f.s + rb * f.c); c.uv.push(i / seg, j / rows); c.col.push(...tint); c.probe.push(...mid);
    }
    for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const q = base + j * (seg + 1) + i; c.idx.push(q, q + 1, q + seg + 2, q, q + seg + 2, q + seg + 1); }
    c.count += (rows + 1) * (seg + 1);
  }
  // pano/placa: canto p, lados u e v em (a,y,b); uv = [u0,v0,u1,v1]; sag(s,t) = barriga na normal
  panel(mat, p, u, v, uv, { tint = this.tint, nu = 1, nv = 1, sag = null, probe } = {}) {
    const f = this.f, W = (q) => [f.x(q[0], q[2]), q[1], f.z(q[0], q[2])], cr = cross(u, v), l = Math.hypot(...cr) || 1, n = cr.map((x) => x / l);
    const N = [n[0] * f.c - n[2] * f.s, n[1], n[0] * f.s + n[2] * f.c], m = W(probe || [p[0] + (u[0] + v[0]) / 2 + n[0] * .3, p[1] + (u[1] + v[1]) / 2 + n[1] * .3, p[2] + (u[2] + v[2]) / 2 + n[2] * .3]);
    if (Math.abs(n[1]) < .5 && mat !== 'paint') { const A = W(p), D = [W([p[0] + u[0], p[1] + u[1], p[2] + u[2]]), W([p[0] + v[0], p[1] + v[1], p[2] + v[2]])], E = Math.hypot(D[0][0] - A[0], D[0][2] - A[2]) > Math.hypot(D[1][0] - A[0], D[1][2] - A[2]) ? D[0] : D[1], L = Math.hypot(E[0] - A[0], E[2] - A[2]) || 1, ys = [p[1], p[1] + u[1], p[1] + v[1], p[1] + u[1] + v[1]]; this.thing({ x: (A[0] + E[0]) / 2, z: (A[2] + E[2]) / 2, c: (E[0] - A[0]) / L, s: (E[2] - A[2]) / L, hu: L / 2, hv: .02, y0: Math.min(...ys), y1: Math.max(...ys) }); }
    const c = this.chunk(mat, ...m), base = c.count;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const s = i / nu, t = j / nv, d = sag ? sag(s, t) : 0;
      c.p.push(...W([p[0] + u[0] * s + v[0] * t + n[0] * d, p[1] + u[1] * s + v[1] * t + n[1] * d, p[2] + u[2] * s + v[2] * t + n[2] * d]));
      c.n.push(...N); c.uv.push(uv[0] + (uv[2] - uv[0]) * s, uv[1] + (uv[3] - uv[1]) * t); c.col.push(...tint); c.probe.push(...m);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = base + j * (nu + 1) + i; c.idx.push(q, q + 1, q + nu + 2, q, q + nu + 2, q + nu + 1); }
    c.count += (nu + 1) * (nv + 1);
  }
  // faixa no mundo: rows[j][i] = {p:[x,y,z], uv, tint?}, j ao longo, i da esquerda para a direita; normal para cima
  strip(mat, rows, { tint = this.tint, flip = false } = {}) {
    const m = rows[0].length;
    for (let j = 0; j < rows.length - 1; j += 24) {
      const part = rows.slice(j, j + 25); if (part.length < 2) break;
      const mid = part[part.length >> 1][m >> 1].p, c = this.chunk(mat, ...mid), base = c.count;
      part.forEach((row, jj) => row.forEach((v, i) => {
        const A = part[Math.max(0, jj - 1)][i].p, B = part[Math.min(part.length - 1, jj + 1)][i].p, C = row[Math.max(0, i - 1)].p, D = row[Math.min(m - 1, i + 1)].p;
        const n = cross([D[0] - C[0], D[1] - C[1], D[2] - C[2]], [B[0] - A[0], B[1] - A[1], B[2] - A[2]]), l = (Math.hypot(...n) || 1) * (flip ? -1 : 1);
        c.p.push(...v.p); c.n.push(n[0] / l, n[1] / l, n[2] / l); c.uv.push(...v.uv); c.col.push(...(v.tint || tint)); c.probe.push(NaN, 0, 0);
      }));
      for (let jj = 0; jj < part.length - 1; jj++) for (let i = 0; i < m - 1; i++) { const q = base + jj * m + i; flip ? c.idx.push(q, q + m + 1, q + 1, q, q + m, q + m + 1) : c.idx.push(q, q + 1, q + m + 1, q, q + m + 1, q + m); }
      c.count += part.length * m;
    }
  }
  // ---- laje recortada pela pista. rects = [[a0,b0,a1,b1]...], holes idem
  slab(y, th, rects, { top = 'floor', side = 'wall', bottom = 'wall', holes = [], cell = 0.5, cut = true, tess = 2.2, seams = null } = {}) {
    this.mute = true; let A0 = 1e9, B0 = 1e9, A1 = -1e9, B1 = -1e9; for (const r of rects) { A0 = Math.min(A0, r[0]); B0 = Math.min(B0, r[1]); A1 = Math.max(A1, r[2]); B1 = Math.max(B1, r[3]); }
    const na = Math.ceil((A1 - A0) / cell - 1e-6), nb = Math.ceil((B1 - B0) / cell - 1e-6), g = new Uint8Array(na * nb), inR = (r, a, b) => a > r[0] && a < r[2] && b > r[1] && b < r[3];
    const co = 8, busy = new Map(), X = (i) => Math.min(A1, A0 + i * cell), Z = (j) => Math.min(B1, B0 + j * cell); // a última fiada para na borda, mesmo que a medida não seja múltipla da malha
    for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
      const a = (X(i) + X(i + 1)) / 2, b = (Z(j) + Z(j + 1)) / 2;
      if (!rects.some((r) => inR(r, a, b)) || holes.some((r) => inR(r, a, b))) continue;
      if (cut) {
        const K = (j / co | 0) * 4096 + (i / co | 0);
        if (!busy.has(K)) { const a0 = A0 + (i / co | 0) * co * cell, b0 = B0 + (j / co | 0) * co * cell; busy.set(K, !this.free(a0, y - th, b0, a0 + co * cell, y, b0 + co * cell)); }
        if (busy.get(K) && !this.free(a - cell / 2, y - th, b - cell / 2, a + cell / 2, y, b + cell / 2)) continue;
      }
      g[j * na + i] = 1;
    }
    const at = (i, j) => i >= 0 && j >= 0 && i < na && j < nb && g[j * na + i] === 1, done = new Uint8Array(na * nb), MAX = 44;
    for (let j = 0; j < nb; j++) for (let i = 0; i < na; i++) {
      if (!g[j * na + i] || done[j * na + i]) continue;
      let w = 1; while (i + w < na && w < MAX && g[j * na + i + w] && !done[j * na + i + w]) w++;
      let h = 1; out: while (j + h < nb && h < MAX) { for (let k = 0; k < w; k++) if (!g[(j + h) * na + i + k] || done[(j + h) * na + i + k]) break out; h++; }
      for (let q = 0; q < h; q++) for (let k = 0; k < w; k++) done[(j + q) * na + i + k] = 1;
      this.box(top, X(i), y - th, Z(j), X(i + w), y, Z(j + h), { faces: 'tb', bottom, tess });
    }
    const runs = [];
    for (let j = 0; j <= nb; j++) for (let i = 0; i < na;) { const u = at(i, j - 1), d = at(i, j); if (u === d) { i++; continue; } let w = 1; while (i + w < na && at(i + w, j - 1) === u && at(i + w, j) === d) w++; runs.push({ ax: 'a', c: Z(j), s: X(i), e: X(i + w), out: u ? 1 : -1, rim: j === 0 || j === nb }); i += w; }
    for (let i = 0; i <= na; i++) for (let j = 0; j < nb;) { const l = at(i - 1, j), r = at(i, j); if (l === r) { j++; continue; } let w = 1; while (j + w < nb && at(i - 1, j + w) === l && at(i, j + w) === r) w++; runs.push({ ax: 'b', c: X(i), s: Z(j), e: Z(j + w), out: l ? 1 : -1, rim: i === 0 || i === na }); j += w; }
    if (seams) for (let i = runs.length - 1; i >= 0; i--) if (runs[i].ax === seams.ax && seams.at.some((v) => Math.abs(runs[i].c - v) < cell + .05)) runs.splice(i, 1);
    for (const r of runs) {
      const lo = r.c - (r.out > 0 ? .1 : 0), hi = r.c + (r.out > 0 ? 0 : .1);
      if (r.ax === 'a') this.box(side, r.s, y - th, lo, r.e, y, hi, { faces: r.out > 0 ? 'k' : 'f', solid: false });
      else this.box(side, lo, y - th, r.s, hi, y, r.e, { faces: r.out > 0 ? 'r' : 'l', solid: false });
    }
    this.mute = false; return { y, runs, has: (a, b) => at(Math.floor((a - A0) / cell), Math.floor((b - B0) / cell)) };
  }
  // parede reta (a ou b constante) com vãos abertos onde a pista passa
  wall(a0, b0, a1, b1, y0, y1, th, mat, { cell = 0.25, extra = 0.05, minRun = 0.3, ...o } = {}) {
    const alongA = Math.abs(a1 - a0) > Math.abs(b1 - b0), s0 = alongA ? Math.min(a0, a1) : Math.min(b0, b1), s1 = alongA ? Math.max(a0, a1) : Math.max(b0, b1), c = alongA ? b0 : a0;
    const n = Math.max(1, Math.round((s1 - s0) / cell)), d = (s1 - s0) / n, box = (p, q, l, h) => { if (h - l > 0.06) alongA ? this.box(mat, p, l, c - th / 2, q, h, c + th / 2, o) : this.box(mat, c - th / 2, l, p, c + th / 2, h, q, o); };
    const col = [], doors = [];
    for (let i = 0; i < n; i++) {
      const p = s0 + i * d, q = p + d, H = alongA ? this.hits(p, y0, c - th / 2, q, y1, c + th / 2, extra) : this.hits(c - th / 2, y0, p, c + th / 2, y1, q, extra);
      col.push(H.length ? [Math.min(...H.map((t) => t.lo)), Math.max(...H.map((t) => t.hi))] : null);
    }
    for (let i = 0; i < n;) {
      let j = i; const open = !!col[i]; while (j < n && !!col[j] === open) j++;
      const p = s0 + i * d, q = s0 + j * d;
      if (!open) { if (q - p >= minRun) box(p, q, y0, y1); }
      else { const lo = Math.min(...col.slice(i, j).map((v) => v[0])), hi = Math.max(...col.slice(i, j).map((v) => v[1])) + 0.04; if (lo - y0 > 0.35) box(p, q, y0, lo - 0.05); if (y1 - hi > 0.15) box(p, q, hi, y1); doors.push({ p, q, hi: Math.min(hi, y1), lo: Math.max(lo - .03, y0) }); }
      i = j;
    }
    return { alongA, c, doors };
  }
  light(a, y, b, rgb, power) { this.lights.push({ x: this.f.x(a, b), y, z: this.f.z(a, b), c: rgb.map((v) => v * power) }); }

  finish() { this.list = [...this.chunks.values()].filter((c) => c.count).sort((a, b) => a.key < b.key ? -1 : 1); this.total = this.list.reduce((s, c) => s + c.count, 0); return this.list; }
  signature() { let h = 2166136261; for (const c of this.list) { h = Math.imul(h ^ c.count, 16777619); h = Math.imul(h ^ c.idx.length, 16777619); } return (h ^ this.total) >>> 0; }

  // Luz assada em duas metades: `samples` calcula cada ponto distinto uma vez (é o que vai para o arquivo) e `expand` devolve o
  // rgba por vértice (raiz da irradiância / visibilidade do sol) repassando a geometria na mesma ordem.
  *samples(sky, { rays = 24, bounces = 2 } = {}) {
    const B = new Baker(this, sky, rays, bounces), Q = this.walk(), n = Q.kind.length, size = Q.size, out = new Uint8Array(size), enc = (v) => Math.round(255 * Math.sqrt(Math.min(1, v / BAKE_MAX))); let o = 0;
    for (let i = 0; i < n; i++) {
      const p = i * 6, q = Q.at;
      if (Q.kind[i]) { const C = B.cube(q[p], q[p + 1], q[p + 2]); for (let f = 0; f < 6; f++) for (let ch = 0; ch < 3; ch++) out[o++] = enc(C[f][ch]); out[o++] = 255 * C[6]; }
      else { const E = B.surface(q[p], q[p + 1], q[p + 2], q[p + 3], q[p + 4], q[p + 5]); for (let ch = 0; ch < 3; ch++) out[o++] = enc(E[ch]); out[o++] = 255 * E[3]; }
      if (!(i % 600)) yield i / n;
    }
    return out;
  }
  // percorre os vértices e numera as amostras distintas: slot[v] = posição da amostra no arquivo
  walk() {
    const kind = [], at = [], keys = new Map(), slot = new Uint32Array(this.total); let size = 0, v = 0;
    for (const c of this.list) {
      const P = c.p, N = c.n, R = c.probe; let lx = NaN, ly = 0, lz = 0, ls = 0;
      for (let i = 0; i < c.count; i++, v++) {
        const a = i * 3, px = R[a];
        if (px === px) {
          if (px !== lx || R[a + 1] !== ly || R[a + 2] !== lz) { lx = px; ly = R[a + 1]; lz = R[a + 2]; const k = 1e15 + hash3(qz(lx * 2), qz(ly * 2), qz(lz * 2)); let s = keys.get(k); if (s === undefined) { s = size; keys.set(k, s); kind.push(1); at.push(lx, ly, lz, 0, 0, 0); size += 19; } ls = s; }
          slot[v] = ls;
        } else {
          const n = (qz(N[a] * 4) + 4) * 81 + (qz(N[a + 1] * 4) + 4) * 9 + qz(N[a + 2] * 4) + 4, k = hash3(qz(P[a] * 4), qz(P[a + 1] * 4), qz(P[a + 2] * 4)) * 729 + n; let s = keys.get(k);
          if (s === undefined) { s = size; keys.set(k, s); kind.push(0); at.push(P[a], P[a + 1], P[a + 2], N[a], N[a + 1], N[a + 2]); size += 4; } slot[v] = s;
        }
      }
    }
    return { kind, at, slot, size };
  }
  expand(data) {
    const { slot, size } = this.walk(); if (size !== data.length) return null;
    const out = new Uint8Array(this.total * 4), LIN = Float32Array.from({ length: 256 }, (_, i) => (i / 255) ** 2); let v = 0;
    for (const c of this.list) for (let i = 0; i < c.count; i++, v++) {
      const s = slot[v], o = v * 4;
      if (c.probe[i * 3] !== c.probe[i * 3]) { out[o] = data[s]; out[o + 1] = data[s + 1]; out[o + 2] = data[s + 2]; out[o + 3] = data[s + 3]; continue; }
      const nx = c.n[i * 3], ny = c.n[i * 3 + 1], nz = c.n[i * 3 + 2], a = s + (nx > 0 ? 0 : 3), b = s + (ny > 0 ? 6 : 9), d = s + (nz > 0 ? 12 : 15), X = nx * nx, Y = ny * ny, Z = nz * nz;
      for (let h = 0; h < 3; h++) out[o + h] = Math.round(255 * Math.sqrt(X * LIN[data[a + h]] + Y * LIN[data[b + h]] + Z * LIN[data[d + h]])); out[o + 3] = data[s + 18];
    }
    return out;
  }
  *bake(sky, o) { const it = this.samples(sky, o); let r; while (!(r = it.next()).done) yield r.value; return this.expand(r.value); }
}
// arredonda fora do meio exato: seno e cosseno mudam no último algarismo de um navegador para outro, e um empate não pode virar amostra nova
const qz = (v) => Math.round(v + .00137);
const hash3 = (x, y, z) => ((x + 8192) * 16384 + (z + 8192)) * 8192 + (y + 1024);

export class Baker {
  constructor(b, sky, rays, bounces) { this.b = b; this.sky = sky; this.rays = rays; this.bounces = bounces; this.r = rng(99); this.hit = [0, 0, 0, 0, 0, 0]; this.L = [0, 0, 0]; }
  // avança pelos voxels: 0 = escapou, 1 = bateu (this.hit = ponto e normal)
  trace(x, y, z, dx, dy, dz, max) {
    const b = this.b, V = b.V; let i = Math.floor((x - b.vx0) / V), j = Math.floor((y - b.vy0) / V), k = Math.floor((z - b.vz0) / V);
    const nx = b.nx, ny = b.ny, nz = b.nz, bits = b.bits;
    if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) return 0;
    const si = dx > 0 ? 1 : -1, sj = dy > 0 ? 1 : -1, sk = dz > 0 ? 1 : -1, ix = dx ? Math.abs(V / dx) : 1e9, iy = dy ? Math.abs(V / dy) : 1e9, iz = dz ? Math.abs(V / dz) : 1e9;
    let tx = dx ? ((b.vx0 + (i + (dx > 0 ? 1 : 0)) * V) - x) / dx : 1e9, ty = dy ? ((b.vy0 + (j + (dy > 0 ? 1 : 0)) * V) - y) / dy : 1e9, tz = dz ? ((b.vz0 + (k + (dz > 0 ? 1 : 0)) * V) - z) / dz : 1e9, t = 0, ax = 0;
    for (;;) {
      if (tx < ty && tx < tz) { t = tx; tx += ix; i += si; if (i < 0 || i >= nx) return 0; ax = 0; }
      else if (ty < tz) { t = ty; ty += iy; j += sj; if (j < 0 || j >= ny) return 0; ax = 1; }
      else { t = tz; tz += iz; k += sk; if (k < 0 || k >= nz) return 0; ax = 2; }
      if (t > max) return 0;
      const q = (j * nz + k) * nx + i;
      if ((bits[q >>> 5] >>> (q & 31)) & 1) { const h = this.hit; h[0] = x + dx * t; h[1] = y + dy * t; h[2] = z + dz * t; h[3] = ax === 0 ? -si : 0; h[4] = ax === 1 ? -sj : 0; h[5] = ax === 2 ? -sk : 0; return 1; }
    }
  }
  // corpos dos prédios (caixas) fora da grade de voxels: mesma convenção de trace()
  solid(x, y, z, dx, dy, dz, max) {
    let best = max, ax = -1, sg = 0; const S = this.b.solids; if (!S) return 0;
    for (const q of S) {
      let t0 = 0, t1 = best, a = -1, g = 0;
      const ax0 = (q.x0 - x) / dx, ax1 = (q.x1 - x) / dx; if (dx) { const n = Math.min(ax0, ax1), f = Math.max(ax0, ax1); if (n > t0) { t0 = n; a = 0; g = dx > 0 ? -1 : 1; } if (f < t1) t1 = f; } else if (x < q.x0 || x > q.x1) continue; if (t0 > t1) continue;
      const az0 = (q.z0 - z) / dz, az1 = (q.z1 - z) / dz; if (dz) { const n = Math.min(az0, az1), f = Math.max(az0, az1); if (n > t0) { t0 = n; a = 2; g = dz > 0 ? -1 : 1; } if (f < t1) t1 = f; } else if (z < q.z0 || z > q.z1) continue; if (t0 > t1) continue;
      const ay0 = (q.y0 - y) / dy, ay1 = (q.y1 - y) / dy; if (dy) { const n = Math.min(ay0, ay1), f = Math.max(ay0, ay1); if (n > t0) { t0 = n; a = 1; g = dy > 0 ? -1 : 1; } if (f < t1) t1 = f; } else if (y < q.y0 || y > q.y1) continue; if (t0 > t1 || a < 0) continue;
      best = t0; ax = a; sg = g;
    }
    if (ax < 0) return 0; const h = this.hit; h[0] = x + dx * best; h[1] = y + dy * best; h[2] = z + dz * best; h[3] = ax === 0 ? sg : 0; h[4] = ax === 1 ? sg : 0; h[5] = ax === 2 ? sg : 0; return 1;
  }
  sun(x, y, z) { const s = this.sky.sun; return this.trace(x, y, z, s[0], s[1], s[2], 140) || this.solid(x, y, z, s[0], s[1], s[2], 900) ? 0 : 1; }
  lamps(x, y, z, nx, ny, nz, out) {
    for (const l of this.b.lights) {
      const dx = l.x - x, dy = l.y - y, dz = l.z - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > 200) continue;
      const d = Math.sqrt(d2), c = (dx * nx + dy * ny + dz * nz) / d; if (c <= 0) continue;
      if (this.trace(x, y, z, dx / d, dy / d, dz / d, d - 0.5)) continue;
      const k = c / Math.max(0.5, d2) * (1 - d2 / 200); out[0] += l.c[0] * k; out[1] += l.c[1] * k; out[2] += l.c[2] * k;
    }
  }
  start(x, y, z, nx, ny, nz) {
    const b = this.b, V = b.V / 0.5;
    for (const [k0, d0] of [[.45, 0], [.45, .3], [.45, -.35], [.8, 0], [.8, -.4], [1.1, .3]]) { const k = k0 * V, d = Math.abs(ny) > .5 ? 0 : d0 * V, p = [x + nx * k, y + ny * k + d, z + nz * k]; if (!b.occ(...p)) return p; }
    return null;
  }
  gather(x, y, z, nx, ny, nz, rays) { // irradiância que chega em (p,n)
    const E = [0, 0, 0], alb = this.sky.albedo, S = this.sky.sun, I = this.sky.sunE, r = this.r, dir = [0, 0, 0];
    let T = Math.abs(ny) > .9 ? cross([1, 0, 0], [nx, ny, nz]) : cross([0, 1, 0], [nx, ny, nz]); const l = Math.hypot(...T); T = T.map((v) => v / l); const U = cross([nx, ny, nz], T);
    const cosDir = (n0, n1, n2, t, b_, u1, u2) => { const q = Math.sqrt(u1), a = 6.28318 * u2, X = q * Math.cos(a), Y = q * Math.sin(a), Z = Math.sqrt(1 - u1); dir[0] = t[0] * X + b_[0] * Y + n0 * Z; dir[1] = t[1] * X + b_[1] * Y + n1 * Z; dir[2] = t[2] * X + b_[2] * Y + n2 * Z; };
    const m = Math.ceil(Math.sqrt(rays));
    for (let a = 0; a < m; a++) for (let c = 0; c < m; c++) {
      cosDir(nx, ny, nz, T, U, (a + r()) / m, (c + r()) / m);
      let px = x, py = y, pz = z, w = 1;
      for (let k = 0; ; k++) {
        if (!this.trace(px, py, pz, dir[0], dir[1], dir[2], 90) && !this.solid(px, py, pz, dir[0], dir[1], dir[2], 260)) { const s = this.sky.radiance(dir[0], dir[1], dir[2], this.L); E[0] += w * s[0]; E[1] += w * s[1]; E[2] += w * s[2]; break; }
        const h = this.hit, h0 = h[3], h1 = h[4], h2 = h[5], qx = h[0] + h0 * .06, qy = h[1] + h1 * .06, qz = h[2] + h2 * .06; w *= alb;
        const cs = h0 * S[0] + h1 * S[1] + h2 * S[2], e = [0, 0, 0];
        if (cs > 0 && this.sun(qx, qy, qz)) { e[0] += I[0] * cs; e[1] += I[1] * cs; e[2] += I[2] * cs; }
        this.lamps(qx, qy, qz, h0, h1, h2, e);
        E[0] += w * e[0] / Math.PI * 1.03; E[1] += w * e[1] / Math.PI * .99; E[2] += w * e[2] / Math.PI * .93;
        if (k >= this.bounces) { for (let ch = 0; ch < 3; ch++) E[ch] += w * this.sky.residual; break; }
        cosDir(h0, h1, h2, h1 ? [1, 0, 0] : [0, 1, 0], h0 || h1 ? [0, 0, 1] : [1, 0, 0], r(), r()); px = qx; py = qy; pz = qz;
      }
    }
    for (let ch = 0; ch < 3; ch++) E[ch] *= Math.PI / (m * m);
    this.lamps(x, y, z, nx, ny, nz, E); return E;
  }
  surface(x, y, z, nx, ny, nz) {
    const p = this.start(x, y, z, nx, ny, nz); if (!p) return [.004, .004, .004, 0];
    const E = this.gather(p[0], p[1], p[2], nx, ny, nz, this.rays), S = this.sky.sun; E.push(nx * S[0] + ny * S[1] + nz * S[2] > 0 && this.sun(p[0], p[1], p[2]) ? 1 : 0); return E;
  }
  cube(x, y, z) {
    if (this.b.occ(x, y, z)) for (const d of [[0, .5, 0], [.5, 0, 0], [-.5, 0, 0], [0, 0, .5], [0, 0, -.5], [0, -.5, 0], [0, 1, 0]]) if (!this.b.occ(x + d[0], y + d[1], z + d[2])) { x += d[0]; y += d[1]; z += d[2]; break; }
    const R = Math.ceil(this.rays / 2), A = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map((n) => this.gather(x, y, z, n[0], n[1], n[2], R)); A.push(this.sun(x, y, z)); return A;
  }
}
