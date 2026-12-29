// Helicópteros de reportagem: dois aparelhos que filmam a descida nos trechos abertos e um rasante por baixo do jogador no grande salto.
// 1) Campo de distância em volta de cada trecho aberto (sólidos da fase + malha montada) -> onde cabe um rotor.
// 2) Rota de filmagem por programação dinâmica: perto do jogador, à vista, sem cobrir a pista, sem atravessar nada.
// 3) Voo: o rotor só empurra ao longo do próprio eixo; para acelerar, frear ou virar o aparelho precisa inclinar.
import * as THREE from 'three';
import { Ground, flight, netAccel, G } from '../physics/dynamics.js';
import { createSim } from '../physics/sim.js';
import { makeBot } from '../physics/bot.js';
import { bodyGeometry, ballGeometry, rotorGeometry, rotorMaterial, paintAtlas, LIVERY, HELI_DIM, ROT_HZ } from './news-heli-model.js';

const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x, wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a)), tick = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });
const sway = (t, a, b, c) => Math.sin(t * a) * .5 + Math.sin(t * b + 1.7) * .32 + Math.sin(t * c + 4.1) * .18;
const NODE = 5, CLEAR = 10.5;            // passo da rota (m), folga mínima do centro do aparelho até qualquer sólido
const PASS = { v: 23, a: 6.5, lead: .32, sep: 3.4 }; // rasante: velocidade, aceleração, adiantamento sobre o jogador (s), folga entre pneus e pás (m)
const TOP = HELI_DIM.rotorY + .3;                   // ponta das pás acima da origem

// ---------- campo de distância ----------
async function distanceField(world, track, s0, s1, extra, breathe, margin = 78) {
  const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], own = track.nodes.filter((n) => n.s >= s0 - 5 && n.s <= s1 + 5); for (const n of own) { lo[0] = Math.min(lo[0], n.x); hi[0] = Math.max(hi[0], n.x); lo[1] = Math.min(lo[1], n.y); hi[1] = Math.max(hi[1], n.y); lo[2] = Math.min(lo[2], n.z); hi[2] = Math.max(hi[2], n.z); }
  for (const k of [0, 2]) { lo[k] -= margin; hi[k] += margin; } lo[1] -= 48; hi[1] += 40;
  let CELL = 3.5; while ((hi[0] - lo[0]) * (hi[1] - lo[1]) * (hi[2] - lo[2]) / CELL ** 3 > 6e5) CELL *= 1.06; // malha (m): cresce com o tamanho do trecho
  const n = lo.map((v, k) => Math.ceil((hi[k] - v) / CELL) + 1), [nx, ny, nz] = n, N = nx * ny * nz, d = new Float32Array(N).fill(1e6), id = (i, j, k) => (k * ny + j) * nx + i;
  const mark = (x, y, z) => { const i = Math.floor((x - lo[0]) / CELL), j = Math.floor((y - lo[1]) / CELL), k = Math.floor((z - lo[2]) / CELL); if (i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz) { const q = id(i, j, k); d[q] = 0; malha[q] = 1; } };
  const fill = (x0, y0, z0, x1, y1, z1) => { const A = [x0, y0, z0].map((v, k) => clamp(Math.floor((v - lo[k]) / CELL), 0, n[k])), B = [x1, y1, z1].map((v, k) => clamp(Math.ceil((v - lo[k]) / CELL), 0, n[k])); for (let k = A[2]; k < B[2]; k++) for (let j = A[1]; j < B[1]; j++) d.fill(0, id(A[0], j, k), Math.max(id(A[0], j, k), id(B[0], j, k))); };
  // visada: massa = corpos cheios (só células com o centro dentro); tapa = isso mais a malha, menos a vizinhança da pista (onde a própria câmera está)
  const massa = new Uint8Array(d.length); for (const q of world.solids || []) { fill(q.x0, q.y0, q.z0, q.x1, q.y1, q.z1); const A = [q.x0, q.y0, q.z0].map((v, k) => clamp(Math.round((v - lo[k]) / CELL), 0, n[k])), B = [q.x1, q.y1, q.z1].map((v, k) => clamp(Math.round((v - lo[k]) / CELL), 0, n[k])); for (let k = A[2]; k < B[2]; k++) for (let j = A[1]; j < B[1]; j++) massa.fill(1, id(A[0], j, k), Math.max(id(A[0], j, k), id(B[0], j, k))); }
  const antes = d.slice();
  for (let i = 0; i < track.nodes.length; i += 4) { const q = track.nodes[i], w = q.width / 2 + 1; if (q.type !== 'gap') fill(q.x - w, q.y - 14, q.z - w, q.x + w, q.y + 2, q.z + w); } // tablado e escoramento
  for (const c of track.sections) if (c.tag === 'heli-flip' && c.type !== 'gap') { const q = track.sample((c.s0 + c.s1) / 2, {}); fill(q.x - 15, q.y - 16, q.z - 15, q.x + 15, q.y + 14, q.z + 15); } // espaço da cambalhota
  const pista = new Uint8Array(d.length), malha = new Uint8Array(d.length); for (let i = 0; i < d.length; i++) pista[i] = antes[i] && !d[i] ? 1 : 0;
  const list = [], root = world.group; root.updateMatrixWorld(true); root.traverse((o) => { if (!o.isMesh || o.isInstancedMesh || !o.geometry?.attributes.position) return; for (let q = o; q; q = q.parent) if (/^(heli|ceu|rotor|gente|torres|torres-obra)$/.test(q.name) || /^(reportagem|cambalhota)/.test(q.name)) return; list.push(o); });
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); const box = new THREE.Box3();
  for (const o of list) { const p = o.geometry.attributes.position, ix = o.geometry.index, m = o.matrixWorld, T = ix ? ix.count : p.count, id3 = m.equals(new THREE.Matrix4()); if (!p.array) continue; o.geometry.boundingBox || o.geometry.computeBoundingBox(); box.copy(o.geometry.boundingBox).applyMatrix4(m); if (box.max.x < lo[0] || box.min.x > hi[0] || box.max.y < lo[1] || box.min.y > hi[1] || box.max.z < lo[2] || box.min.z > hi[2]) continue;
    const get = (v, i) => { i = ix ? ix.getX(i) : i; v.set(p.getX(i), p.getY(i), p.getZ(i)); if (!id3) v.applyMatrix4(m); };
    for (let t = 0; t < T; t += 3) { get(a, t); get(b, t + 1); get(c, t + 2);
      if (Math.max(a.x, b.x, c.x) < lo[0] || Math.min(a.x, b.x, c.x) > hi[0] || Math.max(a.y, b.y, c.y) < lo[1] || Math.min(a.y, b.y, c.y) > hi[1] || Math.max(a.z, b.z, c.z) < lo[2] || Math.min(a.z, b.z, c.z) > hi[2]) continue;
      const e = Math.sqrt(Math.max(a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a))), q = Math.min(220, Math.ceil(e / (CELL * .75))); mark(a.x, a.y, a.z); if (q < 2) continue;
      for (let i = 0; i <= q; i++) for (let j = 0; j <= q - i; j++) { const u = i / q, v = j / q, w = 1 - u - v; mark(a.x * w + b.x * u + c.x * v, a.y * w + b.y * u + c.y * v, a.z * w + b.z * u + c.z * v); }
      if (!(t % 1500)) await breathe(); } }
  for (const [x, y, z] of extra) mark(x, y, z);
  // chanfro 3D em duas passadas
  const nb = []; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if (k < 0 || (k === 0 && (j < 0 || (j === 0 && i < 0)))) nb.push([i, j, k, Math.sqrt(i * i + j * j + k * k)]);
  for (const s of [1, -1]) { for (let K = 0; K < nz; K++) { const k = s > 0 ? K : nz - 1 - K; await breathe(); for (let J = 0; J < ny; J++) { const j = s > 0 ? J : ny - 1 - J; for (let I = 0; I < nx; I++) { const i = s > 0 ? I : nx - 1 - I, q = id(i, j, k); let v = d[q]; if (!v) continue; for (const [x, y, z, w] of nb) { const A = i + x * s, B = j + y * s, C = k + z * s; if (A < 0 || B < 0 || C < 0 || A >= nx || B >= ny || C >= nz) continue; const e = d[id(A, B, C)] + w; if (e < v) v = e; } d[q] = v; } } } }
  // só vale o ar ligado ao céu aberto (o miolo oco dos prédios não conta)
  const ok = new Uint8Array(N), st = []; for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) for (const j of [0, ny - 1]) { const q = id(i, j, k); if (d[q] > 1.4) { ok[q] = 1; st.push(q); } }
  while (st.length) { const q = st.pop(), i = q % nx, j = (q / nx | 0) % ny, k = q / (nx * ny) | 0; for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) { const A = i + x, B = j + y, C = k + z; if (A < 0 || B < 0 || C < 0 || A >= nx || B >= ny || C >= nz) continue; const e = id(A, B, C); if (!ok[e] && d[e] > 1.4) { ok[e] = 1; st.push(e); } } }
  await breathe();
  // metros até o sólido mais próximo (interpolado); 0 dentro de prédio
  const cellAt = (i, j, k) => { i = clamp(i, 0, nx - 1); j = clamp(j, 0, ny - 1); k = clamp(k, 0, nz - 1); const q = id(i, j, k); return ok[q] ? d[q] : Math.min(d[q], .5); };
  const at = (x, y, z) => { const u = (x - lo[0]) / CELL - .5, v = (y - lo[1]) / CELL - .5, w = (z - lo[2]) / CELL - .5, i = Math.floor(u), j = Math.floor(v), k = Math.floor(w), a = u - i, b = v - j, c = w - k; let s = 0; for (let e = 0; e < 8; e++) { const A = e & 1, B = e >> 1 & 1, C = e >> 2; s += cellAt(i + A, j + B, k + C) * (A ? a : 1 - a) * (B ? b : 1 - b) * (C ? c : 1 - c); } return Math.max(0, s - .5) * CELL; };
  const solid = (x, y, z) => { const i = Math.floor((x - lo[0]) / CELL), j = Math.floor((y - lo[1]) / CELL), k = Math.floor((z - lo[2]) / CELL); return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && d[id(i, j, k)] === 0; };
  const clearSeg = (p, q, r) => { const L = p.distanceTo(q), n = Math.ceil(L / 4); for (let i = 0; i <= n; i++) { const t = n ? i / n : 0; if (at(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t, p.z + (q.z - p.z) * t) < r) return false; } return true; };
  const olha = (f) => (x, y, z) => { const i = Math.floor((x - lo[0]) / CELL), j = Math.floor((y - lo[1]) / CELL), k = Math.floor((z - lo[2]) / CELL); return i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && f(id(i, j, k)); }, tapa = olha((q) => massa[q] || (malha[q] && !pista[q])), denso = olha((q) => massa[q]);
  // visada livre de p até q, ignorando os metros junto ao jogador (ele sempre está encostado em alguma coisa)
  const sees = (p, q, skip = 7, solid = tapa) => { const L = p.distanceTo(q), dx = (q.x - p.x) / L, dy = (q.y - p.y) / L, dz = (q.z - p.z) / L; for (let t = 2; t < L - skip; t += 2.5) if (solid(p.x + dx * t, p.y + dy * t, p.z + dz * t)) return false; return true; };
  return { at, solid, clearSeg, sees, denso, size: n, cell: CELL, s0, s1 };
}

export async function createNewsHelis({ renderer, scene, track, world, sim, settings = {}, onProgress = () => {} }) {
  const low = /low|baix|econ/i.test(settings.quality || ''), group = new THREE.Group(); group.name = 'reportagem';
  const sunDir = world.sun?.dir?.clone() ?? new THREE.Vector3(.56, .616, .555).normalize(), key = []; world.group.traverse((o) => { if (o.isDirectionalLight && o.layers.mask & 1) key.push(o); });
  const sunE = key[0] ? new THREE.Color().copy(key[0].color).multiplyScalar(key[0].intensity) : new THREE.Color(5, 4.55, 3.85);

  // ---------- aparência ----------
  let env = null; const ceu = world.group.getObjectByName('ceu');
  if (ceu) { const s = new THREE.Scene(), q = ceu.clone(); q.material = ceu.material.clone(); q.material.fragmentShader = q.material.fragmentShader.replace('* 60.', '* 3.'); s.add(q); const g = new THREE.PMREMGenerator(renderer); env = g.fromScene(s, 0, 1, 200).texture; g.dispose(); q.material.dispose(); }
  const geo = [bodyGeometry(0), bodyGeometry(1)], ballG = ballGeometry(), rotG = [rotorGeometry(low), rotorGeometry(true)], size = low ? 512 : 1024;
  onProgress(.1); await tick(); const tx = await paintAtlas(LIVERY, { size, aniso: low ? 2 : 8 }); onProgress(.4);
  const mats = tx.maps.map((map) => new THREE.MeshStandardMaterial({ map, roughnessMap: tx.orm, metalnessMap: tx.orm, roughness: 1, metalness: 1, vertexColors: true, envMap: env, envMapIntensity: .78 }));

  // ---------- por onde dá para voar ----------
  const ground = new Ground(track), S = track.sections, L = track.length, hp = world.heli?.pos;
  let gi = S.findIndex((c) => c.type === 'gap' && c.tag === 'heli-under');
  if (gi < 0) S.forEach((c, i) => { if (c.type === 'gap' && c.zone !== 'inside' && (gi < 0 || c.length > S[gi].length)) gi = i; });
  const arc = []; for (const [i, w] of sim.profile.jumps) { const path = []; flight(ground, i, w.target, { path, dt: 1 / 60 }); for (let k = 0; k < path.length; k += 6) { const p = track.point(path[k].s, 0, {}); arc.push([p.x, path[k].y + 1, p.z, i]); } }
  let lazy = false, slice = 0; const breathe = async () => { if (performance.now() - slice < (lazy ? 3 : 30)) return; if (lazy) await new Promise((r) => setTimeout(r, 8)); else await tick(); slice = performance.now(); };
  // trechos abertos (interior curto no meio não interrompe a filmagem)
  const open = []; for (let s = 0; s <= L; s += NODE) { const o = world.interiorAt(s) < .5; const l = open[open.length - 1]; if (!o) continue; if (l && s - l.s1 <= 25) l.s1 = s; else open.push({ s0: s, s1: s }); }
  const segs = open.filter((o) => o.s1 - o.s0 >= 10), fields = [], arcs = arc.filter((a) => a[3] !== gi).map((a) => a.slice(0, 3)); let F = null; const passSeg = gi < 0 ? -1 : segs.findIndex((o) => S[gi].s0 >= o.s0 - 5 && S[gi].s0 <= o.s1 + 5);
  const fieldOf = async (k) => fields[k] ??= await distanceField(world, track, segs[k].s0, segs[k].s1, arcs, breathe, k === passSeg ? 96 : 78);

  // tempo previsto do jogador em cada ponto da pista (pedalando sem parar)
  const times = new Float32Array(Math.ceil(L) + 2); { let v = 7, t = 0; for (let s = 0; s < times.length; s++) { times[s] = t; const c = Math.min(L - .01, s); if (ground.isGap(c)) v = Math.max(v, sim.profile.jumps.get(ground.index(c))?.target || v); else v = Math.min(sim.profile.cap(c), Math.sqrt(Math.max(9, v * v + 2 * netAccel(v, ground.slope(c))))); t += 1 / Math.max(3, v); } }
  const timeAt = (s) => { s = clamp(s, 0, times.length - 1.001); const i = s | 0; return times[i] + (times[i + 1] - times[i]) * (s - i); };
  const eye = (s, o = new THREE.Vector3()) => { const n = track.point(clamp(s, 0, L), 0, {}), i = ground.index(clamp(s, 0, L)); let y = n.y; if (S[i].type === 'gap') { const a = S[i], u = (s - a.s0) / a.length; y = Math.max(y, a.y0 + (a.y1 - a.y0) * u * u); } return o.set(n.x, y + 1.6, n.z); };

  // rasante: escolhe onde, de que lado e em que ângulo cruza o voo do jogador
  function planPass() {
    if (gi < 0 || !F) return null; const g = S[gi], path = [], w = sim.profile.jumps.get(gi); flight(ground, gi, w.target, { path, dt: 1 / 120 }); let best = null;
    for (const clear of [9.5, 8, 7]) { for (const f of [.42, .5, .58, .66, .34, .74]) { const s = g.s0 + g.length * f, q = path.find((e) => e.s >= s); if (!q) continue; const p = track.point(s, 0, {}), h = track.sample(s, {}).heading;
        for (const dg of [118, -118, 105, -105, 92, -92, 132, -132, 78, -78]) { const a = h + dg * Math.PI / 180, dir = new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)), C = new THREE.Vector3(p.x, q.y - PASS.sep - TOP - 1.2, p.z);
          const run = PASS.v * PASS.v / (2 * PASS.a) + 6, W = C.clone().addScaledVector(dir, -run); W.y += 7; const E = C.clone().addScaledVector(dir, 46); E.y += 5; const M = C.clone().addScaledVector(dir, -run * .45); M.y += 2.4;
          if (F.at(C.x, C.y, C.z) < clear - 1.5 || !F.clearSeg(W, M, clear) || !F.clearSeg(M, C, clear - 1.5) || !F.clearSeg(C, E, clear - 1)) continue;
          const v = -Math.abs(f - .5) * 3 - Math.abs(Math.abs(dg) - 115) / 60 + Math.min(18, F.at(C.x, C.y, C.z)) / 12; if (!best || v > best.v) best = { v, s, dir, W, E, h, gap: g, gi, clear, T0: PASS.v / PASS.a }; } } if (best) break; }
    return best;
  }
  if (passSeg >= 0) F = await fieldOf(passSeg); onProgress(.7); const pass = planPass(); if (!pass) console.warn('reportagem: nenhum vão comporta o rasante');
  // ritmo real até o vão: um piloto de teste desce o trecho no simulador do jogo e deixa tempo e velocidade em cada metro
  const pace = { s0: 0, t: null, v: null }; if (pass) { const lip = pass.gap.s0, s0 = Math.max(0, Math.floor(track.checkpointBefore(Math.max(0, lip - 170)))), n = Math.ceil(lip - s0) + 1, tt = new Float32Array(n).fill(-1), vv = new Float32Array(n), q = createSim({ track, world: { heli: world.heli } }), play = makeBot(track, { skill: 'good' }); q.reset(Math.max(.1, s0)); let i = 0;
    for (; i < 120 * 90 && q.state.s < lip - .05; i++) { q.step(1 / 120, play(q.state, 1 / 120)); const k = Math.floor(q.state.s - s0); if (q.state.mode === 'ride' && k >= 0 && k < n) { tt[k] = i / 120; vv[k] = Math.max(2, q.state.vh); } if (!(i % 600)) await breathe(); }
    if (q.state.s >= lip - .05) { let last = i / 120, lv = Math.max(2, q.state.vh); for (let k = n - 1; k >= 0; k--) { if (tt[k] < 0 || tt[k] > last) { tt[k] = last - 1 / lv; vv[k] = lv; } last = tt[k]; lv = vv[k]; } Object.assign(pace, { s0, t: tt, v: vv }); } }

  // ---------- rotas de filmagem ----------
  const press = (s) => { const c = S[ground.index(clamp(s, 0, L))]; return c.press || c.filmagem || c.tag === 'filmagem' || c.type === 'gap'; };
  const AZ = [-165, -115, -75, -48, -30, -20, -11, 11, 20, 30, 48, 75, 115, 165].map((a) => a * Math.PI / 180);
  function candidates(s, role) {
    const p = eye(s), h = track.sample(s, {}).heading, out = [], A = [6, 14, 24, 36, 50].map((d) => eye(Math.min(L, s + d))), near = press(s);
    for (const az of AZ) for (const D of role ? [36, 50, 68] : [26, 36, 50]) for (const H of role ? [-8, 4, 10, 18] : [-6, 3, 7, 12]) {
      const x = p.x + Math.sin(h + az) * D, z = p.z - Math.cos(h + az) * D, y = p.y + H; if (F.at(x, y, z) < CLEAR) continue; const q = new THREE.Vector3(x, y, z), to = q.clone().sub(p), R = to.length(); to.divideScalar(R);
      let c = 0; const a = Math.abs(az) * 57.3, el = Math.atan2(H - 1, D) * 57.3, sees = F.sees(q, p); c += a < 16 ? 0 : a < 22 ? .5 : a < 34 ? 2 : a < 60 ? 3.6 : a < 100 ? 4.4 : 5.4; if (el > 9) c += (el - 9) * .32; if (!sees) c += 3.4; c += Math.abs(R - (near ? 27 : 36) - role * 18) / 18; c += Math.abs(H - 6 - role * 5) / 16;
      const half = Math.atan(6.4 / R); for (const t of A) { const e = t.clone().sub(p), g = e.length(); if (g < 3) continue; e.divideScalar(g); const an = Math.acos(clamp(e.dot(to), -1, 1)); if (an < half + .035) c += R < g + 12 ? 5 : 1.2; if (t.distanceTo(q) < 15) c += 8; } // não cobre a pista à frente
      if (hp && s < 70) { const dx = x - hp.x, dy = y - hp.y, dz = z - hp.z, u = Math.max(0, (dx * -.75 + dy * .42 + dz * .5)); if (Math.hypot(dx, dy, dz) < 30 || Math.hypot(dx + .75 * u, dy - .42 * u, dz - .5 * u) < 18) c += 30; } // saída do helicóptero da largada
      out.push({ p: q, c }); }
    return out.sort((m, n) => m.c - n.c).slice(0, 60);
  }
  async function route(seg, role, other) {
    const n = Math.max(2, Math.round((seg.s1 - seg.s0) / NODE) + 1), ss = Array.from({ length: n }, (_, i) => seg.s0 + (seg.s1 - seg.s0) * i / (n - 1)), cols = [];
    for (let i = 0; i < n; i++) {
      let c; if (role && pass) { const ds = ss[i] - pass.s, dt = timeAt(pass.s) - timeAt(ss[i]); if (dt >= 0 && dt < 7) c = [{ p: pass.W, c: 0 }]; else if (dt < 0 && dt > -1.7) c = [{ p: pass.E, c: 0 }]; }
      c ??= candidates(ss[i], role); if (other?.[i]) { const o = other[i]; c = c.map((q) => ({ p: q.p, c: q.c + (c.length > 1 ? Math.max(0, 34 - q.p.distanceTo(o)) * .22 : 0) })); }
      if (!c.length) c = cols[i - 1] ? cols[i - 1].map((q) => ({ p: q.p, c: q.c + 1 })) : [{ p: eye(ss[i]).add(new THREE.Vector3(0, 45, 0)), c: 9 }]; cols.push(c); await breathe();
    }
    let prev = cols[0].map((q) => q.c); const from = [null];
    for (let i = 1; i < n; i++) { const dt = Math.max(.15, timeAt(ss[i]) - timeAt(ss[i - 1])), A = cols[i - 1], B = cols[i], cur = [], fr = []; for (const b of B) { let m = 1e9, k = 0; for (let a = 0; a < A.length; a++) { const q = A[a].p.distanceTo(b.p), v = q / dt, w = prev[a] + q * .035 + (v > 13 ? ((v - 13) / 7) ** 2 : 0); if (w < m && (q < 7 || w + 25 < m || F.clearSeg(A[a].p, b.p, CLEAR - 3))) { m = w; k = a; } } if (m > 1e8) { m = Math.min(...prev) + 60; k = prev.indexOf(Math.min(...prev)); } cur.push(m + b.c); fr.push(k); } prev = cur; from.push(fr); await breathe(); }
    let k = prev.indexOf(Math.min(...prev)); const P = Array(n); for (let i = n - 1; i >= 0; i--) { P[i] = cols[i][k].p.clone(); if (i) k = from[i][k]; }
    const t = new THREE.Vector3(); for (let it = 0; it < 14; it++) for (let i = 1; i < n - 1; i++) { if (cols[i].length === 1) continue; t.copy(P[i - 1]).add(P[i + 1]).multiplyScalar(.5).lerp(P[i], .4); if (F.at(t.x, t.y, t.z) >= CLEAR) P[i].copy(t); }
    return { ss, P };
  }
  // o primeiro trecho fica pronto no carregamento; os outros são traçados em fatias curtas durante a abertura
  const routes = [[], []], trace = async (s, k) => { F = await fieldOf(k); const a = await route(s, 0), b = await route(s, 1, a.P); routes[0].push(a); routes[1].push(b); };
  if (segs.length) { await trace(segs[0], 0); lazy = true; } onProgress(.95);
  const ready = (async () => { for (let k = 1; k < segs.length; k++) await trace(segs[k], k); })().catch((e) => console.error(e));

  // ---------- aparelhos ----------
  const T1 = new THREE.Vector3(), T2 = new THREE.Vector3(), T3 = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), fr = new THREE.Frustum(), sph = new THREE.Sphere();
  const craft = [0, 1].map((i) => { const g = new THREE.Group(); g.name = 'reportagem' + i; const rm = rotorMaterial(sunDir, sunE), body = new THREE.Mesh(geo[0], mats[i]), ball = new THREE.Mesh(ballG, mats[i]), rotor = new THREE.Mesh(rotG[0], rm); body.receiveShadow = ball.receiveShadow = false; ball.position.set(...HELI_DIM.ball); rotor.renderOrder = 4; g.add(body, ball, rotor); group.add(g);
    return { i, g, body, ball, rotor, rm, pos: new THREE.Vector3(), vel: new THREE.Vector3(), acc: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), upV: new THREE.Vector3(), tgt: new THREE.Vector3(), tv: new THREE.Vector3(), yaw: 0, yawV: 0, phase: i * 1.3, t: i * 57, seg: -1, shown: true, see: true, inView: false, seeT: 0, lost: 0, lag: 0, u: null, ur: 0, along: null, look: new THREE.Quaternion(), fresh: true, dist: 99, inside: 0 }; });
  scene.add(group);
  let cutting = true, passOn = false; const player = new THREE.Vector3(), pv = new THREE.Vector3(), lastP = new THREE.Vector3(1e9, 0, 0);
  const segAt = (s) => { for (let k = 0; k < segs.length; k++) if (s <= segs[k].s1 + 12) return k; return segs.length - 1; };
  const spot = (r, s, o, dv) => { const { ss, P } = r, n = ss.length, u = clamp((s - ss[0]) / (ss[n - 1] - ss[0]) * (n - 1), 0, n - 1.0001), i = u | 0, f = u - i, a = P[Math.max(0, i - 1)], b = P[i], c = P[i + 1], d = P[Math.min(n - 1, i + 2)], h = (ss[n - 1] - ss[0]) / (n - 1);
    for (const k of ['x', 'y', 'z']) { const A = -a[k] + 3 * b[k] - 3 * c[k] + d[k], B = 2 * a[k] - 5 * b[k] + 4 * c[k] - d[k], C = c[k] - a[k]; o[k] = .5 * (((A * f + B) * f + C) * f + 2 * b[k]); if (dv) dv[k] = u >= n - 1.001 || s < ss[0] ? 0 : .5 * ((3 * A * f + 2 * B) * f + C) / h; } return o; };

  // quanto falta para o jogador estar em cima do ponto de cruzamento, e em que altura ele passa por lá
  const pred = { t: Infinity, y: 0, vy: 0, vh: 0 };
  function predict(state) {
    pred.t = Infinity; if (!pass || !(state.mode === 'ride' || (state.mode === 'paused'))) return; const g = pass.gap; let s = state.s, v = Math.max(2, state.speed), t = 0;
    if (s > pass.s + 30 || s < g.s0 - 150) return; let vh, vy, y;
    if (state.airborne && s >= g.s0) { vh = Math.max(4, state.vh); vy = state.vy; y = state.pos.y; } else {
      const a = pace.v, k0 = s - pace.s0; if (!a || k0 < 0) return; const nom = a[Math.min(a.length - 1, k0 | 0)], dv = state.airborne ? 0 : v - nom; // a diferença para o ritmo de referência some aos poucos
      for (let q = s; q < g.s0; q += 1) { v = Math.max(2, a[Math.min(a.length - 1, (q - pace.s0) | 0)] + dv * Math.exp((s - q) / 28)); t += Math.min(1, g.s0 - q) / v; }
      const w = sim.profile.jumps.get(pass.gi); v = clamp(v, w.vMin * 1.02, w.vMax); const m = ground.lipSlope(pass.gi), k = Math.sqrt(1 + m * m); vh = v / k; vy = v * m / k; y = g.y0; s = g.s0; }
    const dt = (pass.s - s) / vh; pred.t = t + dt; pred.y = y + vy * dt - G * dt * dt / 2; pred.vy = vy - G * dt; pred.vh = vh;
  }
  // altura do centro no cruzamento para a folga mínima pneu-pá ser PASS.sep enquanto o disco está sob o jogador
  function passHeight(h, d, tau) { const v = tau > pass.T0 ? PASS.v : Math.max(9, h.vel.dot(pass.dir)), off = tau > .12 && tau < pass.T0 ? 0 : clamp(tau + d / v, -1.2, 1.2), pn = pred.vh; let y = 1e9; // off = quanto o aparelho está adiantado em relação ao plano (s)
    for (let t = -.7; t <= .9; t += .04) { const dx = pn * t, w = PASS.v * (t + PASS.lead + off), hh = Math.hypot(Math.sin(pass.h) * dx - pass.dir.x * w, -Math.cos(pass.h) * dx - pass.dir.z * w); if (hh < HELI_DIM.rotorR + 1.6) y = Math.min(y, pred.y + pred.vy * t - G * t * t / 2); } return Math.max(S[pass.gi].y1 - 60, (y > 1e8 ? pred.y : y) - PASS.sep - TOP); }

  function guide(h, state, dt) { // -> alvo, velocidade do alvo, ganho
    const s = state.mode === 'menu' || state.mode === 'drop' ? 0 : state.s, want = segAt(s); let k = want; h.gain = 1; if (h.seg >= 0 && k !== h.seg && h.shown && h.inView && !h.jump) k = h.seg; // só troca de trecho quando ninguém está olhando
    const r = routes[h.i][k]; if (!r) { h.seg = -1; h.shown = false; h.tgt.copy(player).add(T1.set(0, 60, 0)); h.tv.set(0, 0, 0); return; }
    if (h.seg !== k) { h.seg = k; h.jump = true; h.u = null; }
    const vs = state.mode === 'ride' && s > segs[k].s0 ? state.vh : 0; 
    // segue a rota pelo próprio traçado: atrasado, o alvo espera por ele em vez de fugir (perseguir em linha reta cortaria quinas)
    const goal = clamp(s + vs * .4, r.ss[0], r.ss[r.ss.length - 1]); if (h.u == null || !dt) { h.u = goal; h.ur = vs; } else { const e = h.pos.distanceTo(spot(r, h.u, T1)), du = clamp(vs + (goal - h.u) * 1.4, -12, 34) * clamp(1 - (e - 7) / 9); h.ur = du; h.u = clamp(h.u + du * dt, r.ss[0], r.ss[r.ss.length - 1]); }
    h.lag = Math.abs(goal - h.u); spot(r, h.u, h.tgt, h.tv); h.tv.multiplyScalar(h.ur); { const m = h.tv.length(); if (m > 26) h.tv.multiplyScalar(26 / m); }
    h.along = null; if (h.i === 1 && pass) { const tau = pred.t - PASS.lead, T0 = pass.T0; passOn = false; h.passTau = Infinity;
      if (tau < 12 && tau > -2.1) { const run = PASS.v * T0 / 2, C = T1.copy(track.point(pass.s, 0, {})), d = T3.copy(h.pos).sub(C).dot(pass.dir); C.y = passHeight(h, d, tau); h.passTau = tau;
        if (dt && tau > .9 && !h.inView && T3.copy(h.pos).sub(C).setY(0).length() > 1) { const e = Math.min(T0, Math.max(0, T0 - tau)), x = -run + PASS.a * e * e / 2, w = PASS.a * e; T3.copy(C).addScaledVector(pass.dir, x); if (Math.hypot(h.pos.x - T3.x, h.pos.z - T3.z) > (tau > T0 + 2.5 ? 45 : 12)) { h.pos.copy(T3); h.pos.y += 7; h.vel.copy(pass.dir).multiplyScalar(w); h.acc.set(0, 0, 0); h.upV.set(0, 0, 0); h.yaw = Math.atan2(pass.dir.x, -pass.dir.z); h.yawV = 0; h.fresh = true; } } // atrasado e fora de quadro: assume a posição que deveria ter
        if (tau > T0) { h.tgt.copy(C).addScaledVector(pass.dir, -run); h.tgt.y += 7; h.tv.set(0, 0, 0); h.gain = tau < T0 + 1.5 ? 2 : 1.6; }
        else { passOn = true; h.gain = 4; const v = h.vel.dot(pass.dir), late = tau > .12 && (2 * (-d - v * tau)) / (tau * tau) > 27 && v * v / 18 < -d - 9; // não dá mais tempo: freia antes de cruzar
          h.along = late ? -9 : tau > .12 ? clamp(2 * (-d - v * tau) / (tau * tau), -14, 24) : clamp((PASS.v - v) * .8, -3, 3);
          const e = clamp(-d / run), up = d < 0 ? 7 * e * e * (3 - 2 * e) : Math.min(6, d * d * .0032); h.tgt.copy(C).addScaledVector(pass.dir, d); h.tgt.y += up; h.tv.copy(pass.dir).multiplyScalar(v); h.tv.y = d < 0 ? -42 * e * (1 - e) * v / run : Math.min(6, d * .0064 * v); } } }
  }
  function place(h, state) { // coloca já em voo, sem ninguém ver
    guide(h, state, 0); h.pos.copy(h.tgt); h.vel.copy(h.tv); h.acc.set(0, 0, 0); h.up.set(0, 1, 0); h.upV.set(0, 0, 0); T1.copy(player).sub(h.pos); h.yaw = Math.atan2(T1.x, -T1.z); h.yawV = 0; h.fresh = true; h.jump = false; }

  function fly(h, state, dt) { const F = fields[Math.max(0, h.seg)]; if (!F) { guide(h, state, dt); return; }
    h.t += dt; guide(h, state, dt); if (h.jump && (!h.shown || !h.inView)) { place(h, state); return; } h.jump = false;
    if (!passOn && !h.inView && (h.lag > 55 || h.pos.distanceToSquared(h.tgt) > 80 * 80)) { if ((h.lost += dt) > 1) { h.lost = 0; place(h, state); return; } } else h.lost = 0; // ficou longe demais fora de quadro: reaparece no posto
    // comando: posição e velocidade do alvo, vento, desvio de obstáculo e limite do rotor
    const kp = .85 * h.gain, kd = 1.75 * Math.sqrt(h.gain), rush = h.gain > 3, a = T2.copy(h.tgt).sub(h.pos); const far = a.length(); if (!rush && far > 26) a.multiplyScalar(26 / far); a.multiplyScalar(kp).addScaledVector(T3.copy(h.tv).sub(h.vel), kd);
    const gust = rush ? .35 : 1; a.x += sway(h.t, .71, 1.63, 2.9) * .75 * gust; a.z += sway(h.t + 9, .59, 1.37, 3.1) * .75 * gust; a.y += sway(h.t + 4, .83, 1.9, 2.3) * .5 * gust; if (h.along !== null) a.addScaledVector(pass.dir, h.along - a.dot(pass.dir));
    const cl = F.at(h.pos.x, h.pos.y, h.pos.z); if (cl < CLEAR - 1.5 && !passOn) { const e = 3, w = (CLEAR - 1.5 - cl) * 1.6; T3.set(F.at(h.pos.x + e, h.pos.y, h.pos.z) - F.at(h.pos.x - e, h.pos.y, h.pos.z), F.at(h.pos.x, h.pos.y + e, h.pos.z) - F.at(h.pos.x, h.pos.y - e, h.pos.z) + .5, F.at(h.pos.x, h.pos.y, h.pos.z + e) - F.at(h.pos.x, h.pos.y, h.pos.z - e)).normalize(); a.addScaledVector(T3, w); const vn = h.vel.dot(T3); if (vn < 0) a.addScaledVector(T3, -vn * 1.5); }
    if (!passOn || h.i === 0) { T3.copy(h.pos).sub(player); const d = T3.length(); if (d < 22 && d > .1) { T3.y = Math.max(T3.y, 2); T3.normalize(); a.addScaledVector(T3, (22 - d) * .9); const vn = h.vel.dot(T3) - pv.dot(T3); if (vn < 0) a.addScaledVector(T3, -vn * 1.2); } } // guarda distância de quem filma
    const H = Math.hypot(a.x, a.z), mh = rush ? 22 : 5.4, mv = rush ? 9 : 4; if (H > mh) { a.x *= mh / H; a.z *= mh / H; } a.y = clamp(a.y, -mv, mv);
    h.acc.lerp(a, 1 - Math.exp(-dt / (rush ? .07 : .22))); h.vel.addScaledVector(h.acc, dt); h.pos.addScaledVector(h.vel, dt);
    if (!passOn) { const c = F.at(h.pos.x, h.pos.y, h.pos.z); if (c < 7) { const e = 3; T3.set(F.at(h.pos.x + e, h.pos.y, h.pos.z) - F.at(h.pos.x - e, h.pos.y, h.pos.z), F.at(h.pos.x, h.pos.y + e, h.pos.z) - F.at(h.pos.x, h.pos.y - e, h.pos.z), F.at(h.pos.x, h.pos.y, h.pos.z + e) - F.at(h.pos.x, h.pos.y, h.pos.z - e)); if (T3.lengthSq() > .01) { T3.normalize(); h.pos.addScaledVector(T3, Math.min(7 - c, 9 * dt)); const vn = h.vel.dot(T3); if (vn < 0) h.vel.addScaledVector(T3, -vn); } } } // limite duro: desliza ao longo do obstáculo
    // nunca encosta: se o jogador (caindo, por exemplo) chega perto demais, o aparelho cede espaço
    T1.copy(h.pos).sub(player); const dh = Math.hypot(T1.x, T1.z), gap = player.y - h.pos.y - TOP; if (dh < HELI_DIM.rotorR + 1.5 && gap < 2.2 && gap > -5) { h.pos.y -= Math.min(2.2 - gap, 30 * dt); h.vel.y = Math.min(h.vel.y, state.vy || 0); }
    // o eixo do rotor aponta para a soma de aceleração, peso e arrasto; a fuselagem segue como pêndulo
    const v = h.vel.length(); T3.copy(h.acc).addScaledVector(h.vel, .03 + v * .0012); T3.y = Math.max(T3.y + G, 7); { const h2 = Math.hypot(T3.x, T3.z), lim = T3.y * (rush ? .72 : .58); if (h2 > lim) { T3.x *= lim / h2; T3.z *= lim / h2; } } T3.x += sway(h.t * 1.7, 1.1, 2.7, 4.3) * .16; T3.z += sway(h.t * 1.7 + 3, .9, 2.3, 4.9) * .16; T3.normalize();
    const w = 5.2; h.upV.addScaledVector(T1.copy(T3).sub(h.up), w * w * dt).multiplyScalar(Math.exp(-2 * .62 * w * dt)); h.up.addScaledVector(h.upV, dt).normalize();
    // nariz: em velocidade acompanha o voo, pairando se volta para o jogador (de três quartos, a câmera alcança o resto)
    T1.copy(player).sub(h.pos); const ap = Math.atan2(T1.x, -T1.z), av = Math.atan2(h.vel.x, -h.vel.z), sp = Math.hypot(h.vel.x, h.vel.z), side = h.i ? -.55 : .55, want = passOn ? Math.atan2(pass.dir.x, -pass.dir.z) : ap + side + clamp((sp - 5) / 11) * wrap(av - ap - side) * .72; h.yawV += (clamp(wrap(want - h.yaw) * 1.5, -.95, .95) - h.yawV) * (1 - Math.exp(-dt / .45)); h.yaw += (h.yawV + sway(h.t, .43, 1.1, 2.1) * .07) * dt;
  }
  function pose(h, dt) {
    T1.set(-Math.sin(h.yaw), 0, Math.cos(h.yaw)); // +Z do aparelho (para trás)
    T2.crossVectors(h.up, T1).normalize(); T1.crossVectors(T2, h.up); M.makeBasis(T2, h.up, T1); h.g.quaternion.setFromRotationMatrix(M); const b = Math.sin(h.t * 61) * .004; h.g.position.copy(h.pos); h.g.position.y += b; h.g.updateMatrixWorld();
    // bola giroestabilizada: aponta para o jogador no mundo, com leve atraso do operador
    h.ball.getWorldPosition(T3); M.lookAt(T3, T1.copy(player).setY(player.y + 1), Y); Q.setFromRotationMatrix(M); if (h.fresh) h.look.copy(Q); else h.look.slerp(Q, 1 - Math.exp(-dt / .12)); h.ball.quaternion.copy(h.g.quaternion).invert().multiply(h.look); h.fresh = false;
    h.phase = (h.phase + dt * ROT_HZ * TAU) % (TAU * 30); h.rm.uniforms.uA.value = h.phase; h.rm.uniforms.uT.value = h.t; }

  function update(dt, state, camera) {
    const live = state.mode !== 'paused', e = camera.matrixWorld.elements; player.set(state.pos.x, state.pos.y, state.pos.z); const jumped = lastP.distanceTo(player) > 25; if (dt > 0 && !jumped) pv.copy(player).sub(lastP).divideScalar(dt); else pv.set(0, 0, 0); lastP.copy(player);
    if (live) predict(state); if (cutting || jumped) for (const h of craft) { h.seg = -1; place(h, state); h.shown = false; h.seeT = 0; } cutting = false;
    const FC = fields[segAt(state.s)]; player.s = state.s; const inn = world.interiorAt(state.s) * (state.mode === 'menu' || state.mode === 'drop' ? 0 : 1); M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); fr.setFromProjectionMatrix(M); const px = 2 * Math.tan(camera.fov * Math.PI / 360) / 900; T1.set(e[12], e[13], e[14]); const cam = T1.clone();
    for (const h of craft) {
      if (live) { const n = Math.max(1, Math.ceil(dt / .02)); for (let k = 0; k < n; k++) fly(h, state, dt / n); } pose(h, live ? dt : 0);
      h.dist = h.pos.distanceTo(cam); if ((h.seeT -= dt) <= 0) { h.seeT = .12; h.see = !!FC && FC.sees(h.pos, cam, 6, FC.denso); }
      // some nos interiores assim que nenhuma janela o mostra; volta só quando o jogador está saindo
      sph.set(h.pos, 8); const inView = h.inView = fr.intersectsSphere(sph) && h.see; if (inn > .6) { if (!inView || h.dist > 120) h.shown = false; } else h.shown = h.seg >= 0; h.inside = inn;
      h.g.visible = h.shown && fr.intersectsSphere(sph) && h.dist < 900; const far = h.dist > (low ? 34 : 62); h.body.geometry = geo[+far]; h.rotor.geometry = rotG[+far]; h.ball.visible = !far; h.rm.uniforms.uPx.value = px; if (scene.fog) { h.rm.uniforms.uHaze.value.copy(scene.fog.color); h.rm.uniforms.uFog.value = scene.fog.density ?? .00026; }
    }
  }
  onProgress(1);
  return { env, sunDir, sunE, group, craft, update, cut() { cutting = true; }, pass, routes, segs, fields, ready, pace, segAt, get field() { return fields[segAt(player.s ?? 0)]; }, player, playerVel: pv, get passing() { return passOn; }, get eta() { return pred.t; } };
}
