// Mede, triângulo a triângulo, a folga lateral da pista no cenário já construído: é a tabela que a física usa para bater em redes, grades,
// fitas, colchões, paredes, pilares e fachadas (Sides, em track/track.js). Gravada por tests/bake.mjs em burj-bake/side.bin e conferida em tests/run.mjs.
import { SIDE_BAND, SIDE_UNIT, sideBase, sideHash } from '../track/track.js';
import { routes } from './burj-track.js';

export const SOFT = new Set(['paint', 'dirt', 'carpet', 'glow']);   // pintura e tapete: não seguram ninguém
const REACH = 3.6, LO = .3, CELL = 5, MAXB = 100, key = (i, k) => i * 100003 + k;
export class SideMeter {
  constructor(track, tubes) {
    this.track = track; this.R = []; this.map = new Map(); let q = 0;
    for (const { track: t } of routes(track)) {
      const N = t.nodes.map((n, i) => { const c = t.sections[n.section]; if (c.ghost) return null; const tb = tubes[q++], base = sideBase(c, n), nb = Math.max(1, Math.min(MAXB, Math.ceil((tb.hi - base) / SIDE_BAND))), nx = t.nodes[i + 1], pv = t.nodes[i - 1], same = nx && nx.section === n.section ? [n, nx] : pv && pv.section === n.section ? [pv, n] : null;
        return { x: n.x, z: n.z, base, m: c.type === 'gap' || c.type === 'stairs' || !same ? 0 : (same[1].y - same[0].y) / (same[1].s - same[0].s), sn: Math.sin(n.heading), cs: Math.cos(n.heading), half: n.width / 2, hi: base + nb * SIDE_BAND, nb, L: new Uint8Array(nb * 2).fill(255) }; });
      this.R.push(N); for (const n of N) if (n) { const k = key(Math.floor(n.x / CELL), Math.floor(n.z / CELL)); (this.map.get(k) || this.map.set(k, []).get(k)).push(n); }
    }
    this.near = new Map(); for (const k of this.map.keys()) { const i = Math.round(k / 100003); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const kk = k + a * 100003 + b; if (!this.near.has(kk)) this.near.set(kk, []); } }
    for (const [kk, L] of this.near) { for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (const n of this.map.get(kk + a * 100003 + b) || []) L.push(n); L.lo = Math.min(...L.map((n) => n.base - 1)); L.hi = Math.max(...L.map((n) => n.hi + 1)); }
  }
  point(x, y, z) {
    const L = this.near.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!L || y < L.lo || y > L.hi) return;
    for (const n of L) {
      if (y > n.hi + 1 || y < n.base - 1) continue; const dx = x - n.x, dz = z - n.z, al = dx * n.sn - dz * n.cs; if (al > .3 || al < -.3) continue;
      const la = dx * n.cs + dz * n.sn, a = Math.abs(la); if (a < n.half + .05 || a > n.half + REACH) continue;
      const h = (y - n.base - n.m * al - LO) / SIDE_BAND; if (h < 0 || h >= n.nb) continue; const q = (h | 0) * 2 + (la > 0 ? 1 : 0), v = Math.floor(a / SIDE_UNIT); if (v < n.L[q]) n.L[q] = v;
    }
  }
  add(list) {
    for (const c of list) { if (c.obst || SOFT.has(c.mat)) continue; const P = c.p, I = c.idx;
      for (let i = 0; i < I.length; i += 3) {
        const a = I[i] * 3, b = I[i + 1] * 3, d = I[i + 2] * 3, m = Math.sqrt(Math.max((P[a] - P[b]) ** 2 + (P[a + 1] - P[b + 1]) ** 2 + (P[a + 2] - P[b + 2]) ** 2, (P[b] - P[d]) ** 2 + (P[b + 1] - P[d + 1]) ** 2 + (P[b + 2] - P[d + 2]) ** 2, (P[a] - P[d]) ** 2 + (P[a + 1] - P[d + 1]) ** 2 + (P[a + 2] - P[d + 2]) ** 2));
        if (m < 3 && !this.near.has(key(Math.floor(P[a] / CELL), Math.floor(P[a + 2] / CELL)))) continue;
        const n = Math.min(120, Math.max(1, Math.ceil(m / .16))); for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) { const e = u / n, f = v / n, g = 1 - e - f; this.point(P[a] * g + P[b] * e + P[d] * f, P[a + 1] * g + P[b + 1] * e + P[d + 1] * f, P[a + 2] * g + P[b + 2] * e + P[d + 2] * f); }
      } }
  }
  bytes() {
    const out = [0, 0, 0, 0, 0, 0, 0, 0]; for (const N of this.R) for (const n of N) { let a = 0, z = n ? n.nb : 0; while (a < z && n.L[a * 2] === 255 && n.L[a * 2 + 1] === 255) a++; while (z > a && n.L[z * 2 - 1] === 255 && n.L[z * 2 - 2] === 255) z--; if (z <= a) { out.push(0); continue; } out.push(z - a, a, ...n.L.subarray(a * 2, z * 2)); }
    const u = Uint8Array.from(out); new DataView(u.buffer).setUint32(0, sideHash(this.track), true); return u;
  }
}
