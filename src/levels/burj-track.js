// Traçado da fase 1 (Burj Khalifa em obra): trechos, saltos calculados por balística e o "tubo"
// de espaço livre que nenhuma geometria sólida pode invadir.
import { Track, STEP } from '../track/track.js';
import { G } from '../core/config.js';

export const START_Y = 605;
export const FLOOR = 4;              // pé-direito de piso a piso

// Um salto = rampa + vão + pouso. `total` é o desnível entre o piso de saída e o de chegada.
// `margin` é a folga vertical (m) com que o arco na velocidade de projeto passa sobre a borda do pouso.
function jump({ v, len, rise, gap, total, land, margin = 0.75, ...o }) {
  const slope = 2 * rise / len, cos2 = 1 / (1 + slope * slope);
  const arc = slope * gap - G * gap * gap / (2 * v * v * cos2);
  const gapDrop = +(margin - arc).toFixed(3);
  const landDrop = +(total + rise - gapDrop).toFixed(3);
  if (landDrop < 0.15) throw new Error('salto sem pouso inclinado: ' + (o.tag || ''));
  const base = { width: o.width || 4, zone: o.zone || 'outside', block: o.block, tag: o.tag };
  return [
    { ...base, type: 'ramp', length: len, rise, surface: o.rampSurface || 'wood', checkpoint: false },
    { ...base, type: 'gap', length: gap, drop: gapDrop, speed: v, zone: o.gapZone || base.zone, surface: 'wood' },
    { ...base, type: 'landing', length: land, drop: landDrop, surface: o.landSurface || 'wood', width: (o.landWidth || base.width + 1), block: o.landBlock || base.block, zone: o.landZone || base.zone },
  ];
}
const S = (length, o = {}) => ({ type: 'straight', length, ...o });
const T = (angle, radius, o = {}) => ({ type: 'turn', angle, radius, ...o });
const E = (o = {}) => ({ type: 'stairs', length: 12, drop: 4, surface: 'concrete', width: 3.4, ...o });
const on = (block, zone, list) => list.flat().map((c) => ({ ...c, block: c.block || block, zone: c.zone || zone }));

export function sections() {
  return [
    // ---- laje do topo (ala norte), a céu aberto
    ...on('roof', 'sky', [
      S(12, { surface: 'wood', width: 5, tag: 'plataforma' }),
      { type: 'landing', length: 24, drop: 5, surface: 'wood', width: 5, tag: 'rolagem' },
      S(10, { width: 5 }),
      T(28, 18, { width: 4.5 }), T(-28, 18, { width: 4.5 }),
      S(6, { width: 4.5 }),
      jump({ v: 10.5, len: 4.5, rise: 0.6, gap: 8.5, total: 4, land: 10, width: 4, zone: 'sky', tag: 'topo' }),
      S(10, { width: 4.5 }),
      T(90, 10, { width: 4.5 }),
      S(5, { width: 4, checkpoint: true }),
      E({ tag: 'boca', width: 3.4 }),
    ]),
    // ---- torre A, por dentro: 592 -> 584
    ...on('A', 'inside', [
      S(15, { walls: true, width: 3, tag: 'corredor1' }),
      T(90, 9, { width: 4.5 }),
      S(6, { width: 4, surface: 'dirt', tag: 'sala1' }),
      T(-40, 8, { width: 3.6, tag: 'chicane', surface: 'dirt' }), T(40, 8, { width: 3.6, tag: 'chicane', surface: 'dirt' }),
      S(8, { width: 4 }),
      T(90, 9, { width: 4.5 }),
      S(8, { width: 4 }),
      E({ walls: true, width: 3.2, tag: 'escada1' }),
      S(8, { width: 4, surface: 'dirt' }),
      T(90, 9, { width: 4.5, checkpoint: true }),
      S(22, { walls: true, width: 2.8, tag: 'nucleo' }),
      jump({ v: 10, len: 3.5, rise: 0.4, gap: 7, total: 4, land: 9, width: 3.6, tag: 'shaft', margin: 0.6 }),
      S(8, { width: 4 }),
      T(90, 9, { width: 4.5, surface: 'carpet' }),
      S(8, { width: 4.2, surface: 'carpet', tag: 'salao' }),
      jump({ v: 8.5, len: 2.6, rise: 0.45, gap: 3.6, total: 0, land: 4.5, width: 3.6, margin: 0.35, tag: 'mesa' }),
      S(20, { width: 4.2, surface: 'carpet', tag: 'salao' }),
      jump({ v: 11.5, len: 4.5, rise: 0.7, gap: 13, total: 8, land: 18, width: 4, gapZone: 'sky', landZone: 'sky', landBlock: 'B', tag: 'janela' }),
    ]),
    // ---- andaimes entre as alas, a céu aberto (576)
    ...on('B', 'sky', [
      S(12, { width: 3, surface: 'metal', tag: 'passarela', checkpoint: true, walls: true }),
      T(45, 16, { width: 3.2, surface: 'wood', walls: true }),
      S(14, { width: 3, surface: 'metal', tag: 'viga', walls: true }),
      T(45, 16, { width: 3.2, surface: 'wood', walls: true }),
      jump({ v: 11, len: 4.5, rise: 0.7, gap: 10, total: 4, land: 12, width: 3.4, landBlock: 'C', landZone: 'inside', tag: 'entradaC' }),
    ]),
    // ---- torre C, por dentro: 572 -> 564
    ...on('C', 'inside', [
      S(8, { width: 4 }),
      T(90, 9, { width: 4.5, surface: 'dirt' }),
      S(16, { walls: true, width: 3, tag: 'corredor2', checkpoint: true }),
      E({ walls: true, width: 3.2, tag: 'escada2' }),
      S(8, { width: 4 }),
      T(-90, 9, { width: 4.5 }),
      S(5, { width: 3.6, tag: 'formas' }),
      T(35, 8, { width: 3.4, tag: 'chicane' }), T(-35, 8, { width: 3.4, tag: 'chicane' }),
      S(12, { width: 3.6, surface: 'wood', tag: 'formas' }),
      jump({ v: 10.5, len: 3.5, rise: 0.4, gap: 7.5, total: 4, land: 9, width: 3.8, tag: 'laje', margin: 0.6 }),
      S(8, { width: 4 }),
      T(-90, 9, { width: 4.5 }),
      S(24, { width: 4, surface: 'dirt', tag: 'vidros', checkpoint: true }),
    ]),
    // ---- terraços escalonados, em ritmo: 564 -> 540
    ...on('E1', 'sky', [
      jump({ v: 12.4, len: 5, rise: 0.9, gap: 14, total: 8, land: 16, width: 4.2, block: 'C', landBlock: 'E1', tag: 'ritmo1' }),
      S(10, { width: 4.5 }),
      jump({ v: 12.4, len: 5, rise: 0.9, gap: 14, total: 8, land: 16, width: 4.2, block: 'E1', landBlock: 'E2', tag: 'ritmo2' }),
      S(10, { width: 4.5, block: 'E2' }),
      jump({ v: 13.5, len: 5.5, rise: 1.1, gap: 17, total: 8, land: 18, width: 4.2, block: 'E2', landBlock: 'E3', tag: 'ritmo3', margin: 1 }),
      S(10, { width: 4.5, block: 'E3', checkpoint: true }),
      T(-60, 16, { width: 4.5, block: 'E3' }),
      S(6, { width: 4, block: 'E3' }),
    ]),
    // ---- lança de guindaste e salto de prédio para prédio (22 m)
    ...on('crane', 'sky', [
      S(28, { width: 3, surface: 'metal', tag: 'lanca', walls: true }),
      jump({ v: 13.8, len: 6, rise: 1.1, gap: 22, total: 16, land: 26, width: 3, landWidth: 5.5, rampSurface: 'metal', landBlock: 'D', tag: 'predio', margin: 1.6 }),
    ]),
    // ---- torre vizinha D: 524 -> 516
    ...on('D', 'inside', [
      S(12, { width: 4.5, checkpoint: true }),
      T(-90, 9, { width: 4.5 }),
      S(14, { width: 4, surface: 'dirt', tag: 'sala2' }),
      T(-30, 8, { width: 3.4, tag: 'chicane' }), T(30, 8, { width: 3.4, tag: 'chicane' }), S(3, { width: 3.4 }),
      E({ walls: true, width: 3.2, tag: 'escada3' }),
      T(90, 9, { width: 4.5 }),
      S(20, { walls: true, width: 2.8, tag: 'escuro' }),
      jump({ v: 10.5, len: 3.5, rise: 0.4, gap: 7.5, total: 4, land: 9, width: 3.8, tag: 'laje2', margin: 0.6 }),
      S(8, { width: 4 }),
      T(90, 9, { width: 4.5, surface: 'carpet' }),
      S(22, { width: 4.2, surface: 'carpet', tag: 'ultima', checkpoint: true }),
    ]),
    // ---- salto-assinatura
    ...on('F', 'sky', [
      S(34, { width: 4, drop: 9, surface: 'wood', tag: 'embalo' }),
      jump({ v: 17.4, len: 8, rise: 1.5, gap: 38, total: 36, land: 40, width: 4, landWidth: 8, landBlock: 'G', tag: 'assinatura', margin: 2.8 }),
      S(26, { width: 7, block: 'G', tag: 'chegada', zone: 'outside' }),
      S(40, { width: 7, block: 'G', tag: 'finish', zone: 'outside' }),
    ]),
  ];
}

export function buildTrack() { return new Track(sections(), { startY: START_Y, startPos: [0, 0], startHeading: 0 }); }

// Lista os saltos com tudo que a balística precisa.
export function jumps(track) {
  const out = [];
  track.sections.forEach((c, i) => {
    if (c.type !== 'gap') return;
    const r = track.sections[i - 1], l = track.sections[i + 1];
    const slope = r.type === 'ramp' ? (2 * (r.rise || 0) - (r.drop || 0)) / r.length : 0;
    out.push({ i, tag: c.tag, s0: c.s0, s1: c.s1, y0: c.y0, y1: c.y1, v: c.speed, slope, land: l, landEnd: l.s1 });
  });
  return out;
}
// Voa a partir do lábio com velocidade v; devolve onde toca o chão (s) e a folga na borda do pouso.
export function fly(track, j, v, cb) {
  const c = Math.cos(Math.atan(j.slope)), vx = v * c, vy = vx * j.slope;
  const n = {};
  let edge = null;
  for (let t = 0; t < 8; t += 1 / 240) {
    const s = j.s0 + vx * t, y = j.y0 + vy * t - G * t * t / 2;
    cb?.(s, y);
    if (s >= j.s1) {
      track.sample(s, n);
      if (edge === null) edge = y - j.y1;
      if (y <= n.y) return { ok: edge >= -0.35 && s < j.landEnd - 1, s, t, edge, vImpact: vy - G * t, slope: n.slope };
    } else if (y < j.y1 - 12) return { ok: false, s, t, edge: y - j.y1 };
  }
  return { ok: false };
}

// Tubo livre: para cada nó { x, z, lo, hi, r, s }. Nada sólido pode entrar em [lo, hi] a menos de r do nó.
export const HEAD = 2.75;             // altura livre sobre o chão (capacete + folga)
export function clearance(track) {
  const tubes = track.nodes.map((n) => ({ x: n.x, z: n.z, s: n.s, type: n.type, heading: n.heading,
    lo: n.y + 0.03, hi: n.y + HEAD, r: n.width / 2 + 0.3, ground: n.type !== 'gap' }));
  const at = (s) => { let lo = 0, hi = tubes.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tubes[m].s <= s) lo = m; else hi = m; } return lo; };
  for (const j of jumps(track)) {
    const first = at(j.s0);
    for (let k = first; k < tubes.length && tubes[k].type === 'gap'; k++) { tubes[k].lo = Infinity; tubes[k].hi = -Infinity; tubes[k].r += 0.5; }
    // do mais lento que ainda chega ao bem mais rápido que o projeto
    for (const f of [0.86, 1, 1.15, 1.3]) {
      fly(track, j, j.v * f, (s, y) => {
        const k0 = at(s);
        for (const k of [k0, Math.min(tubes.length - 1, k0 + 1)]) {
          const q = tubes[k];
          q.hi = Math.max(q.hi, y + HEAD);
          if (q.type === 'gap') q.lo = Math.min(q.lo, y - 0.35);
        }
      });
    }
  }
  return tubes;
}
export class TubeIndex {
  constructor(tubes, cell = 4) {
    this.tubes = tubes; this.cell = cell; this.map = new Map();
    for (const t of tubes) { const k = this.key(Math.floor(t.x / cell), Math.floor(t.z / cell)); (this.map.get(k) || this.map.set(k, []).get(k)).push(t); }
  }
  key(i, j) { return i * 100003 + j; }
  // nós (placas orientadas de ~0,5 m x largura) que tocam o retângulo orientado na faixa y0..y1 (teste de eixos separados)
  query(cx, cz, ux, uz, hu, hv, y0, y1, extra = 0) {
    const R = Math.hypot(hu, hv) + 5.2 + extra, c = this.cell, out = [];
    for (let i = Math.floor((cx - R) / c); i <= Math.floor((cx + R) / c); i++)
      for (let j = Math.floor((cz - R) / c); j <= Math.floor((cz + R) / c); j++)
        for (const t of this.map.get(this.key(i, j)) || []) {
          if (t.hi <= y0 || t.lo >= y1) continue;
          const dx = t.x - cx, dz = t.z - cz, L = 0.27 + extra, r = t.r + extra;
          const fx = Math.sin(t.heading), fz = -Math.cos(t.heading), c1 = Math.abs(fx * ux + fz * uz), s1 = Math.abs(-fx * uz + fz * ux);
          if (Math.abs(dx * ux + dz * uz) > hu + L * c1 + r * s1) continue;
          if (Math.abs(-dx * uz + dz * ux) > hv + L * s1 + r * c1) continue;
          if (Math.abs(dx * fx + dz * fz) > L + hu * c1 + hv * s1) continue;
          if (Math.abs(-dx * fz + dz * fx) > r + hu * s1 + hv * c1) continue;
          out.push(t);
        }
    return out;
  }
}
