// Fase 1 — Burj Khalifa em construção. Junta pista, geometria mesclada, luz assada, céu, cidade e helicóptero.
import * as THREE from 'three';
import { buildTrack } from './burj-track.js';
import { buildGeometry, SUN_DIR, SUN_E, SKY } from './burj-geo.js';
import { buildHeli, HELI } from './kit/heli.js';
import { makeTextures } from './kit/tex.js';
import { makeMaterials, toMeshes, lift } from './kit/materials.js';
import { makeSky, makeCity, makeRotor, HAZE } from './kit/scenery.js';
import { bakeAll, parseBake, dec, PROBE } from './bake.js';

const idle = () => new Promise((r) => setTimeout(r));

async function buildWorld({ renderer, scene, track, settings, onProgress = () => {} }) {
  const low = settings?.quality === 'low' || settings?.quality === 'baixa', group = new THREE.Group(); group.name = 'burj';
  const fetched = fetch(new URL('./burj-bake.bin', import.meta.url)).then((r) => r.ok ? r.arrayBuffer() : null).catch(() => null);
  const T = await makeTextures({ aniso: Math.min(low ? 2 : 8, renderer.capabilities.getMaxAnisotropy()), small: low, onProgress: (p) => onProgress(p * .55) });
  const b = buildGeometry(track), h = buildHeli(); onProgress(.68); await idle();
  let baked = parseBake(await fetched, b, h);
  if (!baked) { // geometria mudou desde a última vez: assa aqui mesmo, com menos raios
    console.warn('burj-bake.bin não corresponde à geometria; assando no aparelho (rode node src/levels/tests/bake.mjs)');
    const it = bakeAll(b, h, track, SKY, { rays: 9, bounces: 1 }); let r, t = performance.now(); while (!(r = it.next()).done) if (performance.now() - t > 40) { onProgress(.68 + r.value * .2); await idle(); t = performance.now(); } baked = parseBake(r.value.buffer, b, h);
  }
  onProgress(.88); await idle();
  const M = makeMaterials(T, { small: low }), U = { uMacro: { value: T.macro }, uShR: { value: 1 } };
  const city = makeCity(T, U, b, SUN_DIR), sky = makeSky(T, SUN_DIR); group.add(sky, city);
  const meshes = toMeshes(b, baked.main, M); for (const m of meshes) group.add(m);
  const heli = new THREE.Group(); heli.name = 'heli'; for (const m of toMeshes(h, baked.heli, M)) { m.matrixAutoUpdate = true; heli.add(m); } const rotor = makeRotor(); rotor.position.set(HELI.pos.x + HELI.rotor.x, HELI.pos.y + HELI.rotor.y, HELI.pos.z + HELI.rotor.z); rotor.rotation.x = -.07; heli.add(rotor); group.add(heli);
  onProgress(.94); await idle();

  // ---- luzes: um sol com sombra para o mundo (camada 0); sol e hemisférico próprios da bike (camada 1), guiados pelas sondas
  const dir = new THREE.Vector3(...SUN_DIR), sunI = Math.max(...SUN_E), sunC = new THREE.Color(SUN_E[0] / sunI, SUN_E[1] / sunI, SUN_E[2] / sunI);
  const sun = new THREE.DirectionalLight(sunC, sunI), R = 34; sun.castShadow = true; sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -R, right: R, top: R, bottom: -R, near: 1, far: 260 }); sun.shadow.bias = -.00016; sun.shadow.normalBias = .035; sun.shadow.radius = 1.6; sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
  group.add(sun, sun.target); sun.shadow.camera.updateProjectionMatrix();
  const sunRig = new THREE.DirectionalLight(sunC, sunI), hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1); sunRig.layers.set(1); hemi.layers.set(1); sunRig.position.copy(dir).multiplyScalar(50); group.add(sunRig, sunRig.target, hemi);
  scene.fog = new THREE.FogExp2(HAZE, .00026); scene.background = null; renderer.setClearColor(0x9aa7b4, 1);
  // reflexos da bike: céu borrado, só no passe da camada 1 (o mundo não paga por ele)
  let env = null; { const s = new THREE.Scene(), d = makeSky(T, SUN_DIR); d.material.fragmentShader = d.material.fragmentShader.replace('* 60.', '* 8.'); s.add(d); const g = new THREE.PMREMGenerator(renderer); env = g.fromScene(s, .02, 1, 200).texture; g.dispose(); }
  const prevBefore = scene.onBeforeRender; scene.onBeforeRender = (r, s, c, t) => { s.environment = c.layers.mask === 2 ? env : null; prevBefore?.call(scene, r, s, c, t); };

  // ---- sondas de luz ao longo da pista
  const P = baked.probes, nP = P.length / 8 - 1, probe = (s, o) => { const f = Math.max(0, Math.min(nP - 1.001, s / PROBE)), i = f | 0, k = f - i; for (let c = 0; c < 8; c++) o[c] = c % 4 === 3 ? (P[i * 8 + c] * (1 - k) + P[i * 8 + 8 + c] * k) / 255 : dec(P[i * 8 + c]) * (1 - k) + dec(P[i * 8 + 8 + c]) * k; lift(o, 0); lift(o, 4); return o; };
  const hp = Array.from(P.slice(nP * 8, nP * 8 + 8), (v, c) => c % 4 === 3 ? v / 255 : dec(v)); lift(hp, 0); lift(hp, 4);
  const cur = [...hp], tgt = [0, 0, 0, 0, 0, 0, 0, 0];

  // ---- dentro/fora suavizado
  const inside = new Float32Array(Math.ceil(track.length) + 2); { const raw = inside.map((_, s) => track.sample(s).zone === 'inside' ? 1 : 0); for (let s = 0; s < inside.length; s++) { let a = 0, n = 0; for (let k = -3; k <= 3; k++) { const v = raw[s + k]; if (v !== undefined) { a += v; n++; } } inside[s] = a / n; } }
  const interiorAt = (s) => { s = Math.max(0, Math.min(inside.length - 2, s)); const i = s | 0; return inside[i] + (inside[i + 1] - inside[i]) * (s - i); };

  const last = new THREE.Vector3(1e9, 0, 0), c0 = new THREE.Vector3(), fwd = new THREE.Vector3(), view = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), inv = view.clone().invert();
  const roofs = Object.fromEntries(b.buildings.map((q) => [q.id, q.roof]));
  let time = 0, flyT = 0, gone = false, detailK = low ? .6 : 1;
  const inHeli = (st) => st.mode === 'menu' || (st.mode === 'drop' && st.dropPhase !== 'fall');
  function update(dt, camera, state) {
    time += dt; const e = camera.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], s = state.s || 0; fwd.set(-e[8], -e[9], -e[10]);
    city.userData.cars.t.value = time; rotor.userData.disc.rotation.y = time * 17.3; M.gente.userData.uT.value = time;
    // helicóptero: fica parado na largada e vai embora depois do salto
    const menu = inHeli(state), near = Math.abs(cy - HELI.pos.y - 1.5) < 3 && Math.hypot(cx - HELI.pos.x, cz - HELI.pos.z) < 8;
    if (menu || (state.mode === 'paused' && near)) { flyT = 0; gone = false; heli.visible = true; heli.position.set(0, 0, 0); heli.rotation.set(0, 0, 0); }
    else if (!gone) { flyT += dt; const k = Math.max(0, flyT - 1.6); heli.position.set(-k * k * 1.6, k * k * .9 + k * .5, k * k * 1.1); if (flyT > 14) { gone = true; heli.visible = false; } }
    // sombra: mapa centrado um pouco à frente, só refeito quando a câmera anda
    c0.set(cx, cy - 2, cz); const fl = Math.hypot(fwd.x, fwd.z) || 1; c0.x += fwd.x / fl * R * .55; c0.z += fwd.z / fl * R * .55;
    if (state.mode === 'drop' || state.height > 8) c0.y = Math.min(c0.y, (state.groundY ?? cy) + 1);
    if (last.distanceToSquared(c0) > 9 || menu !== update.menu) { update.menu = menu; last.copy(c0); const tx = 2 * R / sun.shadow.mapSize.x, v = c0.clone().applyMatrix4(inv); v.x = Math.round(v.x / tx) * tx; v.y = Math.round(v.y / tx) * tx; v.applyMatrix4(view); sun.target.position.copy(v); sun.position.copy(v).addScaledVector(dir, 150); sun.target.updateMatrixWorld(); sun.updateMatrixWorld(); sun.shadow.needsUpdate = true; }
    // luz da bike
    if (menu || (state.mode === 'paused' && near)) for (let i = 0; i < 8; i++) tgt[i] = hp[i]; else probe(s, tgt); const k = 1 - Math.exp(-dt * 14); for (let i = 0; i < 8; i++) cur[i] += (tgt[i] - cur[i]) * k;
    hemi.color.setRGB(cur[0], cur[1], cur[2]); hemi.groundColor.setRGB(cur[4], cur[5], cur[6]); sunRig.intensity = sunI * cur[3]; scene.environmentIntensity = Math.min(1, (cur[0] + cur[1] + cur[2]) / 3 / 1.6) * .6;
    // descarte: detalhes por distância; dentro do prédio, só os pavimentos vizinhos
    const ins = interiorAt(s) > .6, lv = Math.floor((cy - 1.2 + .35) / 4), blk = track.sections[track.sample(s).section]?.block;
    for (const m of meshes) { const u = m.userData, sp = m.geometry.boundingSphere, d = Math.hypot(sp.center.x - cx, sp.center.y - cy, sp.center.z - cz) - sp.radius; let v = true;
      if (u.detail && u.group !== 'crane') v = d < (u.mat === 'sign' ? 190 : ins ? 46 : 105) * detailK; if (v && ins && u.group === blk) { const q = Math.abs(u.level - lv); v = u.detail ? q <= 1 : q <= 2; } 
      if (v && !ins && u.level !== null && cy > roofs[u.group] + 1) { const under = Math.round(roofs[u.group] / 4) - u.level, same = u.group === blk; // de cima da laje não se vê o andar de baixo, só o vão perto
        if (under > 0 && (u.detail || same)) v = same && under === 1 && (!u.detail || d < 26); }
      m.visible = v; }
  }
  onProgress(1);
  return { group, heli: HELI, update, interiorAt, sun: { dir }, meshes, setTheme() {} };
}

export default { id: 'burj', name: 'Burj Khalifa', subtitle: 'Em construção', buildTrack, buildWorld };
