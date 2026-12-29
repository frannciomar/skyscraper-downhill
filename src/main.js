import * as THREE from 'three';
import { THEMES, PHYS_HZ, BIKE } from './core/config.js';
import { createBus } from './core/events.js';
import { store } from './core/store.js';
import { createInput } from './physics/input.js';
import { createSim } from './physics/sim.js';
import burj from './levels/burj.js';
import { createRig } from './rider/rig.js';
import { createCameraRig } from './fx/camera.js';
import { createHeliMotion } from './fx/heli-motion.js';
import { createPost } from './fx/post.js';
import { createNewsHelis } from './fx/news-helis.js';
import { createFlipHeli } from './fx/flip-heli.js';
import { createPanel } from './ui/panel.js';
import { createIntro } from './ui/intro.js';
import { createScore } from './game/score.js';
import { createAudio } from './audio/audio.js';
import { createMusic } from './audio/music.js';

const canvas = document.getElementById('game');
const bus = createBus();
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(105, 1, 0.05, 6000);
camera.layers.enable(1);

const intro = createIntro(document.getElementById('overlay'));
const music = createMusic({ bus, store });
const audio = createAudio({ bus, music, store });
const settings = { theme: store.get('theme', THEMES[0].id), quality: store.get('quality', 'auto') };

const level = burj;
const track = level.buildTrack();
const world = await level.buildWorld({ THREE, renderer, scene, track, settings, onProgress: (p) => intro.progress(p * 0.8) });
scene.add(world.group);

const rig = createRig({ THREE, renderer, settings, track, world });
scene.add(rig.group);
if (rig.shadow) scene.add(rig.shadow);

const sim = createSim({ track, world, bus, store });
// helicópteros de reportagem: se algo falhar neles, o jogo segue sem
const news = await createNewsHelis({ renderer, scene, track, world, sim, settings, onProgress: (p) => intro.progress(0.8 + p * 0.12) }).catch((e) => { console.error(e); return null; });
const flip = await createFlipHeli({ scene, track, world, sim, settings, env: news?.env, sunDir: news?.sunDir, sunE: news?.sunE }).catch((e) => { console.error(e); return null; });
const cameraRig = createCameraRig({ camera, track, rig, bus });
let heliMotion = createHeliMotion({ THREE, heli: world.heli });
const post = createPost({ THREE, renderer, scene, camera, settings });

const score = createScore({ bus, sim, track, store, onEvent: (name) => { if (name !== 'new') audio.ui(name === 'done' ? 'start' : 'back'); } });
const panel = createPanel({ THREE, store, music, audio, level, score, onAction: handleAction });
rig.setPanelTexture(panel.texture);

const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
function applyTheme(id) {
  settings.theme = themeById(id).id; store.set('theme', settings.theme);
  rig.setTheme(themeById(id)); panel.setTheme(themeById(id)); world.setTheme?.(themeById(id));
}
applyTheme(settings.theme);

// Ações vindas do painel do guidão.
function handleAction(a) {
  // só dá para saltar com o helicóptero no lugar
  if (a.type === 'start' && !heliMotion.arrived) closeMenu('approach');
  else if (a.type === 'start') { sim.reset(0); score.reset(); sim.startDrop(); closeMenu('ride'); }
  else if (a.type === 'resume') { sim.resume(); closeMenu('ride'); }
  else if (a.type === 'restart') { sim.reset(0); score.reset(); heliMotion.skip(); cameraRig.cut(); news?.cut(); flip?.cut(); closeMenu('standby'); }
  else if (a.type === 'theme') applyTheme(a.id);
  else if (a.type === 'quality') settings.quality = a.id;
}

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const plane = new THREE.Plane(), at = new THREE.Vector3(), ndcN = new THREE.Vector3(), uvOut = new THREE.Vector2(), nq = new THREE.Quaternion();
// `beyond`: com o dedo já num controle, vale também o plano do painel fora da tela
function panelUV(x, y, beyond = false) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  // a lente (post) distorce a imagem: desfaz antes de lançar o raio
  post.undistort?.(ndc);
  ray.setFromCamera(ndc, camera);
  ray.layers.enableAll();
  const hit = ray.intersectObject(rig.panelMesh, false)[0];
  if (hit || !beyond) return hit ? hit.uv : null;
  const m = rig.panelMesh; plane.setFromNormalAndCoplanarPoint(ndcN.set(0, 0, 1).applyQuaternion(m.getWorldQuaternion(nq)), m.getWorldPosition(at));
  if (!ray.ray.intersectPlane(plane, at)) return null;
  m.worldToLocal(at); return uvOut.set(at.x / BIKE.panelW + 0.5, at.y / BIKE.panelH + 0.5);
}
const menuModes = new Set(['menu', 'paused', 'finish']);

// O painel é o menu: a câmera só se aproxima dele quando tocam nele (ou na pausa e na chegada).
let menuOpen = false, pressOnPanel = false, held = 0;
let autoClose = 0; // o resumo do fim de jogo sai sozinho se ninguém tocar: dá para ver a chegada
function openMenu(screen, data) { autoClose = 0; menuOpen = true; held = 0; cameraRig.menu(true); panel.setScreen(screen, data); }
function closeMenu(screen) { autoClose = 0; menuOpen = false; held = 0; cameraRig.menu(false); panel.setScreen(screen); }
const input = createInput(canvas, {
  onDown() { audio.unlock(); },
  onPause() {
    if (!intro.done) return;
    if (sim.state.mode === 'ride') { sim.pause(); openMenu('pause'); }
    else if (sim.state.mode === 'paused') handleAction({ type: 'resume' });
  },
  onTap(x, y) {
    if (!intro.done) return;
    const uv = panelUV(x, y);
    const mode = sim.state.mode;
    if (menuModes.has(mode)) {
      if (menuOpen) { if (uv) panel.tap(uv.x, 1 - uv.y); else if (mode === 'menu') closeMenu(heliMotion.arrived ? 'standby' : 'approach'); }
      else if (uv) openMenu(mode === 'paused' ? 'pause' : mode === 'finish' ? 'finish' : 'home', mode === 'finish' ? summary : undefined);
    }
    else if (uv && mode === 'ride') { sim.pause(); openMenu('pause'); }
  },
  // arrastar dentro do painel (volume, lista de músicas)
  onDrag(x, y, dx, dy) {
    if (!menuOpen || !menuModes.has(sim.state.mode)) return;
    const uv = panelUV(x, y, panel.dragging);
    if (uv) panel.drag?.(uv.x, 1 - uv.y, dx, dy);
  },
});

canvas.addEventListener('pointerdown', (e) => {
  if (!e.isPrimary) return;
  const uv = panelUV(e.clientX, e.clientY); pressOnPanel = !!uv; autoClose = 0;
  if (uv && menuOpen && menuModes.has(sim.state.mode)) panel.grab(uv.x, 1 - uv.y);
});
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, (e) => { if (e.isPrimary) { pressOnPanel = false; panel.release(); } });
let summary = null;
bus.on('finish', () => { const r = summary = score.summary(sim.result); setTimeout(() => { if (sim.state.mode === 'finish' && summary === r && !menuOpen) openMenu('finish', r); }, 2500); });
// terceiro tombo: a física já voltou para a cabine; aqui o helicóptero vem de longe outra vez, como na abertura
bus.on('gameover', () => {
  const r = score.summary(); score.reset();
  heliMotion = createHeliMotion({ THREE, heli: world.heli }); heliMotion.start();
  cameraRig.cut(); news?.cut(); flip?.cut();
  openMenu('gameover', r); autoClose = 7;
});
bus.on('crash', () => cameraRig.crash());
bus.on('respawn', () => { cameraRig.cut(); news?.cut(); flip?.cut(); });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && sim.state.mode === 'ride') { sim.pause(); openMenu('pause'); }
  audio.setHidden(document.hidden);
});

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  post.setSize(w, h);
}
addEventListener('resize', resize); resize();

// Lendo o painel com o helicóptero em voo: a cabeça acompanha a bike, senão o olhar do piloto tira o painel da tela.
const relP = new THREE.Vector3(), relQ = new THREE.Quaternion(), gInv = new THREE.Quaternion();
function steady(move) {
  const k = camera.userData.fx?.menu || 0, o = rig.group; if (!(k > 0)) { move(); return; }
  gInv.copy(o.quaternion).invert(); relP.copy(camera.position).sub(o.position).applyQuaternion(gInv); relQ.copy(gInv).multiply(camera.quaternion);
  move();
  camera.position.lerp(relP.applyQuaternion(o.quaternion).add(o.position), k); camera.quaternion.slerp(relQ.premultiply(o.quaternion), k); camera.updateMatrixWorld();
}

const DT = 1 / PHYS_HZ;
let acc = 0, last = performance.now();
function frame(now) {
  let dt = Math.min(0.1, (now - last) / 1000); last = now;
  // arredonda a oscilação do relógio para passos inteiros da física: sem isso a bike anda 1 ou 3 passos num quadro e a imagem treme
  const whole = Math.max(1, Math.round(dt * PHYS_HZ)) / PHYS_HZ; if (Math.abs(dt - whole) < 0.0025) dt = whole;
  step(dt);
  requestAnimationFrame(frame);
}
function step(dt) {
  // largada: segurar o dedo fora do painel salta do helicóptero
  if (intro.done && heliMotion.arrived && !menuOpen && !pressOnPanel && sim.state.mode === 'menu' && input.state.down) {
    held += dt;
    if (held > 0.35) handleAction({ type: 'start' });
  } else held = 0;
  if (autoClose > 0 && (autoClose -= dt) <= 0) closeMenu(heliMotion.arrived ? 'standby' : 'approach');
  acc += dt;
  while (acc >= DT - 1e-7) { sim.step(DT, input.state); input.endStep?.(); acc -= DT; }
  const state = sim.state;
  score.update(dt, state);
  heliMotion.update(dt, state);
  if (!menuOpen && panel.screen === 'approach' && heliMotion.arrived) closeMenu('standby');
  rig.update(dt, state);
  cameraRig.update(dt, state);
  steady(() => heliMotion.apply(camera, rig));
  world.update(dt, camera, state);
  heliMotion.applyCabin(world.cabin);
  panel.update(dt, state, heliMotion.distance);
  news?.update(dt, state, camera);
  if (flip) { flip.update(dt, state, camera); if (rig.shadow && !flip.solid && flip.shown && state.s > flip.sec.s0 - 4 && state.s < flip.sec.s1 + 1) rig.shadow.visible = false; } // sem barriga no lugar, sem sombra no vazio
  audio.update(dt, state, camera, news, flip);
  post.render(dt, state);
}
sim.reset(0);
closeMenu('approach');
await rig.ready?.catch(() => {});
step(1 / 60);
intro.progress(1);
requestAnimationFrame(frame);
intro.reveal(() => {});
heliMotion.start();

// Gancho de teste (usado só no desenvolvimento).
if (['localhost', '127.0.0.1'].includes(location.hostname))
  window.__game = { sim, input, track, camera, rig, world, panel, post, audio, music, intro, step, handleAction, applyTheme, renderer, scene, cameraRig, get heliMotion() { return heliMotion; }, news, flip, score, bus, store, panelUV };
