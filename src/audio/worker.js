import { RECIPES } from './dsp.js';
for (const { name, sr, fn } of RECIPES) { const chs = fn(); self.postMessage({ name, sr, chs }, chs.map((c) => c.buffer)); }
self.postMessage({ done: true });
