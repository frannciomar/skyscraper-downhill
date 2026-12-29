// Interior do helicóptero da largada (assets/models/cabin.bin + cabin_l.jpg, feitos em _src/cabin.py): luz de céu e rebote assada no Cycles;
// aqui entram o que se mexe: sol pelas portas com a sombra das pás, sombra do piloto, rotor borrado, cintos com física e vibração.
// Também entrega à bike e ao corpo a mesma luz (uniforms `light`), para tudo parecer no mesmo lugar.
import { loadBin } from './model.js';

const BASE = new URL('../../assets/models/', import.meta.url), RPS = 6.5, BLADES = 3, R = 8.6;   // 3 pás a 6,5 voltas/s, igual ao som
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const BOX = { fz: -1.9, bz: 1.3, dw: 1.12, dh: 1.96 };      // portas: z da frente, z de trás, meia largura, altura

// Sol visto de um ponto `p` da cabine (coordenadas locais): janela das portas x sombra das pás.
export const SUNLIGHT = `
  uniform vec3 uSunL; uniform vec4 uRot; uniform mat4 uShM; uniform sampler2D uShT; uniform float uShOn;
  float blade(vec2 q, float blur){ vec2 d=q-uRot.xy; float r=length(d); float k=fract((atan(d.y,d.x)+uRot.z)/${(6.28318 / BLADES).toFixed(5)}); k=min(k,1.-k)*${(6.28318 / BLADES).toFixed(5)}*r;
    return (1.-smoothstep(.13-blur*.5,.17+blur+r*.035,k))*step(r,${R.toFixed(1)}); }
  float bladeShade(vec3 p){ float t=(uRot.w-p.y)/max(uSunL.y,.05); return 1.-.86*blade(p.xz+uSunL.xz*t,.05); }
  float portal(vec3 p){
    float s=uSunL.z>0.?1.:-1., wall=s>0.?${BOX.bz.toFixed(2)}:${BOX.fz.toFixed(2)}, t=(wall-p.z)/(abs(uSunL.z)<.02?.02*s:uSunL.z); if(t<0.) return 0.;
    vec2 q=p.xy+uSunL.xy*t, c=vec2(0.,${(BOX.dh / 2).toFixed(2)}), h=vec2(${BOX.dw.toFixed(2)},${(BOX.dh / 2).toFixed(2)})-.16; vec2 d=abs(q-c)-h; float e=length(max(d,0.))+min(max(d.x,d.y),0.)-.16, w=.006+.010*t;
    return smoothstep(w,-w,e)*bladeShade(p); }
  float bodyShade(vec3 p){ vec3 u=(uShM*vec4(p,1.)).xyz*.5+.5; if(uShOn<.5||u.x<.01||u.y<.01||u.x>.99||u.y>.99) return 1.; float s=0.;
    for(int i=0;i<8;i++){ float f=float(i); s+=texture2D(uShT,u.xy+.0065*sqrt((f+.6)/8.)*vec2(cos(f*2.4),sin(f*2.4))).r; } return 1.-s/8.; }`;

function detailTexture(THREE) {   // R grão antiderrapante, G riscos, B desgaste (manchas), A trama
  const N = 512, d = new Uint8Array(N * N * 4), rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();
  const lat = (n) => { const g = new Float32Array(n * n).map(rnd); return (u, v) => { u *= n; v *= n; const i = u | 0, j = v | 0; let f = u - i, h = v - j; f *= f * (3 - 2 * f); h *= h * (3 - 2 * h); const a = (p, q) => g[(q % n) * n + p % n]; return (a(i, j) * (1 - f) + a(i + 1, j) * f) * (1 - h) + (a(i, j + 1) * (1 - f) + a(i + 1, j + 1) * f) * h; }; };
  const a = [4, 9, 19, 41, 87].map(lat), wn = new Float32Array(N * N).map(rnd), at = (i, j) => wn[(j & 511) * N + (i & 511)];
  const grain = (i, j) => (at(i, j) * 4 + (at(i - 1, j) + at(i + 1, j) + at(i, j - 1) + at(i, j + 1)) * 2 + at(i - 1, j - 1) + at(i + 1, j - 1) + at(i - 1, j + 1) + at(i + 1, j + 1)) / 16;
  const scr = new Float32Array(N * N); for (let i = 0; i < 260; i++) { let x = rnd() * N, y = rnd() * N; const w = rnd() < .7 ? (rnd() - .5) * .7 : rnd() * 6.28, L = 8 + rnd() ** 4 * 150, k = .12 + rnd() ** 2 * .8; for (let t = 0; t < L; t++) { const q = ((y & 511) * N + (x & 511)); scr[q] = Math.max(scr[q], k * Math.min(1, t / 6, (L - t) / 6)); x += Math.cos(w) + N; y += Math.sin(w + t * .0015) + N; x %= N; y %= N; } }
  for (let j = 0, k = 0; j < N; j++) for (let i = 0; i < N; i++, k += 4) {
    const u = i / N, v = j / N; let w = 0, m = .46; for (const f of a) { w += f(u, v) * m; m *= .6; }
    d[k] = 255 * clamp((grain(i, j) - .5) * 1.9 + .42, 0, 1); d[k + 1] = 255 * scr[j * N + i]; d[k + 2] = 255 * clamp((w - .22) * 1.65, 0, 1);
    d[k + 3] = 255 * (.5 + .25 * Math.sin(i * Math.PI / 4) * (((j >> 2) & 1) ? 1 : -1) + .2 * Math.sin(j * Math.PI / 2));
  }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

// Reflexos: caixa escura com as duas portas acesas.
function environment(THREE, renderer) {
  const s = new THREE.Scene(), add = (g, c, p, ry = 0) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(...p); m.rotation.y = ry; s.add(m); };
  add(new THREE.BoxGeometry(4.3, 2.4, 3.3), [.055, .06, .062], [0, .1, -.05]);
  for (const z of [-1.55, 1.45]) { add(new THREE.PlaneGeometry(2.24, 1.0), [.62, .74, .92], [0, .36, z]); add(new THREE.PlaneGeometry(2.24, .28), [.95, .92, .86], [0, -.28, z]); add(new THREE.PlaneGeometry(2.24, .70), [.46, .42, .37], [0, -.77, z]); }
  add(new THREE.PlaneGeometry(1.6, 1.0).rotateY(Math.PI / 2), [.45, .52, .6], [-2.1, .5, 0]);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, .015).texture; p.dispose(); return t;
}

function decals(THREE) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const g = c.getContext('2d'), F = '"Roboto Condensed","Arial Narrow","Helvetica Neue",Arial,sans-serif', t = new THREE.CanvasTexture(c);
  const tx = (s, x, y, h, w, col, bold = 700) => { g.fillStyle = col; g.font = `${bold} ${h}px ${F}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y, w); };
  // 0: marca na viga (0,0,1024,128)  1: rotor (0,128,512,192)  2: carga (512,128,256,192)  3: porta (768,128,256,192)  4: etiqueta vermelha (0,320,512,96)
  g.fillStyle = '#e9e7df'; g.fillRect(4, 132, 504, 184); g.fillStyle = '#b3170f'; g.fillRect(4, 132, 504, 62); tx('ATENÇÃO', 256, 164, 50, 460, '#f3f1ea', 800); tx('ROTOR EM MOVIMENTO', 256, 228, 44, 480, '#1b1b1b', 800); tx('SAIA SOMENTE PELA FRENTE', 256, 284, 32, 480, '#1b1b1b', 600);
  g.fillStyle = '#1c1d1f'; g.fillRect(516, 132, 248, 184); tx('CARGA MÁX.', 640, 172, 38, 220, '#e6e2d4'); tx('900 kg', 640, 230, 66, 220, '#e6e2d4', 800); tx('AMARRE ANTES DO VOO', 640, 290, 22, 225, '#e6e2d4', 600);
  g.fillStyle = '#e3b21b'; g.fillRect(772, 132, 248, 184); tx('PORTA', 896, 180, 58, 220, '#151515', 800); tx('TRAVADA ABERTA', 896, 236, 32, 226, '#151515'); g.strokeStyle = '#151515'; g.lineWidth = 6; g.beginPath(); g.moveTo(812, 282); g.lineTo(980, 282); g.lineTo(956, 268); g.moveTo(980, 282); g.lineTo(956, 296); g.stroke();
  g.fillStyle = '#b8140d'; g.fillRect(0, 320, 512, 96); tx('RETIRE ANTES DO VOO', 256, 370, 52, 480, '#f4eee6', 800);
  tx('SKYSCRAPER  EXTREME DOWNHILL', 512, 66, 70, 980, '#1a1b1c', 800); t.anisotropy = 8; t.colorSpace = THREE.NoColorSpace;
  const im = new Image(); im.onload = () => { g.clearRect(0, 0, 1024, 128); const w = 128 / 268 * 1134; g.save(); g.drawImage(im, 36, 38, 1170, 268, 512 - w / 2, 4, w, 120); g.globalCompositeOperation = 'source-atop'; g.fillStyle = '#17181a'; g.fillRect(0, 0, 1024, 128); g.restore(); t.needsUpdate = true; }; im.src = new URL('../../assets/img/logo.png', import.meta.url).href;
  return t;
}
const CELL = [[0, 0, 1024, 128], [0, 128, 512, 192], [512, 128, 256, 192], [768, 128, 256, 192], [0, 320, 512, 96]].map(([x, y, w, h]) => [(x + 3) / 1024, 1 - (y + h - 3) / 512, (x + w - 3) / 1024, 1 - (y + 3) / 512]);

export function createCabin({ THREE, renderer, world, sunDir }) {
  const heli = world?.heli, host = world?.cabin; if (!heli || !host) return null;
  const V = (...a) => new THREE.Vector3(...a), root = new THREE.Group(); root.name = 'interior'; root.position.set(heli.pos.x, heli.pos.y, heli.pos.z); host.add(root);
  const rot = heli.rotor || { x: -.1, y: 2.98, z: -.3 };
  // valores vivos, compartilhados com os materiais da bike e do corpo
  const light = { uSunL: { value: sunDir.clone() }, uRot: { value: new THREE.Vector4(rot.x, rot.z, 0, rot.y) }, uShM: { value: new THREE.Matrix4() }, uShT: { value: null }, uShOn: { value: 0 }, uCab: { value: 0 }, uCabInv: { value: new THREE.Matrix4() }, uCube: { value: Array.from({ length: 6 }, () => V(.2, .2, .2)) } };
  const uDet = { value: detailTexture(THREE) }, env = environment(THREE, renderer), uLM = { value: null }, uAmb = { value: 2.9 };

  function material(kind) {   // big: luz em textura; sml: luz por vértice; rope: luz constante
    const m = new THREE.MeshStandardMaterial({ envMap: env, side: kind === 'sml' ? THREE.FrontSide : THREE.DoubleSide, roughness: 1, metalness: 1, ...(kind === 'decal' ? { transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, map: decal } : {}) });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, light, { uDet, uLM, uAmb });
      s.vertexShader = 'attribute vec4 aC, aM; attribute vec3 aL; varying vec4 vC; varying vec3 vMt, vL, vP, vN0; varying vec2 vLu;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\n vC=aC; vMt=aM.rgb; vP=position; vN0=normal; vL=aL; vLu=uv;`);
      s.fragmentShader = `varying vec4 vC; varying vec3 vMt, vL, vP, vN0; varying vec2 vLu; uniform sampler2D uDet, uLM; uniform float uAmb;\n${SUNLIGHT}
        float mId; vec3 gB; vec4 g1, g2; float gWear;
        float relief(vec2 u){
          if(mId<.5){ return texture2D(uDet,u*1.7).r*.00013+texture2D(uDet,u*.37).b*.0016; }                                                    // tinta: casca de laranja e amassados leves
          if(mId<1.5){ return texture2D(uDet,u*3.1).r*.0011; }                                                                      // antiderrapante
          if(mId<2.5){ vec2 q=vec2(u.x+u.y,u.x-u.y)/.118; vec2 s=abs(sin(q*3.14159)); float f=min(s.x,s.y); vec4 a=texture2D(uDet,u*2.3); return .0105*(1.-pow(1.-f,3.2))+.0045*a.b*f+.00022*a.a; } // manta matelassê
          if(mId<3.5){ vec4 a=texture2D(uDet,u*4.); return .00034*abs(sin(u.x*3.14159/.0042))+.00030*abs(sin(u.y*3.14159/.0042))+a.b*.0010; }   // fita trançada
          if(mId<5.5){ return texture2D(uDet,u*2.7).b*.0006; }
          return texture2D(uDet,u*2.1).g*-.00012+texture2D(uDet,u*1.3).b*.0005; }\n` + s.fragmentShader
        .replace('#include <map_fragment>', `
          mId=floor(vMt.b*8.+.5); vec3 cB=vC.rgb*vC.rgb; vec3 aN=abs(vN0); vec2 pU=aN.y>aN.x&&aN.y>aN.z?vP.xz:(aN.x>aN.z?vP.zy:vP.xy);
          if(mId>1.5&&mId<2.5&&aN.x<.7) pU=vec2(vP.x,abs(vP.z+.3)-vP.y);
          g1=texture2D(uDet,pU*.83+.1); g2=texture2D(uDet,pU*3.7+.4); float met=vMt.r, rgh=vMt.g; gWear=g1.b*.62+g2.b*.38;
          float walk=vP.y<.06?exp(-dot(vP.xz-vec2(0.,-.75),vP.xz-vec2(0.,-.75))*vec2(1.1,1.1).x):0.;
          if(mId<.5){ float chip=smoothstep(.80,.83,gWear+g2.g*.12+walk*.08); cB*=.88+.22*g1.b; cB=mix(cB,vec3(.34,.35,.34),chip); met=mix(met,.85,chip); rgh=mix(rgh+(g1.b-.5)*.28,.42,chip);
            float ru=smoothstep(.45,.95,g1.b)*smoothstep(.3,.8,g2.b); cB=mix(cB,cB*vec3(.66,.60,.52),ru*.45); cB+=g2.g*.028; rgh-=g2.g*.10; }
          else if(mId<1.5){ float w=smoothstep(.30,.95,g2.b*.55+g1.b*.12+walk*.45+g1.g*.25); cB=mix(cB,vec3(.092,.088,.080),w*.62); cB+=vec3(.05,.048,.044)*g1.g*(.3+walk); cB*=.72+.55*g2.r; float bare=smoothstep(.815,.85,gWear*.70+walk*.27+g2.g*.12); cB=mix(cB,vec3(.30),bare); met=bare*.9; rgh=mix(.93-.2*w,.45,bare); }
          else if(mId<2.5){ vec2 q=vec2(pU.x+pU.y,pU.x-pU.y)/.118; vec2 s=abs(sin(q*3.14159)); float f=min(s.x,s.y); cB*=mix(.42,1.08,smoothstep(0.,.45,f))*(.78+.42*g1.b); float st=(1.-smoothstep(.03,.075,f))*step(.45,fract((s.x<s.y?q.y:q.x)*9.)); cB=mix(cB,vec3(.30,.31,.28),st*.55); }
          else if(mId<3.5){ cB*=.74+.5*g1.b; cB*=.86+.28*abs(sin(pU.x*748.))*abs(sin(pU.y*748.)); }
          else if(mId>4.5&&mId<5.5){ float w=smoothstep(.60,.70,gWear+g2.g*.16+walk*.05); cB=mix(cB,vec3(.33,.33,.32),w); met=w*.8; rgh=mix(rgh,.42,w); cB*=.72+.5*g2.b; }
          else if(mId>5.5&&mId<6.5){ cB*=.66+.42*g1.b; rgh+=(g2.b-.5)*.32-g2.g*.12; }
          ${kind === 'decal' ? 'vec4 dk=texture2D(map,vMapUv); cB=pow(dk.rgb,vec3(2.2)); met=0.; rgh=.45; diffuseColor.a=dk.a*(1.-.9*smoothstep(.66,.72,gWear+g2.g*.22)); cB*=.8+.3*g2.b;' : ''}
          diffuseColor.rgb=cB;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(rgh,.12,1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=met;')
        .replace('#include <normal_fragment_maps>', `{ // relevo por diferenças na superfície
          vec3 T=aN.y>aN.x&&aN.y>aN.z?vec3(1.,0.,0.):(aN.x>aN.z?vec3(0.,0.,1.):vec3(1.,0.,0.)), Bt=aN.y>aN.x&&aN.y>aN.z?vec3(0.,0.,1.):vec3(0.,1.,0.);
          if(mId>1.5&&mId<2.5&&aN.x<.7){ T=vec3(1.,0.,0.); Bt=vec3(0.,-1.,sign(vP.z+.3)); Bt=normalize(Bt-vN0*dot(Bt,vN0)); }
          float e=max(.0007,length(fwidth(pU))*.7), h0=relief(pU); vec2 dh=vec2(relief(pU+vec2(e,0.))-h0,relief(pU+vec2(0.,e))-h0)/e; dh*=1./(1.+length(dh)*.6);
          vec3 nl=normalize(normalize(vN0)-T*dh.x-Bt*dh.y); gB=nl-normalize(vN0); float side=gl_FrontFacing?1.:-1.; ${kind === 'sml' ? 'side=1.;' : ''} normal=normalize(vMN*nl)*side; }`)
        .replace('#include <lights_fragment_maps>', `
          vec3 lm=${kind === 'big' ? 'texture2D(uLM,vLu).rgb; lm*=lm*2.; lm=mix(vec3(dot(lm,vec3(.33))),lm,.55)*vec3(.98,1.,1.03)' : 'vL*vL*2.'}; lm*=uAmb*3.14159;
          // o relevo aparece porque a luz entra de lado, pelas portas
          lm*=clamp(1.+dot(gB,vec3(0.,.25,vP.z<-.3?-1.:1.))*1.5,.3,1.8); irradiance+=lm;
          radiance+=getIBLRadiance(geometryViewDir,geometryNormal,material.roughness)*clamp(dot(lm,vec3(.5)),.05,1.3);`)
        .replace('#include <aomap_fragment>', `float S=portal(vP+vN0*.004)*bodyShade(vP); reflectedLight.directDiffuse*=S; reflectedLight.directSpecular*=S;
          reflectedLight.directSpecular=min(reflectedLight.directSpecular,vec3(3.)); reflectedLight.indirectSpecular=min(reflectedLight.indirectSpecular,vec3(1.2));
          ${kind === 'decal' ? '' : 'if(mId>6.5) totalEmissiveRadiance+=cB*.35;'}`);
      s.vertexShader = 'varying mat3 vMN;\n' + s.vertexShader.replace('vC=aC;', 'vC=aC; vMN=normalMatrix;'); s.fragmentShader = 'varying mat3 vMN;\n' + s.fragmentShader;
    };
    m.customProgramCacheKey = () => 'cabine-' + kind; return m;
  }

  // ---------- cintos, alças e etiqueta: cordas de Verlet no referencial da cabine
  const NS = 9, ropes = [], mk = (o) => { const p = [], q = []; for (let i = 0; i < NS; i++) { const v = V(...o.a); if (o.b) v.lerp(V(...o.b), i / (NS - 1)).add(V(0, -Math.sin(i / (NS - 1) * Math.PI) * o.len * .3, 0)); else v.y -= i * o.len / (NS - 1); p.push(v); q.push(v.clone()); } ropes.push({ ...o, p, q, seg: o.len / (NS - 1) }); };
  const RED = [.30, .028, .02], BLK = [.03, .031, .034], YEL = [.52, .33, .035];
  mk({ a: [-.80, 2.10, -1.62], len: .46, w: .025, c: YEL, drag: 1, buckle: 1 }); mk({ a: [.76, 2.10, -1.62], len: .70, w: .025, c: BLK, drag: 1, buckle: 1 });
  mk({ a: [-.40, 2.095, -1.60], len: .20, w: .021, c: RED, drag: 2.6, tag: 1 });
  mk({ a: [.36, 2.29, -1.26], b: [.50, 2.29, -1.26], len: .52, w: .019, c: BLK, drag: 1 }); mk({ a: [-.52, 2.29, -1.26], b: [-.66, 2.29, -1.26], len: .52, w: .019, c: BLK, drag: 1 });
  for (const z of [-1.5, -.84]) for (const e of [-.16, .16]) mk({ a: [2.12, 1.50, z + e], len: .62 + .1 * e, w: .024, c: BLK, drag: .10, buckle: 1 });
  let rope = null, buckles = null, tagMesh = null, decal = null;
  const bk = [];
  function buildRopes() {
    const n = ropes.length * NS * 2, P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Uint8Array(n * 4), M = new Uint8Array(n * 4), L = new Float32Array(n * 3), U = new Float32Array(n * 2), ix = [];
    ropes.forEach((r, k) => { for (let i = 0; i < NS; i++) for (let j = 0; j < 2; j++) { const v = (k * NS + i) * 2 + j; r.c.forEach((x, c) => { C[v * 4 + c] = 255 * Math.sqrt(x); }); C[v * 4 + 3] = 255; M.set([0, 184, 96, 0], v * 4); L.fill(r.a[0] > 1.5 ? .20 : .29, v * 3, v * 3 + 3); if (r.tag) M[v * 4 + 2] = 0; U.set(r.tag ? [CELL[4][0] + (CELL[4][2] - CELL[4][0]) * i / (NS - 1), j ? CELL[4][3] : CELL[4][1]] : [0, 0], v * 2); } if (!r.tag) for (let i = 0; i < NS - 1; i++) { const q = (k * NS + i) * 2; ix.push(q, q + 1, q + 3, q, q + 3, q + 2); } });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4, true)); g.setAttribute('aM', new THREE.BufferAttribute(M, 4, true)); g.setAttribute('aL', new THREE.BufferAttribute(L, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(ix);
    rope = new THREE.Mesh(g, material('rope')); rope.frustumCulled = false; root.add(rope);
    // etiqueta de tecido: mesma malha de nós, outro material
    const tk = ropes.findIndex((r) => r.tag), g2 = new THREE.BufferGeometry(), ix2 = []; for (const k in g.attributes) g2.setAttribute(k, g.attributes[k]); for (let i = 0; i < NS - 1; i++) { const q = (tk * NS + i) * 2; ix2.push(q, q + 1, q + 3, q, q + 3, q + 2); } g2.setIndex(ix2); tagMesh = new THREE.Mesh(g2, material('decal')); tagMesh.frustumCulled = false; tagMesh.renderOrder = 1; root.add(tagMesh);
    // fivelas
    const s = new THREE.Shape(); s.moveTo(-.034, -.022); s.lineTo(.034, -.022); s.lineTo(.034, .022); s.lineTo(-.034, .022); const h = new THREE.Path(); h.moveTo(-.026, -.006); h.lineTo(.026, -.006); h.lineTo(.026, .012); h.lineTo(-.026, .012); s.holes.push(h);
    const bg = new THREE.ExtrudeGeometry(s, { depth: .007, bevelSize: .0025, bevelThickness: .0025, bevelSegments: 2 }), c = bg.attributes.position.count, bc = new Uint8Array(c * 4).fill(150), bm = new Uint8Array(c * 4), bl = new Float32Array(c * 3).fill(.27); for (let i = 0; i < c; i++) bm.set([255, 100, 192, 0], i * 4);
    bg.setAttribute('aC', new THREE.BufferAttribute(bc, 4, true)); bg.setAttribute('aM', new THREE.BufferAttribute(bm, 4, true)); bg.setAttribute('aL', new THREE.BufferAttribute(bl, 3));
    for (const r of ropes) if (r.buckle) { const m = new THREE.Mesh(bg, ropeMat ||= material('sml')); m.frustumCulled = false; root.add(m); bk.push([m, r]); }
  }
  let ropeMat = null;
  const g0 = V(), acc = V(), t0 = V(), t1 = V(), t2 = V(), t3 = V(), tw = V(), Rt = new THREE.Matrix3();
  function stepRopes(dt, time, wind) {
    const n = Math.max(1, Math.ceil(dt / .0084)), h = dt / n;
    for (let s = 0; s < n; s++) ropes.forEach((r, k) => {
      for (let i = 1; i < NS - (r.b ? 1 : 0); i++) {
        const p = r.p[i], q = r.q[i], f = i / NS, w = wind * r.drag * (.6 + .5 * Math.sin(time * (5.3 + k) + i * .9) + .4 * Math.sin(time * 13.7 + i * 1.7 + k * 2));
        t0.copy(p).sub(q).multiplyScalar(1 - 1.1 * h); q.copy(p); p.add(t0).addScaledVector(g0, h * h); p.x += w * .35 * h * h * Math.sin(time * 3.1 + k); p.z += w * h * h * (.5 + .5 * f); p.y += Math.sin(time * 41 + k * 3 + i) * .10 * h * h * 9;
      }
      for (let it = 0; it < 5; it++) for (let i = 0; i < NS - 1; i++) { const a = r.p[i], b = r.p[i + 1]; t0.subVectors(b, a); const l = t0.length() || 1e-6, d = (l - r.seg) / l, fa = i === 0 ? 0 : i === NS - 2 && r.b ? 1 : .5, fb = i === NS - 2 && r.b ? 0 : 1 - fa; a.addScaledVector(t0, d * fa); b.addScaledVector(t0, -d * fb); }
    });
    const P = rope.geometry.attributes.position, N = rope.geometry.attributes.normal;
    ropes.forEach((r, k) => { for (let i = 0; i < NS; i++) {
      t0.subVectors(r.p[Math.min(NS - 1, i + 1)], r.p[Math.max(0, i - 1)]).normalize(); const tws = r.b ? 0 : Math.sin(time * 1.3 + k) * .25 * i / NS + (r.a[0] > 1.5 ? 1.45 : 0) + (r.tag ? .4 * Math.sin(time * 4 + i * .5) : 0); t1.set(Math.cos(tws), 0, Math.sin(tws)); if (r.b) t1.set(0, 0, 1); t2.crossVectors(t0, t1).normalize(); t1.crossVectors(t2, t0).normalize();
      for (let j = 0; j < 2; j++) { const v = (k * NS + i) * 2 + j; t3.copy(r.p[i]).addScaledVector(t1, (j ? 1 : -1) * r.w); P.setXYZ(v, t3.x, t3.y, t3.z); N.setXYZ(v, t2.x, t2.y, t2.z); }
    } }); P.needsUpdate = N.needsUpdate = true;
    for (const [m, r] of bk) { const a = r.p[NS - 2], b = r.p[NS - 1]; t0.subVectors(a, b).normalize(); const tws = r.a[0] > 1.5 ? 1.45 : .1; t1.set(Math.cos(tws), 0, Math.sin(tws)); t2.crossVectors(t1, t0).normalize(); t1.crossVectors(t0, t2); m.position.copy(b); m.quaternion.setFromRotationMatrix(M4.makeBasis(t1, t0, t2)); }
  }
  const M4 = new THREE.Matrix4();

  // ---------- rotor: pás com borrão de obturador; o olho vê o batimento, como em vídeo
  const rotorMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uA: { value: 0 } },
    vertexShader: 'varying vec2 q; void main(){ q=position.xz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec2 q; uniform float uA; void main(){ float r=length(q), P=${(6.28318 / BLADES).toFixed(5)}; float k=fract((atan(q.y,q.x)+uA)/P)*P; float c=.145/max(r,.4), sw=.115;   // meia corda e varredura do obturador (rad)
      float a=(clamp(k+c,0.,sw)-clamp(k-c,0.,sw))/sw; a+=(clamp(k-P+c,0.,sw)-clamp(k-P-c,0.,sw))/sw; a=max(a,0.)*smoothstep(.55,1.,r)*(1.-smoothstep(${(R - .9).toFixed(2)},${R.toFixed(2)},r)*.9);
      float disc=.055*smoothstep(${R.toFixed(1)},${(R - .5).toFixed(1)},r); float tip=smoothstep(${(R - .62).toFixed(2)},${(R - .58).toFixed(2)},r)*(1.-smoothstep(${(R - .30).toFixed(2)},${(R - .26).toFixed(2)},r));
      gl_FragColor=vec4(mix(vec3(.030,.032,.036),vec3(.42,.27,.03),tip*.8),max(disc,a*.93)); }` });
  const rotor = new THREE.Mesh(new THREE.RingGeometry(.3, R, 64, 1).rotateX(-Math.PI / 2), rotorMat); rotor.position.set(rot.x, rot.y, rot.z); rotor.rotation.x = -.05; rotor.renderOrder = 3; rotor.frustumCulled = false; root.add(rotor);
  host.traverse((o) => { if (o.name === 'rotor') o.visible = false; });

  const ready = Promise.all([loadBin(THREE, new URL('cabin.bin', BASE)), new Promise((ok, no) => new THREE.TextureLoader().load(new URL('cabin_l.jpg', BASE).href, ok, undefined, no))]).then(([G, lm]) => {
    lm.colorSpace = THREE.NoColorSpace; lm.anisotropy = 4; uLM.value = lm; decal = decals(THREE); const c = G.info.cube[0]; c.forEach((v, i) => light.uCube.value[i].set(...v).multiplyScalar(Math.PI * uAmb.value));
    G.sml.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(G.sml.attributes.position.count * 2), 2)); const a = new THREE.Mesh(G.big, material('big')), b = new THREE.Mesh(G.sml, material('sml')); a.name = 'cabine'; b.name = 'cabine-miudezas';
    // adesivos
    const P = [], N = [], U = [], ix = [], put = (cell, o, u, v) => { const n = t0.crossVectors(t1.set(...u), t2.set(...v)).normalize(), k = P.length / 3, [u0, v0, u1, v1] = CELL[cell]; for (const [s, t] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { P.push(o[0] + u[0] * s + v[0] * t + n.x * .0012, o[1] + u[1] * s + v[1] * t + n.y * .0012, o[2] + u[2] * s + v[2] * t + n.z * .0012); N.push(n.x, n.y, n.z); U.push(u0 + (u1 - u0) * s, v0 + (v1 - v0) * t); } ix.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    const zf = -1.735; put(0, [-.32, 2.107, zf], [.64, 0, 0], [0, .076, 0]); put(1, [-.72, 2.112, zf], [.17, 0, 0], [0, .064, 0]); put(3, [.52, 2.112, zf], [.085, 0, 0], [0, .064, 0]); put(2, [1.42, .60, -1.795], [.16, 0, 0], [0, .12, 0]); put(1, [-1.60, 1.88, -1.70], [.22, 0, 0], [0, .083, 0]);
    const g = new THREE.BufferGeometry(), nv = P.length / 3; g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(nv * 4).fill(255), 4, true)); g.setAttribute('aM', new THREE.BufferAttribute(new Uint8Array(nv * 4), 4, true)); g.setAttribute('aL', new THREE.BufferAttribute(new Float32Array(nv * 3).fill(.27), 3)); g.setIndex(ix);
    const d = new THREE.Mesh(g, material('decal')); d.renderOrder = 1; root.add(a, b, d); buildRopes();
  });

  // ---------- movimento da cabine -> forças nos cintos
  const pos = V(), last = V(), vel = V(), vp = V(), q = new THREE.Quaternion(), pv = V(0, 1.6, -1.5); let time = 0, first = true;
  return {
    ready, light, root,
    /** chamado por rig.update, antes da pose; a cabine ainda tem a posição do quadro anterior */
    update(dt, state) {
      if (!host.visible) { light.uCab.value = 0; return; }
      time += dt; const A = time * RPS * 6.28318; light.uRot.value.z = rotorMat.uniforms.uA.value = A % 6.28318;
      host.getWorldQuaternion(q).invert(); light.uSunL.value.copy(sunDir).applyQuaternion(q);
      light.uCabInv.value.copy(root.matrixWorld).invert();
      // dentro = 1; some quando o corpo passa da soleira
      const inside = state.mode === 'menu' || state.mode === 'paused' && state.s <= 0.01 || (state.mode === 'drop' && state.dropPhase !== 'fall'), dz = state.pos.z - heli.pos.z;
      light.uCab.value = inside ? clamp((dz + 2.35) / .7, 0, 1) : 0;
      if (rope && dt > 0) {
        pos.copy(pv).applyMatrix4(root.matrixWorld); if (first) { last.copy(pos); vp.set(0, 0, 0); first = false; } vel.subVectors(pos, last).divideScalar(dt); last.copy(pos); acc.subVectors(vel, vp).divideScalar(dt); vp.copy(vel); if (acc.length() > 60) acc.setLength(4);
        g0.lerp(tw.set(0, -9.8, 0).addScaledVector(acc, -.8).applyQuaternion(q), 1 - Math.exp(-14 * dt)); stepRopes(dt, time, 1.4 + Math.min(5, vel.length() * .22));
      }
    },
    /** piloto projetado na cabine pela mesma direção do sol */
    setShadow(tex, m, on) { light.uShT.value = tex; light.uShM.value.copy(m).multiply(M4.makeTranslation(heli.pos.x, heli.pos.y, heli.pos.z)); light.uShOn.value = on ? 1 : 0; },
  };
}
