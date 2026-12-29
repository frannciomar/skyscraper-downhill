// Som da prova: tudo sintetizado (dsp.js) e dirigido pela física, passando por uma "câmera de ação"
// (saturação leve, compressor que respira, corte de extremos).
import { RECIPES, roomIR, SURFACES, TIRE_SPEEDS, HUB_SPEEDS } from './dsp.js';
import { createHeliSound } from './heli-sound.js';

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
const near = (list, v) => { let k = 0, m = 1e9; list.forEach((q, i) => { const d = Math.abs(Math.log(Math.max(0.5, v) / q)); if (d < m) { m = d; k = i; } }); return k; };

// ---------- banco de sons: gerado num Worker já no carregamento, sem travar a tela ----------
function loadBank(bank) {
  const put = ({ name, sr, chs }) => { const b = new AudioBuffer({ numberOfChannels: chs.length, length: chs[0].length, sampleRate: sr }); chs.forEach((c, i) => b.copyToChannel(c, i)); bank.set(name, b); };
  return new Promise((ok) => {
    let done = false;
    const local = async () => { for (const r of RECIPES) if (!bank.has(r.name)) { put({ name: r.name, sr: r.sr, chs: r.fn() }); await new Promise((f) => setTimeout(f, 4)); } done = true; ok(); };
    try {
      const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => { if (data.done) { done = true; w.terminate(); ok(); } else put(data); };
      w.onerror = () => { w.terminate(); if (!done) local(); };
    } catch { local(); }
  });
}

export function createAudio({ bus, music, store, context = null }) {
  const bank = new Map(), ready = loadBank(bank);
  let ctx = null, N = null, hidden = false, press = null;
  let volume = store.get('sfxVolume', 0.9);

  // estado contínuo
  const loops = new Map(), last = new Map();
  let clock = 0, heliPos = null, heliDist = 0, prevDist = 0, airPrev = false, inside = 0, mode = 'menu', effort = 0.2, landClock = -9, stepClock = -9, crashSrc = null, muffle = 0;
  let nextBreath = 1, inhale = true, nextBeat = 0.5, nextPass = 1, nextPlace = 2, gear = 2, gearClock = 0, duck = 0, gripOpen = false, trickPeak = 0, cur = null, compPrev = 0, susClock = 0;

  class Param { // só agenda quando o valor muda de verdade
    constructor(p, v, eps = 0.004) { this.p = p; this.v = v; this.eps = eps; p.value = v; }
    to(v, tc = 0.05) { if (!Number.isFinite(v)) return; if (Math.abs(v - this.v) <= this.eps * Math.max(Math.abs(v), Math.abs(this.v), 0.02) && !(v === 0 && this.v !== 0)) return; this.v = v; this.p.setTargetAtTime(v, ctx.currentTime, tc); }
  }
  class Loop { // para sozinho quando fica mudo: CPU só para o que se ouve
    constructor(name, dest) { this.name = name; this.g = ctx.createGain(); this.gain = new Param(this.g.gain, 0); this.g.connect(dest); this.src = null; this.quiet = 0; }
    set(g, rate = 1, tc = 0.06) {
      if (g < 0.0008) g = 0;
      if (g > 0 && !this.src) {
        const b = bank.get(this.name); if (!b) return;
        this.src = ctx.createBufferSource(); this.src.buffer = b; this.src.loop = true; this.rate = new Param(this.src.playbackRate, rate, 0.01);
        this.src.connect(this.g); this.src.start(ctx.currentTime, Math.random() * b.duration);
      }
      this.gain.to(g, tc); if (!this.src) return;
      this.rate.to(rate, 0.05);
      if (g > 0) this.quiet = clock;
      else if (clock - this.quiet > 0.7 + tc * 6) { this.src.stop(); this.src.disconnect(); this.src = null; }
    }
  }
  const loop = (name, dest = N.bus) => loops.get(name) || loops.set(name, new Loop(name, dest)).get(name);

  // evento solto; escolhe uma variação sem repetir a anterior
  function shot(base, { g = 1, rate = 1, pan = 0, lp = 0, room = 0, dest = N.bus, delay = 0, jitter = 0.05 } = {}) {
    if (!ctx || g < 0.004) return null;
    let name = base;
    if (!bank.has(name)) {
      let n = 0; while (bank.has(base + n)) n++; if (!n) return null;
      let k = Math.floor(Math.random() * n); if (n > 1 && k === last.get(base)) k = (k + 1) % n; last.set(base, k); name = base + k;
    }
    const s = ctx.createBufferSource(), a = ctx.createGain(); s.buffer = bank.get(name); s.playbackRate.value = rate * (1 + (Math.random() * 2 - 1) * jitter); a.gain.value = g;
    const chain = [s]; if (lp) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = lp; f.Q.value = 0.5; chain.push(f); }
    chain.push(a); if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); chain.push(p); }
    for (let i = 1; i < chain.length; i++) chain[i - 1].connect(chain[i]);
    const end = chain[chain.length - 1]; end.connect(dest); let snd = null; if (room) { snd = ctx.createGain(); snd.gain.value = room; end.connect(snd).connect(N.conv); }
    s.onended = () => { for (const c of chain) c.disconnect(); snd?.disconnect(); };
    s.start(ctx.currentTime + delay); return { s, a };
  }

  function build() {
    const c = ctx, G = (v = 1) => { const g = c.createGain(); g.gain.value = v; return g; }, F = (t, f, q = 0.7, db = 0) => { const b = c.createBiquadFilter(); b.type = t; b.frequency.value = f; b.Q.value = q; b.gain.value = db; return b; };
    const curve = (fn) => { const a = new Float32Array(2049); for (let i = 0; i < 2049; i++) a[i] = fn(i / 1024 - 1); const w = c.createWaveShaper(); w.curve = a; return w; };
    const comp = (th, ra, at, re, kn) => { const k = c.createDynamicsCompressor(); k.threshold.value = th; k.ratio.value = ra; k.attack.value = at; k.release.value = re; k.knee.value = kn; return k; };
    N = { bus: G(), wind: G(), place: G(), press: G(), conv: c.createConvolver(), send: G(0), wet: G(0.55), dL: c.createDelay(0.1), dR: c.createDelay(0.1), echo: G(0), muffle: F('lowpass', 18000, 0.5), sfx: G(volume * volume), out: G(), ui: G(volume) };
    // sala (convolução) + reflexo curto das paredes de cada lado
    const ir = roomIR(c.sampleRate), ib = c.createBuffer(2, ir[0].length, c.sampleRate); ir.forEach((x, i) => ib.copyToChannel(x, i)); N.conv.normalize = false; N.conv.buffer = ib;
    const mg = c.createChannelMerger(2), elp = F('lowpass', 3200), windHP = F('highpass', 30), windLP = F('lowpass', 9000, 0.4);
    N.windLP = new Param(windLP.frequency, 9000, 0.02); N.wind.connect(windHP).connect(windLP);
    if (c.createStereoPanner) { const p = c.createStereoPanner(); N.windPan = new Param(p.pan, 0, 0.02); windLP.connect(p); N.windOut = p; } else N.windOut = windLP;
    const pre = G(0.5);
    N.bus.connect(pre); N.windOut.connect(pre); N.place.connect(pre); N.press.connect(pre); { const s = G(0.35); N.press.connect(s).connect(N.send); }
    N.bus.connect(N.send).connect(N.conv); N.place.connect(N.send); N.conv.connect(N.wet).connect(pre);
    N.bus.connect(elp); elp.connect(N.echo); N.echo.connect(N.dL).connect(mg, 0, 0); N.echo.connect(N.dR).connect(mg, 0, 1); mg.connect(pre);
    // câmera de ação: passa-alta, cápsula que satura, ganho automático, presença, fim de banda
    const hp = F('highpass', 42), camSat = curve((x) => Math.tanh(1.5 * x) / 1.5 + 0.03 * x * x * (1 - Math.abs(x))), agc = comp(-15, 3.2, 0.005, 0.22, 10), pres = F('peaking', 2700, 0.8, 2.5), top = F('lowpass', 14500, 0.6);
    pre.connect(hp).connect(camSat).connect(N.muffle).connect(agc).connect(pres).connect(top).connect(N.sfx).connect(N.out);
    const lim = comp(-5, 20, 0.001, 0.09, 2), clip = curve((x) => { const a = Math.abs(x); return a < 0.8 ? x : Math.sign(x) * (0.8 + 0.17 * Math.tanh((a - 0.8) / 0.17)); });
    N.ui.connect(N.out); N.out.connect(lim).connect(clip).connect(c.destination);
    N.p = { send: new Param(N.send.gain, 0), echo: new Param(N.echo.gain, 0), dL: new Param(N.dL.delayTime, 0.012, 0.03), dR: new Param(N.dR.delayTime, 0.012, 0.03), muffle: new Param(N.muffle.frequency, 18000, 0.02), sfx: new Param(N.sfx.gain, volume * volume), ui: new Param(N.ui.gain, volume), place: new Param(N.place.gain, 1), windPan: N.windPan };
  }

  function unlock() {
    if (!ctx) {
      try {
        if (!context && navigator.audioSession) navigator.audioSession.type = 'playback'; // iOS: toca mesmo com a chave de silêncio
      } catch {}
      const AC = window.AudioContext || window.webkitAudioContext; if (!context && !AC) return;
      ctx = context || new AC({ latencyHint: 'interactive' }); build();
      if (!context) music?.attach?.(ctx, N.out);
    }
    if (!context) { if (ctx.state !== 'running' && !hidden) ctx.resume().catch(() => {}); music?.prime?.(); }
  }
  // no toque, 'pointerdown' ainda não vale como gesto: repete a liberação no fim do toque
  const poke = () => { if (!ctx || (ctx.state !== 'running' && !hidden)) unlock(); else music?.prime?.(); };
  if (!context) for (const e of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(e, poke, { capture: true, passive: true });

  // ---------- eventos da física ----------
  const on = (t, f) => bus.on(t, (d) => { if (ctx && !hidden) f(d || {}); });
  const str = (d) => clamp(num(d.strength, 0.5));
  on('takeoff', (d) => {
    if (cur?.mode !== 'ride' && cur?.mode !== 'drop') return;
    if (num(d.airTime, 1) < 0.35) { cutTires(); return; } // pulinho
    cutTires(); const v = num(cur?.speed); shot('susUp', { g: 0.32 }); shot('slap', { g: 0.12 }); shot('gust', { g: 0.10 + clamp(v / 18) * 0.28 });
    if (clock - landClock > 1.1) { shot('gasp', { g: 0.16, delay: 0.05 }); } nextBreath = clock + 60; inhale = false; // prende o ar
  });
  on('land', (d) => {
    const s = str(d); landClock = clock; compPrev = 1;
    shot(s > 0.42 ? 'landHard' : 'landSoft', { g: 0.45 + s * 0.75, rate: 1.08 - s * 0.14 }); shot('susDown', { g: 0.2 + s * 0.25 }); shot('susUp', { g: 0.1 + s * 0.12, delay: 0.17 });
    if (s > 0.25) shot('slap', { g: 0.18 + s * 0.35, delay: 0.03 });
    const S = cur?.surface; if (S === 'wood') shot('bump', { g: 0.6, rate: 0.72 }); else if (S === 'metal') shot('clang', { g: 0.16 + s * 0.22, rate: 0.8 });
    shot(s > 0.75 ? 'grunt' : 'huff', { g: 0.14 + s * 0.2, delay: 0.045 }); effort = clamp(effort + 0.12 + s * 0.3); nextBreath = clock + 0.5; inhale = true;
  });
  on('step', (d) => { if (clock - stepClock < 0.034) return; stepClock = clock; const s = str(d), m = cur?.surface === 'metal'; shot('step', { g: 0.30 + s * 0.5, jitter: 0.09 }); if (m) shot('clang', { g: 0.05 + s * 0.05, rate: 1.5, jitter: 0.2 }); if (s > 0.6 && Math.random() < 0.4) shot('slap', { g: 0.2 }); });
  on('bump', (d) => { const s = str(d); if (cur?.mode === 'crash') { if (s > 0.8 && !crashSrc) hitGround(); return; } shot('bump', { g: 0.25 + s * 0.6, jitter: 0.1 }); if (s > 0.5) shot('slap', { g: s * 0.25, delay: 0.02 }); });
  on('scrape', (d) => { const p = d.side === 'left' ? -1 : d.side === 'right' ? 1 : Math.sign(num(d.side)); shot('scrape', { g: 0.55, pan: p * 0.75 }); });
  function hitGround() { crashSrc = shot('crash', { g: 1.05 }); shot('grunt', { g: 0.35, delay: 0.06, rate: 0.92 }); shot('huff', { g: 0.4, delay: 0.55 }); muffle = 1; }
  on('crash', (d) => {
    cutTires(); effort = 1; nextBreath = clock + 60; crashSrc = null;
    if (d.void) { shot('gasp', { g: 0.34 }); shot('grunt', { g: 0.3, delay: 0.3, rate: 1.12 }); shot('slap', { g: 0.2 }); } // caiu no vazio: só ar, susto e a bike solta
    else hitGround();
  });
  const back = () => {
    if (crashSrc) { const { s, a } = crashSrc; a.gain.setTargetAtTime(0, ctx.currentTime, 0.02); try { s.stop(ctx.currentTime + 0.15); } catch {} crashSrc = null; }
    muffle = 0; shot('inHard', { g: 0.2 }); nextBreath = clock + 0.6; inhale = false; trickPeak = 0; gripOpen = false;
  };
  on('respawn', back); on('gameover', back);
  on('drop', () => { shot('exHard', { g: 0.2 }); shot('gear', { g: 0.25, delay: 0.25 }); nextBreath = clock + 0.7; inhale = true; effort = 0.6; });
  on('finish', () => { shot('applause', { g: 0.6, dest: N.place }); shot('exHard', { g: 0.25, delay: 0.8 }); effort = 1; });
  on('trick', (d) => {
    const n = d.name; shot('swish', { g: 0.4, pan: num(cur?.trick?.dir) * 0.35, rate: n === 'superman' ? 0.82 : 1 });
    if (n === 'barspin') shot('barspin', { g: 0.5 }); else if (n === 'whip' || n === 'tabletop') { shot('slap', { g: 0.12 }); shot('swish', { g: 0.2, rate: 0.7, delay: 0.08 }); }
    if (n === 'superman' || n === 'nohands' || n === 'barspin') { gripOpen = true; shot('grab', { g: 0.10, rate: 1.35 }); }
    shot('grunt', { g: n === 'superman' ? 0.22 : 0.13, delay: 0.06 });
  });
  on('trickLand', () => { shot('exHard', { g: 0.3, delay: 0.24, rate: 1.1 }); });

  function cutTires() { for (const [n, l] of loops) if (/^(tire_|brake|squeal|skid|chain$)/.test(n)) l.set(0, 1, 0.006); }

  // ---------- quadro a quadro ----------
  let flipW = -1, flipH = -1;
  function update(dt, st, camera, news = null, flip = null) {
    if (!ctx || hidden || !st) return;
    clock += dt; cur = st; mode = st.mode;
    const v = Math.abs(num(st.speed)), vy = num(st.vy), air = !!st.airborne, moving = mode === 'ride' || mode === 'drop' || (mode === 'finish' && v > 0.3), crash = mode === 'crash', idle = mode === 'paused' || mode === 'finish';
    const flow = moving || crash ? Math.hypot(v, air ? vy : 0) : 0, tr = st.trick || {}, tAmt = air ? clamp(num(tr.amount)) : 0;

    // helicóptero: dentro da cabine, na porta e ficando para trás
    const p = st.pos;
    if (mode === 'menu') heliPos = { x: p.x, y: p.y, z: p.z };
    if (heliPos) {
      heliDist = Math.hypot(p.x - heliPos.x, p.y - heliPos.y, p.z - heliPos.z);
      const away = dt > 0 ? clamp((heliDist - prevDist) / dt, -40, 40) : 0; if (Math.abs(heliDist - prevDist) > 20) prevDist = heliDist; else prevDist += (heliDist - prevDist) * Math.min(1, dt * 12);
      const inn = clamp(1 - (heliDist - 0.8) / 2.6), dop = 1 - 0.8 * away / 343, pause = mode === 'paused' ? 0.35 : 1, far = heliDist < 420 ? 1 / (1 + (heliDist / 16) ** 1.35) : 0;
      loop('heliIn').set(0.62 * inn * pause, dop, 0.09);
      loop('heliOut').set((0.95 * (1 - inn * 0.85)) * far * pause * (1 - inside * 0.8), dop, 0.09);
    }

    // helicópteros de reportagem: fontes no espaço, com atraso do som (doppler), direção e baque das pás
    if (news || flip) { press ??= createHeliSound({ ctx, bank, dest: N.press, shot }); press.update(dt, [...(news?.craft || []), ...(flip ? [flip] : [])], camera, { inside, cabin: mode === 'menu' ? 1 : 0, pause: mode === 'paused' ? 0.3 : 1 }); }
    // cambalhota: ar deslocado no giro, chapa oca quando as rodas batem na barriga
    if (flip) {
      if (flip.whoosh !== flipW) { if (flipW >= 0 && flip.whoosh > flipW) { shot('gust', { g: 0.7, rate: 0.6 }); shot('whoosh', { g: 0.75, rate: 0.42 }); } flipW = flip.whoosh; }
      if (flip.hits !== flipH) { if (flipH >= 0 && flip.hits > flipH) { shot('clang', { g: 0.75, rate: 0.55, lp: 3200, jitter: 0.03 }); shot('clang', { g: 0.4, rate: 0.82, lp: 5200, delay: 0.045 }); shot('slap', { g: 0.5, rate: 0.5 }); shot('clang', { g: 0.16, rate: 1.3, delay: 0.16, pan: 0.4 }); } flipH = flip.hits; }
    }

    // interior: some o vento, entra a sala
    const inT = st.zone === 'inside' && mode !== 'menu' ? 1 : 0;
    if (Math.abs(inT - inside) > 0.9 && moving && v > 4) shot('whoosh', { g: 0.22 + v * 0.012, rate: inT ? 0.85 : 1.05 }); // atravessou o vão
    inside += (inT - inside) * (1 - Math.exp(-dt / 0.055));
    N.p.send.to(0.02 + inside * 0.55, 0.05); N.p.echo.to(inside * 0.32, 0.05);
    const lat = clamp(num(st.lat), -1.6, 1.6); N.p.dL.to(2 * (2 + lat) / 343, 0.08); N.p.dR.to(2 * (2 - lat) / 343, 0.08);

    // vento ~ v^1,55; o corpo aberto numa manobra pega mais ar
    const w = clamp((flow / 21) ** 1.55, 0, 1.5) * (1 - inside * 0.38) * (1 + tAmt * 0.3), wg = moving || crash ? 1 : 0;
    const door = mode === 'menu' ? 0.10 : 0;
    loop('windLow', N.wind).set(Math.max(door, wg * w * 0.72), 0.85 + clamp(flow / 40) * 0.4, 0.09);
    loop('windHigh', N.wind).set(Math.max(door * 0.8, wg * w * 0.9), 0.8 + clamp(flow / 30) * 0.5, 0.09);
    loop('whistle', N.wind).set(wg * clamp((flow - 9) / 16) ** 1.5 * 0.42 * (1 - inside * 0.6), 0.8 + clamp(flow / 28) * 0.55, 0.15);
    N.windLP.to(1400 + clamp(flow / 20) * 9000, 0.12); N.p.windPan?.to(clamp(num(st.yawRate) * 0.18, -0.45, 0.45), 0.12);
    loop('cloth').set(moving ? clamp(flow / 16) ** 1.3 * (0.05 + tAmt * (tr.name === 'superman' ? 0.75 : 0.45) + (air ? 0.09 : 0)) : 0, 0.8 + clamp(flow / 25) * 0.4, 0.07);

    // pneu: some de uma vez quando sai do chão
    const surf = SURFACES.includes(st.surface) ? st.surface : 'concrete', ground = moving && !air && v > 0.25, k = near(TIRE_SPEEDS, v), rough = clamp(num(st.roughness));
    const tg = ground ? clamp((v / 11) ** 0.85, 0, 1.5) * (0.62 + 0.35 * rough + 0.18 * clamp(num(st.compression))) : 0;
    const want = `tire_${surf}_${k}`; if (tg > 0) loop(want).set(tg, clamp(v / TIRE_SPEEDS[k], 0.55, 1.4) ** 0.8, airPrev ? 0.006 : 0.03);
    for (const [n, l] of loops) if (n.startsWith('tire_') && (n !== want || !(tg > 0))) l.set(0, l.rate?.v ?? 1, air ? 0.006 : 0.035);

    // catraca ou corrente
    const free = moving && !st.pedaling && v > 0.6, hk = near(HUB_SPEEDS, v), pd = moving && st.pedaling && !air;
    HUB_SPEEDS.forEach((q, i) => { if (i === hk || loops.has('hub' + i)) loop('hub' + i).set(free && i === hk ? 0.20 + (air ? 0.17 : 0) : 0, clamp(v / q, 0.4, 1.5), 0.025); });
    const g = clamp(Math.ceil(v / 2.6), 1, 9), cad = 0.72 + 0.5 * ((v / 2.6) % 1);
    loop('chain').set(pd ? 0.42 * clamp(1.25 - v / 24, 0.2, 1) : 0, cad, 0.05);
    if (pd && g !== gear && clock - gearClock > 0.7) { gear = g; gearClock = clock; shot('gear', { g: 0.34 }); }

    // freio a disco e pneu travando
    const br = moving && st.braking && !air && v > 0.4;
    loop('brake').set(br ? 0.30 + 0.25 * clamp(v / 12) : 0, 0.7 + clamp(v / 16) * 0.5, 0.05);
    loop('squeal').set(br ? 0.16 * clamp(1 - Math.abs(v - 3.2) / 3.4) : 0, 0.97 + v * 0.006, 0.09);
    const slip = ground ? clamp((Math.abs(num(st.lean)) - 0.5) * 1.6 + (br && v > 9 ? 0.35 : 0)) : 0;
    loop('skid').set(surf === 'carpet' || surf === 'sand' ? slip * 0.12 : slip * 0.4, 0.85 + clamp(v / 20) * 0.35, 0.05);

    // garfo trabalhando fora dos pousos
    const c = clamp(num(st.compression)); if (ground && c - compPrev > 0.22 && clock - susClock > 0.25 && clock - landClock > 0.4) { susClock = clock; shot('susDown', { g: 0.12 + c * 0.16 }); compPrev = c; } compPrev += (c - compPrev) * Math.min(1, dt * 8);

    // mãos voltando à manopla
    trickPeak = tAmt > trickPeak ? tAmt : trickPeak; if (gripOpen && ((trickPeak > 0.4 && tAmt < 0.18) || !air)) { gripOpen = false; if (!crash) shot('grab', { g: 0.5 }); } if (!air) trickPeak = 0;

    // piloto: respiração pelo esforço, presa no ar; coração nos momentos extremos
    const eT = mode === 'menu' ? 0.18 : idle ? 0.55 : clamp(0.28 + (st.pedaling ? 0.3 : 0) + v / 45 + num(st.progress) * 0.2); effort += (eT - effort) * Math.min(1, dt * (eT > effort ? 0.35 : 0.12));
    if (!air && !crash && nextBreath - clock > 5) nextBreath = clock + 0.25;
    if (clock >= nextBreath && !air && !crash) {
      const hard = effort > 0.42, ln = hard ? 1.12 - effort * 0.42 : 1.75 - effort; shot((inhale ? 'in' : 'ex') + (hard ? 'Hard' : 'Calm'), { g: (mode === 'menu' ? 0.10 : 0.07 + effort * 0.15) * (inhale ? 0.7 : 1), rate: hard ? 0.86 + effort * 0.25 : 0.95, jitter: 0.08 });
      nextBreath = clock + ln * (inhale ? 0.75 : 1) * (0.9 + Math.random() * 0.2); inhale = !inhale;
    }
    const fear = Math.max(mode === 'menu' ? 0.35 : 0, air && num(st.airTime) > 0.5 ? 1 : 0, mode === 'drop' ? 0.9 : 0, crash ? 1 : 0);
    if (clock >= nextBeat) { nextBeat = clock + 60 / (92 + 78 * Math.max(effort, fear * 0.9)); if (fear > 0.1) shot('heart', { g: 0.10 + fear * 0.30, jitter: 0.01 }); }

    // lugar: obra, lonas, coisas passando rente
    const calm = 1 - clamp(v / 17) * 0.65, away2 = mode === 'menu' ? 0 : clamp((heliDist - 4) / 25);
    loop('ambHigh', N.place).set(away2 * (1 - inside * 0.75) * 0.55 * calm, 1, 0.12); loop('ambRoom', N.place).set(away2 * inside * 0.55, 1, 0.1);
    if (moving && v > 5 && !air && clock > nextPass) { nextPass = clock + (inside > 0.5 ? 5.5 : 13) / v * (0.6 + Math.random() * 0.9); if (inside > 0.5 || st.zone === 'outside') shot('whoosh', { g: (inside > 0.5 ? 0.13 : 0.07) + v * 0.005, pan: (Math.random() < 0.5 ? -1 : 1) * (0.5 + Math.random() * 0.4), rate: 0.7 + v / 24, jitter: 0.15 }); }
    if (clock > nextPlace && away2 > 0.5) {
      nextPlace = clock + 1.6 + Math.random() * 4; const u = Math.random(), pan = Math.random() * 1.6 - 0.8, o = { pan, dest: N.place, room: 0.35 };
      if (inside > 0.5) u < 0.6 ? shot('hammer', { ...o, g: 0.16, lp: 2600 }) : shot('clang', { ...o, g: 0.13, lp: 2200 });
      else if (u < 0.45) shot('tarp', { ...o, room: 0, g: 0.32 }); else if (u < 0.65) shot('hammer', { ...o, g: 0.13, lp: 3000 }); else if (u < 0.82) shot('clang', { ...o, g: 0.12, lp: 2600 }); else shot('grinder', { ...o, g: 0.12, lp: 3600 });
    }

    // depois do tombo o ouvido fecha e abre devagar
    if (!crash) muffle = Math.max(0, muffle - dt / 0.5); N.p.muffle.to(mode === 'paused' ? 1500 : 650 + 17350 * (1 - muffle) ** 2.2, muffle > 0.9 ? 0.16 : 0.06);
    N.p.place.to(mode === 'paused' ? 0.4 : 1, 0.2);

    // música cede lugar ao vento e à pancada
    const dT = Math.max(crash ? 0.9 : 0, air && num(st.airTime) > 0.12 ? 0.62 : 0, clamp(num(st.impact)) * 0.95, mode === 'drop' ? 0.5 : 0); duck += (dT - duck) * Math.min(1, dt * (dT > duck ? 18 : 2.2)); music?.duck?.(duck * Math.min(1, volume * 1.2)); // ambiente baixo não empurra a música
    airPrev = air;
  }

  return {
    ready, bank, unlock, update,
    get context() { return ctx; },
    setHidden(b) { hidden = !!b; if (context) return; music?.setHidden?.(hidden); if (ctx) (hidden ? ctx.suspend() : ctx.resume()).catch(() => {}); },
    ui(name) { if (ctx) shot(name === 'start' ? 'uiStart' : name === 'back' ? 'uiBack' : 'uiTap', { g: 0.42, dest: N.ui, jitter: 0 }); },
    get volume() { return volume; },
    setVolume(v) { volume = clamp(v); store.set('sfxVolume', volume); if (ctx) { N.p.sfx.to(volume * volume, 0.02); N.p.ui.to(volume, 0.02); } },
  };
}
