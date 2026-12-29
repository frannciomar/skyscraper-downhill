// Geometria da fase Burj: prédios em obra em volta da pista + a prova montada dentro deles.
// Só dados e matemática (roda em node para os testes e para assar a luz).
import { Builder, Frame } from './kit/builder.js';
import { P, C, place } from './kit/props.js';
import { SIGN } from './kit/tex.js';
import { TubeIndex, clearance, jumps } from './burj-track.js';

// Sol: 38° de altura, vindo de sudeste. Unidades: radiância = albedo/pi * E.
const n3 = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
export const SUN_DIR = n3([0.56, 0.616, 0.555]);
export const SUN_E = [5.0, 4.55, 3.85];
export const SKY = {
  sun: SUN_DIR, sunE: SUN_E, albedo: 0.42, residual: 0.03,
  radiance(x, y, z, o) {
    if (y < 0) { const k = Math.min(1, -y * 3); o[0] = .76 - .3 * k; o[1] = .72 - .32 * k; o[2] = .68 - .36 * k; return o; } // cidade e areia com névoa
    const k = Math.pow(1 - y, 3), g = Math.pow(Math.max(0, x * SUN_DIR[0] + y * SUN_DIR[1] + z * SUN_DIR[2]), 8) * .5;
    o[0] = .32 + .57 * k + g; o[1] = .43 + .48 * k + g * .95; o[2] = .58 + .33 * k + g * .85; return o;
  },
};
const TH = 0.3;

export function buildGeometry(track) {
  const tubes = new TubeIndex(clearance(track));
  const b = new Builder({ tubes, bounds: [-24, 440, -192, 512, 640, 24], seed: 20, cell: 46 }); b.split = new Set(['A', 'C', 'C2', 'D']);
  const sec = track.sections, find = (tag, type) => sec.find((c) => c.tag === tag && (!type || c.type === type));
  const at = (s, lat = 0) => { const n = track.sample(s); return { x: n.x + Math.cos(n.heading) * lat, z: n.z + Math.sin(n.heading) * lat, y: n.y, h: n.heading * 180 / Math.PI, w: n.width }; };
  const onTrack = (s, lat = 0, turn = 0) => { const q = at(s, lat); place(b, q.x, q.z, q.h + turn); return q; };
  const F0 = new Frame(0, 0, 0), dS = at(find('predio', 'landing').s0), FD = new Frame(30, dS.x, dS.z);
  const r = b.r, pick = (a) => a[Math.floor(r() * a.length)];

  // ================================================================ prédios
  const lx = (tag, type) => at(find(tag, type).s0);
  const lipA = lx('janela', 'gap').x, eC = lx('entradaC', 'landing').z, lipC = lx('ritmo1', 'gap').x;
  const eE = [1, 2, 3].map((k) => lx('ritmo' + k, 'landing').x), lE = [2, 3].map((k) => lx('ritmo' + k, 'gap').x);
  const locD = (tag, type, end) => { const c = find(tag, type), q = at(end ? c.s1 : c.s0); return { a: FD.a(q.x, q.z), b: FD.b(q.x, q.z) }; };
  let da0 = 1e9, da1 = -1e9, db0 = 1e9; for (const n of track.nodes) if (sec[n.section].block === 'D') { const a = FD.a(n.x, n.z), q = FD.b(n.x, n.z); da0 = Math.min(da0, a); da1 = Math.max(da1, a); db0 = Math.min(db0, q); }
  const lipT = lx('topo', 'gap').z, dEnd = locD('embalo').a, fLip = locD('assinatura', 'gap'), gIn = locD('assinatura', 'landing'), gEnd = FD.a(at(track.length).x, at(track.length).z), gB = gIn.b;
  const B = [
    { id: 'T', f: F0, rect: [-11, -60, 14, 9], roof: 600, floors: [], shell: 4, extra: [[-11, lipT, 14, -60]] },
    { id: 'A', f: F0, rect: [-11, -145.5, lipA, -60], roof: 596, floors: [592, 588, 584], shell: 4, core: [27, -103.5, 47, -78] },
    { id: 'B', f: F0, rect: [73, -147, 142, -101], roof: 552, floors: [], shell: 3 },
    { id: 'C', f: F0, rect: [71, eC, 141.5, -60], roof: 576, floors: [572, 568, 564], shell: 4, core: [100, -90, 122, -76] },
    { id: 'C2', f: F0, rect: [71, -60, lipC, 12.5], roof: 572, floors: [568, 564], shell: 4, core: [90, -48, 106, -14] },
    { id: 'E1', f: F0, rect: [eE[0], -7, lE[0], 14], roof: 556, floors: [], shell: 4 },
    { id: 'E2', f: F0, rect: [eE[1], -7, lE[1], 14], roof: 548, floors: [], shell: 4 },
    { id: 'E3', f: F0, rect: [eE[2], -13, 277, 15], roof: 540, floors: [], shell: 4 },
    { id: 'D', f: FD, rect: [Math.floor(da0 - 7), Math.floor(db0 - 7), dEnd, 0], roof: 528, floors: [524, 520, 516], shell: 4, core: null },
    { id: 'F', f: FD, rect: [dEnd + 2, fLip.b - 8, fLip.a - 3, fLip.b + 8], roof: 492, floors: [], shell: 3 },
    { id: 'G', f: FD, rect: [gIn.a, gB - 13, gEnd + 8, gB + 13], roof: 471, floors: [], shell: 3 },
  ];
  const slabs = [];
  const COL = .7;
  for (const q of B) {
    b.f = q.f; b.group = q.id; const [a0, b0, a1, b1] = q.rect, hole = q.core ? [q.core] : [];
    // malha de pilares: encosta nas bordas
    const line = (p, e) => { const n = Math.max(1, Math.round((e - p - 1.2) / 8)), o = []; for (let i = 0; i <= n; i++) o.push(p + .6 + i * (e - p - 1.2) / n); return o; };
    q.la = line(a0, a1); q.lb = line(b0, b1);
    const all = [q.roof, ...q.floors]; let y = Math.min(...all); for (let i = 0; i < q.shell; i++) all.push(y -= 4); q.base = y; q.all = all;
    all.forEach((fy, lv) => {
      const real = lv <= q.floors.length; b.shell = !real; const S = b.slab(fy, TH, lv === 0 && q.extra ? [q.rect, ...q.extra] : [q.rect], { holes: hole, cut: real, cell: real ? .5 : 2, tess: real && lv > 0 ? 1.5 : 2.4 });
      slabs.push({ ...S, q, real, lv, f: q.f });
      const next = all[lv + 1] ?? null;
      if (next === null) { b.shell = false; return; }
      b.shell = lv >= q.floors.length && lv > 0;
      const top = fy - TH, H = top - next;
      for (const a of q.la) for (const c of q.lb) {
        if (q.core && a > q.core[0] - 1 && a < q.core[2] + 1 && c > q.core[1] - 1 && c < q.core[3] + 1) continue;
        // se o pilar cai na pista, encosta ao lado dela (passa rente)
        let best = null; const box = (x, z) => [x - COL / 2, next, z - COL / 2, x + COL / 2, top, z + COL / 2];
        if (!real && lv > q.floors.length) best = [a, c];
        else for (let d = 0; d <= 4 && !best; d += .25) for (const [u, v] of d ? [[d, 0], [-d, 0], [0, d], [0, -d]] : [[0, 0]]) { const x = a + u, z = c + v; if (x < a0 + .4 || x > a1 - .4 || z < b0 + .4 || z > b1 - .4) continue; if (b.free(...box(x, z), .12)) { best = [x, z]; break; } }
        if (!best) continue;
        const [x, z] = best;
        b.box('wall', x - COL / 2, next, z - COL / 2, x + COL / 2, top, z + COL / 2, { faces: 'lrfk', off: [r() * 4, 0], tess: 1.4 });
        (q.cols ||= []).push({ x, z, y: next, moved: Math.abs(x - a) + Math.abs(z - c) > .1, real });
      }
      // núcleo de elevadores/escada
      if (q.core) {
        const [x0, z0, x1, z1] = q.core;
        for (const w of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) {
          const A = w[0] !== w[2], s0 = A ? w[0] : w[1], s1 = A ? w[2] : w[3], n = Math.max(1, Math.round((s1 - s0) / 9)), L = (s1 - s0) / n; // vãos de porta de elevador
          for (let i = 0; i < n; i++) { const m = s0 + (i + .5) * L, seg = (p, e, l, h) => A ? b.box('wall', p, l, w[1] - .15, e, h, w[1] + .15) : b.box('wall', w[0] - .15, l, p, w[0] + .15, h, e); if (real) { seg(s0 + i * L, m - .6, next, top); seg(m + .6, s0 + (i + 1) * L, next, top); seg(m - .6, m + .6, next + 2.3, top); } else seg(s0 + i * L, s0 + (i + 1) * L, next, top); }
        }
      }
    });
  }
  const bld = Object.fromEntries(B.map((q) => [q.id, q]));
  const slabAt = (x, z, y) => slabs.find((s) => Math.abs(s.y - y) < .2 && s.has(s.f.a(x, z), s.f.b(x, z)));

  // núcleo da torre A continua subindo acima da laje (a obra ainda cresce)
  b.f = F0; b.group = 'A'; { const [x0, z0, x1, z1] = bld.A.core, h = 624; for (const w of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1], [(x0 + x1) / 2, z0, (x0 + x1) / 2, z1]]) { const A = w[0] !== w[2]; b.box('wall', w[0] - (A ? 0 : .2), 595.7, w[1] - (A ? .2 : 0), w[2] + (A ? 0 : .2), h, w[3] + (A ? .2 : 0)); }
    // fôrma trepante: plataformas e telas no alto
    for (const [y, o] of [[617, 1.6], [620.5, 1.6], [624, 1.9]]) { b.box('plywood', x0 - o, y, z0 - o, x1 + o, y + .1, z0 - .25); b.box('plywood', x0 - o, y, z1 + .25, x1 + o, y + .1, z1 + o); b.box('plywood', x0 - o, y, z0 - o, x0 - .25, y + .1, z1 + o); b.box('plywood', x1 + .25, y, z0 - o, x1 + o, y + .1, z1 + o); }
    b.tint = C.red; for (let i = 0; i <= 10; i++) { const x = x0 + i * (x1 - x0) / 10; for (const z of [z0 - 1.6, z1 + 1.6]) b.beam('prop', [x, 613, z > z0 ? z1 + .2 : z0 - .2], [x, 625.2, z], .06, { k: 4, tint: C.orange }); } for (let i = 0; i <= 12; i++) { const z = z0 + i * (z1 - z0) / 12; for (const x of [x0 - 1.6, x1 + 1.6]) b.beam('prop', [x > x0 ? x1 + .2 : x0 - .2, 613, z], [x, 625.2, z], .06, { k: 4, tint: C.orange }); } b.tint = [255, 255, 255];
    for (const [p, u] of [[[x0 - 1.7, 617, z1 + 1.7], [x1 - x0 + 3.4, 0, 0]], [[x1 + 1.7, 617, z1 + 1.7], [0, 0, -(z1 - z0 + 3.4)]], [[x0 - 1.7, 617, z0 - 1.7], [0, 0, z1 - z0 + 3.4]], [[x1 + 1.7, 617, z0 - 1.7], [-(x1 - x0 + 3.4), 0, 0]]]) b.panel('net', p, u, [0, 8.2, 0], [0, 0, 9, 3.4], { nu: 14, nv: 3, tint: [120, 150, 200], sag: (s, t) => Math.sin(s * 44) * .08 * Math.sin(t * 3) });
    for (let i = 0; i < 90; i++) { const e = i / 90 * 2 * (x1 - x0 + z1 - z0), W = x1 - x0, D = z1 - z0, p = e < W ? [x0 + e, z0] : e < W + D ? [x1, z0 + e - W] : e < 2 * W + D ? [x1 - (e - W - D), z1] : [x0, z1 - (e - 2 * W - D)]; b.beam('rust', [p[0], 624, p[1]], [p[0] + (r() - .5) * .3, 625.6 + r() * .6, p[1] + (r() - .5) * .3], .02, { k: 3, tint: [180, 130, 110] }); }
    b.panel('sign', [x0 + .5, 604, z1 + .24], [x1 - x0 - 1, 0, 0], [0, 4.75, 0], SIGN.logoOrange, {});
  }

  // ================================================================ bordas: guarda-corpo, telas, alvenaria e vidro
  const guard = (S, x0, z0, x1, z1, y, o = {}) => { // reta no referencial do prédio
    b.f = S; const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 2)), ux = (x1 - x0) / L, uz = (z1 - z0) / L;
    for (let i = 0; i < n; i++) {
      const p = [x0 + ux * L * i / n, z0 + uz * L * i / n], q = [x0 + ux * L * (i + 1) / n, z0 + uz * L * (i + 1) / n];
      if (!b.free(Math.min(p[0], q[0]) - .06, y, Math.min(p[1], q[1]) - .06, Math.max(p[0], q[0]) + .06, y + 1.2, Math.max(p[1], q[1]) + .06)) continue;
      for (const e of i === n - 1 ? [p, q] : [p]) b.beam('prop', [e[0], y, e[1]], [e[0], y + 1.15, e[1]], .025, { k: 4, tint: o.c || C.yellow });
      for (const h of [.55, 1.1]) b.beam('prop', [p[0], y + h, p[1]], [q[0], y + h, q[1]], .02, { k: 4, tint: o.c || C.yellow });
      b.beam('plywood', [p[0], y + .1, p[1]], [q[0], y + .1, q[1]], 0, { rect: [.03, .18] });
      if (o.mesh) b.panel('mesh', [p[0], y + .12, p[1]], [q[0] - p[0], 0, q[1] - p[1]], [0, .96, 0], [0, 0, L / n, .96], { nu: 3, nv: 1, sag: (s) => Math.sin(s * 3.14) * .05 });
    }
  };
  for (const S of slabs) {
    const q = S.q; b.group = q.id; b.f = S.f; b.detail = true; b.shell = !S.real;
    for (const e of S.runs) {
      const L = e.e - e.s, inset = .18 * e.out, c = e.c - inset; if (L < .6) continue;
      const gp = e.ax === 'a' ? [e.s, c, e.e, c] : [c, e.s, c, e.e];
      if (!e.rim || !S.real || S.lv === 0) { if (S.real || e.rim) guard(S.f, ...gp, S.y, { mesh: S.real && (S.lv === 0 ? r() > .25 : true), c: S.lv === 0 ? C.yellow : C.orange }); continue; }
      // pavimentos internos: trata vão a vão entre pilares
      const line = (e.ax === 'a' ? q.la : q.lb).filter((v) => v > e.s - 1 && v < e.e + 1);
      for (let i = 0; i < line.length - 1; i++) {
        const s0 = Math.max(e.s, line[i] + .36), s1 = Math.min(e.e, line[i + 1] - .36), y = S.y, h = 3.7, k = r(), W = (p, t, l, m, th, mat, o) => e.ax === 'a' ? b.wall(p, c, t, c, l, m, th, mat, o) : b.wall(c, p, c, t, l, m, th, mat, o); if (s1 - s0 < 1.5) continue;
        const clear = e.ax === 'a' ? b.free(s0, y, c - .6, s1, y + h, c + .6) : b.free(c - .6, y, s0, c + .6, y + h, s1), sunny = (e.ax === 'a' ? (S.f === F0 ? e.out > 0 : false) : e.out > 0);
        b.detail = false;
        if (clear && k < (sunny ? .16 : .34)) { // alvenaria com janela por rebocar
          const m = (s0 + s1) / 2, wn = 1.1 + r() * .5; W(s0, s1, y, y + .95, .2, 'block'); W(s0, m - wn, y + .95, y + 2.5, .2, 'block'); W(m + wn, s1, y + .95, y + 2.5, .2, 'block'); if (r() > .3) W(s0, s1, y + 2.5, y + h, .2, 'block'); else W(s0, s0 + (s1 - s0) * .55, y + 2.5, y + 3.1, .2, 'block');
          b.detail = true; const lp = e.ax === 'a' ? [[m - wn - .3, y + 2.5, c], [m + wn + .3, y + 2.5, c]] : [[c, y + 2.5, m - wn - .3], [c, y + 2.5, m + wn + .3]]; b.beam('wall', ...lp, 0, { rect: [.21, .16] });
        } else if (clear && k < (sunny ? .3 : .5)) { // esquadria já montada, com película
          b.detail = true; const n = 4, w = (s1 - s0) / n, pt = (s, yy) => e.ax === 'a' ? [s, yy, c + .05 * e.out] : [c + .05 * e.out, yy, s];
          for (let g = 0; g <= n; g++) b.beam('prop', pt(s0 + g * w, y), pt(s0 + g * w, y + h), 0, { rect: [.06, .12], tint: C.galv }); for (const yy of [y + .05, y + 1, y + h - .05]) b.beam('prop', pt(s0, yy), pt(s1, yy), 0, { rect: [.12, .06], tint: C.galv });
          const u = e.ax === 'a' ? [w, 0, 0] : [0, 0, w]; for (let g = 0; g < n; g++) { if (r() < .2) continue; b.panel('glass', pt(s0 + g * w, y + 1), u, [0, h - 1.05, 0], [0, 0, 1, 1], { tint: r() > .6 ? [120, 170, 230] : [200, 220, 225] }); }
        } else {
          b.detail = true; guard(S.f, ...(e.ax === 'a' ? [s0, c, s1, c] : [c, s0, c, s1]), y, { mesh: true, c: C.orange });
          if (clear && r() < (sunny ? .22 : .5)) { const d = .35 * e.out, w = s1 - s0, p = e.ax === 'a' ? [s0 - .3, y - .6, e.c + d] : [e.c + d, y - .6, s0 - .3], u = e.ax === 'a' ? [w + .6, 0, 0] : [0, 0, w + .6], ph = r() * 9; b.panel('net', p, u, [0, 4.6, 0], [0, 0, w / 2.4, 1.9], { nu: 8, nv: 4, tint: pick([[255, 255, 255], [255, 255, 255], [150, 190, 255]]), sag: (s, t) => .16 * Math.sin(s * 5 + ph) * Math.sin(t * 3.1) + .05 * Math.sin(s * 23 + ph) }); }
        }
      }
    }
    b.detail = false; b.shell = false;
  }
  // esperas de vergalhão e tocos de pilar nas lajes de topo
  b.detail = true;
  for (const id of ['T', 'A', 'C', 'C2', 'E1', 'E2', 'E3', 'D', 'G']) {
    const q = bld[id]; b.f = q.f; b.group = id;
    for (const a of q.la) for (const c of q.lb) {
      const x = q.f.x(a, c), z = q.f.z(a, c); if (!slabAt(x, z, q.roof)) continue; if (q.core && a > q.core[0] - 1 && a < q.core[2] + 1 && c > q.core[1] - 1 && c < q.core[3] + 1) continue;
      const h = r() > .6 ? 1 + r() * 2 : 0, top = q.roof + h + 1.5; if (!b.free(a - .4, q.roof, c - .4, a + .4, top, c + .4, .3)) continue;
      if (h) b.box('wall', a - .35, q.roof, c - .35, a + .35, q.roof + h, c + .35, { faces: 'tlrfk', off: [r() * 4, 0] });
      for (let i = 0; i < 12; i++) { const e = i / 12 * 4, s = e % 1 * .54 - .27, p = e < 1 ? [s, -.27] : e < 2 ? [.27, s] : e < 3 ? [-s, .27] : [-.27, -s], t = .05; b.beam('rust', [a + p[0], q.roof + h, c + p[1]], [a + p[0] + (r() - .5) * t * 3, top - r() * .35, c + p[1] + (r() - .5) * t * 3], .013, { k: 3, tint: [185, 135, 112] }); }
      for (const y of [.35, .75]) for (const [p, e] of [[[-.29, -.29], [.29, -.29]], [[.29, -.29], [.29, .29]], [[.29, .29], [-.29, .29]], [[-.29, .29], [-.29, -.29]]]) b.beam('rust', [a + p[0], q.roof + h + y, c + p[1]], [a + e[0], q.roof + h + y, c + e[1]], .008, { k: 3, tint: [185, 135, 112] });
    }
  }
  b.detail = false;

  // ================================================================ pista: decks, rampas, escadas
  const blockOf = (c) => bld[{ roof: 'T', crane: 'E3', B: 'B' }[c.block] || c.block];
  const under = (x, y, z) => { for (let h = y - .3; h > y - 60; h -= .5) if (b.occ(x, h, z)) return Math.round((h + .5) * 2) / 2; return y - 60; };
  const mats = { concrete: 'floor', wood: 'plywood', metal: 'plate', carpet: 'carpet', dirt: 'dirt' };
  const rowsOf = (s0, s1, lats, dy, uv, step = .5) => { const rows = [], n = Math.max(1, Math.ceil((s1 - s0) / step - 1e-6)); for (let i = 0; i <= n; i++) { const s = Math.min(s1, s0 + (s1 - s0) * i / n), q = at(Math.min(s, track.length)); rows.push(lats.map((l) => { const g = at(s, typeof l === 'function' ? l(s) : l); return { p: [g.x, q.y + (typeof dy === 'function' ? dy(s, l) : dy), g.z], uv: uv(s, typeof l === 'function' ? l(s) : l, g) }; })); } return rows; };
  // sample() no fim exato de um trecho devolve o começo do próximo: evita pegar o degrau seguinte
  const EPS = 1e-4;
  sec.forEach((c, i) => {
    if (c.type === 'gap') return;
    const zoneQ = blockOf(c); b.group = zoneQ.id; const w = c.width || 4, hw = w / 2, s0 = c.s0 + EPS, s1 = c.s1 - EPS, prev = sec[i - 1], next = sec[i + 1];
    const lats = (h) => { const n = Math.max(2, Math.round(h)); return Array.from({ length: n + 1 }, (_, k) => -h + 2 * h * k / n); };
    if (c.type === 'stairs') { stairs(c, hw); return; }
    const elevated = c.type === 'ramp' || c.type === 'landing' || c.drop || c.tag === 'plataforma' || ['B', 'crane'].includes(c.block);
    const mat = mats[c.surface || 'concrete'];
    if (!elevated) {
      const uvF = (s, l, g) => [zoneQ.f.a(g.x, g.z) / 5.2, -zoneQ.f.b(g.x, g.z) / 5.2];
      b.strip('floor', rowsOf(s0, s1, lats(hw), .006, uvF, c.type === 'turn' ? .5 : 2));
      if (mat === 'dirt') { const pd = prev?.surface === 'dirt', nd = next?.surface === 'dirt', S0 = pd ? s0 : s0 - 1.6, S1 = nd ? s1 : s1 + 1.6, k = (s) => Math.min(pd ? 1 : .15 + (s - S0) / 2.6, nd ? 1 : .15 + (S1 - s) / 2.6, 1), W = hw + .7; b.strip('dirt', rowsOf(S0, S1, [-1, -.45, 0, .45, 1].map((u) => (s) => u * W * k(s)), .016, (s, l) => [(l / (W * k(s)) + 1) / 2, s / 4])); }
      else if (mat === 'carpet') b.strip('carpet', rowsOf(s0, s1, [-1.3, -.5, .5, 1.3], (s, l) => .02 + (Math.abs(l) > 1 ? 0 : .008 * Math.sin(s * 9)), (s, l) => [l / 3, s / 3], .5));
      else if (mat !== 'floor') b.strip(mat, rowsOf(s0, s1, lats(hw), .03, (s, l) => [l / 2.44, s / 2.44], .5));
      if (c.type === 'turn' && Math.abs(c.angle) > 40) berm(c, hw);
      return;
    }
    // ---- estrutura elevada: deck, faixas de borda, saias e pórticos
    const walk = c.surface === 'metal', S = walk ? 1.2 : 2.44, dw = hw + .12, uv = (s, l) => walk ? [l / S, s / S] : [s / S, l / S];
    b.strip(mat, rowsOf(s0, s1, lats(dw), 0, uv, c.type === 'straight' ? 1 : .5));
    b.strip(walk ? 'rust' : 'plywood', rowsOf(s0, s1, [-dw, dw], -.07, uv, 1), { flip: true });
    for (const sd of [-1, 1]) {
      const l = dw * sd; const e = rowsOf(s0, s1, [l, l], (s, q) => 0, (s) => [s / 2, 0], 1); e.forEach((row) => { row[1] = { p: [row[1].p[0], row[1].p[1] - .22, row[1].p[2]], uv: [row[1].uv[0], .12] }; }); b.strip(walk ? 'rust' : 'plywood', sd > 0 ? e : e.map((q) => [q[1], q[0]]));
      if (!walk) b.strip('paint', rowsOf(s0, s1, sd < 0 ? [-hw, -hw + .14] : [hw - .14, hw], .006, (s, q) => [q, s], .5), { tint: c.type === 'ramp' ? [226, 92, 26] : [214, 210, 200] });
    }
    if (c.type === 'ramp' || c.type === 'landing') { // tarja do lábio / da recepção
      const e = c.type === 'ramp' ? [s1 - .35, s1] : [s0, s0 + .35]; b.strip('paint', rowsOf(...e, [-hw, 0, hw], .008, (s, q) => [q, s], .2), { tint: c.type === 'ramp' ? [226, 40, 26] : [226, 92, 26] });
      if (c.type === 'ramp') for (const l of [-hw * .5, hw * .5]) decal(s0 + c.length * .45, l, 1.1, SIGN.up, 0, .01);
    }
    if (c.block !== 'crane') legs(c, dw, walk);
    // laterais altas viram painel com a marca
    if ((c.type === 'ramp' || c.type === 'landing') && c.tag !== 'mesa') skirts(c, dw);
    if (c.walls && c.zone === 'sky') rails(c, dw);
  });

  function legs(c, dw, walk) {
    b.detail = true; const n = Math.max(1, Math.round(c.length / 2.4)), col = walk ? C.galv : C.galv;
    let prev = null;
    for (let k = 0; k <= n; k++) {
      const s = Math.min(c.s1 - .06, c.s0 + .06 + (c.length - .12) * k / n), q = onTrack(s), y = q.y - .1, base = under(q.x, q.y - .2, q.z), H = y - base; if (H < .22) { prev = null; continue; }
      const sup = [-dw + .08, dw - .08].map((l) => { const g = at(s, l); return Math.max(base, under(g.x, q.y - .2, g.z)); });
      if (H > 26 || Math.min(...sup) < q.y - 26) { prev = null; b.beam('rust', [-dw, y - .1, 0], [dw, y - .1, 0], 0, { rect: [.12, .16] }); continue; }
      b.beam('prop', [-dw, y - .04, 0], [dw, y - .04, 0], 0, { rect: [.08, .1], tint: C.wood });
      [-dw + .08, dw - .08].forEach((l, e) => { if (b.free(l - .04, sup[e], -.04, l + .04, y - .12, .04)) b.beam('prop', [l, sup[e], 0], [l, y, 0], .028, { k: 5, tint: col }); });
      for (let h = 1.8; h < H; h += 2) if (b.free(-dw, base + h - .05, -.05, dw, base + h + .05, .05)) b.beam('prop', [-dw, base + h, 0], [dw, base + h, 0], .022, { k: 4, tint: col });
      if (H > .9 && b.free(-dw, base, -.05, dw, Math.min(y, base + 2), .05)) b.beam('prop', [-dw + .08, base + .1, 0], [dw - .08, Math.min(y, base + 2), 0], .02, { k: 4, tint: col });
      if (prev && H > .8) for (const l of [-dw + .08, dw - .08]) { const g0 = at(prev.s, l), g1 = at(s, l); b.f = F0; for (let h = 0; h < Math.min(H, prev.H) - .5; h += 2) { const a = [g0.x, base + h + .1, g0.z], e = [g1.x, Math.min(y, base + h + 2), g1.z]; if (Math.abs(base - prev.base) < .1 && lineFree(a, e)) b.beam('prop', a, e, .02, { k: 4, tint: col }); } }
      prev = { s, H, base };
    }
    b.detail = false;
  }
  function lineFree(p, q, rad = .03) { const o = b.f; b.f = F0; const L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), n = Math.ceil(L / .4); let ok = true; for (let i = 0; i <= n && ok; i++) { const t = i / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, z = p[2] + (q[2] - p[2]) * t; ok = b.free(x - rad, y - rad, z - rad, x + rad, y + rad, z + rad); } b.f = o; return ok; }
  function skirts(c, dw) {
    const lo = c.type === 'ramp' ? c.y0 : c.y1;
    for (const sd of [-1, 1]) {
      const rows = rowsOf(c.s0 + EPS, c.s1 - EPS, [dw * sd + .02 * sd, dw * sd + .02 * sd], 0, (s) => [s, 0], .5); let any = false;
      const big = c.type === 'landing' && c.length > 11, H = big ? 1.15 : .75, L = c.length;
      rows.forEach((row, k) => { const y = row[0].p[1] - .2, d = Math.min(H, Math.max(0.02, y - lo)); if (d > .15) any = true; const s = k / (rows.length - 1), u = (sd > 0 ? s : 1 - s) * L / (H * 16) ; const [u0, v0, u1, v1] = big ? SIGN.logoRowO : SIGN.logoRow; const U = u0 + (u1 - u0) * Math.min(1, u % 1.0001); row[0] = { p: [row[0].p[0], y, row[0].p[2]], uv: [U, v1] }; row[1] = { p: [row[1].p[0], y - d, row[1].p[2]], uv: [U, v1 - (v1 - v0) * d / H] }; });
      if (any) b.strip('sign', sd > 0 ? rows : rows.map((q) => [q[1], q[0]]));
    }
    if (c.type === 'landing') { // frente acolchoada da recepção
      const q = onTrack(c.s0 + .02), base = under(q.x, q.y - .3, q.z - 0), h = Math.min(1.6, Math.max(.4, c.y0 - c.y1 - .1)); b.box('vinyl', -dw, q.y - .12 - h, .0, dw, q.y - .12, .3, { small: true, tint: [196, 60, 26] }); b.panel('sign', [-Math.min(dw * .9, h * 2), q.y - .12 - h * .94, .31], [Math.min(dw * 1.8, h * 4), 0, 0], [0, h * .88, 0], SIGN.logoDark);
      const deep = q.y - .2 - h - base; if (deep > 3) { b.panel('net', [-dw, base + .2, .12], [dw * 2, 0, 0], [0, deep, 0], [0, 0, dw * 2 / 2.4, deep / 2.4], { nu: 6, nv: 4, tint: [120, 130, 140], sag: (s, t) => .08 * Math.sin(s * 19) * Math.sin(t * 3.14) }); const W = dw * 1.9; b.panel('sign', [-W / 2, base + deep * .55 - W / 8, .3], [W, 0, 0], [0, W / 4, 0], SIGN.logoOrange, { nu: 4 }); }
    }
  }
  function rails(c, dw) { // passarela: guarda-corpo tubular dos dois lados + tela
    b.detail = true; const n = Math.max(1, Math.round(c.length / 2)), pts = [-1, 1].map((sd) => Array.from({ length: n + 1 }, (_, k) => { const g = at(Math.min(c.s1 - EPS, c.s0 + EPS + c.length * k / n), sd * (dw + .34)); return [g.x, g.y, g.z]; })); b.f = F0;
    for (const P0 of pts) for (let k = 0; k <= n; k++) {
      const p = P0[k]; b.beam('prop', [p[0], p[1] - .3, p[2]], [p[0], p[1] + 1.15, p[2]], .025, { k: 5, tint: C.yellow }); if (k === n) continue; const q = P0[k + 1];
      for (const h of [.6, 1.13]) b.beam('prop', [p[0], p[1] + h, p[2]], [q[0], q[1] + h, q[2]], .021, { k: 4, tint: C.yellow }); b.panel('net', [p[0], p[1] - .1, p[2]], [q[0] - p[0], q[1] - p[1], q[2] - p[2]], [0, 1.2, 0], [k * .8, 0, k * .8 + .8, .5], { nu: 2, nv: 1 });
    }
    for (let k = 0; k <= n; k++) { const s = Math.min(c.s1 - EPS, c.s0 + EPS + c.length * k / n); const q = onTrack(s); b.beam('rust', [-dw - .36, q.y - .2, 0], [dw + .36, q.y - .2, 0], 0, { rect: [.1, .14] }); }
    b.detail = false;
    for (const sd of [-1, 1]) { const e = rowsOf(c.s0 + EPS, c.s1 - EPS, [sd * dw * .8, sd * dw * .8], 0, (s) => [s / 2.2, 0], 1); e.forEach((row) => { const p = row[0].p; row[0] = { p: [p[0], p[1] - .08, p[2]], uv: [row[0].uv[0], 0] }; row[1] = { p: [p[0], p[1] - .5, p[2]], uv: [row[0].uv[0], .2] }; }); b.strip('rust', e); b.strip('rust', e.map((q) => [q[1], q[0]])); }
  }
  function stairs(c, hw) {
    const n = Math.max(1, Math.round(c.length / .8)), d = c.length / n, h = c.drop / n, q0 = at(c.s0 + EPS), W = hw + .3; place(b, q0.x, q0.z, q0.h);
    for (let k = 0; k < n; k++) { // avança em -b; o piso desce no fim de cada passo
      const y = c.y0 - h * k, f = -d * k, e = -d * (k + 1); b.box('floor', -W, y - h - .02, e, W, y, f, { faces: 'tlrfk', solid: false, tess: 1.2, off: [0, k * .3] });
      b.box('paint', -hw, y, e, hw, y + .004, e + .07, { faces: 't', small: true, tint: [206, 168, 40] });
      b.fill(-W, y - .5, e, W, y, f);
    }
    const A = [0, c.y0 - .35, 0], E = [0, c.y1 - .25, -c.length]; b.beam('wall', A, E, 0, { rect: [W * 2, .24] });
    b.detail = true; for (const sd of [-1, 1]) { const x = sd * (hw + .36), ok = (z0, y0, z1, y1) => b.free(x - .03, Math.min(y0, y1), Math.min(z0, z1), x + .03, Math.max(y0, y1), Math.max(z0, z1)); if (c.walls && sd > 0) continue; for (let k = 0; k < 6; k++) { const z = -c.length * k / 5, y = c.y0 - c.drop * k / 5; b.beam('prop', [x, y - .1, z], [x, y + 1.05, z], .022, { k: 4, tint: C.yellow }); } b.beam('prop', [x, c.y0 + 1.05, 0], [x, c.y1 + 1.05, -c.length], .024, { k: 5, tint: C.yellow }); b.beam('prop', [x, c.y0 + .55, 0], [x, c.y1 + .55, -c.length], .02, { k: 4, tint: C.yellow }); } b.detail = false;
    decal(c.s0 - 1.6, 0, 1.6, SIGN.up, 0, .02);
  }
  function berm(c, hw) { // curva inclinada de madeira por fora
    const o = c.angle > 0 ? -1 : 1, off = hw + .34, prof = [[0, 0], [.35, .06], [.7, .24], [1, .52], [1.22, .88], [1.36, 1.25]], big = Math.min(1, hw / 2);
    const amp = (s) => { const t = (s - c.s0) / c.length; return Math.min(1, Math.min(t, 1 - t) * 5) * .9 + .1; }, rows = [];
    const n = Math.ceil(c.length / .5); for (let k = 0; k <= n; k++) { const s = c.s0 + EPS + (c.length - 2 * EPS) * k / n, a = amp(s); const row = prof.map(([u, v], j) => { const g = at(s, o * (off + u * big)); return { p: [g.x, g.y + .015 + v * a * big, g.z], uv: [s / 2.44, (u + v * .7) / 2.44], tint: j === prof.length - 1 ? [230, 100, 40] : [235, 225, 210] }; }); rows.push(o > 0 ? row : row.reverse()); }
    let ok = true; for (const row of rows) for (const v of row) { b.f = F0; if (!b.free(v.p[0] - .05, v.p[1] + .02, v.p[2] - .05, v.p[0] + .05, v.p[1] + .1, v.p[2] + .05)) ok = false; if (b.occ(v.p[0], v.p[1] + .4, v.p[2])) ok = false; }
    if (!ok) { c.noBerm = true; return; }
    b.strip('plywood', rows); b.strip('plywood', rows, { flip: true, tint: [150, 140, 128] });
    b.detail = true; for (let k = 1; k < n; k += 3) { const s = c.s0 + c.length * k / n, a = amp(s); onTrack(s); const x0 = o * (off + .5 * big), x1 = o * (off + 1.34 * big), y = at(s).y; b.beam('prop', [x1, y, 0], [x1, y + 1.2 * a * big, 0], 0, { rect: [.07, .05], tint: C.wood }); b.beam('prop', [x0, y + .03, 0], [x1, y + .05, 0], 0, { rect: [.05, .07], tint: C.wood }); } b.detail = false;
  }
  function decal(s, lat, size, uv, turn = 0, dy = .012, asp = 1) { const q = onTrack(s, lat, turn), n = track.sample(s), m = n.slope || 0; b.panel('sign', [-size / 2, q.y + dy - m * size / asp / 2, size / asp / 2], [size, 0, 0], [0, m * size / asp, -size / asp], uv, { probe: [0, q.y + .5, 0] }); }

  // ================================================================ estrutura das passarelas externas e guindastes
  b.group = 'B';
  for (const s of [find('janela', 'landing').s0 + 1, find('passarela').s0 + 2, find('viga').s0 + 1, find('viga').s1 - 1, find('entradaC', 'ramp').s0]) { // torres de apoio
    const q = onTrack(s), base = bld.B.roof, W = 1.7; for (const x of [-W, W]) for (const z of [-1, 1]) if (b.free(x - .1, base, z - .1, x + .1, q.y - .35, z + .1)) b.beam('rust', [x, base, z], [x, q.y - .35, z], 0, { rect: [.2, .2] });
    for (let y = base + 3; y < q.y - .6; y += 3) { for (const z of [-1, 1]) { b.beam('rust', [-W, y, z], [W, y, z], 0, { rect: [.12, .12] }); b.beam('rust', [-W, y - 3, z], [W, y, z], .045, { k: 4 }); } for (const x of [-W, W]) { b.beam('rust', [x, y, -1], [x, y, 1], 0, { rect: [.12, .12] }); b.beam('rust', [x, y - 3, -1], [x, y, 1], .045, { k: 4 }); } }
  }
  // treliça de guindaste genérica entre dois pontos do mundo
  function truss(p, q, w, hgt, tint, { step = 1.6, tri = false, dn = true } = {}) {
    const L = Math.hypot(q[0] - p[0], q[2] - p[2]), H = Math.atan2(q[0] - p[0], -(q[2] - p[2])) * 180 / Math.PI; place(b, p[0], p[2], H); const n = Math.max(1, Math.round(L / step)), y = (t) => p[1] + (q[1] - p[1]) * t, s = dn ? -1 : 1;
    const ch = tri ? [[-w / 2, 0], [w / 2, 0], [0, s * hgt]] : [[-w / 2, 0], [w / 2, 0], [-w / 2, s * hgt], [w / 2, s * hgt]];
    for (const [x, h] of ch) for (let k = 0; k < n; k += 6) { const e = Math.min(n, k + 6); b.beam('prop', [x, y(k / n) + h, -L * k / n], [x, y(e / n) + h, -L * e / n], 0, { rect: [.11, .11], tint }); }
    for (let k = 0; k < n; k++) { const z0 = -L * k / n, z1 = -L * (k + 1) / n, z = k % 2 ? [z0, z1] : [z1, z0]; if (tri) for (const x of [-w / 2, w / 2]) { b.beam('prop', [x, y(k / n), z0], [0, y((k + .5) / n) + s * hgt, (z0 + z1) / 2], .035, { k: 4, tint }); b.beam('prop', [0, y((k + .5) / n) + s * hgt, (z0 + z1) / 2], [x, y((k + 1) / n), z1], .035, { k: 4, tint }); } else for (const x of [-w / 2, w / 2]) b.beam('prop', [x, y(k / n), z[0]], [x, y(k / n) + s * hgt, z[1]], .035, { k: 4, tint }); b.beam('prop', [-w / 2, y(k / n), z[0]], [w / 2, y(k / n), z[1]], .03, { k: 4, tint }); }
  }
  const mast = (x, z, y0, y1, tint, w = 1.9) => { place(b, x, z, 0); for (const u of [-w / 2, w / 2]) for (const v of [-w / 2, w / 2]) for (let y = y0; y < y1; y += 12) b.beam('prop', [u, y, v], [u, Math.min(y1, y + 12), v], 0, { rect: [.16, .16], tint }); let k = 0; for (let y = y0; y + 1.9 <= y1; y += 1.9, k++) for (const s of [-1, 1]) { const z0 = k % 2 ? 1 : -1; b.beam('prop', [s * w / 2, y, z0 * w / 2], [s * w / 2, y + 1.9, -z0 * w / 2], .04, { k: 4, tint }); b.beam('prop', [z0 * w / 2, y, s * w / 2], [-z0 * w / 2, y + 1.9, s * w / 2], .04, { k: 4, tint }); b.beam('prop', [-w / 2, y, s * w / 2], [w / 2, y, s * w / 2], .035, { k: 4, tint }); b.beam('prop', [s * w / 2, y, -w / 2], [s * w / 2, y, w / 2], .035, { k: 4, tint }); } };
  function crane(x, z, y0, y1, dirDeg, jib, tint = C.yellow) {
    mast(x, z, y0, y1, tint); const h = dirDeg * Math.PI / 180, d = [Math.sin(h), -Math.cos(h)], e = (l, y) => [x + d[0] * l, y, z + d[1] * l];
    truss(e(1, y1 + 1.2), e(jib, y1 + 1.2), 1.5, 1.5, tint, { tri: true, dn: false, step: 2.2 }); truss(e(-1, y1 + 1.2), e(-15, y1 + 1.2), 1.5, .9, tint, { dn: false, step: 2 });
    place(b, x, z, dirDeg); b.box('prop', -1.2, y1, -1.2, 1.2, y1 + 1.2, 1.2, { small: true, tint }); mastTop(y1 + 1.2, tint);
    b.box('prop', 1.2, y1 - .3, -2.4, 2.6, y1 + 1.9, -.5, { small: true, tint: C.white }); b.panel('glass', [1.25, y1 + .5, -2.42], [1.3, 0, 0], [0, 1.2, 0], [0, 0, 1, 1], { tint: [60, 90, 110] });
    for (let i = 0; i < 4; i++) b.box('wall', -.8, y1 - 1.3, 11 + i * .9, .8, y1 + 1.1, 11.75 + i * .9, { small: true });
    const hk = jib * (.45 + r() * .4), drop = 9 + r() * 8; b.beam('prop', [0, y1 + 8.6, 0], [0, y1 + 2.7, -jib * .62], .03, { k: 3, tint: C.dark }); b.beam('prop', [0, y1 + 8.6, 0], [0, y1 + 2.1, 14], .03, { k: 3, tint: C.dark });
    for (const u of [-.25, .25]) b.beam('prop', [u, y1 + 1.1, -hk], [u * .4, y1 - drop, -hk], .018, { k: 3, tint: C.dark }); b.box('prop', -.35, y1 - drop - .7, -hk - .2, .35, y1 - drop, -hk + .2, { small: true, tint: C.yellow }); return { hk: e(hk, y1 - drop) };
  }
  const mastTop = (y, tint) => { for (const u of [-.8, .8]) for (const v of [-.8, .8]) b.beam('prop', [u, y, v], [0, y + 7.5, 0], .06, { k: 4, tint }); };
  b.group = 'crane'; b.cell = 60;
  crane(-13.6, -40, 560, 628, 52, 46, [222, 168, 40]); crane(68.5, -30, 545, 606, 20, 40, [214, 160, 40]); crane(263, 17.5, 505, 574, -60, 40, [196, 60, 36]);
  { const q = FD; crane(q.x(-12, -60), q.z(-12, -60), 470, 562, 60, 44, [222, 168, 40]); crane(q.x(gIn.a + 30, gB - 16), q.z(gIn.a + 30, gB - 16), 440, 512, -30, 38, [214, 160, 40]); }
  b.cell = 34;
  // lança de guindaste sob a pista (trecho "lanca")
  { const c = find('lanca'), r1 = find('predio', 'ramp'), p = at(c.s0 - 1.5), q = at(r1.s1 - .3); b.group = 'E3'; truss([p.x, 539.72, p.z], [q.x, 539.72, q.z], 2.4, 2.1, [222, 168, 40], { step: 1.7 }); const m = at(c.s0 + 15); mast(m.x, m.z, 480, 537.4, [222, 168, 40], 2.2); for (const s of [2, 12]) { const g = at(c.s0 + 15 + s * 1.3 - 6); place(b, m.x, m.z, g.h); } }

  // ================================================================ interiores: corredores, divisórias, instalações, prova
  const ctx = { b, track, sec, at, onTrack, slabs, bld, find, tubes, F0, FD, r, pick, decal, lineFree, under, slabAt, TH };
  interiors(ctx); dressing(ctx);
  b.finish(); b.buildings = B; b.jumps = jumps(track);
  return b;
}

// piso (y) sob um trecho interno
const floorY = (c) => c.type === 'landing' ? c.y1 : c.type === 'ramp' ? c.y0 : c.y1;

function interiors({ b, track, sec, at, onTrack, slabs, bld, find, F0, FD, r, pick, decal, lineFree, slabAt }) {
  const inside = sec.filter((c) => c.zone === 'inside' && c.type !== 'gap');
  const fr = (c) => bld[c.block].f;
  // corredores
  for (const c of inside) if (c.walls) {
    const q = bld[c.block], f = q.f; b.group = c.block; const w = (c.width || 4) / 2 + .47, mat = { corredor1: 'block', escada1: 'wall', nucleo: 'wall', corredor2: 'block', escada2: 'wall', escada3: 'wall', escuro: 'wall' }[c.tag] || 'block';
    for (const sd of [-1, 1]) { const p = at(c.s0 + .05, sd * w), e = at(c.s1 - .05, sd * w); b.f = f; const a0 = f.a(p.x, p.z), b0 = f.b(p.x, p.z), a1 = f.a(e.x, e.z), b1 = f.b(e.x, e.z); const flat = Math.abs(a1 - a0) > Math.abs(b1 - b0) ? [a0, b0, a1, b0] : [a0, b0, a0, b1]; b.wall(...flat, c.y1, c.y1 + 3.7, .2, mat, { tess: 1.5 }); if (c.type === 'stairs') b.wall(...flat, c.y0 - .3, c.y0 + 3.7, .2, mat, { tess: 1.5 }); }
  }
  // divisórias atravessadas com vão para a pista: [tag, fração, esquerda, direita, material]
  const doors = [];
  for (const [tag, k, L, R, mat] of [['sala1', .4, 5, 4, 'block'], ['salao', .55, 6, 5, 'block'], ['formas', .5, 5, 6, 'block'], ['vidros', .3, 6, 5, 'block'], ['vidros', .92, 7, 5, 'wall'], ['sala2', .2, 6, 6, 'block'], ['ultima', .25, 6, 5, 'block'], ['ultima', .75, 7, 5, 'wall']]) for (const c of inside.filter((q) => q.tag === tag && q.type === 'straight')) doors.push([c, c.s0 + c.length * k, L, R, mat]);
  for (const [i, c] of sec.entries()) if (c.walls && c.zone === 'inside' && c.type === 'straight') { doors.push([c, c.s0 + .1, 5, 5, 'wall']); if (!sec[i + 1].walls) doors.push([c, c.s1 - .1, 5, 5, 'wall']); }
  for (const [c, s, L, R, mat] of doors) {
    const f = fr(c); b.group = c.block; const p = at(s, -L), e = at(s, R); b.f = f; const a0 = f.a(p.x, p.z), b0 = f.b(p.x, p.z), a1 = f.a(e.x, e.z), b1 = f.b(e.x, e.z), A = Math.abs(a1 - a0) > Math.abs(b1 - b0);
    const y = c.y0, W = b.wall(a0, b0, A ? a1 : a0, A ? b0 : b1, y, y + 3.7, .2, mat, { tess: 1.4 });
    for (const d of W.doors) { // batentes de madeira e tarja de perigo no vão
      b.detail = true; const pt = (v, yy) => A ? [v, yy, b0] : [a0, yy, v]; for (const v of [d.p, d.q]) b.beam('plywood', pt(v, y), pt(v, d.hi), 0, { rect: [.24, .05] }); if (d.hi < y + 3.6) b.beam('plywood', pt(d.p, d.hi), pt(d.q, d.hi), 0, { rect: [.24, .05] }); b.detail = false;
    }
    onTrack(s); if (r() > .4 && 3.7 - 2.85 > .5) b.panel('sign', [-1.5, y + 2.88, .12], [3, 0, 0], [0, .72, 0], pick([SIGN.logoDark, SIGN.logoOrange]));
  }
  // número do pavimento e placas nas paredes/pilares
  const num = { 592: SIGN.n148, 588: SIGN.n147, 584: SIGN.n146, 572: SIGN.n143, 568: SIGN.n142, 564: SIGN.n141, 524: SIGN.n131, 520: SIGN.n130, 516: SIGN.n130 };
  for (const c of inside) if (c.walls) { const y = c.y1, w = (c.width || 4) / 2 + .365; for (const [k, sd, uv, z] of [[.3, -1, num[y], 1.1], [.62, 1, pick([SIGN.capacete, SIGN.saida, SIGN.perigo]), .7], [.85, -1, SIGN.arrow, 1]]) { const s = c.s0 + c.length * k, q = onTrack(s, sd * w); if (!uv || c.type === 'stairs') continue; const u = sd < 0 ? [0, 0, -z] : [0, 0, z]; b.panel('sign', [sd < 0 ? .012 : -.012, q.y + 1.15, sd < 0 ? z / 2 : -z / 2], u, [0, z, 0], uv, { probe: [-sd * .5, q.y + 1.6, 0] }); } }

  // forro: dutos, eletrocalhas, tubos e luz ao longo da pista
  b.detail = true;
  for (const c of inside) {
    if (c.type !== 'straight' || c.length < 7) continue; b.group = c.block; const y = c.y0 + 3.7, hw = (c.width || 4) / 2, seg = 2;
    const runs = c.walls ? [['tray', -hw + .35], ['pipe', hw - .3], ['pipe', hw - .48]] : pick([[['duct', 1.7], ['pipe', -.9], ['pipe', -1.05], ['pipe', -1.2]], [['tray', -1.5], ['pipe', 1.2], ['pipe', 1.36]], [['duct', -2], ['tray', .9]]]);
    for (const [k, l] of runs) for (let s = c.s0; s < c.s1 - .1; s += seg) {
      const e = Math.min(c.s1, s + seg), g = at((s + e) / 2 - EPS2, l), L = e - s; place(b, g.x, g.z, at((s + e) / 2).h);
      if (k === 'duct') { if (!b.free(-.4, y - .62, -L / 2, .4, y, L / 2)) continue; b.box('duct', -.35, y - .55, -L / 2 + .01, .35, y - .12, L / 2 - .01, { small: true, solid: false }); b.box('prop', -.38, y - .58, -L / 2 - .02, .38, y - .09, -L / 2 + .03, { small: true, tint: C.galv }); for (const x of [-.37, .37]) b.beam('prop', [x, y - .6, 0], [x, y, 0], .006, { k: 3, tint: C.dark }); }
      else if (k === 'tray') { if (!b.free(-.2, y - .45, -L / 2, .2, y, L / 2)) continue; for (const x of [-.16, .16]) b.beam('prop', [x, y - .35, -L / 2], [x, y - .35, L / 2], 0, { rect: [.012, .07], tint: C.galv }); for (let z = -L / 2; z < L / 2; z += .4) b.beam('prop', [-.16, y - .38, z], [.16, y - .38, z], 0, { rect: [.03, .012], tint: C.galv }); for (let i = 0; i < 3; i++) b.beam('prop', [-.1 + i * .08, y - .35, -L / 2], [-.1 + i * .08, y - .35, L / 2], .018, { k: 4, tint: pick([C.black, C.black, C.orange, C.blue]) }); for (const x of [-.17, .17]) b.beam('prop', [x, y - .4, 0], [x, y, 0], .005, { k: 3, tint: C.dark }); }
      else { if (!b.free(-.06, y - .36, -L / 2, .06, y, L / 2)) continue; b.beam('prop', [0, y - .28, -L / 2], [0, y - .28, L / 2], .045, { k: 6, tint: [176, 44, 34] }); b.beam('prop', [0, y - .28, 0], [0, y, 0], .006, { k: 3, tint: C.dark }); }
    }
    // luz de obra
    const n = Math.max(1, Math.round(c.length / (c.walls ? 7 : 11))); for (let k = 0; k < n; k++) { const s = c.s0 + c.length * (k + .5) / n, l = c.walls ? 0 : (r() - .5) * 2, q = onTrack(s, l, c.walls ? 0 : 90 * (r() > .5)); if (c.tag === 'escuro' && k === 0) continue; if (b.free(-.1, y - .16, -.65, .1, y, .65)) P.tube(b, y - .1, 1.2, c.walls ? 1.7 : 2.4); }
  }
  // cabos soltos em barriga entre pilares, perto da pista
  for (const c of inside) if (c.type !== 'stairs' && !c.walls) for (let i = 0; i < 2; i++) { const s = c.s0 + r() * c.length, y = floorY(c) + 3.65; const p = at(s, -3 - r()), q = at(s + 1, 3 + r()); if (!slabAt(p.x, p.z, y + .35) || !slabAt(q.x, q.z, y + .35)) continue; b.f = F0; b.group = c.block; let a = [p.x, y, p.z], ok = true; const pts = [a]; for (let k = 1; k <= 7; k++) { const t = k / 7; pts.push([p.x + (q.x - p.x) * t, y - Math.sin(t * 3.14) * .5, p.z + (q.z - p.z) * t]); } for (let k = 0; k < 7; k++) ok &&= lineFree(pts[k], pts[k + 1]); if (ok) for (let k = 0; k < 7; k++) b.beam('prop', pts[k], pts[k + 1], .012, { k: 3, tint: pick([C.black, C.orange, C.black]) }); }
  b.detail = false;
}
const EPS2 = 1e-4;

function dressing({ b, track, sec, at, onTrack, slabs, bld, find, F0, FD, r, pick, decal, lineFree, under, slabAt }) {
  const G = (c) => ({ roof: 'T', crane: 'E3' }[c.block] || c.block);
  const okAt = (rad, h, y, x = 0, z = 0) => { const wx = b.f.x(x, z), wz = b.f.z(x, z); if (!slabAt(wx, wz, y)) return false; for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = b.f.x(x + u * rad, z + v * rad), Z = b.f.z(x + u * rad, z + v * rad); if (!slabAt(X, Z, y) || b.occ(X, y + .4, Z) || b.occ(X, y + 1.2, Z)) return false; } return b.free(x - rad, y, z - rad, x + rad, y + h, z + rad); };
  const used = []; const claim = (rad, y) => { const x = b.f.ox, z = b.f.oz; for (const u of used) if (Math.abs(u[1] - y) < 2 && Math.hypot(u[0] - x, u[2] - z) < u[3] + rad) return false; used.push([x, y, z, rad]); return true; };
  b.detail = true;
  const ground = (c) => c.type === 'straight' || c.type === 'turn' ? (c.drop ? null : c.y0) : c.type === 'landing' ? c.y1 : c.type === 'ramp' ? c.y0 : null;

  // ---- floresta de escoras segurando a laje de cima, rente à pista
  for (const c of sec) if (c.zone === 'inside' && !c.walls && ['formas', 'sala1', 'vidros', 'sala2', 'ultima', 'laje', 'laje2', 'chicane'].includes(c.tag) && c.type !== 'gap') {
    const y = ground(c); if (y == null) continue; b.group = G(c); const col = pick([C.red, C.yellow, C.galv]);
    for (let s = c.s0 + .4; s < c.s1; s += 1.55) for (const sd of [-1, 1]) for (let k = 0; k < 2; k++) { if (r() < .22 + k * .2) continue; const l = sd * (track.sample(s).width / 2 + .48 + k * 1.35 + r() * .1); onTrack(s, l); const X = b.f.ox, Z = b.f.oz; if (!slabAt(X, Z, y + 4) || !okAt(.14, 3.69, y) || !claim(.16, y)) continue; P.escora(b, y, 3.68, col); }
  }
  // ---- grades, fitas, colchões e placas da prova
  sec.forEach((c, i) => {
    const y = ground(c); if (y == null || c.walls || ['B', 'crane', 'F'].includes(c.block)) return; b.group = G(c); const hw = (c.width || 4) / 2;
    if (c.type === 'turn') { // colchões por fora + placa de curva
      const o = c.angle > 0 ? -1 : 1, n = Math.max(2, Math.floor(c.length / 2.1)); let k0 = 0;
      for (let k = 0; k < n; k++) { const s = c.s0 + c.length * (k + .5) / n, l = o * (hw + (Math.abs(c.angle) > 40 && !c.noBerm ? 1.9 : .52)), q = onTrack(s, l, o > 0 ? -90 : 90); b.f = new (b.f.constructor)(q.h + (o > 0 ? -90 : 90) + 180, q.x, q.z); if (!okAt(.3, 1.3, y) || !b.free(-.98, y, -.05, .98, y + 1.25, .32) || !claim(.8, y)) continue; P.mat(b, y, 1.95, 1.2, k % 2 ? C.orange : C.blue, k % 2 === 0); k0++; }
      if (Math.abs(c.angle) > 40) { const s = c.s0 + c.length * .32, q = onTrack(s, 0, 0), g = at(c.s0 + c.length * .4, o * (hw + 2.4)); place(b, g.x, g.z, at(c.s0).h); if (okAt(.2, 2.4, y)) { for (const x of [-.45, .45]) b.beam('prop', [x, y, 0], [x, y + 2.35, 0], .024, { k: 5, tint: C.galv }); b.panel('sign', [-.6, y + 1.35, .03], [1.2, 0, 0], [0, .86, 0], c.angle > 0 ? SIGN.curveR : SIGN.curveL); } decal(c.s0 - 1.5, 0, 1.5, SIGN.arrow, c.angle > 0 ? 45 - 45 : 180 - 0, .02); }
      return;
    }
    // retas: alterna grade metálica com lona da marca, tela laranja com estacas e fita zebrada
    for (const sd of [-1, 1]) for (let s = c.s0 + 1.1; s < c.s1 - .9; s += 2.15) {
      const l = sd * (hw + .5 + (c.type === 'landing' ? .5 : 0)), k = r(), q = onTrack(s, l); if (!okAt(.12, 1.2, y) || !b.free(-.06, y, -1, .06, y + 1.15, 1) || !slabAt(b.f.x(0, 1), b.f.z(0, 1), y) || !slabAt(b.f.x(0, -1), b.f.z(0, -1), y) || b.occ(b.f.x(0, .9), y + .7, b.f.z(0, .9)) || b.occ(b.f.x(0, -.9), y + .7, b.f.z(0, -.9))) continue;
      if (k < (c.zone === 'inside' ? .28 : .46)) { // grade tubular
        if (!claim(.75, y)) continue; for (const z of [-1, 1]) { b.beam('prop', [0, y, z], [0, y + 1.1, z], .02, { k: 5, tint: C.galv }); b.beam('prop', [-.25, y + .02, z * .7], [.25, y + .02, z * .7], .018, { k: 4, tint: C.galv }); } for (const h of [.15, 1.1]) b.beam('prop', [0, y + h, -1], [0, y + h, 1], .02, { k: 5, tint: C.galv });
        if (r() > .35) b.panel('sign', [sd > 0 ? -.03 : .03, y + .4, sd > 0 ? -.98 : .98], [0, 0, sd > 0 ? 1.96 : -1.96], [0, .49, 0], pick([SIGN.logoDark, SIGN.logoOrange, SIGN.logoBlue]), { nu: 2, tint: [255, 255, 255] }); else for (let z = -.86; z < .95; z += .14) b.beam('prop', [0, y + .15, z], [0, y + 1.1, z], .007, { k: 3, tint: C.galv });
      } else if (k < .72) { for (const z of [-1.05]) b.beam('prop', [0, y, z], [0, y + 1.05, z], .014, { k: 4, tint: C.orange }); b.panel('sign', [0, y + .82 + r() * .04, -1.05], [0, 0, 2.12], [0, .075, 0], [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[0] + .24, SIGN.tapeRow[3]], { nu: 4, sag: () => 0 }); }
    }
  });
  // ---- objetos de obra espalhados
  const small = ['bucket', 'cone', 'rubble', 'bucket', 'ladder', 'crate', 'cone', 'rubble'], big = ['blocks', 'bags', 'rebar', 'lumber', 'ply', 'drum', 'barrow', 'sand', 'reel', 'gen', 'blocks', 'lumber', 'scaffold', 'drum'];
  const rad = { bucket: .2, cone: .22, rubble: .55, ladder: .5, crate: .6, blocks: .85, bags: .85, rebar: .7, lumber: .75, ply: .9, drum: .34, barrow: .6, sand: 1.1, reel: .55, gen: .8, scaffold: 1.2 };
  const put = (k, y) => { if (k === 'drum') { P.drum(b, y, pick([C.blue, C.red, C.green, C.grey])); return; } if (k === 'scaffold') { P.scaffold(b, y, 1.9, 1.2, 2, {}); return; } if (k === 'rebar') { P.rebar(b, y, 1.3); return; } if (k === 'lumber') { P.lumber(b, y, 1.45); return; } P[k](b, y); };
  sec.forEach((c) => {
    const y = ground(c); if (y == null || c.walls || ['B', 'crane', 'F'].includes(c.block)) return; b.group = G(c); const hw = (c.width || 4) / 2, inn = c.zone === 'inside';
    for (let s = c.s0; s < c.s1; s += inn ? 1.1 : 1.3) for (const sd of [-1, 1]) {
      const near = r() < .4, k = pick(near ? small : big), R = rad[k], l = sd * (hw + .55 + R + r() * r() * (near ? 1.5 : 6)); onTrack(s, l, r() * 25 - 12 + (r() > .7 ? 90 : 0)); const h = k === 'ladder' ? 3 : k === 'scaffold' ? 2.2 : 1.7; if (!okAt(R, h, y) || !claim(R + .1, y)) continue; put(k, y);
    }
  });
  // pavimentos: salpica o resto da laje (visto de cima e pelas janelas)
  for (const S of slabs) { if (!S.real) continue; const q = S.q, [a0, b0, a1, b1] = q.rect; b.group = q.id; const n = (a1 - a0) * (b1 - b0) / (S.lv === 0 ? 60 : 110); for (let i = 0; i < n; i++) { const a = a0 + 1.5 + r() * (a1 - a0 - 3), z = b0 + 1.5 + r() * (b1 - b0 - 3), k = pick(big), R = rad[k]; place(b, q.f.x(a, z), q.f.z(a, z), q.f.yaw * 57.3 + r() * 20 + (r() > .5 ? 90 : 0)); if (!okAt(R, 2.2, S.y) || !claim(R + .3, S.y)) continue; put(k, S.y); } }
  // refletores nos trechos escuros
  for (const tag of ['corredor2', 'escuro', 'nucleo', 'boca', 'escada1', 'salao', 'laje', 'laje2']) { const c = find(tag); const e = track.sample(Math.min(track.length, c.s1 + 5)); if (e.type === 'gap' || sec[e.section].drop) continue; for (const l of [-e.width / 2 - 1.2, e.width / 2 + 1.2]) { onTrack(c.s1 + 5, l, 180); b.group = G(c); const y = e.y; if (okAt(.45, 2.3, y) && claim(.5, y)) { P.lamp(b, y, 1.9, 8); break; } } }
  // ---- marca pintada e lonas grandes
  decal(find('rolagem').s1 + 5, 0, 4.4, SIGN.logoSpray, 0, .014, 3.6);
  for (const t of ['salao', 'vidros', 'sala2']) { const c = sec.filter((q) => q.tag === t && q.type === 'straight').at(-1); decal(c.s0 + c.length * .62, 0, 3.4, SIGN.logoSpray, 0, .032, 3.6); }
  for (const [tag, type] of [['ritmo1', 'landing'], ['ritmo2', 'landing'], ['predio', 'landing'], ['assinatura', 'landing']]) { const c = find(tag, type), n = track.sample(c.s0 + c.length * .4), w = Math.min(6, n.width - .8); decal(c.s0 + c.length * .42, 0, w, SIGN.logoSpray, 0, .05, 3.6); }

  // pórticos com a marca sobre a pista (altura livre calculada pelo tubo)
  const gate = (s, uv, H = 1.25, extraH = 0, W0 = 0) => { const q = onTrack(s), hw = q.w / 2 + .62 + W0; let y1 = q.y + 3.05 + extraH; for (let k = 0; k < 40 && !b.free(-hw, y1 - .1, -.3, hw, y1 + H + .2, .3); k++) y1 += .25; const g = [-hw, hw].map((l) => { const e = at(s, l); return under(e.x, q.y + .2, e.z); }); b.group = G(sec[track.sample(s).section]); if (Math.min(...g) < q.y - 14) return;
    [-hw, hw].forEach((x, i) => { for (const z of [-.25, .25]) b.beam('prop', [x, g[i], z], [x, y1 + H + .1, z], .035, { k: 6, tint: C.galv }); for (let h = g[i] + .5; h < y1 + H; h += .8) b.beam('prop', [x, h, -.25], [x, h + .4, .25], .02, { k: 4, tint: C.galv }); });
    for (const h of [0, H]) for (const z of [-.25, .25]) b.beam('prop', [-hw, y1 + h, z], [hw, y1 + h, z], .03, { k: 5, tint: C.galv }); const w = Math.min(hw * 2, H * 4), n = Math.max(1, Math.floor(hw * 2 / (H * 4))); for (let i = 0; i < n; i++) b.panel('sign', [-w * n / 2 + i * w, y1 + (H - w / 4) / 2, .28], [w, 0, 0], [0, w / 4, 0], uv, { probe: [0, y1, 1.2] }); };
  gate(find('rolagem').s1 + 1.5, SIGN.logoOrange, 1.4); gate(find('janela', 'ramp').s0 - .4, SIGN.logoDark, .55, -.2); gate(find('passarela').s0 + .6, SIGN.logoOrange, 1); gate(find('ritmo2', 'ramp').s0 - 2, SIGN.logoDark, 1.25); gate(find('ritmo3', 'landing').s1 + 1, SIGN.logoOrange, 1.25); gate(find('lanca').s0 + 1, SIGN.logoDark, 1); gate(find('embalo').s0 + 3, SIGN.logoOrange, 1.2); gate(find('chegada').s0 + 4, SIGN.logoDark, 1.5);
  { // arco de chegada
    const s = find('finish').s0, q = onTrack(s), hw = q.w / 2 + 1.1, y = q.y; b.group = 'G'; for (const x of [-hw, hw]) b.box('vinyl', x - .45, y, -.45, x + .45, y + 5.4, .45, { small: true, tint: [214, 84, 24] }); b.box('vinyl', -hw - .45, y + 3.9, -.45, hw + .45, y + 5.5, .45, { small: true, tint: [214, 84, 24] }); b.panel('sign', [-3, y + 3.98, .47], [6, 0, 0], [0, 1.45, 0], SIGN.chegada); b.panel('sign', [3, y + 3.98, -.47], [-6, 0, 0], [0, 1.45, 0], SIGN.logoDark); for (const x of [-hw, hw]) for (const [k, u] of [[.47, 1], [-.47, -1]]) b.panel('sign', [x + .34 * -u, y + .3, k], [0, 3.3, 0], [.68 * u, 0, 0], SIGN.logoDark);
    decal(s, 0, q.w, [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[2], SIGN.tapeRow[3]], 0, .02, 14);
  }
  // lonas nas fachadas, viradas para quem chega voando
  const cloth = (id, x, y, z, u, w, uv, tn) => { b.group = id; b.f = bld[id].f; b.panel('sign', [x, y, z], [u[0] * w, 0, u[1] * w], [0, w / 4, 0], uv, { nu: 6, nv: 2, tint: tn || [255, 255, 255], sag: (s, t) => .06 * Math.sin(s * 14) * (1 - t * .5) }); };
  { const E = bld; cloth('C', E.C.rect[0] - .25, 569.2, -92, [0, 1], 22, SIGN.logoOrange); cloth('E1', E.E1.rect[0] - .25, 551, -5, [0, 1], 17, SIGN.logoDark); cloth('E2', E.E2.rect[0] - .25, 543, -5, [0, 1], 17, SIGN.logoOrange); cloth('E3', E.E3.rect[0] - .25, 535, -10, [0, 1], 19, SIGN.logoDark); const D = E.D.rect; cloth('D', -15, 517.5, .25, [1, 0], 26, SIGN.logoOrange); cloth('G', E.G.rect[0] - .25, 464, E.G.rect[1] + 2, [0, 1], 22, SIGN.logoDark); }

  // ---- gente: operários e público da prova, sempre fora do tubo, virados para a pista
  const people = (s, l, pose) => { const q = onTrack(s, l); const c = sec[track.sample(s).section], y = under(q.x, q.y + 1, q.z); b.f = new (b.f.constructor)(q.h + (l > 0 ? -90 : 90) + (r() - .5) * 50, q.x, q.z); if (!okAt(.32, 2, y) || !claim(.34, y)) return false; b.group = G(c); P.person(b, y, pose ?? pick([0, 0, 1, 1, 2, 5, 5, 4])); return true; };
  sec.forEach((c) => { if (['crane', 'B', 'F'].includes(c.block) || c.walls || c.type === 'gap' || c.type === 'stairs') return; const hw = (c.width || 4) / 2, d = c.zone === 'inside' ? 5.5 : c.block === 'G' ? 1 : 3.2; for (let s = c.s0 + r() * d; s < c.s1; s += d * (.6 + r() * .8)) for (const sd of c.block === 'G' ? [-1, 1] : [r() > .5 ? 1 : -1]) people(s, sd * (hw + 1 + (c.type === 'landing' ? .6 : 0) + r() * 1.2)); });
  b.detail = false;
}
