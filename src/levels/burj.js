// Fase 1 — Burj Khalifa em construção. Junta pista, etapas de geometria (carregadas e descartadas ao longo da descida),
// corpos dos prédios, luz assada, céu, cidade e o helicóptero da largada.
import * as THREE from 'three';
import { buildTrack, planBlocks, planBodies, obstLat, OBST, routes } from './burj-track.js';
import { SUN_DIR, SUN_E, SKY } from './burj-geo.js';
import { buildHeli, HELI } from './kit/heli.js';
import { Builder, Frame } from './kit/builder.js';
import { C } from './kit/props.js';
import { setSigns } from './kit/sign.js';
import { makeTextures, SIGN } from './kit/tex.js';
import { makeMaterials, toMeshes, lift } from './kit/materials.js';
import { makeSky, makeCity, makeRotor, HAZE } from './kit/scenery.js';
import { bakePart, parsePart, dec, probeRange, branchProbeStart, branchProbes, PROBE } from './bake.js';
import { attachSides } from '../track/track.js';

const idle = () => new Promise((r) => setTimeout(r));
const NOCAST = new Set(['glass', 'glow', 'paint', 'dirt', 'sign', 'carpet', 'mesh']), LATE = { net: 2, mesh: 2, glass: 2, dirt: 1 };
const HID = 31; // camada do que está escondido: raios lançados no cenário (queda) não batem no que não se vê
const BACK = 1, AHEAD = 2; // etapas mantidas carregadas atrás e à frente da atual (a 0 fica sempre: é para onde se volta ao recomeçar)

// Operário incansável: monta as etapas em segundo plano; sem Worker de módulo, monta aqui mesmo.
function stageLoader() {
  let w = null, own = null; const wait = new Map(), local = async (k) => { own ??= import('./geo-worker.js'); return (await own).makeStage(k, SIGN); };
  const fall = () => { w = null; for (const [k, p] of wait) local(k).then(p.ok, p.no); wait.clear(); };
  try { w = new Worker(new URL('./geo-worker.js', import.meta.url), { type: 'module' }); w.onmessage = ({ data }) => { const p = wait.get(data.k); wait.delete(data.k); if (!p) return; data.error ? p.no(new Error(data.error)) : p.ok(data); }; w.onerror = (e) => { console.warn('worker da geometria indisponível', e.message || ''); fall(); }; } catch { w = null; }
  return (k) => w ? new Promise((ok, no) => { wait.set(k, { ok, no }); w.postMessage({ k, signs: { ...SIGN } }); }) : local(k);
}

// Corpos cheios (até o chão) e versões simples das etapas ainda não carregadas: caixas com fachada de obra ou pele de vidro.
function boxesGeometry(list, solids) { // [{x0,z0,x1,z1,y0,y1,tint,top}] -> uv em unidades de 8 x 16 m, luz assada grosseira por vértice
  const p = [], n = [], u = [], c = [], bk = [], ix = []; const S = SUN_DIR;
  const lit = (x, y, z) => { for (const q of solids) { let t0 = 0, t1 = 900; for (const [o, d, a, e] of [[x, S[0], q.x0, q.x1], [y, S[1], q.y0, q.y1], [z, S[2], q.z0, q.z1]]) { const m = (a - o) / d, k = (e - o) / d; t0 = Math.max(t0, Math.min(m, k)); t1 = Math.min(t1, Math.max(m, k)); } if (t1 > t0 && t1 > .5) return 0; } return 255; };
  const face = (o, U, V, N, uv, tint, top) => {
    const LU = Math.hypot(...U), LV = Math.hypot(...V), nu = Math.max(1, Math.round(LU / 14)), nv = Math.max(1, Math.round(LV / 14)), b = p.length / 3;
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) { const s = i / nu, t = j / nv, x = o[0] + U[0] * s + V[0] * t, y = o[1] + U[1] * s + V[1] * t, z = o[2] + U[2] * s + V[2] * t; p.push(x, y, z); n.push(...N); u.push(...uv(s, t)); c.push(...tint, 255); const e = top ? 158 : 140 + 26 * Math.min(1, y / 300); bk.push(e, e, e + 7, lit(x + N[0] * .6, y + N[1] * .6, z + N[2] * .6)); }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const q = b + j * (nu + 1) + i; ix.push(q, q + 1, q + nu + 2, q, q + nu + 2, q + nu + 1); }
  };
  for (const { x0, z0, x1, z1, y0, y1, tint, top = true } of list) {
    const w = x1 - x0, d = z1 - z0, h = y1 - y0; if (h < .2) continue;
    for (const [o, U, N, L] of [[[x0, y0, z1], [w, 0, 0], [0, 0, 1], w], [[x1, y0, z0], [-w, 0, 0], [0, 0, -1], w], [[x1, y0, z1], [0, 0, -d], [1, 0, 0], d], [[x0, y0, z0], [0, 0, d], [-1, 0, 0], d]]) { const K = Math.max(1, Math.round(L / 8)); face(o, U, [0, h, 0], N, (s, t) => [K * s, (y0 + h * t) / 16], tint, false); }
    if (top) face([x0, y1, z1], [w, 0, 0], [0, 0, -d], [0, 1, 0], (s, t) => [.01 + s * .01, .985 + t * .005], [205, 199, 188], true);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(c), 4, true)); g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(bk), 4, true)); g.setIndex(ix); return g;
}

async function buildWorld({ renderer, scene, track, settings, onProgress = () => {} }) {
  const low = settings?.quality === 'low' || settings?.quality === 'baixa', group = new THREE.Group(); group.name = 'burj';
  setSigns(SIGN); const load = stageLoader(), get = (f) => fetch(new URL(`./burj-bake/${f}`, import.meta.url)).then((r) => r.ok ? r : null).catch(() => null);
  const first = load(0), heliFile = get('heli.bin').then((r) => r?.arrayBuffer()), sides = get('side.bin').then((r) => r?.arrayBuffer()), info = get('info.json').then((r) => r?.json()).catch(() => null);
  const T = await makeTextures({ aniso: Math.min(low ? 2 : 8, renderer.capabilities.getMaxAnisotropy()), small: low, onProgress: (p) => onProgress(p * .6) });
  const h = buildHeli(); let hb = parsePart(await heliFile, h);
  if (!hb) { console.warn('burj-bake/heli.bin não corresponde; assando no aparelho (rode node src/levels/tests/bake.mjs)'); const it = bakePart(h, [[0, h.vy0 + 4.1, h.vz0 + 9]], SKY, { rays: 9, bounces: 1 }); let r, t = performance.now(); while (!(r = it.next()).done) if (performance.now() - t > 40) { await idle(); t = performance.now(); } hb = parsePart(r.value.buffer, h); }
  { const q = await sides; if (!q || !attachSides(track, q)) console.warn('burj-bake/side.bin não corresponde ao traçado; barreiras pela largura do trecho (rode node src/levels/tests/bake.mjs)'); }   // folga lateral medida no cenário: é onde redes, grades e paredes seguram a bike
  onProgress(.66); await idle();
  const M = makeMaterials(T, { small: low }), blocks = planBlocks(track), bodies = planBodies(blocks), solids = [...bodies, ...blocks.filter((q) => !q.open && !q.plaza).map((q) => ({ id: q.id, x0: q.rect[0], z0: q.rect[1], x1: q.rect[2], z1: q.rect[3], y0: q.base, y1: q.roof }))];
  const F0 = new Frame(), city = makeCity(T, { uMacro: { value: T.macro }, uShR: { value: 1 } }, { buildings: blocks.filter((q) => q.rect).map((q) => ({ id: q.id, f: F0, rect: q.rect, roof: q.roof, base: q.base })) }, SUN_DIR), sky = makeSky(T, SUN_DIR); group.add(sky, city);
  // o corpo da torre vem do traçado; da cidade aproveita só os materiais
  const kid = (n) => city.children.filter((q) => q.name === n), MB = kid('corpo')[0]?.material, MG = kid('pele')[0]?.material; for (const n of ['corpo', 'pele', 'asa']) for (const m of kid(n)) { city.remove(m); m.geometry.dispose(); }
  const add = (list, mat, name) => { const m = new THREE.Mesh(boxesGeometry(list, solids), mat); m.name = name; m.receiveShadow = true; m.matrixAutoUpdate = false; city.add(m); return m; };
  const CRU = 36, bare = [], glass = []; bodies.forEach((q, i) => { const mid = Math.max(q.y0, q.y1 - (q.mass ? CRU + 14 * (i % 3) : CRU)), j = q.mass ? .07 : 0, b = { x0: q.x0 + j, z0: q.z0 + j, x1: q.x1 - j, z1: q.z1 - j }; bare.push({ ...b, y0: mid, y1: q.y1 - (q.mass ? .02 : .3), tint: [[235, 232, 226], [214, 206, 194], [226, 216, 200]][i % 3], top: !!q.mass }); if (mid > q.y0 + 1) glass.push({ x0: b.x0 - .25, z0: b.z0 - .25, x1: b.x1 + .25, z1: b.z1 + .25, y0: q.y0, y1: mid, tint: [225, 232, 238] }); });
  add(bare, MB, 'corpo'); add(glass, MG, 'pele');
  const stages = track.stages.map((st, k) => ({ k, meshes: null, probes: null, ready: false, want: false, busy: false, queue: null, swings: [], proxy: add(blocks.filter((q) => q.stage === k && !q.open && !q.plaza).map((q) => ({ x0: q.rect[0] + .1, z0: q.rect[1] + .1, x1: q.rect[2] - .1, z1: q.rect[3] - .1, y0: q.base - .3, y1: q.roof - .02, tint: [235, 232, 226] })), MB, 'corpo') }));
  // contorno invisível do que ainda não foi carregado (tablados e guindastes), para quem precisa saber por onde dá para voar
  { const L = []; for (const { track: t } of routes(track)) for (let s = 0; s < t.length; s += 3) { const n = t.raw(s), w = n.width / 2 + 1; if (n.type !== 'gap' && !t.sections[n.section].ghost) L.push({ x0: n.x - w, x1: n.x + w, z0: n.z - w, z1: n.z + w, y0: n.y - 1.6, y1: n.y + 1.2, tint: [0, 0, 0] }); } for (const [x, z, y0, y1, dir, jib] of (await info)?.cranes || []) { const a = dir * Math.PI / 180; L.push({ x0: x - 1, x1: x + 1, z0: z - 1, z1: z + 1, y0, y1: y1 + 9, tint: [0, 0, 0] }); for (let l = -15; l < jib; l += 3) { const X = x + Math.sin(a) * l, Z = z - Math.cos(a) * l; L.push({ x0: X - 1.5, x1: X + 1.5, z0: Z - 1.5, z1: Z + 1.5, y0: y1 - 1, y1: y1 + 3, tint: [0, 0, 0] }); } }
    const m = new THREE.Mesh(boxesGeometry(L, []), new THREE.MeshBasicMaterial()); m.name = 'contorno'; m.visible = false; m.layers.set(HID); group.add(m); }
  onProgress(.72); await idle();

  // ---------------------------------------------------------------- etapas: chegam do Worker, sobem aos poucos para a placa e saem quando ficam longe
  const meshes = [], tiny = new THREE.WebGLRenderTarget(1, 1), upS = new THREE.Scene(), upC = new THREE.Camera(), upM = new THREE.MeshBasicMaterial(), upMesh = new THREE.Mesh(new THREE.BufferGeometry(), upM); upMesh.frustumCulled = false; upS.add(upMesh);
  const drop = function () { this.array = null; }; // posição, normal e uv ficam: o raio da queda (fx/camera.js) lê os três
  function upload(st, budget) { // envia os vetores com um desenho de um triângulo num alvo de 1 ponto: sem engasgo quando a etapa entra em cena
    const rt = renderer.getRenderTarget(), au = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(tiny);
    while (budget > 0 && st.queue.length) { const m = st.queue.pop(), g = m.geometry; budget -= g.attributes.position.count * 32 + g.index.count * 2; for (const a of ['color', 'bake']) g.attributes[a].onUpload(drop); g.setDrawRange(0, 3); upMesh.geometry = g; renderer.render(upS, upC); g.setDrawRange(0, Infinity); }
    renderer.setRenderTarget(rt); renderer.shadowMap.autoUpdate = au;
    if (!st.queue.length) { st.queue = null; st.ready = true; st.proxy.visible = false; st.proxy.layers.set(HID); for (const m of st.meshes) group.add(m); for (const q of st.swings) group.add(q.mesh); sun.shadow.needsUpdate = true; }
  }
  function receive(st, r) {
    if (!r.fresh) console.warn(`burj-bake/${r.k}.bin não corresponde à geometria; luz provisória (rode node src/levels/tests/bake.mjs)`);
    st.meshes = r.chunks.map((c) => {
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(c.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(c.n, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(c.uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(c.col, 4, true)); g.setAttribute('bake', new THREE.BufferAttribute(c.bake, 4, true)); g.setIndex(new THREE.BufferAttribute(c.idx, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(...c.sphere.slice(0, 3)), c.sphere[3]);
      const m = new THREE.Mesh(g, M[c.mat]); m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = !NOCAST.has(c.mat); m.userData = { detail: c.detail, group: c.group, level: c.level, mat: c.mat }; m.name = c.key; m.renderOrder = LATE[c.mat] || 0; return m;
    });
    st.probes = r.probes; st.queue = [...st.meshes]; st.swings = r.swings.map((q) => { const m = swingMesh(q, st); return { ...q, ob: track.obstacles[q.i], mesh: m }; });
  }
  function release(st) { for (const m of st.meshes || []) { group.remove(m); m.geometry.dispose(); } for (const q of st.swings) { group.remove(q.mesh); q.mesh.traverse((m) => m.geometry?.dispose()); } st.meshes = st.queue = null; st.swings = []; st.ready = false; st.proxy.visible = true; st.proxy.layers.set(0); }
  const request = (st) => { if (st.busy || st.meshes) return; st.busy = true; load(st.k).then((r) => { if (st.want) receive(st, r); }, (e) => console.error('etapa', st.k, e)).finally(() => { st.busy = false; }); };
  const list = []; const relist = () => { list.length = 0; for (const st of stages) if (st.ready) for (const m of st.meshes) list.push(m); };
  let cur = -1;
  function stream(k, budget = 1.2e6) {
    if (k !== cur) { cur = k; for (const st of stages) { st.want = st.k === 0 || (st.k >= k - BACK && st.k <= k + AHEAD); if (!st.want && st.meshes) { release(st); relist(); } } }
    let up = null; for (const st of stages) if (st.queue && (!up || Math.abs(st.k - k) < Math.abs(up.k - k))) up = st; if (up) { upload(up, up.k === k ? budget * 4 : budget); if (up.ready) relist(); }
    if (!stages.some((q) => q.busy)) { let nx = null; for (const st of stages) if (st.want && !st.meshes && (!nx || Math.abs(st.k - k - .1) < Math.abs(nx.k - k - .1))) nx = st; if (nx) request(nx); } // uma por vez, a mais próxima primeiro
  }
  // caçamba no cabo do guindaste: mesma medida e mesmo relógio da colisão
  function swingMesh(q, st) {
    const o = track.obstacles[q.i], K = OBST.swing, L = q.top - q.y, b = new Builder({ tubes: null, bounds: [-1, -L - 1, -1, 1, 1, 1], seed: 3 }), y = -L + K.y, w = K.w / 2, t = [222, 168, 40]; b.f = new Frame(); b.group = 'swing'; b.cell = 1000;
    b.box('prop', -w, y + .12, -w, w, y + 1.02, w, { tint: t, small: true }); b.box('prop', -w * .7, y, -w * .7, w * .7, y + .12, w * .7, { tint: C.dark, small: true }); for (const s of [-1, 1]) { b.box('prop', -w - .03, y + .94, s * w - .04, w + .03, y + 1.04, s * w + .04, { tint: C.dark, small: true }); b.box('prop', s * w - .04, y + .94, -w - .03, s * w + .04, y + 1.04, w + .03, { tint: C.dark, small: true }); }
    b.box('rust', -w * .9, y + .9, -w * .9, w * .9, y + 1.1, w * .9, { small: true, tint: [200, 190, 175] }); for (const s of [-1, 1]) b.panel('sign', [-w * s, y + .3, s * (w + .012)], [K.w * s, 0, 0], [0, .42, 0], SIGN.stripes);
    for (const u of [-w, w]) for (const v of [-w, w]) b.beam('prop', [u, y + 1, v], [0, y + K.h + 1.2, 0], .016, { k: 4, tint: C.dark }); b.box('prop', -.14, y + K.h + 1.1, -.1, .14, y + K.h + 1.6, .1, { small: true, tint: C.yellow }); for (const u of [-.07, .07]) b.beam('prop', [u, y + K.h + 1.6, 0], [u * 2, 0, 0], .012, { k: 4, tint: C.dark });
    b.finish(); const [a] = probeRange(track.stages[st.k]), i = Math.max(0, Math.min(st.probes.length / 8 - 1, Math.round(o.s / PROBE) - a)) * 8, bk = new Uint8Array(b.total * 4); for (let v = 0; v < b.total; v++) { for (let c = 0; c < 3; c++) bk[v * 4 + c] = (st.probes[i + c] + st.probes[i + 4 + c]) / 2; bk[v * 4 + 3] = st.probes[i + 3]; }
    const g = new THREE.Group(); for (const m of toMeshes(b, bk, M)) { m.matrixAutoUpdate = true; g.add(m); } g.position.set(q.x, q.top, q.z); g.rotation.order = 'YXZ'; g.name = 'cacamba'; return g;
  }

  const heli = new THREE.Group(); heli.name = 'heli'; for (const m of toMeshes(h, hb.rgba, M)) { m.matrixAutoUpdate = true; heli.add(m); } const rotor = makeRotor(); rotor.position.set(HELI.pos.x + HELI.rotor.x, HELI.pos.y + HELI.rotor.y, HELI.pos.z + HELI.rotor.z); rotor.rotation.x = -.07; heli.add(rotor); group.add(heli);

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

  // a largada só aparece com a primeira etapa inteira na placa; as seguintes chegam durante a aproximação
  stages[0].want = true; { const st = stages[0]; st.busy = true; const r = await first; st.busy = false; receive(st, r); onProgress(.9); while (st.queue) { upload(st, 6e6); await idle(); } relist(); } onProgress(.96);

  // ---- sondas de luz ao longo da pista (cada etapa traz as suas)
  const hold = [1, 1, 1, .5, .6, .55, .5, 0]; const stageOf = (s) => { let k = 0; while (k < track.stages.length - 1 && s >= track.stages[k].s1) k++; return k; };
  const probe = (s, o) => { const D = track.detour, st = stages[D ? D.branch.stage : stageOf(s)], P = st.probes; if (!P) { for (let c = 0; c < 8; c++) o[c] = hold[c]; return o; } const a0 = D ? branchProbeStart(track, D.branch) : 0, nP = D ? branchProbes(D.branch) : probeRange(track.stages[st.k])[1], f = a0 + Math.max(0, Math.min(nP - 1.001, D ? D.bs / PROBE : s / PROBE - probeRange(track.stages[st.k])[0])), i = f | 0, k = f - i; for (let c = 0; c < 8; c++) o[c] = c % 4 === 3 ? (P[i * 8 + c] * (1 - k) + P[i * 8 + 8 + c] * k) / 255 : dec(P[i * 8 + c]) * (1 - k) + dec(P[i * 8 + 8 + c]) * k; lift(o, 0); lift(o, 4); for (let c = 0; c < 8; c++) hold[c] = o[c]; return o; };
  const hp = Array.from(hb.probes, (v, c) => c % 4 === 3 ? v / 255 : dec(v)); lift(hp, 0); lift(hp, 4);
  const now = [...hp], tgt = [0, 0, 0, 0, 0, 0, 0, 0];

  // ---- dentro/fora suavizado; num desvio vale o caminho em que a bike está
  const tmp = {};
  const inside = new Float32Array(Math.ceil(track.length) + 2); { const raw = inside.map((_, s) => track.raw(s).zone === 'inside' ? 1 : 0); for (let s = 0; s < inside.length; s++) { let a = 0, n = 0; for (let k = -3; k <= 3; k++) { const v = raw[s + k]; if (v !== undefined) { a += v; n++; } } inside[s] = a / n; } }
  const interiorAt = (s) => { const D = track.detour; if (D && Math.abs(s - D.s) < 60) { let v = 0; for (let k = -3; k <= 3; k++) v += track.sample(s + k, tmp).zone === 'inside' ? 1 : 0; return v / 7; } s = Math.max(0, Math.min(inside.length - 2, s)); const i = s | 0; return inside[i] + (inside[i + 1] - inside[i]) * (s - i); };

  const last = new THREE.Vector3(1e9, 0, 0), c0 = new THREE.Vector3(), fwd = new THREE.Vector3(), view = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)), inv = view.clone().invert();
  const roofs = Object.fromEntries(blocks.map((q) => [q.id, q.roof])), detailK = low ? .6 : 1;
  let time = 0, flyT = 0, gone = false;
  const inHeli = (st) => st.mode === 'menu' || (st.mode === 'drop' && st.dropPhase !== 'fall');
  function update(dt, camera, state) {
    time += dt; const e = camera.matrixWorld.elements, cx = e[12], cy = e[13], cz = e[14], s = state.s || 0; fwd.set(-e[8], -e[9], -e[10]);
    city.userData.cars.t.value = time; rotor.userData.disc.rotation.y = time * 17.3; if (M.gente?.userData.uT) M.gente.userData.uT.value = time;
    const D = inHeli(state) ? null : track.detour; stream(inHeli(state) ? 0 : D ? D.branch.stage : stageOf(s));
    for (const st of stages) if (st.ready) for (const q of st.swings) { q.mesh.rotation.set(0, -q.h, (obstLat(q.ob, state.time || 0)) / (q.top - q.y)); }
    // helicóptero: fica parado na largada e vai embora depois do salto
    const menu = inHeli(state), near = Math.abs(cy - HELI.pos.y - 1.5) < 3 && Math.hypot(cx - HELI.pos.x, cz - HELI.pos.z) < 8;
    if (menu || (state.mode === 'paused' && near)) { flyT = 0; gone = false; heli.visible = true; heli.position.set(0, 0, 0); heli.rotation.set(0, 0, 0); }
    else if (!gone) { flyT += dt; const k = Math.max(0, flyT - 1.6); heli.position.set(-k * k * 1.6, k * k * .9 + k * .5, k * k * 1.1); if (flyT > 14) { gone = true; heli.visible = false; } }
    // sombra: mapa centrado um pouco à frente, só refeito quando a câmera anda
    c0.set(cx, cy - 2, cz); const fl = Math.hypot(fwd.x, fwd.z) || 1; c0.x += fwd.x / fl * R * .55; c0.z += fwd.z / fl * R * .55;
    if (state.mode === 'drop' || state.height > 8) c0.y = Math.min(c0.y, (state.groundY ?? cy) + 1);
    if (last.distanceToSquared(c0) > (menu ? .0004 : 9) || menu !== update.menu) { update.menu = menu; last.copy(c0); const tx = 2 * R / sun.shadow.mapSize.x, v = c0.clone().applyMatrix4(inv); v.x = Math.round(v.x / tx) * tx; v.y = Math.round(v.y / tx) * tx; v.applyMatrix4(view); sun.target.position.copy(v); sun.position.copy(v).addScaledVector(dir, 150); sun.target.updateMatrixWorld(); sun.updateMatrixWorld(); sun.shadow.needsUpdate = true; }
    // luz da bike
    if (menu || (state.mode === 'paused' && near)) for (let i = 0; i < 8; i++) tgt[i] = hp[i]; else probe(s, tgt); const k = 1 - Math.exp(-dt * 14); for (let i = 0; i < 8; i++) now[i] += (tgt[i] - now[i]) * k;
    hemi.color.setRGB(now[0], now[1], now[2]); hemi.groundColor.setRGB(now[4], now[5], now[6]); sunRig.intensity = sunI * now[3]; scene.environmentIntensity = Math.min(1, (now[0] + now[1] + now[2]) / 3 / 1.6) * .6;
    // descarte: detalhes por distância; dentro do prédio, só os pavimentos vizinhos
    const ins = interiorAt(s) > .6, lv = Math.floor((cy - 1.2 + .35) / 4), blk = D ? D.branch.track.sections[D.branch.track.raw(D.bs, tmp).section].block : track.sections[track.raw(s, tmp).section]?.block;
    for (const m of list) { const u = m.userData, sp = m.geometry.boundingSphere, d = Math.hypot(sp.center.x - cx, sp.center.y - cy, sp.center.z - cz) - sp.radius; let v = true;
      if (u.detail && u.group !== 'crane') v = d < (u.mat === 'sign' ? 190 : ins ? 46 : 105) * detailK; if (v && ins && u.group === blk && u.level !== null) { const q = Math.abs(u.level - lv); v = u.detail ? q <= 1 : q <= 2; }
      if (v && !ins && u.level !== null && cy > roofs[u.group] + 1) { const under = Math.round(roofs[u.group] / 4) - u.level, same = u.group === blk; // de cima da laje não se vê o andar de baixo, só o vão perto
        if (under > 0 && (u.detail || same)) v = same && under === 1 && (!u.detail || d < 26); }
      m.visible = v; }
  }
  onProgress(1);
  return { group, heli: HELI, cabin: heli, update, interiorAt, sun: { dir }, meshes: list, solids, stages, setTheme() {} };
}

export default { id: 'burj', name: 'Burj Khalifa', subtitle: 'Em construção', buildTrack, buildWorld };
