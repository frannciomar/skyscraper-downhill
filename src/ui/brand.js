// Marca do jogo em vetor: monograma e logotipo de reserva (usado até existir assets/img/logo.png).
import { GAME } from '../core/config.js';

export const FONT = '"Avenir Next Condensed","Roboto Condensed","sans-serif-condensed","Arial Narrow","Helvetica Neue",Arial,sans-serif';

// Monograma: a pista desce em degraus e a roda já está no ar. Caixa 100 x 76.
export const MARK_PATH = 'M4 10H34V34H60V58H78';
export const MARK_WHEEL = [89, 30, 9];
let mark2d;
export function drawMark(g, x, y, w, color, wheel = color) {
  mark2d ||= new Path2D(MARK_PATH);
  g.save(); g.translate(x, y); g.scale(w / 100, w / 100);
  g.lineWidth = 11; g.lineJoin = 'miter'; g.lineCap = 'butt';
  g.strokeStyle = color; g.stroke(mark2d);
  g.strokeStyle = wheel; g.lineWidth = 6; g.beginPath(); g.arc(...MARK_WHEEL, 0, Math.PI * 2); g.stroke();
  g.restore();
}

export const nameLines = () => {
  const [first, ...rest] = GAME.name.toUpperCase().split(' ');
  return [first, rest.join(' ')];
};

// Logotipo tipográfico: primeira palavra cortada por uma descida; a metade de baixo escorrega.
export function logoSVG() {
  const [a, b] = nameLines();
  const word = `<text x="0" y="128" textLength="600" lengthAdjust="spacingAndGlyphs" font-size="142" font-weight="800">${a}</text>`;
  return `<svg viewBox="-6 0 620 196" role="img" aria-label="${GAME.name}" fill="#fff" font-family='${FONT}'>
<clipPath id="sedA"><path d="M-10 0H630V104L-10 52Z"/></clipPath><clipPath id="sedB"><path d="M-10 58L630 110V150H-10Z"/></clipPath>
<g clip-path="url(#sedA)">${word}</g><g clip-path="url(#sedB)"><g transform="translate(9 .7)">${word}</g></g>
<text x="0" y="184" textLength="600" lengthAdjust="spacing" font-size="44" font-weight="600">${b}</text></svg>`;
}

// Logotipo oficial (branco com alfa); recortado das margens e tingido para a tela.
export const logo = new Image();
logo.src = 'assets/img/logo.png';
const CROP = [36, 38, 1170, 268], tints = new Map();
export function drawLogo(g, x, y, w, color) {
  if (!logo.naturalWidth) return false;
  if (!tints.has(color)) {
    const c = document.createElement('canvas'); c.width = 585; c.height = 134;
    const k = c.getContext('2d'); k.imageSmoothingQuality = 'high';
    k.drawImage(logo, ...CROP, 0, 0, c.width, c.height);
    k.globalCompositeOperation = 'source-in'; k.fillStyle = color; k.fillRect(0, 0, c.width, c.height);
    tints.set(color, c);
  }
  g.drawImage(tints.get(color), x, y, w, w * 134 / 585);
  return true;
}
