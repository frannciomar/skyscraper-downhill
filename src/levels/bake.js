// Formato do arquivo de luz assada: [assinatura fase, nVértices, assinatura heli, nVértices, nSondas] u32 +
// rgba por vértice (fase, heli) + 8 bytes por sonda (cima rgb, sol, baixo rgb, 0), uma sonda a cada PROBE m de pista.
import { Baker, BAKE_MAX } from './kit/builder.js';
export const PROBE = 2;
const enc = (v) => Math.round(255 * Math.sqrt(Math.min(1, v / BAKE_MAX)));
export function* bakeAll(b, h, track, sky, o) {
  const A = yield* sub(b.bake(sky, o), 0, .93), H = yield* sub(h.bake(sky, { ...o, rays: o.rays }), .93, .97);
  const B = new Baker(b, sky, o.rays, o.bounces), n = Math.floor(track.length / PROBE) + 1, pr = new Uint8Array((n + 1) * 8);
  const put = (i, bk, x, y, z) => { const C = bk.cube(x, y, z), side = [0, 1, 2].map((c) => (C[0][c] + C[1][c] + C[4][c] + C[5][c]) / 4); for (let c = 0; c < 3; c++) { pr[i * 8 + c] = enc(C[2][c] * .6 + side[c] * .4); pr[i * 8 + 4 + c] = enc(C[3][c] * .6 + side[c] * .4); } pr[i * 8 + 3] = C[6] * 255; };
  for (let i = 0; i < n; i++) { const p = track.sample(i * PROBE); put(i, B, p.x, p.y + 1.15, p.z); }
  put(n, new Baker(h, sky, o.rays, o.bounces), 0, h.vy0 + 3 + 1.1, h.vz0 + 9);
  const out = new Uint8Array(20 + A.length + H.length + pr.length); new Uint32Array(out.buffer, 0, 5).set([b.signature(), b.total, h.signature(), h.total, n + 1]);
  out.set(A, 20); out.set(H, 20 + A.length); out.set(pr, 20 + A.length + H.length); return out;
}
function* sub(it, a, z) { let r; while (!(r = it.next()).done) yield a + (z - a) * r.value; return r.value; }
export function parseBake(buf, b, h) {
  if (!buf || buf.byteLength < 20) return null; const H = new Uint32Array(buf.slice(0, 20));
  if (H[0] !== b.signature() || H[1] !== b.total || H[2] !== h.signature() || H[3] !== h.total || buf.byteLength !== 20 + (H[1] + H[3]) * 4 + H[4] * 8) return null;
  return { main: new Uint8Array(buf, 20, H[1] * 4), heli: new Uint8Array(buf, 20 + H[1] * 4, H[3] * 4), probes: new Uint8Array(buf, 20 + (H[1] + H[3]) * 4, H[4] * 8) };
}
export const dec = (v) => (v / 255) ** 2 * BAKE_MAX;
