// Um dedo (ou mouse), e teclado no computador. Encostar = pedala; arrastar é relativo ao ponto do toque.
// state = { down, x (-1..1, + = direita), y (-1..1, + = para baixo), far (0.. distância do toque em cursos), alt, t }
// alt / far só servem para escolher a manobra "grande" (giro de guidão, sem mãos).
const TAP_MS = 260, TAP_PX = 12, DEAD_PX = 3;
const KEYS = { ArrowUp: 'up', KeyW: 'up', Space: 'go', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ShiftLeft: 'alt', ShiftRight: 'alt' };

export function createInput(el, { onDown, onTap, onDrag, onPause, keys = globalThis } = {}) {
  const state = { down: false, x: 0, y: 0, far: 0, alt: false, t: 0 };
  const K = new Set(); let kx = 0, ky = 0;
  let id = null, ax = 0, ay = 0, px = 0, py = 0, sx = 0, sy = 0, t0 = 0, moved = 0;
  Object.assign(el.style, { touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none' });

  // curso do dedo até o guidão no batente: ~17% da largura da tela, entre 52 e 110 px
  const reach = () => Math.max(52, Math.min(110, (el.clientWidth || innerWidth) * 0.17));
  const curve = (d, R) => {
    const k = Math.min(1, Math.max(0, Math.abs(d) - DEAD_PX) / (R - DEAD_PX));
    return Math.sign(d) * (0.55 * k + 0.45 * k * k); // fino no centro, cheio no fim
  };
  function recompute() {
    if (id === null) { state.x = kx; state.y = ky; state.far = 0; state.down = K.has('go') || K.has('up'); state.alt = K.has('alt'); return; }
    const R = reach();
    // o ponto de apoio vai atrás do dedo: inverter a direção responde na hora
    ax = Math.max(px - R, Math.min(px + R, ax)); ay = Math.max(py - R, Math.min(py + R, ay));
    state.x = curve(px - ax, R); state.y = curve(py - ay, R);
    state.far = Math.hypot(px - sx, py - sy) / R; state.down = true; state.alt = false;
  }
  function release() { id = null; state.t = 0; recompute(); }

  el.addEventListener('pointerdown', (e) => {
    if (id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return; // só o primeiro dedo conta
    id = e.pointerId; try { el.setPointerCapture(id); } catch {}
    ax = px = sx = e.clientX; ay = py = sy = e.clientY; t0 = e.timeStamp; moved = 0; state.t = 0;
    recompute(); onDown?.(e.clientX, e.clientY); e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    if (e.pointerId !== id) return;
    const dx = e.clientX - px, dy = e.clientY - py;
    px = e.clientX; py = e.clientY;
    moved = Math.max(moved, Math.hypot(px - sx, py - sy));
    recompute();
    if (moved > TAP_PX) onDrag?.(px, py, dx, dy);
  });
  el.addEventListener('pointerup', (e) => {
    if (e.pointerId !== id) return;
    const tap = e.timeStamp - t0 < TAP_MS && moved <= TAP_PX;
    release();
    if (tap) onTap?.(e.clientX, e.clientY);
  });
  const cancel = (e) => { if (id !== null && (e.pointerId === undefined || e.pointerId === id)) release(); };
  el.addEventListener('pointercancel', cancel);
  el.addEventListener('lostpointercapture', cancel);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  keys.addEventListener?.('blur', (e) => { K.clear(); kx = ky = 0; cancel(e); recompute(); });
  keys.addEventListener?.('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (!e.repeat) onPause?.(); return; }
    const k = KEYS[e.code]; if (!k || e.ctrlKey || e.metaKey) return;
    e.preventDefault(); if (e.repeat) return;
    if (!K.size) onDown?.(); // também destrava o áudio
    K.add(k); recompute();
  });
  keys.addEventListener?.('keyup', (e) => { const k = KEYS[e.code]; if (k) { K.delete(k); recompute(); } });

  return {
    state,
    // chamado a cada passo da física: recentragem suave do dedo; tecla vira curso progressivo
    endStep(dt = 1 / 120) {
      if (id !== null) {
        state.t += dt;
        const R = reach(), rx = Math.abs(px - ax) < R * 0.4 ? 0.7 : 0.12, ry = Math.abs(py - ay) < R * 0.4 ? 0.9 : 0.15;
        ax += (px - ax) * rx * dt; ay += (py - ay) * ry * dt;
      } else {
        const go = (v, t) => { const r = (t === 0 || t * v < 0 ? 9 : 4.5) * dt; return Math.abs(t - v) <= r ? t : v + Math.sign(t - v) * r; };
        kx = go(kx, (K.has('right') ? 1 : 0) - (K.has('left') ? 1 : 0));
        ky = go(ky, (K.has('down') ? 1 : 0) - (K.has('up') ? 1 : 0));
      }
      recompute();
    },
  };
}
