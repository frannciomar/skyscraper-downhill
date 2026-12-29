// Abertura: preto com logo e linha de progresso -> o preto se dissolve -> crédito -> tudo some.
import { GAME } from '../core/config.js';
import { FONT, logo as img, logoSVG } from './brand.js';

const CSS = `
#overlay{position:fixed;inset:0;z-index:10;pointer-events:none;color:#fff;font-family:${FONT}}
#overlay canvas{position:absolute;inset:0;width:100%;height:100%}
#overlay .c{position:absolute;left:50%;top:50%;width:min(76vw,46vh,540px);transform:translate(-50%,-50%)}
#overlay .logo{position:absolute;left:0;right:0;bottom:34px;filter:drop-shadow(0 1px 10px rgba(0,0,0,.55))}
#overlay .logo>*{display:block;width:100%;height:auto;max-height:34vh;object-fit:contain}
#overlay .bar{position:absolute;left:50%;top:0;width:44%;height:1px;margin-left:-22%;background:rgba(255,255,255,.2);overflow:hidden}
#overlay .bar i{display:block;height:100%;background:#fff;transform:scaleX(0);transform-origin:0 50%;transition:transform .35s ease-out}
#overlay .by{position:absolute;left:-14%;right:-14%;top:-.7em;text-align:center;font-size:clamp(14px,min(4.3vw,2.6vh),22px);font-weight:600;letter-spacing:.14em;white-space:nowrap;opacity:0;text-shadow:0 0 2px rgba(0,0,0,.6),0 1px 14px rgba(0,0,0,.75)}
#overlay .err{position:absolute;left:0;right:0;top:28px;text-align:center;font-size:16px;line-height:1.5}
#overlay button{pointer-events:auto;margin-top:14px;padding:14px 26px;border:1px solid #fff;background:none;color:#fff;font:600 16px ${FONT}}`;

const ease = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };

// Ruído suave (fbm) equalizado em 0..1: a ordem em que cada ponto do preto se desfaz.
function dissolveMap(w, h) {
  const out = new Float32Array(w * h);
  let amp = 1;
  for (let cell = w / 2.2; cell > 4; cell /= 2, amp *= 0.42) {
    const gw = Math.ceil(w / cell) + 2, gh = Math.ceil(h / cell) + 2;
    const r = Float32Array.from({ length: gw * gh }, Math.random);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / cell, v = y / cell, i = u | 0, j = v | 0;
      const fx = ease(0, 1, u - i), fy = ease(0, 1, v - j), k = j * gw + i;
      const a = r[k] + (r[k + 1] - r[k]) * fx, b = r[k + gw] + (r[k + gw + 1] - r[k + gw]) * fx;
      out[y * w + x] += (a + (b - a) * fy) * amp;
    }
  }
  const order = Array.from(out.keys()).sort((a, b) => out[a] - out[b]);
  order.forEach((k, i) => { out[k] = i / (order.length - 1); });
  return out;
}

// Roteiro em segundos a partir de reveal()
const T = { bar: [0.25, 0.6], dissolve: [0.6, 3.2], by: [1.9, 2.9], out: [5.3, 6.5] };

export function createIntro(root) {
  const style = document.createElement('style'); style.textContent = CSS; document.head.append(style);
  root.innerHTML = `<canvas></canvas><div class="c"><div class="logo"></div>
<div class="bar" role="progressbar" aria-label="Carregando"><i></i></div><div class="by">UM GAME DE ${GAME.author.toUpperCase()}</div></div>`;
  const $ = (s) => root.querySelector(s);
  const cv = $('canvas'), logo = $('.logo'), bar = $('.bar'), fill = $('.bar i'), by = $('.by');
  const W = 96, H = Math.min(260, Math.max(54, Math.round(W * innerHeight / innerWidth)));
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'); g.fillRect(0, 0, W, H);
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // logo oficial; o tipográfico só entra se a imagem falhar ou demorar
  img.alt = GAME.name;
  const logoReady = new Promise((ok) => {
    const put = () => { if (!logo.firstChild) { if (img.naturalWidth) logo.append(img); else logo.innerHTML = logoSVG(); } ok(); };
    if (img.complete) put();
    else { img.addEventListener('load', put); img.addEventListener('error', put); setTimeout(put, 4000); }
  });

  let shown = 0, revealing = false, map, px;
  function paint(k) {
    if (still) { cv.style.opacity = 1 - k; return; }
    const d = px.data, soft = 0.55, edge = k * (1 + soft);
    for (let i = 0; i < map.length; i++) d[i * 4 + 3] = 255 * ease(edge - soft, edge, map[i]);
    g.putImageData(px, 0, 0);
  }
  function seek(t) {
    bar.style.opacity = 1 - ease(...T.bar, t);
    paint(ease(...T.dissolve, t));
    const out = 1 - ease(...T.out, t);
    by.style.opacity = ease(...T.by, t) * out;
    logo.style.opacity = out;
  }

  // Se o carregamento quebrar, não deixa o jogador preso no preto.
  const fail = () => {
    if (revealing || $('.err')) return;
    const e = document.createElement('div'); e.className = 'err';
    e.innerHTML = 'O jogo não carregou. Verifique a conexão.<br><button>Tentar de novo</button>';
    e.querySelector('button').onclick = () => location.reload();
    bar.style.display = 'none'; $('.c').append(e);
  };
  const onError = () => setTimeout(fail, 6000);
  addEventListener('error', onError); addEventListener('unhandledrejection', onError);

  const api = {
    done: false,
    seek,
    progress(p) {
      if (!(p > shown)) return;
      shown = Math.min(1, p); fill.style.transform = `scaleX(${shown})`;
      bar.setAttribute('aria-valuenow', Math.round(shown * 100));
    },
    reveal(cb) {
      if (revealing) return;
      revealing = true;
      removeEventListener('error', onError); removeEventListener('unhandledrejection', onError);
      $('.err')?.remove();
      map = dissolveMap(W, H); px = g.createImageData(W, H);
      let t = 0, last, timer;
      const tick = (maxDt) => {
        if (api.done) return;
        const now = performance.now(); t += Math.min(maxDt, (now - last) / 1000); last = now;
        seek(t);
        if (t >= T.out[1]) { api.done = true; clearInterval(timer); root.replaceChildren(); style.remove(); cb?.(); }
      };
      // um quadro engasgado não pode engolir a dissolução; o intervalo cobre abas sem rAF
      const loop = () => { tick(0.05); if (!api.done) requestAnimationFrame(loop); };
      logoReady.then(() => {
        last = performance.now();
        timer = setInterval(() => { if (performance.now() - last > 200) tick(1); }, 250);
        requestAnimationFrame(loop);
      });
    },
  };
  return api;
}
