// Leis da pilotagem, sem estado: chão analítico, aceleração, balística, perfis de velocidade.
// O simulador (sim.js) e o validador de saltos (validate.js) usam exatamente estas funções.
import { G, BIKE } from '../core/config.js';
export { G };

export const TUNE = {
  vMaxFlat: 21,          // acima disto (75 km/h) o pedal não empurra mais e o ar segura
  vMaxAll: 28,           // teto absoluto do freio automático
  pedalMax: 4.6,         // aceleração máxima ao pedalar (m/s²)
  pedalPower: 36,        // potência específica: a = P / v
  boost: 3.0,            // ajuda invisível quando está abaixo do necessário para o próximo salto
  dragK: 0.0032, roll: 0.22,
  brakeMax: 8.5, brakeDelay: 0.15, brakeRise: 0.7,
  comfortBrake: 5,       // desaceleração que o perfil de velocidade supõe antes de curva/salto
  curveLat: 9.5,         // aceleração lateral que define a velocidade segura da curva
  gripLat: 13.5,
  shortForgive: 0.45,    // chegou até isto abaixo da borda: sobe com um tranco
  softLand: 6, hardLand: 12, crashLand: 16.5, // m/s perpendiculares ao chão
  follow: 0.42, straighten: 1.2, attract: 0.075, // ajudas de direção: parte da curva feita sozinha, volta ao rumo, volta à linha
  halfBody: 0.34, halfBar: 0.39, // meia-largura do corpo (folga que a ajuda procura) e do guidão (o que de fato encosta)
  bodyLo: 0.3, bodyHi: 1.45,      // faixa de altura da bike e do piloto que bate em grade, rede e parede (m acima das rodas)
  wallHard: 3.2,         // velocidade lateral contra a barreira que derruba (m/s); abaixo disto é raspão
  trickMinAir: 0.7,      // voo previsto mais curto que isto ignora manobras (s)
  trickCrash: 0.6,       // pose mais aberta que isto no pouso derruba
  hop: 3.35,             // impulso vertical do pulo no plano (m/s): ~0,57 m de altura
  halfHit: 0.27, graze: 0.17, // meia-largura da bike contra obstáculos; sobreposição que ainda é só um raspão
  crestHop: 4.5,         // quebra de inclinação (m/s) que faz a bike decolar sem vão
};
const WB_F = -BIKE.frontWheel[2], WB_R = BIKE.rearWheel[2], WR = BIKE.wheelR;

export class Ground {
  constructor(track) {
    this.track = track; this.sec = track.sections; this.i = 0; this.length = track.length;
  }
  index(s) {
    const S = this.sec; let i = this.i;
    while (i < S.length - 1 && s >= S[i].s1) i++;
    while (i > 0 && s < S[i].s0) i--;
    return (this.i = i);
  }
  section(s) { return this.sec[this.index(s)]; }
  isGap(s) { return this.section(s).type === 'gap'; }
  // altura do chão (degraus exatos)
  h(s) {
    s = clamp(s, 0, this.length);
    const c = this.section(s); return secY(c, (s - c.s0) / c.length);
  }
  // inclinação dy/ds; escada = inclinação média
  slope(s) { s = clamp(s, 0, this.length); const c = this.section(s); return secSlope(c, (s - c.s0) / c.length); }
  kappa(s) { const c = this.section(clamp(s, 0, this.length)); return c.angle ? c.angle * Math.PI / 180 / c.length : 0; }
  lipSlope(i) { return i > 0 ? secSlope(this.sec[i - 1], 1) : 0; }
  // altura do contato de uma roda (o raio do pneu passa por cima da quina do degrau)
  wheel(s, from) {
    const c = this.section(clamp(s, 0, this.length));
    if (c.type === 'gap') { // roda sobre o vão: prolonga o chão de onde a bike está
      const b = this.section(from);
      if (b.type === 'gap') return c.y0;
      return s > from ? b.y1 + secSlope(b, 1) * (s - b.s1) : b.y0 + secSlope(b, 0) * (s - b.s0);
    }
    const near = c.type === 'stairs' || this.section(clamp(s - 0.5, 0, this.length)).type === 'stairs' || this.section(clamp(s + 0.5, 0, this.length)).type === 'stairs';
    if (!near) return this.h(s);
    let m = -1e9;
    for (let k = -4; k <= 4; k++) {
      const d = k / 4 * WR * 0.96, q = s + d;
      if (q < 0 || q > this.length || this.isGap(q)) continue;
      m = Math.max(m, this.h(q) - (WR - Math.sqrt(WR * WR - d * d)));
    }
    return m;
  }
  front(s) { return this.wheel(s + WB_F, s); }
  rear(s) { return this.wheel(s - WB_R, s); }
}
export const WHEELBASE = WB_F + WB_R, FRONT = WB_F, REAR = WB_R;

export const stairCount = (c) => Math.max(1, Math.round(c.length / 0.8));
// Mesmo perfil de track.js (testado contra ele em tests/run.mjs)
function secY(c, t) {
  const d = c.drop || 0, r = c.rise || 0;
  if (c.type === 'ramp') return c.y0 + r * t * t - d * t;
  if (c.type === 'stairs') { const n = stairCount(c); return c.y0 - d * Math.min(1, Math.floor(t * n + 1e-6) / n); }
  if (c.type === 'landing') return c.y0 - d * (1 - (1 - t) * (1 - t));
  return c.y0 - d * t;
}
function secSlope(c, t) {
  const d = c.drop || 0, r = c.rise || 0, L = c.length;
  if (c.type === 'ramp') return (2 * r * t - d) / L;
  if (c.type === 'landing') return -2 * d * (1 - t) / L;
  return -d / L;
}

// Obstáculos: lista ordenada em track.obstacles [{ s, s0, s1, lat, w, h, y, move, full }] (ver README).
export const obstacleLat = (o, time) => o.move ? o.lat + o.move.amp * Math.sin(6.28318 * time / o.move.T + (o.move.ph || 0)) : o.lat;
// Lateral mais próxima de `lat` em que a bike passa pelo obstáculo sem encostar (NaN = não há: tem de saltar).
export function freeLat(o, half, lat, time, room = 0.12) {
  if (o.full) return NaN;
  const c = obstacleLat(o, time), r = o.w / 2 + TUNE.halfHit + room, lim = half - TUNE.halfBody, L = c - r, R = c + r;
  if (lat <= L || lat >= R) return lat;
  const okL = L >= -lim, okR = R <= lim; if (!okL && !okR) return NaN;
  return !okR || (okL && lat - L <= R - lat) ? L : R;
}

export const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
export const pedalAccel = (v) => Math.min(TUNE.pedalMax, TUNE.pedalPower / Math.max(v, 1)) * clamp(TUNE.vMaxFlat + 1 - v, 0, 1);
export const resist = (v) => v > 0.02 ? TUNE.roll + TUNE.dragK * v * v + Math.max(0, v - TUNE.vMaxFlat) * 0.5 : 0;
// aceleração ao longo do chão, pedalando
export const netAccel = (v, slope) => pedalAccel(v) - resist(v) - G * slope / Math.sqrt(1 + slope * slope);

// Voo a partir da borda do vão `gi` com velocidade v (ao longo da rampa). Sem arrasto.
// -> { ok, short, s, y, t, vh, vy, impact (m/s perpendicular ao chão), speed (depois do pouso), peak, under }
export function flight(ground, gi, v, { pop = 0, path = null, dt = 1 / 480 } = {}) {
  const gap = ground.sec[gi], m = ground.lipSlope(gi), k = Math.sqrt(1 + m * m);
  const vh = v / k; let vy = v * m / k + pop, s = gap.s0, y = gap.y0, t = 0, peak = y;
  const res = (o) => ({ t, s, y, vh, vy, peak: peak - gap.y0, ...o });
  if (vh < 0.05) return res({ ok: false, short: true, under: Infinity });
  while (t < 12) {
    const y0 = y, s0 = s;
    vy -= G * dt; y += vy * dt; s += vh * dt; t += dt; if (y > peak) peak = y;
    if (path) path.push({ s, y, t });
    if (s < gap.s1) continue;
    if (s0 < gap.s1) { // cruza a borda de chegada
      const f = (gap.s1 - s0) / (s - s0), ye = y0 + (y - y0) * f;
      if (ye < gap.y1) return res({ ok: false, short: true, under: gap.y1 - ye, s: gap.s1 });
    }
    if (s >= ground.length) return res({ ok: false, short: false });
    const c = ground.section(s);
    if (c.type === 'gap') { if (y < Math.min(c.y0, c.y1) - 1) return res({ ok: false, short: true, under: 1, over: true }); continue; }
    if (y <= ground.h(s)) {
      const a = ground.slope(s), q = Math.sqrt(1 + a * a);
      return res({ ok: true, short: false, impact: Math.max(0, (vh * a - vy) / q), speed: (vh + vy * a) / q, over: c !== ground.sec[gi + 1] });
    }
  }
  return res({ ok: false, short: true, under: Infinity });
}

// Janela de velocidade do salto na borda.
export function jumpWindow(ground, gi) {
  const next = ground.sec[gi + 1], gap = ground.sec[gi];
  if (gap.dead) return { vMin: Infinity, vIdeal: Infinity, vMax: 0, dead: true }; // vão sem pouso (caminho errado)
  const bis = (lo, hi, f) => { for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2; if (f(m)) hi = m; else lo = m; } return hi; };
  const vMin = bis(0.3, 45, (v) => { const f = flight(ground, gi, v, { dt: 1 / 240 }); return !f.short || f.over; });
  if (!next || vMin > 44) return { vMin: Infinity, vIdeal: Infinity, vMax: 0 };
  const aim = gap.s1 + clamp(next.length * 0.3, 1.2, 5);
  const vIdeal = Math.max(vMin * 1.06, bis(vMin, 45, (v) => { const f = flight(ground, gi, v, { dt: 1 / 240 }); return f.s >= aim; }));
  // mais rápido que isto: passa da recepção ou o tranco derruba
  let end = next.s1; // recepção = trecho seguinte e os que continuam no mesmo rumo
  if (next.type !== 'landing') for (let i = gi + 2; i < ground.sec.length && !['gap', 'turn', 'ramp'].includes(ground.sec[i].type); i++) end = ground.sec[i].s1;
  const vMax = bis(vMin, 45, (v) => { const f = flight(ground, gi, v, { dt: 1 / 240 }); return !f.ok || f.s > end || f.impact > TUNE.hardLand; });
  return { vMin, vIdeal, vMax: Math.max(vMax, vMin) };
}

const lipCap = (w) => w.dead ? TUNE.vMaxAll : Math.min(TUNE.vMaxAll, w.target * 1.03, Math.max(w.target, w.vMax));

// Perfis ao longo da pista: cap(s) = teto que o "piloto automático" de freio respeita;
// req(s) = velocidade mínima para ainda chegar ao próximo salto só pedalando; jumps = janelas.
export function speedProfile(track, ground = new Ground(track)) {
  const ds = 0.25, N = Math.ceil(track.length / ds) + 1, S = ground.sec;
  const cap = new Float32Array(N), req = new Float32Array(N), jumps = new Map();
  for (let i = 0; i < S.length; i++) if (S[i].type === 'gap') {
    const w = jumpWindow(ground, i); if (w.dead) { w.target = 0; jumps.set(i, w); continue; }
    const lo = w.vMin * 1.05, hi = Math.max(lo, w.vMax * 0.98);
    w.target = clamp(S[i].speed || w.vIdeal, lo, hi); jumps.set(i, w);
  }
  let c = TUNE.vMaxAll, r = 0;
  for (let k = N - 1; k >= 0; k--) {
    const s = Math.min(k * ds, track.length - 1e-6), i = ground.index(s), sec = S[i];
    if (sec.type === 'gap') { const t = jumps.get(i).target; c = lipCap(jumps.get(i)); r = Number.isFinite(t) ? t : 0; cap[k] = c; req[k] = r; continue; }
    const m = ground.slope(s), len = ds * Math.sqrt(1 + m * m);
    const kap = Math.abs(ground.kappa(s));
    let lim = TUNE.vMaxAll;
    if (kap > 1e-4) lim = Math.min(lim, Math.sqrt(TUNE.curveLat / kap));
    if (sec.vmax) lim = Math.min(lim, sec.vmax);
    c = Math.min(lim, Math.sqrt(c * c + 2 * TUNE.comfortBrake * len));
    r = Math.sqrt(Math.max(0, r * r - 2 * netAccel(Math.max(r, 1), m) * len));
    cap[k] = c; req[k] = r;
  }
  const at = (A) => (s) => { const x = clamp(s / ds, 0, N - 1.001), i = x | 0, f = x - i; return A[i] + (A[Math.min(i + 1, N - 1)] - A[i]) * f; };
  // cap não pode "vazar" a exigência pós-vão para antes dele: perto da borda usa o valor da esquerda
  const capI = at(cap);
  return { ds, cap: (s) => { const i = ground.index(s); return S[i].type !== 'gap' && s > S[i].s1 - ds && S[i + 1]?.type === 'gap' ? lipCap(jumps.get(i + 1)) : capI(s); }, req: at(req), jumps };
}
