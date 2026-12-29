// Geometria da fase, etapa por etapa: os prédios em obra em volta da pista + a prova montada dentro deles.
// Só dados e matemática: roda no Worker do jogo, em node (testes) e no assador de luz. Quem chama entrega antes a folha de placas (setSigns).
import { Builder, Frame } from './kit/builder.js';
import { P, C, FOOT, place } from './kit/props.js';
import { SIGN } from './kit/sign.js';
import { TubeIndex, clearance, jumps, planBlocks, planBodies, elevated, routes, OBST } from './burj-track.js';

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
  return { track, blocks, bodies, tubes, index: new TubeIndex(tubes), jumps: jumps(track), routes: routes(track) };
}

export function buildStage(plan, k) {
  // a prova e os caminhos errados da etapa são desenhados pelas mesmas funções: `go(rota)` troca a pista em uso
  const { bodies, tubes } = plan, mineRoutes = plan.routes.filter((q) => !q.branch || q.branch.stage === k); let track, sec, all, branch;
  const go = (q) => { track = q.track; branch = q.branch; all = track.sections; sec = all.filter((c) => c.stage === k && c.tag !== 'heli-flip' && !c.ghost && !c.share); }; go(mineRoutes[0]);
  const mine = plan.blocks.filter((q) => q.stage === k).map((q) => ({ ...q, f: F0 })), bld = Object.fromEntries(mine.map((q) => [q.id, q]));
  // limites da grade de luz: os blocos da etapa e a pista dela
  let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9; const eat = (x, y, z) => { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); z0 = Math.min(z0, z); z1 = Math.max(z1, z); };
  const nodes = mineRoutes.flatMap((q) => q.track.nodes.filter((n) => { const c = q.track.sections[n.section]; return c.stage === k && !c.ghost; })); for (const n of nodes) eat(n.x, n.y, n.z);
  for (const q of mine) if (!q.open) { eat(q.rect[0], q.base, q.rect[1]); eat(q.rect[2], q.roof, q.rect[3]); }
  const b = new Builder({ tubes: plan.index, bounds: [x0 - 12, y0 - 4, z0 - 12, x1 + 12, y1 + (k ? 9 : 30), z1 + 12], seed: 20 + k * 7, cell: 44 });
  b.decals = []; b.split = new Set(mine.filter((q) => q.floors.length).map((q) => q.id)); b.stage = k;
  const near = (q) => q.x1 > x0 - 420 && q.x0 < x1 + 420 && q.z1 > z0 - 420 && q.z0 < z1 + 420;
  b.solids = [...bodies.filter((q) => near(q)), ...plan.blocks.filter((q) => q.stage !== k && !q.open && !q.plaza).map((q) => ({ x0: q.rect[0], z0: q.rect[1], x1: q.rect[2], z1: q.rect[3], y0: q.base, y1: q.roof }))];
  const at = (s, lat = 0) => { const n = track.raw(s); return { x: n.x + Math.cos(n.heading) * lat, z: n.z + Math.sin(n.heading) * lat, y: n.y, h: n.heading * 180 / Math.PI, w: n.width }; };
  const onTrack = (s, lat = 0, turn = 0) => { const q = at(s, lat); place(b, q.x, q.z, q.h + turn); return q; };
  const r = b.r, pick = (a) => a[Math.floor(r() * a.length)];
  const prevOf = (c) => all[all.indexOf(c) - 1] ?? (branch ? plan.track.sections[branch.section] : undefined), nextOf = (c) => all[all.indexOf(c) + 1];

  // lonas da marca e número do pavimento nas fachadas, viradas para quem chega voando. Decididas antes das telas, que abrem espaço para elas;
  // só onde a fachada dá para o ar livre: nem dentro do vizinho, nem atrás da frente da recepção.
  function facadeSigns() {
    const out = [], body = [...plan.bodies, ...plan.blocks.filter((q) => !q.open && !q.plaza).map((q) => ({ id: q.id, x0: q.rect[0], z0: q.rect[1], x1: q.rect[2], z1: q.rect[3], y0: q.base, y1: q.roof, full: 1 }))];
    for (const c of plan.track.sections) if (c.stage === k && c.type === 'landing') {
      const S = plan.track.sections, q = bld[c.block], g = S[S.indexOf(c) - 1]; if (!q || q.open || q.plaza || g.length < 9) continue; const e = plan.track.raw(c.s0 + EPS), h = Math.round(e.heading / (Math.PI / 2)) * Math.PI / 2, d = [Math.round(Math.sin(h)), -Math.round(Math.cos(h))], face = d[0] > .5 ? q.rect[0] : d[0] < -.5 ? q.rect[2] : d[1] > .5 ? q.rect[1] : q.rect[3], L = d[0] ? [q.rect[1], q.rect[3]] : [q.rect[0], q.rect[2]], u = [-d[1], d[0]], c0 = d[0] ? e.z : e.x, lip = Math.abs((d[0] ? e.x : e.z) - face) < 2 ? c.width / 2 + .6 : 0;
      let hit = null; for (const W of [Math.min(22, L[1] - L[0] - 1), 14, 10, 7]) { if (hit || W > L[1] - L[0] - 1) continue; const top = q.roof - 1.2 - W / 4, lo = L[0] + W / 2 + .5, hi = L[1] - W / 2 - .5, big = 5.2;
        const fine = (m, y0) => { if (lip && Math.abs(m - c0) < W / 2 + lip) return false; const X = [face - (d[0] + d[1]) * .05, face - (d[0] + d[1]) * 2.5].sort((a, b) => a - b), bx = d[0] ? [X[0], m - W / 2, X[1], m + W / 2] : [m - W / 2, X[0], m + W / 2, X[1]]; return !body.some((o) => o.id !== q.id && o.x0 < bx[2] && o.x1 > bx[0] && o.z0 < bx[3] && o.z1 > bx[1] && o.y0 < q.roof && o.y1 > y0) && b.free(bx[0], y0, bx[1], bx[2], q.roof - 1, bx[3]); };
        for (const num of [big, 0]) { for (let o = 0; o <= hi - lo + 40 && !hit; o += .5) for (const s of [1, -1]) { const m = Math.max(lo, Math.min(hi, c0)) + o * s; if (!hit && m >= lo - 1e-6 && m <= hi + 1e-6 && fine(m, top - num)) hit = { q, d, u, face, m, W, top, big: !!num }; } if (hit) break; } }
      if (hit) out.push({ ...hit, uv: g.length > 20 ? SIGN.logoOrange : pick([SIGN.logoOrange, SIGN.logoDark]) });
    } return out;
  }
  // ================================================================ prédios
  const slabs = [], signs = facadeSigns(); let narm = 0, ntr = 0, nbar = 0; const braces = [], bars = [];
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
          if (!best) continue; const [x, z] = best, open = S && ![[-1, -1], [1, -1], [-1, 1], [1, 1]].every(([u, w]) => S.has(x + u * COL * .6, z + w * COL * .6)); /* onde a laje abre, o topo do pilar aparece */ b.box('wall', x - COL / 2, next, z - COL / 2, x + COL / 2, fy - TH - (open ? .006 : 0), z + COL / 2, { faces: open ? 'tlrfk' : 'lrfk', off: [r() * 4, 0], tess: shell ? 4 : 1.4 });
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
      const [cx0, cz0, cx1, cz1] = q.core, h = 3.2 + r() * 2.4; if (b.free(cx0 - .3, q.roof, cz0 - .3, cx1 + .3, q.roof + h + 1, cz1 + .3, .3)) { q.house = true; b.box('wall', cx0 - .16, q.roof, cz0 - .16, cx1 + .16, q.roof + h, cz1 + .16, { faces: 'tlrfk', tess: 1.8 }); const W = Math.min(cx1 - cx0, h * 3.4); for (const s of [-1, 1]) if (![-.5, 0, .5].some((u) => [.4, 1.5].some((o) => solidAt((cx0 + cx1) / 2 + u * W, q.roof + h * .5, s > 0 ? cz1 + o : cz0 - o)))) b.panel('sign', [(cx0 + cx1) / 2 - s * W / 2, q.roof + h * .3, s > 0 ? cz1 + .18 : cz0 - .18], [s * W, 0, 0], [0, W / 4, 0], pick([SIGN.logoOrange, SIGN.logoDark])); }
    }
  }
  // lugar para o núcleo: retângulo livre de pista em todos os pavimentos
  function findCore(q) {
    const [a0, b0, a1, b1] = q.rect, y0 = q.floors.at(-1) ?? q.roof - 4, y1 = q.roof + .5, ca = (a0 + a1) / 2, cb = (b0 + b1) / 2; if (k === 0 && q.id === 'T') return null;
    let best = null, bd = 1e9; for (const [w, d] of [[14, 20], [20, 14], [9, 14], [14, 9], [7, 9], [9, 7]]) { for (let x = a0 + 3; x + w < a1 - 3; x += 2) for (let z = b0 + 3; z + d < b1 - 3; z += 2) { const e = Math.hypot(x + w / 2 - ca, z + d / 2 - cb); if (e < bd && b.free(x, y0, z, x + w, y1, z + d, 1.6)) { bd = e; best = [x, z, x + w, z + d]; } } if (best) return best; }
    return null;
  }
  const slabAt = (x, z, y) => slabs.find((s) => Math.abs(s.y - y) < .2 && s.has(x, z));
  b.f = F0;

  if (k === 0) { // o núcleo da torre continua subindo acima da laje (a obra ainda cresce)
    b.group = 'A'; const [x0, z0, x1, z1] = bld.A.core, h = 624; for (const w of [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1], [(x0 + x1) / 2, z0, (x0 + x1) / 2, z1]]) { const A = w[0] !== w[2]; b.box('wall', w[0] - (A ? 0 : .2), 595.72, w[1] - (A ? .2 : 0), w[2] + (A ? 0 : .2), h, w[3] + (A ? .2 : 0)); }
    for (const [y, o] of [[617, 1.6], [620.5, 1.6], [624, 1.9]]) { b.box('plywood', x0 - o, y, z0 - o, x1 + o, y + .1, z0 - .25); b.box('plywood', x0 - o, y, z1 + .25, x1 + o, y + .1, z1 + o); b.box('plywood', x0 - o, y, z0 - o, x0 - .25, y + .1, z1 + o); b.box('plywood', x1 + .25, y, z0 - o, x1 + o, y + .1, z1 + o); }
    b.tint = C.red; for (let i = 0; i <= 10; i++) { const x = x0 + i * (x1 - x0) / 10; for (const z of [z0 - 1.6, z1 + 1.6]) b.beam('prop', [x, 613, z > z0 ? z1 + .2 : z0 - .2], [x, 625.2, z], .06, { k: 4, tint: C.orange }); } for (let i = 0; i <= 12; i++) { const z = z0 + i * (z1 - z0) / 12; for (const x of [x0 - 1.6, x1 + 1.6]) b.beam('prop', [x > x0 ? x1 + .2 : x0 - .2, 613, z], [x, 625.2, z], .06, { k: 4, tint: C.orange }); } b.tint = [255, 255, 255];
    for (const [p, u] of [[[x0 - 1.7, 617, z1 + 1.7], [x1 - x0 + 3.4, 0, 0]], [[x1 + 1.7, 617, z1 + 1.7], [0, 0, -(z1 - z0 + 3.4)]], [[x0 - 1.7, 617, z0 - 1.7], [0, 0, z1 - z0 + 3.4]], [[x1 + 1.7, 617, z0 - 1.7], [-(x1 - x0 + 3.4), 0, 0]]]) b.panel('net', p, u, [0, 8.2, 0], [0, 0, 9, 3.4], { nu: 14, nv: 3, tint: [120, 150, 200], sag: (s, t) => Math.sin(s * 44) * .08 * Math.sin(t * 3) });
    for (let i = 0; i < 90; i++) { const e = i / 90 * 2 * (x1 - x0 + z1 - z0), W = x1 - x0, D = z1 - z0, p = e < W ? [x0 + e, z0] : e < W + D ? [x1, z0 + e - W] : e < 2 * W + D ? [x1 - (e - W - D), z1] : [x0, z1 - (e - 2 * W - D)]; b.beam('rust', [p[0], 624, p[1]], [p[0] + (r() - .5) * .3, 625.6 + r() * .6, p[1] + (r() - .5) * .3], .02, { k: 3, tint: [180, 130, 110] }); }
    { const W = Math.min(19, x1 - x0 - 1); b.panel('sign', [(x0 + x1) / 2 - W / 2, 604, z1 + .24], [W, 0, 0], [0, W / 4, 0], SIGN.logoOrange, {}); const L = Math.min(19, z1 - z0 - 1); b.panel('sign', [x0 - .24, 604, (z0 + z1) / 2 - L / 2], [0, 0, L], [0, L / 4, 0], SIGN.logoDark, {}); }
  }

  // ================================================================ bordas: guarda-corpo, telas, alvenaria e vidro
  const guard = (S, x0, z0, x1, z1, y, o = {}) => {
    b.f = F0; const L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.round(L / 2)), deck = (p, q) => b.hits(Math.min(p[0], q[0]) - .1, y + 1.2, Math.min(p[1], q[1]) - .1, Math.max(p[0], q[0]) + .1, y + 2.7, Math.max(p[1], q[1]) + .1).some((t) => t.ground), ux = (x1 - x0) / L, uz = (z1 - z0) / L;
    for (let i = 0; i < n; i++) {
      const p = [x0 + ux * L * i / n, z0 + uz * L * i / n], q = [x0 + ux * L * (i + 1) / n, z0 + uz * L * (i + 1) / n];
      if (!b.free(Math.min(p[0], q[0]) - .06, y, Math.min(p[1], q[1]) - .06, Math.max(p[0], q[0]) + .06, y + 1.2, Math.max(p[1], q[1]) + .06) || deck(p, q)) continue; // debaixo de um tablado baixo o guarda-corpo furaria as saias dele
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
      if (q.core && (S.lv > 0 || q.house || k === 0 && q.id === 'A')) { const [p0, r0, p1, r1] = q.core, A = e.ax === 'a'; if ([A ? r0 : p0, A ? r1 : p1].some((v) => Math.abs(v - e.c) < .55) && e.s > (A ? p0 : r0) - .6 && e.e < (A ? p1 : r1) + .6) continue; } // o vão do núcleo já é fechado pelas paredes dele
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
          if (clear && r() < (sunny ? .22 : .45) && !signs.some((g) => g.q === q && (g.d[0] ? e.ax === 'b' && Math.abs(g.face - e.c) < 1 : e.ax === 'a' && Math.abs(g.face - e.c) < 1) && y + 4 > g.top - 5.5 && y - .6 < g.top + g.W / 4 + .2 && s1 + .4 > g.m - g.W / 2 && s0 - .4 < g.m + g.W / 2)) { const d = .35 * e.out, w = s1 - s0, p = e.ax === 'a' ? [s0 - .3, y - .6, e.c + d] : [e.c + d, y - .6, s0 - .3], u = e.ax === 'a' ? [w + .6, 0, 0] : [0, 0, w + .6], ph = r() * 9; b.panel('net', p, u, [0, 4.6, 0], [0, 0, w / 2.4, 1.9], { nu: 8, nv: 4, tint: pick([[255, 255, 255], [255, 255, 255], [150, 190, 255]]), sag: (s, t) => .16 * Math.sin(s * 5 + ph) * Math.sin(t * 3.1) + .05 * Math.sin(s * 23 + ph) });
            const nt = (v, yy, o) => e.ax === 'a' ? [v, yy, e.c + o] : [e.c + o, yy, v]; for (const yy of [y - .6, y + 4]) b.beam('prop', nt(s0 - .35, yy, d), nt(s1 + .35, yy, d), .02, { k: 4, tint: C.galv }); for (const v of [s0 - .1, s1 + .1]) for (const yy of [y - .15, y + 3.85]) { b.beam('prop', nt(v, yy, -.05 * e.out), nt(v, yy, d), .018, { k: 4, tint: C.galv }); b.beam('prop', nt(v, yy, d), nt(v, yy > y ? y + 4 : y - .6, d), .014, { k: 4, tint: C.galv }); } }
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
  const under = (x, y, z, d = 60) => { for (let h = y - .3; h > y - d; h -= .5) if (b.occ(x, h, z)) { const S = slabs.find((q) => Math.abs(q.y - h) < .75 && q.y < y + .05 && q.has(x, z)); return S ? S.y : Math.min(y, Math.floor(h * 2 + 1e-6) / 2 + .5); } return y - d; };
  const mats = { concrete: 'floor', wood: 'plywood', metal: 'plate', carpet: 'carpet', dirt: 'dirt' };
  const rowsOf = (s0, s1, lats, dy, uv, step = .5) => { const rows = [], n = Math.max(1, Math.ceil((s1 - s0) / step - 1e-6)); for (let i = 0; i <= n; i++) { const s = Math.min(s1, s0 + (s1 - s0) * i / n), q = at(Math.min(s, track.length)); rows.push(lats.map((l) => { const g = at(s, typeof l === 'function' ? l(s) : l); return { p: [g.x, q.y + (typeof dy === 'function' ? dy(s, l) : dy), g.z], uv: uv(s, typeof l === 'function' ? l(s) : l, g) }; })); } return rows; };
  const low = () => branch ? -.008 : 0; // o tablado do desvio passa um fio abaixo do da prova enquanto os dois se sobrepõem
  const decks = () => sec.forEach((c) => {
    if (c.type === 'gap') return;
    b.group = c.block; const LIFT = .022 + low(), w = c.width || 4, hw = w / 2, s0 = c.s0 + EPS, s1 = c.s1 - EPS, prev = prevOf(c), next = nextOf(c); // sample() no fim exato de um trecho devolve o começo do próximo
    const lats = (h) => { const n = Math.max(2, Math.round(h)); return Array.from({ length: n + 1 }, (_, k) => -h + 2 * h * k / n); };
    if (c.type === 'stairs') { stairs(c, hw); return; }
    const mat = mats[c.surface || 'concrete'];
    if (!elevated(c)) {
      const uvF = (s, l, g) => [g.x / 5.2, -g.z / 5.2];
      if (!branch) b.strip('floor', rowsOf(s0, s1, lats(hw), .006, uvF, c.type === 'turn' ? .5 : 2));
      if (mat === 'dirt') { const pd = prev?.surface === 'dirt', nd = next?.surface === 'dirt' && next.stage === k, S0 = pd ? s0 : s0 - 1.6, S1 = nd ? s1 : s1 + 1.6, kk = (s) => Math.min(pd ? 1 : .15 + (s - S0) / 2.6, nd ? 1 : .15 + (S1 - s) / 2.6, 1), W = hw + .7; b.strip('dirt', rowsOf(S0, S1, [-1, -.45, 0, .45, 1].map((u) => (s) => u * W * kk(s)), .016, (s, l) => [(l / (W * kk(s)) + 1) / 2, s / 4])); }
      else if (mat === 'carpet') b.strip('carpet', rowsOf(s0, s1, [-1.3, -.5, .5, 1.3], (s, l) => .02 + low() + (branch || Math.abs(l) > 1 ? 0 : .004 * Math.sin(s * 9)), (s, l) => [l / 3, s / 3], .5));
      else if (mat !== 'floor') b.strip(mat, rowsOf(s0, s1, lats(hw), .03, (s, l) => [l / 2.44, s / 2.44], .5));
      if (c.type === 'turn' && Math.abs(c.angle) > 40 && !branch) berm(c, hw);
      return;
    }
    // ---- estrutura elevada: deck, faixas de borda, saias e pórticos
    const walk = c.surface === 'metal', slabbed = mat === 'floor', S = walk ? 1.2 : 2.44, dw = hw + .12, uv = (s, l) => walk ? [l / S, s / S] : slabbed ? [l / 5.2, s / 5.2] : [s / S, l / S], under1 = walk ? 'rust' : slabbed ? 'wall' : 'plywood', th = slabbed ? .3 : .22;
    b.strip(mat, rowsOf(s0, s1, lats(dw), LIFT, uv, c.type === 'straight' ? 1 : .5)); // um fio acima da laje: onde o tablado encosta nela as duas faces não brigam
    b.strip(under1, rowsOf(s0, s1, [-dw, dw], LIFT - th + .001, uv, 1), { flip: true });
    { const cap = (s) => { const e = rowsOf(s, s, [-dw, dw], LIFT, (q, l) => [l / S, 0], 1)[0]; return [e, e.map((q) => ({ p: [q.p[0], q.p[1] - th, q.p[2]], uv: [q.uv[0], .12] }))]; }; b.strip(under1, cap(s1)); b.strip(under1, cap(s0).reverse()); } // topos fechados: a caixa do tablado não fica oca
    for (const sd of [-1, 1]) {
      const l = dw * sd; const e = rowsOf(s0, s1, [l, l], LIFT, (s) => [s / 2, 0], 1); e.forEach((row) => { row[1] = { p: [row[1].p[0], row[1].p[1] - th, row[1].p[2]], uv: [row[1].uv[0], .12] }; }); b.strip(under1, sd > 0 ? e : e.map((q) => [q[1], q[0]]));
      if (!walk) b.strip('paint', rowsOf(s0, s1, sd < 0 ? [-hw, -hw + .14] : [hw - .14, hw], LIFT + .006, (s, q) => [q, s], .5), { tint: c.type === 'ramp' ? [226, 92, 26] : [214, 210, 200] });
      else if (w < 2.2) b.strip('paint', rowsOf(s0, s1, sd < 0 ? [-hw, -hw + .1] : [hw - .1, hw], LIFT + .006, (s, q) => [q, s], .5), { tint: [230, 176, 24] });
    }
    if (c.type === 'ramp' || c.type === 'landing') { // tarja do lábio / da recepção
      const e = c.type === 'ramp' ? [s1 - .35, s1] : [s0, s0 + .35]; b.strip('paint', rowsOf(...e, [-hw + .14, 0, hw - .14], LIFT + .006, (s, q) => [q, s], .2), { tint: c.type === 'ramp' ? [226, 40, 26] : [226, 92, 26] });
      if (c.type === 'ramp' && c.tag !== 'isca') for (const l of [-hw * .5, hw * .5]) decal(s0 + c.length * .45, l, 1.1, SIGN.up, 0, LIFT + .01);
    }
    c.skirt = (c.type === 'ramp' || c.type === 'landing') && !c.tag.startsWith('vala') && c.tag !== 'isca'; c.arms = null; if (c.type === 'turn' && Math.abs(c.angle) >= 360) helix(c, dw); else legs(c, dw, walk);
    if (c.skirt) skirts(c, dw); // laterais altas viram painel com a marca
    if (c.walls) rails(c, dw);
    if (c.type === 'straight' && c.drop >= 8) for (let s = c.s0 + 6; s < c.s1 - 3; s += 11) decal(s, 0, 1.5, SIGN.up, 0, LIFT + .012);
  });
  for (const q of mineRoutes) { go(q); decks(); } go(mineRoutes[0]);

  // apoios: pés tubulares até a laje; torres quando é alto; sobre o vazio, treliça e mão-francesa até a fachada
  function legs(c, dw, walk) {
    b.detail = true; const col = C.galv, mid = (c.s0 + c.s1) / 2, hMax = Math.max(...[.02, .25, .5, .75, .98].map((t) => { const q = at(c.s0 + c.length * t); return q.y - under(q.x, q.y - .3, q.z); }));
    if (hMax > 24) { b.detail = false; voidDeck(c, dw, walk); return; }
    const tall = hMax > 8, n = Math.max(1, Math.round(c.length / (tall ? 5 : 2.4))), lift = tall ? 4 : 2, rad = tall ? .06 : .028; let prev = null;
    for (let i = 0; i <= n; i++) {
      const s = Math.min(c.s1 - .06, c.s0 + .06 + (c.length - .12) * i / n), q = onTrack(s), y = q.y - .1, base = under(q.x, q.y - .2, q.z), H = y - base; if (H < .22) { prev = null; continue; }
      const sup = [-dw + .08, dw - .08].map((l) => { const g = at(s, l); return Math.max(base, under(g.x, q.y - .2, g.z)); });
      b.beam('prop', [-dw, y - .05, 0], [dw, y - .05, 0], 0, { rect: tall ? [.14, .18] : [.08, .1], tint: tall ? col : C.wood });
      let feet = 0; [-dw + .08, dw - .08].forEach((l, e) => { if (b.free(l - .04, sup[e], -.04, l + .04, y - .12, .04)) feet++, b.beam('prop', [l, sup[e], 0], [l, y, 0], rad, { k: tall ? 4 : 5, tint: col }); });
      if (feet === 2) for (let h = 1.8; h < H; h += lift) if (b.free(-dw, base + h - .05, -.05, dw, base + h + .05, .05)) b.beam('prop', [-dw, base + h, 0], [dw, base + h, 0], rad * .75, { k: 4, tint: col });
      if (feet === 2) for (let h = 0; h < H - .9; h += lift * (tall ? 1 : 9)) { const t = Math.min(y, base + h + lift); if (b.free(-dw, base + h, -.05, dw, t, .05)) { const f = (h / lift) % 2 ? -1 : 1; b.beam('prop', [(-dw + .08) * f, base + h + .1, 0], [(dw - .08) * f, t, 0], rad * .7, { k: 4, tint: col }); } }
      if (prev && H > .8) for (const l of [-dw + .08, dw - .08]) { const g0 = at(prev.s, l), g1 = at(s, l); b.f = F0; for (let h = 0; h < Math.min(H, prev.H) - .5; h += lift) { const a = [g0.x, base + h + .1, g0.z], e = [g1.x, Math.min(y - .3, base + h + lift), g1.z]; if (Math.abs(base - prev.base) < .1 && lineFree(a, e)) b.beam('prop', a, e, rad * .7, { k: 4, tint: col }); } }
      prev = { s, H, base };
    }
    b.detail = false;
  }
  function voidDeck(c, dw, walk) {
    let held = false; const tint = pick([C.yellow, [196, 60, 36], C.galv]), n = Math.max(1, Math.round(c.length / 7)), hgt = c.length > 12 ? 1.5 : .9, along = c.type === 'straight' && !c.drop ? 1 : Math.max(1, Math.round(c.length / 3)); // treliça em lances curtos: a corda de um arco côncavo passaria por cima do tablado
    for (let i = 0; i < along; i++) { const p = at(c.s0 + EPS + c.length * i / along), q = at(Math.min(c.s1 - EPS, c.s0 + c.length * (i + 1) / along)), hh = c.type === 'ramp' ? .3 : hgt; truss([p.x, p.y - .36, p.z], [q.x, q.y - .36, q.z], dw * 1.7, hh, tint, { step: 1.8 }); }
    b.detail = true;
    for (let i = 0; i <= n; i++) {
      const a0 = c.type === 'landing' ? .45 : .1, s = c.s0 + a0 + (c.length - a0 - .1) * i / n, q = onTrack(s), y = q.y - .245 + low() - (branch ? .01 : 0) - .03 * (nbar++ * .618 % 1), ow = c.skirt ? -.01 : .1; if (!bars.some((p) => Math.abs(p.y - q.y) < .15 && Math.hypot(p.x - q.x, p.z - q.z) < (Math.abs(p.h - q.h) < 2 ? .16 : .6))) { bars.push(q); b.beam('rust', [-dw - ow, y, 0], [dw + ow, y, 0], 0, { rect: [.14, .1] }); }
      if (i % 2 && n > 2) continue; let best = null; // mão-francesa até o corpo do prédio mais perto
      for (const sd of [1, -1]) for (let d = 2.5; d <= 34; d += .5) { const x = b.f.x(sd * d, 0), z = b.f.z(sd * d, 0); if ((!best || d < best.d) && solidAt(x, y - 6, z) && solidAt(x, y - 1, z)) { best = { d, sd }; break; } }
      if (!best || best.d > 34) continue; const { d, sd } = best, e = .003 * (2 + narm++ % 13), A = [sd * dw, y - .1 - e, 0], W0 = [sd * (d + .28), y - .1 - e, 0], W1 = [sd * d, y - 1.5 - Math.min(9, d * .6), 0], w = (p) => [b.f.x(p[0], p[2]), p[1], b.f.z(p[0], p[2])], f = b.f, ok = lineFree(w(A), w(W0)) && lineFree(w(A), w(W1)); b.f = f; if (!ok) continue; c.arms ||= []; { const P = w(W1), Q = w(A); if (braces.some(([p, q]) => Math.hypot(p[0] - P[0], p[2] - P[2]) < .7 && Math.abs(p[1] - P[1]) < 1 && Math.hypot(q[0] - Q[0], q[2] - Q[2]) < 3)) continue; braces.push([P, Q]); }
      c.arms.push([s, sd]); held = true; b.beam('rust', A, W0, 0, { rect: [.24, .3] }); b.beam('rust', [sd * dw * .4, y - .15 - e, 0], W1, 0, { rect: [.21 + e / 2, .24 - e] }); if (d > 9) b.beam('rust', [sd * d * .5, y - .1, 0], [sd * d, y - 1 - Math.min(5, d * .3), 0], 0, { rect: [.14, .16] }); b.box('prop', sd * d - .3, y - .5, -.3, sd * d + .3, y + .22, .3, { small: true, tint: C.dark });
    }
    b.detail = false; if (held) return;
    // sem prédio ao lado: torre de treliça até a cobertura que estiver embaixo; pontas curtas ficam presas por baixo da laje vizinha
    for (const t of [.5, .35, .65, .2, .8, .08, .92]) { const p = at(c.s0 + c.length * t), g = Math.max(0, ...b.solids.filter((q) => [-1, 1].every((e) => p.x + e > q.x0 && p.x + e < q.x1 && p.z + e > q.z0 && p.z + e < q.z1) && q.y1 < p.y - 3).map((q) => q.y1)); if (p.y - g > 45) continue; b.f = F0; if (!b.free(p.x - 1.1, g, p.z - 1.1, p.x + 1.1, p.y - .5, p.z + 1.1, .2)) continue; mast(p.x, p.z, g, p.y - .42, tint); return; }
    for (const [s, u] of [[c.s0 + .05, -1], [c.s1 - .05, 1]]) { const q = onTrack(s), y = q.y; if (![.3, .6, .9].some((d) => slabAt(b.f.x(0, -u * d), b.f.z(0, -u * d), y))) continue; for (const x of [-dw * .55, dw * .55]) if (b.free(x - .08, y - .46, -1.8, x + .08, y - .3, 1.8)) b.beam('rust', [x, y - .375, -1.8], [x, y - .375, 1.8], 0, { rect: [.14, .14] }); }
  }
  function solidAt(x, y, z) { if (b.occ(x, y, z)) return true; return b.solids.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1 && y > q.y0 && y < q.y1); }
  function helix(c, dw) { // rampa em caracol: pilar no eixo, consoles e guarda-corpo de concreto
    const sg = Math.sign(c.angle), R = c.radius, q0 = at(c.s0 + EPS), ctr = at(c.s0 + EPS, sg * R), n = Math.round(c.length / 3.2); b.f = F0; const y0 = under(ctr.x, c.y1 + .5, ctr.z, 12); if (b.free(ctr.x - 1.2, y0, ctr.z - 1.2, ctr.x + 1.2, c.y0 + 2.5, ctr.z + 1.2)) { b.beam('wall', [ctr.x, y0, ctr.z], [ctr.x, c.y0 + 2.6, ctr.z], 1.1, { k: 16 }); c.post = [y0, c.y0 + 2.6, ctr.x, ctr.z]; }
    b.detail = true; for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n, g = at(s, sg * dw), y = at(s).y - .32, a = [g.x, y - .1, g.z], e = [ctr.x + (g.x - ctr.x) * .12, y - .9, ctr.z + (g.z - ctr.z) * .12]; b.f = F0; if (lineFree(a, e)) b.beam('wall', a, e, 0, { rect: [.3, .4] }); }
    b.detail = false;
  }
  function lineFree(p, q, rad = .03) { const o = b.f; b.f = F0; const L = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]), n = Math.ceil(L / .4); let ok = true; for (let i = 0; i <= n && ok; i++) { const t = i / n, x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t, z = p[2] + (q[2] - p[2]) * t; ok = b.free(x - rad, y - rad, z - rad, x + rad, y + rad, z + rad); } b.f = o; return ok; }
  function skirts(c, dw) {
    // pano liso acompanhando o tablado, com a marca inteira onde ela cabe; abre nos braços que vão até o prédio e para em cima da laje
    const lo = c.type === 'ramp' ? c.y0 : c.y1, big = c.type === 'landing' && c.length > 11, H = big ? 1.15 : .75, N = Math.ceil(c.length / .25), sAt = (i) => Math.min(c.s1 - EPS, c.s0 + EPS + c.length * i / N);
    for (const sd of [-1, 1]) {
      const pt = Array.from({ length: N + 1 }, (_, i) => { const s = sAt(i), g = at(s, sd * (dw + .02)), y = g.y - .2; let d = Math.min(H, y - lo); for (const S of slabs) if (S.y < y && S.y > y - H && S.has(g.x, g.z)) d = Math.min(d, y - S.y - .01); if ((c.arms || []).some(([e, w]) => w === sd && Math.abs(e - s) < .3)) d = 0; return { s, x: g.x, z: g.z, y, d }; }), D0 = pt.map((q) => q.d); pt.forEach((q, i) => { q.d = Math.min(q.d, D0[i - 2] ?? 9, D0[i - 1] ?? 9, D0[i + 1] ?? 9, D0[i + 2] ?? 9); });
      const face = (L, mat, o) => b.strip(mat, sd > 0 ? L : L.map((q) => [q[1], q[0]]), o), tint = big ? [205, 80, 18] : [26, 28, 31];
      for (let i = 0; i <= N;) {
        if (pt[i].d < .08) { i++; continue; } let e = i; while (e < N && pt[e + 1].d >= .08) e++; const run = pt.slice(i, e + 1); i = e + 1; if (run.length < 2) continue;
        const cloth = run.map((q) => [{ p: [q.x, q.y, q.z], uv: [q.s / 2, 0] }, { p: [q.x, q.y - q.d, q.z], uv: [q.s / 2, q.d / 2] }]); face(cloth, 'vinyl', { tint }); face(cloth.map((q) => [q[1], q[0]]), 'vinyl', { tint });
        const [u0, v0, u1, v1] = big ? SIGN.logoRowO : SIGN.logoRow, du = (u1 - u0) / 5, AR = 410 / 128, best = (h) => { const n = Math.max(1, Math.round(h * AR / .25)), o = []; for (let j = 0; j + n < run.length;) { const W = run.slice(j, j + n + 1); if (Math.min(...W.map((q) => q.d)) < h) { j++; continue; } o.push(W); j += n + 1; } return o; };
        let h = H, L = []; for (; h >= .34 && !L.length; h -= .08) L = best(h); h += .08; const out = sd * .008;
        for (const W of L) { const n = W.length - 1; face(W.map((q, j) => { const g = at(q.s, sd * (dw + .02) + out), U = u0 + du * (sd > 0 ? j / n : 1 - j / n); return [{ p: [g.x, q.y, g.z], uv: [U, v1] }, { p: [g.x, q.y - h, g.z], uv: [U, v0] }]; }), 'sign'); }
      }
    }
    if (c.type === 'landing') { // frente acolchoada da recepção
      const q = onTrack(c.s0 + .02), base = under(q.x, q.y - .3, q.z), h = Math.min(1.6, Math.max(.4, c.y0 - c.y1 - .1)); b.box('vinyl', -dw + .012, q.y - .12 - h, .0, dw - .012, q.y - .12, .3, { small: true, tint: [196, 60, 26] }); b.panel('sign', [-Math.min(dw * .9, h * 2), q.y - .12 - h * .94, .31], [Math.min(dw * 1.8, h * 4), 0, 0], [0, h * .88, 0], SIGN.logoDark);
      const deep = Math.min(26, q.y - .2 - h - base); if (deep > 3) { const b0 = q.y - .2 - h - deep; b.panel('net', [-dw, b0 + .2, .125], [dw * 2, 0, 0], [0, deep, 0], [0, 0, dw * 2 / 2.4, deep / 2.4], { nu: 6, nv: 4, tint: [120, 130, 140], sag: (s, t) => .08 * Math.sin(s * 19) * Math.sin(t * 3.14) }); const W = dw * 1.9; const sy = b0 + deep * .55 - W / 8; b.panel('sign', [-W / 2, sy, .27], [W, 0, 0], [0, W / 4, 0], SIGN.logoOrange, { nu: 4 }); b.detail = true; for (const x of [-W * .47, 0, W * .47]) b.beam('prop', [x, sy, .25], [x, q.y - .1 - h, .25], .014, { k: 4, tint: C.galv }); for (const yy of [sy, sy + W / 4]) b.beam('prop', [-W / 2, yy, .25], [W / 2, yy, .25], .02, { k: 4, tint: C.galv }); b.detail = false; }
    }
  }
  function rails(c, dw) { // passarela: guarda-corpo tubular dos dois lados + tela
    const hx = Math.abs(c.angle || 0) >= 360; b.detail = true; const n = Math.max(1, Math.round(c.length / (hx ? 1.4 : 2))), pts = [-1, 1].map((sd) => Array.from({ length: n + 1 }, (_, i) => { const g = at(Math.min(c.s1 - EPS, c.s0 + EPS + c.length * i / n), sd * (Math.max(dw, i === n ? track.raw(Math.min(track.length, c.s1 + .3)).width / 2 : 0, i ? 0 : track.raw(Math.max(0, c.s0 - .3)).width / 2) + (hx ? .3 : .34))); return [g.x, g.y, g.z]; })); b.f = F0;
    for (const P0 of pts) for (let i = 0; i <= n; i++) {
      const p = P0[i]; b.beam('prop', [p[0], p[1] - .3, p[2]], [p[0], p[1] + 1.15, p[2]], .025, { k: hx ? 3 : 5, tint: C.yellow }); if (i === n) continue; const q = P0[i + 1];
      if (hx) { b.beam('wall', [p[0], p[1] + .14, p[2]], [q[0], q[1] + .14, q[2]], 0, { rect: [.16, .8] }); b.beam('prop', [p[0], p[1] + 1.1, p[2]], [q[0], q[1] + 1.1, q[2]], .021, { k: 4, tint: C.yellow }); continue; }
      for (const h of [.6, 1.13]) b.beam('prop', [p[0], p[1] + h, p[2]], [q[0], q[1] + h, q[2]], .021, { k: 4, tint: C.yellow }); b.panel('net', [p[0], p[1] - .1, p[2]], [q[0] - p[0], q[1] - p[1], q[2] - p[2]], [0, 1.2, 0], [i * .8, 0, i * .8 + .8, .5], { nu: 2, nv: 1 });
    }
    if (!hx) for (let i = 0; i <= n; i++) { const q = onTrack(Math.min(c.s1 - .06, c.s0 + .06 + (c.length - .12) * i / n)); b.beam('rust', [-dw - .36, q.y - .165, 0], [dw + .36, q.y - .165, 0], 0, { rect: [.1, .13] }); }
    b.detail = false; b.f = F0;
    if (!hx) for (const sd of [-1, 1]) { const e = rowsOf(c.s0 + EPS, c.s1 - EPS, [sd * dw * .8, sd * dw * .8], 0, (s) => [s / 2.2, 0], 1); e.forEach((row) => { const p = row[0].p; row[0] = { p: [p[0], p[1] - .08 + low(), p[2]], uv: [row[0].uv[0], 0] }; row[1] = { p: [p[0], p[1] - .5, p[2]], uv: [row[0].uv[0], .2] }; }); b.strip('rust', e); b.strip('rust', e.map((q) => [q[1], q[0]])); }
  }
  function stairs(c, hw) {
    const n = Math.max(1, Math.round(c.length / .8)), d = c.length / n, h = c.drop / n, q0 = at(c.s0 + EPS), W = hw + .3; place(b, q0.x, q0.z, q0.h);
    for (let i = 0; i < n; i++) { // avança em -b; o piso desce no fim de cada passo
      const y = c.y0 - h * i + .004, f = i ? .009 - d * i : -.004, e = .009 - d * (i + 1); b.box('floor', -W + .006, y - h - .02, e, W - .006, y, f, { faces: i ? 'tlrfk' : 'tlrf', solid: false, tess: 1.4, off: [0, i * .3] });
      b.box('paint', -hw, y, e, hw, y + .004, e + .07, { faces: 't', small: true, tint: [206, 168, 40] });
      b.fill(-W, y - .5, e, W, y, f);
    }
    b.beam('wall', [0, c.y0 - .35, 0], [0, c.y1 - .25, -c.length], 0, { rect: [W * 2 - .03, .24] });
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
  // pintura no piso: acompanha o tablado trecho a trecho e muda de lugar se já houver outra pintura ou uma parede em cima
  function skin(s) { const c = all[track.raw(s).section]; if (c.type === 'gap' || c.type === 'stairs' || c.ghost) return null; if (elevated(c)) return .022 + low(); return { wood: .03, metal: .03, carpet: .029, dirt: .017 }[c.surface] ?? .007; }
  function decal(s0, lat, size, uv, turn = 0, dy = 0, asp = 1) {
    const h = size / asp / 2, flip = turn === 180; for (const o of [0, -.5, .5, -1, 1, -1.5, -2, -2.5]) {
      const s = s0 + o; if (s - h < .05 || s + h > track.length - .05) continue; const n = Math.max(2, Math.ceil(h * 2 / .3)), L = Array.from({ length: n + 1 }, (_, i) => s - h + 2 * h * i / n), Z = L.map(skin); if (Z.includes(null)) continue; const g = onTrack(s, lat), box = [-size / 2, -h, size / 2, h];
      if (b.decals.some((q) => Math.abs(q.y - g.y) < 1 && Math.hypot(q.x - g.x, q.z - g.z) < q.r + Math.min(size / 2, h) * 1.3) || !b.room(box[0], g.y + .1 + Math.abs(h * (track.raw(s).slope || 0)), box[1], box[2], g.y + .5, box[3])) continue;
      b.decals.push({ x: g.x, y: g.y, z: g.z, r: Math.min(size / 2, h) * 1.3 }); const lift = Math.max(...Z) + .01, [u0, v0, u1, v1] = uv;
      b.strip('sign', L.map((e, i) => [-1, -.33, .33, 1].map((k) => { const p = at(e, lat + k * size / 2), t = i / n, a = (k + 1) / 2, S = flip ? 1 - a : a, T = flip ? 1 - t : t; return { p: [p.x, p.y + lift, p.z], uv: [u0 + (u1 - u0) * S, v0 + (v1 - v0) * T] }; }))); return true;
    } return false;
  }

  // ================================================================ treliças e guindastes
  function truss(p, q, w, hgt, tint, { step = 1.6, tri = false, dn = true } = {}) {
    const L = Math.hypot(q[0] - p[0], q[2] - p[2]), H = Math.atan2(q[0] - p[0], -(q[2] - p[2])) * 180 / Math.PI; place(b, p[0], p[2], H); const n = Math.max(1, Math.round(L / step)), o = .003 * (ntr++ % 11), y = (t) => p[1] - o + (q[1] - p[1]) * t, s = dn ? -1 : 1;
    const ch = tri ? [[-w / 2, 0], [w / 2, 0], [0, s * hgt]] : [[-w / 2, 0], [w / 2, 0], [-w / 2, s * hgt], [w / 2, s * hgt]];
    for (const [x, h] of ch) for (let i = 0; i < n; i += 6) { const e = Math.min(n, i + 6); b.beam('prop', [x, y(i / n) + h, -L * i / n], [x, y(e / n) + h, -L * e / n], 0, { rect: [.11, .11], tint }); }
    for (let i = 0; i < n; i++) { const z0 = -L * i / n, z1 = -L * (i + 1) / n, z = i % 2 ? [z0, z1] : [z1, z0]; if (tri) for (const x of [-w / 2, w / 2]) { b.beam('prop', [x, y(i / n), z0], [0, y((i + .5) / n) + s * hgt, (z0 + z1) / 2], .035, { k: 4, tint }); b.beam('prop', [0, y((i + .5) / n) + s * hgt, (z0 + z1) / 2], [x, y((i + 1) / n), z1], .035, { k: 4, tint }); } else for (const x of [-w / 2, w / 2]) b.beam('prop', [x, y((i % 2 ? i : i + 1) / n), z[0]], [x, y((i % 2 ? i + 1 : i) / n) + s * hgt, z[1]], .035, { k: 4, tint }); b.beam('prop', [-w / 2, y((i % 2 ? i : i + 1) / n), z[0]], [w / 2, y((i % 2 ? i + 1 : i) / n), z[1]], .03, { k: 4, tint }); }
  }
  function mast(x, z, y0, y1, tint, w = 1.9) { place(b, x, z, 0); for (const u of [-w / 2, w / 2]) for (const v of [-w / 2, w / 2]) for (let y = y0; y < y1; y += 12) b.beam('prop', [u, y, v], [u, Math.min(y1, y + 12), v], 0, { rect: [.16, .16], tint }); let i = 0; for (let y = y0; y + 1.9 <= y1; y += 1.9, i++) for (const s of [-1, 1]) { const z0 = i % 2 ? 1 : -1; b.beam('prop', [s * w / 2, y, z0 * w / 2], [s * w / 2, y + 1.9, -z0 * w / 2], .04, { k: 4, tint }); b.beam('prop', [z0 * w / 2, y, s * w / 2], [-z0 * w / 2, y + 1.9, s * w / 2], .04, { k: 4, tint }); b.beam('prop', [-w / 2, y, s * w / 2], [w / 2, y, s * w / 2], .035, { k: 4, tint }); b.beam('prop', [s * w / 2, y, -w / 2], [s * w / 2, y, w / 2], .035, { k: 4, tint }); } }
  function ties(x, z, y0, tint) { // grua por fora da torre: gravatas presas na borda das lajes
    const q = bld.T?.rect; if (!q) return; b.f = F0; const X = x < q[0] ? q[0] : q[2], sg = Math.sign(X - x); for (let y = 599.85; y > y0; y -= 12) for (const e of [-1, 1]) { b.beam('prop', [x + sg * .95, y, z + e * .95], [X - sg * .04, y, z + e * 2.3], 0, { rect: [.14, .14], tint }); b.box('prop', Math.min(X, X - sg * .08), y - .13, z + e * 2.3 - .2, Math.max(X, X - sg * .08), y + .13, z + e * 2.3 + .2, { small: true, tint: C.dark }); }
  }
  const mastTop = (y, tint) => { for (const u of [-.8, .8]) for (const v of [-.8, .8]) b.beam('prop', [u, y, v], [0, y + 7.5, 0], .06, { k: 4, tint }); };
  function crane(x, z, y0, y1, dirDeg, jib, tint = C.yellow, load = 0) {
    mast(x, z, y0, y1, tint); if (!slabAt(x, z, y0)) ties(x, z, y0, tint); const h = dirDeg * Math.PI / 180, d = [Math.sin(h), -Math.cos(h)], e = (l, y) => [x + d[0] * l, y, z + d[1] * l];
    truss(e(1, y1 + 1.2), e(jib, y1 + 1.2), 1.5, 1.5, tint, { tri: true, dn: false, step: 2.2 }); truss(e(-1, y1 + 1.2), e(-15, y1 + 1.2), 1.5, .9, tint, { dn: false, step: 2 });
    place(b, x, z, dirDeg); b.box('prop', -1.2, y1, -1.2, 1.2, y1 + 1.2, 1.2, { small: true, tint }); mastTop(y1 + 1.2, tint);
    b.box('prop', 1.2, y1 - .3, -2.4, 2.6, y1 + 1.9, -.5, { small: true, tint: C.white }); b.panel('glass', [1.25, y1 + .5, -2.42], [1.3, 0, 0], [0, 1.2, 0], [0, 0, 1, 1], { tint: [60, 90, 110] });
    for (let i = 0; i < 4; i++) b.box('wall', -.8, y1 - 1.3, 11 + i * .9, .8, y1 + 1.1, 11.75 + i * .9, { small: true });
    b.beam('prop', [0, y1 + 8.6, 0], [0, y1 + 2.7, -jib * .62], .03, { k: 3, tint: C.dark }); b.beam('prop', [0, y1 + 8.6, 0], [0, y1 + 2.1, 14], .03, { k: 3, tint: C.dark });
    if (load) return; const hk = jib * (.45 + r() * .4), drop = 9 + r() * 8, H = e(hk, 0); b.f = F0; if (!b.free(H[0] - 1, y1 - drop - 2, H[2] - 1, H[0] + 1, y1, H[2] + 1, 1)) return; place(b, x, z, dirDeg);
    for (const u of [-.25, .25]) b.beam('prop', [u, y1 + 1.1, -hk], [u * .4, y1 - drop, -hk], .018, { k: 3, tint: C.dark }); b.box('prop', -.8, y1 + 1.02, -hk - .5, .8, y1 + 1.15, -hk + .5, { small: true, tint: C.dark }); b.box('prop', -.35, y1 - drop - .7, -hk - .2, .35, y1 - drop, -hk + .2, { small: true, tint: C.yellow });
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

  const used = []; let main = null;
  for (const q of mineRoutes) { go(q); const ctx = { b, k, track, sec, all, at, onTrack, slabs, bld, mine, r, pick, decal, lineFree, under, slabAt, solidAt, prevOf, nextOf, branch, used }; main ??= ctx; obstacles(ctx); if (branch) forkSigns(ctx, plan.track); }
  for (const q of mineRoutes) { go(q); gates({ ...main, track, sec, all, branch }); }
  const rest = mineRoutes.map((q) => { go(q); return { ...main, track, sec, all, branch, signs }; }); // primeiro as paredes de todos os caminhos, depois o que se encosta nelas
  mineRoutes.forEach((q, i) => { go(q); interiors(rest[i]); }); mineRoutes.forEach((q, i) => { go(q); if (branch) fallen(rest[i]); dressing(rest[i]); });
  go(mineRoutes[0]); if (bld.G) plaza(main);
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
  b.obst = 1; const face = (w, h, z, y) => { const g = Math.sign(z); b.panel('sign', [-w / 2 * g, y, z], [w * g, 0, 0], [0, h, 0], [SIGN.stripes[0], SIGN.stripes[1], SIGN.stripes[2], SIGN.stripes[1] + (SIGN.stripes[3] - SIGN.stripes[1]) * Math.min(1, h / w)]); };
  for (const o of track.obstacles) {
    if (o.stage !== k || o.kind === 'swing' || o.shared) continue; const c = all.find((q) => o.s >= q.s0 && o.s < q.s1), q = onTrack(o.s, o.full ? 0 : o.lat, o.turn), y = q.y + .01, K = OBST[o.kind]; b.group = c.block;
    if (o.kind === 'blocks') P.blocks(b, y, 1.2, false); else if (o.kind === 'bags') P.bags(b, y); else if (o.kind === 'reel') { P.reel(b, y); } else if (o.kind === 'gen') P.gen(b, y); else if (o.kind === 'crate') P.crate(b, y);
    else if (o.kind === 'drums') { const f = b.f; for (const x of [-.33, .33]) { place(b, f.x(x, 0), f.z(x, 0), q.h); P.drum(b, y, C.orange); for (const h of [.16, .44, .72]) b.beam('prop', [0, y + h - .05, 0], [0, y + h + .05, 0], .306, { k: 12, tint: C.white }); } b.f = f; }
    else if (o.kind === 'jersey') { for (const s of [-1, 1]) { const x0 = s < 0 ? -.79 : .01, x1 = x0 + .78, t = s < 0 ? C.orange : C.white; b.box('prop', x0, y, -.2, x1, y + .28, .2, { small: true, tint: t }); b.box('prop', x0, y + .28, -.1, x1, y + .85, .1, { small: true, tint: t }); } }
    else if (o.kind === 'lumber') P.lumber(b, y, 1.1, .6);
    else if (o.kind === 'column') { b.box('wall', -.35, y, -.35, .35, y + 3.68, .35, { faces: 'lrfk', tess: 1.2 }); face(.72, .72, .362, y + .5); face(.72, .72, -.362, y + .5); for (const s of [-1, 1]) b.panel('sign', [s * .362, y + .5, .36 * s], [0, 0, -.72 * s], [0, .72, 0], SIGN.stripes); }
    else if (o.kind === 'post') P.escora(b, y, 3.68); else if (o.kind === 'muro' || o.kind === 'tapume') deadEnd(o, c, y);
    else if (o.kind === 'log') { const W = (c.width || 4) / 2 + (c.walls ? .42 : .7), f = [200, 62, 30]; b.beam('prop', [-W, y + .115, 0], [W, y + .115, 0], 0, { rect: [.02, .2], tint: f }); for (const h of [.012, .222]) b.beam('prop', [-W, y + h, 0], [W, y + h, 0], 0, { rect: [.22, .024], tint: f }); for (let x = -W + .15; x < W - .2; x += .62) face2(x, y); }
    if (o.kind === 'blocks' || o.kind === 'gen' || o.kind === 'reel') face(o.kind === 'reel' ? .7 : .9, .24, { blocks: .512, gen: 1.012, reel: .515 }[o.kind], y + (o.kind === 'reel' ? .38 : .5));
    b.obst = 0; // aviso pintado antes: seta para o lado livre, ou "suba" antes da viga
    if (o.kind === 'muro' || o.kind === 'tapume') { b.obst = 1; continue; }
    if (o.full) { decal(Math.max(c.s0 + 1, o.s - 5.5), 0, 1.7, SIGN.up, 0, .036); decal(Math.max(c.s0 + .6, o.s - 9), 0, 1.7, SIGN.up, 0, .036); } else if (o.kind !== 'post') decal(Math.max(c.s0 + .9, o.s - 5.2), o.lat * .35, 1.35, SIGN.arrow, o.lat > 0 ? 180 : 0, .036);
    b.obst = 1;
  }
  function deadEnd(o, c, y) { // parede de bloco por rebocar ou tapume de compensado, de lado a lado; zebrado na altura dos olhos
    const W = (c.width || 4) / 2 + .5, H = OBST[o.kind].h - .05; if (o.kind === 'muro') { b.box('block', -W, y, -.1, W, y + H, .1, { tess: 1.2 }); b.box('wall', -W, y, .1, W, y + .12, .14, { small: true }); }
    else { for (let x = -W; x < W - .05; x += 1.22) b.box('plywood', x + .005, y + .03, -.02, Math.min(W, x + 1.215), y + H, .02, { small: true, off: [r() * 2, r() * 2] }); for (const h of [.5, 1.9]) b.beam('prop', [-W, y + h, -.05], [W, y + h, -.05], 0, { rect: [.06, .09], tint: C.wood }); b.fill(-W, y, -.1, W, y + H, .1); }
    const zz = o.kind === 'muro' ? .104 : .024; b.panel('sign', [-1.1, y + 1.05, zz], [2.2, 0, 0], [0, .22, 0], [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[0] + .1, SIGN.tapeRow[3]]); b.panel('sign', [-.36, y + 1.45, zz], [.72, 0, 0], [0, .72, 0], SIGN.x);
  }
  function face2(x, y) { b.panel('sign', [x, y + .03, .116], [.31, 0, 0], [0, .17, 0], [SIGN.stripes[0], SIGN.stripes[1], SIGN.stripes[2], SIGN.stripes[1] + .06]); }
  for (const o of track.obstacles) if (o.stage === k && o.kind === 'swing') { b.obst = 0; b.group = 'crane'; for (const d of [-9, -5.5]) decal(o.s + d, 0, 1.5, SIGN.x, 0, .03); }
  b.obst = 0;
}

// piso (y) sob um trecho interno
// Bifurcação: no nariz entre os dois pisos, tambores e a placa de curva da prova; dentro do desvio, X no chão e fita arrancada.
// É o que diferencia o caminho certo do errado para quem está atento.
function forkSigns({ b, track, at, onTrack, r, sec, slabAt, branch: B, decal, used }, main) {
  const c = main.sections[B.section], hwM = (c.width || 4) / 2, p = {}, q = {}; b.group = c.block; b.f = new Frame(); b.detail = true;
  { let a = null, z = null; for (let s = Math.max(1, B.openM - 1); s < B.openM + 6; s += .1) { // fita no bico, até o primeiro tambor
    main.raw(B.at + s, p); track.project(p.x, p.z, s, q); const w = track.raw(q.s, {}).width / 2, gap = Math.abs(q.lat) - hwM - w; if (gap < .72) continue; if (gap > 1.35) break; const l = B.side * (hwM + gap / 2), e = [p.x + Math.cos(p.heading) * l, p.y, p.z + Math.sin(p.heading) * l]; if (!slabAt(e[0], e[2], p.y)) break; a ??= e; z = e; }
    if (a && z !== a) { b.f = F0; b.beam('prop', a, [a[0], a[1] + 1.05, a[2]], .02, { k: 5, tint: C.orange }); for (const h of [.42, .86]) b.panel('sign', [a[0], a[1] + h, a[2]], [z[0] - a[0], 0, z[2] - a[2]], [0, .075, 0], [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[0] + .2, SIGN.tapeRow[3]], { nu: 1 }); } }
  let n = 0; for (let s = Math.max(1, B.openM - 1); s < B.openM + 9 && n < 3; s += .2) { // procura, no eixo da sobra, onde cabe cada peça
    main.raw(B.at + s, p); track.project(p.x, p.z, s, q); const sg = B.side, w = track.raw(q.s, {}).width / 2, gap = Math.abs(q.lat) - hwM - w; if (gap < 1.22 + n * .45) continue;
    const l = sg * (hwM + gap / 2), x = p.x + Math.cos(p.heading) * l, z = p.z + Math.sin(p.heading) * l, y = p.y; const h = track.raw(q.s, {}).heading; place(b, x, z, (h + p.heading) / 2 * 57.29578);
    if (!slabAt(x, z, y) || !b.free(-(n < 2 ? .28 : .56), y + .02, -.28, n < 2 ? .28 : .56, y + (n < 2 ? 1.1 : 2.3), .28)) { if (n || !slabAt(x, z, y)) break; continue; }
    if (!b.room(-.3, y + .05, -.3, .3, y + 1, .3)) { if (n) break; continue; }
    if (n < 2) { P.drum(b, slabAt(x, z, y).y, n ? C.white : C.orange); used.push([x, y, z, .35]); }
    else { for (const e of [-.4, .4]) b.beam('prop', [e, y, 0], [e, y + 2.3, 0], .024, { k: 5, tint: C.galv }); b.panel('sign', [-.5, y + 1.5, .03], [1, 0, 0], [0, .72, 0], sg < 0 ? SIGN.curveR : SIGN.curveL); used.push([x, y, z, .5]); }
    n++; s += .5;
  }
  if (B.join == null) for (const d of [B.open + 3.1, B.open + 7.4]) { const e = track.raw(d, {}); if (e.type === 'straight' && track.sections[e.section].stage === c.stage && !track.sections[e.section].ghost) decal(d, 0, 1.5, SIGN.x, 0, .032); }
  else { const e = track.sections[track.raw(B.open, {}).section], d = Math.min(B.open + 3, e.s1 - .8); if (e.type === 'straight' || e.type === 'turn') decal(d, 0, 1.1, SIGN.x, 0, .032); }
  for (const g of track.sections) if (g.pit) { b.detail = false; const e = onTrack(g.s1 + .42), W = g.width / 2 + 1; for (let y = g.y0 - g.pit; y < g.y0 + 3.6; y += 4) b.box('wall', -W, y, -.1, W, Math.min(y + 3.98, g.y0 + 3.68), .1, { tess: 1.4 }); b.detail = true; }   // parede do fundo do poço do elevador

}
function fallen({ b, track, at, onTrack, slabAt, branch: B }) {
  b.detail = true; b.group = track.sections[track.raw(B.open, {}).section].block;
  // fita que fechava o desvio, solta de um dos lados e caída no chão
  { const d = B.open + 1, e = track.raw(d, {}), w = e.width / 2 + .62, o = onTrack(d); if (slabAt(b.f.x(-w, 0), b.f.z(-w, 0), e.y)) { b.beam('prop', [-w, e.y, 0], [-w, e.y + 1.05, 0], .014, { k: 4, tint: C.orange }); const wl = [1.7, 1.45, 1.2, .9].find((q) => b.roomLine([b.f.x(-w + .1, 0), e.y + .1, b.f.z(-w + .1, 0)], [b.f.x(-w + w * q, -.9), e.y + .1, b.f.z(-w + w * q, -.9)], .06)); if (wl) b.panel('sign', [-w, e.y + .05, .04], [w * wl, 0, -.9], [0, 0, -.08], [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[0] + .3, SIGN.tapeRow[3]], { nu: 5, sag: (s) => .012 * Math.sin(s * 21) }); } }
  b.detail = false;
}

const floorY = (c) => c.type === 'landing' ? c.y1 : c.type === 'ramp' ? c.y0 : c.y1;

function interiors({ b, track, sec, at, onTrack, r, pick, lineFree, slabAt, prevOf, nextOf, bld, branch }) {
  const inside = sec.filter((c) => c.zone === 'inside' && c.type !== 'gap'), plates = []; b.pass = true;
  const flat = (c, sd, w) => { const p = at(c.s0 + .05, sd * w), e = at(c.s1 - .05, sd * w); return Math.abs(e.x - p.x) > Math.abs(e.z - p.z) ? [p.x, p.z, e.x, p.z] : [p.x, p.z, p.x, e.z]; };
  for (const c of inside) if (c.walls && c.type !== 'turn') { // corredores
    b.group = c.block; b.f = F0; const w = (c.width || 4) / 2 + .47, mat = c.wm || 'block';
    for (const sd of [-1, 1]) { const W = flat(c, sd, w); if (c.type !== 'stairs') { b.wall(...W, c.y1, c.y1 + 3.7, .2, mat, { tess: 1.5 }); continue; } for (let y = c.y1; y < c.y0 - .1; y += 4) b.wall(...W, y - (y > c.y1 ? .28 : 0), y + 3.7, .2, mat, { tess: 1.5 }); b.wall(...W, c.y0 - .28, c.y0 + 3.7, .2, mat, { tess: 1.5 }); }
  }
  const doors = []; // divisórias atravessadas com vão para a pista
  for (const c of inside) { for (const [t, L, R, mat] of c.doors || []) doors.push([c, c.s0 + c.length * t, L, R, mat]); if (c.walls && c.type === 'straight') { const N = c.width / 2 + .9, L = branch?.side > 0 ? N : 5, R = branch?.side < 0 ? N : 5; /* a testeira do desvio não avança sobre a prova */ if (prevOf(c)?.type !== 'stairs') doors.push([c, c.s0 + .1, L, R, 'wall']); if (!nextOf(c)?.walls) doors.push([c, c.s1 - .1, 5, 5, 'wall']); } }
  for (const [c, s, L, R, mat] of doors) {
    b.group = c.block; b.f = F0; const p = at(s, -L), e = at(s, R), A = Math.abs(e.x - p.x) > Math.abs(e.z - p.z), y = c.y0, W = b.wall(p.x, p.z, A ? e.x : p.x, A ? p.z : e.z, y, y + 3.7, .2, mat, { tess: 1.4 });
    for (const d of W.doors) { b.detail = true; const pt = (v, yy) => A ? [v, yy, p.z] : [p.x, yy, v]; for (const v of [d.p - .021, d.q + .021]) for (const w of [.244, .206]) { const m = pt(v, y), g = A ? [.03, w / 2] : [w / 2, .03]; if (!b.free(m[0] - g[0], y, m[2] - g[1], m[0] + g[0], d.hi, m[2] + g[1], .02)) continue; b.beam('plywood', m, pt(v, d.hi), 0, { rect: A ? [w, .054] : [.054, w] }); break; } if (d.hi < y + 3.6) b.beam('plywood', pt(d.p, d.hi - .003), pt(d.q, d.hi - .003), 0, { rect: [.24, .05] }); b.detail = false; }
    plates.push([s, y, c, branch ? SIGN.perigo : r() > .3 ? pick([SIGN.logoDark, SIGN.logoOrange]) : null]);
  }
  b.pass = false;
  // número do pavimento e placas nas paredes
  for (const c of inside) if (c.walls && c.type === 'straight') { const y = c.y1, w = (c.width || 4) / 2 + .365, L = c.length; for (const [t, sd, uv, z] of [[.62, 1, pick([SIGN.capacete, SIGN.saida, SIGN.perigo]), .7], [.85, -1, SIGN.arrow, 1], [.42, 1, SIGN.logoOrange, 2.6]].slice(0, branch ? 1 : 3)) { const q = onTrack(c.s0 + L * t, sd * w); if (!b.room(sd < 0 ? .03 : -.25, q.y + 1.3, -z / 2, sd < 0 ? .25 : -.03, q.y + 1.3 + (uv === SIGN.logoOrange ? z / 4 : z), z / 2)) continue; const u = sd < 0 ? [0, 0, -z] : [0, 0, z], h = uv === SIGN.logoOrange ? z / 4 : z; b.panel('sign', [sd < 0 ? .012 : -.012, q.y + 1.3, sd < 0 ? z / 2 : -z / 2], u, [0, h, 0], uv, { probe: [-sd * .5, q.y + 1.6, 0] }); }
    const q = onTrack(c.s0 + L * .3, -w); numeral(b, Math.round(y / 4), [.014, q.y + 1, .7], [0, -1], 1.15, [205, 60, 34], [.5, q.y + 1.6, 0]); }

  // forro: dutos, eletrocalhas, tubos e luz ao longo da pista
  b.detail = true;
  for (const c of inside) {
    if (c.type !== 'straight' || c.length < 7 || elevated(c)) continue; b.group = c.block; const y = c.y0 + 3.7, hw = (c.width || 4) / 2, seg = 2;
    const runs = c.walls ? [['tray', -hw + .35], ['pipe', hw - .3], ['pipe', hw - .48]] : pick([[['duct', 1.7], ['pipe', -.9], ['pipe', -1.05], ['pipe', -1.2]], [['tray', -1.5], ['pipe', 1.2], ['pipe', 1.36]], [['duct', -2], ['tray', .9]]]);
    for (const [k, l] of runs) for (let s = c.s0; s < c.s1 - .1; s += seg) {
      const e = Math.min(c.s1, s + seg), g = at((s + e) / 2 - EPS, l), L = e - s; if (!slabAt(g.x, g.z, c.y0 + 4)) continue; place(b, g.x, g.z, at((s + e) / 2 - EPS).h);
      if (k === 'duct') { if (!b.free(-.4, y - .62, -L / 2, .4, y, L / 2) || !b.room(-.39, y - .6, -L / 2 + .06, .39, y - .02, L / 2 - .06, true)) continue; b.box('duct', -.35, y - .55, -L / 2 + .01, .35, y - .12, L / 2 - .01, { small: true, solid: false }); b.box('prop', -.38, y - .58, -L / 2 - .02, .38, y - .09, -L / 2 + .03, { small: true, tint: C.galv }); for (const x of [-.37, .37]) b.beam('prop', [x, y - .6, 0], [x, y, 0], .006, { k: 3, tint: C.dark }); }
      else if (k === 'tray') { if (!b.free(-.2, y - .45, -L / 2, .2, y, L / 2) || !b.room(-.18, y - .42, -L / 2 + .06, .18, y - .02, L / 2 - .06, true)) continue; for (const x of [-.16, .16]) b.beam('prop', [x, y - .35, -L / 2], [x, y - .35, L / 2], 0, { rect: [.012, .07], tint: C.galv }); for (let z = -L / 2; z < L / 2; z += .5) b.beam('prop', [-.16, y - .38, z], [.16, y - .38, z], 0, { rect: [.03, .012], tint: C.galv }); for (let i = 0; i < 3; i++) b.beam('prop', [-.1 + i * .08, y - .35, -L / 2], [-.1 + i * .08, y - .35, L / 2], .018, { k: 4, tint: pick([C.black, C.black, C.orange, C.blue]) }); for (const x of [-.17, .17]) b.beam('prop', [x, y - .4, 0], [x, y, 0], .005, { k: 3, tint: C.dark }); }
      else { if (!b.free(-.06, y - .36, -L / 2, .06, y, L / 2) || !b.room(-.05, y - .34, -L / 2 + .06, .05, y - .02, L / 2 - .06, true)) continue; b.beam('prop', [0, y - .28, -L / 2], [0, y - .28, L / 2], .045, { k: 6, caps: true, tint: [176, 44, 34] }); b.beam('prop', [0, y - .28, 0], [0, y, 0], .006, { k: 3, tint: C.dark }); }
    }
    const n = Math.max(1, Math.round(c.length / (c.walls ? 7 : 11))); for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n, l0 = c.walls ? 0 : (r() - .5) * 2, tn = c.walls ? 0 : 90 * (r() > .5); if (c.dark && (branch || i !== n - 1)) continue; for (const o of [0, .5, -.5, 1, -1, 1.5, -1.5]) { const l = l0 + (c.walls ? 0 : o), q = onTrack(s + (c.walls ? o : 0), l, tn); if (!slabAt(q.x, q.z, c.y0 + 4) || !b.free(-.1, y - .16, -.65, .1, y, .65) || !b.room(-.08, y - .15, -.62, .08, y - .01, .62)) continue; P.tube(b, y - .05, 1.2, c.walls ? 1.7 : 2.4); break; } }
  }
  // cabos soltos em barriga entre pilares, perto da pista
  for (const c of inside) if (c.type !== 'stairs' && !c.walls && !c.drop) for (let i = 0; i < 2; i++) { const s = c.s0 + r() * c.length, y = floorY(c) + 3.65; const p = at(s, -3 - r()), q = at(s + 1, 3 + r()); if (!slabAt(p.x, p.z, y + .35) || !slabAt(q.x, q.z, y + .35)) continue; b.f = F0; b.group = c.block; let a = [p.x, y, p.z], ok = true; const pts = [a]; for (let k = 1; k <= 7; k++) { const t = k / 7; pts.push([p.x + (q.x - p.x) * t, y - Math.sin(t * 3.14) * .5, p.z + (q.z - p.z) * t]); } for (let k = 0; k < 7; k++) ok &&= lineFree(pts[k], pts[k + 1]) && b.roomLine(pts[k].map((v, e) => e === 1 ? v - .03 : v), pts[k + 1].map((v, e) => e === 1 ? v - .03 : v), .03); if (ok) for (let k = 0; k < 7; k++) b.beam('prop', pts[k], pts[k + 1], .012, { k: 3, tint: pick([C.black, C.orange, C.black]) }); }
  for (const c of inside) if (c.type === 'turn' && !c.dark) { // luz nas curvas; no caracol ela fica no pilar do eixo
    const hx = Math.abs(c.angle) >= 360, n = Math.max(1, Math.round(c.length / 8)); b.group = c.block; b.detail = true;
    for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n; if (!hx) { const q = onTrack(s, 0, 90); if (slabAt(q.x, q.z, c.y0 + 4) && b.free(-.1, c.y0 + 3.54, -.65, .1, c.y0 + 3.7, .65) && b.room(-.08, c.y0 + 3.55, -.62, .08, c.y0 + 3.69, .62)) P.tube(b, c.y0 + 3.65, 1.2, 2.4); continue; }
      if (!c.post) continue; const g = at(s), y = g.y + 2.3, [p0, p1, X, Z] = c.post, l = Math.hypot(g.x - X, g.z - Z), u = [(g.x - X) / l, (g.z - Z) / l]; b.f = new Frame(0, X + u[0] * 1.35, Z + u[1] * 1.35); if (y - .6 > p0 && y + .6 < p1 && b.free(-.1, y - .7, -.1, .1, y + .7, .1)) { for (const h of [-.5, .5]) b.beam('prop', [0, y + h, 0], [-u[0] * .29, y + h, -u[1] * .29], .02, { k: 4, tint: C.dark }); b.box('glow', -.05, y - .6, -.05, .05, y + .6, .05, { small: true, tint: [255, 248, 230] }); b.light(u[0] * .3, y, u[1] * .3, [1, .95, .84], 5); } }
  }
  // placa em cima do vão: só com parede inteira atrás e nada na frente (tubo de forro, duto, pórtico); senão desloca ou diminui
  for (const [s, y, c, uv] of plates) if (uv) { b.group = c.block; onTrack(s); const sq = uv === SIGN.perigo, big = sq ? .76 : 3; out: for (const w of sq ? [.76, .6] : [3, 2.6, 2.1, 1.7]) for (const o of [0, -.4, .4, -.8, .8, -1.2, 1.2, -1.7, 1.7, -2.2, 2.2]) { const h = sq ? w : w * .24, x = (sq ? -1.45 : -w / 2) + o, y0 = y + 2.86 + (sq ? .76 - w : .72 - h) / 2; if (!b.room(x - .03, y0 - .02, .115, x + w + .03, y0 + h + .02, .6)) continue; let back = true; for (const u of [.02, .25, .5, .75, .98]) for (const v of [.04, .5, .96]) back &&= b.inside(x + w * u, y0 + h * v, .05); if (!back) continue; b.panel('sign', [x, y0, .112], [w, 0, 0], [0, h, 0], uv); break out; } }
  b.detail = false;
}

// pórticos com a marca sobre a pista (altura livre calculada pelo tubo). Vêm antes de cerca, forro e entulho, que desviam deles.
function gates({ b, track, sec, all, at, onTrack, slabAt, under }) {
  b.detail = true;
  const gate = (s0, uv, H) => { let s = s0, q, hw; for (const o of [0, .5, -.5, 1, 1.5, -1, 2, 2.5]) { s = s0 + o; q = onTrack(s); hw = q.w / 2 + .62; if ([-hw, hw].every((x) => b.room(x - .06, q.y + .05, -.3, x + .06, q.y + 3, .3))) break; }
    let y1 = q.y + 3.05; for (let i = 0; i < 48 && !b.free(-hw, y1 - .1, -.3, hw, y1 + H + .2, .3); i++) y1 += .25; const g = [-hw, hw].map((l) => { const e = at(s, l); return slabAt(e.x, e.z, q.y)?.y ?? Math.max(q.y - .55, under(e.x, q.y + .2, e.z)); }), loose = !slabAt(b.f.x(hw, 0), b.f.z(hw, 0), q.y) || !slabAt(b.f.x(-hw, 0), b.f.z(-hw, 0), q.y); b.group = all[track.raw(s).section].block;
    if (loose) for (const z of [-.25, .25]) b.beam('prop', [-hw - .05, q.y - .25, z], [hw + .05, q.y - .25, z], 0, { rect: [.07, .1], tint: C.galv }); // sobre o vazio, o pé do pórtico é preso por baixo do tablado
    [-hw, hw].forEach((x, i) => { for (const z of [-.25, .25]) b.beam('prop', [x, g[i], z], [x, y1 + H + .1, z], .035, { k: 5, tint: C.galv }); for (let h = g[i] + .5; h < y1 + H; h += .8) b.beam('prop', [x, h, -.25], [x, h + .4, .25], .02, { k: 3, tint: C.galv }); });
    for (const h of [0, H]) for (const z of [-.25, .25]) b.beam('prop', [-hw, y1 + h, z], [hw, y1 + h, z], .03, { k: 4, tint: C.galv }); const w = Math.min(hw * 2, H * 4), n = Math.max(1, Math.floor(hw * 2 / (H * 4))); for (let i = 0; i < n; i++) b.panel('sign', [-w * n / 2 + i * w, y1 + (H - w / 4) / 2, .29], [w, 0, 0], [0, w / 4, 0], uv, { probe: [0, y1, 1.2] }); b.keep(-w * n / 2, y1 + .05, .3, w * n / 2, y1 + H - .05, .8); };
  for (const c of sec) { if (c.gate) gate(c.s0 + 1.6, SIGN[c.gate], c.width > 4.5 ? 1.35 : 1.1); if (c.gate2) gate(c.s1 - .5, SIGN[c.gate2], .5); }
  b.detail = false;
}

function dressing({ b, k, track, sec, all, at, onTrack, slabs, bld, mine, r, pick, decal, lineFree, under, slabAt, solidAt, prevOf, nextOf, branch, used, signs }) {
  const okAt = (rad, h, y, x = 0, z = 0) => { const wx = b.f.x(x, z), wz = b.f.z(x, z); if (!slabAt(wx, wz, y)) return false; for (const [u, v] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const X = b.f.x(x + u * rad, z + v * rad), Z = b.f.z(x + u * rad, z + v * rad); if (!slabAt(X, Z, y) || b.occ(X, y + .4, Z) || b.occ(X, y + 1.2, Z)) return false; } return b.free(x - rad, y, z - rad, x + rad, y + h, z + rad); };
  const claim = (rad, y) => { const x = b.f.ox, z = b.f.oz; for (const u of used) if (Math.abs(u[1] - y) < 2 && Math.hypot(u[0] - x, u[2] - z) < u[3] + rad) return false; used.push([x, y, z, rad]); return true; };
  const fits = (kk, y, m = .04) => { const [w, d, h] = FOOT[kk]; return [[-w, -d], [w, -d], [-w, d], [w, d], [0, 0]].every(([u, v]) => { const X = b.f.x(u, v), Z = b.f.z(u, v); return slabAt(X, Z, y) && !b.occ(X, y + .4, Z) && !solidAt(X, y + .3, Z); }) && b.free(-w, y, -d, w, y + h, d) && b.room(-w - m, y + .03, -d - m, w + m, y + h, d + m); };
  b.detail = true;
  const ground = (c) => elevated(c) && (c.type === 'straight' || c.type === 'turn') ? null : c.type === 'straight' || c.type === 'turn' ? c.y0 : c.type === 'landing' ? c.y1 : c.type === 'ramp' ? c.y0 : null, noDress = (c) => c.walls || !bld[c.block] || bld[c.block].open;

  // ---- floresta de escoras segurando a laje de cima, rente à pista
  for (const c of sec) if (c.zone === 'inside' && c.shore && !c.walls) {
    const y = ground(c); if (y == null) continue; b.group = c.block; const col = pick([C.red, C.yellow, C.galv]);
    for (let s = c.s0 + .4; s < c.s1; s += 1.55) for (const sd of [-1, 1]) for (let i = 0; i < 2; i++) { if (r() < .22 + i * .2) continue; const l = sd * (track.raw(s).width / 2 + .68 + i * 1.3 + r() * .1); onTrack(s, l); const X = b.f.ox, Z = b.f.oz; if (!slabAt(X, Z, y + 4) || !okAt(.14, 3.69, y) || !b.room(-.12, y + .03, -.12, .12, y + 3.66, .12) || !claim(.16, y)) continue; P.escora(b, y, 3.68, col); }
  }
  // ---- grades, fitas, colchões e placas da prova: contínuos, porque a cerca é a batida lateral da pista
  const tape = (y) => { b.beam('prop', [0, y, -1.05], [0, y + 1.05, -1.05], .014, { k: 4, tint: C.orange }); b.panel('sign', [0, y + .82 + r() * .04, -1.05], [0, 0, 2.12], [0, .075, 0], [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[0] + .24, SIGN.tapeRow[3]], { nu: 1 }); };
  // o que sobrou aberto entre uma peça e outra é fechado com fita: não existe barreira invisível na prova
  const shut = new Map(), mark = (c, sd, s, h) => { let m = shut.get(c); if (!m) shut.set(c, m = [[], []]); m[sd > 0 ? 1 : 0].push([s - h, s + h]); };
  const seal = (c, y, wAt) => { if (!c.fence) return; for (const sd of [-1, 1]) { const has = shut.get(c)?.[sd > 0 ? 1 : 0] || [], N = Math.ceil(c.length / .3), sAt = (i) => Math.min(c.s1 - EPS, c.s0 + EPS + c.length * i / N); let run = [], open = [];
    const rail = () => { b.f = F0; if (open.length > 3) for (let i = 0; i < open.length - 1; i += 5) { const p = open[i], q = open[Math.min(open.length - 1, i + 5)]; for (const e of i + 5 < open.length - 1 ? [p] : [p, q]) b.beam('prop', [e.x, y - .32, e.z], [e.x, y + 1.08, e.z], .022, { k: 4, tint: C.yellow }); for (const h of [.55, 1.08]) b.beam('prop', [p.x, y + h, p.z], [q.x, y + h, q.z], .021, { k: 4, tint: C.yellow }); } open = []; }; // laje aberta ao lado da pista: guarda-corpo na beirada
    const flush = () => { for (let i = 0; i + 1 < run.length; i += 6) { const p = run[i], q = run[Math.min(run.length - 1, i + 6)]; b.f = F0; for (const e of i + 6 < run.length - 1 ? [p] : [p, q]) b.beam('prop', [e.x, y, e.z], [e.x, y + 1.05, e.z], .014, { k: 4, tint: C.orange }); b.panel('sign', [p.x, y + .84, p.z], [q.x - p.x, 0, q.z - p.z], [0, .075, 0], [SIGN.tapeRow[0], SIGN.tapeRow[1], SIGN.tapeRow[0] + .24, SIGN.tapeRow[3]], { nu: 1 }); } for (const e of run) used.push([e.x, y, e.z, .16]); run = []; };
    for (let i = 0; i <= N; i++) { const s = sAt(i), g = at(s, sd * (wAt(s) + .5)); b.f = F0; const on = !has.some(([p, q]) => s > p + .1 && s < q - .1) && slabAt(g.x, g.z, y) && b.room(g.x - .15, y + .06, g.z - .15, g.x + .15, y + 1.06, g.z + .15) && !b.occ(g.x, y + .86, g.z) && !b.occ(g.x, y + .4, g.z) && b.free(g.x - .04, y + .05, g.z - .04, g.x + .04, y + 1.1, g.z + .04); if (on) run.push(g); else flush(); const v = at(s, sd * (wAt(s) + .4)); if (!on && !slabAt(g.x, g.z, y) && !has.some(([p, q]) => s > p + .1 && s < q - .1) && b.free(v.x - .03, y - .3, v.z - .03, v.x + .03, y + 1.1, v.z + .03) && b.room(v.x - .05, y - .3, v.z - .05, v.x + .05, y + 1.1, v.z + .05)) open.push(v); else rail(); } flush(); rail(); } };
  sec.forEach((c) => {
    const y = ground(c); if (y == null || noDress(c)) return; b.group = c.block; const wide = c.type === 'landing' ? .5 : 0, hw = (c.width || 4) / 2, wAt = (s) => Math.max(hw, track.raw(Math.max(0, s - 1.6)).width / 2, track.raw(Math.min(track.length, s + 1.6)).width / 2); // onde a pista alarga, a cerca abre antes
    if (c.type === 'turn') { // colchões por fora + placa de curva
      const o = c.angle > 0 ? -1 : 1, n = Math.max(2, Math.floor(c.length / 2.1));
      for (let i = 0; i < n; i++) { const s = c.s0 + c.length * (i + .5) / n, l = o * (hw + (Math.abs(c.angle) > 40 && !c.noBerm ? 1.9 : .68)), q = onTrack(s, l); b.f = new Frame(q.h + (o > 0 ? -90 : 90) + 180, q.x, q.z); if (okAt(.3, 1.3, y) && b.free(-.98, y, -.05, .98, y + 1.25, .32) && b.room(-.96, y + .05, -.05, .96, y + 1.22, .3) && claim(.8, y)) { P.mat(b, y, 1.95, 1.2, i % 2 ? C.orange : C.blue, i % 2 === 0); mark(c, o, s, 1.05); } onTrack(s, -o * (hw + .62)); if (okAt(.1, 1.2, y) && [-1.12, 1.12].every((v) => slabAt(b.f.x(0, v), b.f.z(0, v), y)) && b.room(-.06, y + .05, -1.08, .06, y + 1.05, 1.08) && claim(.4, y)) { tape(y); mark(c, -o, s, 1.05); } }
      if (!branch && Math.abs(c.angle) > 40) { const g = at(c.s0 + c.length * .4, o * (hw + 2.4)); place(b, g.x, g.z, at(c.s0 + EPS).h); if (okAt(.62, 2.4, y) && b.room(-.64, y + .05, -.05, .64, y + 2.4, .1)) { for (const x of [-.45, .45]) b.beam('prop', [x, y, 0], [x, y + 2.35, 0], .024, { k: 5, tint: C.galv }); b.panel('sign', [-.6, y + 1.35, .03], [1.2, 0, 0], [0, .86, 0], c.angle > 0 ? SIGN.curveR : SIGN.curveL); } decal(c.s0 - 1.5, 0, 1.5, SIGN.arrow, c.angle > 0 ? 0 : 180, .02); }
      if (c.noBerm === false) mark(c, o, (c.s0 + c.s1) / 2, c.length / 2 - .8); seal(c, y, wAt); return;
    }
    for (const sd of [-1, 1]) for (let s = c.s0 + 1.5; s < c.s1 - 1; s += 2.15) {
      const l = sd * (wAt(s) + .5 + wide), kk = r(), q = onTrack(s, l); if (!okAt(.12, 1.2, y) || !b.free(-.06, y, -1, .06, y + 1.15, 1) || ![-1.12, 1.12].every((v) => slabAt(b.f.x(0, v), b.f.z(0, v), y)) || b.occ(b.f.x(0, .9), y + .7, b.f.z(0, .9)) || b.occ(b.f.x(0, -.9), y + .7, b.f.z(0, -.9)) || !b.room(-.07, y + .05, -1.03, .07, y + 1.12, 1.08)) continue;
      if (kk < (c.zone === 'inside' ? .34 : .5)) { // grade tubular
        if (!claim(.75, y)) continue; mark(c, sd, s, 1); for (const z of [-1, 1]) { b.beam('prop', [0, y, z], [0, y + 1.1, z], .02, { k: 4, tint: C.galv }); b.beam('prop', [-.25, y + .02, z * .7], [.25, y + .02, z * .7], .018, { k: 3, tint: C.galv }); } for (const h of [.15, 1.1]) b.beam('prop', [0, y + h, -1], [0, y + h, 1], .02, { k: 4, tint: C.galv });
        if (r() > .35 && b.room(sd > 0 ? -.5 : .05, y + .42, -.96, sd > 0 ? -.05 : .5, y + .87, .96) && b.free(sd > 0 ? -.5 : .05, y + .3, -.96, sd > 0 ? -.05 : .5, y + 1.5, .96) && [-.8, 0, .8].every((v) => !b.occ(b.f.x(-sd * .3, v), y + .6, b.f.z(-sd * .3, v)))) b.panel('sign', [sd > 0 ? -.03 : .03, y + .4, sd > 0 ? -.98 : .98], [0, 0, sd > 0 ? 1.96 : -1.96], [0, .49, 0], pick([SIGN.logoDark, SIGN.logoOrange, SIGN.logoBlue])); else for (let z = -.86; z < .95; z += .19) b.beam('prop', [0, y + .15, z], [0, y + 1.1, z], .007, { k: 3, tint: C.galv });
      } else { tape(y); mark(c, sd, s, 1.05); }
    }
    seal(c, y, wAt);
  });
  // ---- objetos de obra espalhados
  const small = ['bucket', 'cone', 'rubble', 'bucket', 'ladder', 'crate', 'cone', 'rubble'], big = ['blocks', 'bags', 'rebar', 'lumber', 'ply', 'drum', 'barrow', 'sand', 'reel', 'gen', 'blocks', 'lumber', 'scaffold', 'drum'];
  const rad = { bucket: .2, cone: .22, rubble: .55, ladder: .5, crate: .6, blocks: .85, bags: .85, rebar: .7, lumber: .75, ply: .9, drum: .34, barrow: .6, sand: 1.1, reel: .55, gen: .8, scaffold: 1.2 };
  const put = (kk, y) => { if (kk === 'drum') { P.drum(b, y, pick([C.blue, C.red, C.green, C.grey])); return; } if (kk === 'scaffold') { P.scaffold(b, y, 1.9, 1.2, 2, {}); return; } if (kk === 'rebar') { P.rebar(b, y, 1.3); return; } if (kk === 'lumber') { P.lumber(b, y, 1.45); return; } P[kk](b, y); };
  sec.forEach((c) => {
    const y = ground(c); if (y == null || noDress(c) || bld[c.block].plaza) return; b.group = c.block; const hw = (c.width || 4) / 2, inn = c.zone === 'inside';
    for (let s = c.s0; s < c.s1; s += inn ? 1.5 : 1.8) for (const sd of [-1, 1]) {
      const near = r() < .4, kk = pick(near ? small : big), R = rad[kk], l = sd * (hw + .62 + R + r() * r() * (near ? 1.5 : 6)); onTrack(s, l, r() * 25 - 12 + (r() > .7 ? 90 : 0)); const h = kk === 'ladder' ? 3 : kk === 'scaffold' ? 2.2 : 1.7; if (!okAt(Math.min(R, .6), h, y) || !fits(kk, y) || !claim(R + .1, y)) continue; put(kk, y);
    }
  });
  // pavimentos: salpica o resto da laje (visto de cima e pelas janelas)
  if (!branch) for (const S of slabs) { if (!S.real || S.q.plaza) continue; const q = S.q, [a0, b0, a1, b1] = q.rect, I = q.near[S.lv], longA = a1 - a0 >= b1 - b0, R0 = longA ? [I[0], b0, I[1], b1] : [a0, I[0], a1, I[1]]; b.group = q.id; const n = (R0[2] - R0[0]) * (R0[3] - R0[1]) / (S.lv === 0 ? 75 : 130); for (let i = 0; i < n; i++) { const a = R0[0] + 1.5 + r() * (R0[2] - R0[0] - 3), z = R0[1] + 1.5 + r() * (R0[3] - R0[1] - 3), kk = pick(big), R = rad[kk]; place(b, a, z, r() * 20 + (r() > .5 ? 90 : 0)); if (!okAt(R + .1, 2.2, S.y) || !fits(kk, S.y, .15) || !claim(R + .3, S.y)) continue; put(kk, S.y); } }
  // refletores nos trechos escuros
  for (const c of sec) if (c.lamp) { const s = Math.min(track.length, c.s1 + 5), e = track.raw(s); if (e.type === 'gap' || elevated(all[e.section]) || all[e.section].stage !== k) continue; for (const l of [-e.width / 2 - 1.2, e.width / 2 + 1.2]) { onTrack(s, l, 180); b.group = c.block; if (okAt(.45, 2.3, e.y) && fits('lamp', e.y) && claim(.5, e.y)) { P.lamp(b, e.y, 1.9, 8); break; } } }
  // ---- marca pintada no piso
  for (const c of sec) {
    if (c.spray) { b.group = c.block; decal(c.s0 + c.length * (c.obs ? .52 : .62), 0, Math.min(3.6, c.width - .7), SIGN.logoSpray, 0, .034, 3.6); }
    if (c.type === 'landing' && c.length >= 14) { b.group = c.block; decal(c.s0 + c.length * .42, 0, Math.min(6, c.width - .8), SIGN.logoSpray, 0, .05, 3.6); }
  }
  // lonas e número do pavimento nas fachadas, virados para quem chega voando
  if (!branch) for (const { q, d, u, face, m, W, top, uv, big } of signs) {
    const D = (o) => face - (d[0] + d[1]) * o, pt = (o, v, y) => d[0] ? [D(o), y, v] : [v, y, D(o)], sgn = d[0] ? u[1] : u[0], pr = pt(1.5, m, top + 1), h = W / 4, r0 = top + h; b.group = q.id; b.f = F0;
    b.panel('sign', pt(.05, m - sgn * W / 2, top), [u[0] * W, 0, u[1] * W], [0, h, 0], uv, { nu: 6, nv: 2, sag: (s, t) => .03 * (1 + Math.sin(s * 14)) * (1 - t), probe: pr });
    b.beam('prop', pt(.05, m - W / 2, r0), pt(.05, m + W / 2, r0), .025, { k: 5, tint: C.galv }); for (let i = 0; i < 4; i++) { const v = m + W * (i / 3 - .5) * .94; b.beam('prop', pt(.05, v, r0), pt(.05, v, q.roof - .15), .018, { k: 4, tint: C.galv }); b.beam('prop', pt(.07, v, q.roof - .15), pt(-.05, v, q.roof - .15), .03, { k: 4, tint: C.galv }); }
    if (!big) continue; const n = String(Math.round(q.roof / 4)), w = n.length * 3.6 * .72, P0 = (v, y, o) => pt(o, m + sgn * v, y); for (const s of [1, -1]) b.panel('vinyl', P0(-s * (w / 2 + .6), top - 5.2, .05), [s * u[0] * (w + 1.2), 0, s * u[1] * (w + 1.2)], [0, 4.6, 0], [0, 0, 3, 2], { tint: [226, 224, 216], probe: pr }); numeral(b, n, P0(-w / 2, top - 4.7, .07), u, 3.6, [205, 60, 34], pr);
    for (const s of [-1, 1]) b.beam('prop', P0(s * (w / 2 + .5), top - .6, .05), P0(s * (w / 2 + .5), top, .05), .014, { k: 4, tint: C.galv });
  }
  { // arco de chegada
    const c = sec.find((q) => q.tag === 'finish'); if (c) { const s = c.s0, q = onTrack(s + EPS), hw = q.w / 2 + 1.1, y = q.y; b.group = c.block; for (const x of [-hw, hw]) b.box('vinyl', x - .45, y, -.45, x + .45, y + 5.4, .45, { small: true, tint: [214, 84, 24] }); b.box('vinyl', -hw - .45, y + 3.9, -.45, hw + .45, y + 5.5, .45, { small: true, tint: [214, 84, 24] }); b.panel('sign', [-3, y + 3.98, .47], [6, 0, 0], [0, 1.45, 0], SIGN.chegada); b.panel('sign', [3, y + 3.98, -.47], [-6, 0, 0], [0, 1.45, 0], SIGN.logoDark); for (const x of [-hw, hw]) for (const [z, u] of [[.47, 1], [-.47, -1]]) b.panel('sign', [x + .34 * u, y + .3, z], [0, 3.3, 0], [-.68 * u, 0, 0], SIGN.logoDark);
      decal(s, 0, q.w, SIGN.tapeRow, 0, .02, 14); }
  }
  b.detail = false;
}

// praça da chegada, no pé da torre: grades, contêineres, faixas da marca, piso marcado
function plaza({ b, track, sec, at, onTrack, bld, r, pick, slabAt }) {
  const q = bld.G, y = q.roof, [x0, z0, x1, z1] = q.rect, cx = (x0 + x1) / 2; b.group = 'G'; b.f = F0;
  const container = (x, z, h, t, lift = 0) => { place(b, x, z, h); if (!b.free(-1.3, y, -3.1, 1.3, y + 2.7 + lift, 3.1, 1) || !lift && !b.room(-1.4, y + .05, -3.2, 1.4, y + 2.5, 3.2)) return false; b.box('duct', -1.22, y + lift, -3.03, 1.22, y + 2.6 + lift, 3.03, { small: false, solid: true, tint: t, tess: 1.6 }); for (let v = -2.8; v < 2.9; v += .28) for (const s of [-1, 1]) b.box('prop', s * 1.22 - .02, y + .12 + lift, v - .06, s * 1.22 + .02, y + 2.5 + lift, v + .06, { small: true, tint: t, faces: s > 0 ? 'rfktb' : 'lfktb' }); return true; };
  const tints = [[186, 60, 34], [44, 92, 150], [208, 206, 198], [58, 112, 84], [214, 150, 40]];
  for (let i = 0; i < 16; i++) { const sd = i % 2 ? 1 : -1, z = z0 + 14 + (i >> 1) * 19 + r() * 5, x = cx + sd * (24 + r() * 16); const base = container(x, z, r() > .5 ? 0 : 90, pick(tints)); if (r() > .55 && base) container(x, z, r() * 6, pick(tints), 2.62); }
  b.detail = true; b.f = F0;
  for (const sd of [-1, 1]) for (let z = z0 + 6; z < z1 - 30; z += 9) { place(b, cx + sd * 13, z, 0); for (const x of [0]) b.beam('prop', [x, y, 0], [x, y + 6.4, 0], .045, { k: 5, tint: C.galv }); b.panel('sign', [0, y + 1.6, .06], [0, 4.6, 0], [-1.15, 0, 0], pick([SIGN.logoOrange, SIGN.logoDark, SIGN.logoBlue]), { nu: 4, nv: 1, sag: (s, t) => Math.sin(s * 7 + z) * .07 * t }); }
  for (const e of [[x0, z0, x1, z0], [x0, z0, x0, z1], [x1, z0, x1, z1]]) { const L = Math.hypot(e[2] - e[0], e[3] - e[1]), n = Math.round(L / 4); for (let i = 0; i < n; i++) { const p = [e[0] + (e[2] - e[0]) * i / n, e[1] + (e[3] - e[1]) * i / n], w = [(e[2] - e[0]) / n, (e[3] - e[1]) / n]; b.f = F0; b.beam('prop', [p[0], y, p[1]], [p[0], y + 2.4, p[1]], .04, { k: 4, tint: C.galv }); b.panel('net', [p[0], y + .1, p[1]], [w[0], 0, w[1]], [0, 2.2, 0], [0, 0, 1.7, .9], { tint: [110, 130, 170], nu: 2 }); } }
  // canteiro demarcado: faixas de pátio, marca gigante no concreto, montes de areia e pilhas
  for (const sd of [-1, 1]) { b.f = F0; for (let z = z0 + 8; z < z1 - 8; z += 6) b.panel('paint', [cx + sd * 20, y + .015, z + .07], [sd * 11, 0, 0], [0, 0, -.14], [0, 0, 11, .14], { tint: [214, 190, 60], nu: 3 }); b.panel('paint', [cx + sd * 20 - .08, y + .018, z1 - 8], [.16, 0, 0], [0, 0, z0 - z1 + 16], [0, 0, .16, z1 - z0], { tint: [214, 190, 60], nv: 24 }); }
  for (const [x, z, w] of [[cx, z0 + 16, 24], [cx - 17, z0 + 62, 20], [cx + 17, z0 + 62, 20], [cx - 24, z0 + 120, 24], [cx + 24, z0 + 120, 24]]) b.panel('sign', [x - w / 2, y + .02, z + w / 8], [w, 0, 0], [0, 0, -w / 4], SIGN.logoSpray, { nu: 6, nv: 2 });
  const onSlab = (f) => [-1.1, 1.1].every((u) => [-1.1, 1.1].every((v) => slabAt(b.f.x(FOOT[f][0] * u, FOOT[f][1] * v), b.f.z(FOOT[f][0] * u, FOOT[f][1] * v), y)));
  for (let i = 0; i < 60; i++) { const sd = i % 2 ? 1 : -1; place(b, cx + sd * (21 + r() * 22), z0 + 8 + r() * (z1 - z0 - 16), r() * 20); if (!b.free(-1.7, y, -1.7, 1.7, y + 2.2, 1.7, .5) || b.occ(b.f.ox, y + .6, b.f.oz) || b.occ(b.f.x(1.3, 0), y + .6, b.f.z(1.3, 0)) || b.occ(b.f.x(-1.3, 0), y + .6, b.f.z(-1.3, 0))) continue; const f = pick(['blocks', 'bags', 'ply', 'reel', 'sand', 'lumber', 'rebar', 'scaffold']); if (!onSlab(f) || !b.room(-FOOT[f][0] - .1, y + .03, -FOOT[f][1] - .1, FOOT[f][0] + .1, y + FOOT[f][2], FOOT[f][1] + .1)) continue; f === 'scaffold' ? P.scaffold(b, y, 1.9, 1.2, 2, {}) : f === 'rebar' ? P.rebar(b, y, 1.3) : f === 'lumber' ? P.lumber(b, y, 1.45) : P[f](b, y); }
  for (let i = 0; i < 26; i++) { const sd = i % 2 ? 1 : -1; place(b, cx + sd * (9 + r() * 30), z0 + 8 + r() * (z1 - z0 - 40), r() * 180); if (!b.free(-1.2, y, -1.2, 1.2, y + 2, 1.2, .5) || b.occ(b.f.ox, y + .6, b.f.oz)) continue; const f = pick(['blocks', 'bags', 'ply', 'reel', 'gen', 'lumber', 'drum']); if (!onSlab(f) || !b.room(-FOOT[f][0] - .1, y + .03, -FOOT[f][1] - .1, FOOT[f][0] + .1, y + FOOT[f][2], FOOT[f][1] + .1)) continue; f === 'lumber' ? P.lumber(b, y, 1.45) : P[f](b, y); }
  b.detail = false;
}
