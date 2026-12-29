import * as THREE from 'three';
import { THEMES, PHYS_HZ } from './core/config.js';
import { createBus } from './core/events.js';
import { store } from './core/store.js';
import { createInput } from './physics/input.js';
import { createSim } from './physics/sim.js';
import burj from './levels/burj.js';
import { createRig } from './rider/rig.js';
import { createCameraRig } from './fx/camera.js';
import { createPost } from './fx/post.js';
import { createPanel } from './ui/panel.js';
import { createIntro } from './ui/intro.js';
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
const world = await level.buildWorld({ THREE, renderer, scene, track, settings, onProgress: (p) => intro.progress(p * 0.85) });
scene.add(world.group);

const rig = createRig({ THREE, renderer, settings, track, world });
scene.add(rig.group);
if (rig.shadow) scene.add(rig.shadow);

const sim = createSim({ track, world, bus, store });
const cameraRig = createCameraRig({ camera, track, rig, bus });
const post = createPost({ THREE, renderer, scene, camera, settings });

const panel = createPanel({ THREE, store, music, audio, level, onAction: handleAction });
rig.setPanelTexture(panel.texture);

const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];
function applyTheme(id) {
  settings.theme = themeById(id).id; store.set('theme', settings.theme);
  rig.setTheme(themeById(id)); panel.setTheme(themeById(id)); world.setTheme?.(themeById(id));
}
applyTheme(settings.theme);

// Ações vindas do painel do guidão.
function handleAction(a) {
  if (a.type === 'start') { sim.reset(0); sim.startDrop(); closeMenu('ride'); }
  else if (a.type === 'resume') { sim.resume(); closeMenu('ride'); }
  else if (a.type === 'restart') { sim.reset(0); cameraRig.cut(); closeMenu('standby'); }
  else if (a.type === 'theme') applyTheme(a.id);
  else if (a.type === 'quality') settings.quality = a.id;
}

const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function panelUV(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  // a lente (post) distorce a imagem: desfaz antes de lançar o raio
  post.undistort?.(ndc);
  ray.setFromCamera(ndc, camera);
  ray.layers.enableAll();
  const hit = ray.intersectObject(rig.panelMesh, false)[0];
  return hit ? hit.uv : null;
}
const menuModes = new Set(['menu', 'paused', 'finish']);

// O painel é o menu: a câmera só se aproxima dele quando tocam nele (ou na pausa e na chegada).
let menuOpen = false, pressOnPanel = false, held = 0;
function openMenu(screen, data) { menuOpen = true; held = 0; cameraRig.menu(true); panel.setScreen(screen, data); }
function closeMenu(screen) { menuOpen = false; held = 0; cameraRig.menu(false); panel.setScreen(screen); }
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
      if (menuOpen) { if (uv) panel.tap(uv.x, 1 - uv.y); else if (mode === 'menu') closeMenu('standby'); }
      else if (uv) openMenu(mode === 'paused' ? 'pause' : mode === 'finish' ? 'finish' : 'home', mode === 'finish' ? sim.result : undefined);
    }
    else if (uv && mode === 'ride') { sim.pause(); openMenu('pause'); }
  },
  // arrastar dentro do painel (volume, lista de músicas)
  onDrag(x, y, dx, dy) {
    if (!menuOpen || !menuModes.has(sim.state.mode)) return;
    const uv = panelUV(x, y);
    if (uv) panel.drag?.(uv.x, 1 - uv.y, dx, dy);
  },
});

canvas.addEventListener('pointerdown', (e) => { pressOnPanel = !!panelUV(e.clientX, e.clientY); });
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, () => { pressOnPanel = false; });
bus.on('finish', () => setTimeout(() => openMenu('finish', sim.result), 2500));
bus.on('crash', () => cameraRig.crash());
bus.on('respawn', () => cameraRig.cut());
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
  if (intro.done && !menuOpen && !pressOnPanel && sim.state.mode === 'menu' && input.state.down) {
    held += dt;
    if (held > 0.35) handleAction({ type: 'start' });
  } else held = 0;
  acc += dt;
  while (acc >= DT - 1e-7) { sim.step(DT, input.state); input.endStep?.(); acc -= DT; }
  const state = sim.state;
  rig.update(dt, state);
  cameraRig.update(dt, state);
  world.update(dt, camera, state);
  panel.update(dt, state);
  audio.update(dt, state, camera);
  post.render(dt, state);
}
sim.reset(0);
closeMenu('standby');
await rig.ready?.catch(() => {});
step(1 / 60);
intro.progress(1);
requestAnimationFrame(frame);
intro.reveal(() => {});

// Gancho de teste (usado só no desenvolvimento).
if (['localhost', '127.0.0.1'].includes(location.hostname))
  window.__game = { sim, input, track, camera, rig, world, panel, post, audio, music, intro, step, handleAction, applyTheme, renderer, scene, cameraRig };
