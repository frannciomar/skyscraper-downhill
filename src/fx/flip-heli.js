// A cambalhota: no trecho 'heli-flip' um helicóptero pesado espera à frente e no alto, em três quartos; quando o jogador embala ele vira para trás numa volta
// grande, bem à vista (coreografia em flip-path.js), e assenta de barriga para cima exatamente no lugar do piso; o jogador pedala na barriga, entre os esquis, e quando sai ele completa o loop mergulhando.
// Quem manda é o voo real: a cada quadro o giro é refeito para terminar antes do toque das rodas, em qualquer ritmo de chegada.
import * as THREE from 'three';
import { G } from '../physics/dynamics.js';
import { rotorGeometry, rotorMaterial } from './news-heli-model.js';
import { flipPose, FLIP_TIME, READY } from './flip-path.js';
import { flipDim, flipBody, flipLights, bellyGeometry, paintFlipBody, paintBelly } from './flip-heli-model.js';

const TAU = Math.PI * 2, clamp = (x, a = 0, b = 1) => x < a ? a : x > b ? b : x;
const sway = (t, a, b, c) => Math.sin(t * a) * .5 + Math.sin(t * b + 1.7) * .32 + Math.sin(t * c + 4.1) * .18;
const LIP = .5, CG = 1.35, HZ = 4.6; // até onde a volta avança com o jogador ainda no chão, altura do centro de massa, giros do rotor por segundo

export async function createFlipHeli({ scene, track, world, sim, settings = {}, env = null, sunDir, sunE }) {
  const all = track.sections, gi = all.findIndex((c) => c.tag === 'heli-flip' && c.type !== 'gap'); if (gi < 1) return null; const sec = all[gi], gap = all[gi - 1];
  const low = /low|baix|econ/i.test(settings.quality || ''), dim = flipDim(sec.length, sec.width || 2.6);
  // eixos do piso: T sentido de quem pedala, U normal, X lateral do aparelho (esquerda de quem pedala)
  const at = (s) => { const n = track.sample(s, {}); return new THREE.Vector3(n.x, 0, n.z); }, A = at(sec.s0), B = at(sec.s1); A.y = sec.y0; B.y = sec.y1; const T = B.clone().sub(A).normalize(), R = new THREE.Vector3(-T.z, 0, T.x).normalize(), U = new THREE.Vector3().crossVectors(R, T).normalize(), X = R.clone().negate(), D = A.clone().add(B).multiplyScalar(.5);
  sunDir ??= world.sun?.dir?.clone() ?? new THREE.Vector3(.56, .616, .555).normalize(); sunE ??= new THREE.Color(5, 4.55, 3.85); const sl = new THREE.Vector3(sunDir.dot(X), sunDir.dot(U), -sunDir.dot(T));

  const q = low ? 2 : 8, [map, orm] = await paintFlipBody(dim, { size: low ? 512 : 1024, aniso: q }), [bm, bn] = await paintBelly(dim, { size: low ? 1024 : 2048, aniso: low ? 4 : 12, sun: sl });
  const std = (o) => new THREE.MeshStandardMaterial({ envMap: env, envMapIntensity: .78, ...o }), mb = std({ map, roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1, vertexColors: true });
  const geo = [flipBody(dim, true), flipBody(dim, false)], g = new THREE.Group(), body = new THREE.Mesh(geo[0], mb), belly = new THREE.Mesh(bellyGeometry(dim), std({ map: bm, normalMap: bn, normalScale: new THREE.Vector2(.9, .9), roughness: .5, metalness: .35, envMapIntensity: .6 }));
  const rm = rotorMaterial(sunDir, sunE, { blades: 4, hz: HZ, chord: 2.3, paint: 'c = mix( vec3( .82, .82, .8 ), vec3( .95, .2, .02 ), step( .5, fract( r * 3. + .12 ) ) ); if( r < .16 ) c = vec3( .08 );' }), rotor = new THREE.Mesh(rotorGeometry(low, dim, flipLights(dim)), rm); rotor.renderOrder = 4; belly.receiveShadow = body.receiveShadow = true;
  g.name = 'cambalhota'; g.add(body, belly, rotor); g.visible = false; scene.add(g);

  const air = sim.profile.jumps.get(gi - 1), vRef = air?.target || gap.speed || 13; let flight = gap.length / vRef;
  const Yb = new THREE.Vector3(), Zb = new THREE.Vector3(), C = new THREE.Vector3(), V = new THREE.Vector3(), O = new THREE.Vector3(), M = new THREE.Matrix4(), t1 = new THREE.Vector3(), fr = new THREE.Frustum(), sph = new THREE.Sphere(), Q = new THREE.Quaternion();
  let p = 0, out = -1, gone = false, t = 0, th = 0, psi = 0, roll = 0, pose = {}, wasAir = false; const api = { group: g, dim, sec, shown: false, see: true, pos: new THREE.Vector3(), dist: 999, hits: 0, whoosh: 0, get p() { return p; }, get out() { return out; }, get theta() { return th; }, get psi() { return psi; }, eta: Infinity, update, cut, solid: false, error: 0 };

  // tempo até as rodas tocarem a barriga; no ar é conta fechada (balística da pilotagem), no chão é estimativa
  function eta(st) {
    if (st.s > sec.s1) return Infinity; if (st.s >= sec.s0 && !st.airborne) return 0;
    if (st.airborne && st.s >= gap.s0) { const h = st.pos.y - sec.y0, y = st.vy + Math.sqrt(Math.max(0, st.vy * st.vy + 2 * G * h)); return Math.max(0, h > 0 ? y / G : 0); }
    return Math.max(0, gap.s0 - st.s) / Math.max(2, st.vh || 0) + flight;
  }
  const isRide = (st) => st.mode === 'ride' || st.mode === 'crash' || st.mode === 'paused';
  function cut(st = sim.state) { p = 0; out = -1; roll = 0; gone = st.s > sec.s1 && isRide(st); if (isRide(st) && st.s >= sec.s0 - .5 && st.s <= sec.s1) p = 1; wasAir = false; }
  let seen = 0;
  function update(dt, st, camera) {
    const live = st.mode !== 'paused', ride = isRide(st), s = ride ? st.s : 0; if (!live) dt = 0; t += dt;
    if (Math.abs(s - seen) > 25) cut(st); seen = s;
    if (gone || !ride || s < gap.s0 - 170 || s > sec.s1 + 160) { api.shown = g.visible = false; api.solid = false; return; }
    const on = !st.airborne && s >= sec.s0 - .3 && s <= sec.s1 + .3, e = api.eta = st.mode === 'crash' ? Math.max(.2, api.eta - dt) : eta(st), p0 = p;
    if (out < 0) {
      if (on) p = 1;
      else if (st.airborne && s >= gap.s0) p = e <= READY + dt ? 1 : Math.min(1, p + (1 - p) * Math.min(1, dt / (e - READY)));
      else if (st.mode === 'crash') p += p > LIP ? (1 - p) * Math.min(1, dt * 3) : 0;
      else { const want = Math.min(LIP, Math.max(0, 1 - (e - READY) / FLIP_TIME)), v = (want - p) * 7; p = clamp(p + clamp(v, -.12, .62) * dt); } // no chão segue a previsão; se o jogador freia, a volta espera e recua devagar
      if (p0 < .3 && p >= .3) api.whoosh++;
      if (on && wasAir) api.hits++;
      if (st.mode === 'ride' && s > sec.s1 + .75) { out = 0; V.set(0, 0, 0); C.copy(D).addScaledVector(U, -CG); api.whoosh++; }
    }
    wasAir = st.airborne;
    if (out < 0) { // giro: sobe empinado, passa pela vertical e assenta sem velocidade no lugar do piso
      flipPose(p, pose); const w = (1 - p) ** 1.5; th = pose.th + w * sway(t, .7, 1.6, 2.7) * .05; psi = pose.psi + w * sway(t + 6, .5, 1.2, 2.2) * .06;
      C.copy(D).addScaledVector(U, -CG + pose.u + w * sway(t, .83, 1.9, 2.3) * .4).addScaledVector(T, pose.t + w * sway(t + 9, .59, 1.37, 2.1) * .5).addScaledVector(X, pose.x + w * sway(t + 4, .71, 1.43, 2.6) * .7); roll = w * sway(t + 2, .66, 1.5, 2.9) * .05;
    } else { // completa o loop: o empuxo continua no eixo do rotor, então cai mais depressa que o jogador
      out += dt; psi = 0; const k = clamp(out / 1.75); th = Math.PI * (1 + k * k * (3 - 2 * k)); roll = .7 * clamp((out - .7) / 1.2);
      V.addScaledVector(U, (-G - 13 * Math.cos(th - Math.PI) * (k < 1 ? 1 : 0) + (k >= 1 ? 20 : 0)) * dt).addScaledVector(T, Math.sin(th) * 4 * dt).addScaledVector(X, 9 * roll * dt); C.addScaledVector(V, dt);
      if (out > 7) gone = true;
    }
    const c = Math.cos(th), n = Math.sin(th); Yb.copy(U).multiplyScalar(c).addScaledVector(T, n); Zb.copy(T).multiplyScalar(c).addScaledVector(U, -n); M.makeBasis(X, Yb, Zb); g.quaternion.setFromRotationMatrix(M); if (psi) { Q.setFromAxisAngle(U, psi); g.quaternion.premultiply(Q); Yb.applyQuaternion(Q); } O.copy(C).addScaledVector(Yb, -CG); if (roll) g.quaternion.multiply(Q.setFromAxisAngle(t1.set(0, 0, 1), roll)); g.position.copy(O);
    api.solid = p >= 1 && out < 0; if (api.solid) { api.error = g.position.distanceTo(D); }
    api.shown = true; api.pos.copy(O).addScaledVector(Yb, 2.2); camera.getWorldPosition(t1); api.dist = api.pos.distanceTo(t1); M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); fr.setFromProjectionMatrix(M); sph.set(api.pos, dim.span); const v = fr.intersectsSphere(sph); if (out > 1.2 && !v) gone = true;
    g.visible = v; const far = api.dist > (low ? 40 : 75); body.geometry = geo[+far]; rm.uniforms.uA.value = (t * HZ * TAU) % (TAU * 30); rm.uniforms.uT.value = t; rm.uniforms.uPx.value = 2 * Math.tan(camera.fov * Math.PI / 360) / 900; if (scene.fog) { rm.uniforms.uHaze.value.copy(scene.fog.color); rm.uniforms.uFog.value = scene.fog.density ?? .00026; }
  }
  return api;
}
