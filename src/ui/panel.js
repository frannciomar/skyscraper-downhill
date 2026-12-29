// Painel digital do guidão: o único menu do jogo. Tela refletiva clara, como a dos ciclocomputadores,
// para ser lida ao sol. Na pista ela escurece e mostra, bem grande, só vidas, combo, pontos e o desafio da vez.
import { THEMES, GAME, MAX_LIVES } from '../core/config.js';
import { fmt } from '../game/score.js';
import { FONT, drawLogo, drawMark, logo, nameLines } from './brand.js';

const W = 1024, H = 768, M = 20, HEAD = 128;
const C = { paper: '#dcdfd6', tile: '#c5c9be', ink: '#14181a', mute: '#535a59', light: '#f2f3ec', dim: '#8d9592', warn: '#b3141f', night: '#0b0e0f', off: '#353c3f', alert: '#e3202f' };

const LEVELS = [
  { id: 'burj', name: 'Burj Khalifa', place: 'Dubai, em obras', art: 'M46 100V74H50V48H54V26H57V2H59V26H62V40H66V60H70V80H74V100Z' },
  { id: 'eiffel', name: 'Torre Eiffel', place: 'Paris', art: 'M30 100C42 78 48 50 57 4H61C70 50 76 78 88 100H76C72 86 66 82 59 82S46 86 42 100ZM46 60H72V65H46Z' },
  { id: 'piramide', name: 'Grande Pirâmide', place: 'Gizé', art: 'M6 100L59 26L112 100ZM59 26L74 100H112Z' },
  { id: 'cristo', name: 'Cristo Redentor', place: 'Rio de Janeiro', art: 'M20 24H52V21A7 7 0 1 1 66 21V24H98V33L70 38L72 76H46L48 38L20 33ZM40 80H78V86H40ZM14 100L38 88H80L104 100Z' },
];
const QUALITY = [['auto', 'Auto'], ['low', 'Baixa'], ['medium', 'Média'], ['high', 'Alta']];
const HOWTO = {
  pista: [['Segure o dedo', 'Pedala', 'hold'], ['Leve para os lados', 'Vira', 'side'], ['Solte a tela', 'Freia', 'lift'],
    ['Puxe para baixo e suba', 'Pula obstáculo', 'down'], ['Suba no fim da rampa', 'Salta mais', 'up'], ['Toque neste painel', 'Pausa', 'panel']],
  ar: [['Arraste para um lado', 'Whip', 'one'], ['Arraste longe e rápido', 'Giro de guidão', 'far'], ['Arraste para cima', 'Superman', 'up'],
    ['Arraste para baixo', 'Tabletop', 'down'], ['Volte o dedo ao centro', 'Recolhe', 'center'], ['Manobra aberta derruba', 'Pouse reto', 'land']],
  pc: [['Espaço ou seta', 'Pedala', ['Espaço', '↑']], ['Setas', 'Vira', ['←', '→']], ['Segure S e solte', 'Pula obstáculo', ['S', '↓']],
    ['Setas durante o salto', 'Manobra', ['←', '↑', '↓', '→']], ['Tecla Esc', 'Pausa', ['Esc']], ['Aperte e arraste', 'Igual ao dedo', 'mouse']],
};
const PAGES = [['pista', 'Na pista'], ['ar', 'No ar'], ['pc', 'Teclado']];
const desktop = matchMedia('(hover: hover) and (pointer: fine)').matches;

const clamp = (v) => Math.max(0, Math.min(1, v));
const time = (s) => {
  if (!Number.isFinite(s)) return '--:--';
  const c = Math.round(s * 100);
  return `${Math.floor(c / 6000)}:${String(Math.floor(c / 100) % 60).padStart(2, '0')},${String(c % 100).padStart(2, '0')}`;
};
const short = (s) => (Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '');

export function createPanel({ THREE, store, music, audio, level, score, onAction }) {
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', { alpha: false });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;

  let theme = THEMES[0], root = 'home', stack = [], data = null, hits = [], dirty = true;
  let clock = 0, press = null, minute = '', scroll = 0, asking = null, askUntil = 0, notice = null, playingWas = false, page = 'pista', lastV = 0, lastDrag = 0;
  let problem = null, grabbed = null, scrub = null, seen = -1, blink = false;

  // Perfil de descida real da fase, desenhado como altimetria.
  const elevation = (() => {
    try {
      const t = level.buildTrack(), n = 160, ys = [];
      for (let i = 0; i <= n; i++) ys.push(t.sample(t.length * i / n).y);
      const hi = Math.max(...ys), lo = Math.min(...ys);
      return ys.map((y) => (y - lo) / (hi - lo || 1));
    } catch { return Array.from({ length: 161 }, (_, i) => 1 - i / 160); }
  })();

  // ---------- desenho ----------
  const rect = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  function text(s, x, y, size, color, { align = 'left', weight = 600, max = W, min = 0.72 } = {}) {
    s = String(s); g.textAlign = align; g.textBaseline = 'alphabetic'; g.fillStyle = color;
    const font = (px) => { g.font = `${weight} ${px}px ${FONT}`; return g.measureText(s).width; };
    let w = font(size);
    if (w > max) {
      w = font(Math.max(size * min, size * max / w));
      if (w > max) { while (s.length > 1 && g.measureText(s + '…').width > max) s = s.slice(0, -1); s = s.trimEnd() + '…'; }
    }
    g.fillText(s, x, y);
  }
  function shape(d, x, y, s, color) { g.save(); g.translate(x, y); g.scale(s, s); g.fillStyle = color; g.fill(new Path2D(d)); g.restore(); }
  const line = (pts, color, w) => { g.strokeStyle = color; g.lineWidth = w; g.lineJoin = 'miter'; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...p) : g.moveTo(...p))); g.stroke(); };
  const on = (x, y, w, h, fn, opt) => { hits.push({ x, y, w, h, fn, sound: 'tap', ...opt }); };
  const isPressed = (id) => press && press.id === id;

  function button(id, x, y, w, h, fn, { dark = false, sound = 'tap' } = {}) {
    const inv = isPressed(id);
    rect(x, y, w, h, inv ? theme.accent : dark ? C.ink : C.tile);
    on(x, y, w, h, fn, { id, sound });
    return inv ? C.ink : dark ? C.light : C.ink;
  }
  function label(id, x, y, w, h, s, fn, opt = {}) {
    const col = button(id, x, y, w, h, fn, opt);
    text(s, x + w / 2, y + h / 2 + (opt.size || 60) * 0.35, opt.size || 60, col, { align: 'center', max: w - 36 });
  }
  function header(title) {
    line([[78, 34], [44, 66], [78, 98]], C.ink, 13);
    text(title, 124, 88, 68, C.ink, { weight: 700, max: 560 });
    on(0, 0, 560, HEAD + 14, back, { sound: 'back' });
  }
  function profile(x, y, w, h, fill, edge) {
    const n = elevation.length - 1;
    g.beginPath(); g.moveTo(x, y + h);
    elevation.forEach((e, i) => g.lineTo(x + w * i / n, y + h - 10 - e * (h - 10)));
    g.lineTo(x + w, y + h); g.closePath(); g.fillStyle = fill; g.fill();
    if (edge) line(elevation.map((e, i) => [x + w * i / n, y + h - 10 - e * (h - 10)]), edge, 6);
  }
  function slider(x, y, w, h, value, set, id) {
    const mid = y + h / 2, kx = x + 22 + (w - 44) * clamp(value);
    rect(x, mid - 11, w, 22, C.tile); rect(x, mid - 11, kx - x, 22, C.ink);
    rect(kx - 22, mid - 42, 44, 84, C.ink); rect(kx - 11, mid - 31, 22, 62, theme.accent);
    const to = (px) => { set(clamp((px - x - 22) / (w - 44))); dirty = true; };
    on(x - 20, y, w + 40, h, to, { id, slide: to, sound: 'tap' });
  }
  // volume com nome: o mesmo controle na Música e nos Ajustes
  function volumeRow(name, y, h, value, set, id) {
    text(name, M + 8, y + h / 2 + 18, 52, C.ink, { weight: 700, max: 224 });
    slider(276, y, W - 276 - M - 8, h, value, set, id);
  }
  const volumes = (y, h) => {
    volumeRow('Música', y, h, music.volume ?? 1, (v) => music.setVolume?.(v), 'mvol');
    volumeRow('Ambiente', y + h, h, audio.volume ?? 1, (v) => audio.setVolume?.(v), 'svol');
  };
  // linha do tempo: arrastar mostra o ponto escolhido; a música só pula quando o dedo solta
  function timeline(y, h) {
    const d = music.duration || current()?.duration || 0, live = music.position || 0, pos = scrub != null ? scrub * d : live, x = 176, w = W - 2 * x, mid = y + h / 2;
    text(short(pos), M + 4, mid + 18, 50, scrub != null ? C.warn : C.ink, { weight: 700, max: 146 });
    text(d ? short(d) : '--:--', W - M - 4, mid + 18, 50, C.mute, { align: 'right', weight: 700, max: 146 });
    const k = d ? clamp(pos / d) : 0, kx = x + 22 + (w - 44) * k;
    rect(x, mid - 18, w, 36, C.tile); rect(x, mid - 18, kx - x, 36, C.ink); rect(kx - 22, mid - 46, 44, 92, C.ink); rect(kx - 11, mid - 35, 22, 70, theme.accent);
    if (!d) return;
    const at = (px) => clamp((px - x - 22) / (w - 44));
    on(x - 30, y, w + 60, h, (px) => music.seek?.(at(px) * d), { id: 'seek', slide: (px) => { scrub = at(px); dirty = true; }, drop: () => { if (scrub != null) music.seek?.(scrub * d); scrub = null; dirty = true; } });
  }
  const HEART = 'M50 92L8 48C-12 24 12-6 38 8Q46 13 50 22Q54 13 62 8C88-6 112 24 92 48Z';
  function hearts(x, y, size, step, n, full, empty, lost = -1) {
    for (let i = 0; i < MAX_LIVES; i++) shape(HEART, x + i * step, y, size / 100, i < n ? full : i === lost && blink ? C.light : empty);
  }

  // ---------- ícones dos blocos da tela inicial ----------
  const icon = {
    fases(x, y, c) { shape(LEVELS[0].art, x - 24, y, 0.92, c); shape(LEVELS[2].art, x + 26, y + 30, 0.62, c); },
    musica(x, y, c) { shape('M30 0L84 -10V62A17 13 0 1 1 72 50V16L42 22V74A17 13 0 1 1 30 62Z', x + 4, y + 12, 1, c); },
    temas(x, y) { [theme.accent, C.ink, theme.accent2].forEach((k, i) => shape('M22 0H48L26 88H0Z', x + i * 32, y + 4, 1, k)); },
    desafios(x, y, c) { shape('M12 0H24V88H12ZM24 4H90L74 27L90 50H24Z', x, y, 1, c); },
    como(x, y, c) { g.lineWidth = 13; g.strokeStyle = c; g.beginPath(); g.arc(x + 46, y + 28, 24, Math.PI * 0.95, Math.PI * 2.35); g.lineTo(x + 46, y + 64); g.stroke(); rect(x + 39, y + 74, 14, 14, c); },
    ajustes(x, y, c) { [[18, 62], [48, 24], [78, 74]].forEach(([dy, dx]) => { rect(x, y + dy - 4, 96, 8, c); rect(x + dx - 10, y + dy - 15, 20, 30, c); }); },
  };

  // ---------- telas ----------
  let metres = 0;
  const BUILD = `${GAME.stage} · BUILD ${GAME.build}`;
  const foot = () => {
    if (!score.best) { text(BUILD, W / 2, 736, 46, C.mute, { align: 'center', weight: 700 }); return; }
    text(`Recorde ${fmt(score.best)}`, M + 8, 736, 50, C.ink, { weight: 700, max: 560 }); text(BUILD, W - M - 8, 736, 40, C.mute, { align: 'right', weight: 700, max: 390 });
  };
  const screens = {
    // A caminho do prédio: ainda não dá para saltar.
    approach() {
      if (!drawLogo(g, M + 40, 40, W - 2 * M - 80, C.ink)) text('SKYSCRAPER', W / 2, 150, 110, C.ink, { align: 'center', weight: 800 });
      rect(M, 320, W - 2 * M, 250, C.ink);
      text('A caminho do salto', W / 2, 408, 62, C.light, { align: 'center', weight: 800, max: W - 90 });
      text(`${metres} m`, W / 2, 530, 112, theme.accent, { align: 'center', weight: 800 });
      text('Toque no painel: menu', W / 2, 662, 62, C.ink, { align: 'center', max: W - 60 });
      foot();
    },
    // Painel visto de cima da bike, antes da largada: o menu só abre quando tocam nele.
    standby() {
      if (!drawLogo(g, M + 40, 40, W - 2 * M - 80, C.ink)) text('SKYSCRAPER', W / 2, 150, 110, C.ink, { align: 'center', weight: 800 });
      rect(M, 320, W - 2 * M, 250, C.ink);
      text(desktop ? 'Segure o mouse' : 'Segure a tela', W / 2, 430, 86, C.light, { align: 'center', weight: 800, max: W - 90 });
      text('para saltar', W / 2, 530, 86, theme.accent, { align: 'center', weight: 800, max: W - 90 });
      text('Toque no painel: menu', W / 2, 662, 62, C.ink, { align: 'center', max: W - 60 });
      foot();
    },
    home() {
      if (!drawLogo(g, M + 2, 10, 346, C.ink)) {
        const [a, b] = nameLines();
        drawMark(g, M + 4, 16, 78, C.ink);
        text(a, 122, 46, 36, C.ink, { weight: 800 }); text(b, 122, 78, 28, C.mute);
      }
      minute = now(); text(minute, W - M - 4, 74, 62, C.ink, { align: 'right' });

      const y = 100, h = 262, inv = isPressed('jump');
      rect(M, y, W - 2 * M, h, inv ? theme.accent : C.ink);
      g.save(); g.beginPath(); g.rect(M, y, W - 2 * M, h); g.clip();
      profile(M, y + 34, W - 2 * M, h - 34, inv ? C.ink : theme.accent);
      g.restore();
      // Título na parte vazia da altimetria (à direita, onde a pista já desceu)
      const col = inv ? C.ink : C.light;
      text('Saltar', W - M - 34, y + 100, 108, col, { align: 'right', weight: 800 });
      text(score.best ? `Recorde ${fmt(score.best)}` : level?.name || LEVELS[0].name, W - M - 34, y + 152, 44, col, { align: 'right', max: 470 });
      on(M, y, W - 2 * M, h, jump, { id: 'jump', sound: 'start' });

      const w = (W - 2 * M - 28) / 3, th = 179;
      [['fases', 'Fases'], ['musica', 'Música'], ['desafios', 'Desafios'], ['temas', 'Temas'], ['ajustes', 'Ajustes'], ['como', 'Ajuda']].forEach(([id, name], i) => {
        const x = M + (i % 3) * (w + 14), ty = y + h + 14 + Math.floor(i / 3) * (th + 14);
        const c = button(id, x, ty, w, th, () => { if (id === 'como') page = desktop ? 'pc' : 'pista'; go(id); });
        icon[id](x + w / 2 - 48, ty + 20, c);
        text(name, x + w / 2, ty + 160, 56, c, { align: 'center', weight: 700, max: w - 24 });
      });
    },

    desafios() {
      header('Desafios');
      const all = score.list, n = Math.max(1, Math.ceil(all.length / 6)); scroll = ((scroll % n) + n) % n;
      text(`${all.filter((c) => score.ever.has(c.id)).length} de ${all.length} feitos`, W - M - 8, 84, 50, C.mute, { align: 'right', weight: 700, max: 400 });
      const w = (W - 2 * M - 14) / 2, h = 154;
      all.slice(scroll * 6, scroll * 6 + 6).forEach((c, i) => {
        const x = M + (i % 2) * (w + 14), y = HEAD + Math.floor(i / 2) * (h + 12), ok = score.ever.has(c.id), col = ok ? C.light : C.ink;
        rect(x, y, w, h, ok ? C.ink : C.tile);
        text(c.text, x + 26, y + 62, 54, col, { weight: 700, max: w - (ok ? 120 : 50) }); if (ok) line([[x + w - 84, y + 46], [x + w - 64, y + 66], [x + w - 30, y + 26]], theme.accent, 11);
        text(c.place, x + 26, y + 104, 36, ok ? C.light : C.mute, { max: w - 50 }); text(`${fmt(c.pts)} pontos`, x + 26, y + 140, 32, ok ? theme.accent2 : C.mute, { weight: 700 });
      });
      label('more', M, 628, W - 2 * M, 122, `Ver mais (${scroll + 1} de ${n})`, () => { scroll++; }, { size: 56 });
    },

    fases() {
      header('Fases');
      const w = (W - 2 * M - 14) / 2, h = (H - HEAD - M - 14) / 2;
      LEVELS.forEach((l, i) => {
        const x = M + (i % 2) * (w + 14), y = HEAD + (i >> 1) * (h + 14), open = l.id === 'burj', inv = open && isPressed(l.id);
        rect(x, y, w, h, inv ? theme.accent : open ? C.ink : C.tile);
        const ghost = notice?.id === l.id;
        shape(l.art, x + w - 196, y + 16, 1.45, inv ? C.ink : open ? theme.accent : ghost ? C.mute : '#a9aea3');
        const c = inv ? C.ink : open ? C.light : C.ink;
        text(l.name, x + 28, y + h - 76, 56, c, { weight: 700, max: w - 56 });
        text(l.place, x + 28, y + h - 30, 38, open ? c : C.mute, { max: w - 56 });
        text(open ? 'Saltar' : 'Em breve', x + 28, y + 62, 40, inv ? C.ink : open ? theme.accent2 : C.mute, { weight: 700 });
        on(x, y, w, h, open ? jump : () => { notice = { id: l.id, until: clock + 0.6 }; }, { id: l.id, sound: open ? 'start' : 'tap' });
      });
    },

    musica() {
      header('Música');
      const list = music.tracks || [], cur = current();
      if (!list.length) {
        text('Desça ouvindo as suas músicas', W / 2, 206, 60, C.ink, { align: 'center', weight: 700, max: W - 80 });
        text(problem?.text || 'Escolha uma ou várias deste aparelho', W / 2, 264, 42, problem ? C.warn : C.mute, { align: 'center', max: W - 80 });
        label('pick', M, 300, W - 2 * M, 160, 'Escolher músicas', () => music.pick?.(), { dark: true, size: 74 });
        volumes(478, 140);
        return;
      }
      const chosen = list.filter((t) => t.selected).length;
      label('list', 610, 8, W - M - 610, 112, `Lista (${chosen})`, () => { scroll = 0; go('lista'); }, { size: 52 });
      if (problem) text(problem.text, M + 8, 186, 46, C.warn, { max: W - 2 * M - 16, min: 0.8 });
      else text(cur?.name || (chosen ? 'Pronto para tocar' : 'Marque músicas na lista'), M + 8, 188, 58, C.ink, { weight: 700, max: W - 2 * M - 16 });
      timeline(206, 122);

      const y = 338, h = 158, gap = 12, mid = 232, s = (W - 2 * M - mid - 4 * gap) / 4, cy = y + h / 2;
      let x = M, c = button('prev', x, y, s, h, () => music.prev?.());
      shape('M0 0H12V80H0ZM74 0V80L16 40Z', x + s / 2 - 37, cy - 40, 1, c); x += s + gap;
      const leap = (id, d) => { const k = button(id, x, y, s, h, () => music.skip?.(d)); text(d < 0 ? '−10' : '+10', x + s / 2, cy + 14, 72, k, { align: 'center', weight: 800 }); text('segundos', x + s / 2, cy + 56, 32, k, { align: 'center', max: s - 16 }); x += s + gap; };
      leap('back10', -10);
      c = button('play', x, y, mid, h, () => music.playPause?.(), { dark: true });
      if (music.playing) { rect(x + mid / 2 - 40, cy - 48, 28, 96, c); rect(x + mid / 2 + 12, cy - 48, 28, 96, c); } else shape('M0 0L92 52L0 104Z', x + mid / 2 - 38, cy - 52, 1, c);
      x += mid + gap; leap('fwd10', 10);
      c = button('next', x, y, s, h, () => music.next?.());
      shape('M0 0V80L58 40ZM62 0H74V80H62Z', x + s / 2 - 37, cy - 40, 1, c);
      volumes(506, 128);
    },

    lista() {
      const list = music.tracks || [], cur = current(), rowH = 150;
      const view = H - HEAD, limit = Math.max(0, list.length * rowH - view + M);
      scroll = Math.max(0, Math.min(limit, scroll));
      on(0, HEAD, W, view, null, { list: true });
      list.forEach((t, i) => {
        const y = HEAD + i * rowH - scroll;
        if (y > H || y + rowH < HEAD) return;
        const ask = asking === t.id, top = Math.max(HEAD, y), hh = Math.min(H, y + rowH) - top;
        rect(M, y + 2, W - 2 * M, rowH - 8, t === cur ? '#b4b9ad' : C.tile);
        g.lineWidth = 7; g.strokeStyle = C.ink; g.strokeRect(M + 34, y + 46, 54, 54);
        if (t.selected) { rect(M + 34, y + 46, 54, 54, C.ink); line([[M + 46, y + 74], [M + 57, y + 86], [M + 77, y + 60]], theme.accent, 9); }
        const nameW = ask ? 470 : 690;
        text(t.name, M + 122, y + 70, 48, t.selected ? C.ink : C.mute, { max: nameW, min: 0.9 });
        text(`${short(t.duration)}${t.broken ? '  Não tocou' : t === cur && music.playing ? '  Tocando' : ''}`, M + 122, y + 116, 36, C.mute);
        on(M, top, W - 2 * M - 150, hh, () => { asking = null; music.toggle?.(t.id); });
        if (ask) {
          rect(W - M - 340, y + 2, 340, rowH - 8, C.warn);
          text('Remover', W - M - 170, y + 90, 54, C.light, { align: 'center' });
          on(W - M - 340, top, 340, hh, () => { asking = null; music.remove?.(t.id); });
        } else {
          line([[W - M - 92, y + 54], [W - M - 54, y + 92]], C.mute, 9); line([[W - M - 54, y + 54], [W - M - 92, y + 92]], C.mute, 9);
          on(W - M - 150, top, 150, hh, () => { asking = t.id; askUntil = clock + 4; });
        }
      });
      if (!list.length) text('Nenhuma música', W / 2, 440, 56, C.mute, { align: 'center' });
      if (limit > 0) rect(W - 10, HEAD + scroll / (limit + view) * view, 6, view * view / (limit + view), C.ink);
      rect(0, 0, W, HEAD, C.paper);
      header('Lista');
      const sh = !!music.shuffle, c = button('shuffle', 300, 8, 390, 112, () => music.setShuffle?.(!music.shuffle), { dark: sh });
      text('Aleatória', 324, 82, 50, c, { max: 220 }); toggle(562, 37, sh);
      label('add', 704, 8, W - M - 704, 112, 'Adicionar', () => music.pick?.(), { size: 52, dark: true });
    },

    temas() {
      header('Temas');
      const w = (W - 2 * M - 28) / 3, h = (H - HEAD - M - 14) / 2;
      THEMES.forEach((t, i) => {
        const x = M + (i % 3) * (w + 14), y = HEAD + Math.floor(i / 3) * (h + 14), sel = t.id === theme.id;
        rect(x, y, w, h, sel ? C.ink : C.tile);
        // amostra: a tarja da manga com a segunda cor cortando
        g.save(); g.beginPath(); g.rect(x + 12, y + 12, w - 24, h - 104); g.clip();
        rect(x, y, w, h, t.accent);
        g.fillStyle = t.accent2; g.beginPath(); g.moveTo(x + w * 0.58, y); g.lineTo(x + w * 0.8, y); g.lineTo(x + w * 0.5, y + h); g.lineTo(x + w * 0.28, y + h); g.fill();
        g.restore();
        text(t.name, x + 24, y + h - 30, 54, sel ? C.light : C.ink, { weight: 700, max: w - 110 });
        if (sel) line([[x + w - 78, y + h - 50], [x + w - 60, y + h - 32], [x + w - 28, y + h - 70]], C.light, 10);
        on(x, y, w, h, () => onAction({ type: 'theme', id: t.id }));
      });
    },

    ajustes() {
      header('Ajustes');
      text(BUILD, W - M - 4, 82, 40, C.mute, { align: 'right', weight: 700 });
      volumes(132, 112);
      text('Qualidade da imagem', M + 8, 392, 46, C.ink);
      const q = store.get('quality', 'auto'), w = (W - 2 * M - 42) / 4;
      QUALITY.forEach(([id, name], i) => {
        const x = M + i * (w + 14), sel = q === id;
        rect(x, 414, w, 150, sel ? C.ink : C.tile);
        text(name, x + w / 2, 508, 56, sel ? theme.accent2 : C.ink, { align: 'center', weight: 700, max: w - 24 });
        on(x, 414, w, 150, () => { store.set('quality', id); onAction({ type: 'quality', id }); });
      });
      label('how', M, 584, W - 2 * M, 164, 'Como jogar', () => { page = desktop ? 'pc' : 'pista'; go('como'); }, { size: 62 });
    },

    como() {
      const first = data?.first, tw = 276;
      line([[78, 34], [44, 66], [78, 98]], C.ink, 13);
      on(0, 0, 130, HEAD + 14, back, { sound: 'back' });
      PAGES.forEach(([id, name], i) => {
        const x = 148 + i * (tw + 14), sel = page === id;
        rect(x, 8, tw, 106, sel ? C.ink : C.tile);
        text(name, x + tw / 2, 80, 54, sel ? C.light : C.ink, { align: 'center', max: tw - 24 });
        on(x, 0, tw, HEAD, () => { page = id; });
      });
      const w = (W - 2 * M - 28) / 3, foot = first ? 164 : 0, h = (H - HEAD - M - 14 - foot) / 2;
      HOWTO[page].forEach(([how, what, kind], i) => {
        const x = M + (i % 3) * (w + 14), y = HEAD + Math.floor(i / 3) * (h + 14), k = first ? 0.72 : 1;
        rect(x, y, w, h, C.tile);
        if (Array.isArray(kind)) keys(kind, x + w / 2, y + (h - 104) / 2 + 4, k);
        else gesture(kind, x + w / 2, y + (h - 104) / 2 + 4, k);
        text(what, x + w / 2, y + h - 56, 54, C.ink, { align: 'center', weight: 700, max: w - 24 });
        text(how, x + w / 2, y + h - 18, 36, C.mute, { align: 'center', max: w - 20 });
      });
      if (first) {
        const last = page === 'ar';
        label('go' + last, M, H - M - 150, W - 2 * M, 150, last ? 'Saltar' : 'Ver manobras no ar', last ? start : () => { page = 'ar'; }, { dark: true, size: 76, sound: last ? 'start' : 'tap' });
      }
    },

    pause() {
      text('Pausa', M + 8, 92, 80, C.ink, { weight: 800 });
      hearts(W - M - 326, 18, 88, 112, score.lives, C.alert, C.tile);
      const c = button('resume', M, 120, W - 2 * M, 300, () => act({ type: 'resume' }), { dark: true, sound: 'start' });
      shape('M0 0L92 52L0 104Z', 130, 218, 1, c === C.ink ? C.ink : theme.accent);
      text('Continuar', 266, 276, 112, c, { weight: 800, max: 690 });
      text(`${fmt(score.points)} pontos${score.mult > 1 ? `, combo x${score.mult}` : ''}`, 266, 352, 54, c, { max: 690 });
      const w = (W - 2 * M - 14) / 2;
      label('restart', M, 434, W - 2 * M, 150, 'Voltar ao helicóptero', () => act({ type: 'restart' }), { size: 60, sound: 'back' });
      label('pm', M, 598, w, 150, 'Som e música', () => go('musica'), { size: 60 });
      label('pa', M + w + 14, 598, w, 150, 'Ajustes', () => go('ajustes'), { size: 60 });
    },

    finish() {
      const r = data || {}, record = r.record ?? (r.best == null || r.time <= r.best);
      result(r, r.recordPoints ? 'Novo recorde' : 'Chegou', false, [[time(r.time), record ? 'Melhor tempo' : 'Tempo']]);
      const w = (W - 2 * M - 14) / 2;
      label('jump2', M, 580, w + 90, 168, 'Saltar de novo', start, { dark: true, size: 72, sound: 'start' });
      label('homeb', M + w + 104, 580, w - 90, 168, 'Início', () => act({ type: 'restart' }), { size: 62, sound: 'back' });
    },

    // terceiro tombo: já dentro do helicóptero, com o resumo do que valeu
    gameover() {
      const r = data || {};
      result(r, 'Fim de jogo', true, [[`${Math.round((r.reached || 0) * 100)}%`, 'Da descida']]);
      const w = (W - 2 * M - 14) / 2;
      label('again', M, 580, w + 90, 168, 'Tentar de novo', start, { dark: true, size: 72, sound: 'start' });
      label('gmus', M + w + 104, 580, w - 90, 168, 'Música', () => go('musica'), { size: 62 });
    },

    // Lido de relance, com uns 90 px de largura na tela do celular: três faixas, cada uma com uma coisa só.
    ride() {
      const m = score.message, L = score.lives;
      rect(0, 0, W, H, C.night);
      if (m?.kind === 'crash') { // tombo: a tela inteira vira o aviso
        rect(0, 0, W, H, C.alert);
        hearts(62, 40, 270, 315, L, C.light, '#7c0f18');
        text(L > 0 ? '−1 vida' : 'Fim de jogo', W / 2, 560, 236, C.light, { align: 'center', weight: 800, max: W - 60, min: 0.5 });
        text(L > 0 ? (L === 1 ? 'Resta 1 vida' : `Restam ${L} vidas`) : '3 tombos', W / 2, 716, 128, C.light, { align: 'center', weight: 700, max: W - 60, min: 0.5 });
        return;
      }
      hearts(26, 26, 176, 194, L, L === 1 ? theme.accent2 : C.alert, C.off, m?.kind === 'lives' ? L : -1);
      const k = score.mult, hot = k > 1;
      rect(640, 16, 368, 200, hot ? theme.accent : C.off); text(`x${k}`, 824, 178, 184, hot ? C.ink : C.dim, { align: 'center', weight: 800, max: 340 });

      const hit = m?.kind === 'jump' || m?.kind === 'done', flood = hit && (m.kind === 'done' || m.hot);
      if (flood) rect(0, 236, W, H - 236, m.kind === 'done' ? theme.accent2 : theme.accent);
      const ink = flood ? C.ink : C.light;
      if (m?.kind === 'lives') { strip(L === 1 ? 'Última vida' : `${L} vidas`, 'De volta ao topo', C.alert); return; }
      if (m?.kind === 'wrong') { strip('Rota errada', 'Combo perdido', C.alert); return; }
      text(hit ? m.big : fmt(score.points), W / 2, 494, 262, ink, { align: 'center', weight: 800, max: W - 50, min: 0.4 });
      if (hit) { text(m.small, W / 2, 704, 170, ink, { align: 'center', weight: 700, max: W - 50, min: 0.5 }); return; }
      if (m?.kind === 'finish') { text('Chegou', W / 2, 706, 180, theme.accent2, { align: 'center', weight: 800 }); return; }
      if (score.challenge) { rect(0, 560, W, 208, theme.accent2); text(score.challenge.text, W / 2, 722, 172, C.ink, { align: 'center', weight: 800, max: W - 50, min: 0.5 }); return; }
      const n = 3, w = (W - 2 * 26 - 2 * 24) / n; // elos do combo até o próximo multiplicador
      for (let i = 0; i < n; i++) rect(26 + i * (w + 24), 610, w, 108, i < score.pips ? theme.accent : C.off);
    },
  };
  function strip(a, b, color) {
    rect(0, 236, W, H - 236, color);
    text(a, W / 2, 500, 226, C.light, { align: 'center', weight: 800, max: W - 50, min: 0.5 }); text(b, W / 2, 694, 134, C.light, { align: 'center', weight: 700, max: W - 50, min: 0.5 });
  }
  // resumo comum à chegada e ao fim de jogo
  function result(r, title, over, first) {
    text(title, M + 8, 92, 76, over ? C.warn : C.ink, { weight: 800, max: 600 });
    hearts(W - M - 326, 18, 88, 112, over ? 0 : r.lives ?? 0, C.alert, C.tile);
    rect(M, 120, W - 2 * M, 290, C.ink); profile(M, 290, W - 2 * M, 120, over ? C.off : theme.accent);
    text(fmt(r.points || 0), W - M - 34, 268, 176, C.light, { align: 'right', weight: 800, max: W - 120, min: 0.5 });
    text(r.recordPoints ? 'pontos, seu recorde' : `pontos. Recorde ${fmt(r.bestPoints || 0)}`, W - M - 34, 334, 50, C.light, { align: 'right', max: W - 120 });
    const cells = [...first, [`${Math.round(r.topJump || 0)} m`, 'Maior salto'], [`x${r.topMult || 1}`, 'Maior combo'], [`${r.done || 0}/${r.total || 0}`, 'Desafios']], w = (W - 2 * M - 42) / 4;
    cells.forEach(([v, n], i) => { const x = M + i * (w + 14); rect(x, 424, w, 142, C.tile); text(v, x + w / 2, 498, 64, C.ink, { align: 'center', weight: 800, max: w - 20, min: 0.6 }); text(n, x + w / 2, 546, 36, C.mute, { align: 'center', max: w - 16 }); });
  }

  function toggle(x, y, v) {
    rect(x, y, 108, 54, v ? theme.accent : C.dim); rect(v ? x + 58 : x + 6, y + 6, 44, 42, v ? C.ink : C.light);
  }

  // Dedo animado sobre a tela do celular
  function gesture(kind, cx, cy, k) {
    const t = (clock % 2) / 2, wave = Math.sin(t * Math.PI * 2);
    let dx = 0, dy = 0, held = true;
    if (kind === 'side') dx = wave * 28;
    if (kind === 'down') dy = -16 + clamp(t * 3) * 42;
    if (kind === 'up') dy = 26 - clamp(t * 5 - 1) * 52;
    if (kind === 'lift') held = t < 0.45;
    if (kind === 'one') dx = clamp(t * 2.5) * 30;
    if (kind === 'far') { const q = clamp(t * 6 - 1); dx = -26 + (q * q * (3 - 2 * q)) * 56; }
    if (kind === 'center') dx = 32 * (1 - clamp(t * 3));
    if (kind === 'panel') { dy = 34; held = t < 0.18; }
    g.save(); g.translate(cx, cy); g.scale(k, k);
    if (kind === 'land') { // bike alinhada com a rampa de recepção
      g.beginPath(); g.moveTo(-96, 10); g.lineTo(96, 62); g.lineTo(96, 76); g.lineTo(-96, 76); g.fillStyle = C.ink; g.fill();
      g.translate(0, -6 - Math.abs(Math.cos(t * Math.PI)) * 26); g.rotate(0.264);
      g.lineWidth = 8; g.strokeStyle = C.ink;
      for (const x of [-42, 42]) { g.beginPath(); g.arc(x, 0, 24, 0, 7); g.stroke(); }
      line([[-42, 0], [-14, -34], [26, -38], [42, 0]], theme.accent, 9); line([[-14, -34], [2, 0], [26, -38]], theme.accent, 9); line([[-42, 0], [2, 0]], theme.accent, 9);
      g.restore(); return;
    }
    if (kind === 'mouse') {
      const mx = wave * 26;
      g.beginPath(); g.ellipse(mx, 0, 46, 66, 0, 0, 7); g.fillStyle = C.paper; g.fill(); g.lineWidth = 8; g.strokeStyle = C.ink; g.stroke();
      g.beginPath(); g.moveTo(mx, -8); g.lineTo(mx - 45, -8); g.ellipse(mx, 0, 46, 66, 0, Math.PI, Math.PI * 1.5); g.closePath(); g.fillStyle = theme.accent; g.fill(); g.stroke();
      line([[mx - 45, -8], [mx + 45, -8]], C.ink, 8);
      g.restore(); return;
    }
    rect(-50, -76, 100, 152, C.ink); rect(-43, -66, 86, 132, C.paper);
    if (kind === 'panel') rect(-24, 18, 48, 34, C.ink);
    if (kind === 'side') { line([[-86, -14], [-100, 0], [-86, 14]], C.ink, 7); line([[86, -14], [100, 0], [86, 14]], C.ink, 7); }
    if (kind === 'down') line([[72, 6], [86, 20], [100, 6]], C.ink, 7);
    if (kind === 'up') line([[72, 10], [86, -4], [100, 10]], C.ink, 7);
    if (kind === 'one' || kind === 'far') line([[86, -14], [100, 0], [86, 14]], C.ink, 7);
    if (kind === 'far') line([[108, -14], [122, 0], [108, 14]], C.ink, 7);
    g.beginPath(); g.arc(dx, dy, held ? 19 : 24, 0, 7);
    if (held) { g.fillStyle = theme.accent; g.fill(); g.lineWidth = 6; g.strokeStyle = C.ink; g.stroke(); }
    else { g.lineWidth = 5; g.strokeStyle = C.dim; g.stroke(); }
    g.restore();
  }

  function keys(list, cx, cy, k) {
    g.save(); g.translate(cx, cy); g.scale(k, k);
    const cap = (name, x, y, w) => {
      rect(x, y, w, 76, C.ink); rect(x + 6, y + 6, w - 12, 58, C.light);
      const a = { '←': [-1, 0], '→': [1, 0], '↑': [0, -1], '↓': [0, 1] }[name], mx = x + w / 2, my = y + 35;
      if (a) line([[mx - a[0] * 8 - a[1] * 17, my - a[1] * 8 - a[0] * 17], [mx + a[0] * 9, my + a[1] * 9], [mx - a[0] * 8 + a[1] * 17, my - a[1] * 8 + a[0] * 17]], C.ink, 9);
      else text(name, mx, y + 50, 42, C.ink, { align: 'center', max: w - 20 });
    };
    if (list.length === 4) { g.scale(0.9, 0.9); cap('↑', -40, -80, 80); cap('←', -126, 2, 80); cap('↓', -40, 2, 80); cap('→', 46, 2, 80); }
    else {
      const ws = list.map((n) => (n.length > 3 ? 158 : n.length > 1 ? 116 : 80)), sum = ws.reduce((a, b) => a + b, 12 * (ws.length - 1));
      let x = -sum / 2; list.forEach((n, i) => { cap(n, x, -38, ws[i]); x += ws[i] + 12; });
    }
    g.restore();
  }

  // ---------- navegação ----------
  const now = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const screen = () => stack[stack.length - 1] || root;
  const current = () => { const c = music.current; return c == null ? null : typeof c === 'object' ? c : (music.tracks || []).find((t) => t.id === c); };
  function go(name) { if (name === 'desafios') scroll = 0; stack.push(name); asking = null; }
  function back() { stack.pop(); asking = null; if (!stack.length && root === 'home') data = null; }
  function act(a) { stack = []; data = null; onAction(a); }
  const start = () => { store.set('howto', true); act({ type: 'start', id: level?.id || 'burj' }); };
  // Na primeira vez o painel ensina os gestos antes do salto (na pista não há texto nenhum).
  function jump() { if (store.get('howto')) start(); else { data = { first: true }; page = desktop ? 'pc' : 'pista'; go('como'); } }

  function draw() {
    hits = []; dirty = false;
    rect(0, 0, W, H, C.paper);
    screens[screen()]();
    texture.needsUpdate = true;
  }
  // Área exata primeiro; depois a mais próxima, com folga para o dedo.
  function find(px, py, test = () => true) {
    let best = null, bd = 26;
    for (let i = hits.length - 1; i >= 0; i--) {
      const h = hits[i]; if (!test(h)) continue;
      const d = Math.hypot(Math.max(h.x - px, 0, px - h.x - h.w), Math.max(h.y - py, 0, py - h.y - h.h));
      if (d === 0) return h;
      if (d < bd) { bd = d; best = h; }
    }
    return best;
  }

  if (!logo.complete) logo.addEventListener('load', () => { dirty = true; });
  music.onChange?.(() => {
    if (music.lastError) { problem = { text: music.lastError, until: clock + 7 }; music.lastError = ''; } // consumido: o mesmo erro pode voltar
    dirty = true;
  });
  draw();

  return {
    texture, canvas,
    get screen() { return screen(); },
    setTheme(t) { theme = t; dirty = true; },
    setScreen(name, d = null) {
      if (!screens[name]) return;
      root = name; stack = []; data = d; press = null; asking = null; grabbed = null; scrub = null; draw();
    },
    /** dedo encostou no painel: segura o controle deslizante até soltar, mesmo que o dedo saia da faixa */
    grab(u, v) { if (dirty) draw(); const h = find(u * W, v * H, (k) => k.slide); grabbed = h ? { slide: h.slide, drop: h.drop } : null; },
    release() { const q = grabbed; grabbed = null; q?.drop?.(); },
    get dragging() { return !!grabbed; },
    tap(u, v) {
      if (dirty) draw();
      const h = find(u * W, v * H, (k) => k.fn);
      if (!h) return;
      audio.ui?.(h.sound);
      if (h.id) press = { id: h.id, until: clock + 0.14 };
      h.fn(u * W); // síncrono: music.pick() depende do gesto do usuário
      draw();
    },
    drag(u, v, dx, dy) {
      if (grabbed) { grabbed.slide(u * W); return; }
      if (dirty) draw();
      const h = find(u * W, v * H, (k) => k.slide || k.list), t = performance.now();
      if (h?.slide) { if (Math.abs(dx) >= Math.abs(dy)) { h.slide(u * W); h.drop?.(); } }
      else if (h?.list && t - lastDrag < 150) { scroll -= (v - lastV) * H; dirty = true; }
      lastV = v; lastDrag = t;
    },
    update(dt, state, distance = 0) {
      clock += dt;
      const s = screen();
      const m = Math.ceil(distance);
      if (m !== metres) { metres = m; if (s === 'approach') dirty = true; }
      if (press && clock > press.until) { press = null; dirty = true; }
      if (notice && clock > notice.until) { notice = null; dirty = true; }
      if (problem && clock > problem.until) { problem = null; dirty = true; }
      if (s === 'musica' && music.playing && Math.floor(clock) !== Math.floor(clock - dt)) dirty = true;
      if (asking != null && clock > askUntil) { asking = null; dirty = true; }
      if (s === 'ride') { // só redesenha quando algo mudou; o coração perdido pisca devagar
        const b = score.message?.kind === 'lives' && Math.floor(clock * 4) % 2 === 0; if (b !== blink) { blink = b; dirty = true; }
        if (score.version !== seen) { seen = score.version; dirty = true; }
        if (dirty) draw(); return;
      }
      if (s === 'como' && Math.floor(clock * 24) !== Math.floor((clock - dt) * 24)) dirty = true;
      if (s === 'home' && Math.floor(clock) !== Math.floor(clock - dt) && now() !== minute) dirty = true;
      if (!!music.playing !== playingWas) { playingWas = !!music.playing; dirty = true; }
      if (dirty) draw();
    },
  };
}
