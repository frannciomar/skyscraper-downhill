// Helicópteros vistos de fora, como fontes no espaço. O som viaja: um atraso igual à distância/343 dá o doppler certo de graça.
// Ar come os agudos com a distância; atrás da cabeça e dentro do prédio abafa; perto e chegando de frente entra o baque das pás.
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), C = 343;

export function createHeliSound({ ctx, bank, dest, shot }) {
  const voices = [];
  function voice(i) {
    const G = (v = 0) => { const g = ctx.createGain(); g.gain.value = v; return g; }, v = { out: G(), slap: G(), sum: G(1), lp: ctx.createBiquadFilter(), delay: ctx.createDelay(1.6), pan: ctx.createStereoPanner?.() ?? null, src: null, d: -1, dMin: 1e9, near: false, quiet: 0, rate: i ? 0.965 : 1.05 };
    v.lp.type = 'lowpass'; v.lp.Q.value = 0.4; v.lp.frequency.value = 3000; v.out.connect(v.sum); v.slap.connect(v.sum); v.sum.connect(v.lp).connect(v.delay); if (v.pan) v.delay.connect(v.pan).connect(dest); else v.delay.connect(dest); return v;
  }
  function start(v) { // as duas camadas começam no mesmo ponto do laço: a batida das pás coincide
    const a = bank.get('heliOut'), b = bank.get('rotorSlap'); if (!a || !b) return false; const at = ctx.currentTime + 0.01, off = Math.random() * 0.9 * Math.min(a.duration, b.duration);
    v.src = [[a, v.out], [b, v.slap]].map(([buf, g]) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = v.rate; s.connect(g); s.start(at, off); return s; }); return true;
  }
  return {
    update(dt, craft, camera, { inside = 0, cabin = 0, pause = 1 }) {
      const e = camera.matrixWorld.elements, now = ctx.currentTime, tc = 0.05;
      craft.forEach((h, i) => {
        const v = voices[i] ??= voice(i), dx = h.pos.x - e[12], dy = h.pos.y + 1.2 - e[13], dz = h.pos.z - e[14], d = Math.max(2.5, Math.hypot(dx, dy, dz));
        const right = (dx * e[0] + dy * e[1] + dz * e[2]) / d, front = -(dx * e[8] + dy * e[9] + dz * e[10]) / d, jump = v.d < 0 || Math.abs(d - v.d) > 14, closing = jump || !dt ? 0 : (v.d - d) / dt; v.d = d;
        const wall = clamp(inside * 0.85 + (h.see ? 0 : 0.45)), hid = h.shown || h.see ? 1 : 0.7, g = pause * hid * (1 - 0.72 * wall) * (1 - 0.5 * cabin) * (d < 420 ? 1.05 / (1 + (d / 18) ** 1.35) : 0);
        // baque: forte abaixo de ~20 m e quando a fonte vem na direção do ouvinte
        const slap = g * clamp(1.25 * Math.exp(-((d / 15) ** 2)) + clamp(closing / 26) * 0.55 * Math.exp(-d / 60) + 0.06, 0, 1.6);
        if (g > 0.003) { v.quiet = 0; if (!v.src && !start(v)) return; } else if (v.src && (v.quiet += dt) > 1) { v.src.forEach((s) => { s.stop(); s.disconnect(); }); v.src = null; }
        const T = Math.min(1.6, d / C); if (jump) { v.delay.delayTime.cancelScheduledValues(now); v.delay.delayTime.setValueAtTime(T, now); v.sum.gain.cancelScheduledValues(now); v.sum.gain.setValueAtTime(0, now); v.sum.gain.setTargetAtTime(1, now + 0.02, 0.12); } else v.delay.delayTime.setTargetAtTime(T, now, 0.035);
        v.out.gain.setTargetAtTime(g, now, tc); v.slap.gain.setTargetAtTime(slap, now, 0.03);
        v.lp.frequency.setTargetAtTime(clamp(15000 * Math.exp(-d / 75) * (front < 0 ? 1 + front * 0.45 : 1) * (1 - 0.88 * wall), 320, 15000), now, 0.06); v.pan?.pan.setTargetAtTime(clamp(right * (0.3 + 0.45 * clamp(d / 14)), -0.72, 0.72), now, 0.04);
        // passagem rente: a lufada do rotor chega junto com o ponto mais próximo
        if (jump || d > 25) { v.near = false; v.dMin = 1e9; }
        if (d < 13 && !v.near) { if (d < v.dMin) v.dMin = d; else if (d > v.dMin + 0.25) { v.near = true; const k = clamp(1.3 - v.dMin / 13); shot('gust', { g: 0.25 + 0.5 * k, rate: 0.78 }); shot('whoosh', { g: 0.3 + 0.55 * k, rate: 0.55, pan: right * 0.6 }); } }
      });
    },
    voices,
  };
}
