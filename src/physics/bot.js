// Robô que joga só com as entradas de um dedo ({down, x, y}), com atraso de reação e mão imperfeita.
// Serve para a fase conferir a pista inteira no simulador de verdade.
import { createSim } from './sim.js';
import { createBus } from '../core/events.js';
import { PHYS_HZ } from '../core/config.js';

// skill: 'hold' (só segura, sem virar) | 'novice' | 'good' | 'tricks' (good + manobra em todo salto)
const SKILL = { novice: { delay: 0.26, k: 0.45, d: 0.9, noise: 0.22, look: 0.45 }, good: { delay: 0.14, k: 0.7, d: 1.2, noise: 0.05, look: 0.5 } };
export function makeBot(track, { skill = 'novice', seed = 1 } = {}) {
  const P = skill === 'hold' ? null : SKILL[skill] || SKILL.good, wild = skill === 'tricks';
  let rnd = (seed * 9301 + 49297) % 233280, n = 0, nT = 0, air = false, g = 0; const q = [], inp = { down: true, x: 0, y: 0 }, a = {};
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
    nT -= dt; if (nT <= 0) { nT = 0.35 + rand() * 0.4; n = (rand() * 2 - 1) * P.noise; }
    q.push(state.airborne ? 0 : (a.heading - h0) * 0.9 - state.lat * P.k - psi * P.d + n);
    const lag = Math.round(P.delay / dt); while (q.length > lag + 1) q.shift();
    inp.x = q.length > lag ? Math.max(-1, Math.min(1, q[0])) : 0;
    return inp;
  };
}

export function rideTrack(track, { heli, skill = 'novice', seed = 1, maxTime = 400, maxFalls = 25, bot, onStep } = {}) {
  const bus = createBus(), dt = 1 / PHYS_HZ, sim = createSim({ track, world: { heli }, bus });
  const r = { finished: false, time: 0, falls: 0, crashes: [], jumps: [], tricks: [], scrapes: 0, steps: 0, maxSpeed: 0, maxLat: 0 };
  let off = null;
  bus.on('crash', (e) => r.crashes.push({ reason: e.reason, s: +sim.state.s.toFixed(1), t: +sim.state.time.toFixed(2) }));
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
