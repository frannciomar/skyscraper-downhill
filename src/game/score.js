// Pontos, combo e desafios. Só ouve o bus e lê sim.state: nunca mexe na física.
//
// Regras
// - Salto: 10 por metro + 100 por segundo no ar (pulinho de menos de 0,5 s não conta).
// - Manobra pousada: valor da tabela TRICKS; torta (aberta no pouso) ou igual à do salto anterior vale metade; duas ou mais no mesmo salto somam +50% cada.
// - Na mosca: pousar no meio da pista, sem manobra torta e sem bater na borda: +150.
// - Fino: passar raspando num obstáculo sem encostar, ou por cima dele: +200.
// - Combo: só o risco conta. Salto com manobra pousada, fino e desafio feito valem um elo; 3 elos sobem o multiplicador (até x8). Encostar na parede desce um nível; tombo ou caminho errado zera.
// - O multiplicador vale para saltos e finos; o desafio paga o valor escrito na lista.
// - Cada salto, obstáculo e desafio paga uma vez por jogo: refazer o trecho depois de um tombo só paga o que passar do valor anterior.
// - Na chegada: 10.000 por vida que sobrou e 200 por segundo abaixo do tempo de referência.
import { MAX_LIVES } from '../core/config.js';

export const TRICKS = { whip: [600, 'Whip'], tabletop: [800, 'Tabletop'], superman: [1000, 'Superman'], nohands: [1400, 'Sem as mãos'], barspin: [1600, 'Giro de guidão'] };
export const LINKS = 3, MAX_MULT = 8, LIFE_BONUS = 10000, SECOND_BONUS = 200, PAR_SPEED = 11.5;
const CENTER = 0.5, CLOSE = 0.35, BODY = 0.3;

// Um desafio por trecho marcado da pista. `tag` ausente no traçado = desafio não entra.
// kind: 'trick' (manobra pedida no salto), 'many' (n manobras no salto), 'varied' (n diferentes), 'hold' (não soltar o dedo no trecho), 'clean' (não encostar em nada no trecho)
export const CHALLENGES = [
  { id: 'c1', tag: 'janela', kind: 'trick', need: 'whip', text: 'Faça um whip', place: 'Primeira janela', pts: 2000 },
  { id: 'c2', tag: 'viga', kind: 'hold', text: 'Não solte', place: 'Viga entre as alas', pts: 2000 },
  { id: 'c3', tag: 'ritmo3', kind: 'trick', need: 'superman', text: 'Superman', place: 'Terraços', pts: 3000 },
  { id: 'c4', tag: 'hotel', kind: 'clean', text: 'Não encoste', place: 'Corredor do hotel', pts: 2000 },
  { id: 'c5', tag: 'andaime', kind: 'many', n: 2, text: '2 manobras', place: 'Fim do pranchão', pts: 5000 },
  { id: 'c6', tag: 'fio', kind: 'hold', text: 'Não solte', place: 'Viga de aço', pts: 3000 },
  { id: 'c7', tag: 'maquinas', kind: 'clean', text: 'Não encoste', place: 'Casa de máquinas', pts: 3000 },
  { id: 'c8', tag: 'heli-under', kind: 'many', n: 3, text: '3 manobras', place: 'Sobre o helicóptero', pts: 8000 },
  { id: 'c9', tag: 'flip-volta', kind: 'trick', need: 'tabletop', text: 'Tabletop', place: 'Saída do helicóptero virado', pts: 6000 },
  { id: 'c10', tag: 'garagem', kind: 'clean', text: 'Não encoste', place: 'Garagem', pts: 3000 },
  { id: 'c11', tag: 'fio2', kind: 'hold', text: 'Não solte', place: 'Viga da face sul', pts: 4000 },
  { id: 'c12', tag: 'gigante', kind: 'trick', need: 'barspin', text: 'Gire o guidão', place: 'Prancha gigante', pts: 8000 },
  { id: 'c13', tag: 'terraco', kind: 'trick', need: 'nohands', text: 'Sem as mãos', place: 'Último terraço', pts: 6000 },
  { id: 'c14', tag: 'caracol2', kind: 'hold', text: 'Não solte', place: 'Caracol da base', pts: 4000 },
  { id: 'c15', tag: 'assinatura', kind: 'varied', n: 3, text: '3 diferentes', place: 'Salto final', pts: 15000 },
];
const LEAD = 60; // metros de antecedência com que o desafio aparece

export function createScore({ bus, sim, track, store, onEvent = () => {} }) {
  const S = track.sections, OBS = track.obstacles || [], key = 'score:' + (track.id || 'burj');
  const list = CHALLENGES.map((c) => {
    const i = S.findIndex((q) => q.tag === c.tag); if (i < 0) return null;
    let j = i; while (S[j + 1]?.tag === c.tag) j++;
    const gap = S.slice(i, j + 1).find((q) => q.type === 'gap');
    if (['trick', 'many', 'varied'].includes(c.kind) && !gap) return null;
    return { ...c, s0: S[i].s0, s1: S[j].s1, gap };
  }).filter(Boolean).sort((a, b) => a.s0 - b.s0);
  const ever = new Set(store?.get('desafios', []) || []);

  let points, links, jumps, tricks, topJump, topMult, paid, status, active, message, clock, lives, off, settle, landed, touchS, lastS, lastTricks, best, reached, wrong;
  let version = 0;
  best = store?.get(key, 0) || 0;
  const bump = () => { version++; };
  const mult = () => Math.min(MAX_MULT, 1 + Math.floor(links / LINKS));
  const say = (m, sec = 1.5) => { message = { ...m, until: clock + sec }; bump(); };

  function reset() {
    points = 0; links = 0; jumps = 0; tricks = 0; topJump = 0; topMult = 1; paid = new Map(); status = new Map(); lives = MAX_LIVES; reached = 0; clock = 0;
    runStart(); bump();
  }
  // começo de cada descida (também depois de um tombo): desafio perdido pode ser tentado de novo
  function runStart() { active = null; message = null; off = null; settle = null; landed = []; touchS = -1e9; lastS = -1; lastTricks = ''; wrong = false; for (const [k, v] of status) if (v !== 'done') status.delete(k); }

  // paga só o que passar do que este mesmo lance já pagou neste jogo
  function pay(id, value) {
    value = Math.round(value / 10) * 10; const old = paid.get(id) || 0; if (value <= old) return 0;
    paid.set(id, value); points += value - old; bump(); return value - old;
  }
  function link(n) { const m = mult(); links = Math.max(0, Math.min(links + n, LINKS * (MAX_MULT - 1))); topMult = Math.max(topMult, mult()); if (n) bump(); return mult() > m; }

  function finishChallenge(c, ok) {
    status.set(c.id, ok ? 'done' : 'lost'); if (active === c) active = null; bump();
    if (!ok) { onEvent('lost', c); return; }
    const got = pay('c:' + c.id, c.pts); if (got) link(1);
    if (!ever.has(c.id)) { ever.add(c.id); store?.set('desafios', [...ever]); }
    say({ kind: 'done', big: got ? '+' + fmt(got) : 'Feito', small: 'Desafio' }, 2); onEvent('done', c);
  }
  const sectionAt = (s) => S.find((c) => c.type === 'gap' && s > c.s0 - 1.5 && s < c.s1 + 0.5) || null;

  bus.on('takeoff', (d) => {
    const st = sim.state; off = null; if (st.mode !== 'ride') return;
    const gap = d?.gap && !st.branch ? sectionAt(st.s) : null;
    off = { x: st.pos.x, z: st.pos.z, t: st.time, gap, id: gap ? 'j' + gap.s0.toFixed(0) : `${st.branch || 'h'}${Math.round(st.s / 6)}`, branch: st.branch || null }; landed = [];
  });
  bus.on('trickLand', (d) => { if (off && d) landed.push({ name: d.name, clean: d.clean !== false }); });
  bus.on('land', () => { // fecha a conta no quadro seguinte: a pancada na borda (pouso curto) chega depois do 'land'
    const st = sim.state; if (!off || st.mode !== 'ride') { off = null; return; }
    settle = { ...off, air: st.time - off.t, dist: Math.hypot(st.pos.x - off.x, st.pos.z - off.z), lat: Math.abs(st.lat), list: landed, dirty: false, s: st.s }; off = null; landed = [];
  });
  bus.on('bump', (d) => { const k = d?.strength || 0; if (settle && k >= 0.85) settle.dirty = true; else if (k >= 0.97) touch(); });
  bus.on('scrape', () => touch());
  function touch() {
    const st = sim.state; if (st.mode !== 'ride') return;
    const s = lastS; if (s < 0) return; // dentro do passo, st.s pode estar medido no caminho errado: vale o do último quadro
    if (s - touchS > 6 && links) link(-LINKS);
    touchS = s; if (active?.kind === 'clean' && s >= active.s0 && s <= active.s1) finishChallenge(active, false);
  }
  bus.on('crash', (d) => {
    const st = sim.state; lives = d?.lives ?? st.lives ?? Math.max(0, lives - 1); links = 0; off = settle = null;
    if (active) { status.set(active.id, 'lost'); active = null; }
    message = null; say({ kind: 'crash', lives }, 99);
  });
  bus.on('respawn', (d) => { runStart(); lives = d?.lives ?? sim.state.lives ?? lives; say({ kind: 'lives', lives }, 3); });
  bus.on('wrongway', () => { wrong = true; links = 0; if (active) status.set(active.id, 'lost'); active = null; say({ kind: 'wrong' }, 2.5); });
  bus.on('finish', (r) => {
    const left = Math.max(0, lives), par = track.length / PAR_SPEED;
    pay('life', left * LIFE_BONUS); pay('time', Math.max(0, par - (r?.time ?? 1e9)) * SECOND_BONUS);
    say({ kind: 'finish' }, 99);
  });

  function closeJump(j) {
    if (j.air < 0.5) return;
    jumps++; topJump = Math.max(topJump, j.dist);
    let t = 0; const names = [];
    for (const k of j.list) { const [v, label] = TRICKS[k.name] || [200, k.name]; t += v * (k.clean ? 1 : 0.5); names.push(label); }
    if (j.list.length > 1) t *= 1 + 0.5 * (j.list.length - 1);
    const sig = j.list.map((k) => k.name).join(); if (sig && sig === lastTricks) t *= 0.5; if (sig) lastTricks = sig;
    tricks += j.list.length;
    const straight = j.list.every((k) => k.clean) && !j.dirty, center = straight && j.lat <= CENTER;
    const up = j.list.some((k) => k.clean) && !j.branch && !j.dirty ? link(1) : false, m = mult();
    const got = pay(j.id, (j.dist * 10 + j.air * 100 + t + (center ? 150 : 0)) * m);
    const small = names.length > 1 ? `${names.length} manobras` : names[0] || (center ? 'Na mosca' : `${Math.round(j.dist)} m`);
    say({ kind: 'jump', big: got ? '+' + fmt(got) : `${Math.round(j.dist)} m`, small: up ? `Combo x${m}` : small, hot: up || j.list.length > 0 }, 1.6);
    // desafio pedido para este salto
    const c = list.find((q) => q.gap && q.gap === j.gap); if (!c || status.has(c.id) || !['trick', 'many', 'varied'].includes(c.kind)) return;
    const good = j.list.filter((k) => k.clean).map((k) => k.name);
    finishChallenge(c, c.kind === 'trick' ? good.includes(c.need) : c.kind === 'many' ? good.length >= c.n : new Set(good).size >= c.n);
  }

  function nearMisses(st) {
    if (lastS < 0 || st.s <= lastS || st.s - lastS > 5) return;
    for (const o of OBS) {
      if (o.s1 + 0.6 <= lastS) continue; if (o.s1 + 0.6 > st.s) break;
      if (st.speed < 6 || touchS >= o.s0 - 2) continue;
      const at = o.move ? o.lat + o.move.amp * Math.sin(6.28318 * st.time / o.move.T + (o.move.ph || 0)) : o.lat, room = Math.abs(st.lat - at) - o.w / 2 - BODY;
      if (!(o.full || room < CLOSE)) continue;
      const over = o.full || room < 0, got = pay('o' + o.s0.toFixed(0), 200 * mult());
      if (got) link(1);
      if (got && !(message && message.until - clock > 0.6)) say({ kind: 'jump', big: '+' + fmt(got), small: over ? 'Por cima' : 'Tirou fino' }, 1.1);
    }
  }

  function update(dt, st) {
    if (st.mode === 'paused') return;
    clock += dt;
    if (message && clock > message.until) { message = null; bump(); }
    if (Number.isFinite(st.lives) && st.mode === 'ride' && st.lives !== lives) { lives = st.lives; bump(); }
    if (settle) { const j = settle; settle = null; if (st.mode === 'ride') closeJump(j); }
    if (st.mode !== 'ride') { lastS = -1; return; }
    if (st.branch) { active = null; lastS = -1; return; }
    if (wrong) { wrong = false; bump(); }
    reached = Math.max(reached, st.progress || 0);
    nearMisses(st); lastS = st.s;
    // desafio da vez
    const next = list.find((c) => !status.has(c.id) && st.s < c.s0 + 2 && st.s > c.s0 - LEAD);
    if (!active && next) { active = next; bump(); if (!message) onEvent('new', next); }
    if (!active) return;
    if (active.kind === 'hold' && st.s >= active.s0 && !st.pedaling && !st.airborne) finishChallenge(active, false);
    else if (st.s >= active.s1 - 0.5) { if (active.gap && active.kind !== 'hold' && active.kind !== 'clean') { if (!off && !settle) finishChallenge(active, false); } else finishChallenge(active, true); }
  }

  /** resumo para as telas de chegada e de fim de jogo; grava o recorde */
  function summary(result = null) {
    const record = points > best; if (record) { best = points; store?.set(key, best); }
    return { ...(result || {}), points, bestPoints: best, recordPoints: record, jumps, tricks, topJump, topMult, done: list.filter((c) => status.get(c.id) === 'done').length, total: list.length, lives, reached };
  }
  reset();
  return {
    reset, update, summary, list, ever,
    get version() { return version; }, get points() { return points; }, get best() { return best; }, get mult() { return mult(); }, get links() { return links; },
    get pips() { return mult() === MAX_MULT ? LINKS : links % LINKS; }, get lives() { return lives; }, get challenge() { return active; }, get message() { return message; }, get wrong() { return wrong; }, status: (id) => status.get(id),
  };
}
export const fmt = (n) => Math.round(n).toLocaleString('pt-BR');
