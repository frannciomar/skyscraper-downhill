// Pista = lista de trechos (feita pela fase) amostrada em nós a cada STEP metros.
// Trecho: { type:'straight'|'turn'|'stairs'|'ramp'|'gap'|'landing', length, drop=0, rise=0, angle=0 (graus, + = direita),
//           radius, width=4 (largura TOTAL), surface='concrete'|'wood'|'metal'|'carpet'|'dirt'|'stone'|'sand',
//           zone='outside'|'inside'|'sky', walls=false, speed (m/s de projeto, só em gap), checkpoint=false, tag }
// drop = quanto desce ao longo do trecho; rise = quanto sobe (rampa de salto).
export const STEP = 0.5;

export class Track {
  constructor(sections, { startY = 500, startPos = [0, 0], startHeading = 0 } = {}) {
    this.sections = sections;
    this.nodes = [];
    this.checkpoints = [0];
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
  sample(s, out = {}) {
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
    const n = this.sample(s);
    out.x = n.x + Math.cos(n.heading) * lat; out.y = n.y; out.z = n.z + Math.sin(n.heading) * lat;
    return out;
  }
  checkpointBefore(s) { let c = 0; for (const k of this.checkpoints) if (k <= s) c = k; return c; }
}

// altura relativa dentro do trecho, t em 0..1
function profile(c, t) {
  const drop = c.drop || 0, rise = c.rise || 0;
  if (c.type === 'ramp') return rise * t * t - drop * t;           // lábio inclinado para cima
  if (c.type === 'gap') return -drop * t;                          // sem chão: só liga as alturas
  if (c.type === 'stairs') { const n = Math.max(1, Math.round(c.length / 0.8)); return -drop * Math.min(1, Math.floor(t * n + 1e-6) / n); }
  if (c.type === 'landing') return -drop * (1 - (1 - t) * (1 - t)); // começa íngreme e assenta
  return -drop * t;
}
