// Coreografia da cambalhota, sem estado e sem Three (o teste de folga roda em node). p: 0 = espera no alto, 1 = barriga no lugar do piso.
// Em relação ao pouso: th giro (0 = em pé, 180 = invertido), psi guinada (três quartos -> alinhado), t adiante, u acima, x para o lado (m).
export const FLIP_TIME = 2.55, READY = .12; // duração nominal da volta (s); folga entre assentar e o toque das rodas (s)
const K = {
  //    p,   valor
  th: [[0, 4], [.12, 9], [.28, 32], [.44, 78], [.6, 132], [.74, 166], [.86, 179], [.92, 180], [1, 180]],
  psi: [[0, 52], [.2, 52], [.44, 44], [.62, 27], [.78, 9], [.9, 0], [1, 0]],
  t: [[0, 13], [.28, 17], [.44, 19], [.6, 16], [.75, 9.4], [.88, 2.4], [.96, .25], [1, 0]],
  u: [[0, 9.6], [.2, 9], [.44, 8.6], [.58, 7.4], [.72, 4.2], [.85, 1], [.94, .08], [1, 0]],
  x: [[0, 2.5], [.44, 2], [.7, .7], [.9, 0], [1, 0]],
};
// cúbica monótona (não passa do ponto) entre as marcas
const curve = (P) => { const n = P.length, d = [], m = []; for (let i = 0; i < n - 1; i++) d.push((P[i + 1][1] - P[i][1]) / (P[i + 1][0] - P[i][0])); for (let i = 0; i < n; i++) m.push(i === 0 || i === n - 1 ? 0 : d[i - 1] * d[i] <= 0 ? 0 : 2 * d[i - 1] * d[i] / (d[i - 1] + d[i]));
  return (p) => { p = Math.max(0, Math.min(1, p)); let i = 0; while (i < n - 2 && p > P[i + 1][0]) i++; const h = P[i + 1][0] - P[i][0], q = (p - P[i][0]) / h, a = q * q, b = a * q; return (2 * b - 3 * a + 1) * P[i][1] + (b - 2 * a + q) * h * m[i] + (3 * a - 2 * b) * P[i + 1][1] + (b - a) * h * m[i + 1]; }; };
const C = Object.fromEntries(Object.entries(K).map(([k, v]) => [k, curve(v)]));
export function flipPose(p, o = {}) { o.th = C.th(p) * Math.PI / 180; o.psi = C.psi(p) * Math.PI / 180; o.t = C.t(p); o.u = C.u(p); o.x = C.x(p); return o; }
