// Texturas da fase: fotos de assets/img quando existem, e o resto procedural em canvas (repetível, altura -> normal).
import * as THREE from 'three';

export function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ruído de valor repetível, somando oitavas; fx/fy = células na primeira oitava
export function fbm(W, H, fx, fy, oct, seed, gain = 0.5) {
  const out = new Float32Array(W * H); let amp = 1, tot = 0;
  for (let o = 0; o < oct; o++) {
    const r = rng(seed + o * 101), g = new Float32Array(fx * fy);
    for (let i = 0; i < g.length; i++) g[i] = r();
    const xi = new Int32Array(W), xj = new Int32Array(W), xf = new Float32Array(W);
    for (let x = 0; x < W; x++) { const u = x * fx / W, i = Math.floor(u), f = u - i; xi[x] = i; xj[x] = (i + 1) % fx; xf[x] = f * f * (3 - 2 * f); }
    for (let y = 0; y < H; y++) {
      const v = y * fy / H, j = Math.floor(v); let f = v - j; f = f * f * (3 - 2 * f);
      const a = j * fx, b = ((j + 1) % fy) * fx, row = y * W;
      for (let x = 0; x < W; x++) {
        const i = xi[x], k = xj[x], t = xf[x];
        const p = g[a + i] + (g[a + k] - g[a + i]) * t, q = g[b + i] + (g[b + k] - g[b + i]) * t;
        out[row + x] += amp * (p + (q - p) * f);
      }
    }
    tot += amp; amp *= gain; fx = Math.min(fx * 2, W); fy = Math.min(fy * 2, H);
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
export const sm = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };
const cl = (x) => x < 0 ? 0 : x > 255 ? 255 : x;

export function canvas(W, H = W) { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; }
export function bake(W, H, fn) {
  const c = canvas(W, H), g = c.getContext('2d'), im = g.createImageData(W, H), d = im.data, o = [0, 0, 0, 255];
  for (let y = 0, i = 0; y < H; y++) for (let x = 0; x < W; x++, i++) { o[3] = 255; fn(i, x, y, o); d[i * 4] = cl(o[0]); d[i * 4 + 1] = cl(o[1]); d[i * 4 + 2] = cl(o[2]); d[i * 4 + 3] = cl(o[3]); }
  g.putImageData(im, 0, 0); return c;
}
function normalFrom(h, W, H, k) {
  return bake(W, H, (i, x, y, o) => {
    const l = h[y * W + (x + W - 1) % W], r = h[y * W + (x + 1) % W], u = h[((y + H - 1) % H) * W + x], d = h[((y + 1) % H) * W + x];
    const nx = (l - r) * k, ny = (d - u) * k, q = 1 / Math.hypot(nx, ny, 1);
    o[0] = (nx * q * 0.5 + 0.5) * 255; o[1] = (ny * q * 0.5 + 0.5) * 255; o[2] = (q * 0.5 + 0.5) * 255;
  });
}
export function wrap(c, { srgb = true, aniso = 8, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
function strokes(W, H, draw) {
  const c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, W, H);
  for (const [ox, oy] of [[0, 0], [W, 0], [-W, 0], [0, H], [0, -H]]) { g.save(); g.translate(ox, oy); draw(g, rng(77)); g.restore(); }
  const d = g.getImageData(0, 0, W, H).data, out = new Float32Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255 - 0.502;
  return out;
}
export const loadImage = (name) => new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = 'assets/img/' + name; });

// foto + cor média de reserva (se a foto faltar) + escala em metros
const PHOTO = {
  floor: { file: 'concrete-floor.jpg', scale: 5.2, k: 3.2, alt: [150, 146, 138], size: 1024 },
  wall: { file: 'concrete-wall.jpg', scale: 4.8, k: 4, alt: [140, 139, 134], size: 1024 },
  plywood: { file: 'plywood.jpg', scale: 2.44, k: 3.4, alt: [150, 124, 92], size: 1024 },
  rust: { file: 'steel-rust.jpg', scale: 2.2, k: 3, alt: [118, 104, 98], size: 512 },
  tarp: { file: 'tarp.jpg', scale: 3, k: 4, alt: [225, 225, 222], size: 512 },
};
const DEF = {
  block(S) { // alvenaria de bloco com argamassa sobrando
    const a = fbm(S, S, 6, 6, 5, 311), c = fbm(S, S, 120, 120, 3, 33), r = rng(4), n = 8, m = 16, bw = S / n, bh = S / m, h = new Float32Array(S * S), tone = Array.from({ length: n * m }, () => (r() - .5) * 18);
    const mort = new Float32Array(S * S), w = fbm(S, S, 40, 40, 3, 71);
    for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) { const ro = Math.floor(y / bh), xx = x + (ro & 1) * bw / 2; const dx = Math.min(xx % bw, bw - xx % bw), dy = Math.min(y % bh, bh - y % bh); mort[i] = 1 - sm(.8, 2.4 + w[i] * 3, Math.min(dx, dy)); h[i] = c[i] * .35 + a[i] * .15 + mort[i] * (w[i] - .55) * 1.1; }
    return { h, k: 3.5, scale: 3.2, px: (i, x, y, o) => { const ro = Math.floor(y / bh), co = Math.floor((x + (ro & 1) * bw / 2) / bw) % n; let v = 140 + tone[ro * n + co] + (a[i] - .5) * 40 + (c[i] - .5) * 40; v += mort[i] * (10 + (w[i] - .5) * 44); o[0] = v; o[1] = v * .985; o[2] = v * .95; } };
  },
  plate(S) { // chapa xadrez
    const a = fbm(S, S, 5, 5, 6, 611), c = fbm(S, S, 60, 60, 3, 63), h = new Float32Array(S * S), n = 16, C = S / n;
    for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) { const cx = Math.floor(x / C), cy = Math.floor(y / C), u = (x % C) / C - .5, v = (y % C) / C - .5, s = ((cx + cy) & 1) ? 1 : -1; const p = (u + v * s) * .707, q = (u * s - v) * .707; h[i] = (1 - sm(.05, .13, Math.abs(p) + Math.max(0, Math.abs(q) - .24) * 1.5)); }
    return { h: h.map((v, i) => v * .8 + c[i] * .2), k: 2.6, scale: 1.2, px: (i, x, y, o) => { const r = sm(.45, .8, a[i]) * .7, v = 104 + (a[i] - .5) * 60 + h[i] * 26 + (c[i] - .5) * 24; o[0] = v * (1 + r * .22); o[1] = v * (1 - r * .02); o[2] = v * (1 - r * .24); } };
  },
  skin(S) { // chaparia de aeronave: painéis, rebites, desgaste
    const a = fbm(S, S, 5, 5, 6, 1311), c = fbm(S, S, 80, 80, 3, 1317), h = new Float32Array(S * S), P = S / 2, k = strokes(S, S, (g, q) => { for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(${q() > .4 ? 235 : 40},0,0,${q() * .35})`; g.lineWidth = .5 + q() * 1.5; const x = q() * S, y = q() * S, t = q() * 7; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(t) * 50 * q(), y + Math.sin(t) * 50 * q()); g.stroke(); } });
    const f = (x, y) => { const u = x % P, v = y % P, d = Math.min(u, P - u, v, P - v), seam = 1 - sm(.4, 2, d); let rv = 0; const near = Math.min(u, P - u), nv = Math.min(v, P - v), st = 16; if (Math.abs(near - 8) < 4) { const w = (v % st) - st / 2; rv = 1 - sm(1.6, 3, Math.hypot(near - 8, w)); } if (Math.abs(nv - 8) < 4) { const w = (u % st) - st / 2; rv = Math.max(rv, 1 - sm(1.6, 3, Math.hypot(nv - 8, w))); } return [seam, rv]; };
    const sv = new Float32Array(S * S); for (let y = 0, i = 0; y < S; y++) for (let x = 0; x < S; x++, i++) { const [q, v] = f(x, y); sv[i] = q; h[i] = a[i] * .25 + v * .5 - q * .6 + k[i] * .2; }
    return { h, k: 4, scale: 1.2, px: (i, x, y, o) => { const v = (178 + (a[i] - .5) * 60 + (c[i] - .5) * 16 + k[i] * 90) * (1 - sv[i] * .55); o[0] = v; o[1] = v; o[2] = v * .985; } };
  },
  carpet(S) { // passadeira de prova, empoeirada e enrugada
    const a = fbm(S, S, 4, 3, 5, 711), c = fbm(S, S, 256, 256, 1, 73), w = fbm(S, S, 3, 22, 3, 77), h = new Float32Array(S * S);
    for (let i = 0; i < h.length; i++) h[i] = c[i] * .2 + w[i] * 1.2;
    return { h, k: 4, scale: 3, px: (i, x, y, o) => { const d = sm(.4, .75, a[i]) * .6, f = .72 + c[i] * .22 + .08 + (w[i] - .5) * .35; o[0] = (140 + 14 * d) * f; o[1] = (62 + 72 * d) * f; o[2] = (54 + 62 * d) * f; } };
  },
  dirt(S) { // areia e pó de obra compactados
    const a = fbm(S, S, 5, 5, 6, 811), c = fbm(S, S, 90, 90, 3, 83), h = new Float32Array(S * S);
    const k = strokes(S, S, (g, q) => { for (let i = 0; i < 420; i++) { const s = .5 + q() * q() * 3.4; g.fillStyle = `rgba(${q() > .4 ? 230 : 40},0,0,${.25 + q() * .4})`; g.beginPath(); g.ellipse(q() * S, q() * S, s, s * .7, q() * 3, 0, 7); g.fill(); } });
    for (let i = 0; i < h.length; i++) h[i] = a[i] * .8 + c[i] * .3 + k[i] * .7;
    return { h, k: 4, scale: 4, px: (i, x, y, o) => { const f = .74 + a[i] * .4 + (c[i] - .5) * .25 + k[i] * .45; o[0] = 166 * f; o[1] = 146 * f; o[2] = 119 * f; } };
  },
};

export async function makeTextures({ aniso = 8, small = false, onProgress = () => {} } = {}) {
  const T = {}, files = {}, all = [...Object.keys(PHOTO), ...Object.keys(DEF)];
  const get = async (k, f) => { files[k] = await loadImage(f); };
  await Promise.all([...Object.entries(PHOTO).map(([k, p]) => get(k, p.file)), get('logo', 'logo.png'), get('sky', 'sky-dubai.jpg'), get('city', 'city-top.jpg')]);
  T.files = files;
  let done = 0;
  for (const k of all) {
    if (PHOTO[k]) {
      const p = PHOTO[k], S = small ? 512 : p.size, c = canvas(S), g = c.getContext('2d', { willReadFrequently: true });
      if (files[k]) g.drawImage(files[k], 0, 0, S, S);
      else { const a = fbm(S, S, 5, 5, 6, k.length * 7), b = fbm(S, S, 90, 90, 3, 5); g.drawImage(bake(S, S, (i, x, y, o) => { const f = .8 + (a[i] - .5) * .7 + .2 + (b[i] - .5) * .3; for (let q = 0; q < 3; q++) o[q] = p.alt[q] * f; }), 0, 0); }
      const d = g.getImageData(0, 0, S, S).data, h = new Float32Array(S * S);
      for (let i = 0; i < h.length; i++) h[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 765;
      T[k] = { map: wrap(c, { aniso }), normal: wrap(normalFrom(h, S, S, p.k), { srgb: false, aniso: Math.min(4, aniso) }), scale: p.scale };
    } else {
      const S = 512, m = DEF[k](S);
      T[k] = { map: wrap(bake(S, S, m.px), { aniso }), normal: wrap(normalFrom(m.h, S, S, m.k), { srgb: false, aniso: Math.min(4, aniso) }), scale: m.scale };
    }
    onProgress(++done / all.length);
    await new Promise((r) => setTimeout(r));
  }
  { const S = 256, a = fbm(S, S, 5, 5, 5, 31), b = fbm(S, S, 14, 14, 4, 37), f = fbm(S, S, 48, 48, 3, 41, .75); T.macro = wrap(bake(S, S, (i, x, y, o) => { o[0] = 255 * sm(.25, .75, a[i]); o[1] = 255 * sm(.25, .75, b[i]); o[2] = 255 * sm(.2, .8, f[i]); }), { srgb: false, aniso: 4 }); }
  T.net = wrap(net(files.net), { aniso });
  T.mesh = wrap(barrier(), { aniso });
  T.edge = wrap(softEdge(), { aniso: 2, srgb: false });
  T.signs = wrap(signs(files.logo), { repeat: false, aniso });
  return T;
}
function net(photo) { // tela de proteção: trama fina com dobras e emendas
  const S = 512; if (photo) { const c = canvas(S); c.getContext('2d').drawImage(photo, 0, 0, S, S); return c; }
  const w = fbm(S, S, 9, 2, 4, 1001), a = fbm(S, S, 4, 4, 4, 1003);
  return bake(S, S, (i, x, y, o) => { const seam = Math.min(y, S - y) < 5 || Math.min(x, S - x) < 4, t = (x % 4 < 2) !== (y % 4 < 2); const f = .55 + w[i] * .9; o[0] = 44 * f + 40 * a[i]; o[1] = 92 * f + 24 * a[i]; o[2] = 72 * f + 26 * a[i]; o[3] = seam ? 250 : (t ? 228 : 130) - (w[i] - .5) * 90; });
}
function barrier() { // tela laranja
  const S = 256, a = fbm(S, S, 4, 4, 4, 1101);
  return bake(S, S, (i, x, y, o) => { const u = (x % 32) / 32 - .5, v = (y % 21.33) / 21.33 - .5, hole = Math.hypot(u * 1.25, v * 1.35) < .47, f = .75 + a[i] * .4; o[0] = 226 * f; o[1] = 86 * f; o[2] = 26 * f; o[3] = hole ? 0 : 255; });
}
function softEdge() { // máscara de borda irregular em u
  const S = 256, n = fbm(S, S, 8, 8, 5, 1201);
  return bake(S, S, (i, x, y, o) => { const u = x / S, e = Math.min(u, 1 - u) * 2; o[0] = o[1] = o[2] = 255 * sm(.05, .5, e + (n[i] - .5) * .55); });
}
// Folha 2048: linhas 0-3 = células 256 (8 por linha); embaixo, faixas largas com a marca do jogo.
// UV = [u0, v0, u1, v1] com v de baixo para cima.
const A = 2048;
const cellUV = (i) => { const x = (i % 8) * 256 + 3, y = Math.floor(i / 8) * 256 + 3; return [x / A, 1 - (y + 250) / A, (x + 250) / A, 1 - y / A]; };
const rowUV = (x, y, w, h) => [(x + 2) / A, 1 - (y + h - 2) / A, (x + w - 2) / A, 1 - (y + 2) / A];
export const SIGN = { arrow: cellUV(0), up: cellUV(1), perigo: cellUV(2), capacete: cellUV(3), saida: cellUV(4), x: cellUV(5), stripes: cellUV(6), devagar: cellUV(7),
  n148: cellUV(8), n147: cellUV(9), n146: cellUV(10), n143: cellUV(11), n142: cellUV(12), n141: cellUV(13), n131: cellUV(14), n130: cellUV(15), curveR: cellUV(16), curveL: cellUV(17),
  logoDark: rowUV(0, 1024, 1024, 256), logoOrange: rowUV(1024, 1024, 1024, 256), logoBlue: rowUV(0, 1280, 1024, 256), logoSpray: rowUV(1024, 1280, 1024, 256),
  chegada: rowUV(0, 1536, 1024, 256), tapeRow: rowUV(1024, 1536, 1024, 64), logoRow: rowUV(0, 1792, 2048, 128), logoRowO: rowUV(0, 1920, 2048, 128) };
function signs(logo) {
  const c = canvas(A), g = c.getContext('2d'), Q = 256, r = rng(3);
  const cell = (i, f) => { g.save(); g.translate((i % 8) * Q, Math.floor(i / 8) * Q); g.beginPath(); g.rect(0, 0, Q, Q); g.clip(); f(); g.restore(); };
  const txt = (s, x, y, px, col, max = Q - 24) => { g.fillStyle = col; g.font = `900 ${px}px "Arial Narrow",Arial,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y, max); };
  const worn = (n, w = Q, h = Q, a = .7) => { g.globalCompositeOperation = 'destination-out'; for (let k = 0; k < n; k++) { g.globalAlpha = r() * a; g.beginPath(); g.arc(r() * w, r() * h, r() * 3.4, 0, 7); g.fill(); } g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; };
  const spray = (col, f) => { g.fillStyle = col; g.strokeStyle = col; g.shadowColor = col; g.shadowBlur = 8; f(); g.shadowBlur = 0; for (let i = 0; i < 90; i++) { g.globalAlpha = r() * .5; g.beginPath(); g.arc(128 + (r() - .5) * 190, 128 + (r() - .5) * 190, r() * 2.2, 0, 7); g.fill(); } g.globalAlpha = 1; worn(160); };
  const path = (p) => { g.lineWidth = 24; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); p.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke(); };
  cell(0, () => spray('#ff5a14', () => { path([[50, 128], [200, 128]]); path([[150, 70], [206, 128], [150, 186]]); }));
  cell(1, () => spray('#ff5a14', () => { path([[60, 200], [128, 120], [196, 200]]); path([[60, 130], [128, 50], [196, 130]]); }));
  cell(2, () => { g.fillStyle = '#d9a911'; g.fillRect(8, 40, 240, 176); g.fillStyle = '#17140c'; g.fillRect(16, 48, 224, 50); txt('PERIGO', 128, 74, 46, '#e8b613'); txt('VÃO ABERTO', 128, 134, 38, '#17140c'); txt('NÃO ULTRAPASSE', 128, 180, 26, '#17140c'); worn(60); });
  cell(3, () => { g.fillStyle = '#dcdfdc'; g.fillRect(30, 10, 196, 236); g.fillStyle = '#1b5fae'; g.beginPath(); g.arc(128, 96, 70, 0, 7); g.fill(); g.fillStyle = '#fff'; g.beginPath(); g.arc(128, 100, 38, Math.PI, 0); g.fill(); g.fillRect(80, 100, 96, 10); txt('USE CAPACETE', 128, 204, 25, '#1b2430'); });
  cell(4, () => { g.fillStyle = '#0f7a45'; g.fillRect(8, 70, 240, 116); txt('SAÍDA', 128, 130, 70, '#f2f7f2'); });
  cell(5, () => spray('#d3281c', () => { path([[60, 60], [196, 196]]); path([[196, 60], [60, 196]]); }));
  cell(6, () => { g.fillStyle = '#17140f'; g.fillRect(0, 0, Q, Q); for (let i = -4; i < 9; i += 2) { g.fillStyle = '#e0aa12'; g.beginPath(); g.moveTo(i * 32, 256); g.lineTo(i * 32 + 32, 256); g.lineTo(i * 32 + 160, 0); g.lineTo(i * 32 + 128, 0); g.fill(); } });
  cell(7, () => { g.fillStyle = '#e8762a'; g.fillRect(10, 30, 236, 196); txt('TRECHO', 128, 86, 52, '#1b1a18'); txt('TÉCNICO', 128, 140, 52, '#1b1a18'); txt('DEVAGAR', 128, 192, 40, '#1b1a18'); });
  ['148', '147', '146', '143', '142', '141', '131', '130'].forEach((s, i) => cell(8 + i, () => { g.globalAlpha = .82; txt('NÍVEL', 128, 70, 44, '#8e1f16'); txt(s, 128, 160, 120, '#8e1f16'); g.globalAlpha = 1; worn(300); }));
  for (const [i, m] of [[16, 1], [17, -1]]) cell(i, () => { g.fillStyle = '#e9e6dd'; g.fillRect(4, 40, 248, 176); g.save(); g.translate(128, 128); g.scale(m, 1); g.strokeStyle = '#d3281c'; g.lineWidth = 30; for (const x of [-84, -14, 56]) { g.beginPath(); g.moveTo(x, -62); g.lineTo(x + 40, 0); g.lineTo(x, 62); g.stroke(); } g.restore(); });
  // marca: o arquivo é branco com alfa; "tinge" com composição
  const mark = (x, y, w, col) => {
    const h = w * 340 / 1240;
    if (!logo) { g.save(); g.translate(x, y); txt('SKYSCRAPER', w / 2, h * .42, h * .62, col, w * .94); txt('EXTREME DOWNHILL', w / 2, h * .82, h * .22, col, w * .6); g.restore(); return; }
    const t = canvas(Math.round(w), Math.round(h)), q = t.getContext('2d'); q.drawImage(logo, 0, 0, w, h);
    if (col) { q.globalCompositeOperation = 'source-atop'; q.fillStyle = col; q.fillRect(0, 0, w, h); }
    g.drawImage(t, x, y);
  };
  const cloth = (x, y, w, h, c0, c1) => { const l = g.createLinearGradient(x, y, x + w, y + h); l.addColorStop(0, c0); l.addColorStop(1, c1); g.fillStyle = l; g.fillRect(x, y, w, h); for (let i = 0; i < 22; i++) { const X = x + r() * w; const q = g.createLinearGradient(X - 26, 0, X + 26, 0), a = r() * .13; q.addColorStop(0, 'rgba(0,0,0,0)'); q.addColorStop(.45, `rgba(0,0,0,${a})`); q.addColorStop(.6, `rgba(255,255,255,${a})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = q; g.fillRect(X - 26, y, 52, h); g.restore(); } };
  const eyelets = (x, y, w, h) => { g.fillStyle = 'rgba(190,190,185,.9)'; for (let i = 0; i <= 8; i++) for (const yy of [y + 10, y + h - 10]) { g.beginPath(); g.arc(x + 12 + i * (w - 24) / 8, yy, 4, 0, 7); g.fill(); } };
  cloth(0, 1024, 1024, 256, '#16181b', '#23272c'); mark(92, 1038, 840, '#eceae4'); eyelets(0, 1024, 1024, 256);
  cloth(1024, 1024, 1024, 256, '#e0560f', '#c84a0c'); mark(1116, 1038, 840, '#f7f3ea'); eyelets(1024, 1024, 1024, 256);
  cloth(0, 1280, 1024, 256, '#e7e6e1', '#d2d1cb'); mark(92, 1294, 840, '#1b1d20'); eyelets(0, 1280, 1024, 256);
  mark(1024 + 60, 1284, 900, '#ff5a14'); g.save(); g.translate(1024, 1280); g.beginPath(); g.rect(0, 0, 1024, 256); g.clip(); worn(1500, 1024, 256, .8); g.restore();
  cloth(0, 1536, 1024, 256, '#16181b', '#23272c'); g.save(); g.translate(0, 1536); for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) for (const X of [0, 1024 - 96]) { g.fillStyle = (i + j) & 1 ? '#e9e7e0' : '#16181b'; g.fillRect(X + j * 48, i * 43, 48, 43); } txt('CHEGADA', 512, 136, 190, '#f3f3ee', 780); g.restore();
  g.save(); g.beginPath(); g.rect(1024, 1536, 1024, 64); g.clip(); for (let i = -2; i < 34; i++) { g.fillStyle = i & 1 ? '#dcd8cc' : '#c4281d'; g.beginPath(); g.moveTo(1024 + i * 32, 1600); g.lineTo(1056 + i * 32, 1600); g.lineTo(1088 + i * 32, 1536); g.lineTo(1056 + i * 32, 1536); g.fill(); } g.restore();
  cloth(0, 1792, 2048, 128, '#17191c', '#1f2327'); for (let i = 0; i < 5; i++) mark(24 + i * 410, 1802, 370, '#e8e6e0');
  cloth(0, 1920, 2048, 128, '#dc540f', '#cb4c0d'); for (let i = 0; i < 5; i++) mark(24 + i * 410, 1930, 370, '#f8f4ec');
  return c;
}
export function facadeTexture(kind) { // 8 m x 4 pavimentos
  const W = 512, H = 512, c = canvas(W, H), g = c.getContext('2d'), r = rng(kind === 'glass' ? 5 : 8), fl = H / 4;
  for (let f = 0; f < 4; f++) {
    const y = f * fl;
    if (kind === 'glass') {
      const gr = g.createLinearGradient(0, y, 0, y + fl); gr.addColorStop(0, '#8a9fae'); gr.addColorStop(1, '#748a99'); g.fillStyle = gr; g.fillRect(0, y, W, fl);
      for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(${r() > .5 ? '205,222,232' : '50,66,80'},${.04 + r() * .1})`; g.fillRect((r() * 6 | 0) * 85.3, y, 85.3, fl); }
      g.fillStyle = '#9aa5ac'; g.fillRect(0, y, W, 20); g.fillStyle = '#66757f'; g.fillRect(0, y + 20, W, 4);
      for (let i = 0; i < 6; i++) { g.fillStyle = '#c4ccd0'; g.fillRect(i * 85.3, y, 9, fl); g.fillStyle = 'rgba(20,30,38,.28)'; g.fillRect(i * 85.3 + 9, y, 12, fl); }
    } else {
      const gr = g.createLinearGradient(0, y, 0, y + fl); gr.addColorStop(0, '#0f0f10'); gr.addColorStop(.6, '#2c2a27'); gr.addColorStop(1, '#6a6459'); g.fillStyle = gr; g.fillRect(0, y, W, fl);
      for (let i = 0; i < 9; i++) { g.fillStyle = `rgba(120,112,100,${.15 + r() * .4})`; g.fillRect(r() * W, y + 14, 4 + r() * 40, fl); }
      for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(150,140,120,.5)'; g.fillRect(r() * W, y + 14, 2, fl); }
      if (r() > .45) { g.fillStyle = r() > .4 ? 'rgba(44,92,70,.75)' : 'rgba(60,88,120,.7)'; g.fillRect(r() * W * .6, y + 8, 90 + r() * 170, fl); }
      g.fillStyle = '#9c968b'; g.fillRect(0, y, W, 13); g.fillStyle = '#7d776d'; g.fillRect(0, y + 13, W, 4);
      g.fillStyle = '#8f897e'; g.fillRect(0, y, 40, fl); g.fillStyle = '#6b665d'; g.fillRect(30, y, 10, fl);
      g.strokeStyle = 'rgba(190,120,40,.6)'; g.lineWidth = 1.4; for (const k of [.72, .86]) { g.beginPath(); g.moveTo(0, y + fl * k); g.lineTo(W, y + fl * k); g.stroke(); }
    }
  }
  return wrap(c, { aniso: 4 });
}
