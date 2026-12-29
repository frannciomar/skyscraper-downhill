// Geometria da fase, etapa por etapa: os prédios em obra em volta da pista + a prova montada dentro deles.
// Só dados e matemática: roda no Worker do jogo, em node (testes) e no assador de luz. Quem chama entrega antes a folha de placas (setSigns).
import { Builder, Frame } from './kit/builder.js';
import { P, C, place } from './kit/props.js';
import { SIGN } from './kit/sign.js';
import { TubeIndex, clearance, jumps, planBlocks, planBodies, elevated, OBST } from './burj-track.js';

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
const TH = 0.3, EPS = 1e-4, F0 = new Frame(0, 0, 0), COL = .7, LIFT = .022;

// Plano comum a todas as etapas (barato): blocos, corpos cheios e o espaço livre da pista inteira.
export function makePlan(track) {
  const blocks = planBlocks(track), bodies = planBodies(blocks), tubes = clearance(track);
  return { track, blocks, bodies, tubes, index: new TubeIndex(tubes), jumps: jumps(track) };
}

export function buildStage(plan, k) {
  const { track, bodies, tubes } = plan, sec = track.sections.filter((c) => c.stage === k && c.tag !== 'heli-flip'), all = track.sections;
  const mine = plan.blocks.filter((q) => q.stage === k).map((q) => ({ ...q, f: F0 })), bld = Object.fromEntries(mine.map((q) => [q.id, q]));
  // limites da grade de luz: os blocos da etapa e a pista dela
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; const eat = (x, y, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
  for (const n of track.nodes) if (all[n.section].stage === k) eat(n.x, n.y, n.z);
  for (const q of mine) if (!q.open) { eat(q.rect[0], q.base, q.rect[1]); eat(q.rect[2], q.roof, q.rect[3]); }
  const b = new Builder({ tubes: plan.index, bounds: [x0 - 12, y0 - 4, z0 - 12, x1 + 12, y1 + (k ? 9 : 30), z1 + 12], seed: 20 + k * 7, cell: 44 });
  b.split = new Set(mine.filter((q) => q.floors.length).map((q) => q.id)); b.stage = k;
  const near = (q) => q.x1 > x0 - 420 && q.x0 < x1 + 420 && q.z1 > z0 - 420 && q.z0 < z1 + 420;
  b.solids = [...bodies.filter((q) => near(q)), ...plan.blocks.filter((q) => q.stage !== k && !q.open && !q.plaza).map((q) => ({ x0: q.rect[0], z0: q.rect[1], x1: q.rect[2], z1: q.rect[3], y0: q.base, y1: q.roof }))];
  const at = (s, lat = 0) => { const n = track.sample(s); return { x: n.x + Math.cos(n.heading) * lat, z: n.z + Math.sin(n.heading) * lat, y: n.y, h: n.heading * 180 / Math.PI, w: n.width }; };
  const onTrack = (s, lat = 0, turn = 0) => { const q = at(s, lat); place(b, q.x, q.z, q.h + turn); return q; };
  const r = b.r, pick = (a) => a[Math.floor(r() * a.length)];
  const nodes = track.nodes.filter((n) => all[n.section].stage === k), prevOf = (c) => all[all.indexOf(c) - 1], nextOf = (c) => all[all.indexOf(c) + 1];

  // ================================================================ prédios
  const slabs = [];
  for (const q of mine) {
    b.f = F0; b.group = q.id; if (q.open) continue; const [a0, b0, a1, b1] = q.rect;
    const line = (p, e) => { const n = Math.max(1, Math.round((e - p - 1.2) / 8)), o = []; for (let i = 0; i <= n; i++) o.push(p + .6 + i * (e - p - 1.2) / n); return o; };
    q.la = line(a0, a1); q.lb = line(b0, b1); if (q.plaza) { q.la = []; q.lb = []; }
    const levels = [q.roof, ...q.floors]; let y = Math.min(...levels); for (let i = 0; i < q.shell; i++) levels.push(y -= 4);
    q.core = q.plaza ? null : findCore(q); const hole = q.core ? [q.core] : [], longA = a1 - a0 >= b1 - b0, lo = longA ? a0 : b0, hi = longA ? a1 : b1;
    // só o pedaço de cada pavimento perto da pista recebe acabamento; o resto do comprimento é estrutura crua
    const reach = (fy) => { let p = 1e9, e = -1e9; for (const n of nodes) if (n.y > fy - 5.2 && n.y < fy + 5.2 && n.x > a0 - 25 && n.x < a1 + 25 && n.z > b0 - 25 && n.z < b1 + 25) { const v = longA ? n.x : n.z; p = Math.min(p, v); e = Math.max(e, v); } return p > e ? null : [Math.max(lo, p - 13), Math.min(hi, e + 13)]; };
    const part = (p, e) => longA ? [p, b0, e, b1] : [a0, p, a1, e];
    levels.forEach((fy, lv) => {
      const used = lv <= q.floors.length; let I = used ? reach(fy) : null; if (I && hi - lo - (I[1] - I[0]) < 16) I = [lo, hi]; if (I) { if (I[0] - lo < 8) I[0] = lo; if (hi - I[1] < 8) I[1] = hi; }
      if (q.plaza) { // praça: miolo fino em volta da pista, placas grandes no resto
        const cx = (a0 + a1) / 2, fine = [cx - 12, b0, cx + 12, b1]; b.shell = false; slabs.push({ ...b.slab(fy, TH, [fine], { tess: 1.8 }), q, real: true, lv, f: F0, runs: [] }); for (const s of [[a0, b0, cx - 12, b1], [cx + 12, b0, a1, b1]]) slabs.push({ ...b.slab(fy, TH, [s], { cell: 2, tess: 6, cut: false }), q, real: true, lv, f: F0, runs: [], far: true }); b.box('wall', a0, 0, b0, a1, fy - TH, b1, { faces: 'lrfk', tess: 8, solid: false }); return;
      }
      const next = levels[lv + 1] ?? null, H = next === null ? 0 : fy - TH - next; q.near ||= []; q.near[lv] = I;
      const pieces = !I ? [[lo, hi, false]] : [[lo, I[0], false], [I[0], I[1], true], [I[1], hi, false]].filter((s) => s[1] - s[0] > .3);
      for (const [p, e, real] of pieces) {
        const rects = [part(p, e)]; if (lv === 0 && q.extra && real) rects.push(...q.extra); const seams = pieces.length > 1 ? { ax: longA ? 'b' : 'a', at: [p, e].filter((v) => v > lo + .1 && v < hi - .1) } : null;
        b.shell = !real; const S = b.slab(fy, TH, rects, { holes: hole, cut: true, cell: real ? .5 : 1, tess: real && lv > 0 ? 1.5 : real ? 2.4 : 5, seams });
        slabs.push({ ...S, q, real, lv, f: F0 });
        if (next === null) continue; const shell = !real || lv >= q.floors.length && lv > 0; b.shell = shell;
        for (const a of q.la) for (const c of q.lb) {
          const v = longA ? a : c; if (v < p || v >= e && e < hi) continue; if (q.core && a > q.core[0] - 1 && a < q.core[2] + 1 && c > q.core[1] - 1 && c < q.core[3] + 1) continue;
          let best = null; const box = (x, z) => [x - COL / 2, next, z - COL / 2, x + COL / 2, fy - TH, z + COL / 2]; // se o pilar cai na pista, encosta ao lado dela (passa rente)
          for (let d = 0; d <= 4 && !best; d += .25) for (const [u, w] of d ? [[d, 0], [-d, 0], [0, d], [0, -d]] : [[0, 0]]) { const x = a + u, z = c + w; if (x < a0 + .4 || x > a1 - .4 || z < b0 + .4 || z > b1 - .4) continue; if (b.free(...box(x, z), .12)) { best = [x, z]; break; } }
          if (!best) continue; const [x, z] = best; b.box('wall', x - COL / 2, next, z - COL / 2, x + COL / 2, fy - TH, z + COL / 2, { faces: 'lrfk', off: [r() * 4, 0], tess: shell ? 4 : 1.4 });
        }
      }
      if (next === null) { b.shell = false; return; } b.shell = lv >= q.floors.length && lv > 0;
      if (q.core) { // núcleo de elevadores/escada
        const [cx0, cz0, cx1, cz1] = q.core, top = fy - TH;
        for (const w of [[cx0, cz0, cx1, cz0], [cx0, cz1, cx1, cz1], [cx0, cz0, cx0, cz1], [cx1, cz0, cx1, cz1]]) {
          const A = w[0] !== w[2], s0 = A ? w[0] : w[1], s1 = A ? w[2] : w[3], n = Math.max(1, Math.round((s1 - s0) / 9)), L = (s1 - s0) / n;
          for (let i = 0; i < n; i++) { const m = s0 + (i + .5) * L, seg = (p, e, l, h) => A ? b.box('wall', p, l, w[1] - .15, e, h, w[1] + .15) : b.box('wall', w[0] - .15, l, p, w[0] + .15, h, e); if (used && lv < q.floors.length) { seg(s0 + i * L, m - .6, next, top); seg(m + .6, s0 + (i + 1) * L, next, top); seg(m - .6, m + .6, next + 2.3, top); } else seg(s0 + i * L, s0 + (i + 1) * L, next, top); }
        }
      }
    });
    b.shell = false;
    if (q.core && k) { // casa de máquinas em cima da cobertura, com a marca
      const [cx0, cz0, cx1, cz1] = q.core, h = 3.2 + r() * 2.4; if (b.free(cx0 - .3, q.roof, cz0 - .3, cx1 + .3, q.roof + h + 1, cz1 + .3, .3)) { b.box('wall', cx0 - .15, q.roof, cz0 - .15, cx1 + .15, q.roof + h, cz1 + .15, { faces: 'tlrfk', tess: 1.8 }); const W = Math.min(cx1 - cx0, h * 3.4); for (const s of [-1, 1]) b.panel('sign', [(cx0 + cx1) / 2 - s * W / 2, q.roof + h * .3, s > 0 ? cz1 + .17 : cz0 - .17], [s * W, 0, 0], [0, W / 4, 0], pick([SIGN.logoOrange, SIGN.logoDark])); }
    }
  }
  // lugar para o núcleo: retângulo livre de pista em todos os pavimentos
  function findCore(q) {
    const [a0, b0, a1, b1] = q.rect, y0 = q.floors.at(-1) ?? q.roof - 4, y1 = q.roof - .4, ca = (a0 + a1) / 2, cb = (b0 + b1) / 2; if (k === 0 && q.id === 'T') return null;
    let best = null, bd = 1e9; for (const [w, d] of [[14, 20], [20, 14], [9, 14], [14, 9], [7, 9], [9, 7]]) { for (let x = a0 + 3; x + w < a1 - 3; x += 2) for (let z = b0 + 3; z + d < b1 - 3; z += 2) { const e = Math.hypot(x + w / 2 - ca, z + d / 2 - cb); if (e < bd && b.free(x, y0, z, x + w, y1, z + d, 1.6)) { bd = e; best = [x, z, x + w, z + d]; } } if (best) return best; }
    return null;
  }
  const slabAt = (x, z, y) => slabs.find((s) => Math.abs(s.y - y) < .2 && s.has(x, z));
  b.f = F0;

  if (k === 0) { // o núcleo da torre continua subindo acima da laje (a obra ainda cresce)
    b.group = 'A'; const [x0, z0, x1, z1] = bld.A.core, h = 624; for (const w of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1], [(x0 + x1) / 2, z0, (x0 + x1) / 2, z1]]) { const A = w[0] !== w[2]; b.box('wall', w[0] - (A ? 0 : .2), 595.7, w[1] - (A ? .2 : 0), w[2] + (A ? 0 : .2), h, w[3] + (A ? .2 : 0)); }
    for (const [y, o] of [[617, 1.6], [620.5, 1.6], [624, 1.9]]) { b.box('plywood', x0 - o, y, z0 - o, x1 + o, y + .1, z0 - .25); b.box('plywood', x0 - o, y, z1 + .25, x1 + o, y + .1, z1 + o); b.box('plywood', x0 - o, y, z0 - o, x0 - .25, y + .1, z1 + o); b.box('plywood', x1 + .25, y, z0 - o, x1 + o, y + .1, z1 + o); }
    b.tint = C.red; for (let i = 0; i <= 10; i++) { const x = x0 + i * (x1 - x0) / 10; for (const z of [z0 - 1.6, z1 + 1.6]) b.beam('prop', [x, 613, z > z0 ? z1 + .2 : z0 - .2], [x, 625.2, z], .06, { k: 4, tint: C.orange }); } for (let i = 0; i <= 12; i++) { const z = z0 + i * (z1 - z0) / 12; for (const x of [x0 - 1.6, x1 + 1.6]) b.beam('prop', [x > x0 ? x1 + .2 : x0 - .2, 613, z], [x, 625.2, z], .06, { k: 4, tint: C.orange }); } b.tint = [255, 255, 255];
    for (const [p, u] of [[[x0 - 1.7, 617, z1 + 1.7], [x1 - x0 + 3.4, 0, 0]], [[x1 + 1.7, 617, z1 + 1.7], [0, 0, -(z1 - z0 + 3.4)]], [[x0 - 1.7, 617, z0 - 1.7], [0, 0, z1 - z0 + 3.4]], [[x1 + 1.7, 617, z0 - 1.7], [-(x1 - x0 + 3.4), 0, 0]]]) b.panel('net', p, u, [0, 8.2, 0], [0, 0, 9, 3.4], { nu: 14, nv: 3, tint: [120, 150, 200], sag: (s, t) => Math.sin(s * 44) * .08 * Math.sin(t * 3) });
    for (let i = 0; i < 90; i++) { const e = i / 90 * 2 * (x1 - x0 + z1 - z0), W = x1 - x0, D = z1 - z0, p = e < W ? [x0 + e, z0] : e < W + D ? [x1, z0 + e - W] : e < 2 * W + D ? [x1 - (e - W - D), z1] : [x0, z1 - (e - 2 * W - D)]; b.beam('rust', [p[0], 624, p[1]], [p[0] + (r() - .5) * .3, 625.6 + r() * .6, p[1] + (r() - .5) * .3], .02, { k: 3, tint: [180, 130, 110] }); }
    { const W = Math.min(19, x1 - x0 - 1); b.panel('sign', [(x0 + x1) / 2 - W / 2, 604, z1 + .24], [W, 0, 0], [0, W / 4, 0], SIGN.logoOrange, {}); const L = Math.min(19, z1 - z0 - 1); b.panel('sign', [x0 - .24, 604, (z0 + z1) / 2 - L / 2], [0, 0, L], [0, L / 4, 0], SIGN.logoDark, {}); }
  }

  // ================================================================ bordas: guarda-corpo, telas, alvenaria e vidro
  const guard = (S, x0, z0, x1, z1, y, o = {}) => {
    b.f = F0; const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 2)), ux = (x1 - x0) / L, uz = (z1 - z0) / L;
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
    const q = S.q; if (q.plaza) continue; b.group = q.id; b.f = F0; b.detail = true; b.shell = !S.real; if (!S.real) { b.shell = false; b.detail = false; continue; }
    for (const e of S.runs) {
      const L = e.e - e.s, inset = .18 * e.out, c = e.c - inset; if (L < .6) continue;
      const gp = e.ax === 'a' ? [e.s, c, e.e, c] : [c, e.s, c, e.e], rim = e.rim && Math.min(Math.abs(e.c - q.rect[e.ax === 'a' ? 1 : 0]), Math.abs(e.c - q.rect[e.ax === 'a' ? 3 : 2])) < .6;
      if (!rim || S.lv === 0) { guard(S.f, ...gp, S.y, { mesh: S.lv === 0 ? r() > .25 : true, c: S.lv === 0 ? C.yellow : C.orange }); continue; }
      const line = (e.ax === 'a' ? q.la : q.lb).filter((v) => v > e.s - 1 && v < e.e + 1); // pavimentos internos: trata vão a vão entre pilares
      for (let i = 0; i < line.length - 1; i++) {
        const s0 = Math.max(e.s, line[i] + .36), s1 = Math.min(e.e, line[i + 1] - .36), y = S.y, h = 3.7, kk = r(), W = (p, t, l, m, th, mat, o) => e.ax === 'a' ? b.wall(p, c, t, c, l, m, th, mat, o) : b.wall(c, p, c, t, l, m, th, mat, o); if (s1 - s0 < 1.5) continue;
        const clear = e.ax === 'a' ? b.free(s0, y, c - .6, s1, y + h, c + .6) : b.free(c - .6, y, s0, c + .6, y + h, s1), sunny = e.out > 0;
        b.detail = false;
        if (clear && kk < (sunny ? .16 : .3)) { // alvenaria com janela por rebocar
          const m = (s0 + s1) / 2, wn = 1.1 + r() * .5; W(s0, s1, y, y + .95, .2, 'block'); W(s0, m - wn, y + .95, y + 2.5, .2, 'block'); W(m + wn, s1, y + .95, y + 2.5, .2, 'block'); if (r() > .3) W(s0, s1, y + 2.5, y + h, .2, 'block'); else W(s0, s0 + (s1 - s0) * .55, y + 2.5, y + 3.1, .2, 'block');
          b.detail = true; const lp = e.ax === 'a' ? [[m - wn - .3, y + 2.5, c], [m + wn + .3, y + 2.5, c]] : [[c, y + 2.5, m - wn - .3], [c, y + 2.5, m + wn + .3]]; b.beam('wall', ...lp, 0, { rect: [.21, .16] });
        } else if (clear && kk < (sunny ? .3 : .48) + k * .02) { // esquadria já montada, com película (cada vez mais comum rumo à base)
          b.detail = true; const n = 4, w = (s1 - s0) / n, pt = (s, yy) => e.ax === 'a' ? [s, yy, c + .05 * e.out] : [c + .05 * e.out, yy, s];
          for (let g = 0; g <= n; g++) b.beam('prop', pt(s0 + g * w, y), pt(s0 + g * w, y + h), 0, { rect: [.06, .12], tint: C.galv }); for (const yy of [y + .05, y + 1, y + h - .05]) b.beam('prop', pt(s0, yy), pt(s1, yy), 0, { rect: [.12, .06], tint: C.galv });
          const u = e.ax === 'a' ? [w, 0, 0] : [0, 0, w]; for (let g = 0; g < n; g++) { if (r() < .2) continue; b.panel('glass', pt(s0 + g * w, y + 1), u, [0, h - 1.05, 0], [0, 0, 1, 1], { tint: r() > .6 ? [120, 170, 230] : [200, 220, 225] }); }
        } else {
          b.detail = true; guard(S.f, ...(e.ax === 'a' ? [s0, c, s1, c] : [c, s0, c, s1]), y, { mesh: true, c: C.orange });
          if (clear && r() < (sunny ? .22 : .45)) { const d = .35 * e.out, w = s1 - s0, p = e.ax === 'a' ? [s0 - .3, y - .6, e.c + d] : [e.c + d, y - .6, s0 - .3], u = e.ax === 'a' ? [w + .6, 0, 0] : [0, 0, w + .6], ph = r() * 9; b.panel('net', p, u, [0, 4.6, 0], [0, 0, w / 2.4, 1.9], { nu: 8, nv: 4, tint: pick([[255, 255, 255], [255, 255, 255], [150, 190, 255]]), sag: (s, t) => .16 * Math.sin(s * 5 + ph) * Math.sin(t * 3.1) + .05 * Math.sin(s * 23 + ph) }); }
        }
      }
    }
    b.detail = false; b.shell = false;
  }
  // esperas de vergalhão e tocos de pilar nas lajes de topo
  b.detail = true;
  for (const q of mine) {
    if (q.open || q.plaza) continue; b.f = F0; b.group = q.id; const I = q.near[0], longA = q.rect[2] - q.rect[0] >= q.rect[3] - q.rect[1];
    for (const a of q.la) for (const c of q.lb) {
      const v = longA ? a : c; if (!I || v < I[0] || v > I[1] || !slabAt(a, c, q.roof)) continue; if (q.core && a > q.core[0] - 1 && a < q.core[2] + 1 && c > q.core[1] - 1 && c < q.core[3] + 1) continue;
      const h = r() > .6 ? 1 + r() * 2 : 0, top = q.roof + h + 1.5; if (!b.free(a - .4, q.roof, c - .4, a + .4, top, c + .4, .3)) continue;
      if (h) b.box('wall', a - .35, q.roof, c - .35, a + .35, q.roof + h, c + .35, { faces: 'tlrfk', off: [r() * 4, 0] });
      for (let i = 0; i < 12; i++) { const e = i / 12 * 4, s = e % 1 * .54 - .27, p = e < 1 ? [s, -.27] : e < 2 ? [.27, s] : e < 3 ? [-s, .27] : [-.27, -s], t = .05; b.beam('rust', [a + p[0], q.roof + h, c + p[1]], [a + p[0] + (r() - .5) * t * 3, top - r() * .35, c + p[1] + (r() - .5) * t * 3], .013, { k: 3, tint: [185, 135, 112] }); }
      for (const y of [.35, .75]) for (const [p, e] of [[[-.29, -.29], [.29, -.29]], [[.29, -.29], [.29, .29]], [[.29, .29], [-.29, .29]], [[-.29, .29], [-.29, -.29]]]) b.beam('rust', [a + p[0], q.roof + h + y, c + p[1]], [a + e[0], q.roof + h + y, c + e[1]], .008, { k: 3, tint: [185, 135, 112] });
    }
  }
  b.detail = false;

  // ================================================================ pista: decks, rampas, escadas
  const under = (x, y, z, d = 60) => { for (let h = y - .3; h > y - d; h -= .5) if (b.occ(x, h, z)) return Math.round((h + .5) * 2) / 2; return y - d; };
  const mats = { concrete: 'floor', wood: 'plywood', metal: 'plate', carpet: 'carpet', dirt: 'dirt' };
  const rowsOf = (s0, s1, lats, dy, uv, step = .5) => { const rows = [], n = Math.max(1, Math.ceil((s1 - s0) / step - 1e-6)); for (let i = 0; i <= n; i++) { const s = Math.min(s1, s0 + (s1 - s0) * i / n), q = at(Math.min(s, track.length)); rows.push(lats.map((l) => { const g = at(s, typeof l === 'function' ? l(s) : l); return { p: [g.x, q.y + (typeof dy === 'function' ? dy(s, l) : dy), g.z], uv: uv(s, typeof l === 'function' ? l(s) : l, g) }; })); } return rows; };
  sec.forEach((c) => {
    if (c.type === 'gap') return;
    b.group = c.block; const w = c.width || 4, hw = w / 2, s0 = c.s0 + EPS, s1 = c.s1 - EPS, prev = prevOf(c), next = nextOf(c); // sample() no fim exato de um trecho devolve o começo do próximo
    const lats = (h) => { const n = Math.max(2, Math.round(h)); return Array.from({ length: n + 1 }, (_, k) => -h + 2 * h * k / n); };
    if (c.type === 'stairs') { stairs(c, hw); return; }
    const mat = mats[c.surface || 'concrete'];
    if (!elevated(c)) {
      const uvF = (s, l, g) => [g.x / 5.2, -g.z / 5.2];
      b.strip('floor', rowsOf(s0, s1, lats(hw), .006, uvF, c.type === 'turn' ? .5 : 2));
      if (mat === 'dirt') { const pd = prev?.surface === 'dirt', nd = next?.surface === 'dirt' && next.stage === k, S0 = pd ? s0 : s0 - 1.6, S1 = nd ? s1 : s1 + 1.6, kk = (s) => Math.min(pd ? 1 : .15 + (s - S0) / 2.6, nd ? 1 : .15 + (S1 - s) / 2.6, 1), W = hw + .7; b.strip('dirt', rowsOf(S0, S1, [-1, -.45, 0, .45, 1].map((u) => (s) => u * W * kk(s)), .016, (s, l) => [(l / (W * kk(s)) + 1) / 2, s / 4])); }
      else if (mat === 'carpet') b.strip('carpet', rowsOf(s0, s1, [-1.3, -.5, .5, 1.3], (s, l) => .02 + (Math.abs(l) > 1 ? 0 : .008 * Math.sin(s * 9)), (s, l) => [l / 3, s / 3], .5));
      else if (mat !== 'floor') b.strip(mat, rowsOf(s0, s1, lats(hw), .03, (s, l) => [l / 2.44, s / 2.44], .5));
      if (c.type === 'turn' && Math.abs(c.angle) > 40) berm(c, hw);
      return;
    }
    // ---- estrutura elevada: deck, faixas de borda, saias e pórticos
    const walk = c.surface === 'metal', slabbed = mat === 'floor', S = walk ? 1.2 : 2.44, dw = hw + .12, uv = (s, l) => walk ? [l / S, s / S] : slabbed ? [l / 5.2, s / 5.2] : [s / S, l / S], under1 = walk ? 'rust' : slabbed ? 'wall' : 'plywood', th = slabbed ? .3 : .22;
    b.strip(mat, rowsOf(s0, s1, lats(dw), LIFT, uv, c.type === 'straight' ? 1 : .5)); // um fio acima da laje: onde o tablado encosta nela as duas faces não brigam
    b.strip(under1, rowsOf(s0, s1, [-dw, dw], slabbed ? -.28 : -.07, uv, 1), { flip: true });
    for (const sd of [-1, 1]) {
      const l = dw * sd; const e = rowsOf(s0, s1, [l, l], 0, (s) => [s / 2, 0], 1); e.forEach((row) => { row[1] = { p: [row[1].p[0], row[1].p[1] - th, row[1].p[2]], uv: [row[1].uv[0], .12] }; }); b.strip(under1, sd > 0 ? e : e.map((q) => [q[1], q[0]]));
      if (!walk) b.strip('paint', rowsOf(s0, s1, sd < 0 ? [-hw, -hw + .14] : [hw - .14, hw], LIFT + .006, (s, q) => [q, s], .5), { tint: c.type === 'ramp' ? [226, 92, 26] : [214, 210, 200] });
      else if (w < 2.2) b.strip('paint', rowsOf(s0, s1, sd < 0 ? [-hw, -hw + .1] : [hw - .1, hw], LIFT + .006, (s, q) => [q, s], .5), { tint: [230, 176, 24] });
    }
    if (c.type === 'ramp' || c.type === 'landing') { // tarja do lábio / da recepção
      const e = c.type === 'ramp' ? [s1 - .35, s1] : [s0, s0 + .35]; b.strip('paint', rowsOf(...e, [-hw, 0, hw], LIFT + .003, (s, q) => [q, s], .2), { tint: c.type === 'ramp' ? [226, 40, 26] : [226, 92, 26] });
      if (c.type === 'ramp') for (const l of [-hw * .5, hw * .5]) decal(s0 + c.length * .45, l, 1.1, SIGN.up, 0, LIFT + .01);
    }
    if (c.type === 'turn' && Math.abs(c.angle) >= 360) helix(c, dw); else legs(c, dw, walk);
    if ((c.type === 'ramp' || c.type === 'landing') && !c.tag.startsWith('vala')) skirts(c, dw); // laterais altas viram painel com a marca
    if (c.walls) rails(c, dw);
    if (c.type === 'straight' && c.drop >= 8) for (let s = c.s0 + 6; s < c.s1 - 3; s += 11) decal(s, 0, 1.5, SIGN.up, 0, LIFT + .012);
  });

  // apoios: pés tubulares até a laje; torres quando é alto; sobre o vazio, treliça e mão-francesa até a fachada
  function legs(c, dw, walk) {
    b.detail = true; const col = C.galv, mid = (c.s0 + c.s1) / 2, hMax = Math.max(...[.02, .25, .5, .75, .98].map((t) => { const q = at(c.s0 + c.length * t); return q.y - under(q.x, q.y - .3, q.z); }));
    if (hMax > 24) { b.detail = false; voidDeck(c, dw, walk); return; }
    const tall = hMax > 8, n = Math.max(1, Math.round(c.length / (tall ? 5 : 2.4))), lift = tall ? 4 : 2, rad = tall ? .06 : .028; let prev = null;
    for (let i = 0; i <= n; i++) {
      const s = Math.min(c.s1 - .06, c.s0 + .06 + (c.length - .12) * i / n), q = onTrack(s), y = q.y - .1, base = under(q.x, q.y - .2, q.z), H = y - base; if (H < .22) { prev = null; continue; }
      const sup = [-dw + .08, dw - .08].map((l) => { const g = at(s, l); return Math.max(base, under(g.x, q.y - .2, g.z)); });
      b.beam('prop', [-dw, y - .04, 0], [dw, y - .04, 0], 0, { rect: tall ? [.14, .18] : [.08, .1], tint: tall ? col : C.wood });
      [-dw + .08, dw - .08].forEach((l, e) => { if (b.free(l - .04, sup[e], -.04, l + .04, y - .12, .04)) b.beam('prop', [l, sup[e], 0], [l, y, 0], rad, { k: tall ? 4 : 5, tint: col }); });
      for (let h = 1.8; h < H; h += lift) if (b.free(-dw, base + h - .05, -.05, dw, base + h + .05, .05)) b.beam('prop', [-dw, base + h, 0], [dw, base + h, 0], rad * .75, { k: 4, tint: col });
      for (let h = 0; h < H - .9; h += lift * (tall ? 1 : 9)) { const t = Math.min(y, base + h + lift); if (b.free(-dw, base + h, -.05, dw, t, .05)) { const f = (h / lift) % 2 ? -1 : 1; b.beam('prop', [(-dw + .08) * f, base + h + .1, 0], [(dw - .08) * f, t, 0], rad * .7, { k: 4, tint: col }); } }
      if (prev && H > .8) for (const l of [-dw + .08, dw - .08]) { const g0 = at(prev.s, l), g1 = at(s, l); b.f = F0; for (let h = 0; h < Math.min(H, prev.H) - .5; h += lift) { const a = [g0.x, base + h + .1, g0.z], e = [g1.x, Math.min(y - .3, base + h + lift), g1.z]; if (Math.abs(base - prev.base) < .1 && lineFree(a, e)) b.beam('prop', a, e, rad * .7, { k: 4, tint: col }); } }
      prev = { s, H, base };
    }
    b.detail = false;
  }
  function voidDeck(c, dw, walk) {
    const tint = pick([C.yellow, [196, 60, 36], C.galv]), n = Math.max(1, Math.round(c.length / 7)), hgt = c.length > 12 ? 1.5 : .9, along = c.type === 'straight' && !c.drop ? 1 : Math.max(1, Math.round(c.length / 3)); // treliça em lances curtos: a corda de um arco côncavo passaria por cima do tablado
    for (let i = 0; i < along; i++) { const p = at(c.s0 + EPS + c.length * i / along), q = at(Math.min(c.s1 - EPS, c.s0 + c.length * (i + 1) / along)), hh = c.type === 'ramp' ? .3 : hgt; truss([p.x, p.y - .36, p.z], [q.x, q.y - .36, q.z], dw * 1.7, hh, tint, { step: 1.8 }); }
    b.detail = true;
    for (let i = 0; i <= n; i++) {
      const s = c.s0 + .1 + (c.length - .2) * i / n, q = onTrack(s), y = q.y - .3; b.beam('rust', [-dw - .1, y - .05, 0], [dw + .1, y - .05, 0], 0, { rect: [.14, .2] });
      if (i % 2 && n > 2) continue; let best = null; // mão-francesa até o corpo do prédio mais perto
      for (const sd of [1, -1]) for (let d = 2.5; d <= 34; d += .5) { const x = b.f.x(sd * d, 0), z = b.f.z(sd * d, 0); if ((!best || d < best.d) && solidAt(x, y - 6, z) && solidAt(x, y - 1, z)) { best = { d, sd }; break; } }
      if (!best || best.d > 34) continue; const { d, sd } = best, A = [sd * dw, y - .1, 0], W0 = [sd * d, y - .1, 0], W1 = [sd * d, y - 1.5 - Math.min(9, d * .6), 0], w = (p) => [b.f.x(p[0], p[2]), p[1], b.f.z(p[0], p[2])], f = b.f, ok = lineFree(w(A), w(W0)) && lineFree(w(A), w(W1)); b.f = f; if (!ok) continue;
      b.beam('rust', A, W0, 0, { rect: [.24, .3] }); b.beam('rust', [sd * dw * .4, y - .2, 0], W1, 0, { rect: [.2, .24] }); if (d > 9) b.beam('rust', [sd * d * .5, y - .1, 0], [sd * d, y - 1 - Math.min(5, d * .3), 0], 0, { rect: [.14, .16] }); b.box('prop', sd * d - .3, y - .5, -.3, sd * d + .3, y + .3, .3, { small: true, tint: C.dark });
    }
    b.detail = false;
  }
  function solidAt(x, y, z) { if (b.occ(x, y, z)) return true; return b.solids.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1 && y > q.y0 && y < q.y1); }
  function helix(c, dw) { // rampa em caracol: pilar no eixo, consoles e guarda-corpo de concreto
    const sg = Math.sign(c.angle), R = c.radius, q0 = at(c.s0 + EPS), ctr = at(c.s0 + EPS, sg * R), n = Math.round(c.length / 3.2); b.f = F0; const y0 = under(ctr.x, c.y1 + .5, ctr.z, 12); if (b.free(ctr.x - 1.2, y0, ctr.z - 1.2, ctr.x + 1.2, c.y0 + 2.5, ctr.z + 1.2)) b.beam('wall', [ctr.x, y0, ctr.z], [ctr.x, c.y0 + 2.6, ctr.z], 1.1, { k: 16 });
    b.detail = true; for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n, g = at(s, sg * dw), y = at(s).y - .32, a = [g.x, y - .1, g.z], e = [ctr.x + (g.x - ctr.x) * .12, y - .9, ctr.z + (g.z - ctr.z) * .12]; b.f = F0; if (lineFree(a, e)) b.beam('wall', a, e, 0, { rect: [.3, .4] }); }
    b.detail = false;
  }
  function lineFree(p, q, rad = .03) { const o = b.f; b.f = F0; const L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), n = Math.ceil(L / .4); let ok = true; for (let i = 0; i <= n && ok; i++) { const t = i / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, z = p[2] + (q[2] - p[2]) * t; ok = b.free(x - rad, y - rad, z - rad, x + rad, y + rad, z + rad); } b.f = o; return ok; }
  function skirts(c, dw) {
    const lo = c.type === 'ramp' ? c.y0 : c.y1;
    for (const sd of [-1, 1]) {
      const rows = rowsOf(c.s0 + EPS, c.s1 - EPS, [dw * sd + .02 * sd, dw * sd + .02 * sd], 0, (s) => [s, 0], .5); let any = false;
      const big = c.type === 'landing' && c.length > 11, H = big ? 1.15 : .75, L = c.length;
      rows.forEach((row, i) => { const y = row[0].p[1] - .2, d = Math.min(H, Math.max(0.02, y - lo)); if (d > .15) any = true; const s = i / (rows.length - 1), u = (sd > 0 ? s : 1 - s) * L / (H * 16); const [u0, v0, u1, v1] = big ? SIGN.logoRowO : SIGN.logoRow; const U = u0 + (u1 - u0) * Math.min(1, u % 1.0001); row[0] = { p: [row[0].p[0], y, row[0].p[2]], uv: [U, v1] }; row[1] = { p: [row[1].p[0], y - d, row[1].p[2]], uv: [U, v1 - (v1 - v0) * d / H] }; });
      if (any) b.strip('sign', sd > 0 ? rows : rows.map((q) => [q[1], q[0]]));
    }
    if (c.type === 'landing') { // frente acolchoada da recepção
      const q = onTrack(c.s0 + .02), base = under(q.x, q.y - .3, q.z), h = Math.min(1.6, Math.max(.4, c.y0 - c.y1 - .1)); b.box('vinyl', -dw, q.y - .12 - h, .0, dw, q.y - .12, .3, { small: true, tint: [196, 60, 26] }); b.panel('sign', [-Math.min(dw * .9, h * 2), q.y - .12 - h * .94, .31], [Math.min(dw * 1.8, h * 4), 0, 0], [0, h * .88, 0], SIGN.logoDark);
      const deep = Math.min(26, q.y - .2 - h - base); if (deep > 3) { const b0 = q.y - .2 - h - deep; b.panel('net', [-dw, b0 + .2, .12], [dw * 2, 0, 0], [0, deep, 0], [0, 0, dw * 2 / 2.4, deep / 2.4], { nu: 6, nv: 4, tint: [120, 130, 140], sag: (s, t) => .08 * Math.sin(s * 19) * Math.sin(t * 3.14) }); const W = dw * 1.9; b.panel('sign', [-W / 2, b0 + deep * .55 - W / 8, .3], [W, 0, 0], [0, W / 4, 0], SIGN.logoOrange, { nu: 4 }); }
    }
  }
  function rails(c, dw) { // passarela: guarda-corpo tubular dos dois lados + tela
    const hx = Math.abs(c.angle || 0) >= 360; b.detail = true; const n = Math.max(1, Math.round(c.length / (hx ? 1.4 : 2))), pts = [-1, 1].map((sd) => Array.from({ length: n + 1 }, (_, i) => { const g = at(Math.min(c.s1 - EPS, c.s0 + EPS + c.length * i / n), sd * (Math.max(dw, i === n ? track.sample(Math.min(track.length, c.s1 + .3)).width / 2 : 0, i ? 0 : track.sample(Math.max(0, c.s0 - .3)).width / 2) + (hx ? .3 : .34))); return [g.x, g.y, g.z]; })); b.f = F0;
    for (const P0 of pts) for (let i = 0; i <= n; i++) {
      const p = P0[i]; b.beam('prop', [p[0], p[1] - .3, p[2]], [p[0], p[1] + 1.15, p[2]], .025, { k: hx ? 3 : 5, tint: C.yellow }); if (i === n) continue; const q = P0[i + 1];
      if (hx) { b.beam('wall', [p[0], p[1] + .14, p[2]], [q[0], q[1] + .14, q[2]], 0, { rect: [.16, .8] }); b.beam('prop', [p[0], p[1] + 1.1, p[2]], [q[0], q[1] + 1.1, q[2]], .021, { k: 4, tint: C.yellow }); continue; }
      for (const h of [.6, 1.13]) b.beam('prop', [p[0], p[1] + h, p[2]], [q[0], q[1] + h, q[2]], .021, { k: 4, tint: C.yellow }); b.panel('net', [p[0], p[1] - .1, p[2]], [q[0] - p[0], q[1] - p[1], q[2] - p[2]], [0, 1.2, 0], [i * .8, 0, i * .8 + .8, .5], { nu: 2, nv: 1 });
    }
    if (!hx) for (let i = 0; i <= n; i++) { const q = onTrack(Math.min(c.s1 - EPS, c.s0 + EPS + c.length * i / n)); b.beam('rust', [-dw - .36, q.y - .2, 0], [dw + .36, q.y - .2, 0], 0, { rect: [.1, .14] }); }
    b.detail = false; b.f = F0;
    if (!hx) for (const sd of [-1, 1]) { const e = rowsOf(c.s0 + EPS, c.s1 - EPS, [sd * dw * .8, sd * dw * .8], 0, (s) => [s / 2.2, 0], 1); e.forEach((row) => { const p = row[0].p; row[0] = { p: [p[0], p[1] - .08, p[2]], uv: [row[0].uv[0], 0] }; row[1] = { p: [p[0], p[1] - .5, p[2]], uv: [row[0].uv[0], .2] }; }); b.strip('rust', e); b.strip('rust', e.map((q) => [q[1], q[0]])); }
  }
  function stairs(c, hw) {
    const n = Math.max(1, Math.round(c.length / .8)), d = c.length / n, h = c.drop / n, q0 = at(c.s0 + EPS), W = hw + .3; place(b, q0.x, q0.z, q0.h);
    for (let i = 0; i < n; i++) { // avança em -b; o piso desce no fim de cada passo
      const y = c.y0 - h * i, f = -d * i, e = -d * (i + 1); b.box('floor', -W, y - h - .02, e, W, y, f, { faces: 'tlrfk', solid: false, tess: 1.4, off: [0, i * .3] });
      b.box('paint', -hw, y, e, hw, y + .004, e + .07, { faces: 't', small: true, tint: [206, 168, 40] });
      b.fill(-W, y - .5, e, W, y, f);
    }
    b.beam('wall', [0, c.y0 - .35, 0], [0, c.y1 - .25, -c.length], 0, { rect: [W * 2, .24] });
    b.detail = true; const P5 = Math.round(c.length / 2.4); for (const sd of [-1, 1]) { const x = sd * (hw + .36); if (c.walls) { b.beam('prop', [x + sd * .02, c.y0 + .95, 0], [x + sd * .02, c.y1 + .95, -c.length], .022, { k: 5, tint: C.galv }); continue; } for (let i = 0; i <= P5; i++) { const z = -c.length * i / P5, y = c.y0 - c.drop * i / P5; b.beam('prop', [x, y - .1, z], [x, y + 1.05, z], .022, { k: 4, tint: C.yellow }); } b.beam('prop', [x, c.y0 + 1.05, 0], [x, c.y1 + 1.05, -c.length], .024, { k: 5, tint: C.yellow }); b.beam('prop', [x, c.y0 + .55, 0], [x, c.y1 + .55, -c.length], .02, { k: 4, tint: C.yellow }); } b.detail = false;
    if (prevOf(c).type !== 'gap') decal(c.s0 - 1.6, 0, 1.6, SIGN.up, 0, .02);
  }
  function berm(c, hw) { // curva inclinada de madeira por fora
    const o = c.angle > 0 ? -1 : 1, off = hw + .34, prof = [[0, 0], [.35, .06], [.7, .24], [1, .52], [1.22, .88], [1.36, 1.25]], big = Math.min(1, hw / 2);
    const amp = (s) => { const t = (s - c.s0) / c.length; return Math.min(1, Math.min(t, 1 - t) * 5) * .9 + .1; }, rows = [];
    const n = Math.ceil(c.length / .5); for (let i = 0; i <= n; i++) { const s = c.s0 + EPS + (c.length - 2 * EPS) * i / n, a = amp(s); const row = prof.map(([u, v], j) => { const g = at(s, o * (off + u * big)); return { p: [g.x, g.y + .015 + v * a * big, g.z], uv: [s / 2.44, (u + v * .7) / 2.44], tint: j === prof.length - 1 ? [230, 100, 40] : [235, 225, 210] }; }); rows.push(o > 0 ? row : row.reverse()); }
    let ok = true; for (const row of rows) for (const v of row) { b.f = F0; if (!b.free(v.p[0] - .05, v.p[1] + .02, v.p[2] - .05, v.p[0] + .05, v.p[1] + .1, v.p[2] + .05)) ok = false; if (b.occ(v.p[0], v.p[1] + .4, v.p[2])) ok = false; }
    c.noBerm = !ok; if (!ok) return;
    b.strip('plywood', rows); b.strip('plywood', rows, { flip: true, tint: [150, 140, 128] });
    b.detail = true; for (let i = 1; i < n; i += 3) { const s = c.s0 + c.length * i / n, a = amp(s); onTrack(s); const x0 = o * (off + .5 * big), x1 = o * (off + 1.34 * big), y = at(s).y; b.beam('prop', [x1, y, 0], [x1, y + 1.2 * a * big, 0], 0, { rect: [.07, .05], tint: C.wood }); b.beam('prop', [x0, y + .03, 0], [x1, y + .05, 0], 0, { rect: [.05, .07], tint: C.wood }); } b.detail = false;
  }
  function decal(s, lat, size, uv, turn = 0, dy = .012, asp = 1) { const q = onTrack(s, lat, turn), n = track.sample(s), m = n.slope || 0; b.panel('sign', [-size / 2, q.y + dy - m * size / asp / 2, size / asp / 2], [size, 0, 0], [0, m * size / asp, -size / asp], uv, { probe: [0, q.y + .5, 0] }); }

  // ================================================================ treliças e guindastes
  function truss(p, q, w, hgt, tint, { step = 1.6, tri = false, dn = true } = {}) {
    const L = Math.hypot(q[0] - p[0], q[2] - p[2]), H = Math.atan2(q[0] - p[0], -(q[2] - p[2])) * 180 / Math.PI; place(b, p[0], p[2], H); const n = Math.max(1, Math.round(L / step)), y = (t) => p[1] + (q[1] - p[1]) * t, s = dn ? -1 : 1;
    const ch = tri ? [[-w / 2, 0], [w / 2, 0], [0, s * hgt]] : [[-w / 2, 0], [w / 2, 0], [-w / 2, s * hgt], [w / 2, s * hgt]];
    for (const [x, h] of ch) for (let i = 0; i < n; i += 6) { const e = Math.min(n, i + 6); b.beam('prop', [x, y(i / n) + h, -L * i / n], [x, y(e / n) + h, -L * e / n], 0, { rect: [.11, .11], tint }); }
    for (let i = 0; i < n; i++) { const z0 = -L * i / n, z1 = -L * (i + 1) / n, z = i % 2 ? [z0, z1] : [z1, z0]; if (tri) for (const x of [-w / 2, w / 2]) { b.beam('prop', [x, y(i / n), z0], [0, y((i + .5) / n) + s * hgt, (z0 + z1) / 2], .035, { k: 4, tint }); b.beam('prop', [0, y((i + .5) / n) + s * hgt, (z0 + z1) / 2], [x, y((i + 1) / n), z1], .035, { k: 4, tint }); } else for (const x of [-w / 2, w / 2]) b.beam('prop', [x, y((i % 2 ? i : i + 1) / n), z[0]], [x, y((i % 2 ? i + 1 : i) / n) + s * hgt, z[1]], .035, { k: 4, tint }); b.beam('prop', [-w / 2, y((i % 2 ? i : i + 1) / n), z[0]], [w / 2, y((i % 2 ? i + 1 : i) / n), z[1]], .03, { k: 4, tint }); }
  }
  const mast = (x, z, y0, y1, tint, w = 1.9) => { place(b, x, z, 0); for (const u of [-w / 2, w / 2]) for (const v of [-w / 2, w / 2]) for (let y = y0; y < y1; y += 12) b.beam('prop', [u, y, v], [u, Math.min(y1, y + 12), v], 0, { rect: [.16, .16], tint }); let i = 0; for (let y = y0; y + 1.9 <= y1; y += 1.9, i++) for (const s of [-1, 1]) { const z0 = i % 2 ? 1 : -1; b.beam('prop', [s * w / 2, y, z0 * w / 2], [s * w / 2, y + 1.9, -z0 * w / 2], .04, { k: 4, tint }); b.beam('prop', [z0 * w / 2, y, s * w / 2], [-z0 * w / 2, y + 1.9, s * w / 2], .04, { k: 4, tint }); b.beam('prop', [-w / 2, y, s * w / 2], [w / 2, y, s * w / 2], .035, { k: 4, tint }); b.beam('prop', [s * w / 2, y, -w / 2], [s * w / 2, y, w / 2], .035, { k: 4, tint }); } };
  const mastTop = (y, tint) => { for (const u of [-.8, .8]) for (const v of [-.8, .8]) b.beam('prop', [u, y, v], [0, y + 7.5, 0], .06, { k: 4, tint }); };
  function crane(x, z, y0, y1, dirDeg, jib, tint = C.yellow, load = 0) {
    mast(x, z, y0, y1, tint); const h = dirDeg * Math.PI / 180, d = [Math.sin(h), -Math.cos(h)], e = (l, y) => [x + d[0] * l, y, z + d[1] * l];
    truss(e(1, y1 + 1.2), e(jib, y1 + 1.2), 1.5, 1.5, tint, { tri: true, dn: false, step: 2.2 }); truss(e(-1, y1 + 1.2), e(-15, y1 + 1.2), 1.5, .9, tint, { dn: false, step: 2 });
    place(b, x, z, dirDeg); b.box('prop', -1.2, y1, -1.2, 1.2, y1 + 1.2, 1.2, { small: true, tint }); mastTop(y1 + 1.2, tint);
    b.box('prop', 1.2, y1 - .3, -2.4, 2.6, y1 + 1.9, -.5, { small: true, tint: C.white }); b.panel('glass', [1.25, y1 + .5, -2.42], [1.3, 0, 0], [0, 1.2, 0], [0, 0, 1, 1], { tint: [60, 90, 110] });
    for (let i = 0; i < 4; i++) b.box('wall', -.8, y1 - 1.3, 11 + i * .9, .8, y1 + 1.1, 11.75 + i * .9, { small: true });
    b.beam('prop', [0, y1 + 8.6, 0], [0, y1 + 2.7, -jib * .62], .03, { k: 3, tint: C.dark }); b.beam('prop', [0, y1 + 8.6, 0], [0, y1 + 2.1, 14], .03, { k: 3, tint: C.dark });
    if (load) return; const hk = jib * (.45 + r() * .4), drop = 9 + r() * 8, H = e(hk, 0); b.f = F0; if (!b.free(H[0] - 1, y1 - drop - 2, H[2] - 1, H[0] + 1, y1, H[2] + 1, 1)) return; place(b, x, z, dirDeg);
    for (const u of [-.25, .25]) b.beam('prop', [u, y1 + 1.1, -hk], [u * .4, y1 - drop, -hk], .018, { k: 3, tint: C.dark }); b.box('prop', -.35, y1 - drop - .7, -hk - .2, .35, y1 - drop, -hk + .2, { small: true, tint: C.yellow });
  }
  // cabe um guindaste aqui? mastro, lança e contrapeso fora de toda a pista (inclusive a das outras etapas) e dos prédios vizinhos
  function craneFits(x, z, y0, y1, dir, jib) { const h = dir * Math.PI / 180, dx = Math.sin(h), dz = -Math.cos(h); b.f = F0; if (!b.free(x - 1.4, y0, z - 1.4, x + 1.4, y1 + 9, z + 1.4, .4)) return false; for (let l = -16; l <= jib; l += 1.5) { const X = x + dx * l, Z = z + dz * l; if (!b.free(X - 1.2, y1 - 1.5, Z - 1.2, X + 1.2, y1 + 3, Z + 1.2, .8) || b.solids.some((q) => X > q.x0 - 2 && X < q.x1 + 2 && Z > q.z0 - 2 && Z < q.z1 + 2 && y1 > q.y0 - 3 && y1 < q.y1 + 2)) return false; } return true; }
  b.group = 'crane'; b.cell = 60; b.swings = [];
  for (const o of track.obstacles) if (o.stage === k && o.kind === 'swing') { // caçamba no cabo: o guindaste fica ao lado; a carga é desenhada em movimento por burj.js
    const q = at(o.s), top = q.y + 21; let done = false; for (const sd of [1, -1]) for (const l of [7, 8.5, 10, 6]) { if (done) continue; const m = at(o.s, sd * l), g = under(m.x, q.y + .5, m.z, 14); b.f = F0; if (q.y - g > 1 || !b.free(m.x - 1.2, q.y, m.z - 1.2, m.x + 1.2, top, m.z + 1.2, .2)) continue; crane(m.x, m.z, g, top, q.h - 90 * sd, 26, pick([[222, 168, 40], [196, 60, 36]]), 1); done = true; }
    b.swings.push({ x: q.x, y: q.y, z: q.z, h: q.h * Math.PI / 180, top: top + 1.1, o });
  }
  { let n = 0; const want = k === 0 ? 2 : 2; const cand = []; // gruas de paisagem: cantos das coberturas da etapa, fora da pista
    if (k === 0) cand.push([-14.8, -40, 560, 628, 52, 46]);
    for (const q of mine) if (!q.open && !q.plaza) for (const [x, z] of [[q.rect[0] + 2.4, q.rect[1] + 2.4], [q.rect[2] - 2.4, q.rect[1] + 2.4], [q.rect[0] + 2.4, q.rect[3] - 2.4], [q.rect[2] - 2.4, q.rect[3] - 2.4]]) for (let i = 0; i < 6; i++) cand.push([x, z, q.roof, q.roof + 24 + r() * 14, i * 60 + r() * 40, 32 + r() * 14]);
    for (const c of cand) { if (n >= want) break; if (!slabAt(c[0], c[1], c[2]) && !(k === 0 && n === 0) || !craneFits(...c) || (b.cranes ||= []).some((p) => Math.hypot(p[0] - c[0], p[1] - c[1]) < 40)) continue; b.cranes.push(c); crane(...c, pick([[222, 168, 40], [214, 160, 40], [196, 60, 36]])); n++; } }
  b.cell = 44; b.f = F0;

  const ctx = { b, k, track, sec, all, at, onTrack, slabs, bld, mine, r, pick, decal, lineFree, under, slabAt, prevOf, nextOf };
  obstacles(ctx); interiors(ctx); dressing(ctx); if (bld.G) plaza(ctx);
  b.finish(); return b;
}

// número do pavimento em estêncil, com segmentos pintados (não depende da folha de placas)
const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
function numeral(b, text, o, u, h, tint, probe) { // o = canto esquerdo de baixo, u = direção (a,b) unitária
  const w = h * .52, t = h * .17, g = h * .012; [...String(text)].forEach((ch, i) => {
    const X = i * (w + h * .2), S = { a: [t * .6, h - t, w - t * 1.2, t], d: [t * .6, 0, w - t * 1.2, t], g: [t * .6, h / 2 - t / 2, w - t * 1.2, t], f: [0, h / 2 + g, t, h / 2 - t * .6], e: [0, t * .6, t, h / 2 - t * .6 - g], b: [w - t, h / 2 + g, t, h / 2 - t * .6], c: [w - t, t * .6, t, h / 2 - t * .6 - g] };
    for (const s of SEG[ch] || '') { const [x, y, ww, hh] = S[s]; b.panel('paint', [o[0] + u[0] * (X + x), o[1] + y, o[2] + u[1] * (X + x)], [u[0] * ww, 0, u[1] * ww], [0, hh, 0], [x, y, x + ww, y + hh], { tint, probe }); }
  });
  return String(text).length * (w + h * .2) - h * .2;
}

// ---------------------------------------------------------------- obstáculos: desenhados exatamente onde a física colide
function obstacles({ b, k, track, sec, all, at, onTrack, decal, r, pick }) {
  b.obst = 1; const face = (w, h, z, y) => { b.panel('sign', [-w / 2, y, z], [w, 0, 0], [0, h, 0], [SIGN.stripes[0], SIGN.stripes[1], SIGN.stripes[2], SIGN.stripes[1] + (SIGN.stripes[3] - SIGN.stripes[1]) * Math.min(1, h / w)]); };
  for (const o of track.obstacles) {
    if (o.stage !== k || o.kind === 'swing') continue; const c = all.find((q) => o.s >= q.s0 && o.s < q.s1), q = onTrack(o.s, o.full ? 0 : o.lat, o.turn), y = q.y + .01, K = OBST[o.kind]; b.group = c.block;
    if (o.kind === 'blocks') P.blocks(b, y, 1.2); else if (o.kind === 'bags') P.bags(b, y); else if (o.kind === 'reel') { P.reel(b, y); } else if (o.kind === 'gen') P.gen(b, y); else if (o.kind === 'crate') P.crate(b, y);
    else if (o.kind === 'drums') { const f = b.f; for (const x of [-.33, .33]) { place(b, f.x(x, 0), f.z(x, 0), q.h); P.drum(b, y, C.orange); for (const h of [.16, .44, .72]) b.beam('prop', [0, y + h - .05, 0], [0, y + h + .05, 0], .306, { k: 12, tint: C.white }); } b.f = f; }
    else if (o.kind === 'jersey') { for (const s of [-1, 1]) { const x0 = s < 0 ? -.79 : .01, x1 = x0 + .78, t = s < 0 ? C.orange : C.white; b.box('prop', x0, y, -.2, x1, y + .28, .2, { small: true, tint: t }); b.box('prop', x0, y + .28, -.1, x1, y + .85, .1, { small: true, tint: t }); } }
    else if (o.kind === 'lumber') P.lumber(b, y, 1.1, .6);
    else if (o.kind === 'column') { b.box('wall', -.35, y, -.35, .35, y + 3.68, .35, { faces: 'lrfk', tess: 1.2 }); face(.72, .72, .362, y + .5); face(.72, .72, -.362, y + .5); for (const s of [-1, 1]) b.panel('sign', [s * .362, y + .5, -.36], [0, 0, .72], [0, .72, 0], SIGN.stripes); }
    else if (o.kind === 'post') P.escora(b, y, 3.68);
    else if (o.kind === 'log') { const W = (c.width || 4) / 2 + (c.walls ? .42 : .7), f = [200, 62, 30]; b.beam('prop', [-W, y + .115, 0], [W, y + .115, 0], 0, { rect: [.02, .2], tint: f }); for (const h of [.012, .222]) b.beam('prop', [-W, y + h, 0], [W, y + h, 0], 0, { rect: [.22, .024], tint: f }); for (let x = -W + .15; x < W - .2; x += .62) face2(x, y); }
    if (o.kind === 'blocks' || o.kind === 'gen' || o.kind === 'reel') face(Math.min(.9, K.w * .8), .24, K.d / 2 + .012, y + (o.kind === 'reel' ? .38 : .5));
    b.obst = 0; // aviso pintado antes: seta para o lado livre, ou "suba" antes da viga
    if (o.full) { decal(Math.max(c.s0 + 1, o.s - 5.5), 0, 1.7, SIGN.up, 0, .036); decal(Math.max(c.s0 + .6, o.s - 9), 0, 1.7, SIGN.up, 0, .036); } else if (o.kind !== 'post') decal(Math.max(c.s0 + .9, o.s - 5.2), o.lat * .35, 1.35, SIGN.arrow, o.lat > 0 ? 180 : 0, .036);
    b.obst = 1;
  }
  function face2(x, y) { b.panel('sign', [x, y + .03, .116], [.31, 0, 0], [0, .17, 0], [SIGN.stripes[0], SIGN.stripes[1], SIGN.stripes[2], SIGN.stripes[1] + .06]); }
  for (const o of track.obstacles) if (o.stage === k && o.kind === 'swing') { b.obst = 0; b.group = 'crane'; for (const d of [-9, -5.5]) decal(o.s + d, 0, 1.5, SIGN.x, 0, .03); }
  b.obst = 0;
}

// piso (y) sob um trecho interno
const floorY = (c) => c.type === 'landing' ? c.y1 : c.type === 'ramp' ? c.y0 : c.y1;

function interiors({ b, track, sec, at, onTrack, r, pick, lineFree, slabAt, prevOf, nextOf, bld }) {
  const inside = sec.filter((c) => c.zone === 'inside' && c.type !== 'gap');
  const flat = (c, sd, w) => { const p = at(c.s0 + .05, sd * w), e = at(c.s1 - .05, sd * w); return Math.abs(e.x - p.x) > Math.abs(e.z - p.z) ? [p.x, p.z, e.x, p.z] : [p.x, p.z, p.x, e.z]; };
  for (const c of inside) if (c.walls && c.type !== 'turn') { // corredores
    b.group = c.block; b.f = F0; const w = (c.width || 4) / 2 + .47, mat = c.wm || 'block';
    for (const sd of [-1, 1]) { const W = flat(c, sd, w); if (c.type !== 'stairs') { b.wall(...W, c.y1, c.y1 + 3.7, .2, mat, { tess: 1.5 }); continue; } for (let y = c.y1; y < c.y0 - .1; y += 4) b.wall(...W, y - (y > c.y1 ? .3 : 0), y + 3.7, .2, mat, { tess: 1.5 }); b.wall(...W, c.y0 - .3, c.y0 + 3.7, .2, mat, { tess: 1.5 }); }
  }
  const doors = []; // divisórias atravessadas com vão para a pista
  for (const c of inside) { for (const [t, L, R, mat] of c.doors || []) doors.push([c, c.s0 + c.length * t, L, R, mat]); if (c.walls && c.type === 'straight') { if (prevOf(c)?.type !== 'stairs') doors.push([c, c.s0 + .1, 5, 5, 'wall']); if (!nextOf(c).walls) doors.push([c, c.s1 - .1, 5, 5, 'wall']); } }
  for (const [c, s, L, R, mat] of doors) {
    b.group = c.block; b.f = F0; const p = at(s, -L), e = at(s, R), A = Math.abs(e.x - p.x) > Math.abs(e.z - p.z), y = c.y0, W = b.wall(p.x, p.z, A ? e.x : p.x, A ? p.z : e.z, y, y + 3.7, .2, mat, { tess: 1.4 });
    for (const d of W.doors) { b.detail = true; const pt = (v, yy) => A ? [v, yy, p.z] : [p.x, yy, v]; for (const v of [d.p, d.q]) b.beam('plywood', pt(v, y), pt(v, d.hi), 0, { rect: [.24, .05] }); if (d.hi < y + 3.6) b.beam('plywood', pt(d.p, d.hi), pt(d.q, d.hi), 0, { rect: [.24, .05] }); b.detail = false; }
    onTrack(s); if (r() > .3) b.panel('sign', [-1.5, y + 2.88, .12], [3, 0, 0], [0, .72, 0], pick([SIGN.logoDark, SIGN.logoOrange]));
  }
  // número do pavimento e placas nas paredes
  for (const c of inside) if (c.walls && c.type === 'straight') { const y = c.y1, w = (c.width || 4) / 2 + .365, L = c.length; for (const [t, sd, uv, z] of [[.62, 1, pick([SIGN.capacete, SIGN.saida, SIGN.perigo]), .7], [.85, -1, SIGN.arrow, 1], [.42, 1, SIGN.logoOrange, 2.6]]) { const q = onTrack(c.s0 + L * t, sd * w), u = sd < 0 ? [0, 0, -z] : [0, 0, z], h = uv === SIGN.logoOrange ? z / 4 : z; b.panel('sign', [sd < 0 ? .012 : -.012, q.y + 1.3, sd < 0 ? z / 2 : -z / 2], u, [0, h, 0], uv, { probe: [-sd * .5, q.y + 1.6, 0] }); }
    const q = onTrack(c.s0 + L * .3, -w); numeral(b, Math.round(y / 4), [.014, q.y + 1, .7], [0, -1], 1.15, [205, 60, 34], [.5, q.y + 1.6, 0]); }

  // forro: dutos, eletrocalhas, tubos e luz ao longo da pista
  b.detail = true;
  for (const c of inside) {
    if (c.type !== 'straight' || c.length < 7 || elevated(c)) continue; b.group = c.block; const y = c.y0 + 3.7, hw = (c.width || 4) / 2, seg = 2;
    const runs = c.walls ? [['tray', -hw + .35], ['pipe', hw - .3], ['pipe', hw - .48]] : pick([[['duct', 1.7], ['pipe', -.9], ['pipe', -1.05], ['pipe', -1.2]], [['tray', -1.5], ['pipe', 1.2], ['pipe', 1.36]], [['duct', -2], ['tray', .9]]]);
    for (const [k, l] of runs) for (let s = c.s0; s < c.s1 - .1; s += seg) {
      const e = Math.min(c.s1, s + seg), g = at((s + e) / 2 - EPS, l), L = e - s; if (!slabAt(g.x, g.z, c.y0 + 4)) continue; place(b, g.x, g.z, at((s + e) / 2 - EPS).h);
      if (k === 'duct') { if (!b.free(-.4, y - .62, -L / 2, .4, y, L / 2)) continue; b.box('duct', -.35, y - .55, -L / 2 + .01, .35, y - .12, L / 2 - .01, { small: true, solid: false }); b.box('prop', -.38, y - .58, -L / 2 - .02, .38, y - .09, -L / 2 + .03, { small: true, tint: C.galv }); for (const x of [-.37, .37]) b.beam('prop', [x, y - .6, 0], [x, y, 0], .006, { k: 3, tint: C.dark }); }
      else if (k === 'tray') { if (!b.free(-.2, y - .45, -L / 2, .2, y, L / 2)) continue; for (const x of [-.16, .16]) b.beam('prop', [x, y - .35, -L / 2], [x, y - .35, L / 2], 0, { rect: [.012, .07], tint: C.galv }); for (let z = -L / 2; z < L / 2; z += .5) b.beam('prop', [-.16, y - .38, z], [.16, y - .38, z], 0, { rect: [.03, .012], tint: C.galv }); for (let i = 0; i < 3; i++) b.beam('prop', [-.1 + i * .08, y - .35, -L / 2], [-.1 + i * .08, y - .35, L / 2], .018, { k: 4, tint: pick([C.black, C.black, C.orange, C.blue]) }); for (const x of [-.17, .17]) b.beam('prop', [x, y - .4, 0], [x, y, 0], .005, { k: 3, tint: C.dark }); }
      else { if (!b.free(-.06, y - .36, -L / 2, .06, y, L / 2)) continue; b.beam('prop', [0, y - .28, -L / 2], [0, y - .28, L / 2], .045, { k: 6, tint: [176, 44, 34] }); b.beam('prop', [0, y - .28, 0], [0, y, 0], .006, { k: 3, tint: C.dark }); }
    }
    const n = Math.max(1, Math.round(c.length / (c.walls ? 7 : 11))); for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n, l = c.walls ? 0 : (r() - .5) * 2, q = onTrack(s, l, c.walls ? 0 : 90 * (r() > .5)); if (!slabAt(q.x, q.z, c.y0 + 4) || c.dark && i !== n - 1) continue; if (b.free(-.1, y - .16, -.65, .1, y, .65)) P.tube(b, y - .1, 1.2, c.walls ? 1.7 : 2.4); }
  }
  // cabos soltos em barriga entre pilares, perto da pista
  for (const c of inside) if (c.type !== 'stairs' && !c.walls && !c.drop) for (let i = 0; i < 2; i++) { const s = c.s0 + r() * c.length, y = floorY(c) + 3.65; const p = at(s, -3 - r()), q = at(s + 1, 3 + r()); if (!slabAt(p.x, p.z, y + .35) || !slabAt(q.x, q.z, y + .35)) continue; b.f = F0; b.group = c.block; let a = [p.x, y, p.z], ok = true; const pts = [a]; for (let k = 1; k <= 7; k++) { const t = k / 7; pts.push([p.x + (q.x - p.x) * t, y - Math.sin(t * 3.14) * .5, p.z + (q.z - p.z) * t]); } for (let k = 0; k < 7; k++) ok &&= lineFree(pts[k], pts[k + 1]); if (ok) for (let k = 0; k < 7; k++) b.beam('prop', pts[k], pts[k + 1], .012, { k: 3, tint: pick([C.black, C.orange, C.black]) }); }
  for (const c of inside) if (c.type === 'turn' && !c.dark) { // luz nas curvas; no caracol ela fica no pilar do eixo
    const hx = Math.abs(c.angle) >= 360, n = Math.max(1, Math.round(c.length / 8)); b.group = c.block; b.detail = true;
    for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n; if (!hx) { const q = onTrack(s, 0, 90); if (slabAt(q.x, q.z, c.y0 + 4) && b.free(-.1, c.y0 + 3.54, -.65, .1, c.y0 + 3.7, .65)) P.tube(b, c.y0 + 3.6, 1.2, 2.4); continue; }
      const sg = Math.sign(c.angle), q = onTrack(s, sg * (c.radius - 1.35)), y = q.y + 2.3; if (b.free(-.1, y - .7, -.1, .1, y + .7, .1)) { b.box('glow', -.05, y - .6, -.05, .05, y + .6, .05, { small: true, tint: [255, 248, 230] }); b.light(-sg * .3, y, 0, [1, .95, .84], 5); } }
  }
  b.detail = false;
}

function dressing({ b, k, track, sec, all, at, onTrack, slabs, bld, mine, r, pick, decal, lineFree, under, slabAt, prevOf, nextOf }) {
  const okAt = (rad, h, y, x = 0, z = 0) => { const wx = b.f.x(x, z), wz = b.f.z(x, z); if (!slabAt(wx, wz, y)) return false; for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = b.f.x(x + u * rad, z + v * rad), Z = b.f.z(x + u * rad, z + v * rad); if (!slabAt(X, Z, y) || b.occ(X, y + .4, Z) || b.occ(X, y + 1.2, Z)) return false; } return b.free(x - rad, y, z - rad, x + rad, y + h, z + rad); };
  const used = []; const claim = (rad, y) => { const x = b.f.ox, z = b.f.oz; for (const u of used) if (Math.abs(u[1] - y) < 2 && Math.hypot(u[0] - x, u[2] - z) < u[3] + rad) return false; used.push([x, y, z, rad]); return true; };
  b.detail = true;
  const ground = (c) => elevated(c) && (c.type === 'straight' || c.type === 'turn') ? null : c.type === 'straight' || c.type === 'turn' ? c.y0 : c.type === 'landing' ? c.y1 : c.type === 'ramp' ? c.y0 : null, noDress = (c) => c.walls || !bld[c.block] || bld[c.block].open;

  // ---- floresta de escoras segurando a laje de cima, rente à pista
  for (const c of sec) if (c.zone === 'inside' && c.shore && !c.walls) {
    const y = ground(c); if (y == null) continue; b.group = c.block; const col = pick([C.red, C.yellow, C.galv]);
    for (let s = c.s0 + .4; s < c.s1; s += 1.55) for (const sd of [-1, 1]) for (let i = 0; i < 2; i++) { if (r() < .22 + i * .2) continue; const l = sd * (track.sample(s).width / 2 + .48 + i * 1.35 + r() * .1); onTrack(s, l); const X = b.f.ox, Z = b.f.oz; if (!slabAt(X, Z, y + 4) || !okAt(.14, 3.69, y) || !claim(.16, y)) continue; P.escora(b, y, 3.68, col); }
  }
  // ---- grades, fitas, colchões e placas da prova: contínuos, porque a cerca é a batida lateral da pista
  const tape = (y) => { b.beam('prop', [0, y, -1.05], [0, y + 1.05, -1.05], .014, { k: 4, tint: C.orange }); b.panel('sign', [0, y + .82 + r() * .04, -1.05], [0, 0, 2.12], [0, .075, 0], [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[0] + .24, SIGN.tapeRow[3]], { nu: 1 }); };
  sec.forEach((c) => {
    const y = ground(c); if (y == null || noDress(c)) return; b.group = c.block; const wide = c.type === 'landing' ? .5 : 0, hw = (c.width || 4) / 2, wAt = (s) => Math.max(hw, track.sample(Math.max(0, s - 1.6)).width / 2, track.sample(Math.min(track.length, s + 1.6)).width / 2); // onde a pista alarga, a cerca abre antes
    if (c.type === 'turn') { // colchões por fora + placa de curva
      const o = c.angle > 0 ? -1 : 1, n = Math.max(2, Math.floor(c.length / 2.1));
      for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n, l = o * (hw + (Math.abs(c.angle) > 40 && !c.noBerm ? 1.9 : .52)), q = onTrack(s, l); b.f = new Frame(q.h + (o > 0 ? -90 : 90) + 180, q.x, q.z); if (okAt(.3, 1.3, y) && b.free(-.98, y, -.05, .98, y + 1.25, .32) && claim(.8, y)) P.mat(b, y, 1.95, 1.2, i % 2 ? C.orange : C.blue, i % 2 === 0); onTrack(s, -o * (hw + .62)); if (okAt(.1, 1.2, y) && claim(.4, y)) tape(y); }
      if (Math.abs(c.angle) > 40) { const g = at(c.s0 + c.length * .4, o * (hw + 2.4)); place(b, g.x, g.z, at(c.s0 + EPS).h); if (okAt(.2, 2.4, y)) { for (const x of [-.45, .45]) b.beam('prop', [x, y, 0], [x, y + 2.35, 0], .024, { k: 5, tint: C.galv }); b.panel('sign', [-.6, y + 1.35, .03], [1.2, 0, 0], [0, .86, 0], c.angle > 0 ? SIGN.curveR : SIGN.curveL); } decal(c.s0 - 1.5, 0, 1.5, SIGN.arrow, c.angle > 0 ? 0 : 180, .02); }
      return;
    }
    for (const sd of [-1, 1]) for (let s = c.s0 + 1.5; s < c.s1 - 1; s += 2.15) {
      const l = sd * (wAt(s) + .5 + wide), kk = r(), q = onTrack(s, l); if (!okAt(.12, 1.2, y) || !b.free(-.06, y, -1, .06, y + 1.15, 1) || !slabAt(b.f.x(0, 1), b.f.z(0, 1), y) || !slabAt(b.f.x(0, -1), b.f.z(0, -1), y) || b.occ(b.f.x(0, .9), y + .7, b.f.z(0, .9)) || b.occ(b.f.x(0, -.9), y + .7, b.f.z(0, -.9))) continue;
      if (kk < (c.zone === 'inside' ? .34 : .5)) { // grade tubular
        if (!claim(.75, y)) continue; for (const z of [-1, 1]) { b.beam('prop', [0, y, z], [0, y + 1.1, z], .02, { k: 4, tint: C.galv }); b.beam('prop', [-.25, y + .02, z * .7], [.25, y + .02, z * .7], .018, { k: 3, tint: C.galv }); } for (const h of [.15, 1.1]) b.beam('prop', [0, y + h, -1], [0, y + h, 1], .02, { k: 4, tint: C.galv });
        if (r() > .35) b.panel('sign', [sd > 0 ? -.03 : .03, y + .4, sd > 0 ? -.98 : .98], [0, 0, sd > 0 ? 1.96 : -1.96], [0, .49, 0], pick([SIGN.logoDark, SIGN.logoOrange, SIGN.logoBlue])); else for (let z = -.86; z < .95; z += .19) b.beam('prop', [0, y + .15, z], [0, y + 1.1, z], .007, { k: 3, tint: C.galv });
      } else tape(y);
    }
  });
  // ---- objetos de obra espalhados
  const small = ['bucket', 'cone', 'rubble', 'bucket', 'ladder', 'crate', 'cone', 'rubble'], big = ['blocks', 'bags', 'rebar', 'lumber', 'ply', 'drum', 'barrow', 'sand', 'reel', 'gen', 'blocks', 'lumber', 'scaffold', 'drum'];
  const rad = { bucket: .2, cone: .22, rubble: .55, ladder: .5, crate: .6, blocks: .85, bags: .85, rebar: .7, lumber: .75, ply: .9, drum: .34, barrow: .6, sand: 1.1, reel: .55, gen: .8, scaffold: 1.2 };
  const put = (kk, y) => { if (kk === 'drum') { P.drum(b, y, pick([C.blue, C.red, C.green, C.grey])); return; } if (kk === 'scaffold') { P.scaffold(b, y, 1.9, 1.2, 2, {}); return; } if (kk === 'rebar') { P.rebar(b, y, 1.3); return; } if (kk === 'lumber') { P.lumber(b, y, 1.45); return; } P[kk](b, y); };
  sec.forEach((c) => {
    const y = ground(c); if (y == null || noDress(c) || bld[c.block].plaza) return; b.group = c.block; const hw = (c.width || 4) / 2, inn = c.zone === 'inside';
    for (let s = c.s0; s < c.s1; s += inn ? 1.5 : 1.8) for (const sd of [-1, 1]) {
      const near = r() < .4, kk = pick(near ? small : big), R = rad[kk], l = sd * (hw + .62 + R + r() * r() * (near ? 1.5 : 6)); onTrack(s, l, r() * 25 - 12 + (r() > .7 ? 90 : 0)); const h = kk === 'ladder' ? 3 : kk === 'scaffold' ? 2.2 : 1.7; if (!okAt(R, h, y) || !claim(R + .1, y)) continue; put(kk, y);
    }
  });
  // pavimentos: salpica o resto da laje (visto de cima e pelas janelas)
  for (const S of slabs) { if (!S.real || S.q.plaza) continue; const q = S.q, [a0, b0, a1, b1] = q.rect, I = q.near[S.lv], longA = a1 - a0 >= b1 - b0, R0 = longA ? [I[0], b0, I[1], b1] : [a0, I[0], a1, I[1]]; b.group = q.id; const n = (R0[2] - R0[0]) * (R0[3] - R0[1]) / (S.lv === 0 ? 75 : 130); for (let i = 0; i < n; i++) { const a = R0[0] + 1.5 + r() * (R0[2] - R0[0] - 3), z = R0[1] + 1.5 + r() * (R0[3] - R0[1] - 3), kk = pick(big), R = rad[kk]; place(b, a, z, r() * 20 + (r() > .5 ? 90 : 0)); if (!okAt(R, 2.2, S.y) || !claim(R + .3, S.y)) continue; put(kk, S.y); } }
  // refletores nos trechos escuros
  for (const c of sec) if (c.lamp) { const s = Math.min(track.length, c.s1 + 5), e = track.sample(s); if (e.type === 'gap' || elevated(all[e.section]) || all[e.section].stage !== k) continue; for (const l of [-e.width / 2 - 1.2, e.width / 2 + 1.2]) { onTrack(s, l, 180); b.group = c.block; if (okAt(.45, 2.3, e.y) && claim(.5, e.y)) { P.lamp(b, e.y, 1.9, 8); break; } } }
  // ---- marca pintada no piso
  for (const c of sec) {
    if (c.spray) { b.group = c.block; decal(c.s0 + c.length * (c.obs ? .52 : .62), 0, Math.min(3.6, c.width - .7), SIGN.logoSpray, 0, .034, 3.6); }
    if (c.type === 'landing' && c.length >= 14) { b.group = c.block; decal(c.s0 + c.length * .42, 0, Math.min(6, c.width - .8), SIGN.logoSpray, 0, .05, 3.6); }
  }
  // pórticos com a marca sobre a pista (altura livre calculada pelo tubo)
  const gate = (s, uv, H = 1.25) => { const q = onTrack(s), hw = q.w / 2 + .62; let y1 = q.y + 3.05; for (let i = 0; i < 48 && !b.free(-hw, y1 - .1, -.3, hw, y1 + H + .2, .3); i++) y1 += .25; const g = [-hw, hw].map((l) => { const e = at(s, l); return Math.max(q.y - 2.4, under(e.x, q.y + .2, e.z)); }); b.group = all[track.sample(s).section].block;
    [-hw, hw].forEach((x, i) => { for (const z of [-.25, .25]) b.beam('prop', [x, g[i], z], [x, y1 + H + .1, z], .035, { k: 5, tint: C.galv }); for (let h = g[i] + .5; h < y1 + H; h += .8) b.beam('prop', [x, h, -.25], [x, h + .4, .25], .02, { k: 3, tint: C.galv }); });
    for (const h of [0, H]) for (const z of [-.25, .25]) b.beam('prop', [-hw, y1 + h, z], [hw, y1 + h, z], .03, { k: 4, tint: C.galv }); const w = Math.min(hw * 2, H * 4), n = Math.max(1, Math.floor(hw * 2 / (H * 4))); for (let i = 0; i < n; i++) b.panel('sign', [-w * n / 2 + i * w, y1 + (H - w / 4) / 2, .28], [w, 0, 0], [0, w / 4, 0], uv, { probe: [0, y1, 1.2] }); };
  for (const c of sec) { if (c.gate) gate(c.s0 + 1.6, SIGN[c.gate], c.width > 4.5 ? 1.35 : 1.1); if (c.gate2) gate(c.s1 - .5, SIGN[c.gate2], .55); }
  // lonas e número do pavimento nas fachadas, virados para quem chega voando
  for (const c of sec) if (c.type === 'landing') {
    const q = bld[c.block], g = prevOf(c); if (!q || q.open || q.plaza || g.length < 9) continue; const e = at(c.s0 + EPS), h = Math.round(e.h / 90) * 90, d = [Math.sin(h * Math.PI / 180), -Math.cos(h * Math.PI / 180)], face = d[0] > .5 ? q.rect[0] : d[0] < -.5 ? q.rect[2] : d[1] > .5 ? q.rect[1] : q.rect[3], L = d[0] ? [q.rect[1], q.rect[3]] : [q.rect[0], q.rect[2]], W = Math.min(22, L[1] - L[0] - 1);
    const u = [-d[1], d[0]], m = Math.max(L[0] + W / 2 + .5, Math.min(L[1] - W / 2 - .5, d[0] ? e.z : e.x)), X = d[0] ? face - d[0] * .3 : m, Z = d[0] ? m : face - d[1] * .3, top = q.roof - 1.2 - W / 4; b.group = q.id; b.f = F0; const pr = [X - d[0] * 1.5, top + 1, Z - d[1] * 1.5];
    b.panel('sign', [X - u[0] * W / 2, top, Z - u[1] * W / 2], [u[0] * W, 0, u[1] * W], [0, W / 4, 0], g.length > 20 ? SIGN.logoOrange : pick([SIGN.logoOrange, SIGN.logoDark]), { nu: 6, nv: 2, sag: (s, t) => .06 * Math.sin(s * 14) * (1 - t * .5), probe: pr });
    const n = String(Math.round(q.roof / 4)), w = n.length * 3.6 * .72; b.panel('vinyl', [X - u[0] * (w / 2 + .6), top - 5.2, Z - u[1] * (w / 2 + .6)], [u[0] * (w + 1.2), 0, u[1] * (w + 1.2)], [0, 4.6, 0], [0, 0, 3, 2], { tint: [226, 224, 216], probe: pr }); numeral(b, n, [X - d[0] * .04 - u[0] * w / 2, top - 4.7, Z - d[1] * .04 - u[1] * w / 2], u, 3.6, [205, 60, 34], pr);
  }
  { // arco de chegada
    const c = sec.find((q) => q.tag === 'finish'); if (c) { const s = c.s0, q = onTrack(s + EPS), hw = q.w / 2 + 1.1, y = q.y; b.group = c.block; for (const x of [-hw, hw]) b.box('vinyl', x - .45, y, -.45, x + .45, y + 5.4, .45, { small: true, tint: [214, 84, 24] }); b.box('vinyl', -hw - .45, y + 3.9, -.45, hw + .45, y + 5.5, .45, { small: true, tint: [214, 84, 24] }); b.panel('sign', [-3, y + 3.98, .47], [6, 0, 0], [0, 1.45, 0], SIGN.chegada); b.panel('sign', [3, y + 3.98, -.47], [-6, 0, 0], [0, 1.45, 0], SIGN.logoDark); for (const x of [-hw, hw]) for (const [z, u] of [[.47, 1], [-.47, -1]]) b.panel('sign', [x + .34 * -u, y + .3, z], [0, 3.3, 0], [.68 * u, 0, 0], SIGN.logoDark);
      decal(s, 0, q.w, SIGN.tapeRow, 0, .02, 14); }
  }
  b.detail = false;
}

// praça da chegada, no pé da torre: grades, contêineres, faixas da marca, piso marcado
function plaza({ b, track, sec, at, onTrack, bld, r, pick, slabAt }) {
  const q = bld.G, y = q.roof, [x0, z0, x1, z1] = q.rect, cx = (x0 + x1) / 2; b.group = 'G'; b.f = F0;
  const container = (x, z, h, t, lift = 0) => { place(b, x, z, h); if (!b.free(-1.3, y, -3.1, 1.3, y + 2.7 + lift, 3.1, 1)) return; b.box('duct', -1.22, y + lift, -3.03, 1.22, y + 2.6 + lift, 3.03, { small: false, solid: true, tint: t, tess: 1.6 }); for (let v = -2.8; v < 2.9; v += .28) for (const s of [-1, 1]) b.box('prop', s * 1.22 - .02, y + .12 + lift, v - .06, s * 1.22 + .02, y + 2.5 + lift, v + .06, { small: true, tint: t, faces: s > 0 ? 'rfk' : 'lfk' }); };
  const tints = [[186, 60, 34], [44, 92, 150], [208, 206, 198], [58, 112, 84], [214, 150, 40]];
  for (let i = 0; i < 16; i++) { const sd = i % 2 ? 1 : -1, z = z0 + 14 + (i >> 1) * 19 + r() * 5, x = cx + sd * (24 + r() * 16); container(x, z, r() > .5 ? 0 : 90, pick(tints)); if (r() > .55) container(x, z, r() * 6, pick(tints), 2.62); }
  b.detail = true; b.f = F0;
  for (const sd of [-1, 1]) for (let z = z0 + 6; z < z1 - 30; z += 9) { place(b, cx + sd * 13, z, 0); for (const x of [0]) b.beam('prop', [x, y, 0], [x, y + 6.4, 0], .045, { k: 5, tint: C.galv }); b.panel('sign', [0, y + 1.6, .06], [0, 4.6, 0], [-1.15, 0, 0], pick([SIGN.logoOrange, SIGN.logoDark, SIGN.logoBlue]), { nu: 4, nv: 1, sag: (s, t) => Math.sin(s * 7 + z) * .07 * t }); }
  for (const e of [[x0, z0, x1, z0], [x0, z0, x0, z1], [x1, z0, x1, z1]]) { const L = Math.hypot(e[2] - e[0], e[3] - e[1]), n = Math.round(L / 4); for (let i = 0; i < n; i++) { const p = [e[0] + (e[2] - e[0]) * i / n, e[1] + (e[3] - e[1]) * i / n], w = [(e[2] - e[0]) / n, (e[3] - e[1]) / n]; b.f = F0; b.beam('prop', [p[0], y, p[1]], [p[0], y + 2.4, p[1]], .04, { k: 4, tint: C.galv }); b.panel('net', [p[0], y + .1, p[1]], [w[0], 0, w[1]], [0, 2.2, 0], [0, 0, 1.7, .9], { tint: [110, 130, 170], nu: 2 }); } }
  // canteiro demarcado: faixas de pátio, marca gigante no concreto, montes de areia e pilhas
  for (const sd of [-1, 1]) { b.f = F0; for (let z = z0 + 8; z < z1 - 8; z += 6) b.panel('paint', [cx + sd * 20, y + .015, z + .07], [sd * 11, 0, 0], [0, 0, -.14], [0, 0, 11, .14], { tint: [214, 190, 60], nu: 3 }); b.panel('paint', [cx + sd * 20 - .08, y + .015, z1 - 8], [.16, 0, 0], [0, 0, z0 - z1 + 16], [0, 0, .16, z1 - z0], { tint: [214, 190, 60], nv: 24 }); }
  for (const [x, z, w] of [[cx, z0 + 16, 24], [cx - 17, z0 + 62, 20], [cx + 17, z0 + 62, 20], [cx - 24, z0 + 120, 24], [cx + 24, z0 + 120, 24]]) b.panel('sign', [x - w / 2, y + .02, z + w / 8], [w, 0, 0], [0, 0, -w / 4], SIGN.logoSpray, { nu: 6, nv: 2 });
  for (let i = 0; i < 60; i++) { const sd = i % 2 ? 1 : -1; place(b, cx + sd * (21 + r() * 22), z0 + 8 + r() * (z1 - z0 - 16), r() * 20); if (!b.free(-1.7, y, -1.7, 1.7, y + 2.2, 1.7, .5) || b.occ(b.f.ox, y + .6, b.f.oz) || b.occ(b.f.x(1.3, 0), y + .6, b.f.z(1.3, 0)) || b.occ(b.f.x(-1.3, 0), y + .6, b.f.z(-1.3, 0))) continue; const f = pick(['blocks', 'bags', 'ply', 'reel', 'sand', 'lumber', 'rebar', 'scaffold']); f === 'scaffold' ? P.scaffold(b, y, 1.9, 1.2, 2, {}) : f === 'rebar' ? P.rebar(b, y, 1.3) : f === 'lumber' ? P.lumber(b, y, 1.45) : P[f](b, y); }
  for (let i = 0; i < 26; i++) { const sd = i % 2 ? 1 : -1; place(b, cx + sd * (9 + r() * 30), z0 + 8 + r() * (z1 - z0 - 40), r() * 180); if (!b.free(-1.2, y, -1.2, 1.2, y + 2, 1.2, .5) || b.occ(b.f.ox, y + .6, b.f.oz)) continue; const f = pick(['blocks', 'bags', 'ply', 'reel', 'gen', 'lumber', 'drum']); f === 'lumber' ? P.lumber(b, y, 1.45) : P[f](b, y); }
  b.detail = false;
}
