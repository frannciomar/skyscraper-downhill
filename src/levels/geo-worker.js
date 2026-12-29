// Monta uma etapa da fase fora do fio principal: geometria + luz assada, já em vetores prontos para a placa de vídeo.
// Também é importado direto por burj.js quando o aparelho não aceita Worker de módulo.
import { buildTrack } from './burj-track.js';
import { makePlan, buildStage, SKY } from './burj-geo.js';
import { bakePart, parsePart, stagePoints, pack } from './bake.js';
import { setSigns } from './kit/sign.js';

let plan = null;
export async function makeStage(k, signs) {
  if (!plan) { setSigns(signs); plan = makePlan(buildTrack()); }
  const file = fetch(new URL(`./burj-bake/${k}.bin`, import.meta.url)).then((r) => r.ok ? r.arrayBuffer() : null).catch(() => null), b = buildStage(plan, k); let L = parsePart(await file, b), fresh = true;
  if (!L) { fresh = false; const it = bakePart(b, stagePoints(plan.track, k), SKY, { rays: 6, bounces: 1 }); let r; while (!(r = it.next()).done); L = parsePart(r.value.buffer, b); } // geometria mudou: assa aqui, com poucos raios
  const { chunks, move } = pack(b, L.rgba); return { k, chunks, probes: L.probes, swings: b.swings.map(({ o, ...q }) => ({ ...q, i: plan.track.obstacles.indexOf(o) })), fresh, move: [...move, L.probes.buffer] };
}
if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  let line = Promise.resolve();
  self.onmessage = ({ data }) => { line = line.then(async () => { try { const { move, ...r } = await makeStage(data.k, data.signs); self.postMessage(r, move); } catch (e) { self.postMessage({ k: data.k, error: String(e?.stack || e) }); } }); };
}
