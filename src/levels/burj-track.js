// Traçado da fase 1 (torre em obra): uma descida em espiral, do heliponto (605 m) até o chão. Aqui ficam os trechos, os saltos
// calculados por balística, os obstáculos e o "tubo" de espaço livre que nenhuma geometria sólida pode invadir.
import { Track, STEP } from '../track/track.js';
import { G } from '../core/config.js';

export const START_Y = 605;
export const FLOOR = 4;              // pé-direito de piso a piso
export const TRACK_ID = 'burj-4';    // muda quando o traçado muda: é a chave do recorde salvo

// Obstáculos: largura (atravessada à pista) x profundidade x altura. A mesma medida serve para a colisão e para o desenho.
export const OBST = {
  blocks: { w: 1.24, d: 1.1, h: 1.35 }, bags: { w: 1.24, d: 1.14, h: .9 }, drum: { w: .62, d: .62, h: .9 }, drums: { w: 1.3, d: .66, h: .9 }, reel: { w: .72, d: 1, h: 1 },
  gen: { w: 1.14, d: 2.05, h: 1.18 }, jersey: { w: 1.6, d: .42, h: .86 }, crate: { w: 1.02, d: .84, h: .64 }, column: { w: .72, d: .72, h: 3.7 }, post: { w: .2, d: .2, h: 3.7 },
  lumber: { w: 1.12, d: 1.5, h: .4 },           // dá para saltar
  log: { w: 0, d: .26, h: .24 },                // viga deitada de ponta a ponta: saltar (w = largura do trecho)
  muro: { w: 0, d: .3, h: 3.4 },                // fim de linha: parede de bloco de lado a lado
  tapume: { w: 0, d: .2, h: 2.5 },              // fim de linha: tapume de compensado
  swing: { w: 1.1, d: 1.1, h: 1.35, y: .32 },   // caçamba pendurada no guindaste, balançando
};
export const HOPPABLE = .5;          // até esta altura o pulo passa por cima

// Um salto = rampa + vão + pouso. `total` é o desnível entre o piso de saída e o de chegada.
// `margin` é a folga vertical (m) com que o arco na velocidade de projeto passa sobre a borda do pouso.
function jump({ v, len, rise, gap, total, land, margin = 0.75, ...o }) {
  const slope = 2 * rise / len, cos2 = 1 / (1 + slope * slope);
  const arc = slope * gap - G * gap * gap / (2 * v * v * cos2);
  const gapDrop = +(margin - arc).toFixed(3);
  const landDrop = +(total + rise - gapDrop).toFixed(3);
  if (landDrop < 0.15) throw new Error('salto sem pouso inclinado: ' + (o.tag || ''));
  const base = { width: o.width || 4, zone: o.zone || 'outside', block: o.block, tag: o.tag };
  return [
    { ...base, type: 'ramp', length: len, rise, surface: o.rampSurface || 'wood', checkpoint: false },
    { ...base, type: 'gap', length: gap, drop: gapDrop, speed: v, zone: o.gapZone || base.zone, surface: 'wood', press: o.press },
    { ...base, type: 'landing', length: land, drop: landDrop, surface: o.landSurface || 'wood', width: (o.landWidth || base.width + 1), block: o.landBlock || base.block, zone: o.landZone || base.zone },
  ];
}
// Helicóptero invertido: rampa + vão + barriga (chão plano solto no ar, sem geometria aqui: quem desenha é o helicóptero) + vão + pouso.
function flip({ v, len, rise, gap, margin, belly, v2, gap2, margin2, total, land, ...o }) {
  const slope = 2 * rise / len, arc = (w, m, L) => G * L * L * (1 + m * m) / (2 * w * w) - m * L;
  const d1 = +(margin + arc(v, slope, gap)).toFixed(3), d2 = +(margin2 + arc(v2, 0, gap2)).toFixed(3), base = { width: o.width, zone: 'sky', block: o.block, surface: 'wood', press: 1 };
  return [
    { ...base, type: 'ramp', length: len, rise, tag: 'flip-ida' },
    { ...base, type: 'gap', length: gap, drop: d1, speed: v, tag: 'flip-ida' },
    { ...base, type: 'straight', length: belly, width: 2.6, surface: 'metal', tag: 'heli-flip', deck: 1 },
    { ...base, type: 'gap', length: gap2, drop: d2, speed: v2, tag: 'flip-volta' },
    { ...base, type: 'landing', length: land, drop: +(total + rise - d1 - d2).toFixed(3), width: o.landWidth, block: o.landBlock, tag: 'flip-volta' },
  ];
}
export const bare = (c) => c.type === 'gap' || c.tag === 'heli-flip' || !!c.ghost;   // trechos sem nenhuma geometria do cenário
const S = (length, o = {}) => ({ type: 'straight', length, ...o });
const T = (angle, radius, o = {}) => ({ type: 'turn', angle, radius, ...o });
const E = (o = {}) => ({ type: 'stairs', length: 12, drop: 4, surface: 'concrete', width: 3.4, ...o });
const D = (length, drop, o = {}) => ({ type: 'straight', length, drop, surface: 'wood', width: 3.4, ...o });   // tablado inclinado
const R4 = (o) => jump({ v: 10, len: 3.5, rise: .4, gap: 7, total: 4, land: 9, width: 3.6, margin: .6, ...o });   // um andar pelo shaft
const R8 = (o) => jump({ v: 11.5, len: 4.5, rise: .7, gap: 13, total: 8, land: 18, width: 3.8, ...o });           // dois andares
const HOP = (o) => jump({ v: 9.5, len: 2.6, rise: .45, gap: 4.4, total: 0, land: 4.5, width: 3.4, margin: .3, ...o }); // vala no mesmo piso
// Fins de linha dos caminhos errados: rampa para o nada, piso que acaba, poço aberto, parede.
const NADA = [{ type: 'gap', length: 30, drop: 3, dead: 1, zone: 'sky' }, { type: 'straight', length: 6, ghost: 1, zone: 'sky' }];
const ISCA = (len, rise = .7, o = {}) => [{ type: 'ramp', length: len, rise, surface: 'wood', width: 3.6, tag: 'isca', ...o }, ...NADA.map((c) => ({ ...c, width: o.width || 3.6 }))];
const POCO = (pit, o = {}) => [{ type: 'gap', length: 5.5, drop: 0, dead: 1, pit, width: 3.8, ...o }, { type: 'straight', length: 6, ghost: 1, width: 3.8 }];
const FIM = (length, kind, o = {}) => S(length, { width: 3.8, obs: [[length - 1.9, 0, kind]], ...o });
// Bifurcação: a partir de `d` metros do trecho, sai o caminho errado `id`. join = quantos trechos adiante ele reencontra a pista.
const F = (id, list, o = {}) => ({ fork: { id, list, ...o } });
const on = (block, zone, list) => list.flat().map((c) => ({ ...c, block: c.block || block, zone: c.zone || zone }));

// ---------------------------------------------------------------- etapas (cada uma é construída e descartada por inteiro)
// Campos de cenário usados pela geometria: obs [[distância, lateral, tipo, giro?]], wm = parede ('wall' | 'block'), doors [[fração, esq, dir, material]],
// shore = floresta de escoras, dark = luminárias apagadas, lamp = refletor na saída, gate = pórtico com a marca, spray = marca pintada no chão.
export const STAGES = [
  // 0. laje do topo e torre A: 605 -> 584
  { name: 'topo', list: () => [
    ...on('T', 'sky', [
      S(12, { surface: 'wood', width: 5, tag: 'plataforma' }),
      { type: 'landing', length: 24, drop: 5, surface: 'wood', width: 5, tag: 'rolagem' },
      S(10, { width: 4.6, gate: 'logoOrange', spray: 1 }),
      T(28, 18, { width: 4.2 }), T(-28, 18, { width: 4.2 }),
      S(6, { width: 4 }),
      jump({ v: 10.5, len: 4.5, rise: .6, gap: 8.5, total: 4, land: 10, width: 3.6, zone: 'sky', landBlock: 'A', tag: 'topo' }),
    ]),
    ...on('A', 'sky', [
      S(14, { width: 4.4, obs: [[7, 1, 'blocks', 8]] }),
      T(90, 9, { width: 4, ...F('borda', () => [S(35.8, { width: 4 }), ISCA(5, .8)]) }),
      S(5, { width: 3.6, checkpoint: true }),
      E({ tag: 'boca', width: 3.2, lamp: 1 }),
    ]),
    ...on('A', 'inside', [
      S(15, { walls: true, width: 2.8, tag: 'corredor1' }),
      T(90, 9, { width: 4 }),
      S(6, { width: 3.8, surface: 'dirt', tag: 'sala1', shore: 1, doors: [[.4, 5, 4, 'block']] }),
      T(-40, 8, { width: 3.4, tag: 'chicane', surface: 'dirt', shore: 1 }), T(40, 8, { width: 3.4, tag: 'chicane', surface: 'dirt', shore: 1 }),
      S(8, { width: 3.8 }),
      T(90, 9, { width: 4 }),
      S(8, { width: 3.8 }),
      E({ walls: true, width: 3, tag: 'escada1', wm: 'wall', lamp: 1 }),
      S(8, { width: 3.8, surface: 'dirt' }),
      T(90, 9, { width: 4, checkpoint: true, ...F('poco', () => [S(9.5, { width: 3.8, dark: 1, doors: [[.93, 5, 2.4, 'block']] }), POCO(14)]) }),
      S(22, { walls: true, width: 2.7, tag: 'nucleo', wm: 'wall', lamp: 1 }),
      R4({ tag: 'shaft' }),
      S(8, { width: 3.8 }),
      T(90, 9, { width: 4, surface: 'carpet' }),
      S(24, { width: 4.4, surface: 'carpet', tag: 'salao', vmax: 10, obs: [[6, -1, 'reel'], [16, 1, 'crate', 12]], doors: [[.45, 6, 5, 'block']], spray: 1 }),
      HOP({ tag: 'vala1' }),
      S(17, { width: 3.8, surface: 'carpet', tag: 'salao', gate2: 'logoDark' }),
      jump({ v: 11.5, len: 4.5, rise: .7, gap: 13, total: 8, land: 18, width: 3.6, gapZone: 'sky', landZone: 'sky', landBlock: 'B', tag: 'janela' }),
    ]),
  ] },
  // 1. andaimes entre as alas e torre C: 576 -> 564
  { name: 'alas', list: () => [
    ...on('B', 'sky', [
      S(12, { width: 2.6, surface: 'metal', tag: 'passarela', checkpoint: true, walls: true, gate: 'logoOrange' }),
      T(45, 16, { width: 2.8, surface: 'wood', walls: true }),
      S(16, { width: 1.9, surface: 'metal', tag: 'viga', vmax: 11, press: 1 }),
      T(45, 16, { width: 2.8, surface: 'wood', walls: true }),
      jump({ v: 11, len: 4.5, rise: .7, gap: 10, total: 4, land: 12, width: 3.2, landBlock: 'C', landZone: 'inside', tag: 'entradaC' }),
    ]),
    ...on('C', 'inside', [
      S(9, { width: 4.2, checkpoint: true }),
      T(90, 9, { width: 4, surface: 'dirt', ...F('passarela-cortada', () => [S(17.4, { width: 3.6 }), S(9, { width: 2.4, surface: 'metal', deck: 1, zone: 'sky' }), NADA]) }),
      S(16, { walls: true, width: 2.7, tag: 'corredor2', lamp: 1 }),
      E({ walls: true, width: 3, tag: 'escada2', wm: 'wall' }),
      S(8, { width: 3.8 }),
      T(-90, 9, { width: 4 }),
    ]),
    ...on('C2', 'inside', [
      S(5, { width: 3.4, shore: 1 }),
      T(35, 8, { width: 3.2, tag: 'chicane', shore: 1 }), T(-35, 8, { width: 3.2, tag: 'chicane', shore: 1 }),
      S(24, { width: 4.4, surface: 'wood', tag: 'formas', vmax: 10, shore: 1, checkpoint: true, obs: [[7, 1, 'bags'], [18, -1.05, 'drums']] }),
      R4({ tag: 'laje', v: 10.5, gap: 7.5 }),
      S(8, { width: 3.8 }),
      T(-90, 9, { width: 4, ...F('beco', () => [FIM(14.6, 'muro', { doors: [[.68, 3, 5, 'wall']] })]) }),
      S(26, { width: 4.2, surface: 'dirt', tag: 'vidros', obs: [[9, 0, 'log']], doors: [[.75, 7, 5, 'wall']], spray: 1 }),
      jump({ v: 12.4, len: 5, rise: .9, gap: 14, total: 8, land: 16, width: 3.8, gapZone: 'sky', landZone: 'sky', landBlock: 'E1', tag: 'ritmo1' }),
    ]),
  ] },
  // 2. terraços em ritmo pela face sul: 556 -> 524
  { name: 'terracos', list: () => [
    ...on('E1', 'sky', [
      S(6, { width: 4.4, checkpoint: true }),
      T(90, 10, { width: 4.2 }),
      S(12, { width: 4.4, obs: [[5, .95, 'blocks', -10]] }),
      T(90, 10, { width: 4.2 }),
      S(5, { width: 4 }),
      jump({ v: 12.4, len: 5, rise: .9, gap: 14, total: 8, land: 16, width: 3.8, zone: 'sky', landBlock: 'E2', tag: 'ritmo2', press: 1 }),
    ]),
    ...on('E2', 'sky', [
      S(9, { width: 4 }),
      jump({ v: 13.5, len: 5.5, rise: 1.1, gap: 17, total: 12, land: 20, width: 3.8, zone: 'sky', landBlock: 'E3', tag: 'ritmo3', margin: 1, press: 1 }),
    ]),
    ...on('E3', 'sky', [
      S(12, { width: 4.4, checkpoint: true, gate: 'logoDark', obs: [[9, -1, 'jersey']] }),
      T(-38, 10, { width: 3.6, ...F('rampa-sul', () => [S(8, { width: 3.4 }), T(45, 9, { width: 3.4 }), S(9.6, { width: 3.4 }), ISCA(4.2, .6, { width: 3.4 })]) }), T(38, 10, { width: 3.6 }),
      S(6, { width: 3.4 }),
      E({ length: 24, drop: 8, width: 3, tag: 'boca2', lamp: 1 }),
    ]),
    ...on('E3', 'inside', [
      S(7, { width: 3.8, surface: 'carpet' }),
      S(24, { walls: true, width: 2.6, surface: 'carpet', tag: 'hotel', wm: 'block' }),
      S(6, { width: 4, surface: 'carpet', checkpoint: true }),
      T(90, 9, { width: 4, ...F('janela-oeste', () => [S(11.2, { width: 3.8, surface: 'carpet' }), ISCA(4.1, .6)]) }),
      S(8, { width: 3.8 }),
    ]),
  ] },
  // 3. face oeste: o pranchão, a viga e a oficina: 528 -> 476
  { name: 'oeste', list: () => [
    ...on('W1', 'sky', [
      D(36, 12, { tag: 'pranchao', width: 3.2, press: 1 }),
      jump({ v: 16, len: 6, rise: 1, gap: 24, total: 20, land: 28, width: 3.4, landWidth: 5, zone: 'sky', landBlock: 'W2', tag: 'andaime', margin: 1.6, press: 1 }),
    ]),
    ...on('W2', 'sky', [
      S(10, { width: 4.2, checkpoint: true, gate: 'logoOrange' }),
      S(24, { width: 1.8, surface: 'metal', tag: 'fio', vmax: 11, deck: 1, press: 1 }),
      T(30, 12, { width: 2.6, surface: 'wood', deck: 1 }), T(-30, 12, { width: 2.6, surface: 'wood', deck: 1 }),
    ]),
    ...on('W3', 'inside', [
      S(26, { width: 4.4, surface: 'dirt', tag: 'oficina', vmax: 10.5, checkpoint: true, shore: 1, obs: [[8, -1, 'gen'], [18, 1, 'reel']], spray: 1 }),
      E({ length: 24, drop: 8, walls: true, width: 3, tag: 'escada4', wm: 'wall', lamp: 1 }),
      S(12, { width: 3.8, checkpoint: true }),
      R8({ tag: 'fosso1' }),
      S(8, { width: 3.8 }),
      T(90, 9, { width: 4, ...F('doca', () => [S(15.9, { width: 3.8 }), S(6, { width: 3.4, surface: 'wood', deck: 1, zone: 'sky' }), NADA]) }),
      S(6, { width: 3.8 }),
    ]),
  ] },
  // 4. face norte: a sala de máquinas em caracol, o corredor escuro e o salto sobre o helicóptero: 476 -> 392
  { name: 'norte', list: () => [
    ...on('N1', 'inside', [
      S(26, { width: 4.4, tag: 'maquinas', vmax: 9.5, checkpoint: true, obs: [[7, .95, 'gen'], [18, -.95, 'crate', 8]] }),
      T(90, 8, { width: 3.8, ...F('escuro-falso', () => [S(9, { width: 3.8 }), S(14, { walls: true, width: 2.7, wm: 'block', dark: 1 }), FIM(5, 'muro', { dark: 1 })], { aid: .42 }) }), S(6, { width: 3.6 }), T(90, 8, { width: 3.8 }),
      E({ walls: true, width: 3, tag: 'escada5', wm: 'wall' }),
      S(4, { width: 3.6 }),
      T(90, 8, { width: 3.8, surface: 'dirt' }), S(6, { width: 3.6, surface: 'dirt', shore: 1 }), T(90, 8, { width: 3.8, surface: 'dirt' }),
      S(6, { width: 3.6, checkpoint: true }),
      S(26, { walls: true, width: 2.6, tag: 'escuro', wm: 'wall', dark: 1, lamp: 1 }),
      S(32, { width: 4.4, surface: 'carpet', tag: 'marmore', vmax: 12, obs: [[8, 0, 'column'], [21, 0, 'log']], doors: [[.9, 6, 5, 'wall']], spray: 1, ...F('janela-gemea', () => [T(45, 17, { width: 3.6 }), T(-45, 17, { width: 3.6 }), S(7.5, { width: 3.8 }), ISCA(5, .9, { width: 3.4 })]) }),
      jump({ v: 13, len: 5, rise: .9, gap: 16, total: 12, land: 20, width: 3.8, gapZone: 'sky', landZone: 'sky', landBlock: 'N2', tag: 'janela2', margin: 1, press: 1 }),
    ]),
    ...on('N2', 'sky', [
      S(26, { width: 5.4, tag: 'cacamba', checkpoint: true, vmax: 12, obs: [[17, 0, 'swing', 0, { amp: 1.7, T: 5.2 }]] }),
      E({ length: 24, drop: 8, width: 3.2, tag: 'escadao' }),
      S(8, { width: 4, checkpoint: true, zone: 'inside' }),
      D(36, 12, { tag: 'embalo1', width: 3.8, gate: 'logoOrange' }),
      jump({ v: 19.3, len: 8, rise: 1.45, gap: 46, total: 44, land: 48, width: 4, landWidth: 8, zone: 'sky', landBlock: 'V0', tag: 'heli-under', margin: 3.5, press: 1 }),
    ]),
  ] },
  // 5. torre vizinha, por dentro, e o salto de volta: 392 -> 332
  { name: 'vizinha', list: () => [
    ...on('V0', 'sky', [
      S(16, { width: 5, checkpoint: true, gate: 'logoDark' }),
      T(90, 12, { width: 4.2 }),
      S(8, { width: 3.8 }),
    ]),
    ...on('V1', 'sky', [
      E({ length: 24, drop: 8, width: 3.2, tag: 'boca3', lamp: 1 }),
    ]),
    ...on('V1', 'inside', [
      S(8, { width: 3.8, checkpoint: true }),
      T(90, 9, { width: 4, ...F('corredor-falso', () => [S(9, { width: 3.8 }), S(18, { walls: true, width: 2.7, wm: 'block', dark: 1 }), S(9, { width: 3.8, obs: [[4.5, .9, 'crate', 10]] }), POCO(9)]) }),
      S(38, { width: 4.6, surface: 'dirt', tag: 'deposito', vmax: 10.5, shore: 1, obs: [[8, -1.05, 'bags', 6], [19.5, 1.05, 'blocks'], [31, -1.05, 'drums']] }),
      T(-90, 9, { width: 4 }),
      S(6, { width: 3.8, checkpoint: true }),
      R8({ tag: 'fosso2' }),
      S(7, { width: 3.8 }),
      T(-90, 9, { width: 4 }),
      S(22, { walls: true, width: 2.6, tag: 'dutos', wm: 'block', dark: 1, lamp: 1 }),
      T(90, 9, { width: 4, surface: 'carpet' }),
      S(8, { width: 3.8, surface: 'carpet', checkpoint: true }),
      HOP({ tag: 'vala2' }),
      S(8, { width: 3.8, surface: 'carpet' }),
      T(90, 9, { width: 4, surface: 'carpet' }),
      S(10, { width: 4, surface: 'carpet', checkpoint: true, spray: 1 }),
    ]),
    ...on('V1', 'sky', [
      D(16, 5, { tag: 'embalo2', width: 3.4, gate: 'logoOrange' }),
      flip({ v: 13, len: 5, rise: 1, gap: 18, margin: 1.05, belly: 13, v2: 12, gap2: 17, margin2: 1.2, total: 35, land: 36, width: 3.4, landWidth: 6, landBlock: 'L1' }),
    ]),
  ] },
  // 6. face leste: estacionamento em caracol: 332 -> 296
  { name: 'leste', list: () => [
    ...on('L1', 'sky', [
      S(10, { width: 4.4, checkpoint: true, gate: 'logoOrange' }),
      T(-90, 10, { width: 4 }),
      S(10, { width: 3.6 }),
      E({ tag: 'boca4', width: 3.2, lamp: 1 }),
    ]),
    ...on('L1', 'inside', [
      S(40, { width: 4.8, tag: 'garagem', checkpoint: true, vmax: 10.5, obs: [[8, .9, 'column'], [19.5, -.9, 'column'], [31, .9, 'column']], ...F('atalho-da-garagem', () => [T(-40, 12, { width: 3.4 }), T(40, 12, { width: 3.4 }), S(15.14, { width: 3.2, obs: [[7.5, 0, 'log']] }), T(40, 12, { width: 3.4 }), T(-40, 12, { width: 3.4 }), S(10, { width: 3.2, obs: [[3, .85, 'crate']] }), { type: 'ramp', length: 5, rise: .9, surface: 'wood', width: 2.6, tag: 'atalho' }, { type: 'gap', length: 16, drop: 'join', speed: 9.8, width: 2.6, zone: 'sky' }], { d: 24, join: 7 }) }),
      T(360, 10.5, { width: 3.4, drop: 8, walls: true, tag: 'caracol', surface: 'concrete' }),
      S(8, { width: 3.8, checkpoint: true }),
      S(22, { walls: true, width: 2.6, tag: 'corredor3', wm: 'wall', obs: [[14, 0, 'log']] }),
      S(10, { width: 3.8 }),
      jump({ v: 13, len: 5, rise: .9, gap: 16, total: 16, land: 24, width: 3.6, gapZone: 'sky', landZone: 'sky', landBlock: 'L2', tag: 'janela3', margin: 1, press: 1 }),
    ]),
    ...on('L2', 'sky', [
      S(12, { width: 4.4, checkpoint: true, obs: [[8, 1, 'jersey', 12]] }),
      T(90, 12, { width: 4.2 }),
      S(6, { width: 3.8 }),
    ]),
  ] },
  // 7. face sul, estrutura metálica: vigas, vãos em sequência e a prancha gigante: 308 -> 224
  { name: 'aco', list: () => [
    ...on('S1', 'sky', [
      D(28, 9, { width: 3, surface: 'metal', tag: 'grade' }),
      S(4, { width: 2.6, surface: 'metal', deck: 1 }),
      ...[1, 2, 3].flatMap((k) => [...jump({ v: 10.6, len: 3, rise: .5, gap: 6.5, total: 1, land: 6, width: 2.8, landWidth: 2.8, rampSurface: 'metal', landSurface: 'metal', zone: 'sky', margin: .5, tag: 'vigas' + k }), S(5, { width: 2.4, surface: 'metal', deck: 1 })]),
      S(12, { width: 3.4, surface: 'metal', deck: 1, checkpoint: true, walls: true }),
      T(-40, 12, { width: 2.4, surface: 'metal', deck: 1, ...F('viga-solta', () => [S(7, { width: 2, surface: 'metal', deck: 1 }), jump({ v: 9.5, len: 2.6, rise: .45, gap: 4.4, total: 0, land: 4, width: 1.8, landWidth: 1.8, rampSurface: 'metal', landSurface: 'metal', zone: 'sky', margin: .3, tag: 'viga-solta' }), T(-40, 12, { width: 1.8, surface: 'metal', deck: 1 }), T(40, 12, { width: 1.8, surface: 'metal', deck: 1 })], { join: 3, aid: .6 }) }), T(40, 12, { width: 2.4, surface: 'metal', deck: 1 }),
      S(18, { width: 1.8, surface: 'metal', tag: 'fio2', vmax: 11, deck: 1, press: 1 }),
      S(10, { width: 3.4, surface: 'wood', deck: 1, checkpoint: true, walls: true }),
      D(44, 18, { tag: 'pranchaGigante', width: 3.4, press: 1 }),
      jump({ v: 19.5, len: 8, rise: 1.4, gap: 40, total: 34, land: 42, width: 3.8, landWidth: 7, zone: 'sky', landBlock: 'S2', tag: 'gigante', margin: 2.6, press: 1 }),
    ]),
    ...on('S2', 'sky', [
      S(16, { width: 5, checkpoint: true, gate: 'logoOrange', spray: 1 }),
      T(90, 10, { width: 4 }),
      S(5, { width: 3.6 }),
      E({ tag: 'boca5', width: 3.2, lamp: 1 }),
    ]),
    ...on('S2', 'inside', [
      S(34, { width: 4.4, surface: 'dirt', tag: 'betoneira', vmax: 10.5, checkpoint: true, shore: 1, obs: [[11.5, -1, 'blocks', 10], [25, 1, 'lumber']] }),
      T(-35, 10, { width: 3.6 }), T(35, 10, { width: 3.6 }),
      S(8, { width: 3.8 }),
    ]),
  ] },
  // 8. face oeste, baixo: cascata de lajes e o poço do elevador: 232 -> 164
  { name: 'cascata', list: () => [
    ...on('X1', 'inside', [
      E({ walls: true, width: 2.9, tag: 'escada6', wm: 'wall' }),
      S(9, { width: 3.8, checkpoint: true }),
      R4({ tag: 'laje3', land: 10 }), S(7, { width: 3.8 }),
      R8({ tag: 'laje4' }), S(7, { width: 3.8 }),
      R4({ tag: 'laje5', land: 10 }), S(8, { width: 3.8 }),
      T(90, 9, { width: 4, surface: 'carpet' }),
      S(26, { width: 4.4, surface: 'carpet', tag: 'salao2', vmax: 10, checkpoint: true, obs: [[7, 1, 'crate', 10], [18, -1, 'reel']], spray: 1 }),
      T(-90, 9, { width: 4, surface: 'carpet', ...F('janela-leste', () => [S(11, { width: 3.8, surface: 'carpet' }), ISCA(4.2, .6)]) }),
      S(8, { width: 3.8 }),
      jump({ v: 13.5, len: 5.5, rise: 1.1, gap: 17, total: 20, land: 28, width: 3.6, gapZone: 'sky', landZone: 'sky', landBlock: 'X2', tag: 'janela4', margin: 1, press: 1 }),
    ]),
    ...on('X2', 'sky', [
      S(24, { width: 5.4, tag: 'cacamba', checkpoint: true, vmax: 12, obs: [[17, 0, 'swing', 0, { amp: 1.7, T: 4.6 }]] }),
      T(-40, 10, { width: 3.6, ...F('rampa-gemea', () => [S(18.2, { width: 3.2 }), ISCA(6.4, 1.1, { width: 2.8 })]) }), T(40, 10, { width: 3.6 }),
      S(6, { width: 3.6 }),
      jump({ v: 14.5, len: 6, rise: 1.1, gap: 21, total: 24, land: 32, width: 3.6, landWidth: 5, zone: 'sky', landBlock: 'X3', tag: 'terraco', margin: 1.4, press: 1 }),
    ]),
    ...on('X3', 'sky', [
      S(12, { width: 4.2, checkpoint: true, gate: 'logoDark' }),
      T(90, 12, { width: 4 }),
      S(6, { width: 3.8 }),
    ]),
  ] },
  // 9. base oeste: escadaria longa, caracol e galeria técnica: 172 -> 112
  { name: 'galeria', list: () => [
    ...on('Y1', 'sky', [
      E({ length: 36, drop: 12, width: 3, tag: 'escadao2', lamp: 1 }),
    ]),
    ...on('Y1', 'inside', [
      S(9, { width: 3.8, checkpoint: true }),
      T(90, 8, { width: 3.8, ...F('galeria-falsa', () => [S(9, { width: 3.8 }), S(14, { walls: true, width: 2.6, wm: 'wall', dark: 1 }), FIM(5, 'tapume', { dark: 1 })]) }), S(8, { width: 3.6, shore: 1 }), T(-90, 8, { width: 3.8 }),
      S(24, { width: 4.2, surface: 'dirt', tag: 'galeria', vmax: 10.5, checkpoint: true, shore: 1, obs: [[6, 0, 'log'], [15, .95, 'gen']] }),
      T(-720, 10.5, { width: 3.2, drop: 16, walls: true, tag: 'caracol2' }),
      S(8, { width: 3.8, checkpoint: true }),
      S(30, { walls: true, width: 2.5, tag: 'tunel', wm: 'wall', dark: 1, lamp: 1, obs: [[20, 0, 'log']] }),
      S(9, { width: 3.8, checkpoint: true }),
      R8({ tag: 'fosso3', v: 11.8 }),
      S(8, { width: 3.8 }),
      R8({ tag: 'fosso4', v: 11.8 }),
      S(8, { width: 3.8 }),
    ]),
    ...on('Y1', 'sky', [
      D(34, 12, { width: 3.2, tag: 'saida', gate: 'logoOrange' }),
      jump({ v: 16, len: 6, rise: 1.1, gap: 26, total: 28, land: 36, width: 3.6, landWidth: 6, zone: 'sky', landBlock: 'Z1', tag: 'base', margin: 1.8, press: 1 }),
    ]),
  ] },
  // 10. canto noroeste: última sala, embalo e o salto-assinatura até a praça: 112 -> 4
  { name: 'assinatura', list: () => [
    ...on('Z1', 'sky', [
      S(12, { width: 4.4, checkpoint: true }),
      E({ length: 24, drop: 8, tag: 'boca6', width: 3, lamp: 1 }),
    ]),
    ...on('Z1', 'inside', [
      S(42, { width: 4.6, tag: 'ultima', vmax: 10.5, surface: 'carpet', checkpoint: true, spray: 1, obs: [[8, -1.05, 'crate', 8], [19.5, 1.05, 'drums'], [31, -1.05, 'reel']] }),
      T(-90, 9, { width: 4, ...F('ultima-janela', () => [S(11.2, { width: 3.8, surface: 'carpet' }), ISCA(4.2, .7)]) }),
      S(12, { width: 3.8, checkpoint: true }),
    ]),
    ...on('Z1', 'sky', [
      D(52, 24, { width: 3.8, tag: 'embalo', gate: 'logoOrange', press: 1 }),
      jump({ v: 20.6, len: 9, rise: 1.6, gap: 52, total: 64, land: 66, width: 4.2, landWidth: 9, zone: 'sky', landBlock: 'G', landZone: 'outside', tag: 'assinatura', margin: 4, press: 1 }),
    ]),
    ...on('G', 'outside', [
      S(30, { width: 8, tag: 'chegada', gate: 'logoDark' }),
      S(44, { width: 8, tag: 'finish' }),
    ]),
  ] },
];

export function sections() {
  const L = STAGES.flatMap((q, k) => q.list().flat().map((c) => ({ ...c, stage: k })));
  for (let i = L.length - 2; i >= 0; i--) if (L[i].type === 'landing') L[i].stage = L[i + 1].stage; // a recepção pertence ao prédio de chegada
  return L;
}

const FLAT = (c) => (c.type === 'straight' || c.type === 'turn') && !c.drop;
// Tablado, passarela ou rampa: há vazio dos dois lados. O resto fica sobre uma laje e tem cerca.
export const elevated = (c) => c.type === 'ramp' || c.type === 'landing' || !!c.drop && c.type !== 'stairs' || c.tag === 'plataforma' || !!c.deck || c.block === 'B';

const dress = (t) => { // cercas e obstáculos de uma pista (a prova ou um caminho errado)
  t.obstacles = [];
  for (const c of t.sections) {
    if (FLAT(c) && !c.walls && !elevated(c) && !c.ghost || c.type === 'stairs' && !c.walls) c.fence = true;   // escada aberta também tem corrimão dos dois lados
    for (const [d, lat, kind, turn = 0, move = null] of c.obs || []) {
      const K = OBST[kind], w = K.w || c.width + .5, s = c.s0 + d; // folga para objetos girados alguns graus
      const a = Math.abs(turn) * Math.PI / 180, W = w * Math.cos(a) + K.d * Math.sin(a), Dp = K.d * Math.cos(a) + w * Math.sin(a);
      t.obstacles.push({ s, s0: s - Dp / 2, s1: s + Dp / 2, lat, w: W, d: Dp, h: K.h, y: K.y || 0, kind, turn, move: move && { amp: move.amp, T: move.T, ph: move.ph || 0 }, stage: c.stage, full: !K.w });
    }
  }
  t.obstacles.sort((p, q) => p.s0 - q.s0);
};
export function buildTrack() {
  const list = sections();
  const t = new Track(list, { startY: START_Y, startPos: [0, 0], startHeading: 0 });
  t.id = TRACK_ID; dress(t);
  t.stages = STAGES.map((q, k) => { const L = t.sections.filter((c) => c.stage === k); return { name: q.name, s0: L[0].s0, s1: L.at(-1).s1, y0: L[0].y0, y1: L.at(-1).y1 }; });
  t.sections.forEach((c, i) => {
    if (!c.fork) return; const { id, list: make, d = 0, join: nj = 0, aid } = c.fork, J = nj ? t.sections[i + nj] : null, L = make().flat(9).map((q) => ({ zone: c.zone, stage: c.stage, block: c.block, branch: id, ...q, ...(q.block ? {} : { block: c.block }) }));
    if (J && L.at(-1).drop === 'join') { let y = c.y0; for (const q of L.slice(0, -1)) y += (q.rise || 0) - (q.drop || 0); L.at(-1).drop = y - J.y0; const { s0, s1, y1, obs, fork, ...land } = J; L.push({ ...land, y0: undefined, share: 1 }); }   // o último vão cai exatamente na recepção da pista
    const b = t.addBranch({ id, at: c.s0 + d, join: !J ? null : L.at(-1).share ? J.s1 : J.s0, sections: L, stage: c.stage, section: i, straight: c.type === 'turn', aid }), e = b.track.nodes.at(-1); dress(b.track); b.track.id = id;
    if (J) { const n = t.raw(b.join + 1e-6); if (Math.hypot(e.x - n.x, e.y - n.y, e.z - n.z) > .06 || Math.abs(Math.sin((e.heading - n.heading) / 2)) > .002) throw new Error(`${id} não fecha com a pista: ${[e.x - n.x, e.y - n.y, e.z - n.z].map((v) => v.toFixed(2))}`); }
    // obstáculos da pista na boca do caminho errado valem para os dois (o desenho é um só)
    const p = {}, n = {}; for (const o of t.obstacles) if (o.s1 > b.at && o.s0 < b.at + b.openM + 3) { t.point(o.s, o.lat, n); b.track.project(n.x, n.z, o.s - b.at, p); if (Math.abs(p.off) < .1 && Math.abs(p.lat) < b.track.raw(p.s).width / 2 + o.w / 2) b.track.obstacles.push({ ...o, s: p.s, s0: p.s - o.d / 2, s1: p.s + o.d / 2, lat: p.lat, shared: true }); }
    if (J) for (const o of t.obstacles) if (o.s0 > b.join && o.s0 < b.join + 30) { const d = b.track.length - b.join; b.track.obstacles.push({ ...o, s: o.s + d, s0: o.s0 + d, s1: o.s1 + d, shared: true }); }   // depois da volta: só para quem olha adiante
    b.track.obstacles.sort((u, v) => u.s0 - v.s0);
  });
  return t;
}
// A prova e os caminhos errados, na mesma forma: { track, branch|null }
export const routes = (track) => [{ track, branch: null }, ...track.branches.map((b) => ({ track: b.track, branch: b }))];
// posição lateral de um obstáculo que se move (caçamba no cabo), função do relógio da prova
export const obstLat = (o, time) => o.move ? o.lat + o.move.amp * Math.sin(6.28318 * time / o.move.T + o.move.ph) : o.lat;

// ---------------------------------------------------------------- volumes: um prédio (bloco) por trecho, e as massas de enchimento da torre
// Cada bloco nasce do traçado: retângulo em volta do que se apoia em laje, cobertura no piso mais alto, pavimentos de 4 em 4 m.
// Ajustes por bloco: m = folga [oeste, norte, leste, sul], shell = pavimentos crus abaixo do último usado.
const BLOCK = {
  T: { m: [9, 0, 12, 9], decks: 1, fix: (r) => { r.lip = r[1] - .05; r[1] = -60; } }, A: { m: [13, 7, 0, 12] }, L1: { also: 'caracol' }, B: { open: 1 }, W1: { open: 1 }, S1: { open: 1 }, G: { rect: [-46, -30, 46, 26], shell: 0, plaza: 1 },
};
const MASS = [ // [x0, z0, x1, z1, altura]: enchem o miolo entre as voltas da espiral
  [18, -64, 83, 24, 552], [-14, -194, 60, -147, 452], [60, -210, 150, -147, 424], [-14, -147, 5, 8, 500], [84, -139, 141, -106, 540],
  [-97, -222, -16, -120, 330], [-90, -120, -32, -20, 372], [-98, -20, -32, 60, 344], [-92, 60, 60, 120, 356], [60, 58, 134, 118, 384], [-32, -226, 134, 58, 396], [134, -190, 200, -62, 300],
];
export function planBlocks(track) {
  const S = track.sections, ids = [...new Set(S.filter((c) => !bare(c)).map((c) => c.block))], out = [];
  for (const id of ids) {
    const cfg = BLOCK[id] || {}, L = S.filter((c) => c.block === id && !bare(c)), use = L.filter((c) => cfg.decks || c.tag === cfg.also || c.type === 'stairs' || c.type === 'landing' || c.type === 'ramp' || !elevated(c));
    const first = L[0], last = L.at(-1), i0 = S.indexOf(first), i1 = S.indexOf(last), solid = L.filter((c) => c.type === 'stairs' || !elevated(c));
    // rampas e pousos só contam se encostam em laje (os tablados sobre o vazio ficam fora do prédio)
    const keep = use.filter((c) => c.tag === cfg.also || c.type === 'landing' || c.type === 'stairs' || cfg.decks || !elevated(c) || (c.type === 'ramp' && S[S.indexOf(c) - 1]?.block === id && !elevated(S[S.indexOf(c) - 1])));
    const q = { id, f: { yaw: 0 }, stage: first.stage, floors: [], shell: cfg.shell ?? 3, open: !!cfg.open || !solid.length, plaza: !!cfg.plaza, rect: null, roof: 0, base: 0 };
    if (q.open) { q.roof = q.base = Math.min(...L.map((c) => c.y1)); out.push(q); continue; }
    let a0 = 1e9, b0 = 1e9, a1 = -1e9, b1 = -1e9; const eat = (n) => { a0 = Math.min(a0, n.x); a1 = Math.max(a1, n.x); b0 = Math.min(b0, n.z); b1 = Math.max(b1, n.z); };
    for (const n of track.nodes) if (keep.includes(S[n.section])) eat(n);
    const m = cfg.m ? [...cfg.m] : [7, 7, 7, 7], dir = (h) => [Math.sin(h) < -.7 ? 0 : Math.sin(h) > .7 ? 2 : Math.cos(h) > .7 ? 1 : 3]; // lado para onde aponta o rumo
    const e0 = track.sample(first.s0 + 1e-4), eK = keep.at(-1), e1 = track.sample(eK.s1 - 1e-4), inS = (dir(e0.heading)[0] + 2) % 4, outS = dir(e1.heading)[0], at = (p, sd) => Math.abs((sd % 2 ? p.z : p.x) - [a0, b0, a1, b1][sd]) < .6;
    if (!cfg.m) { if (at(e0, inS) && first.s0 > 0) m[inS] = 0; if (at(e1, outS)) m[outS] = eK.type === 'ramp' || S[i1 + 1] ? 0 : 6; }
    q.rect = cfg.rect ? null : [a0 - m[0], b0 - m[1], a1 + m[2], b1 + m[3]].map((v) => Math.round(v * 100) / 100);
    if (cfg.fix) { cfg.fix(q.rect); if (q.rect.lip) { q.extra = [[q.rect[0], q.rect.lip, q.rect[2], q.rect[1]]]; } }
    if (cfg.rect) { const cx = (a0 + a1) / 2; q.rect = [cx + cfg.rect[0], b0 + cfg.rect[1], cx + cfg.rect[2], b1 + cfg.rect[3]]; }
    const ys = []; for (const c of solid) { const top = c.type === 'stairs' ? c.y0 : c.y0; ys.push([top, c.zone !== 'inside'], [c.y1, c.type !== 'stairs' && c.zone !== 'inside']); }
    const hi = Math.max(...ys.map((v) => v[0])), lo = Math.min(...ys.map((v) => v[0])), open = ys.some((v) => v[0] === hi && v[1]);
    q.roof = Math.round((open ? hi : hi + FLOOR) * 100) / 100; for (let y = q.roof - FLOOR; y > lo - .1; y -= FLOOR) q.floors.push(y);
    q.base = (q.floors.at(-1) ?? q.roof) - q.shell * FLOOR; q.sky = open; out.push(q);
  }
  return out;
}
// Volumes cheios (caixas alinhadas aos eixos) do que está embaixo dos pavimentos crus: cada pedaço desce até o chão ou até a cobertura do vizinho mais baixo.
export function planBodies(blocks) {
  const src = [...blocks.filter((q) => !q.open && !q.plaza).map((q) => ({ r: q.rect, top: q.base, roof: q.roof, id: q.id })), ...MASS.map((m, i) => ({ r: m.slice(0, 4), top: m[4], roof: m[4], id: 'M' + i, mass: true }))], out = [];
  for (const q of src) {
    const low = src.filter((o) => o !== q && o.roof < q.top - .5 && o.r[0] < q.r[2] - .2 && o.r[2] > q.r[0] + .2 && o.r[1] < q.r[3] - .2 && o.r[3] > q.r[1] + .2);
    const cut = (k) => [...new Set([q.r[k], q.r[k + 2], ...low.flatMap((o) => [o.r[k], o.r[k + 2]]).filter((v) => v > q.r[k] + .1 && v < q.r[k + 2] - .1)])].sort((a, b) => a - b), X = cut(0), Z = cut(1);
    for (let i = 0; i < X.length - 1; i++) for (let j = 0; j < Z.length - 1; j++) {
      const x = (X[i] + X[i + 1]) / 2, z = (Z[j] + Z[j + 1]) / 2, y0 = Math.max(0, ...low.filter((o) => x > o.r[0] && x < o.r[2] && z > o.r[1] && z < o.r[3]).map((o) => o.roof));
      const prev = out.at(-1); if (prev && prev.id === q.id && prev.y0 === y0 && prev.x0 === X[i] && prev.x1 === X[i + 1] && Math.abs(prev.z1 - Z[j]) < .01) prev.z1 = Z[j + 1]; else out.push({ id: q.id, mass: !!q.mass, x0: X[i], z0: Z[j], x1: X[i + 1], z1: Z[j + 1], y0, y1: q.top });
    }
  }
  return out;
}

// Lista os saltos com tudo que a balística precisa.
export function jumps(track) {
  const out = [];
  track.sections.forEach((c, i) => {
    if (c.type !== 'gap') return;
    const r = track.sections[i - 1], l = track.sections[i + 1];
    const slope = r.type === 'ramp' ? (2 * (r.rise || 0) - (r.drop || 0)) / r.length : 0;
    out.push({ i, tag: c.tag, s0: c.s0, s1: c.s1, y0: c.y0, y1: c.y1, v: c.speed || 9, dead: !!c.dead, slope, land: l, landEnd: l.s1 });
  });
  return out;
}
// Voa a partir do lábio com velocidade v; devolve onde toca o chão (s) e a folga na borda do pouso.
export function fly(track, j, v, cb) {
  const c = Math.cos(Math.atan(j.slope)), vx = v * c, vy = vx * j.slope;
  const n = {};
  let edge = null;
  for (let t = 0; t < 8; t += 1 / 240) {
    const s = j.s0 + vx * t, y = j.y0 + vy * t - G * t * t / 2;
    cb?.(s, y);
    if (s >= j.s1) {
      track.sample(s, n);
      if (edge === null) edge = y - j.y1;
      if (y <= n.y) return { ok: edge >= -0.35 && s < j.landEnd - 1, s, t, edge, vImpact: vy - G * t, slope: n.slope };
    } else if (y < j.y1 - 12) return { ok: false, s, t, edge: y - j.y1 };
  }
  return { ok: false };
}

// Tubo livre: para cada nó { x, z, lo, hi, r, s }. Nada sólido pode entrar em [lo, hi] a menos de r do nó.
export const FLIP = { r: 8, below: 7, above: 9 };   // volume livre em volta da barriga (m)
const NADA_ATE = 3.5;
export const HEAD = 2.75;             // altura livre sobre o chão (capacete + folga)
export function clearance(track) { return [...tubesOf(track), ...track.branches.flatMap((b) => tubesOf(b.track).filter((q) => !b.track.sections[q.section].ghost))]; }
function tubesOf(track) {
  const tubes = track.nodes.map((n) => ({ section: n.section, x: n.x, z: n.z, s: n.s, type: n.type, heading: n.heading,
    lo: n.y + 0.03, hi: n.y + HEAD, r: n.width / 2 + 0.3, ground: n.type !== 'gap' }));
  // corpo e rotor do helicóptero invertido, com folga para o giro
  track.nodes.forEach((n, i) => { if (track.sections[n.section].tag === 'heli-flip') Object.assign(tubes[i], { lo: n.y - FLIP.below, hi: n.y + FLIP.above, r: FLIP.r }); });
  const at = (s) => { let lo = 0, hi = tubes.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (tubes[m].s <= s) lo = m; else hi = m; } return lo; };
  for (const j of jumps(track)) {
    const first = at(j.s0);
    for (let k = first; k < tubes.length && tubes[k].type === 'gap'; k++) { tubes[k].lo = Infinity; tubes[k].hi = -Infinity; tubes[k].r += 0.5; }
    // do mais lento que ainda chega ao bem mais rápido que o projeto
    for (const f of j.dead ? [.55, .8, 1, 1.25, 1.5] : [0.86, 1, 1.15, 1.3]) {
      fly(track, j, j.v * f, (s, y) => {
        if (j.dead && y < j.y0 - NADA_ATE) return;   // daí para baixo já é queda
        const k0 = at(s);
        for (const k of [k0, Math.min(tubes.length - 1, k0 + 1)]) {
          const q = tubes[k];
          q.hi = Math.max(q.hi, y + HEAD);
          if (q.type === 'gap') q.lo = Math.min(q.lo, y - 0.35);
        }
      });
    }
  }
  tubes.forEach((q) => { const c = track.sections[q.section]; if (c.pit) { q.lo = c.y0 - c.pit; q.hi = c.y0 + HEAD; } });   // poço aberto: atravessa as lajes de baixo
  return tubes;
}
export class TubeIndex {
  constructor(tubes, cell = 4) {
    this.tubes = tubes; this.cell = cell; this.map = new Map();
    for (const t of tubes) { const k = this.key(Math.floor(t.x / cell), Math.floor(t.z / cell)); (this.map.get(k) || this.map.set(k, []).get(k)).push(t); }
  }
  key(i, j) { return i * 100003 + j; }
  // nós (placas orientadas de ~0,5 m x largura) que tocam o retângulo orientado na faixa y0..y1 (teste de eixos separados)
  query(cx, cz, ux, uz, hu, hv, y0, y1, extra = 0) {
    const R = Math.hypot(hu, hv) + 5.2 + extra, c = this.cell, out = [];
    for (let i = Math.floor((cx - R) / c); i <= Math.floor((cx + R) / c); i++)
      for (let j = Math.floor((cz - R) / c); j <= Math.floor((cz + R) / c); j++)
        for (const t of this.map.get(this.key(i, j)) || []) {
          if (t.hi <= y0 || t.lo >= y1) continue;
          const dx = t.x - cx, dz = t.z - cz, L = 0.27 + extra, r = t.r + extra;
          const fx = Math.sin(t.heading), fz = -Math.cos(t.heading), c1 = Math.abs(fx * ux + fz * uz), s1 = Math.abs(-fx * uz + fz * ux);
          if (Math.abs(dx * ux + dz * uz) > hu + L * c1 + r * s1) continue;
          if (Math.abs(-dx * uz + dz * ux) > hv + L * s1 + r * c1) continue;
          if (Math.abs(dx * fx + dz * fz) > L + hu * c1 + hv * s1) continue;
          if (Math.abs(-dx * fz + dz * fx) > r + hu * s1 + hv * c1) continue;
          out.push(t);
        }
    return out;
  }
}
