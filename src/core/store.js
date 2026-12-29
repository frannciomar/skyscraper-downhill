const KEY = 'sed.save.v1';
let data = {};
try { data = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
export const store = {
  get(k, d) { return k in data ? data[k] : d; },
  set(k, v) { data[k] = v; try { localStorage.setItem(KEY, JSON.stringify(data)); } catch {} },
};
