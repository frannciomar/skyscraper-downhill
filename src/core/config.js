export const GAME = { name: 'Skyscraper Extreme Downhill', author: 'Franciomar Silva', build: '3.0', stage: 'BETA' };
export const G = 9.81;
export const PHYS_HZ = 120;

// Temas do painel: mudam os detalhes da bike e a tarja da manga/luva do piloto.
export const THEMES = [
  { id: 'laranja', name: 'Laranja', accent: '#ff6a13', accent2: '#ffd23f' },
  { id: 'azul',    name: 'Azul',    accent: '#1976ff', accent2: '#35e0ff' },
  { id: 'verde',   name: 'Verde',   accent: '#39d353', accent2: '#d7ff3f' },
  { id: 'vermelho',name: 'Vermelho',accent: '#e3122c', accent2: '#ff7a59' },
  { id: 'rosa',    name: 'Rosa',    accent: '#ff3d9a', accent2: '#ffb3d9' },
  { id: 'branco',  name: 'Gelo',    accent: '#e9eef2', accent2: '#8fa3b0' },
];

// Medidas canônicas (metros). Grupo da bike: origem no chão sob o movimento central, frente = -Z, Y para cima.
export const BIKE = {
  eye: [0, 1.55, 0.10],
  handlebar: [0, 1.05, -0.30],
  handlebarWidth: 0.78,
  panel: [0, 1.085, -0.30], panelW: 0.16, panelH: 0.12,
  frontWheel: [0, 0.37, -0.75], rearWheel: [0, 0.37, 0.50], wheelR: 0.37,
};
export const MAX_LIVES = 3;
