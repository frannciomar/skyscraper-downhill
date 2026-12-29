// Câmera de capacete: estabilizada, separada da bike. O horizonte quase não treme; quem treme é o guidão (rig).
// Informações para o pós (post.js) viajam em camera.userData.fx.
import * as THREE from 'three';
import { BIKE, G } from '../core/config.js';

const RAD = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const damp = (a, b, rate, dt) => b + (a - b) * Math.exp(-rate * dt);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ok = (x, d = 0) => (Number.isFinite(x) ? x : d);

// Ruído suave 1D (valor em -1..1, contínuo na derivada).
const hash = (n, k) => { const x = Math.sin(n * 127.1 + k * 311.7) * 43758.5453; return (x - Math.floor(x)) * 2 - 1; };
function noise(t, k) { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return hash(i, k) * (1 - u) + hash(i + 1, k) * u; }

// Mola criticamente amortecida: movimento de cabeça, sem ultrapassar.
class Follow {
  constructor(w) { this.w = w; this.x = 0; this.v = 0; }
  set(x) { this.x = x; this.v = 0; }
  to(target, dt, w = this.w) {
    const e = Math.exp(-w * dt), d = this.x - target, t = (this.v + w * d) * dt;
    this.v = (this.v - w * t) * e; this.x = target + (d + t) * e; return this.x;
  }
}

export function createCameraRig({ camera, track, rig, bus }) {
  camera.rotation.order = 'YXZ';
  const fx = camera.userData.fx = { menu: 0, vel: new THREE.Vector3(), omega: new THREE.Vector3(), tumble: 0, cut: true, inside: 0, air: 0, height: 0 };
  const gaps = (track?.sections || []).filter((c) => c.type === 'gap').map((c) => ({ s0: c.s0, s1: c.s1 }));

  const yaw = new Follow(9), pitch = new Follow(8), roll = new Follow(9), fov = new Follow(3.2);
  const crouch = new Follow(11), lean = new Follow(14), bikePitch = new Follow(9);
  const tBack = new Follow(11), tUp = new Follow(11), tLat = new Follow(11), tPitch = new Follow(9), tRoll = new Follow(9);
  let snap = true, time = 0, menuT = 0, menuOn = false, shake = 0, rough = 0, airK = 0, crash = null;
  let dip = 0, dipV = 0;                 // mergulho no pouso (mola com um rebote pequeno)
  let headY = 0, headV = 0;              // altura filtrada: apaga degraus, não atrasa em ladeira
  let dropT = 0, fell = false, kick = 0, kickV = 0, punch = 0, gust = 0;   // saída pela porta, tranco lateral e abertura da lente no pouso
  const last = new THREE.Vector3(), vel = new THREE.Vector3(), pos = new THREE.Vector3(), tmp = new THREE.Vector3();
  const ridePos = new THREE.Vector3(), rideQ = new THREE.Quaternion(), menuPos = new THREE.Vector3(), menuQ = new THREE.Quaternion();
  const prevQ = new THREE.Quaternion(), dq = new THREE.Quaternion(), eul = new THREE.Euler(0, 0, 0, 'YXZ'), mq = new THREE.Quaternion();
  const a = {}, b = {};

  bus?.on('land', (d) => { const k = clamp(ok(d?.strength, 0.5), 0.12, 1); dipV -= 3.9 * k; shake = Math.max(shake, k); kickV += (Math.random() < 0.5 ? -1 : 1) * 0.55 * k * k; punch = Math.max(punch, k); });
  bus?.on('step', (d) => { shake = Math.max(shake, 0.10 + 0.12 * clamp(ok(d?.strength, 0.5), 0, 1)); });
  bus?.on('bump', (d) => { const k = clamp(ok(d?.strength, 0.5), 0, 1); shake = Math.max(shake, 0.3 * k); dipV -= 0.5 * k; });
  bus?.on('scrape', () => { shake = Math.max(shake, 0.22); });

  function gapInfo(s) { for (const g of gaps) if (g.s1 > s) return g; return null; }

  // Pose para ler o painel: ele ocupa ~90% da largura e fica abaixo do centro, com a cena por cima.
  function menuPose(aspect) {
    const m = rig?.panelMesh; if (!m) return null;
    m.updateWorldMatrix(true, false);
    const F = aspect < 0.8 ? 62 : 44, th = Math.tan(F * RAD / 2);
    const w = BIKE.panelW, h = BIKE.panelH;
    const d = Math.max(w / (0.90 * 2 * th * aspect), h / (0.62 * 2 * th));
    m.getWorldQuaternion(mq);
    // recua pela normal; sobe a mira para o painel ficar a ~66% da altura no retrato (polegar), ~58% na tela larga
    const up = Math.atan((aspect < 0.8 ? 0.34 : 0.16) * th);
    menuQ.copy(mq).multiply(dq.setFromAxisAngle(tmp.set(1, 0, 0), up));
    menuPos.set(0, 0, d).applyQuaternion(menuQ);
    const down = tmp.set(0, d * Math.tan(up), 0).applyQuaternion(menuQ);
    menuPos.add(down).add(m.getWorldPosition(ridePosTmp));
    return F;
  }
  const ridePosTmp = new THREE.Vector3();

  // Onde o corpo bate: segue a parábola da queda contra o cenário (poucos raios, só no instante da queda).
  const ray = new THREE.Raycaster(), hits = [];
  function cast(from, to) {
    const root = rig?.group?.parent; if (!root) return null;
    ray.layers.set(0); ray.ray.origin.copy(from); ray.ray.direction.subVectors(to, from); ray.far = ray.ray.direction.length(); if (ray.far < 0.01) return null;
    ray.near = 0; ray.ray.direction.normalize(); hits.length = 0;
    for (const o of root.children) if (o !== rig.group && o !== rig.shadow) ray.intersectObject(o, true, hits);
    let best = null;
    for (const h of hits) if (h.face && !h.object.isInstancedMesh && (!best || h.distance < best.distance)) best = h;
    return best && { t: best.distance / ray.far, p: best.point.clone(), n: best.face.normal.clone().transformDirection(best.object.matrixWorld) };
  }
  function planCrash(c) {
    const A = c.p.clone(), B = new THREE.Vector3(), at = (t, o) => o.copy(c.p).addScaledVector(c.v, t).setY(c.p.y + c.v.y * t - G * t * t / 2);
    c.floor = -Infinity; c.wall = null;
    for (const [t0, t1] of [[0, 0.3], [0.3, 0.7], [0.7, 1.2], [1.2, 1.8]]) {
      const h = cast(at(t0, A), at(t1, B)); if (!h) continue;
      if (h.n.dot(ray.ray.direction) > 0) h.n.negate();
      if (h.n.y > 0.4) { c.floor = h.p.y + 0.24; return; }
      c.wall = { t: Math.max(0, t0 + (t1 - t0) * h.t - 0.03), n: h.n };
      const d = cast(A.copy(h.p).addScaledVector(h.n, 0.35), B.copy(A).setY(A.y - 14)); if (d) c.floor = d.p.y + 0.24; // depois da parede, cai rente a ela
      return;
    }
  }

  function startCrash(s) {
    const v = vel.clone().multiplyScalar(0.8);
    const g = gapInfo(s.s);
    const overVoid = typeof s.overVoid === 'boolean' ? s.overVoid : ok(s.height) > 3 || !!(g && s.s >= g.s0 - 0.5 && s.s <= g.s1);
    if (!overVoid) v.y = Math.max(v.y, 0) + 1.6;
    crash = { t: 0, p: camera.position.clone(), v, q: camera.quaternion.clone(), overVoid, hit: false, side: Math.sign(ok(s.lean) || ok(s.lat) || 1),
      w: new THREE.Vector3(overVoid ? -1.6 : -6.5, 0.8, 0) };
    crash.w.z = -crash.side * (overVoid ? 1.7 : 3.4);
    if (overVoid) planCrash(crash); else crash.floor = ok(s.groundY, s.pos.y) + 0.24;
    const h = ok(s.heading);
    crash.end = new THREE.Quaternion().setFromEuler(new THREE.Euler(16 * RAD, -h + 2.5 * crash.side, -62 * RAD * crash.side, 'YXZ'));
  }
  function updateCrash(dt) {
    const c = crash; c.t += dt;
    c.v.y -= G * dt;
    if (c.wall && c.t >= c.wall.t) { c.v.addScaledVector(c.wall.n, -1.35 * Math.min(0, c.v.dot(c.wall.n))); c.v.x *= 0.35; c.v.z *= 0.35; c.w.set(-2, 3 * c.side, -2 * c.side); c.wall = null; shake = 1; }
    c.p.addScaledVector(c.v, dt);
    if (c.p.y < c.floor) {
      c.p.y = c.floor;
      if (!c.hit) { c.hit = true; shake = 1; }
      if (c.v.y < 0) c.v.y *= -0.28;
      const f = Math.exp(-5.5 * dt); c.v.x *= f; c.v.z *= f;
    }
    if (c.hit) c.w.multiplyScalar(Math.exp(-2.6 * dt));
    const an = c.w.length() * dt;
    if (an > 1e-6) c.q.multiply(dq.setFromAxisAngle(tmp.copy(c.w).normalize(), an));
    if (c.hit) c.q.slerp(c.end, 1 - Math.exp(-smooth(0.55, 1.2, c.t) * 7 * dt));
    camera.position.copy(c.p); camera.quaternion.copy(c.q);
    const e = shake * 0.03;
    camera.rotateX(noise(time * 24, 1) * e); camera.rotateY(noise(time * 21, 2) * e);
    fx.vel.copy(c.v); fx.tumble = c.hit ? Math.max(0, 1 - (c.t - 0.5) * 1.4) : 1;
  }

  function update(dt, s) {
    dt = clamp(ok(dt), 0, 0.1); time += dt;
    const aspect = camera.aspect, mode = s.mode, moving = mode === 'ride' || mode === 'drop' || mode === 'finish';
    pos.set(ok(s.pos.x), ok(s.pos.y), ok(s.pos.z));
    // salto de posição (reset, respawn) sem aviso = corte
    if (pos.distanceTo(last) > 3 + 70 * dt) snap = true;
    if (snap) { crash = null; vel.set(0, 0, 0); if (moving && s.mode !== 'drop') { track.sample(s.s, a); vel.set(Math.sin(s.heading), a.slope || 0, -Math.cos(s.heading)).multiplyScalar(ok(s.speed)); } }
    else if (dt > 0) { tmp.copy(pos).sub(last).divideScalar(dt); vel.lerp(tmp, 1 - Math.exp(-18 * dt)); }
    last.copy(pos);

    const hs = Math.hypot(vel.x, vel.z), h = ok(s.heading), air = !!s.airborne && moving;
    airK = snap ? +air : damp(airK, +air, air ? 22 : 30, dt);
    rough = damp(rough, ok(s.roughness), 5, dt);
    shake *= Math.exp(-9 * dt);

    // --- altura da cabeça: rastreador de 2ª ordem (sem atraso em ladeira constante)
    if (snap) { headY = pos.y; headV = vel.y; dip = dipV = 0; }
    else {
      const w = air ? 16 : 7.5, e = pos.y - headY;
      headV += (w * w * e - (air ? G : 0) * smooth(0, 0.1, ok(s.airTime))) * dt;
      headY += (headV + 1.5 * w * e) * dt;
      const off = clamp(headY - pos.y, -0.13, 0.13);
      if (headY - pos.y !== off) { headY = pos.y + off; headV = damp(headV, vel.y, 12, dt); }
    }
    if (snap) kick = kickV = punch = gust = 0; kickV += (-190 * kick - 11 * kickV) * dt; kick += kickV * dt; punch *= Math.exp(-7 * dt);
    gust = damp(gust, air ? smooth(6, 22, Math.hypot(hs, ok(s.vy, vel.y))) * smooth(0.15, 0.8, ok(s.airTime)) : 0, 6, dt);   // ar batendo no capacete em queda rápida
    { const w = 13.5, z = 0.5; dipV += (-w * w * dip - 2 * z * w * dipV) * dt; dip = clamp(dip + dipV * dt, -0.21, 0.05); }

    // --- para onde o piloto olha
    const wideK = smooth(0.7, 1.5, aspect);         // 0 = retrato, 1 = paisagem (computador)
    const PITCH = -Math.atan((0.45 + 0.11 * wideK) * Math.tan(fov.x * RAD / 2)); // ponto de fuga a ~28% do topo (22% na tela larga)
    let yawT = h, slope = 0, pre = 0;
    if (mode !== 'drop' && mode !== 'menu') {
      const look = clamp(hs * 0.75, 5, 16);
      track.sample(s.s, a); track.point(s.s + look, ok(s.lat) * 0.4, b);
      const dx = b.x - pos.x, dz = b.z - pos.z;
      if (Math.hypot(dx, dz) > 2) yawT = h + clamp(wrap(Math.atan2(dx, -dz) - h) * 0.95, -17 * RAD, 17 * RAD);
      slope = Math.atan2(b.y - a.y, look);
      const g = gapInfo(s.s);
      if (g && !air && hs > 2) pre = 1 - smooth(0.1, 0.55, (g.s0 - s.s) / hs);
    }
    let pitchT = clamp(PITCH + slope * 0.36, -46 * RAD, -18 * RAD) - pre * 5 * RAD;
    if (air) {
      const H = Math.max(0, ok(s.height)), vy = ok(s.vy, vel.y);
      const t = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * G * H))) / G;
      const land = Math.atan2(-(H + 1.5), hs * t + 5);
      pitchT = clamp(land + 9 * RAD, -58 * RAD, PITCH - 5 * RAD);
      if (mode === 'drop') pitchT -= 15 * RAD * smooth(0.02, 0.3, ok(s.airTime)) * smooth(0.25, 0.75, t); // olha o vazio
      pitchT = Math.max(pitchT, -66 * RAD);
    } else if (mode === 'drop') pitchT = -37 * RAD;  // rolando até a porta, olha a soleira
    // --- manobra: a cabeça continua olhando o pouso, mas o corpo se desloca e o olhar mostra a bike
    let tb = 0, tu = 0, tl = 0, tp = 0, tr = 0;
    if (s.trick?.name && s.trick.amount > 0) {
      const A = clamp(ok(s.trick.amount), 0, 1), D = s.trick.dir < 0 ? -1 : 1;
      if (s.trick.name === 'whip') { tu = 0.06; tb = 0.10; tl = -0.14 * D; tp = -1; tr = -8 * D; }
      else if (s.trick.name === 'barspin') { tu = 0.10; tb = 0.12; tp = -2; }
      else if (s.trick.name === 'superman') { tu = 0.10; tb = 0.34; tp = 3; }
      else if (s.trick.name === 'nohands') { tu = 0.12; tb = 0.14; tp = -3; }
      else if (s.trick.name === 'tabletop') { tu = 0.08; tb = 0.06; tl = -0.22 * D; tp = -2; tr = -13 * D; }
      tb *= A; tu *= A; tl *= A; tp *= A * RAD; tr *= A * RAD;
    }
    // saída do helicóptero: abaixa e recua para tomar impulso, joga o peso para a frente, solta o corpo no vazio
    if (mode === 'drop') {
      dropT += dt; const fall = s.dropPhase === 'fall';
      if (fall && !fell) { fell = true; shake = Math.max(shake, 0.42); dipV += 0.55; kickV += 0.16; }
      if (!fall) { const load = smooth(0, 0.28, dropT) * (1 - smooth(0.34, 0.75, dropT)); tb += 0.10 * load - 0.05 * smooth(0.45, 0.95, dropT); tu -= 0.10 * load; tp += 3.5 * RAD * load; }
      else { const k = smooth(0, 0.35, ok(s.airTime)); tu += 0.07 * k; tb += 0.07 * k; }
    } else { dropT = 0; fell = false; }
    if (snap) { tBack.set(0); tUp.set(0); tLat.set(0); tPitch.set(0); tRoll.set(0); }
    else { tBack.to(tb, dt); tUp.to(tu, dt); tLat.to(tl, dt); tPitch.to(tp, dt); tRoll.to(tr, dt); }
    const leanT = clamp(ok(s.lean), -0.8, 0.8);
    const crouchT = -0.10 * Math.max(pre, ok(s.crouch)) - 0.05 * airK;
    const fast = smooth(6, 17, hs);
    const wide = Math.atan(Math.tan(59 * RAD) / aspect) * 2 / RAD; // tela larga: limita a abertura horizontal
    const fovT = Math.min(103 + 5 * fast + 2 * airK, wide);
    if (snap) {
      yaw.set(yawT); pitch.set(pitchT); roll.set(-leanT * 0.45); lean.set(leanT); bikePitch.set(ok(s.pitch)); crouch.set(crouchT); fov.set(fovT);
    } else {
      yaw.x = yawT + wrap(yaw.x - yawT);
      yaw.to(yawT, dt); pitch.to(pitchT, dt, air ? 7 : 8.5); roll.to(clamp(-leanT * 0.45, -0.42, 0.42), dt);
      lean.to(leanT, dt); bikePitch.to(ok(s.pitch), dt); crouch.to(crouchT, dt); fov.to(fovT, dt);
    }

    // --- tremor residual da estabilização: 1–4 Hz + um pouco de 6–12 Hz; zero no ar
    const live = moving ? smooth(1, 9, hs) * (1 - airK) : 0, amp = live * (0.0016 + 0.0036 * rough);
    const breath = Math.sin(time * 1.9) * 0.0022 * (1 - live);
    const jx = noise(time * 3.1, 3) * amp + noise(time * 9.3, 4) * amp * 0.35 + noise(time * 23, 5) * shake * shake * 0.016 + breath + noise(time * 7.3, 31) * gust * 0.0055 + noise(time * 17, 32) * gust * 0.0016;
    const jy = noise(time * 2.4, 6) * amp * 0.75 + noise(time * 8.1, 7) * amp * 0.2 + noise(time * 19, 8) * shake * shake * 0.007 + noise(time * 0.35, 9) * 0.004 * (1 - live) + noise(time * 6.1, 33) * gust * 0.0045;
    const jz = noise(time * 1.9, 10) * amp * 0.8 + noise(time * 5.2, 34) * gust * 0.0075 + kick;

    // --- posição do olho (tronco acompanha a bike; do guidão para cima, só a inclinação da cabeça)
    const L = lean.x, R = -roll.x, bh = BIKE.handlebar[1], arm = BIKE.eye[1] - bh, P = clamp(bikePitch.x, -0.9, 0.9) * 0.6, eh = BIKE.eye[1], ez = BIKE.eye[2];
    const lx = Math.sin(L) * bh * 0.96 + Math.sin(R) * arm + tLat.x, up = (Math.cos(L) * bh + Math.cos(R) * arm) * Math.cos(P) - Math.sin(P) * ez, back = ez * Math.cos(P) + Math.sin(P) * eh + tBack.x;
    ridePos.set(pos.x + Math.cos(h) * lx - Math.sin(h) * back, headY + up + crouch.x + dip + tUp.x, pos.z + Math.sin(h) * lx + Math.cos(h) * back);
    rideQ.setFromEuler(eul.set(pitch.x + tPitch.x + dip * 0.75 + jx, -yaw.x + jy, roll.x + tRoll.x + jz));

    // --- menu: inclina-se até o painel
    if (menuOn && crash && mode !== 'crash') crash = null;
    menuT = clamp(menuT + (menuOn ? dt / 0.95 : -dt / 0.7), 0, 1);
    const k = menuT * menuT * menuT * (menuT * (menuT * 6 - 15) + 10);
    fx.tumble = 0;
    let f = fov.x + 3.2 * punch;
    if (mode === 'crash' && crash) updateCrash(dt);
    else {
      if (mode !== 'crash') crash = null;
      camera.position.copy(ridePos); camera.quaternion.copy(rideQ); fx.vel.copy(vel);
      const F = k > 0 ? menuPose(aspect) : null;
      if (F) {
        camera.position.lerp(menuPos, k); camera.quaternion.slerp(menuQ, k);
        camera.rotateX(breath * 0.6 * k); camera.rotateY(noise(time * 0.35, 9) * 0.002 * k);
        // interpola a tangente: zoom com ritmo uniforme
        f = 2 * Math.atan(Math.tan(f * RAD / 2) * (1 - k) + Math.tan(F * RAD / 2) * k) / RAD;
      }
    }
    if (Math.abs(camera.fov - f) > 1e-4) { camera.fov = f; }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    // --- velocidade angular no espaço da câmera, para o borrão
    if (snap || dt <= 0) fx.omega.set(0, 0, 0);
    else {
      dq.copy(prevQ).invert().multiply(camera.quaternion); if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
      tmp.set(dq.x, dq.y, dq.z).multiplyScalar(2 / dt); fx.omega.lerp(tmp, 1 - Math.exp(-40 * dt));
    }
    prevQ.copy(camera.quaternion);
    fx.menu = k; fx.air = airK; fx.height = Math.max(0, ok(s.height));
    fx.inside = damp(fx.inside, +(s.zone === 'inside'), 6, dt);
    if (snap) fx.cut = true;   // post consome
    snap = false;
    lastState = s;
  }
  let lastState = null;
  return {
    update,
    menu(on) { menuOn = !!on; },
    cut() { snap = true; crash = null; },
    crash() { if (lastState) startCrash(lastState); },
  };
}
