// Player com as músicas do próprio aparelho. Os arquivos ficam só no aparelho (IndexedDB).
const DB = 'sed.music.v1';
const EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|weba|mp4)$/i;

function openDB() {
  return new Promise((ok, no) => {
    const q = indexedDB.open(DB, 1);
    q.onupgradeneeded = () => { q.result.createObjectStore('meta', { keyPath: 'id' }); q.result.createObjectStore('files'); };
    q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); q.onblocked = () => no(new Error('bloqueado'));
  });
}
const tx = (db, names, mode, fn) => new Promise((ok, no) => {
  const t = db.transaction(names, mode); const r = fn(...names.map((n) => t.objectStore(n)));
  t.oncomplete = () => ok(r && r.result); t.onerror = t.onabort = () => no(t.error);
});

// Silêncio de 0,1 s: tocado no primeiro gesto, libera o elemento para trocar de faixa sozinho no iOS.
function silence() {
  const n = 800, b = new Uint8Array(44 + n), d = new DataView(b.buffer), s = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); };
  s(0, 'RIFF'); d.setUint32(4, 36 + n, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
  d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); s(36, 'data'); d.setUint32(40, n, true); b.fill(128, 44);
  return new Blob([b], { type: 'audio/wav' });
}

export function createMusic({ bus, store }) {
  const tracks = [], blobs = new Map(), subs = [];
  let db = null, input = null, url = null, primed = false, priming = false;
  let current = null, wanted = false, userPaused = false, hiddenPaused = false, fails = 0, bag = [], history = [];
  let volume = store.get('musicVolume', 0.8), shuffle = store.get('musicShuffle', false), duckAmt = 0;
  let ctx = null, gVol = null, gDuck = null, pending = null; // pending: posição pedida antes de o arquivo abrir

  const el = document.createElement('audio');
  el.preload = 'auto'; el.setAttribute('playsinline', '');

  const change = () => { for (const f of subs) { try { f(api); } catch (e) { console.error(e); } } };
  const selected = () => tracks.filter((t) => t.selected && !t.broken);
  const save = (t) => db && tx(db, ['meta'], 'readwrite', (m) => m.put({ id: t.id, name: t.name, duration: t.duration, selected: t.selected, size: t.size, order: t.order })).catch(() => {});

  const ready = (async () => {
    try {
      db = await openDB();
      const metas = (await tx(db, ['meta'], 'readonly', (m) => m.getAll())) || [];
      metas.sort((a, b) => a.order - b.order);
      for (const m of metas) { // referência ao arquivo já em mãos: play() continua dentro do gesto
        const b = await tx(db, ['files'], 'readonly', (f) => f.get(m.id));
        if (b) { blobs.set(m.id, b); tracks.push({ ...m }); }
      }
      if (metas.length) change();
    } catch (e) { console.warn('Biblioteca de músicas só nesta sessão:', e); db = null; }
  })();

  function probe(blob) { // duração
    return new Promise((ok) => {
      const a = document.createElement('audio'), u = URL.createObjectURL(blob);
      const end = (d) => { clearTimeout(to); a.removeAttribute('src'); URL.revokeObjectURL(u); ok(d); };
      const to = setTimeout(() => end(0), 6000);
      a.preload = 'metadata'; a.onloadedmetadata = () => end(Number.isFinite(a.duration) ? a.duration : 0); a.onerror = () => end(-1); a.src = u;
    });
  }

  async function addFiles(files) {
    await ready;
    let order = tracks.reduce((m, t) => Math.max(m, t.order || 0), 0), added = 0;
    for (const f of files) {
      if (!(f.type || '').startsWith('audio/') && !EXT.test(f.name)) continue;
      const same = tracks.find((t) => t.size === f.size && t.file === f.name || t.id === `${f.name}|${f.size}`);
      if (same) { same.selected = true; save(same); continue; }
      const t = { id: `${f.name}|${f.size}`, name: f.name.replace(/\.[^.]+$/, '').replace(/_/g, ' ').trim() || 'Música', duration: 0, selected: true, size: f.size, order: ++order };
      const d = await probe(f);
      if (d < 0) { api.lastError = `Formato não suportado: ${t.name}`; continue; }
      t.duration = d; blobs.set(t.id, f); tracks.push(t); added++; change();
      if (db) {
        try {
          // cópia própria: o arquivo do seletor pode sumir depois
          const copy = new Blob([await f.arrayBuffer()], { type: f.type || 'audio/mpeg' });
          await tx(db, ['files', 'meta'], 'readwrite', (fs, m) => { fs.put(copy, t.id); m.put({ ...t }); });
          blobs.set(t.id, copy);
        } catch (e) { api.lastError = 'Sem espaço para guardar a música; ela toca só nesta sessão.'; console.warn(e); }
      }
    }
    bag = []; if (added) navigator.storage?.persist?.().catch(() => {});
    change();
  }

  function load(t) {
    if (url) URL.revokeObjectURL(url);
    priming = false; pending = null; current = t; url = URL.createObjectURL(blobs.get(t.id)); el.src = url;
  }
  function start(t, fromGesture) {
    if (!t) { wanted = false; change(); return; }
    if (t !== current || !el.src || priming) load(t);
    wanted = true; ctx && ctx.state !== 'running' && ctx.resume?.().catch(() => {});
    const p = el.play(); p && p.catch((e) => { if (e.name === 'NotAllowedError') { wanted = false; change(); } });
    if (fromGesture) primed = true;
    change();
  }
  function pickNext(dir) {
    const l = selected(); if (!l.length) return null;
    if (shuffle && dir > 0) {
      bag = bag.filter((id) => l.some((t) => t.id === id));
      if (!bag.length) { bag = l.map((t) => t.id); for (let i = bag.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [bag[i], bag[j]] = [bag[j], bag[i]]; } if (bag.length > 1 && current && bag[0] === current.id) bag.push(bag.shift()); }
      const id = bag.shift(); return l.find((t) => t.id === id);
    }
    if (shuffle && dir < 0) { while (history.length) { const id = history.pop(), t = l.find((q) => q.id === id); if (t) return t; } }
    const i = l.indexOf(current);
    if (i < 0) { const at = tracks.indexOf(current); return (dir > 0 ? l.find((t) => tracks.indexOf(t) > at) : [...l].reverse().find((t) => tracks.indexOf(t) < at)) || l[dir > 0 ? 0 : l.length - 1]; }
    return l[(i + dir + l.length) % l.length];
  }
  function advance(dir, gesture) {
    const from = current, t = pickNext(dir);
    if (t && from && dir > 0) { history.push(from.id); if (history.length > 60) history.shift(); }
    if (t && t === current) { pending = null; el.currentTime = 0; }
    if (t) start(t, gesture); else stop();
  }
  function stop() { wanted = false; el.pause(); change(); }

  el.addEventListener('ended', () => { if (priming) { priming = false; return; } fails = 0; advance(1); });
  el.addEventListener('playing', () => { if (!priming) { fails = 0; change(); } });
  el.addEventListener('pause', () => { if (!priming && !el.ended) change(); });
  el.addEventListener('error', () => {
    if (!current || priming || !el.src) return;
    current.broken = true; if (++fails <= tracks.length && wanted) advance(1); else stop();
  });

  // no iOS a duração e a busca só existem depois dos metadados
  const place = () => { if (pending == null || priming || el.readyState < 1) return; const t = pending; pending = null; try { el.currentTime = t; } catch (e) { console.warn(e); } };
  el.addEventListener('loadedmetadata', place);
  el.addEventListener('durationchange', () => { if (!priming && current && Number.isFinite(el.duration) && el.duration > 0 && Math.abs(el.duration - (current.duration || 0)) > 0.5) { current.duration = el.duration; save(current); change(); } });
  const length = () => (!current ? 0 : !priming && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : current.duration || 0);

  const applyGain = () => {
    const d = 1 - 0.78 * duckAmt, v = volume * volume; // curva de volume perceptiva
    if (ctx) { gVol.gain.setTargetAtTime(v * 0.85, ctx.currentTime, 0.03); gDuck.gain.setTargetAtTime(d, ctx.currentTime, duckAmt > 0.4 ? 0.05 : 0.22); }
    else { try { el.volume = Math.min(1, v * 0.85 * d); } catch {} }
  };

  const api = {
    lastError: '', tracks, ready,
    // precisa do gesto do usuário: chamar de forma síncrona no toque
    pick() {
      if (!input) {
        input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac';
        input.style.cssText = 'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'; input.tabIndex = -1; input.setAttribute('aria-label', 'Escolher músicas do aparelho');
        input.addEventListener('change', () => { const fs = [...input.files]; input.value = ''; if (fs.length) addFiles(fs); });
        document.body.appendChild(input);
      }
      input.click();
    },
    addFiles,
    toggle(id) { const t = tracks.find((q) => q.id === id); if (!t) return; t.selected = !t.selected; bag = []; save(t); if (!t.selected && t === current && wanted) advance(1, true); else change(); },
    remove(id) {
      const i = tracks.findIndex((q) => q.id === id); if (i < 0) return;
      const t = tracks[i], was = t === current, on = wanted; t.selected = false;
      if (was) { if (on && pickNext(1)) advance(1, true); else { stop(); el.removeAttribute('src'); el.load(); if (url) URL.revokeObjectURL(url); url = null; current = null; } }
      tracks.splice(i, 1); blobs.delete(id); bag = [];
      if (db) tx(db, ['meta', 'files'], 'readwrite', (m, f) => { m.delete(id); f.delete(id); }).catch(() => {});
      change();
    },
    playPause() {
      if (wanted) { userPaused = true; stop(); return; }
      userPaused = false; start(current && current.selected && !current.broken ? current : pickNext(1), true);
    },
    next() { userPaused = false; advance(1, true); },
    prev() { userPaused = false; if (api.position > 4 && current) { pending = null; el.currentTime = 0; start(current, true); } else advance(-1, true); },
    get playing() { return wanted; },
    get current() { return current; },
    get position() { return current && !priming ? pending ?? el.currentTime : 0; },
    get duration() { return length(); },
    // vai para `sec`; funciona tocando ou em pausa
    seek(sec) {
      if (!current) return; const d = length();
      pending = Math.max(0, d ? Math.min(sec, d - 0.4) : sec); place();
      if (wanted && el.paused) el.play()?.catch(() => {});
      change();
    },
    skip(delta) { if (current) api.seek(api.position + delta); else api.playPause(); },
    get volume() { return volume; },
    setVolume(v) { volume = Math.max(0, Math.min(1, v)); store.set('musicVolume', volume); applyGain(); change(); },
    get shuffle() { return shuffle; },
    setShuffle(b) { shuffle = !!b; bag = []; store.set('musicShuffle', shuffle); change(); },
    // x: 0 = volume normal, 1 = bem abaixada (salto, pancada)
    duck(x) { x = Math.max(0, Math.min(1, x)); if (Math.abs(x - duckAmt) < 0.02) return; duckAmt = x; applyGain(); },
    onChange(fn) { subs.push(fn); return () => subs.splice(subs.indexOf(fn), 1); },

    // --- uso interno do motor de áudio ---
    attach(c, dest) { // passa a música pelo mesmo AudioContext (no iOS só assim o volume funciona)
      if (ctx) return;
      try {
        const src = c.createMediaElementSource(el); ctx = c; gVol = c.createGain(); gDuck = c.createGain();
        gVol.gain.value = volume * volume * 0.85; src.connect(gVol).connect(gDuck).connect(dest); el.volume = 1;
      } catch (e) { console.warn(e); ctx = null; }
    },
    prime() { // dentro do primeiro gesto
      if (primed || wanted) return; primed = priming = true;
      const u = URL.createObjectURL(silence()); el.src = u;
      const p = el.play(); const end = () => URL.revokeObjectURL(u);
      p ? p.then(end, () => { end(); if (priming) { priming = false; primed = false; } }) : end();
    },
    setHidden(h) {
      if (h) { hiddenPaused = wanted && !el.paused; if (hiddenPaused) el.pause(); }
      else if (hiddenPaused) { hiddenPaused = false; el.play()?.catch(() => { wanted = false; change(); }); }
    },
  };
  // a prova começa: as escolhidas entram sozinhas, a menos que o jogador tenha pausado
  bus.on('drop', () => { if (!wanted && !userPaused && selected().length) start(current && current.selected && !current.broken ? current : pickNext(1)); });
  return api;
}
