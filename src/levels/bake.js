// Luz assada por etapa. Arquivo burj-bake/<etapa>.bin = [assinatura, nVértices, bytes das amostras, nSondas] u32 + amostras distintas
// (ver Builder.samples) + 8 bytes por sonda (cima rgb, sol, baixo rgb, 0), uma sonda a cada PROBE m de pista da etapa.
// heli.bin tem o mesmo formato, com uma sonda só (a do piloto na porta).
import { Baker, BAKE_MAX } from './kit/builder.js';
export const PROBE = 2;
const HEAD = 16, enc = (v) => Math.round(255 * Math.sqrt(Math.min(1, v / BAKE_MAX)));
export const dec = (v) => (v / 255) ** 2 * BAKE_MAX;
export const probeRange = (st) => { const a = Math.floor(st.s0 / PROBE), z = Math.ceil(st.s1 / PROBE); return [a, z - a + 1]; };
export function stagePoints(track, k) {
  const [a, n] = probeRange(track.stages[k]), at = (t, s) => { const p = t.raw(Math.min(t.length - .01, s)); return [p.x, p.y + 1.15, p.z]; };
  return [...Array.from({ length: n }, (_, i) => at(track, (a + i) * PROBE)), ...track.branches.filter((b) => b.stage === k).flatMap((b) => Array.from({ length: branchProbes(b) }, (_, i) => at(b.track, i * PROBE)))]; }
// as sondas dos caminhos errados vêm depois das da prova, na ordem de track.branches
export const branchProbes = (b) => Math.ceil(b.track.length / PROBE) + 1;
export function branchProbeStart(track, b) { let o = probeRange(track.stages[b.stage])[1]; for (const q of track.branches) { if (q === b) return o; if (q.stage === b.stage) o += branchProbes(q); } return o; }

export function* bakePart(b, points, sky, o) {
  const it = b.samples(sky, o); let r; while (!(r = it.next()).done) yield r.value * .96;
  const B = new Baker(b, sky, o.rays, o.bounces), out = new Uint8Array(HEAD + r.value.length + points.length * 8), P = out.subarray(HEAD + r.value.length);
  new Uint32Array(out.buffer, 0, 4).set([b.signature(), b.total, r.value.length, points.length]); out.set(r.value, HEAD);
  points.forEach(([x, y, z], i) => { const C = B.cube(x, y, z); for (let c = 0; c < 3; c++) { const side = (C[0][c] + C[1][c] + C[4][c] + C[5][c]) / 4; P[i * 8 + c] = enc(C[2][c] * .6 + side * .4); P[i * 8 + 4 + c] = enc(C[3][c] * .6 + side * .4); } P[i * 8 + 3] = C[6] * 255; });
  return out;
}
// null = o arquivo não corresponde à geometria
export function parsePart(buf, b) {
  if (!buf || buf.byteLength < HEAD) return null; const H = new Uint32Array(buf.slice(0, HEAD)); if (H[0] !== b.signature() || H[1] !== b.total || buf.byteLength !== HEAD + H[2] + H[3] * 8) return null;
  const rgba = b.expand(new Uint8Array(buf, HEAD, H[2])); return rgba && { rgba, probes: new Uint8Array(buf.slice(HEAD + H[2])) };
}

// ---------------------------------------------------------------- empacota a geometria em vetores prontos para a placa de vídeo
const LIN = new Uint8Array(256).map((_, i) => Math.round(255 * Math.pow(i / 255, 2.2)));
export function pack(b, rgba) {
  const out = [], move = []; let o = 0;
  for (const c of b.list) {
    const n = c.count, p = new Float32Array(c.p), nn = new Int8Array(n * 4), col = new Uint8Array(n * 4), uv = new Float32Array(c.uv), idx = n > 65535 ? new Uint32Array(c.idx) : new Uint16Array(c.idx), bake = rgba.slice(o, o + n * 4); o += n * 4;
    let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
    for (let i = 0; i < n; i++) { const a = i * 3, q = i * 4; for (let k = 0; k < 3; k++) { nn[q + k] = Math.round(Math.max(-1, Math.min(1, c.n[a + k])) * 127); col[q + k] = LIN[Math.max(0, Math.min(255, c.col[a + k] | 0))]; } col[q + 3] = 255; const x = p[a], y = p[a + 1], z = p[a + 2]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2; let r2 = 0; for (let a = 0; a < n * 3; a += 3) r2 = Math.max(r2, (p[a] - cx) ** 2 + (p[a + 1] - cy) ** 2 + (p[a + 2] - cz) ** 2);
    out.push({ key: c.key, mat: c.mat, detail: c.detail, group: c.group, level: c.level, sphere: [cx, cy, cz, Math.sqrt(r2)], p, n: nn, uv, col, bake, idx }); move.push(p.buffer, nn.buffer, uv.buffer, col.buffer, bake.buffer, idx.buffer);
    c.p = c.n = c.uv = c.col = c.probe = c.idx = null;
  }
  return { chunks: out, move };
}
