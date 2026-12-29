// Simulador da pilotagem: 120 passos/s, sem DOM (roda em node). A bike vive em (s, lat) na pista e em y livre no ar.
// Mapa semi-aberto: a prova e cada caminho errado são pistas (Track). `cur` é aquela em que a bike está; por dentro, state.s é a distância NELA.
// Quem lê de fora vê sempre state.s no caminho certo; track.detour (track.js) diz às outras partes onde a bike está de fato.
import { Ground, speedProfile, flight, pedalAccel, resist, clamp, TUNE, G, FRONT, REAR, stairCount, WHEELBASE, obstacleLat, freeLat } from './dynamics.js';
import { respawnSpeed } from './validate.js';
import { MAX_LIVES } from '../core/config.js';

const ROUGH = { concrete: 0.14, wood: 0.34, metal: 0.28, carpet: 0.05, dirt: 0.55, stone: 0.65, sand: 0.45 };
const SLOW = { sand: 0.9, dirt: 0.35, carpet: 0.25, stone: 0.15 }; // resistência extra (m/s²)
const lerp = (a, b, f) => a + (b - a) * f;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (dt, tau) => 1 - Math.exp(-dt / tau);
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const NONE = { down: false, x: 0, y: 0 };

export function createSim({ track, world = {}, bus = { emit() {} }, store = null }) {
  const route = (trk, branch) => { const g = new Ground(trk); return { trk, branch, ground: g, prof: speedProfile(trk, g), S: trk.sections, L: trk.length, OBS: trk.obstacles || [] }; };
  const main = route(track, null), subs = (track.branches || []).map((b) => route(b.track, b));
  let cur, trk, ground, prof, S, L, OBS, endS, bs = 0; const use = (r) => { cur = r; ({ trk, ground, prof, S, L, OBS } = r); endS = r.branch?.join != null ? L + 0.5 : L - 1; };
  use(main); track.detour = null;
  const node = {}, P0 = {}, P1 = {}, detour = { branch: null, s: 0, bs: 0 };
  const fin = S.find((c) => c.tag === 'finish');
  const finishS = fin ? fin.s0 : L - Math.min(25, L * 0.3);
  const bestKey = 'best:' + (track.id || 'burj');

  const state = {
    mode: 'menu', s: 0, lat: 0, speed: 0, pos: { x: 0, y: 0, z: 0 }, heading: 0, steer: 0, lean: 0, pitch: 0,
    airborne: false, airTime: 0, vy: 0, groundY: 0, height: 0, compression: 0.25, surface: 'concrete', zone: 'outside',
    roughness: 0, pedaling: false, braking: false, impact: 0, progress: 0, crouch: 0, yawRate: 0, time: 0,
    trick: { name: '', dir: 1, amount: 0, spin: 0 },
    overVoid: false, vh: 0, airLeft: 0, crashReason: null, crashTime: 0, dropPhase: null,
    lives: MAX_LIVES, falls: 0, branch: null,
  };
  const api = { state, result: null, finishS, profile: main.prof, reset, startDrop, pause, resume, step };
  const trick = state.trick;

  let psi, v, y, comp, compV, offT, grace, popT, popPow, lastX, lastY, airPlan, scrapeT, scraping, steerIn,
    refX, refY, rateX, rateY, want, trickLock, done, mercy,
    cpDone, falls, failStreak, failCp, crash, held, drop, lastStep, bumpCell, lastSec, oi, touch, lost, pub;

  function clear() {
    psi = 0; v = 0; y = 0; comp = 0.25; compV = 0; offT = 0; grace = 1.2; popT = 0; popPow = 0; lastX = lastY = 0;
    airPlan = null; scrapeT = 0; scraping = 0; steerIn = 1; crash = null; lastStep = null; bumpCell = -1; lastSec = -1; oi = 0; touch = null;
    refX = refY = rateX = rateY = 0; want = ''; trickLock = false; done = [];
    use(main); track.detour = null; state.branch = null; lost = null; bs = pub = 0;
    Object.assign(trick, { name: '', dir: 1, amount: 0, spin: 0 });
    Object.assign(state, { lat: 0, steer: 0, lean: 0, pitch: 0, airborne: false, airTime: 0, airLeft: 0, vy: 0, impact: 0, crouch: 0, yawRate: 0,
      braking: false, pedaling: false, crashReason: null, crashTime: 0, overVoid: false });
  }
  const firstRun = () => { cpDone = 0; falls = 0; state.falls = 0; state.lives = MAX_LIVES; failStreak = 0; failCp = -1; mercy = 1; state.time = 0; pub = 0; held = null; drop = null; };

  function heli() {
    const h = world.heli;
    if (h?.pos) return { pos: h.pos, heading: h.heading || 0, landS: clamp(h.landS ?? 8, 1, main.L - 1), door: h.doorDist ?? 2.2, speed: h.landSpeed ?? 9 };
    const n = track.raw(0, {}); // sem helicóptero (testes): 12 m acima do começo
    return { pos: { x: n.x, y: n.y + 12, z: n.z }, heading: n.heading, landS: Math.min(9, main.L / 2), door: 2.2, speed: 9 };
  }

  function reset(s = 0) {
    clear(); firstRun(); api.result = null;
    if (s > 0) { respawnAt(s); return; } // atalho de teste: começa rolando em s
    state.mode = 'menu'; state.s = 0; state.speed = state.vh = 0; state.progress = 0;
    placeHeli(); bs = 0;
  }
  function placeHeli() {
    const h = heli(); state.dropPhase = null;
    state.pos.x = h.pos.x; state.pos.y = h.pos.y; state.pos.z = h.pos.z;
    state.heading = h.heading; state.groundY = h.pos.y; state.height = 0; state.surface = 'metal'; state.zone = 'sky'; state.roughness = 0;
  }
  function respawnAt(s) {
    clear();
    s = clamp(s, 0, L - 1);
    if (ground.isGap(s)) s = ground.section(s).s1;
    s = Math.min(s + REAR + 0.05, L - 1);
    state.s = s; v = respawnSpeed(prof, s, track); y = ground.h(s);
    state.mode = 'ride'; state.dropPhase = null; state.speed = state.vh = v;
    contact(0, true); place(); bs = s;
  }

  // tombos 1 e 2: de novo no começo do percurso, rolando na laje onde o helicóptero deixa a bike, com o embalo do pouso
  function restart() {
    const h = heli(); respawnAt(h.landS); cpDone = 0; state.progress = clamp(state.s / finishS, 0, 1);
    v = Math.max(v, Math.min(Math.max(h.speed, prof.req(state.s)), Math.max(4, prof.cap(state.s)))); state.speed = state.vh = v; lastSec = ground.index(state.s);
  }

  // ---------- bifurcações ----------
  // quem escuta um evento já lê o estado como no fim do passo: state.s no caminho certo e o desvio atualizado
  function publish() { const b = cur.branch; state.s = pub = Math.max(pub, outer(bs)); detour.branch = b; detour.s = state.s; detour.bs = bs; track.detour = detour; }
  function say(name, data) { if (cur === main) { track.detour = null; bus.emit(name, data); return; } const s = bs = state.s; publish(); bus.emit(name, data); if (cur !== main && state.s === detour.s) state.s = s; }
  const PUBLIC = 12; // num beco, state.s para de avançar pouco depois da saída: o que vem adiante na pista não vale para quem se perdeu
  const outer = (s) => { // na boca (e na volta) os dois caminhos correm lado a lado; no meio, proporção direta
    const b = cur.branch, a = b.at + b.openM; if (s < b.open) return b.at + Math.max(0, s) * b.openM / b.open; if (b.join == null) return a + Math.min(s - b.open, Math.max(1, PUBLIC - b.openM));
    const e = L - (b.merge || 0), z = b.join - (b.mergeM || 0); return s > e ? z + (Math.min(s, L) - e) * (b.mergeM || 0) / (b.merge || 1) : a + (z - a) * (s - b.open) / (e - b.open);
  };
  // Saiu da faixa pela lateral: há piso do outro caminho ali? Então a bike passa para ele, no mesmo ponto e no mesmo rumo do mundo.
  function cross(s) {
    const tryTo = (to, guess, ok) => {
      const n = trk.raw(s, P0), hd = n.heading + psi, x = n.x + Math.cos(n.heading) * state.lat, z = n.z + Math.sin(n.heading) * state.lat, p = to.trk.project(x, z, clamp(guess, 0, to.L), P1); if (!ok(p.s) || Math.abs(p.off) > .05) return false;
      const q = to.trk.raw(p.s, P0); if (q.type === 'gap' || Math.abs(p.lat) - q.width / 2 > Math.min(.45, Math.abs(state.lat) - n.width / 2 - .02) || Math.abs(q.y - n.y) > .4) return false; // na cunha entre os dois pisos vale o mais perto
      use(to); state.s = p.s; state.lat = p.lat; psi = clamp(wrap(hd - q.heading), -.8, .8); lastSec = -1; bumpCell = -1; lastStep = null; oi = 0; touch = null; return true;
    };
    if (cur === main) {
      for (const r of subs) { const b = r.branch, B = b.track.length;
        if (s >= b.at && s <= b.at + b.openM + 1 && tryTo(r, s - b.at, (q) => q <= b.open + 1)) return true;
        if (b.join != null && b.mergeM && s >= b.join - b.mergeM - 1 && s <= b.join && tryTo(r, B - (b.join - s), (q) => q >= B - b.merge - 1)) return true; }
      return false;
    }
    const b = cur.branch;
    if (s <= b.open + 1 && tryTo(main, b.at + s, (q) => q >= b.at - .5 && q <= b.at + b.openM + 1)) return true;
    return b.join != null && b.merge > 0 && s >= L - b.merge - 1 && tryTo(main, b.join - (L - s), (q) => q <= b.join + 1);
  }
  // na boca da bifurcação ninguém escolhe pelo jogador: a ajuda de curva e de linha cai para `aid`
  const atFork = (s) => { const aid = (b) => b.aid ?? 0.3; if (cur !== main) return s < cur.branch.open ? aid(cur.branch) : 1; for (const r of subs) if (r.branch.straight && s >= r.branch.at && s < r.branch.at + r.branch.openM) return aid(r.branch); return 1; };
  function track_() { // fim do passo: publica state.s no caminho certo e avisa quando não há mais volta
    if (cur === main) { track.detour = null; state.branch = lost = null; bs = pub = state.s; return; }
    const b = cur.branch; bs = state.s;
    if (!lost && state.mode === 'ride' && bs > b.open + .5 && !(b.join != null && b.merge > 0 && bs > L - b.merge)) { lost = b.id; state.branch = b.id; say('wrongway', { id: b.id }); }
    publish(); state.progress = clamp(state.s / finishS, 0, 1);
  }

  // ---------- salto do helicóptero ----------
  function startDrop() {
    if (state.mode !== 'menu') return;
    const h = heli(), P = track.point(h.landS, 0, {}), n = track.raw(h.landS, {});
    const hx = Math.sin(h.heading), hz = -Math.cos(h.heading);
    const D = { x: h.pos.x + hx * h.door, y: h.pos.y, z: h.pos.z + hz * h.door };
    P.y = ground.h(h.landS);
    const T = Math.sqrt(2 * Math.max(0.5, D.y - P.y) / G), dist = Math.hypot(P.x - D.x, P.z - D.z);
    const ve = clamp(dist / T, 1.5, 7);
    drop = { h, D, P, n, T, ve, roll: clamp(2 * h.door / ve, 0.6, 1.4), t: 0, hx, hz, tx: Math.sin(n.heading), tz: -Math.cos(n.heading),
      slope: ground.slope(h.landS), from: { x: h.pos.x, y: h.pos.y, z: h.pos.z } };
    drop.vl = Math.min(Math.max(h.speed, prof.req(h.landS)), Math.max(4, prof.cap(h.landS)));
    state.mode = 'drop'; state.dropPhase = 'roll'; state.time = 0;
    say('drop');
  }
  function stepDrop(dt, inp) {
    const d = drop; d.t += dt; state.s = 0; state.pedaling = !!inp.down;
    if (d.t < d.roll) { // rola até a porta, acelerando
      const f = d.t / d.roll, x = f * f;
      state.pos.x = lerp(d.from.x, d.D.x, x); state.pos.y = d.D.y; state.pos.z = lerp(d.from.z, d.D.z, x);
      state.speed = state.vh = 2 * d.h.door / d.roll * f; state.groundY = d.D.y; state.height = 0;
      state.pitch += (-0.12 * clamp(f * 5 - 4, 0, 1) - state.pitch) * ease(dt, 0.08);
      springs(dt, 0);
      return;
    }
    if (state.dropPhase === 'roll') { state.dropPhase = 'fall'; state.airborne = true; state.overVoid = true; state.airTime = 0; say('takeoff', { speed: d.ve, airTime: d.T, gap: true }); }
    const T = d.T, t = Math.min(d.t - d.roll, T), u = t / T;
    // horizontal: Hermite (sai com a velocidade da porta, chega com a da pista); vertical: queda livre real
    const h00 = 2 * u ** 3 - 3 * u * u + 1, h10 = (u ** 3 - 2 * u * u + u) * T, h01 = 1 - h00, h11 = (u ** 3 - u * u) * T;
    const ox = state.pos.x, oz = state.pos.z, vl = d.vl * Math.cos(Math.atan(d.slope));
    state.pos.x = h00 * d.D.x + h10 * d.ve * d.hx + h01 * d.P.x + h11 * vl * d.tx;
    state.pos.z = h00 * d.D.z + h10 * d.ve * d.hz + h01 * d.P.z + h11 * vl * d.tz;
    state.vy = -2 * (d.D.y - d.P.y) / (T * T) * t; state.pos.y = d.D.y + state.vy * t / 2;
    state.vh = Math.hypot(state.pos.x - ox, state.pos.z - oz) / dt; state.speed = Math.hypot(state.vh, state.vy);
    const sm = u * u * (3 - 2 * u), hd = d.h.heading + wrap(d.n.heading - d.h.heading) * sm;
    state.yawRate = wrap(hd - state.heading) / dt; state.heading = hd;
    state.pitch += (lerp(-0.42, Math.atan(d.slope), Math.min(1, u * 1.25)) - state.pitch) * ease(dt, 0.16);
    state.airTime = t; state.airLeft = T - t; state.groundY = d.P.y; state.height = Math.max(0, state.pos.y - d.P.y);
    springs(dt, -1);
    if (t >= T) {
      const impact = -state.vy / Math.sqrt(1 + d.slope * d.slope), pitch = state.pitch, tm = state.time;
      clear(); state.s = d.h.landS; v = d.vl; y = d.P.y; state.mode = 'ride'; state.time = tm; state.pitch = pitch;
      state.dropPhase = null; drop = null; grace = 1.6;
      thump(clamp(impact / 15, 0.55, 1), impact);
      contact(dt); place();
    }
  }

  function pause() { if (['ride', 'crash', 'drop'].includes(state.mode)) { held = state.mode; state.mode = 'paused'; } }
  function resume() { if (state.mode === 'paused') { state.mode = held || 'ride'; held = null; grace = Math.max(grace, 1.5); offT = 0; } }

  function thump(strength, impact) {
    state.airborne = false; state.vy = 0; state.impact = Math.max(state.impact, strength);
    compV += 3 + strength * 15; state.overVoid = false;
    say('land', { strength, impact });
    state.airTime = 0; state.airLeft = 0; offT = 0;
  }

  function step(dt, inp = NONE) { state.s = bs; advance(dt, inp); track_(); }
  function advance(dt, inp) {
    const m = state.mode;
    if (m === 'menu') { placeHeli(); springs(dt, 0); return; }
    if (m === 'paused') return;
    state.impact *= Math.exp(-dt * 3.2);
    if (m !== 'finish') state.time += dt;
    if (m === 'drop') return stepDrop(dt, inp);
    if (m === 'crash') return stepCrash(dt);
    ride(dt, m === 'finish' ? NONE : inp, m === 'finish');
  }

  function ride(dt, inp, ending) {
    const sec = S[ground.index(state.s)], ix = inp.x || 0, iy = inp.y || 0;
    const help = clamp(failStreak - 1, 0, 3) / 3; // ajuda extra (invisível) depois de repetir a queda no mesmo trecho
    steerIn = state.airborne ? 0 : Math.min(1, steerIn + dt / 0.4); // no pouso o guidão volta a obedecer aos poucos
    const sx = state.airborne ? ix * 0.12 : ix * steerIn;
    state.steer += (sx - state.steer) * ease(dt, Math.abs(sx) < Math.abs(state.steer) ? 0.048 : 0.062);
    // velocidade do dedo (cursos/s), para impulso e para arrasto rápido
    const rx = (ix - lastX) / dt, ry = (iy - lastY) / dt; lastX = ix; lastY = iy;
    rateX = Math.max(Math.abs(rx), rateX * Math.exp(-dt / 0.05)); rateY = Math.max(Math.abs(ry), rateY * Math.exp(-dt / 0.05));
    // agachar carrega; subir (ou soltar) rápido perto da borda = impulso
    if (!state.airborne && ry < -3 && state.crouch > 0.3) { popT = 0.28; popPow = Math.max(popPow, state.crouch); }
    popT = Math.max(0, popT - dt); if (!popT) popPow = 0;
    const wantCrouch = state.airborne ? 0.15 : Math.max(sec.type === 'ramp' ? 0.3 : 0, clamp(iy, 0, 1));
    state.crouch += (wantCrouch - state.crouch) * ease(dt, 0.09);
    grace = Math.max(0, grace - dt);
    offT = inp.down || state.airborne || grace > 0 ? 0 : offT + dt;
    state.pedaling = !!inp.down && !state.airborne;

    if (state.airborne) air(dt, inp, ix, iy, help); else roll(dt, inp, sec, ground.slope(state.s), help, ending);
    if (state.mode === 'crash') return;
    if (OBS.length && !ending) { obstacles(dt); if (state.mode === 'crash') return; }
    springs(dt, state.airborne ? -1 : 0);
    place(); progress(ending);
  }

  // ---------- no chão ----------
  function roll(dt, inp, sec, slope, help, ending) {
    const s = state.s, i0 = ground.index(s), q = Math.sqrt(1 + slope * slope), vh = v / q, kap = ground.kappa(s);
    const cap = prof.cap(s) * (1 + 0.03 * state.crouch), req = prof.req(s);
    if (trick.amount > 0) { trick.amount = Math.max(0, trick.amount - dt * 6); if (!trick.amount) { trick.name = ''; trick.spin = 0; } }
    let a = -G * slope / q - resist(v) * (1 - 0.35 * state.crouch) - (v > 1 ? SLOW[sec.surface] || 0 : 0), brake = 0;
    const jump = S[i0 + 1]?.type === 'gap' ? prof.jumps.get(i0 + 1) : null, lipSafe = sec.type === 'ramp' && jump && v >= jump.vMin;
    if (ending) { const left = Math.max(0.3, L - 3 - s); brake = clamp(v * v / (2 * left) + Math.max(0, a) + (left < 1 ? 6 : 0), 0, 9); if (v < 0.4) { v = 0; a = 0; } }
    else {
      if (inp.down) { a += pedalAccel(v) * (1 - 0.25 * Math.abs(state.steer)); if (v < req) a += (TUNE.boost + help * 2) * clamp((req - v) / 0.6, 0, 1); }
      else if (offT > TUNE.brakeDelay && !lipSafe) brake = TUNE.brakeMax * clamp((offT - TUNE.brakeDelay) / TUNE.brakeRise, 0, 1);
      if (v > cap) brake = Math.max(brake, clamp((v - cap) * 5 + TUNE.comfortBrake + a, 0, TUNE.brakeMax));
    }
    if (scraping > 0) a -= 2.2;
    v = Math.max(0, v + (a - brake) * dt);
    state.braking = brake > 1.2;

    // direção: a bike já faz parte da curva e procura a linha boa; o resto é do jogador
    const half = (sec.width || 4) / 2, go = clamp(vh / 4, 0, 1);
    const hA = halfAhead(s, clamp(vh * 0.9, 3, 14)), door = hA < half - 0.15; // vai estreitar: funil forte
    const out = Math.abs(state.lat) - Math.max(0.25, hA - TUNE.halfBody - (door ? 0.35 : 0.2));
    let line = clamp(kap * 3.5, -0.4, 0.4); const ob = nextObstacle(s, vh * 1.1 + 2);
    if (ob) { const f = freeLat(ob, half, state.lat, state.time); if (f === f) line = f; } // perto de um obstáculo a "linha boa" é a passagem livre, não o meio
    const fork = atFork(s), idle = (1 - 0.75 * Math.abs(state.steer)) * fork;
    let yaw = state.steer * Math.min(1.75, TUNE.gripLat / Math.max(vh, 1)) * (inp.down ? 1 : 1.12) * go;
    yaw += (vh * kap * (TUNE.follow + 0.3 * help) - psi * TUNE.straighten * go) * fork;
    yaw -= (state.lat - line) * (TUNE.attract + 0.3 * help) * idle * go;
    if (out > 0 && fork === 1) yaw -= Math.sign(state.lat) * (door ? Math.min(1.1, out * 1.5) : Math.min(0.3 + 0.5 * help, out)) * go * (state.steer * state.lat > 0 ? 0.55 : 1); // funil até o vão estreito / fuga da borda
    psi = clamp(psi + (yaw - vh * kap) * dt, -0.75, 0.75);
    state.yawRate = yaw;
    const ns = Math.min(s + vh * Math.cos(psi) / clamp(1 - state.lat * kap, 0.55, 1.6) * dt, endS);
    state.lat += vh * Math.sin(psi) * dt;
    state.vh = vh; state.speed = v;
    state.lean += (clamp(Math.atan(vh * yaw / G) * 0.85 + state.steer * 0.05, -0.75, 0.75) - state.lean) * ease(dt, 0.1);

    if (Math.abs(state.lat) > half && cross(ns)) { contact(dt); return; } // passou para o outro caminho
    side(dt, half, sec, vh);
    if (state.mode === 'crash') return;

    if (popT > 0 && jump === null && sec.type !== 'stairs' && sec.type !== 'landing' && v > 3 && !(S[i0 + 1]?.type === 'ramp' && sec.s1 - s < vh * 0.3)) { // pulo no plano
      popT = 0; state.s = Math.max(ns, s); hop(slope); return;
    }
    state.s = Math.max(ns, s); if (state.s >= endS) v = 0;
    const i1 = ground.index(state.s);
    if (i1 !== i0) { // mudou de trecho: vão, crista ou compressão
      if (S[i1].type === 'gap') return takeoff(slope, i1);
      const dv = vh * (slope - ground.slope(state.s)), st = S[i1].type === 'stairs' || S[i0].type === 'stairs';
      if ((dv > TUNE.crestHop && !st) || (S[i0].type === 'ramp' && dv > 1.2)) return takeoff(slope, null);
      if (dv < -2.5) { const k = clamp(-dv / 12, 0.1, 0.7); compV += k * 12; state.impact = Math.max(state.impact, k * 0.6); say('bump', { strength: k }); }
      else if (dv > 1) compV -= dv * 0.6;
    }
    contact(dt);
  }

  function halfAhead(s, d) {
    let w = 1e9;
    for (let k = 0; k <= 4; k++) { const c = ground.section(Math.min(s + d * k / 4, L)); if (c.type !== 'gap') w = Math.min(w, (c.width || 4) / 2); }
    return w;
  }

  function side(dt, half, sec, vh) {
    const sg = Math.sign(state.lat) || 1, al = Math.abs(state.lat), vl = vh * Math.sin(psi) * sg;
    scraping = Math.max(0, scraping - dt); scrapeT = Math.max(0, scrapeT - dt * 0.5);
    if (sec.walls || sec.fence) { // barreira onde ela está desenhada (track.sides); sem medida, parede rente ou cerca um palmo para fora
      const lim = barrier(state.s, sg, half, sec);
      if (al <= lim) return;
      if (vl > TUNE.wallHard || al - lim > 0.5) return fall('wall', false, sg);   // de frente, ou no batente do vão de porta
      if (scraping <= 0) say('scrape', { side: sg });
      scraping = 0.12; scrapeT += dt * 1.5 + Math.max(0, vl) * 0.03;
      v = Math.max(0, v - Math.max(0, vl) * 0.35);
      state.lat = sg * lim; if (psi * sg > 0) psi = -0.3 * psi - sg * 0.03;
      compV += Math.max(0, vl) * 0.5; state.impact = Math.max(state.impact, clamp(vl / 5, 0.08, 0.6));
      if (scrapeT > 1.3) fall('wall', false, sg);
    } else if (al > half + 0.08) fall('edge', true, sg);
  }

  const MARGEM = 2.2;
  // até onde o meio da bike pode ir para o lado `sg` antes de o guidão tocar no que está desenhado
  function barrier(s, sg, half, sec) {
    const d = trk.sides ? Math.min(trk.sides.at(s, sg, TUNE.bodyLo, TUNE.bodyHi), trk.sides.at(s + 0.4, sg, TUNE.bodyLo, TUNE.bodyHi)) - TUNE.halfBar : Infinity, base = sec.walls ? half - 0.04 : half + 0.12;
    return d < half + (sec.walls ? 0.4 : MARGEM) ? Math.max(d, Math.min(half, (ground.section(Math.min(s + 0.4, L)).width || 4) / 2) - TUNE.halfBody) : base; // sobre a laje dá para sair da faixa até a barreira (berma, colchão, fita)
  }

  // contato das rodas: altura, arfagem, degraus, rugosidade
  function contact(dt, snap) {
    const s = state.s, f = ground.front(s), r = ground.rear(s), prev = y;
    const yT = (f * REAR + r * FRONT) / WHEELBASE;
    y = snap ? yT : clamp(y + (yT - y) * ease(dt, 0.028), yT - 0.25, yT + 0.25);
    if (dt) state.vy = lerp(state.vy, (y - prev) / dt, 0.2);
    const pT = Math.atan2(f - r, WHEELBASE);
    state.pitch += (pT - state.pitch) * (snap ? 1 : ease(dt, 0.045));
    const i = ground.index(s), c = S[i];
    let rough = ROUGH[c.surface] ?? 0.2;
    // degraus: um golpe por roda
    const id = (p) => { const b = ground.section(clamp(p, 0, L)); return b.type === 'stairs' ? Math.floor(b.s0) * 1000 + Math.floor((p - b.s0) / b.length * stairCount(b) + 1e-6) : -1; };
    const kf = id(s + FRONT), kr = id(s - REAR);
    if (kf >= 0 || kr >= 0) {
      if (lastStep && (kf !== lastStep[0] || kr !== lastStep[1])) {
        const b = ground.section(clamp(kf >= 0 ? s + FRONT : s - REAR, 0, L)), hgt = Math.abs(b.drop || 0) / stairCount(b);
        const k = clamp((0.25 + v * 0.045) * (0.5 + hgt * 2.2), 0, 1) * (kf !== lastStep[0] ? 1 : 0.7);
        compV += k * 5; say('step', { strength: k });
      }
      lastStep = [kf, kr]; rough = Math.max(rough, 0.8);
    } else lastStep = null;
    if (dt) { // emendas e buracos: posição fixa na pista (hash), nunca periódico
      const cell = Math.floor(s / 1.7);
      if (cell !== bumpCell) {
        bumpCell = cell;
        if (hash(cell) < 0.15 + rough * 0.6) { const k = (0.15 + hash(cell + 0.5) * 0.85) * rough * clamp(v / 14, 0, 1.2); compV += k * 4.5; if (k > 0.08) say('bump', { strength: Math.min(1, k) }); }
      }
      if (i !== lastSec) { if (lastSec >= 0 && c.surface !== S[lastSec].surface && v > 2) { compV += 1.6; say('bump', { strength: 0.25 }); } lastSec = i; }
    }
    state.roughness += (rough - state.roughness) * (snap ? 1 : ease(dt, 0.06));
  }

  // ---------- no ar ----------
  function takeoff(slope, gi) {
    const q = Math.sqrt(1 + slope * slope), pop = popT > 0 ? popPow * 1.5 : 0;
    let vh = v / q, plan;
    y = ground.sec[gi ?? ground.i].y0;
    if (gi !== null) {
      const w = prof.jumps.get(gi), help = clamp(failStreak - 1, 0, 3) / 3;
      const f = flight(ground, gi, v, { pop, dt: 1 / 240 });
      // velocidade quase certa: estica ou encurta o voo sem o jogador notar
      if (!f.ok && f.short && v >= w.vMin * (0.92 - 0.08 * help)) vh *= Math.max(1, w.vMin * 1.03 / v);
      else if (!pop && v > w.vMax && v < w.vMax * 1.08) vh *= w.vMax * 0.99 / v;
      plan = flight(ground, gi, vh * q, { pop, dt: 1 / 240 });
    } else {
      const m = ground.slope(state.s), t = Math.max(0.12, 2 * (vh * (slope - m) + pop) / G);
      plan = { ok: true, t, s: state.s + vh * t };
    }
    airPlan = { t: Math.max(0.12, plan.t), start: state.pitch, slope: plan.ok ? ground.slope(clamp(plan.s, 0, L - 0.01)) : slope };
    state.airborne = true; state.airTime = 0; state.airLeft = airPlan.t; state.vy = vh * slope + pop; state.vh = vh; state.overVoid = gi !== null;
    popT = popPow = 0; compV -= 4; state.braking = false;
    refX = lastX; refY = lastY; want = ''; trickLock = false; done = [];
    say('takeoff', { speed: v, airTime: airPlan.t, gap: gi !== null });
  }

  function hop(slope) {
    const vh = v / Math.sqrt(1 + slope * slope), up = TUNE.hop * clamp(0.55 + popPow * 0.55, 0.7, 1);
    y = ground.h(state.s); state.vy = vh * slope + up; state.vh = vh; popPow = 0;
    airPlan = { t: 2 * up / G, start: state.pitch + 0.12, slope }; state.airborne = true; state.airTime = 0; state.airLeft = airPlan.t; state.overVoid = false;
    compV -= 5; state.braking = false; refX = lastX; refY = lastY; want = ''; trickLock = false; done = [];
    say('takeoff', { speed: v, airTime: airPlan.t, gap: false, hop: true });
  }

  // ---------- obstáculos ----------
  // primeiro obstáculo cujo fim ainda não ficou para trás, até `d` metros à frente
  function nextObstacle(s, d) {
    while (oi > 0 && OBS[oi - 1].s1 > s - REAR) oi--;
    while (oi < OBS.length && OBS[oi].s1 <= s - REAR) oi++;
    const o = OBS[oi]; return o && o.s0 < s + d ? o : null;
  }
  function obstacles(dt) {
    const s = state.s; nextObstacle(s, 0);
    let any = null;
    for (let k = oi; k < OBS.length && OBS[k].s0 < s + 2; k++) {
      const o = OBS[k], nose = s + FRONT + 0.28, tail = s - REAR - 0.2; if (nose < o.s0 || tail > o.s1) continue;
      const lat = obstacleLat(o, state.time), sg = Math.sign(state.lat - lat) || 1, over = o.w / 2 + TUNE.halfHit - Math.abs(state.lat - lat); if (!o.full && over <= 0) continue;
      if (state.airborne && y - ground.h(clamp(o.s, 0, L)) > o.h + (o.y || 0) - 0.06) continue;       // passou por cima
      any = o; if (touch === o) { if (!o.full && o.h > 0.5) { state.lat += sg * Math.min(over, 3 * dt); } continue; }
      touch = o; const vh = state.vh, fresh = nose - o.s0 < Math.max(0.5, vh * dt * 2 + 0.3);
      if (o.h <= 0.3) { // viga no chão: a bike passa por cima aos trancos; rápido demais, vira
        say('bump', { strength: 1 }); compV += 12; state.impact = 1;
        if (vh > 12.5) return fall('wall', false, sg, o);
        v *= 0.52; state.vh *= 0.52; continue;
      }
      if (!o.full && (over < TUNE.graze || !fresh) && !o.move) { // raspão: empurra para fora e rouba velocidade
        state.lat += sg * over; if (psi * sg < 0) psi *= -0.3; v = Math.max(0, v * 0.86); compV += 2.5; state.impact = Math.max(state.impact, 0.3);
        say('scrape', { side: -sg }); continue;
      }
      return fall('wall', false, sg, o);
    }
    if (!any) touch = null;
  }

  // Manobras. O gesto conta a partir da posição do dedo na decolagem; voltar ao centro recolhe a pose.
  function tricks(dt, inp, ix, iy) {
    if (state.airTime < 0.12 && iy < refY) refY = iy; // sobra do gesto de impulso não vira manobra
    const zero = (i, r) => (i * r <= 0 ? 0 : Math.abs(i) < Math.abs(r) ? i : r);
    refX = zero(ix, refX); refY = zero(iy, refY);
    const dx = ix - refX, dy = iy - refY, m = Math.max(Math.abs(dx), Math.abs(dy));
    const can = airPlan.t >= TUNE.trickMinAir && state.airTime >= 0.05;
    if (m < 0.2) { trickLock = false; want = ''; }
    if (can && !trickLock && m > 0.42) {
      const side = Math.abs(dx) >= Math.abs(dy), big = inp.alt || (inp.far || 0) > 1.7 || (side ? rateX : rateY) > 13;
      const w = side ? (big ? 'barspin' : 'whip') : dy > 0 ? 'tabletop' : big ? 'nohands' : 'superman';
      // depois de aberta, só troca whip -> barspin / superman -> sem mãos (arrasto longo) ou se o dedo mudou de eixo
      if (!want || (w !== want && !(want === 'barspin' || (want === 'nohands' && w === 'superman')))) want = w;
    }
    const dirNow = Math.abs(dx) > 0.12 ? Math.sign(dx) : trick.dir;
    if (trick.name === 'barspin' && trick.amount + trick.spin > 0) { // giro completo: começou, termina sozinho
      trick.spin = Math.min(1, trick.spin + dt / 0.55); trick.amount = Math.sin(Math.PI * trick.spin);
      if (trick.spin >= 1) { finishTrick(); trick.name = ''; trick.amount = trick.spin = 0; want = ''; trickLock = true; }
      else if (trick.spin > 0.5) mark();
      return;
    }
    if (trick.name && (trick.name !== want || (dirNow !== trick.dir && trick.name === 'whip')) && want) { // fecha a atual antes de abrir outra
      trick.amount -= trick.amount * ease(dt, 0.07); if (trick.amount < 0.06) trick.name = '';
      return;
    }
    if (!trick.name && want) { trick.name = want; trick.dir = dirNow || 1; trick.amount = 0; trick.spin = 0; trick.seen = false; if (want === 'barspin') trick.spin = 1e-3; }
    if (!trick.name) return;
    const target = want ? clamp((m - 0.2) / 0.6, 0, 1) : 0;
    trick.amount += (target - trick.amount) * ease(dt, target > trick.amount ? 0.15 : 0.1);
    if (trick.amount > 0.55) mark();
    if (!want && trick.amount < 0.03) { finishTrick(); trick.name = ''; trick.amount = 0; }
  }
  function mark() { if (!trick.seen) { trick.seen = true; say('trick', { name: trick.name, dir: trick.dir }); } }
  function finishTrick() { if (trick.seen) { done.push({ name: trick.name, dir: trick.dir }); trick.seen = false; } }

  function air(dt, inp, ix, iy, help) {
    const s0 = state.s, y0 = y, vh = state.vh, kap = ground.kappa(s0);
    state.airTime += dt; state.vy -= G * dt; y += state.vy * dt; state.airLeft = Math.max(0, airPlan.t - state.airTime);
    tricks(dt, inp, ix, iy);
    // o corpo leva a bike de volta ao eixo da recepção; o dedo só desloca um pouco
    const latV = vh * Math.sin(psi), acc = state.steer * 5 - state.lat * (1.1 + help) - latV * 1.6;
    psi = clamp(psi + (acc / Math.max(vh, 3) - vh * kap) * dt, -0.6, 0.6);
    state.lat += latV * dt;
    state.s = Math.min(endS, s0 + vh * Math.cos(psi) / clamp(1 - state.lat * kap, 0.55, 1.6) * dt);
    // atitude: casa sozinha com a rampa de chegada
    const u = clamp(state.airTime / airPlan.t, 0, 1), blend = u * u * (3 - 2 * u);
    state.pitch += (lerp(airPlan.start, Math.atan(airPlan.slope), blend) - state.pitch) * ease(dt, 0.07);
    state.lean += (0 - state.lean) * ease(dt, 0.3);
    state.yawRate = acc / Math.max(vh, 3); state.speed = Math.hypot(vh, state.vy);

    if (Math.abs(state.lat) > (ground.section(state.s).width || 4) / 2 && !ground.isGap(state.s) && cross(state.s)) return;
    const s = state.s, c = ground.section(s);
    if (airWall(s, s0, c, vh)) return;
    if (c.type === 'gap') {
      const left = c.s1 - s; if (c.dead && left < 0.9) return fall('short', true, 0); // do outro lado do poço não há piso: há a parede
      // roda dianteira já alcança a borda e falta pouco: perdoa
      if (left < 0.55 && state.vy < 0 && y < c.y1 + 0.02 && y > c.y1 - TUNE.shortForgive) { state.s = c.s1 + 0.01; y = ground.h(state.s); land(true); return; }
      if (y < Math.min(c.y1, c.y0) - 1.3 || (left < 0.7 && y < c.y1 - TUNE.shortForgive)) fall('short', true, 0);
      return;
    }
    const h = ground.h(s), prev = ground.section(s0);
    if (y > h) return;
    if (prev.type === 'gap' && y0 < prev.y1 - TUNE.shortForgive) return fall('short', true, 0);
    if (Math.abs(state.lat) > (c.width || 4) / 2 + 0.1 && !(c.fence && Math.abs(state.lat) <= barrier(s, Math.sign(state.lat), (c.width || 4) / 2, c) + 0.05)) return fall('edge', true, Math.sign(state.lat));
    y = h; land(prev.type === 'gap' && y0 < prev.y1 - 0.05);
  }

  // no ar também se bate no que está desenhado: rede, guarda-corpo, batente da fachada, pilar, parede
  function airWall(s, s0, c, vh) {
    const sg = Math.sign(state.lat) || 1, half = (c.width || 4) / 2, free = c.type === 'gap';
    let lim = Infinity; const low = !free && y - ground.h(s) < 0.8;
    if (trk.sides) { const g = trk.sides.base(s); lim = trk.sides.at(s, sg, y - g + TUNE.bodyLo, y - g + TUNE.bodyHi) - TUNE.halfBar + 0.03; }
    if (c.walls && !free) lim = Math.min(lim, half); else if (c.fence && low) lim = Math.min(lim, barrier(s, sg, half, c));
    const over = Math.abs(state.lat) - lim; if (over <= 0) return false;
    const vl = vh * Math.sin(psi) * sg;
    if (over > 0.3 || vl > TUNE.wallHard) { fall('wall', free || !low, sg); return true; } // de frente (quina da abertura) ou com força
    state.lat = sg * lim; if (psi * sg > 0) psi *= -0.3; state.vh *= 0.97; state.impact = Math.max(state.impact, clamp(vl / 5, 0.1, 0.6)); compV += 1.5;
    if (scraping <= 0) say('scrape', { side: sg }); scraping = 0.12; return false;
  }

  function land(short) {
    const a = ground.slope(state.s), q = Math.sqrt(1 + a * a), vh = state.vh;
    const impact = Math.max(0, (vh * a - state.vy) / q), open = trick.name ? trick.amount : 0;
    v = Math.max((vh + state.vy * a) / q, 0);
    if (impact > TUNE.crashLand) return fall('landing', false, Math.sign(state.lean) || 1);
    const help = clamp(failStreak - 1, 0, 3) / 3; let sloppy = clamp((open - 0.2) / 0.4, 0, 1);
    if (open > TUNE.trickCrash + 0.2 * help) {
      if (mercy > 0) { mercy--; sloppy = 1; compV += 6; psi += trick.dir * 0.06; }  // o primeiro erro da descida só assusta
      else return fall('trick', false, trick.dir);
    } else { if (trick.seen) finishTrick(); for (const t of done) say('trickLand', { ...t, clean: sloppy < 0.3 }); }
    trick.seen = false; want = ''; done = [];
    v = Math.max(v * (1 - clamp(impact / 100 + sloppy * 0.12, 0, 0.25) - (short ? 0.3 : 0)), 2.5);
    steerIn = 0; grace = Math.max(grace, 0.3);
    thump(clamp(impact / 13 + sloppy * 0.25 + (short ? 0.4 : 0), 0.05, 1), impact);
    if (short) { compV += 5; say('bump', { strength: 0.9 }); }
  }

  // ---------- queda ----------
  function fall(reason, voided, sg, obstacle = null) {
    const hd = state.heading, vh = state.vh;
    crash = { t: 0, voided, sg: sg || (hash(state.s) > 0.5 ? 1 : -1), vh, vy: state.airborne ? state.vy : 0, len: voided ? 1.7 : 1.5,
      dx: Math.sin(hd), dz: -Math.cos(hd), hit: false, roll: 0, spin: 0, reason };
    if (obstacle) { crash.stop = Math.max(state.s, obstacle.s0 - FRONT * 0.6); crash.vh *= 0.5; } // a bike para no obstáculo, o corpo segue
    else if (reason === 'wall') { crash.vh *= 0.45; crash.sg = -crash.sg; }
    if (reason === 'edge') { crash.dx += Math.cos(hd) * sg * 0.18; crash.dz += Math.sin(hd) * sg * 0.18; }
    falls++; state.falls = falls; state.lives = Math.max(0, MAX_LIVES - falls);
    const cp = track.checkpointBefore(cur === main ? state.s : outer(state.s));
    failStreak = cp === failCp ? failStreak + 1 : 1; failCp = cp;
    place();
    Object.assign(state, { mode: 'crash', crashReason: reason, crashTime: 0, pedaling: false, braking: false, airborne: voided, overVoid: voided, airLeft: 0,
      impact: reason === 'edge' ? 0.35 : reason === 'short' ? state.impact : 1 });
    if (!voided) compV += 14;
    say('crash', { reason, void: voided, obstacle: obstacle?.kind || null, lives: state.lives, branch: lost });
  }
  function stepCrash(dt) {
    const c = crash, s = state.s; c.t += dt; state.crashTime = c.t;
    trick.amount *= Math.exp(-dt * 5);
    if (c.voided) {
      if (c.reason === 'short' && !c.hit) { // bate na lateral da laje de chegada
        const g = ground.section(s);
        state.s = Math.min(endS, s + c.vh * dt);
        if (g.type !== 'gap' || state.s >= g.s1 - 0.6) { c.hit = true; c.vh *= -0.18; c.spin = 2.6; state.impact = 1; compV += 14; say('bump', { strength: 1 }); }
      }
      c.vy -= G * dt;
      state.pos.x += c.dx * c.vh * dt; state.pos.z += c.dz * c.vh * dt; state.pos.y += c.vy * dt;
      state.pitch += ((c.hit ? 0.5 : -0.75) - state.pitch) * ease(dt, 0.55);
      c.spin += c.sg * 1.1 * dt; state.lean = clamp(state.lean + c.sg * Math.abs(c.spin) * 0.7 * dt, -1.5, 1.5);
      state.vy = c.vy; state.vh = Math.abs(c.vh); state.speed = Math.hypot(c.vh, c.vy); state.airTime += dt;
      state.height = Math.max(0, state.pos.y - state.groundY); state.yawRate = c.sg * 0.3; state.roughness = 0;
    } else { // tomba e desliza: 50 -> 10 km/h em ~0,5 s
      c.vh = Math.max(0, c.vh - (c.vh > 3 ? 21 : 6) * dt);
      const ns = Math.min(endS, s + c.vh * dt);
      if (!ground.isGap(ns) && !(c.stop !== undefined && ns > c.stop)) state.s = ns; else c.vh = 0;
      const half = (ground.section(state.s).width || 4) / 2 - TUNE.halfBody;
      const lat = clamp(state.lat + c.sg * c.vh * 0.08 * dt, -half, half); state.lat += clamp(lat - state.lat, -4 * dt, 4 * dt);
      c.roll = Math.min(1, c.roll + dt / 0.42);
      state.lean += (c.sg * 1.4 * (1 - (1 - c.roll) ** 2) - state.lean) * ease(dt, 0.07);
      const n = trk.point(state.s, state.lat, {}); y += (ground.h(state.s) - y) * ease(dt, 0.04);
      state.pos.x = n.x; state.pos.y = y; state.pos.z = n.z; state.groundY = y; state.height = 0;
      state.pitch += (Math.atan(ground.slope(state.s)) - state.pitch) * ease(dt, 0.12);
      state.speed = state.vh = c.vh; state.vy = 0; state.yawRate = c.sg * c.vh * 0.12; state.heading += state.yawRate * dt;
    }
    springs(dt, c.voided ? -1 : 0);
    if (c.t < c.len) return;
    if (state.lives > 0) { restart(); say('respawn', { s: state.s, lives: state.lives }); }
    else { const end = { falls, time: Math.round(state.time * 100) / 100, progress: state.progress }; reset(0); say('gameover', end); } // fim das vidas: de volta à cabine
  }

  // ---------- comum ----------
  function springs(dt, load) { // suspensão 0..1, repouso 0,25; no ar estica
    const rest = load < 0 ? 0 : 0.25 + state.crouch * 0.12 + (state.braking ? 0.08 : 0), w = 17, z = 0.5;
    const acc = w * w * (rest - comp) - 2 * z * w * compV - (comp > 0.85 ? (comp - 0.85) * 2600 : 0);
    compV = clamp(compV + acc * dt, -20, 20); comp += compV * dt;
    if (comp < 0) { comp = 0; compV = Math.max(0, compV); } if (comp > 1) { comp = 1; compV = Math.min(0, compV); }
    state.compression = comp;
  }
  function place() {
    const s = state.s; trk.raw(s, node);
    const over = Math.abs(state.lat) > node.width / 2 + 0.1;
    state.pos.x = node.x + Math.cos(node.heading) * state.lat; state.pos.z = node.z + Math.sin(node.heading) * state.lat; state.pos.y = y;
    state.heading = node.heading + psi; state.surface = node.surface; state.zone = node.zone;
    state.groundY = state.airborne ? (node.type === 'gap' ? node.y : ground.h(s)) : y;
    state.height = Math.max(0, y - state.groundY);
    if (state.airborne) { state.roughness = 0; state.overVoid = node.type === 'gap' || over; }
  }
  function progress(ending) {
    if (cur !== main) { // num desvio não há checkpoint nem chegada; quando ele termina, a bike já está na pista
      const b = cur.branch; if (b.join == null || state.s < L - 0.02) return;
      const hd = state.heading, y0 = state.s - L; use(main); state.s = b.join + Math.max(0, y0) + 0.02; oi = 0; touch = null; lastSec = ground.index(state.s); lastStep = null; psi = clamp(wrap(hd - trk.raw(state.s, node).heading), -.8, .8); return;
    }
    state.progress = clamp(state.s / finishS, 0, 1);
    if (ending || state.airborne) return;
    const cp = track.checkpointBefore(state.s);
    if (cp > cpDone) { cpDone = cp; if (cp > failCp) failStreak = 0; say('checkpoint', { s: cp }); }
    if (state.s >= finishS) {
      const best0 = store?.get(bestKey, null) ?? null, time = Math.round(state.time * 100) / 100, best = best0 === null ? time : Math.min(best0, time);
      store?.set(bestKey, best);
      api.result = { time, best, falls, record: best0 === null || time < best0 };
      state.mode = 'finish'; say('finish', api.result);
    }
  }
  reset(0);
  return api;
}
