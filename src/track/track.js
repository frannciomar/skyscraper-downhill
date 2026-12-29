// Pista = lista de trechos (feita pela fase) amostrada em nós a cada STEP metros.
// Trecho: { type:'straight'|'turn'|'stairs'|'ramp'|'gap'|'landing', length, drop=0, rise=0, angle=0 (graus, + = direita),
//           radius, width=4 (largura TOTAL), surface='concrete'|'wood'|'metal'|'carpet'|'dirt'|'stone'|'sand',
//           zone='outside'|'inside'|'sky', walls=false, speed (m/s de projeto, só em gap), checkpoint=false, tag }
// Campos de caminho errado: dead (vão sem pouso), pit (poço: profundidade em m), ghost (trecho que não existe no mundo, só fecha a lista).
// drop = quanto desce ao longo do trecho; rise = quanto sobe (rampa de salto).
export const STEP = 0.5;

export class Track {
  constructor(sections, { startY = 500, startPos = [0, 0], startHeading = 0 } = {}) {
    this.sections = sections;
    this.nodes = [];
    this.checkpoints = [0];
    this.branches = [];   // caminhos errados (addBranch); this.detour = desvio em curso, posto pelo simulador
    this.detour = null;
    let x = startPos[0], z = startPos[1], y = startY, h = startHeading, s = 0;
    for (let i = 0; i < sections.length; i++) {
      const c = sections[i];
      const angle = (c.angle || 0) * Math.PI / 180;
      const length = c.type === 'turn' && !c.length ? Math.abs(angle) * (c.radius || 8) : c.length;
      const n = Math.max(1, Math.round(length / STEP));
      const ds = length / n;
      c.s0 = s; c.length = length; c.y0 = y;
      if (c.checkpoint) this.checkpoints.push(s);
      for (let k = 0; k < n; k++) {
        const t = k / n, t1 = (k + 1) / n;
        this.nodes.push(this._node(c, i, t, x, y, z, h, s));
        h += angle / n;
        x += Math.sin(h) * ds; z -= Math.cos(h) * ds;
        y += profile(c, t1) - profile(c, t);
        s += ds;
      }
      c.s1 = s; c.y1 = y;
    }
    const last = sections[sections.length - 1];
    this.nodes.push(this._node(last, sections.length - 1, 1, x, y, z, h, s));
    this.length = s;
  }
  _node(c, i, t, x, y, z, h, s) {
    return { s, x, y, z, heading: h, width: c.width || 4, surface: c.surface || 'concrete', zone: c.zone || 'outside',
      type: c.type, walls: !!c.walls, section: i, t };
  }
  // Devolve o nó interpolado na distância s. heading: 0 = -Z, positivo = vira à direita.
  // direção = (sin h, 0, -cos h); direita = (cos h, 0, sin h).
  // Com a bike num caminho errado (detour), as distâncias em volta de state.s passam a ser medidas nele: câmera, sombra e robô enxergam o chão
  // em que ela está de verdade, sem saber de bifurcações.
  sample(s, out = {}) {
    const d = this.detour; if (!d || Math.abs(s - d.s) > 60) return this.raw(s, out);
    const b = d.branch, q = d.bs + s - d.s, L = b.track.length;
    if (q < 0) this.raw(b.at + q, out); else if (q > L && b.join != null) this.raw(b.join + q - L, out); else b.track.raw(q, out);
    out.s = s; return out;
  }
  raw(s, out = {}) {
    const N = this.nodes;
    s = Math.max(0, Math.min(this.length, s));
    let lo = 0, hi = N.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (N[m].s <= s) lo = m; else hi = m; }
    const a = N[lo], b = N[hi], f = b.s > a.s ? (s - a.s) / (b.s - a.s) : 0;
    Object.assign(out, a);
    out.s = s;
    out.x = a.x + (b.x - a.x) * f; out.y = a.y + (b.y - a.y) * f; out.z = a.z + (b.z - a.z) * f;
    out.heading = a.heading + (b.heading - a.heading) * f;
    out.slope = b.s > a.s ? (b.y - a.y) / (b.s - a.s) : 0;
    out.ground = a.type !== 'gap';
    return out;
  }
  // Posição no mundo para (s, deslocamento lateral).
  point(s, lat = 0, out = {}) {
    const n = this.sample(s, TMP);
    out.x = n.x + Math.cos(n.heading) * lat; out.y = n.y; out.z = n.z + Math.sin(n.heading) * lat;
    return out;
  }
  // (s, lateral) do ponto do mundo mais perto da distância `s`
  project(x, z, s, out = {}) {
    const n = PRJ;
    for (let i = 0; i < 8; i++) {
      this.raw(s, n); const dx = x - n.x, dz = z - n.z, al = dx * Math.sin(n.heading) - dz * Math.cos(n.heading); out.lat = dx * Math.cos(n.heading) + dz * Math.sin(n.heading);
      const c = this.sections[n.section], k = c.angle ? c.angle * Math.PI / 180 / c.length : 0, q = Math.max(0, Math.min(this.length, s + al / Math.max(.4, 1 - out.lat * k)));
      out.off = al; if (Math.abs(q - s) < 1e-4) break; s = q;
    }
    out.s = s; return out;
  }
  // Caminho errado que sai da pista em `at` (mesma posição e rumo) e, se `join` existir, volta a ela nessa distância.
  // open/merge = até onde os dois pisos ainda se tocam na saída/na volta, em cada caminho; `side` = lado da pista para onde ele abre (+ = direita).
  addBranch({ id, at, join = null, sections, ...o }) {
    const n = this.raw(at, {}), track = new Track(sections, { startY: n.y, startPos: [n.x, n.z], startHeading: n.heading }), b = { id, at, join, track, ...o }, p = {}, q = {};
    const apart = (from, dir, main) => { let g = main; for (let d = 0; d < track.length; d += .25) { const s = from + dir * d; track.raw(s, q); this.project(q.x, q.z, g, p); g = p.s; this.raw(p.s, PRJ); if (Math.abs(p.lat) > PRJ.width / 2 + q.width / 2 + .24 || Math.abs(PRJ.y - q.y) > .3) return { b: d, m: Math.abs(p.s - main), side: Math.sign(p.lat) }; } throw new Error('caminho errado colado na pista: ' + id); };
    const a = apart(0, 1, at); b.open = a.b; b.openM = a.m; b.side = a.side;
    if (join != null) { const z = apart(track.length, -1, join); b.merge = z.b; b.mergeM = z.m; }
    this.branches.push(b); return b;
  }
  checkpointBefore(s) { let c = 0; for (const k of this.checkpoints) if (k <= s) c = k; return c; }
}

const TMP = {}, PRJ = {};

// altura relativa dentro do trecho, t em 0..1
function profile(c, t) {
  const drop = c.drop || 0, rise = c.rise || 0;
  if (c.type === 'ramp') return rise * t * t - drop * t;           // lábio inclinado para cima
  if (c.type === 'gap') return -drop * t;                          // sem chão: só liga as alturas
  if (c.type === 'stairs') { const n = Math.max(1, Math.round(c.length / 0.8)); return -drop * Math.min(1, Math.floor(t * n + 1e-6) / n); }
  if (c.type === 'landing') return -drop * (1 - (1 - t) * (1 - t)); // começa íngreme e assenta
  return -drop * t;
}

// Folga lateral medida no cenário desenhado (levels/sides.js): para cada nó da pista e cada faixa de altura, a que distância do eixo está a
// primeira coisa sólida de cada lado (faixa 0 começa 0,3 m acima do chão). É daqui que sai a colisão com redes, grades, fitas, colchões, paredes, pilares e fachadas, no chão e no ar.
export const SIDE_BAND = .35, SIDE_UNIT = .04;
export class Sides {
  constructor(track, bytes, pos) { // por nó: nº de faixas guardadas (0 = tudo livre), 1ª faixa, depois (esq, dir) por faixa
    this.track = track; this.b = bytes; this.off = new Uint32Array(track.nodes.length); for (let i = 0; i < track.nodes.length; i++) { this.off[i] = pos; pos += bytes[pos] ? 2 + bytes[pos] * 2 : 1; } this.end = pos;
  }
  node(s) { const N = this.track.nodes; let lo = 0, hi = N.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (N[m].s <= s) lo = m; else hi = m; } return s - N[lo].s < N[hi].s - s ? lo : hi; }
  base(s) { const i = this.node(s), n = this.track.nodes[i], c = this.track.sections[n.section]; return sideBase(c, n); }
  at(s, sg, lo, hi) {
    const o = this.off[this.node(s)], n = this.b[o]; if (!n) return Infinity;
    const f = this.b[o + 1], a = Math.max(0, Math.floor((lo - .3) / SIDE_BAND + .3) - f), z = Math.min(n - 1, Math.floor((hi - .3) / SIDE_BAND - 1e-6) - f); let m = 255;
    for (let k = a; k <= z; k++) m = Math.min(m, this.b[o + 2 + k * 2 + (sg > 0 ? 1 : 0)]); return m === 255 ? Infinity : m * SIDE_UNIT;
  }
}
// altura zero das faixas: o chão; no vão, a mais baixa das bordas menos a folga do pouso curto
export const sideBase = (c, n) => c.type === 'gap' ? Math.min(c.y0, c.y1) - 3 : n.y;
export const sideHash = (track) => { let h = 2166136261; for (const t of [track, ...track.branches.map((b) => b.track)]) for (const n of t.nodes) for (const v of [n.x, n.y, n.z, n.width]) h = Math.imul(h ^ Math.round(v * 50 + .00137), 16777619); return h >>> 0; };
// liga a tabela a cada caminho; false = o arquivo é de outro traçado
export function attachSides(track, buf) {
  const u = new Uint8Array(buf), v = new DataView(u.buffer, u.byteOffset); if (u.length < 8 || v.getUint32(0, true) !== sideHash(track)) return false;
  let p = 8; for (const t of [track, ...track.branches.map((b) => b.track)]) { t.sides = new Sides(t, u, p); p = t.sides.end; } return true;
}
