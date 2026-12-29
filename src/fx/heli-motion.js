// Movimento do helicóptero antes do salto: chegada ao prédio e depois o pairado, que nunca fica parado de todo.
// Cabine, bike e câmera se movem juntas como um corpo só; a física não sabe de nada (o desvio some antes da saída pela porta).

const RAD = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };

export const APPROACH = 12;                  // segundos até parar no ponto de salto
const FROM = { x: 62, y: 24, z: 72 };        // de onde vem, em relação ao ponto de salto (metros)
const TURN = 32 * RAD;                       // chega atravessado e vai apresentando a porta ao prédio

// soma de senos com frequências sem múltiplo comum: deriva que não se repete
const drift = (t, a, b, c) => Math.sin(t * a) * 0.55 + Math.sin(t * b + 1.7) * 0.3 + Math.sin(t * c + 4.1) * 0.15;

export function createHeliMotion({ THREE, heli }) {
  const pivot = new THREE.Vector3(heli.pos.x, heli.pos.y + 1.5, heli.pos.z - 0.3);
  const off = new THREE.Vector3(), tmp = new THREE.Vector3(), eul = new THREE.Euler(0, 0, 0, 'YZX');
  const body = new THREE.Quaternion(), head = new THREE.Quaternion();
  let time = 0, t = 0, running = false, w = 1, dropT = 0, buzzY = 0, look = 0, lookUp = 0, first = true;
  // corpo do piloto: o tronco atrasa em relação à cabine quando ela freia, sobe ou guina
  const pOff = new THREE.Vector3(), vel = new THREE.Vector3(), vOld = new THREE.Vector3(), acc = new THREE.Vector3(), lag = new THREE.Vector3(), lagV = new THREE.Vector3(), gaze = new THREE.Quaternion();
  function inertia(dt) {
    if (dt <= 0) return; if (first) { pOff.copy(off); vOld.set(0, 0, 0); first = false; return; }
    vel.subVectors(off, pOff).divideScalar(dt); pOff.copy(off); tmp.subVectors(vel, vOld).divideScalar(dt); vOld.copy(vel); if (tmp.length() > 30) tmp.set(0, 0, 0);
    acc.lerp(tmp, 1 - Math.exp(-9 * dt)); const n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n;
    for (let i = 0; i < n; i++) { tmp.copy(acc).multiplyScalar(-0.011).sub(lag).multiplyScalar(90).addScaledVector(lagV, -9.5); lagV.addScaledVector(tmp, h); lag.addScaledVector(lagV, h); }
    lag.clampLength(0, 0.07);
  }

  function compute() {
    const u = clamp(t / APPROACH, 0, 1), far = (1 - u) ** 3, live = 1 - u;
    // turbulência um pouco maior voando do que pairando
    const g = 1 + live * 0.8;
    off.set(
      FROM.x * far + drift(time, 0.83, 1.91, 3.3) * 0.26 * g,
      FROM.y * far + drift(time, 1.13, 2.57, 0.47) * 0.22 * g,
      FROM.z * far + drift(time, 0.71, 1.43, 2.9) * 0.20 * g,
    ).multiplyScalar(w);
    const yaw = TURN * (1 - smooth(0.4, 0.97, u)) + drift(time, 0.53, 1.27, 2.2) * 1.8 * RAD * g;
    // vibração do rotor: rápida e pequena
    const rough = 0.75 + 0.35 * drift(time, 0.9, 2.3, 5.1) + 0.7 * live + 0.9 * smooth(0.45, 0.62, u) * (1 - smooth(0.7, 0.9, u)); // treme mais na frenagem
    const buzz = (Math.sin(time * 122.5) * 0.0006 + Math.sin(time * 40.8 + 2) * 0.0008) * rough;   // 3 por volta e 1 por volta do rotor
    buzzY = (Math.sin(time * 122.5 + 0.8) * 0.0011 + Math.sin(time * 81.7) * 0.0005) * rough * w;
    // olhar: procura o prédio, confere as mãos, volta para a porta
    look = (-5 * smooth(0.03, 0.2, u) * (1 - smooth(0.42, 0.7, u)) + 1.2 * drift(time, 0.31, 0.73, 1.21)) * RAD * w;
    lookUp = (2.5 * smooth(0.02, 0.2, u) * (1 - smooth(0.4, 0.6, u)) - 5.5 * smooth(0.70, 0.78, u) * (1 - smooth(0.88, 0.96, u)) + 0.9 * drift(time, 0.27, 0.61, 1.7)) * RAD * w;
    const roll = drift(time, 0.97, 2.11, 3.7) * 1.5 * RAD * g - 4 * RAD * smooth(0.35, 0.6, u) * (1 - smooth(0.65, 0.95, u)) + buzz;
    // nariz (lado -x) baixo no voo, levanta para frear, assenta no pairado
    const nose = 5 * RAD * (1 - smooth(0.35, 0.65, u)) - 5 * RAD * smooth(0.5, 0.72, u) * (1 - smooth(0.75, 1, u))
      + drift(time, 1.37, 0.61, 2.8) * 0.9 * RAD * g + buzz * 0.7;
    body.setFromEuler(eul.set(roll * w, yaw * w, nose * w));
    // a cabeça compensa parte do balanço (não o giro): dá para ver a cabine mexer
    head.setFromEuler(eul.set(roll * w * 0.6, yaw * w, nose * w * 0.6));
  }

  const move = (o, q) => { o.position.sub(pivot).applyQuaternion(body).add(pivot).add(off); o.quaternion.premultiply(q); };

  return {
    start() { running = true; },
    skip() { running = true; t = APPROACH; },
    get arrived() { return t >= APPROACH; },
    /** metros que faltam até o ponto de salto */
    get distance() { return Math.hypot(FROM.x, FROM.y, FROM.z) * (1 - clamp(t / APPROACH, 0, 1)) ** 3; },
    get weight() { return w; },
    update(dt, state) {
      const { mode, dropPhase } = state;
      if (mode === 'paused') { compute(); return; }
      time += dt; if (running) t = Math.min(APPROACH, t + dt);
      if (mode === 'menu') { w = 1; dropT = 0; }
      else if (mode === 'drop' && dropPhase !== 'fall') { dropT += dt; w = 1 - smooth(0, 0.55, dropT); }
      else w = 0;
      compute(); inertia(dt);
    },
    /** depois de rig.update e cameraRig.update (que escrevem a pose sem o balanço) */
    apply(camera, rig) {
      if (w <= 0) { rig.shadow?.quaternion.identity(); return; }
      move(camera, head); camera.position.addScaledVector(lag, w);
      eul.set(lookUp + clamp(lag.z * 0.55 - lag.y * 0.4, -0.05, 0.05) * w, look, clamp(-lag.x * 0.6, -0.04, 0.04) * w); camera.quaternion.multiply(gaze.setFromEuler(eul)); camera.updateMatrixWorld();
      move(rig.group, body); rig.group.position.y += buzzY; rig.group.updateMatrixWorld(true);
      if (rig.shadow) { rig.shadow.quaternion.identity(); move(rig.shadow, body); rig.shadow.updateMatrixWorld(); }
    },
    /** o grupo do helicóptero tem os vértices em coordenadas do mundo, origem em zero */
    applyCabin(group) {
      if (w <= 0 || !group) return;
      group.position.copy(tmp.copy(pivot).negate().applyQuaternion(body).add(pivot).add(off)); group.position.y += buzzY;
      group.quaternion.copy(body);
    },
  };
}
