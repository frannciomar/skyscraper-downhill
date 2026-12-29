// Piloto e bike em primeira pessoa. A câmera (fx/camera.js) é estável; aqui a bike vibra solta e braços/pernas ligam os dois por IK.
// Malhas: assets/models/rig.bin (geradas por assets/models/_src). Tudo na camada 1; só a sombra fica na 0.
import { BIKE } from '../core/config.js';
import { loadMeshes, mirrored, createMaterials } from './model.js';
import { createShadow } from './shadow.js';
import { createCabin, SUNLIGHT } from './cabin.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const ok = (x, d = 0) => (Number.isFinite(x) ? x : d);
const lerp = (a, b, t) => a + (b - a) * t;

// Medidas iguais às de _src/pose.py e _src/bike.py (lado direito).
const AX = 54 * Math.PI / 180, U = [0, Math.sin(AX), Math.cos(AX)], FW = [0, Math.cos(AX), -Math.sin(AX)];
const HEAD = [0, 0.37 - 0.045 * FW[1] + 0.7 * U[1], -0.80 - 0.045 * FW[2] + 0.7 * U[2]];
let WRIST, ELBOW;   // vêm de rig.bin (skel)
const GRIP = [0.263, 1.052, -0.284], SHOULDER = [0.20, 1.385, 0.215];
const FRONT = [0, 0.37, -0.80], PANEL = [0, 1.078, -0.268];   // entre-eixos e painel ajustados para o pneu aparecer acima da tela
const HIP = [0.10, 0.98, 0.25], KNEE = [0.195, 0.775, -0.125], ANKLE = [0.138, 0.468, -0.052];
const BB = [0, 0.345, 0], CRANK = 0.165, PEDX = 0.090, SHOEX = 0.142, TRAVEL = 0.17, SAG = 0.25;

class Spring { constructor(f, z) { this.w = f * 6.2832; this.z = z; this.x = 0; this.v = 0; }
  step(dt, t = 0) { this.v += ((t - this.x) * this.w * this.w - 2 * this.z * this.w * this.v) * dt; this.x += this.v * dt; return this.x; } }

export function createRig({ THREE, renderer, settings, track, world }) {
  const V = (a) => new THREE.Vector3(...a), Q = () => new THREE.Quaternion();
  const group = new THREE.Group(); group.name = 'rig'; group.rotation.order = 'YXZ';
  const sun = world?.sun?.dir ? new THREE.Vector3().copy(world.sun.dir).normalize() : new THREE.Vector3(-0.5, 0.75, -0.35).normalize();
  if (sun.y < 0) sun.negate();
  const cabine = createCabin({ THREE, renderer, world, sunDir: sun });
  const M = createMaterials({ THREE, renderer, sunDir: sun, cab: cabine?.light, SUNLIGHT }), sh = createShadow({ THREE, renderer, track, sunDir: sun });

  // nós: bike (inclina, manobra) > chassi, balança; direção (gira) > garfo (desliza) > roda
  const node = (p, parent) => { const g = new THREE.Group(); if (p) g.position.set(...p); parent.add(g); return g; };
  const bike = node(null, group), steer = node(HEAD, bike), steerIn = node(HEAD.map((x) => -x), steer), fork = node(null, steerIn);
  const wheelF = node(FRONT, fork), wheelR = node(BIKE.rearWheel, bike), crank = node(BB, bike);
  const pedal = [1, -1].map((s) => node([s * PEDX, 0, s * CRANK], crank));    // direita, esquerda

  const panelMat = new THREE.MeshBasicMaterial({ color: 0x050607, toneMapped: false, fog: false });
  const panelMesh = new THREE.Mesh(new THREE.PlaneGeometry(BIKE.panelW, BIKE.panelH), panelMat);
  panelMesh.position.set(...PANEL); panelMesh.rotation.x = -0.9; panelMesh.name = 'painel'; steerIn.add(panelMesh);

  const layer = (o) => o.traverse((x) => x.layers.set(1)); layer(group);

  // ---------- malhas
  let hands = null, limbs = null, wheels = [], shoes = [], levers = [];
  const boneBind = {};
  const ready = loadMeshes(THREE).then((G) => {
    const mb = M.bike(), add = (g, m, parent, off) => { const o = new THREE.Mesh(g, m); if (off) o.position.set(...off); o.receiveShadow = true; o.frustumCulled = false; parent.add(o); return o; };
    const neg = (a) => a.map((x) => -x);
    add(G.steer, mb, steerIn); add(G.lowers, mb, fork); add(G.frame, mb, bike); add(G.cranks, mb, crank, neg(BB));
    const hs = add(G.housing, mb, panelMesh); hs.name = 'carcaca';
    add(G.pedal, mb, pedal[0]); const PL = mirrored(THREE, G.pedal); add(PL, mb, pedal[1]);
    const mk = M.bike({ transparent: true }), W = neg(FRONT);
    for (const w of [wheelF, wheelR]) { add(G.wheel, mb, w, W); const bl = add(G.blur, mb, w, W), kn = add(G.knobs, mk, w, W); kn.renderOrder = 1; wheels.push({ w, bl, kn }); }
    wheels.mat = mk;
    // manetes: giram no pivo quando freia
    const K = G.skel; WRIST = K.wrist; ELBOW = K.elbow;
    levers = [1, -1].map((s) => { const n = node([K.lever[0] * s, K.lever[1], K.lever[2]], steerIn); add(s > 0 ? G.lever : mirrored(THREE, G.lever), mb, n, [-K.lever[0] * s, -K.lever[1], -K.lever[2]]); return { n, ax: new THREE.Vector3(K.laxis[0], K.laxis[1] * s, K.laxis[2] * s), a: -K.pull * s }; });
    // luvas: uma malha contínua com 17 ossos (palma, punho, 3 por dedo); poses resolvidas em _src/handskel.py
    const mh = M.cloth('hand'), mc = M.cloth('cloth'), HL = mirrored(THREE, G.hand);
    hands = [1, -1].map((s) => {
      const pose = {}; for (const k in K.pose) pose[k] = K.pose[k].map((q) => new THREE.Quaternion(q[0], q[1] * s, q[2] * s, q[3]));
      const bones = K.par.map((p, i) => { const b = new THREE.Bone(); b.position.set(K.off[i][0] * s, K.off[i][1], K.off[i][2]); b.quaternion.copy(pose.bind[i]); return b; });
      bones.forEach((b, i) => { if (K.par[i] >= 0) bones[K.par[i]].add(b); });
      bones[0].updateMatrixWorld(true); const inv = bones.map((b) => b.matrixWorld.clone().invert()), m = new THREE.SkinnedMesh(s > 0 ? G.hand : HL, mh); m.frustumCulled = false; m.receiveShadow = true;
      group.add(bones[0], m); m.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4());
      return { s, root: bones[0], bones, pose, m, rel: 0, op: 0, W: new THREE.Vector3(K.w[0] * s, K.w[1], K.w[2]), F: new THREE.Vector3(K.fore[0] * s, K.fore[1], K.fore[2]), len: K.len, sw: Q() };
    });
    // membros: 2 ossos cada; pesos pela posição em relação à junta
    const limb = (g, A, B, C, s, soft) => {
      const sx = (a) => new THREE.Vector3(a[0] * s, a[1], a[2]), a = sx(A), b = sx(B), c = sx(C);
      const t = b.clone().sub(a).normalize().add(c.clone().sub(b).normalize()).normalize(), p = g.attributes.position, n = p.count, si = new Uint8Array(n * 4), sw = new Float32Array(n * 4), v = new THREE.Vector3();
      for (let i = 0; i < n; i++) { const k = smooth(-soft, soft, v.fromBufferAttribute(p, i).sub(b).dot(t)); si[i * 4 + 1] = 1; sw[i * 4] = 1 - k; sw[i * 4 + 1] = k; }
      const gg = new THREE.BufferGeometry(); for (const k in g.attributes) gg.setAttribute(k, g.attributes[k]); gg.setIndex(g.index);
      gg.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); gg.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
      const b0 = new THREE.Bone(), b1 = new THREE.Bone(); group.add(b0, b1);
      const pole = b.clone().sub(a), q0 = frame(a, b, c, a, b, Q()), q1 = frame(a, b, c, b, c, Q());
      const i0 = new THREE.Matrix4().compose(a, q0, new THREE.Vector3(1, 1, 1)).invert(), i1 = new THREE.Matrix4().compose(c, q1, new THREE.Vector3(1, 1, 1)).invert();
      const m = new THREE.SkinnedMesh(gg, mc); m.frustumCulled = false; m.receiveShadow = true; group.add(m); m.bind(new THREE.Skeleton([b0, b1], [i0, i1]), new THREE.Matrix4());
      return { b0, b1, m, l0: a.distanceTo(b), l1: b.distanceTo(c), a: new THREE.Vector3(), b: new THREE.Vector3(), c: new THREE.Vector3() };
    };
    const AL = mirrored(THREE, G.arm), LL = mirrored(THREE, G.leg);
    limbs = { arm: [limb(G.arm, SHOULDER, ELBOW, WRIST, 1, 0.07), limb(AL, SHOULDER, ELBOW, WRIST, -1, 0.07)], leg: [limb(G.leg, HIP, KNEE, ANKLE, 1, 0.09), limb(LL, HIP, KNEE, ANKLE, -1, 0.09)] };
    const SL = mirrored(THREE, G.shoe); shoes = [add(G.shoe, mb, group), add(SL, mb, group)];
    limbs.arm[0].m.onBeforeRender = (_r, _s, c) => { if (c.isPerspectiveCamera) cam = c; };
    layer(group); pose(0); 
  });
  const allReady = Promise.all([ready, cabine?.ready]);
  allReady.catch((e) => console.error('Modelo da bike não carregou:', e));

  // base ortonormal: Y ao longo do osso, Z no plano da dobra (sem torção espúria)
  const fx = new THREE.Vector3(), fy = new THREE.Vector3(), fz = new THREE.Vector3(), fm = new THREE.Matrix4();
  function frame(A, B, C, p, q, out) {
    fy.subVectors(q, p).normalize(); fx.subVectors(B, A).cross(fz.subVectors(C, B)); if (fx.lengthSq() < 1e-9) fx.set(1, 0, 0); fx.normalize();
    fz.crossVectors(fx, fy).normalize(); fx.crossVectors(fy, fz); return out.setFromRotationMatrix(fm.makeBasis(fx, fy, fz));
  }
  const kd = new THREE.Vector3(), kp = new THREE.Vector3();
  // a: raiz (pode ceder se o alvo estiver longe), c: ponta fixa, pole: para onde a junta aponta
  function solve(L, a, c, pole, stretch) {
    kd.subVectors(c, a); let d = kd.length(); const max = (L.l0 + L.l1) * 0.985;
    let f = 1;
    if (d > max) { if (stretch) f = d / max; else { a.addScaledVector(kd, (d - max) / d); kd.subVectors(c, a); d = max; } }
    const l0 = L.l0 * f, l1 = L.l1 * f; L.b0.scale.set(1, f, 1); L.b1.scale.set(1, f, 1);
    const x = clamp((l0 * l0 - l1 * l1 + d * d) / (2 * d), -l0, l0), h = Math.sqrt(Math.max(0, l0 * l0 - x * x));
    kd.divideScalar(d); kp.copy(pole).addScaledVector(kd, -pole.dot(kd)).normalize();
    L.a.copy(a); L.c.copy(c); L.b.copy(a).addScaledVector(kd, x).addScaledVector(kp, h);
    L.b0.position.copy(L.a); frame(L.a, L.b, L.c, L.a, L.b, L.b0.quaternion); L.b1.position.copy(L.c); frame(L.a, L.b, L.c, L.b, L.c, L.b1.quaternion);
  }

  // olho em relação ao rig (quadro anterior): os ombros nascem sempre atrás do plano da câmera, então nenhuma ponta de manga aparece
  let cam = null, eyeOk = false; const eyeM = new THREE.Matrix4(), eye = new THREE.Vector3(), look = new THREE.Vector3(), eR = new THREE.Vector3(), eU = new THREE.Vector3();
  // na queda o corpo se solta da bike e segue a câmera: mãos e pernas passam a nascer do olho
  let fall = 0, wasCrash = false; const eye0 = new THREE.Vector3(), eD = new THREE.Vector3();
  function readEye(s) {
    const crash = s.mode === 'crash';
    if (wasCrash && !crash) { fall = 0; settle(s); eyeOk = false; wasCrash = false; return; }
    fall = crash ? smooth(0, 0.28, ok(s.crashTime)) : 0;
    eyeOk = false; if (!cam || s.mode === 'menu' || s.mode === 'paused') { wasCrash = crash; return; }
    eyeM.copy(group.matrixWorld).invert().multiply(cam.matrixWorld); eye.setFromMatrixPosition(eyeM); look.setFromMatrixColumn(eyeM, 2).negate().normalize();
    if (crash) {  // o olho lido é do quadro anterior: adianta pelo movimento relativo
      if (!wasCrash) eD.set(0, 0, 0); else eD.subVectors(eye, eye0).clampLength(0, 0.6);
      eye0.copy(eye); eye.add(eD); eyeOk = true; wasCrash = true; return;
    }
    eyeOk = Math.abs(eye.x) < 0.9 && eye.y > 1.15 && eye.y < 2.2 && Math.abs(eye.z) < 1.3;
  }

  // ---------- estado da animação
  const spY = new Spring(3.6, 0.42), spP = new Spring(4.3, 0.36), spR = new Spring(5.2, 0.34), spS = new Spring(5.0, 0.42), spZ = new Spring(4.0, 0.5);
  let compF = SAG, compV = 0, lastImpact = 0, wheelA = 0, crankA = 0, cadence = 0, inside = 0, cabin = 0, wasAir = false, time = 0, kick = 0, brake = 0, airK = 0, lastS = null, lean = 0, pitch = 0, crouch = 0;
  const trick = { name: '', dir: 1, a: 0, spin: 0 };
  // recomeço limpo depois da queda: nada da pose anterior sobra no primeiro quadro
  function settle(s) {
    for (const k of [spY, spP, spR, spS, spZ]) k.x = k.v = 0;
    lean = ok(s.lean); pitch = ok(s.pitch); crouch = ok(s.crouch); airK = brake = cadence = compV = 0; compF = SAG; wasAir = false; lastImpact = ok(s.impact);
    trick.name = ''; trick.a = trick.spin = 0; hands?.forEach((h) => { h.rel = h.op = 0; });
  }
  const GQ = [1, -1].map((s) => Q().setFromEuler(new THREE.Euler(0, -7 * s * Math.PI / 180, 0)).multiply(Q().setFromEuler(new THREE.Euler(0, 0, 3 * s * Math.PI / 180))));
  const uAx = V(U), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3(), q1 = Q(), q2 = Q(), e1 = new THREE.Euler(0, 0, 0, 'YXZ'), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4(), body = new THREE.Matrix4();
  const sg = (a, s, o) => o.set(a[0] * s, a[1], a[2]);

  function simulate(dt, s) {
    time += dt; const riding = s.mode === 'ride' || s.mode === 'finish' || s.mode === 'crash', air = !!s.airborne, v = ok(s.speed), rough = ok(s.roughness);
    const imp = ok(s.impact), n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    if (imp > lastImpact + 0.02) { const k = clamp(imp * 0.9, 0, 1), r = () => 0.6 + Math.random() * 0.8, d = Math.random() < 0.5 ? -1 : 1; spY.v -= 4.2 * k * r(); spP.v -= 2.6 * k * r(); spR.v += 1.5 * k * r() * d; spS.v += 2.2 * k * r() * -d; spZ.v += 0.4 * k; }
    if (wasAir && !air && riding) { const k = clamp(imp, 0.15, 1); spY.v -= 13 * k; }
    wasAir = air; lastImpact = imp;
    const contact = riding && !air ? smooth(0.5, 7, v) : 0;
    for (let i = 0; i < n; i++) {
      // pancadas irregulares do piso (Poisson), mais fortes e frequentes em piso ruim
      if (contact > 0 && (kick -= h) < 0) {
        kick = -Math.log(1 - Math.random() * 0.98) / (6 + 9 * contact + 8 * rough); const a = contact * (0.07 + 0.75 * rough) * (0.35 + Math.random() * 1.2), d = Math.random() * 2 - 1;
        spY.v += a * 1.0 * (Math.random() < 0.6 ? -1 : 0.7); spP.v += a * 1.5 * (Math.random() * 2 - 1); spR.v += a * 1.6 * d; spS.v += a * 2.2 * (Math.random() * 2 - 1);
      }
      spY.step(h); spP.step(h); spR.step(h); spS.step(h); spZ.step(h);
      const T = air ? 0 : ok(s.compression, SAG); compV += ((T - compF) * 1500 - compV * 48) * h; compF = clamp(compF + compV * h, -0.03, 1.02);
    }
    spY.x = clamp(spY.x, -0.30, 0.08); spP.x = clamp(spP.x, -0.14, 0.12); spR.x = clamp(spR.x, -0.12, 0.12); spS.x = clamp(spS.x, -0.16, 0.16);
    airK += (+air - airK) * (1 - Math.exp(-(air ? 9 : 22) * dt)); brake += (+(!!s.braking) - brake) * (1 - Math.exp(-14 * dt)); crouch += (ok(s.crouch) - crouch) * (1 - Math.exp(-14 * dt));
    lean += (ok(s.lean) - lean) * (1 - Math.exp(-30 * dt)); pitch += (ok(s.pitch) - pitch) * (1 - Math.exp(-30 * dt));
    const z = world?.interiorAt ? world.interiorAt(ok(s.s)) : +(s.zone === 'inside'); inside += (clamp(ok(z), 0, 1) * +(s.mode !== 'menu' && s.mode !== 'drop') - inside) * (1 - Math.exp(-7 * dt));
    // dentro do helicóptero: só luz que entra pela porta
    const cab = s.mode === 'menu' || (s.mode === 'drop' && !air) ? 1 : 0; cabin += (cab - cabin) * (1 - Math.exp(-(dt ? 7 : 1e4) * Math.max(dt, 1e-3)));
    // pedivela: gira só em baixa velocidade; no resto nivela com o pé esquerdo à frente
    const ped = s.pedaling && !air && v > 0.4 && v < 9.5 && s.mode === 'ride'; cadence += ((ped ? clamp(v * 1.05, 3, 8.6) : 0) - cadence) * (1 - Math.exp(-5 * dt)); crankA += cadence * dt;
    if (!ped && cadence < 2.6) { const t = Math.round(crankA / 6.2832) * 6.2832, a = t < crankA - 0.05 ? t + 6.2832 : t; const step = clamp((a - crankA) * 6 * dt, -5 * dt, 5 * dt); crankA += step; cadence *= Math.exp(-6 * dt); }
    wheelA -= (air ? v * 0.97 : v) / BIKE.wheelR * dt; if (wheelA < -1e4) wheelA += Math.round(1e4 / 6.2832) * 6.2832;
    const t = s.trick; const A = t?.name ? clamp(ok(t.amount), 0, 1) : 0;
    if (A > 0) { trick.name = t.name; trick.dir = t.dir < 0 ? -1 : 1; trick.spin = clamp(ok(t.spin, t.name === 'barspin' ? A : 0), 0, 1); }
    trick.a = lerp(trick.a, A, 1 - Math.exp(-40 * dt)); if (trick.a < 0.002) { trick.a = 0; trick.name = ''; trick.spin = 0; }
  }

  // ---------- dedos: cada um mistura as poses no seu tempo (0 indicador, 1 médio, 2 anelar, 3 mínimo, 4 polegar)
  const ID = Q(), wr0 = new THREE.Vector3(), LAG = [0, 0.10, 0.20, 0.28, 0.06];
  function fingers(h, open, fan, brk, gt, idle) {
    const P = h.pose;
    for (let f = 0; f < 5; f++) {
      let o = smooth(LAG[f], LAG[f] + 0.72, open);
      if (gt >= 0) { const c = f === 4 ? 0.02 : 0.012 * (3 - f); o = Math.max(o, idle * (0.42 * smooth(c, c + 0.05, gt) * (1 - smooth(c + 0.07, c + 0.14, gt)) + (f === 0 ? 0.30 : 0.05) * smooth(0.40, 0.43, gt) * (1 - smooth(0.46, 0.52, gt)))); }
      for (let k = 0; k < 3; k++) {
        const b = 2 + f * 3 + k, q = h.bones[b].quaternion.copy(P.grip[b]);
        if (f === 0 && brk > 0.001) q.slerp(P.brake[b], brk);
        if (o > 0) { q.slerp(P.open[b], o); if (fan > 0) q.slerp(P.spread[b], o * fan * (0.8 + 0.2 * Math.sin(time * 4.7 + f * 1.7 + h.s))); }
      }
    }
  }

  // piv: ponto fixo da rotação da manobra
  function rotAbout(obj, piv, e, off) { q1.setFromEuler(e); v1.copy(piv).applyQuaternion(q1); obj.quaternion.copy(q1); obj.position.copy(piv).sub(v1).add(off); }
  const PIV = new THREE.Vector3(0, 0.82, -0.12), off = new THREE.Vector3(), tE = new THREE.Euler(0, 0, 0, 'YXZ'), bm = new THREE.Matrix4();

  function pose(dt) {
    const s = lastS || { speed: 0, steer: 0 }, v = ok(s.speed), A = trick.a, S = smooth(0, 1, A), D = trick.dir, T = trick.name;
    // corpo: acompanha a câmera (ver camera.js): inclina menos que a bike
    const bl = lean * 0.72, bp = pitch * 0.6; body.makeRotationFromEuler(e1.set(bp, 0, -bl));
    let tb = 0, tu = 0;                              // recuo e subida do corpo na manobra (iguais aos da câmera)
    // ---- bike
    let ex = 0, ey = 0, ez = 0, bar = 0; off.set(0, 0, 0);
    if (T === 'whip') { ey = 0.92 * D * S; ez = 0.62 * D * S; ex = 0.10 * S; bar = -0.66 * D * S; off.set(0.03 * D * S, 0.10 * S, -0.02 * S); tb = 0.10; tu = 0.06; }
    else if (T === 'tabletop') { ez = 0.86 * D * S; ey = 0.42 * D * S; ex = 0.10 * S; bar = -0.50 * D * S; off.set(0.04 * D * S, 0.10 * S, -0.13 * S); tb = 0.06; tu = 0.08; }
    else if (T === 'superman') { ex = -0.20 * S; off.set(0, 0.07 * S, 0.17 * S); tb = 0.34; tu = 0.10; }
    else if (T === 'nohands') { ex = 0.24 * S; off.set(0, 0.03 * S, 0.05 * S); tb = 0.14; tu = 0.12; }
    else if (T === 'barspin') { ex = 0.10 * S; off.set(0, 0.02 * S, 0.02 * S); tb = 0.12; tu = 0.10; bar = -D * 6.28319 * trick.spin; }
    const drop = (compF - SAG) * TRAVEL, live = Math.sin(time * 1.7) * 0.0015 * (1 - smooth(0, 2, v));
    off.y += -drop * 0.80 + spY.x + live - crouch * 0.03 + airK * 0.035; off.z += Math.max(0, -spY.x) * 0.95 + spZ.x * 0.3 + airK * 0.02 - 0.34 * Math.max(0, pitch) * (1 - S);   // nariz para cima: braços esticam, o guidão não vem no rosto
    // no ar a bike se solta e torce um pouco
    const sway = airK * (1 - S); ez += spR.x + sway * 0.05 * Math.sin(time * 2.3 + 1); ex += spP.x - drop * 0.30 + sway * 0.05; ey += sway * 0.05 * Math.sin(time * 1.7);
    rotAbout(bike, PIV, tE.set(ex, ey, ez), off); bike.updateMatrix(); bm.makeRotationFromEuler(e1.set(pitch, 0, -lean)); bike.matrix.premultiply(bm); bike.matrix.decompose(bike.position, bike.quaternion, bike.scale);
    // ---- direção, garfo, rodas
    const sa = -ok(s.steer) * lerp(0.34, 0.12, smooth(3, 14, v)) + spS.x + bar - sway * 0.10 * Math.sin(time * 2.9);
    steer.quaternion.setFromAxisAngle(uAx, sa); fork.position.set(...U).multiplyScalar(drop + spY.x * -0.35);
    wheelF.rotation.x = wheelA; wheelR.rotation.x = wheelA + 0.7; wheelR.position.y = BIKE.rearWheel[1] + drop * 0.8;
    if (wheels.length) { const w = v / BIKE.wheelR, k = smooth(4, 13, w); wheels.mat.opacity = 1 - 0.72 * k; wheels.mat.depthWrite = k < 0.5; for (const o of wheels) { o.bl.visible = k > 0.02; o.kn.visible = true; } }
    crank.rotation.x = -crankA; // frente = -Z
    pedal.forEach((p) => { p.rotation.x = crankA; });
    if (!hands) return;
    group.updateMatrixWorld(true); m2.copy(group.matrixWorld).invert();

    // ---- mãos: presas ao guidão ou soltas
    const rel = s.mode === 'paused' ? 0 : fall > 0 ? 1 : T === 'nohands' ? smooth(0.10, 0.75, A) : T === 'barspin' ? smooth(0.08, 0.6, A) * (trick.spin < 0.02 ? 0 : 1 - smooth(0.90, 1, trick.spin)) : 0;
    hands.forEach((h, i) => {
      const sd = h.s;
      // soltar: os dedos abrem primeiro e só então a mão sai; voltar: a mão chega aberta e fecha em volta da manopla
      if (dt) { const go = rel > h.rel - 0.02 && rel > 0.02; h.op = lerp(h.op, go ? 1 : h.rel > 0.10 ? 0.85 : 0, 1 - Math.exp(-(go ? 46 : 22) * dt)); h.rel = lerp(h.rel, go ? rel * smooth(0.35, 0.75, h.op) : rel, 1 - Math.exp(-(i ? 34 : 26) * dt)); } else { h.rel = rel; h.op = rel > 0 ? 1 : 0; }
      m1.multiplyMatrices(m2, steerIn.matrixWorld); v1.set(GRIP[0] * sd, GRIP[1], GRIP[2]).applyMatrix4(m1); q1.setFromRotationMatrix(m1).multiply(GQ[i]);
      const r = fall > 0 ? Math.max(h.rel, fall) : h.rel;
      if (r > 0.001) {
        if (T === 'nohands' || trick.name === '') { v2.set(sd * (0.235 + 0.02 * Math.sin(time * 5 + i)), 1.36 + 0.02 * Math.sin(time * 4.1 + i * 2), -0.46); e1.set(0.75, 0.15 * sd, -0.55 * sd); }
        else { v2.set(sd * 0.215, 1.27 + 0.03 * Math.sin(trick.spin * 6.28), -0.20); e1.set(0.35, 0.1 * sd, -0.25 * sd); }
        v2.applyMatrix4(body); q2.setFromEuler(e1);
        if (eyeOk) {
          // alvo no campo de visão: dorso da mão para o olho, antebraço subindo do canto de baixo do quadro
          const nh = fall > 0 || T !== 'barspin', wk = smooth(0.7, 1.5, cam.aspect), sw = Math.sin(time * 4.3 + i * 2) * 0.012;
          eR.setFromMatrixColumn(eyeM, 0); eU.setFromMatrixColumn(eyeM, 1);
          v2.copy(eye).addScaledVector(look, nh ? 0.50 : 0.46).addScaledVector(eR, sd * lerp(nh ? 0.205 : 0.185, nh ? 0.34 : 0.27, wk)).addScaledVector(eU, (nh ? 0.045 : -0.055) + sw);
          if (fall > 0) v2.addScaledVector(eU, fall * (-0.10 + 0.07 * Math.sin(time * 7.1 + i * 2.6))).addScaledVector(look, fall * 0.05 * Math.sin(time * 5.3 + i * 1.9)).addScaledVector(eR, fall * sd * 0.03 * Math.sin(time * 6.2 + i));
          fz.copy(eU).multiplyScalar(-0.86).addScaledVector(look, -0.42).addScaledVector(eR, (nh ? 0.10 : 0.34) * sd).normalize();
          fy.copy(look).negate(); fx.crossVectors(fy, fz).normalize(); fy.crossVectors(fz, fx); q2.setFromRotationMatrix(fm.makeBasis(fx, fy, fz));
        }
        v1.lerp(v2, r); q1.slerp(q2, r);
      }
      h.root.position.copy(v1); h.root.quaternion.copy(q1);
      // na cabine, de vez em quando alivia e refaz a pegada, uma mão de cada vez; firma antes de sair
      const gt = (time * 0.19 + i * 0.47) % 1, fx1 = s.mode === 'menu' ? cabin * (1 - r) : 0, op = fall > 0 ? Math.max(h.op, fall) : h.op, fan = r * (T === 'nohands' || fall > 0 ? 0.55 + 0.30 * Math.sin(time * 3.1 + i) : 0.15);
      fingers(h, op, fan, brake * (1 - op), fx1 > 0 ? gt : -1, fx1);
      // braço: o osso do punho segue o antebraço
      const L = limbs.arm[i], w = v2;
      const sh0 = v3.set(SHOULDER[0] * sd, SHOULDER[1] - crouch * 0.10 - airK * 0.03, SHOULDER[2]).applyMatrix4(body); sh0.y += tu * S; sh0.z += tb * S;
      if (T === 'whip' || T === 'tabletop') sh0.x -= 0.10 * D * S;
      if (eyeOk) {
        sh0.lerp(kp.set(eye.x + 0.20 * sd, eye.y - 0.17, eye.z + 0.12), Math.max(S, airK * 0.6));
        if (fall > 0) sh0.lerp(kp.copy(eye).addScaledVector(eR.setFromMatrixColumn(eyeM, 0), 0.21 * sd).addScaledVector(eU.setFromMatrixColumn(eyeM, 1), -0.24).addScaledVector(look, -0.10), fall);
        // o ombro cede ao guidão: avança se o braço teria de esticar, recua se ele ficaria dobrado demais
        const reach = kp.copy(h.W).applyQuaternion(q1).add(v1).sub(sh0).length(), give = reach > 0.565 ? Math.min(reach - 0.565, 0.16) : reach < 0.40 ? Math.max(reach - 0.40, -0.12) : 0; if (give) sh0.addScaledVector(kp.normalize(), give);
        const dep = kp.subVectors(sh0, eye).dot(look); if (dep > -0.01) sh0.addScaledVector(look, -0.01 - dep);
      }
      // cotovelo: baixo e um pouco para fora, no referencial do tronco; quanto mais dobrado o braço, mais ele abre para o lado (senão desce abaixo do punho). Em pé, na tela estreita, fica mais junto do corpo para o antebraço aparecer
      const bend = 1 - smooth(0.36, 0.50, kp.copy(h.W).applyQuaternion(q1).add(v1).distanceTo(sh0)); kv.set(lerp(lerp(0.25, 0.60, cam ? smooth(0.7, 1.5, cam.aspect) : 1), 0.92, bend) * sd, lerp(-0.80, -0.50, bend), 0.10).applyMatrix4(rotOnly.extractRotation(body)); if (eyeOk && r > 0) kv.lerp(kp.copy(eU).multiplyScalar(-1).addScaledVector(eR, 0.55 * sd), r);
      wr0.copy(h.W).applyQuaternion(q1).add(v1); q2.copy(q1).invert();
      for (let k = 0; k < 2; k++) {
        w.copy(h.F).applyQuaternion(h.sw).multiplyScalar(h.len).applyQuaternion(q1).add(wr0); solve(L, w1.copy(sh0), w, kv, true);
        h.sw.setFromUnitVectors(h.F, w1.subVectors(L.b, wr0).applyQuaternion(q2).normalize()); const an = 2 * Math.acos(clamp(Math.abs(h.sw.w), 0, 1)); if (an > 0.95) h.sw.slerp(ID, 1 - 0.95 / an);
      }
      h.bones[1].quaternion.copy(h.sw).multiply(h.pose.bind[1]);
    });
    levers.forEach((l) => l.n.quaternion.setFromAxisAngle(l.ax, l.a * brake));

    // ---- pernas
    const off2 = T === 'superman' ? smooth(0.05, 0.8, A) : 0;
    [0, 1].forEach((i) => {
      const sd = i ? -1 : 1, L = limbs.leg[i], sh1 = shoes[i];
      m1.multiplyMatrices(m2, pedal[i].matrixWorld); v1.set(sd * (SHOEX - PEDX), 0.009, 0).applyMatrix4(m1);
      // calcanhar baixo atrás, pé acompanha a bike
      q1.setFromRotationMatrix(m1).multiply(q2.setFromEuler(e1.set(-0.10 + 0.05 * sd, -0.10 * sd, 0)));
      const hip = v3.set(HIP[0] * sd, HIP[1] - crouch * 0.10 - 0.02, HIP[2] + 0.07 + 0.05 * crouch).applyMatrix4(body); hip.y += tu * S; hip.z += tb * S * (T === 'superman' ? 1.4 : 1);
      if (off2 > 0) { hip.y += 0.22 * off2; v2.set(sd * (0.13 + 0.03 * i), 1.02 + 0.05 * i, 1.42).applyMatrix4(body); v1.lerp(v2, off2); q2.setFromEuler(e1.set(-1.15, 0, 0)); q1.slerp(q2, off2); }
      if (fall > 0 && eyeOk) {  // pernas pedalando no ar, abaixo do olho
        const w = Math.sin(time * 6.4 + i * 2.7); eR.setFromMatrixColumn(eyeM, 0); eU.setFromMatrixColumn(eyeM, 1);
        kp.copy(eye).addScaledVector(eU, -0.80).addScaledVector(look, 0.02).addScaledVector(eR, 0.11 * sd); hip.lerp(kp, fall);
        kp.copy(eye).addScaledVector(eU, -1.08 + 0.05 * w).addScaledVector(look, 0.52 + 0.10 * w).addScaledVector(eR, 0.17 * sd); v1.lerp(kp, fall);
        fz.copy(look).negate().addScaledVector(eU, 0.5).normalize(); fx.copy(eR); fy.crossVectors(fz, fx).normalize(); q1.slerp(q2.setFromRotationMatrix(fm.makeBasis(fx, fy, fz)), fall);
      }
      sh1.position.copy(v1); sh1.quaternion.copy(q1);
      const an = v2.set(-0.004 * sd, 0.114, 0.113).applyQuaternion(q1).add(v1);
      const open = T === 'nohands' ? -0.35 * S : (T === 'tabletop' || T === 'whip') ? 0.25 * S : 0;   // joelhos apertam o quadro ao soltar as mãos
      if (eyeOk) {  // a coxa sempre sai pela borda de baixo do quadro
        kp.subVectors(hip, eye); eU.setFromMatrixColumn(eyeM, 1); const need = Math.max(0, kp.dot(look)) * Math.tan(cam.fov * Math.PI / 360) * 1.25 + 0.16 + kp.dot(eU);
        if (need > 0) hip.addScaledVector(eU, -Math.min(need, 0.6));
      }
      solve(L, hip, an, (kv.set((0.32 + open + 0.05 * cabin * Math.sin(time * 0.9 + i * 2.1)) * sd, 0.45, -1).applyMatrix4(rotOnly.extractRotation(body)), fall > 0 && eyeOk ? kv.lerp(kp.copy(look).addScaledVector(eU, 0.5).addScaledVector(eR, 0.3 * sd), fall) : kv), true);
    });
  }
  const kv = new THREE.Vector3(), rotOnly = new THREE.Matrix4();

  // ---------- silhueta para a sombra
  const w1 = new THREE.Vector3(), w2 = new THREE.Vector3();
  const bs = (o, a, b, r) => sh.seg(w1.set(...a).applyMatrix4(o.matrixWorld), w2.set(...b).applyMatrix4(o.matrixWorld), r);
  function shadow(s) {
    const cab = cabine && cabine.light.uCab.value > 0, on = !!limbs && (cab || s.mode !== 'drop') && !(s.overVoid && s.airborne);
    sh.begin();
    if (on) {
      for (const [w, c] of [[wheelF, 0], [wheelR, 1]]) for (let i = 0; i < 14; i++) { const a = i / 14 * 6.2832, b = (i + 1) / 14 * 6.2832, r = 0.342; bs(w, [0, Math.cos(a) * r, Math.sin(a) * r], [0, Math.cos(b) * r, Math.sin(b) * r], 0.028); }
      bs(bike, [0, 0.86, -0.30], [0, 0.745, 0.15], 0.03); bs(bike, [0, 0.80, -0.32], [0, 0.36, 0], 0.036); bs(bike, [0, 0.36, 0], [0, 0.90, 0.22], 0.022); bs(bike, [0, 0.91, 0.10], [0, 0.92, 0.33], 0.05); bs(bike, [0.07, 0.38, 0.04], [0.07, 0.37, 0.5], 0.02); bs(bike, [0, 0.64, 0.10], [0, 0.38, 0.5], 0.02);
      for (const x of [-0.092, 0.092]) bs(steerIn, [x, 1.0, -0.285], [x, 0.37, -0.79], 0.024);
      bs(steerIn, [-0.35, 1.05, -0.275], [0, 1.04, -0.312], 0.014); bs(steerIn, [0.35, 1.05, -0.275], [0, 1.04, -0.312], 0.014); bs(steerIn, [-0.05, 1.075, -0.27], [0.05, 1.075, -0.27], 0.05);
      const O = { matrixWorld: group.matrixWorld }, P = (v) => [v.x, v.y, v.z];
      for (const L of [...limbs.arm]) { bs(O, P(L.a), P(L.b), 0.055); bs(O, P(L.b), P(L.c), 0.045); }
      for (const L of [...limbs.leg]) { bs(O, P(L.a), P(L.b), 0.085); bs(O, P(L.b), P(L.c), 0.06); }
      for (const x of shoes) bs(x, [0, 0.05, -0.07], [0, 0.05, 0.13], 0.045); for (const h of hands) { bs(h.root, [-0.012 * h.s, 0.022, -0.012], [0.02 * h.s, 0.052, 0.058], 0.036); for (const b of [2, 5, 8, 11, 14]) sh.seg(w1.setFromMatrixPosition(h.bones[b].matrixWorld), w2.setFromMatrixPosition(h.bones[b + 2].matrixWorld), 0.011); }
      const a = limbs.arm, l = limbs.leg; v1.addVectors(a[0].a, a[1].a).multiplyScalar(0.5); v2.addVectors(l[0].a, l[1].a).multiplyScalar(0.5);
      bs(O, P(a[0].a), P(a[1].a), 0.09); v3.lerpVectors(v1, v2, 0.45); bs(O, P(v1), P(v3), 0.155); bs(O, P(v3), P(v2), 0.15); bs(O, [v1.x, v1.y + 0.13, v1.z - 0.10], [v1.x, v1.y + 0.17, v1.z - 0.17], 0.135);
    }
    const m = sh.end(s, clamp(inside, 0, 1), on, cab ? cabine.light.uSunL.value : null); if (cab) cabine.setShadow(sh.texture, m || m1, !!m);
  }

  let theme = null, windK = 0;
  const rig = {
    group, shadow: sh.mesh, panelMesh, ready: allReady,
    setPanelTexture(t) { panelMat.map = t; panelMat.color.set(0xffffff); panelMat.needsUpdate = true; },
    setTheme(t) { theme = t; M.setAccent(t.accent); },
    update(dt, s) {
      dt = clamp(ok(dt), 0, 0.1); lastS = s; cabine?.update(dt, s); readEye(s); simulate(dt, s);
      group.position.set(ok(s.pos.x), ok(s.pos.y), ok(s.pos.z)); group.rotation.set(0, -ok(s.heading), 0);
      // a fase que tem sondas de luz já entrega sol e ambiente locais (scene.environmentIntensity); senão, estima aqui
      const vv = Math.hypot(ok(s.speed), Math.min(0, ok(s.vy))); windK += ((cabin > 0.5 ? 0.10 : smooth(5, 24, vv)) - windK) * (1 - Math.exp(-5 * dt)); M.setWind(windK, time);
      const ei = group.parent?.environmentIntensity ?? 1;
      if (cabine?.light.uCab.value > 0) M.setEnv(1, 1); else if (ei !== 1) M.setEnv(ei * 1.2, 1); else M.setEnv(lerp(lerp(1.35, 0.35, inside), 0.10, cabin), 1 - 0.94 * cabin); pose(dt); group.updateMatrixWorld(true); shadow(s);
    },
  };
  return rig;
}
