// Síntese pura (sem WebAudio): roda em Worker no jogo e em node nos testes.
// Cada receita devolve [Float32Array] (mono) ou [E, D] (estéreo).
const TAU = Math.PI * 2;
export const SR = 44100;       // eventos
export const SRL = 32000;      // camadas contínuas (sem conteúdo útil acima de 15 kHz)

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const nz = (r) => r() * 2 - 1;
const buf = (sec, sr) => new Float32Array(Math.max(1, Math.round(sec * sr)));

// Biquad (fórmulas RBJ), aplicado no próprio vetor.
export function filt(x, sr, type, f, q = 0.707, db = 0) {
  f = Math.min(f, sr * 0.47);
  const w = TAU * f / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, db / 40);
  let b0, b1, b2, a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  if (type === 'lp') { b1 = 1 - c; b0 = b2 = b1 / 2; }
  else if (type === 'hp') { b1 = -(1 + c); b0 = b2 = (1 + c) / 2; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; }
  else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; }
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i], y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2 + 1e-20;
    x2 = x1; x1 = v; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}
// Banco modal: cada modo {f, d (s), a} é um ressonador excitado por `exc` (corpo físico vibrando).
export function modal(exc, sr, modes, out = new Float32Array(exc.length)) {
  for (const [f, d, a] of modes) {
    if (f > sr * 0.46) continue;
    const w = TAU * f / sr, r = Math.exp(-1 / (d * sr)), c1 = 2 * r * Math.cos(w), c2 = r * r, g = a * Math.sin(w) * Math.min(1, f / 900 + 0.06);
    let y1 = 0, y2 = 0;
    for (let i = 0; i < exc.length; i++) { const y = exc[i] * g + c1 * y1 - c2 * y2 + 1e-20; y2 = y1; y1 = y; out[i] += y; }
  }
  return out;
}
// Pulso de contato: meia senoide. Curto = duro, longo = macio.
function pulse(x, sr, t, ms, a) {
  const i0 = Math.round(t * sr), n = Math.max(2, Math.round(ms * sr / 1000));
  for (let i = 0; i < n && i0 + i < x.length; i++) if (i0 + i >= 0) x[i0 + i] += a * Math.sin(Math.PI * (i + 0.5) / n);
}
// Rajada de ruído com ataque e decaimento exponencial.
function burst(x, sr, r, t, att, dec, a) {
  const i0 = Math.round(t * sr), n = Math.min(x.length - i0, Math.round((att + dec * 7) * sr));
  for (let i = 0; i < n; i++) { const u = i / sr; x[i0 + i] += a * nz(r) * (u < att ? u / att : Math.exp(-(u - att) / dec)); }
}
const mix = (a, b, g = 1) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) a[i] += b[i] * g; return a; };
const noise = (sec, sr, r) => { const x = buf(sec, sr); for (let i = 0; i < x.length; i++) x[i] = nz(r); return x; };
function pink(sec, sr, r) {
  const x = buf(sec, sr); let a = 0, b = 0, c = 0;
  for (let i = 0; i < x.length; i++) { const w = nz(r); a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; x[i] = (a + b + c + w * 0.1848) * 0.25; }
  return x;
}
// Curva aleatória suave (0..1), `hz` mudanças por segundo.
function drift(n, sr, hz, r) {
  const y = new Float32Array(n), st = sr / hz; let a = r(), b = r(), k = 0;
  for (let i = 0; i < n; i++) { if (k >= st) { k -= st; a = b; b = r(); } const u = k / st; y[i] = a + (b - a) * u * u * (3 - 2 * u); k++; }
  return y;
}
const env = (x, f, sr) => { for (let i = 0; i < x.length; i++) x[i] *= f(i / sr, i); return x; };
export const peakOf = (x) => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
export const rmsOf = (x) => { let p = 0; for (const v of x) p += v * v; return Math.sqrt(p / x.length); };
const scale = (chs, g) => { for (const x of chs) for (let i = 0; i < x.length; i++) x[i] *= g; return chs; };
const sat = (x, k) => { const t = Math.tanh(k); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * k) / t; return x; };

// Soma de camadas com nível conhecido: 'rms' para texturas, 'pk' para golpes.
const lay = (out, x, level, by = 'pk') => mix(out, x, level / ((by === 'rms' ? rmsOf(x) : peakOf(x)) || 1));
const vib = (e, sr, modes) => modal(e, sr, modes);

// Laço sem emenda: a sobra do fim é fundida no começo (potência constante para ruído; linear se tonal).
function loopify(chs, sr, xf, rms, tonal = false) {
  const X = Math.round(xf * sr), n = chs[0].length - X;
  const out = chs.map((x) => {
    filt(x, sr, 'hp', 24, 0.6);
    const y = x.slice(0, n);
    for (let i = 0; i < X; i++) { const u = i / X; const a = tonal ? u : Math.sin(u * Math.PI / 2), b = tonal ? 1 - u : Math.cos(u * Math.PI / 2); y[i] = x[i] * a + x[n + i] * b; }
    return y;
  });
  let g = rms / (rmsOf(out[0]) || 1);
  scale(out, g);
  // picos raros ficam contidos sem mexer no corpo do som
  for (const x of out) for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > 0.6) x[i] = Math.sign(x[i]) * (0.6 + 0.38 * Math.tanh((a - 0.6) / 0.38)); }
  return out;
}
// Evento: sem contínua, começa e acaba em zero, pico definido.
function shot(chs, sr, pk, fade = 0.03) {
  for (const x of chs) {
    filt(x, sr, 'hp', 28, 0.7);
    const a = Math.round(0.0006 * sr), b = Math.min(x.length, Math.round(fade * sr));
    for (let i = 0; i < a; i++) x[i] *= i / a;
    for (let i = 0; i < b; i++) x[x.length - 1 - i] *= (i / b) ** 1.5;
  }
  const p = Math.max(...chs.map(peakOf)) || 1;
  return scale(chs, pk / p);
}

// ---------- materiais ----------
const TIRE = [[92, 0.014, 1], [205, 0.009, 0.7], [430, 0.005, 0.4], [860, 0.0028, 0.25]];
const FRAME = [[168, 0.022, 0.5], [312, 0.016, 0.4], [655, 0.010, 0.25], [1180, 0.007, 0.14]];  // quadro oco de carbono/alumínio
const RIM = [[498, 0.018, 0.25], [1240, 0.014, 0.12], [2310, 0.010, 0.07]];
const LINK = [[2650, 0.006, 0.5], [3900, 0.005, 0.5], [5600, 0.004, 0.4], [7900, 0.003, 0.25]];
const damp = (m, k) => m.map(([f, d, a]) => [f, Math.max(1.2 / f, d * k), a]);
const jit = (m, r, k = 0.06) => m.map(([f, d, a]) => [f * (1 + nz(r) * k), d * (1 + nz(r) * k * 2), a * (1 + nz(r) * k * 3)]);

function chainRattle(x, sr, r, t0, span, n, a) {
  const e = new Float32Array(x.length);
  for (let i = 0; i < n; i++) { const u = r() ** 1.6; pulse(e, sr, t0 + u * span, 0.12 + r() * 0.2, a * (1 - u * 0.8) * (0.3 + r() * 0.7) * (r() < 0.5 ? -1 : 1)); }
  mix(x, vib(e, sr, jit(LINK, r, 0.1)), 1.6);
  const lo = new Float32Array(x.length);
  for (let i = 0; i < n / 3; i++) pulse(lo, sr, t0 + r() * span * 0.7, 0.8, a * 0.7 * r());
  return modal(lo, sr, jit(FRAME, r), x);
}
// corpo grave da pancada: massa que afunda, com queda rápida de altura
function thud(x, sr, t0, f0, f1, dec, a) {
  let ph = 0; const i0 = Math.round(t0 * sr);
  for (let i = i0; i < x.length; i++) { const u = (i - i0) / sr; ph += TAU * (f1 + (f0 - f1) * Math.exp(-u / 0.022)) / sr; x[i] += a * Math.sin(ph) * (1 - Math.exp(-u / 0.0015)) * Math.exp(-u / dec); }
  return x;
}

// ---------- pneu por piso, gravado em 3 velocidades (o ritmo muda, o timbre não) ----------
export const TIRE_SPEEDS = [4, 9, 18];
function tire(surface, v, seed) {
  const sr = SRL, r = rng(seed), xf = 0.25, sec = 3.6 + xf, N = Math.round(sec * sr), out = new Float32Array(N);
  const hits = (rate, ms, amp, spread = 1) => { // grãos do piso: Poisson com amplitudes de cauda longa
    const e = new Float32Array(N), p = Math.min(0.5, rate / sr);
    for (let i = 0; i < N; i++) if (r() < p) pulse(e, sr, i / sr, ms * (0.6 + r() * 0.9), amp * Math.exp(nz(r) * spread) * (r() < 0.35 ? -1 : 1));
    return e;
  };
  const joints = (gap, fn) => { // emendas do piso: roda da frente e, 1,25 m depois, a de trás
    for (let d = gap * r(); d < v * sec; d += gap * (0.93 + r() * 0.14)) { fn(d / v, 1); fn((d + 1.25) / v, 0.8); }
  };
  const knobs = (pitch, a) => { let ph = 0; const w = drift(N, sr, 40, r), x = new Float32Array(N); for (let i = 0; i < N; i++) { ph += TAU * v / pitch * (1 + (w[i] - 0.5) * 0.12) / sr; x[i] = a * (Math.sin(ph) + 0.5 * Math.sin(2 * ph + 1) + 0.25 * Math.sin(3 * ph)) * (0.4 + w[i]); } return x; };
  const rough = drift(N, sr, 3 + v * 0.9, r), slow = drift(N, sr, 1.3, r);
  const body = (lp, q = 0.7) => filt(noise(sec, sr, r), sr, 'lp', lp, q);
  const J = (gap, ms, modes, level, dbl) => { const e = new Float32Array(N); joints(gap, (t, g) => { const a = (0.5 + r()) * g; pulse(e, sr, t, ms, a); if (dbl) pulse(e, sr, t + 0.011 + r() * 0.02, ms * 0.7, a * 0.45); }); lay(out, vib(e, sr, modes), level); };
  const hiss = (f, q, lv) => lay(out, filt(noise(sec, sr, r), sr, 'bp', f, q), lv, 'rms');
  if (surface === 'concrete') { // agregado fino: chiado cheio com grão
    lay(out, vib(hits(170 * v ** 0.8, 0.28, 0.9, 0.9), sr, TIRE), 0.55, 'rms');
    hiss(1150, 0.45, 0.62); hiss(3600, 0.5, 0.16); lay(out, body(260), 0.42, 'rms'); lay(out, knobs(0.034, 1), 0.13, 'rms');
    J(3.1, 1.1, [...TIRE, ...FRAME], 1.9);
  } else if (surface === 'wood') { // chapa apoiada em vigas: caixa de ressonância
    const W = [[128, 0.045, 1.3], [222, 0.036, 1.2], [365, 0.026, 1], [610, 0.017, 0.7], [1120, 0.009, 0.4]];
    lay(out, vib(hits(60 * v ** 0.8, 0.5, 0.35, 0.8), sr, damp(W, 0.22)), 0.6, 'rms');
    hiss(720, 0.5, 0.42); hiss(2600, 0.6, 0.10); lay(out, knobs(0.034, 1), 0.08, 'rms');
    J(0.62, 0.8, damp(W, 0.6), 2.9); J(0.62, 0.2, [[1650, 0.006, 0.8], [2480, 0.004, 0.6]], 1.0);
  } else if (surface === 'metal') { // chapa e grade de andaime: oco, com zumbido dos dentes da grade
    const M = [[143, 0.07, 0.9], [287, 0.10, 0.8], [541, 0.10, 0.6], [987, 0.08, 0.42], [1613, 0.06, 0.3], [2490, 0.04, 0.2], [3720, 0.025, 0.12]];
    lay(out, vib(hits(45 * v ** 0.8, 0.22, 0.16, 0.9), sr, damp(M, 0.09)), 0.7, 'rms'); // o peso do pneu abafa a chapa
    hiss(1500, 0.5, 0.36); lay(out, filt(knobs(0.03, 1), sr, 'bp', Math.min(5200, v / 0.03 * 1.6), 0.8), 0.24, 'rms');
    J(2.0, 0.35, damp(M, 0.45), 3.4, true);
  } else if (surface === 'carpet') {
    lay(out, vib(hits(50 * v ** 0.8, 1.6, 0.5, 0.5), sr, TIRE.slice(0, 3)), 0.6, 'rms');
    hiss(420, 0.5, 0.75); hiss(1900, 0.5, 0.13);
  } else if (surface === 'dirt' || surface === 'sand') {
    const d = surface === 'dirt', g = new Float32Array(N), n = (d ? 38 : 60) * v * sec;
    for (let i = 0; i < n; i++) burst(g, sr, r, r() * (sec - 0.05), 0.0006, (d ? 0.0022 : 0.004) * (0.5 + r()), Math.exp(nz(r) * (d ? 1.3 : 0.5)) * 0.35);
    lay(out, filt(g, sr, 'bp', d ? 1900 : 2500, 0.45), d ? 0.7 : 0.75, 'rms');
    lay(out, vib(hits((d ? 45 : 14) * v ** 0.8, 1.4, 0.9, 0.9), sr, TIRE), d ? 0.6 : 0.25, 'rms');
    lay(out, body(d ? 420 : 300), d ? 0.45 : 0.55, 'rms');
  } else { // paralelepípedo
    const e = new Float32Array(N);
    for (let d = 0; d < v * sec; d += 0.12 * (0.7 + r() * 0.6)) { const a = Math.exp(nz(r) * 0.6); pulse(e, sr, d / v, 1.3, 1.5 * a); pulse(e, sr, (d + 1.25) / v, 1.1, 1.1 * a); }
    lay(out, vib(e, sr, [...TIRE, ...FRAME, ...RIM]), 0.9, 'rms'); hiss(950, 0.5, 0.4);
    const c = new Float32Array(N); chainRattle(c, sr, r, 0, sec, 10 * v * sec / 4, 0.5); lay(out, c, 0.14, 'rms');
  }
  env(out, (t, i) => 0.62 + 0.5 * rough[i] + 0.22 * slow[i], sr);
  return loopify([out], sr, xf, 0.13);
}

// ---------- roda livre: 36 dentes, 2 grupos de garras; irregularidade que se repete a cada volta ----------
export const HUB_SPEEDS = [2.5, 5, 10, 20];
function hub(v, seed) {
  const sr = SRL, r = rng(seed), rev = v / 2.325, turns = Math.max(3, Math.round(rev * 2)), sec = turns / rev, e = new Float32Array(Math.round(sec * sr) * 2);
  const teeth = 36, am = [], tm = [];
  for (let i = 0; i < teeth; i++) { am.push(0.55 + r() * 0.45 + 0.25 * Math.sin(i / teeth * TAU)); tm.push(nz(r) * 0.08); }
  const step = 1 / (rev * teeth), half = e.length / 2;
  for (let k = 0; k < turns * teeth * 2; k++) {
    const i = k % teeth, t = (k + tm[i] + 0.1 + nz(r) * 0.015) * step;
    pulse(e, sr, t, 0.10, am[i]); pulse(e, sr, t + 0.00045, 0.10, -0.55 * am[i]); pulse(e, sr, t + 0.0021, 0.16, 0.22 * am[i]);
  }
  const x = modal(e, sr, [[1780, 0.0022, 0.45], [2950, 0.0018, 0.8], [4350, 0.0014, 0.8], [6900, 0.0010, 0.5], [9800, 0.0007, 0.25], [640, 0.004, 0.25]]);
  // a segunda metade é regime permanente: emenda exata, sem fusão
  const y = x.slice(half, half * 2); scale([y], 0.10 / rmsOf(y));
  for (let i = 0; i < y.length; i++) y[i] = Math.tanh(y[i] * 1.2) / 1.2;
  let m = 0; for (const q of y) m += q / y.length; for (let i = 0; i < y.length; i++) y[i] -= m;
  return [y];
}
function chainDrive(seed) { // elos entrando na coroa (~34/s a 1 volta/s) e o esforço do pedal, 2 por volta
  const sr = SRL, r = rng(seed), xf = 0.2, sec = 4 + xf, x = buf(sec, sr), e = buf(sec, sr), lo = buf(sec, sr);
  for (let k = 0; k < 47 * sec; k++) { const t = k / 47 + nz(r) * 0.0012, load = 0.45 + 0.55 * Math.abs(Math.sin(Math.PI * 1.5 * t * 2)); pulse(e, sr, t, 0.2, load * (0.5 + r() * 0.5)); pulse(lo, sr, t + 0.001, 1.1, 0.3 * load); }
  lay(x, vib(e, sr, LINK), 0.75, 'rms'); lay(x, vib(lo, sr, FRAME), 0.35, 'rms');
  const h = filt(noise(sec, sr, r), sr, 'bp', 3200, 0.5); env(h, (t) => 0.2 + 0.8 * Math.abs(Math.sin(Math.PI * 3 * t)), sr); lay(x, h, 0.3, 'rms');
  return loopify([x], sr, xf, 0.07, true);
}

// ---------- vento no microfone do capacete ----------
function windLow(seed) { // pressão turbulenta: graves que socam o microfone em rajadas
  const sr = SRL, xf = 0.8, sec = 9 + xf, r = rng(seed), com = pink(sec, sr, r);
  return loopify([0, 1].map(() => {
    const x = mix(pink(sec, sr, r), com, 0.8), n = x.length, g = drift(n, sr, 2.2, r), f = drift(n, sr, 11, r);
    filt(x, sr, 'lp', 260, 0.6); filt(x, sr, 'hp', 45, 0.7);
    env(x, (t, i) => 0.35 + 0.9 * g[i] * g[i] + 0.7 * f[i] ** 3, sr); return x;
  }), sr, xf, 0.14);
}
function windHigh(seed) { // chiado do ar passando pelas orelhas
  const sr = SRL, xf = 0.8, sec = 8 + xf, r = rng(seed), com = noise(sec, sr, r);
  return loopify([0, 1].map(() => {
    const x = mix(noise(sec, sr, r), com, 0.6), n = x.length, g = drift(n, sr, 3.1, r), f = drift(n, sr, 17, r);
    filt(x, sr, 'hp', 320, 0.5); filt(x, sr, 'lp', 2100, 0.5); const y = x.slice(); filt(y, sr, 'lp', 1100, 0.5); mix(x, y, 0.8);
    env(x, (t, i) => 0.55 + 0.45 * g[i] + 0.22 * f[i], sr); return x;
  }), sr, xf, 0.11);
}
function windWhistle(seed) { // aberturas do capacete e cabos: assobio instável, nunca nota pura
  const sr = SRL, xf = 0.6, sec = 7 + xf, r = rng(seed);
  return loopify([0, 1].map((c) => {
    const n = Math.round(sec * sr), x = new Float32Array(n), f = drift(n, sr, 1.7, r), g = drift(n, sr, 2.6, r); let b = 0, l = 0;
    for (let i = 0; i < n; i++) { const k = 2 * Math.sin(Math.PI * (680 + c * 70 + 520 * f[i]) / sr); const h = nz(r) - l - 0.07 * b; b += k * h; l += k * b; x[i] = b * g[i] * g[i]; }
    return x;
  }), sr, xf, 0.08);
}

// ---------- helicóptero: 3 pás, 6,5 voltas/s; rotor de cauda, engrenagens e turbina ----------
function heli(inside, seed) {
  const sr = SRL, r = rng(seed), xf = 0.4, sec = 4 + xf, N = Math.round(sec * sr), rot = 6.5, bpf = rot * 3;
  const blade = [1, 0.88, 0.95], chans = [];
  const com = noise(sec, sr, r);
  for (let c = 0; c < 2; c++) {
    const x = new Float32Array(N), e = new Float32Array(N), ns = mix(noise(sec, sr, r), com, 0.8);
    for (let k = -1; k < bpf * sec + 1; k++) { // pulso de pressão de cada pá: compressão lenta e rarefação brusca
      const t = k / bpf + c * 0.0016, a = blade[((k % 3) + 3) % 3];
      pulse(e, sr, t, 16, 0.55 * a); pulse(e, sr, t + 0.0155, inside ? 6 : 3.2, -1.5 * a);
    }
    mix(x, filt(e.slice(), sr, 'lp', inside ? 170 : 420, 0.7), inside ? 1.1 : 1);
    const mid = filt(filt(ns.slice(), sr, 'bp', inside ? 260 : 520, 0.45), sr, 'lp', inside ? 1300 : 2600);
    env(mid, (t) => { const p = (((t - c * 0.0016) * bpf) % 1 + 1) % 1; const a = blade[((Math.floor((t - c * 0.0016) * bpf) % 3) + 3) % 3]; return 0.22 + a * Math.exp(-((p - 0.34) ** 2) / (inside ? 0.022 : 0.010)); }, sr);
    mix(x, mid, inside ? 2.4 : 2.2);
    let ph = 0; // cauda: serra a 69,5 Hz
    const tail = new Float32Array(N); for (let i = 0; i < N; i++) { const t = i / sr; let s = 0; for (let h = 1; h < 12; h++) s += Math.sin(TAU * 69.5 * h * t + h * h) / h ** 0.8; tail[i] = s * (0.8 + 0.2 * Math.sin(TAU * rot * t)); }
    mix(x, filt(tail, sr, 'lp', 900), inside ? 0.035 : 0.07);
    for (let i = 0; i < N; i++) { // engrenagens e turbina, com bandas laterais do rotor
      const t = i / sr, m = 1 + 0.35 * Math.sin(TAU * bpf * t), w = 0.6 * Math.sin(TAU * 0.5 * t);
      x[i] += (inside ? 0.030 : 0.012) * m * (Math.sin(TAU * 1846 * t + w) + 0.5 * Math.sin(TAU * 2310.5 * t) + 0.35 * Math.sin(TAU * 612.5 * t))
        + (inside ? 0.007 : 0.012) * m * (Math.sin(TAU * 7420 * t + w * 3) + 0.5 * Math.sin(TAU * 9155 * t));
    }
    mix(x, filt(filt(ns.slice(), sr, 'hp', 1800), sr, 'lp', 7000), inside ? 0.05 : 0.09); // jato e ar na porta
    if (inside) { // cabine: painéis e fivelas vibrando a cada pá
      const q = new Float32Array(N); for (let k = 0; k < bpf * sec; k++) for (let j = 0; j < 3; j++) if (r() < 0.6) pulse(q, sr, k / bpf + 0.018 + r() * 0.022, 0.4, r() * 0.25);
      modal(q, sr, [[340, 0.02, 0.5], [760, 0.014, 0.4], [1530, 0.01, 0.3], [2700, 0.006, 0.2]], x);
      filt(x, sr, 'pk', 128, 1.2, 5);
    }
    chans.push(x);
  }
  return loopify(chans, sr, xf, 0.17, true);
}

// Baque das pás de perto (pá batendo no vórtice da anterior): estalo seco + onda de pressão grave. Mesma cadência de heliOut.
function rotorSlap(seed) {
  const sr = SRL, r = rng(seed), xf = 0.4, sec = 4 + xf, N = Math.round(sec * sr), bpf = 19.5, blade = [1, 0.84, 0.93], out = [];
  for (let c = 0; c < 2; c++) {
    const e = new Float32Array(N), x = new Float32Array(N), air = noise(sec, sr, r), d = c * 0.0011;
    for (let k = -1; k < bpf * sec + 1; k++) { const t = k / bpf + d, a = blade[((k % 3) + 3) % 3] * (0.9 + 0.1 * Math.sin(TAU * k / 13)); pulse(e, sr, t, 7, 0.7 * a); pulse(e, sr, t + 0.0068, 1.5, -2.1 * a); pulse(e, sr, t + 0.0084, 3.4, 0.9 * a); }
    mix(x, filt(e.slice(), sr, 'lp', 1500, 0.6), 1); mix(x, filt(filt(e.slice(), sr, 'lp', 95, 1.1), sr, 'hp', 34), 3.2); mix(x, filt(e.slice(), sr, 'bp', 240, 0.8), 0.9);
    env(filt(filt(air, sr, 'bp', 900, 0.4), sr, 'hp', 260), (t) => { const p = (((t - d) * bpf) % 1 + 1) % 1; return 0.05 + Math.exp(-((p - 0.2) ** 2) / 0.006); }, sr); mix(x, air, 0.5); out.push(sat(x, 0.9));
  }
  return loopify(out, sr, xf, 0.2, true);
}

// ---------- freio, derrapagem, raspão ----------
function brakeRub(seed) {
  const sr = SRL, r = rng(seed), xf = 0.3, sec = 3 + xf, x = noise(sec, sr, r), y = x.slice(), n = x.length, g = drift(n, sr, 26, r);
  filt(x, sr, 'bp', 3400, 1.1); filt(y, sr, 'bp', 820, 1.4); mix(x, y, 0.5);
  env(x, (t, i) => (0.5 + 0.35 * Math.sin(TAU * 13 / 3 * t) + 0.5 * g[i]), sr); // disco levemente empenado
  return loopify([x], sr, xf, 0.08);
}
function brakeSqueal(seed) { // pastilha agarra-solta: modos do disco modulados pela aspereza
  const sr = SRL, r = rng(seed), xf = 0.3, sec = 3 + xf, n = Math.round(sec * sr), x = new Float32Array(n), a = drift(n, sr, 9, r), f = drift(n, sr, 5, r), ro = filt(noise(sec, sr, r), sr, 'lp', 160); let ph = 0;
  for (let i = 0; i < n; i++) { ph += TAU * (2140 + 26 * f[i] + ro[i] * 160) / sr; x[i] = (Math.sin(ph) + 0.42 * Math.sin(2 * ph + 0.6) + 0.22 * Math.sin(3 * ph) + 0.1 * Math.sin(4 * ph)) * (0.25 + a[i]) * (0.8 + 2 * Math.abs(ro[i])); }
  mix(x, filt(noise(sec, sr, r), sr, 'bp', 3000, 0.8), 0.25);
  return loopify([x], sr, xf, 0.07);
}
function skid(seed) { // borracha travada arrastando
  const sr = SRL, r = rng(seed), xf = 0.3, sec = 3 + xf, n = Math.round(sec * sr), e = new Float32Array(n), w = drift(n, sr, 30, r); let ph = 0;
  for (let i = 0; i < n; i++) { ph += (175 + 90 * w[i]) / sr; if (ph >= 1) { ph -= 1; pulse(e, sr, i / sr, 0.7, 0.5 + r()); } e[i] += nz(r) * 0.22; }
  const x = modal(e, sr, [[240, 0.006, 0.6], [560, 0.005, 0.8], [980, 0.004, 0.8], [1720, 0.003, 0.5], [2900, 0.002, 0.35]]);
  return loopify([x], sr, xf, 0.11);
}
function scrape(seed) { // manga e punho raspando na parede
  const sr = SR, r = rng(seed), x = noise(0.55, sr, r), g = drift(x.length, sr, 60, r); filt(x, sr, 'bp', 2300, 0.5);
  env(x, (t, i) => (0.25 + g[i] ** 2 * 1.4) * Math.min(1, t / 0.012) * Math.exp(-t / 0.16), sr);
  const lo = new Float32Array(x.length), e = new Float32Array(x.length); pulse(e, sr, 0.002, 1.2, 2.2); for (let i = 0; i < 26; i++) pulse(e, sr, 0.01 + r() * 0.3, 0.4, r() * 0.8); modal(e, sr, [...FRAME, ...RIM], lo); lay(x, lo, 0.5 * peakOf(x));
  return shot([x], sr, 0.8);
}

// ---------- pancadas ----------
function step(seed) { // quina de degrau: pneu, aro, quadro e corrente
  const sr = SR, r = rng(seed), n = 0.32, x = buf(n, sr), e = buf(n, sr), s = buf(n, sr), c = buf(n, sr);
  lay(x, thud(buf(n, sr), sr, 0, 185, 84, 0.026, 1), 0.62);
  burst(s, sr, r, 0, 0.0006, 0.010, 1); burst(s, sr, r, 0.03, 0.001, 0.007, 0.4); filt(s, sr, 'bp', 780 + r() * 300, 0.5); lay(x, s, 0.75);
  pulse(e, sr, 0, 0.7, 2.2); pulse(e, sr, 0.028 + r() * 0.01, 0.9, 0.9); lay(x, vib(e, sr, jit([...TIRE, ...FRAME, ...RIM], r)), 0.95);
  lay(x, chainRattle(c, sr, r, 0.008, 0.09, 10, 1), 0.30);
  return shot([x], sr, 0.85);
}
function bump(seed) {
  const sr = SR, r = rng(seed), n = 0.28, x = buf(n, sr), e = buf(n, sr), s = buf(n, sr), c = buf(n, sr);
  lay(x, thud(buf(n, sr), sr, 0, 165, 82, 0.024, 1), 0.55); pulse(e, sr, 0, 1.6, 1.8); lay(x, vib(e, sr, jit([...TIRE, ...FRAME], r)), 0.75);
  burst(s, sr, r, 0, 0.001, 0.009, 1); lay(x, filt(s, sr, 'bp', 620, 0.5), 0.75); lay(x, chainRattle(c, sr, r, 0.01, 0.07, 6, 1), 0.16);
  return shot([x], sr, 0.8);
}
function land(hard, seed) { // pneus estalam, garfo vai ao fundo, quadro e corrente respondem
  const sr = SR, r = rng(seed), n = hard ? 0.95 : 0.6, x = buf(n, sr), e = buf(n, sr), s = buf(n, sr), b = buf(n, sr), c = buf(n, sr);
  for (const [t, a] of [[0, 1], [0.034 + r() * 0.02, 0.85]]) { // traseira primeiro, dianteira logo depois
    thud(b, sr, t, hard ? 200 : 170, hard ? 60 : 74, hard ? 0.080 : 0.045, a);
    burst(s, sr, r, t, 0.0005, 0.022, a); pulse(e, sr, t, 0.8, a);
  }
  if (hard) { pulse(e, sr, 0.082, 1.2, 1.2); thud(b, sr, 0.08, 230, 96, 0.05, 0.7); } // fim de curso
  lay(x, b, hard ? 1 : 0.75); lay(x, filt(s, sr, 'bp', hard ? 1000 : 820, 0.4), 1.15); lay(x, vib(e, sr, jit([...TIRE, ...FRAME, ...RIM], r)), 0.95);
  lay(x, chainRattle(c, sr, r, 0.03, hard ? 0.32 : 0.18, hard ? 34 : 16, 1), hard ? 0.42 : 0.25);
  sat(x, hard ? 1.1 : 0.7); // o microfone cede: os graves ganham harmônicos audíveis em celular
  return shot([x], sr, 0.95, 0.08);
}
function suspension(up, seed) { // óleo passando pelas válvulas
  const sr = SR, r = rng(seed), sec = up ? 0.34 : 0.22, x = noise(sec, sr, r), y = x.slice(); filt(x, sr, 'bp', up ? 2600 : 1500, 1.1); filt(y, sr, 'bp', up ? 700 : 420, 2); mix(x, y, 0.7);
  env(x, (t) => Math.min(1, t / 0.02) * Math.exp(-((t / sec) ** 2) * (up ? 4 : 6)), sr); const e = buf(sec, sr); pulse(e, sr, sec * 0.7, 1.5, up ? 0.35 : 0.1); lay(x, vib(e, sr, FRAME), peakOf(x) * 0.5);
  return shot([x], sr, 0.6);
}
function chainSlap(seed) { const sr = SR, r = rng(seed), x = buf(0.4, sr); const e = buf(0.4, sr); for (let i = 0; i < 5; i++) pulse(e, sr, i * 0.042 + r() * 0.012, 0.8, 1.3 * Math.exp(-i * 0.5)); lay(x, vib(e, sr, jit(FRAME, r)), 0.7); lay(x, chainRattle(buf(0.4, sr), sr, r, 0, 0.24, 26, 1), 0.6); return shot([x], sr, 0.7); }
function gear(seed) { const sr = SR, r = rng(seed), x = buf(0.22, sr), e = buf(0.22, sr); pulse(e, sr, 0.001, 0.25, 0.9); pulse(e, sr, 0.021, 0.2, 0.5); pulse(e, sr, 0.088, 0.5, 1.5); modal(e, sr, [[620, 0.009, 0.5], ...LINK], x); lay(x, chainRattle(buf(0.22, sr), sr, r, 0.085, 0.05, 8, 1), peakOf(x)); return shot([x], sr, 0.6); }

function crash(seed) { // choque, bike quicando, corpo e deslize
  const sr = SR, r = rng(seed), sec = 2.6, x = buf(sec, sr), e = buf(sec, sr);
  const T = [[0, 1.3], [0.19, 0.7], [0.43, 0.9], [0.72, 0.5], [1.02, 0.36], [1.3, 0.2]];
  const METAL = [[231, 0.05, 0.6], [417, 0.06, 0.5], [733, 0.05, 0.4], [1290, 0.05, 0.3], [2130, 0.04, 0.22], [3380, 0.03, 0.14], [5120, 0.02, 0.08]];
  for (const [t0, a] of T) {
    const t = t0 + r() * 0.03, s = buf(sec, sr); lay(x, thud(buf(sec, sr), sr, t, 180, 66, 0.07, 1), a); burst(s, sr, r, t, 0.0005, 0.024, 1); lay(x, filt(s, sr, 'bp', 1100, 0.4), a);
    e.fill(0); pulse(e, sr, t, 0.6, 1); pulse(e, sr, t + 0.03 + r() * 0.03, 0.45, 0.6); lay(x, vib(e, sr, jit(METAL, r, 0.12)), 0.85 * a);
    lay(x, chainRattle(buf(sec, sr), sr, r, t, 0.2, 26 * a + 4, 1), 0.4 * a);
  }
  const s = noise(sec, sr, r), g = drift(s.length, sr, 34, r); filt(s, sr, 'bp', 1500, 0.45); // tecido e metal no concreto
  env(s, (t, i) => (0.15 + g[i] ** 2) * Math.min(1, Math.max(0, (t - 0.05) / 0.08)) * Math.exp(-t / 0.55), sr); lay(x, s, 0.7);
  const c = drift(x.length, sr, 6, r), L = x.slice(), R = x.slice(); env(L, (t, i) => 0.8 + 0.35 * c[i], sr); env(R, (t, i) => 1.15 - 0.35 * c[i], sr);
  sat(L, 0.7); sat(R, 0.7); return shot([L, R], sr, 0.97, 0.3);
}

// ---------- piloto ----------
function breath(kind, seed) { // sopro pelo trato vocal: só ar, sem voz
  const P = { inCalm: [0.95, 0.4, 0.5, [[900, 1.2, 0.5], [2300, 1.6, 1], [3900, 1.8, 0.7]]], exCalm: [1.15, 0.22, 0.45, [[520, 1.1, 1], [1500, 1.6, 0.6], [2600, 2, 0.35]]],
    inHard: [0.52, 0.45, 0.8, [[1050, 1.3, 0.7], [2500, 1.8, 1], [4300, 1.6, 0.8]]], exHard: [0.62, 0.14, 0.9, [[610, 1.2, 1.1], [1380, 1.7, 0.9], [2700, 1.8, 0.5]]],
    gasp: [0.36, 0.3, 1, [[1200, 1.5, 0.8], [2800, 1.8, 1], [4700, 1.6, 0.9]]], huff: [0.42, 0.05, 1, [[560, 1.1, 1.5], [1180, 1.6, 1], [2500, 1.8, 0.45]]] }[kind];
  const [sec, pk, , F] = P, sr = SR, r = rng(seed), src = noise(sec, sr, r), x = new Float32Array(src.length), j = 1 + nz(r) * 0.07;
  for (const [f, q, a] of F) mix(x, filt(src.slice(), sr, 'bp', f * j, q), a); mix(x, filt(src, sr, 'hp', 5000), 0.05);
  const g = drift(x.length, sr, 28, r), p = pk * sec;
  env(x, (t, i) => (0.8 + 0.4 * g[i]) * (t < p ? Math.sin(t / p * Math.PI / 2) ** 1.6 : Math.cos((t - p) / (sec - p) * Math.PI / 2) ** 1.5), sr);
  return shot([x], sr, 0.7, 0.04);
}
function heart() { const sr = SR, x = buf(0.45, sr); thud(x, sr, 0.003, 105, 52, 0.045, 1); thud(x, sr, 0.004, 165, 118, 0.026, 0.45); thud(x, sr, 0.17, 125, 64, 0.032, 0.62); thud(x, sr, 0.171, 190, 140, 0.02, 0.3); return shot([x], sr, 0.8, 0.1); }

// ---------- lugar: altura, obra, interior ----------
function ambHigh(seed) { // ar nas estruturas e cidade muito abaixo
  const sr = SRL, xf = 1, sec = 10 + xf, r = rng(seed);
  return loopify([0, 1].map((c) => {
    const n = Math.round(sec * sr), city = filt(pink(sec, sr, r), sr, 'lp', 210), g = drift(n, sr, 0.5, r), x = city, a = filt(noise(sec, sr, r), sr, 'bp', 430 + c * 40, 5), h = drift(n, sr, 0.7, r);
    for (let i = 0; i < n; i++) x[i] = x[i] * (0.7 + 0.5 * g[i]) + a[i] * h[i] ** 2 * 4; return x;
  }), sr, xf, 0.09);
}
function ambRoom(seed) { // laje vazia: gerador distante, zumbido elétrico, ar parado
  const sr = SRL, xf = 0.5, sec = 6 + xf, r = rng(seed);
  return loopify([0, 1].map((c) => { const x = filt(pink(sec, sr, r), sr, 'lp', 380), n = x.length, g = drift(n, sr, 4, r); for (let i = 0; i < n; i++) { const t = i / sr; x[i] = x[i] * 0.8 + (0.09 * Math.sin(TAU * 50 * t) + 0.07 * Math.sin(TAU * 100 * t + c) + 0.03 * Math.sin(TAU * 150 * t) + 0.02 * Math.sin(TAU * 300 * t + 2 * c)) * (0.8 + 0.4 * g[i]); } return x; }), sr, xf, 0.08);
}
function hammer(seed) { const sr = SR, r = rng(seed), n = 3 + Math.floor(r() * 3), x = buf(n * 0.42 + 0.9, sr), e = buf(n * 0.42 + 0.9, sr), k = 0.9 + r() * 0.3; for (let i = 0; i < n; i++) pulse(e, sr, i * 0.40 + r() * 0.035, 0.25, 0.7 + r() * 0.5); modal(e, sr, [[412 * k, 0.09, 0.25], [1135 * k, 0.14, 0.5], [2210 * k, 0.11, 0.5], [3620 * k, 0.07, 0.35], [5230 * k, 0.04, 0.2]], x); filt(x, sr, 'lp', 4200, 0.6); return shot([x], sr, 0.7, 0.1); }
function clang(seed) { const sr = SR, r = rng(seed), x = buf(2, sr), e = buf(2, sr), k = 0.8 + r() * 0.5; let t = 0.002, a = 1.2; for (let i = 0; i < 7; i++) { pulse(e, sr, t, 0.35, a); t += 0.21 * 0.74 ** i + r() * 0.02; a *= 0.62; } modal(e, sr, [[196 * k, 0.3, 0.5], [540 * k, 0.42, 0.5], [1052 * k, 0.34, 0.45], [1718 * k, 0.26, 0.35], [2570 * k, 0.18, 0.25], [3890 * k, 0.1, 0.15]], x); return shot([x], sr, 0.7, 0.2); } // vergalhão/tubo caindo
function grinder(seed) { const sr = SR, r = rng(seed), sec = 2.4, n = Math.round(sec * sr), x = new Float32Array(n), w = drift(n, sr, 5, r), g = drift(n, sr, 40, r); let ph = 0; for (let i = 0; i < n; i++) { const t = i / sr, load = t > 0.5 && t < 1.9 ? 1 : 0.3; ph += TAU * (1.1 - 0.17 * load + 0.05 * w[i]) * 640 * Math.min(1, t * 3 + 0.4) / sr; x[i] = 0.25 * (Math.sin(ph) + 0.6 * Math.sin(2 * ph) + 0.4 * Math.sin(3.01 * ph)) + nz(r) * load * (0.4 + g[i]) * 0.7; } filt(x, sr, 'bp', 2700, 0.6); env(x, (t) => Math.min(1, t / 0.25) * Math.min(1, (sec - t) / 0.6), sr); return shot([x], sr, 0.55, 0.2); }
function tarp(seed) { // lona ou rede estalando ao vento
  const sr = SR, r = rng(seed), sec = 0.9, x = buf(sec, sr); let t = 0.01; while (t < 0.62) { const a = 0.4 + r() * 0.8; burst(x, sr, r, t, 0.003, 0.012 + r() * 0.03, a); thud(x, sr, t, 150, 85, 0.02, a * 0.5); t += 0.05 + r() * 0.11; }
  filt(x, sr, 'lp', 2300, 0.6); filt(x, sr, 'hp', 90); return shot([x], sr, 0.7, 0.1); }
function whoosh(seed) { // coluna/batente passando rente
  const sr = SR, r = rng(seed), sec = 0.36, n = Math.round(sec * sr), x = new Float32Array(n); let b = 0, l = 0; for (let i = 0; i < n; i++) { const u = (i / n - 0.45) / 0.17, g = Math.exp(-u * u), k = 2 * Math.sin(Math.PI * (380 + 1300 * g * (u < 0 ? 1 : 0.75)) / sr); const h = nz(r) - l - 0.9 * b; b += k * h; l += k * b; x[i] = (b + l * 0.6) * g; } return shot([x], sr, 0.7, 0.05); }
function gust(seed) { const sr = SR, r = rng(seed), sec = 0.9, x = pink(sec, sr, r); filt(x, sr, 'lp', 900, 0.6); env(x, (t) => Math.min(1, t / 0.09) ** 2 * Math.exp(-Math.max(0, t - 0.09) / 0.2), sr); return shot([x], sr, 0.75, 0.2); }
// ---------- manobras no ar ----------
function cloth(seed) { // camisa e calça batendo no vento: ruído macio com estalos de tecido
  const sr = SRL, r = rng(seed), xf = 0.4, sec = 4 + xf; const com = noise(sec, sr, r);
  return loopify([0, 1].map(() => { const x = mix(noise(sec, sr, r), com, 0.7), n = x.length, f = drift(n, sr, 23, r), g = drift(n, sr, 3, r); filt(x, sr, 'bp', 900, 0.4); env(x, (t, i) => 0.12 + f[i] ** 3 * (0.6 + g[i]) * 1.6, sr);
    const s = buf(sec, sr); for (let t = 0; t < sec; t += 0.045 + r() * 0.09) burst(s, sr, r, t, 0.0015, 0.004 + r() * 0.008, r() ** 2); lay(x, filt(s, sr, 'bp', 1500, 0.5), 0.8 * peakOf(x)); return x; }), sr, xf, 0.09);
}
function swish(seed) { // corpo ou bike girando rápido: ar + tecido
  const sr = SR, r = rng(seed), sec = 0.5, w = noise(sec, sr, r), x = new Float32Array(w.length), f = drift(w.length, sr, 30, r); let b = 0, l = 0;
  for (let i = 0; i < x.length; i++) { const u = (i / x.length - 0.4) / 0.2, g = Math.exp(-u * u), k = 2 * Math.sin(Math.PI * (420 + 900 * g) / sr), h = w[i] - l - 0.8 * b; b += k * h; l += k * b; x[i] = (b + 0.5 * l) * g * (0.6 + 0.6 * f[i]); }
  return shot([x], sr, 0.7, 0.05);
}
function barspin(seed) { // rolamento da caixa de direção girando e cabos roçando o quadro
  const sr = SR, r = rng(seed), n = 0.46, x = buf(n, sr), e = buf(n, sr), g = noise(n, sr, r); filt(g, sr, 'bp', 2100, 0.8); env(g, (t) => Math.sin(Math.PI * Math.min(1, t / 0.4)) ** 1.3, sr); lay(x, g, 0.3);
  for (let t = 0.02; t < 0.38; t += 0.011 + r() * 0.012) pulse(e, sr, t, 0.3, 0.2 + r() * 0.5); pulse(e, sr, 0.17, 0.9, 1.3); pulse(e, sr, 0.29, 0.7, 0.9); lay(x, vib(e, sr, jit([...FRAME, ...RIM], r)), 0.7);
  return shot([x], sr, 0.7, 0.05);
}
function grab(seed) { // luvas batendo de volta na borracha da manopla
  const sr = SR, r = rng(seed), n = 0.24, x = buf(n, sr), s = buf(n, sr), e = buf(n, sr), t2 = 0.022 + r() * 0.03;
  lay(x, mix(thud(buf(n, sr), sr, 0.001, 260, 135, 0.014, 1), thud(buf(n, sr), sr, t2, 240, 125, 0.014, 0.8)), 0.55); burst(s, sr, r, 0.001, 0.0008, 0.007, 1); burst(s, sr, r, t2, 0.0008, 0.007, 0.8); lay(x, filt(s, sr, 'bp', 950, 0.6), 0.9);
  pulse(e, sr, 0.001, 0.8, 1); pulse(e, sr, t2, 0.8, 0.8); lay(x, vib(e, sr, jit(FRAME, r)), 0.45);
  return shot([x], sr, 0.75);
}
function grunt(seed) { // esforço contido, boca quase fechada: pouca voz, muito ar
  const sr = SR, r = rng(seed), n = 0.34, N = Math.round(n * sr), src = new Float32Array(N), w = drift(N, sr, 60, r), x = buf(n, sr), f0 = 132 + r() * 26; let ph = 0;
  for (let i = 0; i < N; i++) { const u = i / N; ph += f0 * (1 + 0.22 * Math.sin(Math.PI * Math.min(1, u * 1.6)) - 0.25 * u + (w[i] - 0.5) * 0.09) / sr; const p = ph % 1; src[i] = (p < 0.6 ? Math.sin(Math.PI * p / 0.6) ** 2 : 0) * 0.5 * Math.exp(-u * 2.2) * (0.7 + 0.6 * w[i]) + nz(r) * 0.2; }
  filt(src, sr, 'hp', 110); for (const [f, q, a] of [[470, 4, 1], [1020, 6, 0.45], [2350, 6, 0.18]]) mix(x, filt(src.slice(), sr, 'bp', f * (0.95 + r() * 0.1), q), a); filt(x, sr, 'lp', 2600);
  env(x, (t) => Math.min(1, t / 0.025) * Math.cos(Math.min(1, t / n) * Math.PI / 2) ** 1.4, sr); return shot([x], sr, 0.6, 0.05);
}
function applause(seed) { // operários: palmas, batidas em tubo e assobios
  const sr = SR, r = rng(seed), sec = 6.5, L = buf(sec, sr), R = buf(sec, sr), pipe = buf(sec, sr);
  for (let p = 0; p < 16; p++) { const f = 850 + r() * 1100, rate = 3.4 + r() * 1.8, pan = r(), a = 0.3 + r() * 0.7, y = buf(sec, sr); let t = 0.1 + r() * 0.7; const end = 4 + r() * 2; while (t < end) { burst(y, sr, r, t, 0.0004, 0.006 + r() * 0.006, a * (0.6 + r() * 0.5)); t += (1 + nz(r) * 0.09) / rate; } filt(y, sr, 'bp', f, 1.3); mix(L, y, 1 - pan); mix(R, y, pan); }
  for (let k = 0; k < 12; k++) pulse(pipe, sr, 0.5 + k * 0.31 + r() * 0.02, 0.3, 0.5); const pp = modal(pipe, sr, [[620, 0.035, 0.12], [1480, 0.045, 0.14], [2690, 0.03, 0.08]]); mix(L, pp, 0.35); mix(R, pp, 0.12);
  const wh = buf(sec, sr); for (const [t0, d] of [[0.8, 0.5], [2.4, 0.7]]) { let ph = 0; const i0 = Math.round(t0 * sr), n = Math.round(d * sr); for (let i = 0; i < n; i++) { const u = i / n; ph += TAU * (1750 + 900 * Math.sin(Math.PI * Math.min(1, u * 1.3)) + 60 * nz(r)) / sr; wh[i0 + i] += 0.10 * Math.sin(ph) * Math.sin(Math.PI * u) ** 0.6; } } mix(L, wh, 0.4); mix(R, wh, 0.9);
  env(L, (t) => Math.min(1, Math.max(0, (sec - t) / 1.6)), sr); env(R, (t) => Math.min(1, Math.max(0, (sec - t) / 1.6)), sr); return shot([L, R], sr, 0.8, 0.4);
}
function beep(kind) { // bipes de ciclocomputador: piezo pequeno
  const sr = SR, S = { tap: [[0, 2350, 0.035]], back: [[0, 1760, 0.04]], start: [[0, 1760, 0.055], [0.085, 2637, 0.12]] }[kind], x = buf(kind === 'start' ? 0.3 : 0.09, sr);
  for (const [t, f, d] of S) for (let i = Math.round(t * sr); i < x.length; i++) { const u = i / sr - t; if (u > d + 0.02) break; x[i] += (Math.sin(TAU * f * u) + 0.3 * Math.sin(TAU * 3 * f * u)) * Math.min(1, u / 0.002) * (u < d ? 1 : Math.exp(-(u - d) / 0.004)); }
  return shot([x], sr, 0.35, 0.01);
}

// Impulso de sala de concreto vazia: reflexões iniciais e cauda em que os agudos morrem antes.
export function roomIR(sr, rt = 1.25, seed = 77) {
  const r = rng(seed), n = Math.round(rt * sr), out = [];
  for (let c = 0; c < 2; c++) {
    const x = new Float32Array(n); let l = 0;
    for (let i = 0; i < n; i++) { const t = i / sr, k = 1 - Math.exp(-TAU * (900 + 6500 * Math.exp(-t / 0.22)) / sr); l += k * (nz(r) - l); x[i] = l * Math.exp(-6.9 * t / rt) * Math.min(1, Math.max(0, (t - 0.012) / 0.05)) * 0.55; }
    for (let k = 0; k < 11; k++) pulse(x, sr, 0.007 + k * 0.0052 + r() * 0.005, 0.12, (0.95 * 0.82 ** k) * (r() < 0.4 ? -1 : 1));
    for (let i = 0; i < 400; i++) x[n - 1 - i] *= i / 400;
    filt(x, sr, 'hp', 110); out.push(x);
  }
  let e = 0; for (const x of out) for (const v of x) e += v * v; return scale(out, 1 / Math.sqrt(e / 2));
}

// Ordem = prioridade de carregamento (o que a abertura precisa vem primeiro).
export const SURFACES = ['concrete', 'wood', 'metal', 'carpet', 'dirt', 'stone', 'sand'];
export const RECIPES = [];
const add = (name, sr, fn) => RECIPES.push({ name, sr, fn });
add('uiTap', SR, () => beep('tap')); add('uiBack', SR, () => beep('back')); add('uiStart', SR, () => beep('start'));
add('heliIn', SRL, () => heli(true, 11)); add('heliOut', SRL, () => heli(false, 12)); add('rotorSlap', SRL, () => rotorSlap(13));
add('windLow', SRL, () => windLow(21)); add('windHigh', SRL, () => windHigh(22)); add('whistle', SRL, () => windWhistle(23));
['inCalm', 'exCalm', 'inHard', 'exHard', 'gasp', 'huff'].forEach((k, i) => { for (let v = 0; v < 2; v++) add(k + v, SR, () => breath(k, 100 + i * 7 + v)); });
add('heart', SR, heart);
for (let v = 0; v < 2; v++) { add('landHard' + v, SR, () => land(true, 200 + v)); add('landSoft' + v, SR, () => land(false, 210 + v)); }
SURFACES.forEach((s, i) => TIRE_SPEEDS.forEach((v, k) => add(`tire_${s}_${k}`, SRL, () => tire(s, v, 300 + i * 10 + k))));
HUB_SPEEDS.forEach((v, k) => add('hub' + k, SRL, () => hub(v, 40)));
add('chain', SRL, () => chainDrive(45));
for (let v = 0; v < 5; v++) add('step' + v, SR, () => step(230 + v));
for (let v = 0; v < 3; v++) { add('bump' + v, SR, () => bump(240 + v)); add('slap' + v, SR, () => chainSlap(250 + v)); }
add('susDown', SR, () => suspension(false, 260)); add('susUp', SR, () => suspension(true, 261));
add('gear0', SR, () => gear(262)); add('gear1', SR, () => gear(263));
add('brake', SRL, () => brakeRub(270)); add('squeal', SRL, () => brakeSqueal(271)); add('skid', SRL, () => skid(272));
add('scrape0', SR, () => scrape(273)); add('scrape1', SR, () => scrape(274));
add('crash0', SR, () => crash(280)); add('crash1', SR, () => crash(281));
add('ambHigh', SRL, () => ambHigh(290)); add('ambRoom', SRL, () => ambRoom(291));
for (let v = 0; v < 3; v++) { add('whoosh' + v, SR, () => whoosh(400 + v)); add('tarp' + v, SR, () => tarp(405 + v)); }
add('cloth', SRL, () => cloth(430)); for (let v = 0; v < 2; v++) { add('swish' + v, SR, () => swish(431 + v)); add('barspin' + v, SR, () => barspin(434 + v)); add('grab' + v, SR, () => grab(437 + v)); add('grunt' + v, SR, () => grunt(440 + v)); }
add('gust0', SR, () => gust(410)); add('hammer0', SR, () => hammer(411)); add('hammer1', SR, () => hammer(412));
add('clang0', SR, () => clang(413)); add('clang1', SR, () => clang(414)); add('grinder0', SR, () => grinder(415)); add('applause', SR, () => applause(420));
