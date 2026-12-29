// Validação de saltos para quem constrói fases. Uso e campos: README.md
import { Ground, speedProfile, flight, netAccel, TUNE, clamp } from './dynamics.js';

const r2 = (x) => Number.isFinite(x) ? Math.round(x * 100) / 100 : x;

export function analyzeJumps(track, { landS = 8, landSpeed = 9 } = {}) {
  const g = new Ground(track), prof = speedProfile(track, g), S = g.sec, out = [];
  // velocidade de quem só segura o dedo desde s0 com v0 (com o freio automático)
  const run = (s, v, end) => {
    let over = 0;
    while (s < end) {
      const m = g.slope(s), cap = prof.cap(s), ds = 0.1, len = ds * Math.sqrt(1 + m * m);
      let a = netAccel(v, m); if (v < prof.req(s)) a += TUNE.boost;
      let v2 = Math.sqrt(Math.max(0.25, v * v + 2 * a * len));
      if (v2 > cap) { over = Math.max(over, v - cap); v2 = Math.max(cap, Math.sqrt(Math.max(0.25, v * v - 2 * TUNE.brakeMax * len))); }
      v = v2; s += ds;
    }
    return { v, over };
  };
  let s = landS, v = landSpeed;
  for (let i = 0; i < S.length; i++) {
    if (S[i].type !== 'gap') continue;
    const c = S[i], w = prof.jumps.get(i), warnings = [];
    const a = run(s, v, c.s0), cp = track.checkpointBefore(c.s0 - 0.01);
    const vRespawn = respawnSpeed(prof, cp, track), b = run(Math.max(cp, 0), vRespawn, c.s0);
    const vUse = Math.min(a.v, prof.cap(c.s0 - 0.01));
    const f = flight(g, i, Math.max(vUse, 0.5));
    const fi = flight(g, i, w.target);
    const next = S[i + 1];
    const alcanca = a.v >= w.vMin * 1.02 && b.v >= w.vMin * 1.02 && f.ok;
    if (!next || next.type === 'gap') warnings.push('nao ha chao depois do vao');
    if (!Number.isFinite(w.vMin)) warnings.push('impossivel em qualquer velocidade');
    else {
      if (a.v < w.vMin * 1.02) warnings.push(`embalo insuficiente: chega a ${r2(a.v)} m/s, minimo ${r2(w.vMin)}`);
      if (b.v < w.vMin * 1.02) warnings.push(`apos respawn em s=${r2(cp)} chega a ${r2(b.v)} m/s, minimo ${r2(w.vMin)}: afaste o checkpoint do vao`);
      if (c.speed && (c.speed < w.vMin * 1.05 || c.speed > w.vMax)) warnings.push(`speed=${c.speed} fora da janela ${r2(w.vMin * 1.05)}..${r2(w.vMax)}; o simulador usa ${r2(w.target)}`);
      if (w.vMax < w.vMin * 1.08) warnings.push('janela estreita (<8%): alongue a recepcao ou incline mais');
      if (fi.impact > TUNE.hardLand) warnings.push(`pancada ${r2(fi.impact)} m/s: recepcao mais inclinada (landing com mais drop)`);
      if (w.target > TUNE.vMaxFlat * 1.15) warnings.push('velocidade acima do teto da bike');
      if (f.ok) {
        const after = f.speed - prof.cap(f.s);
        if (after > 4) warnings.push(`pousa ${r2(after)} m/s acima do seguro para o que vem depois: afaste a curva/salto seguinte`);
      }
    }
    out.push({ section: i, tag: c.tag, s0: r2(c.s0), s1: r2(c.s1), gap: r2(c.length), drop: r2(c.y0 - c.y1), lipDeg: r2(Math.atan(g.lipSlope(i)) * 180 / Math.PI),
      vMin: r2(w.vMin), vIdeal: r2(w.vIdeal), vMax: r2(w.vMax), vTarget: r2(w.target), vAvailable: r2(a.v), vAfterRespawn: r2(b.v),
      airTime: r2(fi.t), landS: r2(fi.s), peak: r2(fi.peak), impact: r2(fi.impact ?? NaN), landSpeed: r2(fi.speed ?? NaN),
      tricks: fi.t >= TUNE.trickMinAir, reachable: alcanca, ok: alcanca && warnings.length === 0, warnings });
    if (f.ok) { s = f.s; v = f.speed * 0.93; } else { s = c.s1; v = Math.max(6, vUse); }
  }
  return out;
}

export function respawnSpeed(prof, s, track) {
  return clamp(Math.max(prof.req(s) * 1.04, 6.5), 0, Math.max(3, prof.cap(Math.min(s + 0.5, track.length))));
}

// Arco do salto (centro da bike no chão; a cabeça vai ~1,9 m acima). v omitido = velocidade alvo.
// Devolve [{s, y, t}] até o pouso: use track.point(s) para x/z e deixe 2,6 m livres acima e 0,6 m abaixo.
export function flightPath(track, sectionIndex, v) {
  const g = new Ground(track); v ??= speedProfile(track, g).jumps.get(sectionIndex).target;
  const path = []; flight(g, sectionIndex, v, { path, dt: 1 / 60 }); return path;
}

export function printJumps(track, opts) {
  const J = analyzeJumps(track, opts);
  for (const j of J) console.log(`${j.ok ? 'OK   ' : j.reachable ? 'AVISO' : 'FALHA'} #${j.section} ${j.tag || ''} s=${j.s0} vao ${j.gap} m desce ${j.drop} | v ${j.vMin}/${j.vTarget}/${j.vMax} (chega ${j.vAvailable}, respawn ${j.vAfterRespawn}) | ar ${j.airTime} s, pousa s=${j.landS}, pancada ${j.impact}${j.warnings.length ? '\n        - ' + j.warnings.join('\n        - ') : ''}`);
  return J;
}
