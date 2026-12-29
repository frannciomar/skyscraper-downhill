// Robô que joga só com as entradas de um dedo ({down, x, y}), com atraso de reação e mão imperfeita.
// Serve para a fase conferir a pista inteira no simulador de verdade.
import { createSim } from './sim.js';
import { createBus } from '../core/events.js';
import { PHYS_HZ } from '../core/config.js';
import { freeLat } from './dynamics.js';

// skill: 'hold' (só segura, sem virar) | 'novice' | 'good' | 'tricks' (good + manobra em todo salto)
const SKILL = { novice: { delay: 0.26, k: 0.45, d: 0.9, noise: 0.22, look: 0.45 }, good: { delay: 0.14, k: 0.7, d: 1.2, noise: 0.05, look: 0.5 } };
export function makeBot(track, { skill = 'novice', seed = 1 } = {}) {
  const P = skill === 'hold' ? null : SKILL[skill] || SKILL.good, wild = skill === 'tricks';
  let rnd = (seed * 9301 + 49297) % 233280, n = 0, nT = 0, oi = 0, goal = 0, pop = 0, aimed = null, air = false, g = 0; const q = [], inp = { down: true, x: 0, y: 0 }, a = {};
  const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
  return (state, dt) => {
    if (!P) return inp;
    if (wild) {
      if (state.airborne && !air) g++;
      air = state.airborne;
      if (air) { // arrasta e volta ao centro a tempo
        const on = state.airTime > 0.15 && state.airLeft > 0.45, t = on ? 1 : 0, dir = [[1, 0], [-1, 0], [0, -1], [0, 1]][g % 4];
        inp.x += (t * dir[0] - inp.x) * Math.min(1, dt * 12); inp.y += (t * dir[1] - inp.y) * Math.min(1, dt * 12); q.length = 0; return inp;
      }
      inp.y = 0;
    }
    track.sample(state.s, a); const psi = Math.atan2(Math.sin(state.heading - a.heading), Math.cos(state.heading - a.heading));
    const h0 = a.heading; track.sample(state.s + Math.max(3, state.vh * P.look), a);
    // obstáculos: escolhe a passagem livre com antecedência; viga de ponta a ponta = agacha e solta (pulo)
    const O = track.obstacles || []; while (oi > 0 && O[oi - 1].s1 > state.s - 0.6) oi--; while (oi < O.length && O[oi].s1 <= state.s - 0.6) oi++;
    let to = 0; const o = O[oi], half = a.width / 2;
    if (o && o.s0 - state.s < Math.max(6, state.vh * 1.7)) { // quem balança: mira onde ele vai estar
      const f = freeLat(o, half, o.move ? state.lat : 0, state.time + Math.max(0, (o.s - state.s) / Math.max(3, state.vh)), 0.3 + P.noise + (o.move ? 0.25 : 0));
      if (f === f) to = f; else if (o.full) { const d = (o.s0 - state.s - 1.1) / Math.max(3, state.vh); if (!(aimed === o && pop > 0) && d < 0.48 && d > -0.05) { aimed = o; pop = 0.34 + (rand() - 0.5) * P.noise * 0.3; } }
    }
    goal += (to - goal) * Math.min(1, dt * 5);
    if (pop > 0) { pop -= dt; inp.y = pop > 0 ? 1 : 0; } else inp.y = 0;
    nT -= dt; if (nT <= 0) { nT = 0.35 + rand() * 0.4; n = (rand() * 2 - 1) * P.noise; }
    q.push(state.airborne ? 0 : (a.heading - h0) * 0.9 - (state.lat - goal) * P.k - psi * P.d + n);
    const lag = Math.round(P.delay / dt); while (q.length > lag + 1) q.shift();
    inp.x = q.length > lag ? Math.max(-1, Math.min(1, q[0])) : 0;
    return inp;
  };
}

export function rideTrack(track, { heli, skill = 'novice', seed = 1, maxTime = 1200, maxFalls = 60, bot, onStep } = {}) {
  const bus = createBus(), dt = 1 / PHYS_HZ, sim = createSim({ track, world: { heli }, bus });
  const r = { finished: false, time: 0, falls: 0, crashes: [], jumps: [], tricks: [], scrapes: 0, steps: 0, maxSpeed: 0, maxLat: 0 };
  let off = null;
  bus.on('crash', (e) => r.crashes.push({ reason: e.obstacle || e.reason, s: +sim.state.s.toFixed(1), t: +sim.state.time.toFixed(2) }));
  bus.on('takeoff', (e) => { off = { s: sim.state.s, gap: e.gap, t: sim.state.time, drop: sim.state.mode === 'drop' }; });
  bus.on('land', (e) => { if (off) r.jumps.push({ s: off.drop ? 'heli' : +off.s.toFixed(1), gap: off.gap, airTime: +(sim.state.time - off.t).toFixed(2), landS: +sim.state.s.toFixed(1), strength: +e.strength.toFixed(2), impact: +e.impact.toFixed(1) }); off = null; });
  bus.on('trickLand', (e) => r.tricks.push(e.name));
  bus.on('scrape', () => r.scrapes++); bus.on('step', () => r.steps++);
  const play = bot || makeBot(track, { skill, seed });
  sim.reset(0); sim.startDrop();
  while (sim.state.mode !== 'finish' && sim.state.time < maxTime && r.crashes.length < maxFalls) {
    sim.step(dt, play(sim.state, dt)); onStep?.(sim.state, sim);
    if (sim.state.mode === 'ride') { r.maxSpeed = Math.max(r.maxSpeed, sim.state.speed); r.maxLat = Math.max(r.maxLat, Math.abs(sim.state.lat)); }
  }
  r.finished = sim.state.mode === 'finish'; r.time = +sim.state.time.toFixed(2); r.falls = r.crashes.length; r.maxSpeed = +r.maxSpeed.toFixed(1); r.maxLat = +r.maxLat.toFixed(2);
  return r;
}
