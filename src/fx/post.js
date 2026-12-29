// Pipeline de imagem: mundo (HDR + profundidade) -> oclusão de contato -> borrão de movimento por profundidade, em meia resolução ->
// pirâmide de luz (halação e exposição local) -> fotômetro/exposição (GPU, sem leitura) -> piloto nítido em alvo próprio ->
// composição com lente, curva, vinheta e grão. Nos níveis baixos caem, nesta ordem: oclusão, profundidade, aberração.
import * as THREE from 'three';

const RAD = Math.PI / 180;
const VS = `precision highp float; in vec3 position; out vec2 vUv; void main(){ vUv = position.xy*.5+.5; gl_Position = vec4(position.xy,0.,1.); }`;
const HEAD = `precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o;`;
// curva do filme: y = x(ax+b) / (x(cx+d)+e). As telas da camada 1 desfazem esta mesma conta (patchScreens).
const F = { a: 2.51, b: .06, c: 2.43, d: .62, e: .125 }, f = (x) => x.toFixed(4);
const CURVE = `
vec3 filmic(vec3 x){ return clamp((x*(${f(F.a)}*x+${f(F.b)}))/(x*(${f(F.c)}*x+${f(F.d)})+${f(F.e)}),0.,1.); }`;
// profundidade -> distância no eixo da câmera, em metros
const DEPTH = `uniform highp sampler2D tDepth; uniform vec2 uNF;
float Z(vec2 u){ return uNF.x*uNF.y/(uNF.y-texture(tDepth,u).r*(uNF.y-uNF.x)); }`;

// oclusão de contato (meia resolução): cantos, pés de objeto, encontro de parede e laje
const FS_AO = HEAD + DEPTH + `
uniform vec2 uTan;
// lê sempre no centro do texel: ler entre dois texels cria listras no chão
vec3 P(vec2 u){ vec2 S=vec2(textureSize(tDepth,0)); u=(clamp(floor(u*S),vec2(0.),S-1.)+.5)/S; float z=Z(u); return vec3((u*2.-1.)*uTan*z,z); }
void main(){
  vec3 c=P(vUv); if(c.z>70.){ o=vec4(1.); return; }
  vec2 t=1./vec2(textureSize(tDepth,0))*2.;
  vec3 r=P(vUv+vec2(t.x,0.))-c, l=c-P(vUv-vec2(t.x,0.)), u=P(vUv+vec2(0.,t.y))-c, d=c-P(vUv-vec2(0.,t.y));
  vec3 n=normalize(cross(abs(u.z)<abs(d.z)?u:d, abs(r.z)<abs(l.z)?r:l)); if(dot(n,c)>0.) n=-n;
  float R=.75, sc=min(R/c.z/uTan.y*.5,.16), s=0.; ivec2 t4=ivec2(gl_FragCoord.xy)&3; float j=(float(((t4.x+t4.y*4)*7)&15)+.5)/16.; float asp=uTan.y/uTan.x;
  for(int i=0;i<TAPS;i++){
    float q=(float(i)+j)/float(TAPS), a=(float(i)*2.39996)+j*6.2832;
    vec3 v=P(vUv+vec2(cos(a)*asp,sin(a))*sc*(.08+.92*q))-c; float dd=dot(v,v);
    s+=max(dot(v,n)-.012*c.z*.3-.01,0.)/(dd+.02)*(1.-smoothstep(R*R*.3,R*R*2.2,dd))*(.35+q);
  }
  o=vec4(mix(exp(-s*3.1/float(TAPS)),1.,smoothstep(40.,70.,c.z)));
}`;
// pirâmide: cor + log da luminância (alfa) para a exposição local. Um único ponto inválido (NaN ou negativo) viraria um retângulo escuro na tela: é barrado na entrada.
const FS_DOWN = HEAD + `
uniform sampler2D tSrc; uniform vec2 uTx;
vec4 T(vec2 d){ vec4 c=texture(tSrc,vUv+d*uTx); c.rgb=max(min(c.rgb,vec3(14.)),vec3(0.)); if(!(c.r+c.g+c.b<99.)) c.rgb=vec3(.2); c.a=log2(dot(c.rgb,vec3(.2126,.7152,.0722))+.004); return c; }
void main(){ o=T(vec2(0.))*.25+(T(vec2(-1.,-1.))+T(vec2(1.,-1.))+T(vec2(-1.,1.))+T(vec2(1.,1.)))*.1875; }`;
// junta os 5 níveis numa passada só. Os níveis são mipmaps feitos pela GPU: trocar de alvo 9 vezes custava mais que toda a cidade.
const FS_UP = HEAD + `
uniform sampler2D tSrc;
vec4 M(int i){ vec2 d=.7/vec2(textureSize(tSrc,i)); float l=float(i); return (textureLod(tSrc,vUv-d,l)+textureLod(tSrc,vUv+d,l)+textureLod(tSrc,vUv+vec2(d.x,-d.y),l)+textureLod(tSrc,vUv+vec2(-d.x,d.y),l))*.25; }
void main(){ vec4 c=M(4); for(int i=3;i>=1;i--) c=mix(M(i),c,vec4(vec3(.62),.9)); o=mix(textureLod(tSrc,vUv,0.),c,vec4(vec3(.62),.9)); }`;

const FS_BLUR = HEAD + `
#ifdef DEEP
` + DEPTH + `
#endif

uniform sampler2D tWorld; uniform vec2 uTan, uPx; uniform vec3 uT, uW, uUp; uniform float uEye, uRad, uOpen, uMax, uDefocus, uSeed;
#define N 8
vec3 S(vec2 u){ return clamp(texture(tWorld, clamp(u, vec2(.002), vec2(.998))).rgb, vec3(0.), vec3(48.)); }
void main(){
  vec2 p = (vUv*2.-1.)*uTan;
  // fluxo óptico da translação (uT = deslocamento durante o obturador) com profundidade estimada: chão + túnel
  vec2 m = -(uT.xy + p*uT.z);
#ifdef DEEP
  // com profundidade real; o vizinho mais próximo manda, para a borda de um poste também borrar
  vec2 e=vec2(.007,.007*uTan.x/uTan.y);
  float zi=min(Z(vUv),min(min(Z(vUv+e),Z(vUv-e)),min(Z(vUv+vec2(e.x,-e.y)),Z(vUv+vec2(-e.x,e.y)))));
  vec2 f = m/max(zi,.35);
#else
  float ground = max(0., -(dot(p,uUp.xy)-uUp.z))/uEye;
  float above = smoothstep(-.05,.25, dot(p,uUp.xy)-uUp.z);
  float tun = min(length(m)/max(length(uT),1e-4),1.6)/uRad*(1.-above*uOpen);
  vec2 f = m*max(ground,tun);
#endif
  // rotação da cabeça
  float z = uW.x*p.y-uW.y*p.x;
  f += vec2(uW.y+uW.z*p.y, -uW.x-uW.z*p.x) - p*z;
  vec2 v = f/uTan*.5;
  float asp = uTan.x/uTan.y, l = length(v*vec2(asp,1.))/asp;   // em larguras de tela
  v *= min(1., uMax/max(l,1e-5)); l = min(l,uMax);
  float j = fract(52.9829189*fract(dot(gl_FragCoord.xy+uSeed,vec2(.06711056,.00583715))));
  vec3 c = vec3(0.);
  for(int i=0;i<N;i++){
    float t=(float(i)+j)/float(N), a=(float(i)+j)*2.39996;
    c += S(vUv + v*(t-.5) + vec2(cos(a),sin(a)*asp)*sqrt(t)*uDefocus);
  }
  o = vec4(c/float(N), max(smoothstep(.6,2.6,l*uPx.x), smoothstep(.0,.004,uDefocus)));
}`;
const FS_METER = HEAD + `
uniform sampler2D tWorld;
float L(vec2 u){ vec3 c=clamp(texture(tWorld,u).rgb,vec3(0.),vec3(12.)); return log2(dot(c,vec3(.2126,.7152,.0722))+.004); }
void main(){ vec2 d=vec2(.25/16.); o=vec4(.25*(L(vUv+d)+L(vUv-d)+L(vUv+vec2(d.x,-d.y))+L(vUv+vec2(-d.x,d.y)))); }`;
const FS_ADAPT = HEAD + `
uniform sampler2D tMeter, tPrev; uniform float uDt, uCut, uFixed;
void main(){
  float s=0., w=0.;
  for(int y=0;y<16;y++) for(int x=0;x<16;x++){
    vec2 q=(vec2(x,y)+.5)/16.;
    float k=(q.y>.74?.45:1.)*(1.2-length(q-vec2(.5,.52)));   // ponderado no centro; o céu pesa menos e estoura
    float v=texelFetch(tMeter,ivec2(x,y),0).r;
    if(v>-20.&&v<20.){ s+=v*k; w+=k; }
  }
  float L=s/max(w,.001);
  // compensa só parte da diferença: ao sol a imagem fica clara, o interior continua mais escuro
  float goal=clamp(-.90-.5*max(L+2.5,0.)-.78*clamp(L+2.5,-1.5,0.)-.92*min(L+4.,0.), -3., 3.);
  vec4 p=texelFetch(tPrev,ivec2(0),0);
  float ev=p.r, lag=p.g;
  if(uCut>.5||!(ev>-20.&&ev<20.)){ ev=goal+.35; lag=goal; }
  else {
    lag+=(goal-lag)*(1.-exp(-uDt/.10));                       // atraso do fotômetro
    float tau=lag>ev?.34:.15;                                 // abre em ~0,9 s, fecha em ~0,4 s
    ev+=(lag-ev)*(1.-exp(-uDt/tau));
  }
  if(uFixed>.5) ev=.0;
  o=vec4(ev,lag,L,1.);
}`;
const FS_FINAL = HEAD + CURVE + `
uniform sampler2D tWorld, tBlur, tRig, tExp, tGlow, tAO, tDirt; uniform float uK, uAsp, uTime, uGrain, uVig, uSharp, uRigGain, uLocal, uGlow; uniform vec2 uOut, uAOpx;
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
const vec3 Y=vec3(.2126,.7152,.0722);
void main(){
  vec2 n=vUv*2.-1.;
  float r2=(n.x*n.x*uAsp*uAsp+n.y*n.y)/(uAsp*uAsp+1.);        // 1 no canto
  vec2 u=n*(1.+uK*r2)/(1.+uK)*.5+.5;                          // barril (igual a undistort em JS)
  vec4 b=texture(tBlur,u);
  vec3 w=texture(tWorld,u).rgb;
#ifdef CA
  vec2 ca=n*r2*r2*.9/uOut;                                    // até ~1 px no canto
  w.r=texture(tWorld,u+ca).r; w.b=texture(tWorld,u-ca).b;
#endif
  w=clamp(w,vec3(0.),vec3(48.));
  vec3 hi=w-b.rgb; w+=clamp(hi*uSharp*(1.-b.a),-.25*w-.02,.25*w+.02); // nitidez de câmera, só onde não há borrão
  w=mix(w,b.rgb,b.a);
  float e=exp2(texelFetch(tExp,ivec2(0),0).r);
#ifdef AO
  float ao=.25*(texture(tAO,u+uAOpx).r+texture(tAO,u-uAOpx).r+texture(tAO,u+vec2(uAOpx.x,-uAOpx.y)).r+texture(tAO,u+vec2(-uAOpx.x,uAOpx.y)).r);
  w*=mix(ao,1.,.65*smoothstep(.12,.55,dot(w,Y)*e));           // sol direto não é ocluído
#else
  w*=.95;                                                     // sem oclusão: mesmo brilho médio, para a troca de nível não piscar
#endif
  vec4 bl=texture(tGlow,u);
  // exposição local, como o HDR das câmeras de ação: abre a sombra e segura a janela, em áreas grandes
  float loc=clamp(-.3*(bl.a+log2(e)+2.6),-.75,.85)*uLocal; w*=exp2(loc);
  vec3 g0=bl.rgb*exp2(loc*.5);
  w=mix(w,g0,uGlow)+max(g0-1.2/e,0.)*vec3(.075,.032,.018)*uGlow*12.;  // véu da lente + halação avermelhada no que estoura
#ifdef CA
  w+=max(g0-.5/e,0.)*texture(tDirt,vUv).r*.10;                // poeira na lente: só aparece contra a luz
#endif
  vec4 g=texture(tRig,u);
  vec3 c=max(w*(1.-clamp(g.a,0.,1.))+g.rgb*uRigGain,0.);
  c*=e*(1.-uVig*r2);
  c*=vec3(1.05,1.,.94);                                      // sol levemente quente
  c=min(filmic(c)*1.15,1.);
  float l=dot(c,Y);
  c=mix(vec3(l),c,mix(.95,1.12,smoothstep(.01,.35,l))*(1.-.35*smoothstep(.75,1.,l))); c=max(c,0.);
  c=mix(c,c*vec3(.955,.995,1.075),(1.-smoothstep(.0,.22,l))*.8);   // sombra puxa para o azul do céu
  c=mix(12.92*c, 1.055*pow(max(c,1e-5),vec3(1./2.4))-.055, step(.0031308,c));
  c=mix(c,c*c*(3.-2.*c),.5);                                 // contraste de câmera de ação
  vec2 gp=floor(gl_FragCoord.xy*.75);
  float gr=h12(gl_FragCoord.xy+fract(uTime*7.13)*vec2(517.,911.))+h12(gl_FragCoord.yx+fract(uTime*3.71)*vec2(313.,677.))-1.;
  float gc=h12(gp+fract(uTime*5.37)*vec2(733.,419.))-.5;      // ruído de cor do sensor, mais grosso
  c+=(vec3(gr)+vec3(gc,-.35*gc,-gc)*.7)*uGrain*(1.7-1.2*l)*(1.-.8*smoothstep(.85,1.,l));
  o=vec4(c,1.);
}`;

// degraus de resolução interna, em milhões de pixels
const LEVELS = [2.2, 1.5, 1.2, 0.95, 0.75, 0.6, 0.47, 0.36];

function dirt() { // poeira e marcas de dedo na lente
  const c = document.createElement('canvas'); c.width = 256; c.height = 512; const g = c.getContext('2d'); let a = 7; const r = () => (a = (a * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 90; i++) { const x = r() * 256, y = r() * 512, R = 1.5 + r() * r() * 17, q = g.createRadialGradient(x, y, 0, x, y, R), v = .05 + r() * .2; q.addColorStop(0, `rgba(255,255,255,${v})`); q.addColorStop(.7, `rgba(255,255,255,${v * .8})`); q.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = q; g.fillRect(x - R, y - R, 2 * R, 2 * R); }
  g.strokeStyle = 'rgba(255,255,255,.07)'; for (let i = 0; i < 26; i++) { g.lineWidth = .5 + r() * 2; const x = r() * 256, y = r() * 512; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + r() * 60 - 30, y + r() * 60 - 30, x + r() * 90 - 45, y + r() * 90 - 45); g.stroke(); }
  return new THREE.CanvasTexture(c);
}

export function createPost({ THREE: _T, renderer, scene, camera, settings = {} }) {
  const gl = renderer.getContext();
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const maxSamples = renderer.capabilities.maxSamples || 0;
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const opt = { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, stencilBuffer: false };
  const mk = (w, h, o) => new THREE.WebGLRenderTarget(w, h, { ...opt, ...o });
  const world = mk(4, 4, { depthBuffer: true, samples: Math.min(4, maxSamples) });
  world.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); world.depthTexture.minFilter = world.depthTexture.magFilter = THREE.NearestFilter;
  const rigT = mk(4, 4, { depthBuffer: true, samples: Math.min(4, maxSamples), resolveDepthBuffer: false });
  const blur = mk(4, 4, { depthBuffer: false });
  const aoT = new THREE.WebGLRenderTarget(4, 4, { format: THREE.RedFormat, type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
  const down = mk(4, 4, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), glow = mk(4, 4, { depthBuffer: false });
  const meter = mk(16, 16, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  let expA = mk(1, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), expB = expA.clone();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const quad = new THREE.Mesh(geo); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad); qScene.matrixWorldAutoUpdate = false;
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mat = (fs, u, defines = {}) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, defines,
    uniforms: Object.fromEntries(Object.entries(u).map(([k, value]) => [k, { value }])), depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });
  const v2 = () => new THREE.Vector2(), v3 = () => new THREE.Vector3();
  const mBlur = mat(FS_BLUR, { tWorld: world.texture, uTan: v2(), uPx: v2(), uT: v3(), uW: v3(), uUp: v3(), uEye: 1.5, uRad: 4, uOpen: 0.7, uMax: 0.11, uDefocus: 0, uSeed: 0, tDepth: world.depthTexture, uNF: v2() }, { DEEP: 1 });
  const mAO = mat(FS_AO, { tDepth: world.depthTexture, uNF: v2(), uTan: v2() }, { TAPS: 9 });
  const mDown = mat(FS_DOWN, { tSrc: blur.texture, uTx: v2() }), mUp = mat(FS_UP, { tSrc: down.texture });
  const mMeter = mat(FS_METER, { tWorld: world.texture });
  const mAdapt = mat(FS_ADAPT, { tMeter: meter.texture, tPrev: null, uDt: 0, uCut: 1, uFixed: hdr ? 0 : 1 });
  const mFinal = mat(FS_FINAL, { tWorld: world.texture, tBlur: blur.texture, tRig: rigT.texture, tExp: null, uK: 0, uAsp: 1, uTime: 0, uGrain: 0.018, uVig: 0.2, uSharp: 0.45, uRigGain: 1, uOut: v2(), tGlow: glow.texture, tAO: aoT.texture, tDirt: dirt(), uLocal: hdr ? 1 : 0, uGlow: 0.05, uAOpx: v2() }, { CA: 1, AO: 1 });
  function pass(m, target) { quad.material = m; renderer.setRenderTarget(target); renderer.render(qScene, qCam); }

  // ---- telas (toneMapped:false na camada 1): desfaz exposição e curva para manter o brilho escolhido pelo painel
  const uExp = { value: expA.texture };
  const patched = new WeakSet();
  const layer1 = new THREE.Layers(); layer1.set(1);
  let scanT = 0;
  function patchScreens() {
    scene.traverse((ob) => {
      if (!ob.isMesh || !ob.layers.test(layer1)) return;
      for (const m of Array.isArray(ob.material) ? ob.material : [ob.material]) {
        if (!m || m.toneMapped !== false || patched.has(m) || m.isShaderMaterial) continue;
        patched.add(m);
        const old = m.onBeforeCompile, key = m.customProgramCacheKey?.() ?? '';
        m.onBeforeCompile = function (sh, r) {
          old?.call(this, sh, r);
          sh.uniforms.tScreenExp = uExp;
          sh.fragmentShader = 'uniform highp sampler2D tScreenExp;\n' + sh.fragmentShader.replace(/}\s*$/, `
            { vec3 y=clamp(gl_FragColor.rgb,0.,1.)*.93; vec3 A=${f(F.a)}-${f(F.c)}*y, B=${f(F.b)}-${f(F.d)}*y;
              gl_FragColor.rgb=(-B+sqrt(max(B*B+${f(4 * F.e)}*A*y,0.)))/(2.*A)*exp2(-texelFetch(tScreenExp,ivec2(0),0).r); }\n}`);
        };
        m.customProgramCacheKey = () => key + '|tela';
        m.needsUpdate = true;
      }
    });
  }

  // ---- resolução adaptativa
  let W = 1, H = 1, level = 0, avg = 1 / 60, n = 0, calm = 0, hold = 0, before = 0, trial = false, ceiling = 0, quality = null, ao = true, deep = true;
  function bounds() {
    const q = String(settings.quality || 'auto').toLowerCase();
    if (/alt|high/.test(q)) return [0, 3, touch ? 1 : 0];
    if (/m[eé]d/.test(q)) return [3, 5, 3];
    if (/baix|low|econ/.test(q)) return [5, 7, 5];
    return [touch ? 1 : 0, 7, touch ? 3 : 1];
  }
  function sizeAt(i) {
    const k = Math.min(1, Math.sqrt(LEVELS[Math.max(0, i)] * 1e6 / (W * H)));
    return [Math.max(2, Math.round(W * k / 2) * 2), Math.max(2, Math.round(H * k / 2) * 2)];
  }
  function apply() {
    const [w, h] = sizeAt(level), samples = Math.min(level >= 6 ? 2 : 4, maxSamples);
    if (world.samples !== samples) { world.samples = samples; world.dispose(); }
    world.setSize(w, h); blur.setSize(w >> 1, h >> 1);
    const [a, b] = sizeAt(level - 2); rigT.setSize(a, b);
    mBlur.uniforms.uPx.value.set(w, h);
    down.setSize(Math.max(16, w >> 2), Math.max(16, h >> 2)); glow.setSize(down.width, down.height); mDown.uniforms.uTx.value.set(2 / w, 2 / h);
    aoT.setSize(w >> 1, h >> 1); mFinal.uniforms.uAOpx.value.set(1 / (w >> 1), 1 / (h >> 1));
    ao = level < 5; deep = level < 6; world.resolveDepthBuffer = deep;
    const def = (m, k, on) => { if (!!m.defines[k] !== on) { if (on) m.defines[k] = 1; else delete m.defines[k]; m.needsUpdate = true; } };
    def(mFinal, 'CA', level < 6); def(mFinal, 'AO', ao); def(mBlur, 'DEEP', deep);
  }
  function setLevel(l) { const [a, b] = bounds(); l = Math.max(a, Math.min(b, l)); if (l === level) return false; level = l; apply(); return true; }
  function adapt(dt) {
    if (settings.quality !== quality) { quality = settings.quality; ceiling = 0; trial = false; const st = bounds()[2]; if (st !== level) { level = st; apply(); } hold = 1.5; }
    if (dt <= 0) return;
    if (hold > 0) { hold -= dt; avg = 0; n = 0; return; }
    avg += dt; n++;
    if (n < 45) return;
    const m = avg / n; avg = 0; n = 0;
    if (trial) {
      trial = false;
      // baixar não ajudou (limite é CPU ou tela travada em 30): devolve a nitidez e espera
      if (m > before * 0.95 && m > 1 / 52) { setLevel(level - 1); hold = 20; return; }
    }
    if (m > 1 / 51) { before = m; calm = 0; const l = level; if (setLevel(level + 1)) { trial = true; ceiling = l + 1; hold = 0.4; } }
    else if (m < 1 / 57) { if (++calm > 14 && level > ceiling) { calm = 0; setLevel(level - 1); hold = 0.4; } }
    else calm = 0;
  }

  function setSize() {
    renderer.getDrawingBufferSize(mFinal.uniforms.uOut.value);
    W = mFinal.uniforms.uOut.value.x; H = mFinal.uniforms.uOut.value.y;
    apply();
  }

  const q = new THREE.Quaternion(), clear = new THREE.Color(), T = new THREE.Vector3();
  const none = { menu: 0, vel: new THREE.Vector3(), omega: new THREE.Vector3(), tumble: 0, cut: false, inside: 0, air: 0, height: 0 };
  let time = 0, first = true, k = 0;

  function render(dt, state) {
    time = (time + dt) % 1000; adapt(dt);
    const fx = camera.userData.fx || none, menu = fx.menu;
    if ((scanT -= dt) <= 0) { scanT = 2; patchScreens(); }

    // estado do renderer que não é nosso
    const near = camera.near, far = camera.far, mask = camera.layers.mask, bg = scene.background, alpha = renderer.getClearAlpha();
    const auto = renderer.shadowMap.autoUpdate, mwa = scene.matrixWorldAutoUpdate, tm = renderer.toneMapping;
    renderer.getClearColor(clear); renderer.toneMapping = THREE.NoToneMapping;

    // 1. mundo — near maior dá precisão de profundidade para a cidade lá embaixo
    camera.layers.set(0); camera.near = 0.12; const wf = camera.far; camera.updateProjectionMatrix();
    renderer.setRenderTarget(world); renderer.render(scene, camera);

    // 2. borrão
    const u = mBlur.uniforms, th = Math.tan(camera.fov * RAD / 2);
    q.copy(camera.quaternion).invert();
    const shutter = 1 / 110;
    u.uTan.value.set(th * camera.aspect, th);
    T.copy(fx.vel).applyQuaternion(q); u.uT.value.copy(T).multiplyScalar(shutter * (1 - menu));
    u.uW.value.copy(fx.omega).multiplyScalar(shutter * 0.75 * (1 - menu));
    u.uUp.value.set(0, 1, 0).applyQuaternion(q);
    u.uEye.value = 1.5 + fx.height;
    u.uRad.value = THREE.MathUtils.lerp(3.6 + fx.height * 0.8, 1.7, fx.inside);
    u.uOpen.value = 0.75 * (1 - fx.inside);
    u.uMax.value = (0.11 + 0.12 * fx.tumble) * Math.min(1, 0.85 / camera.aspect + 0.15);
    u.uDefocus.value = 0.011 * menu + 0.003 * fx.tumble;
    u.uSeed.value = Math.floor(time * 60) % 64 * 5.588;
    u.uNF.value.set(0.12, wf);
    pass(mBlur, blur);
    if (ao) { mAO.uniforms.uNF.value.set(0.12, wf); mAO.uniforms.uTan.value.copy(u.uTan.value); pass(mAO, aoT); }
    // pirâmide de luz
    pass(mDown, down); pass(mUp, glow);

    // 3. exposição
    pass(mMeter, meter);
    mAdapt.uniforms.tPrev.value = expA.texture; mAdapt.uniforms.uDt.value = dt; mAdapt.uniforms.uCut.value = first || fx.cut ? 1 : 0;
    pass(mAdapt, expB); [expA, expB] = [expB, expA]; uExp.value = expA.texture;
    first = false; fx.cut = false;

    // 4. piloto e bike, sem borrão, sobre transparente
    camera.layers.set(1); camera.near = 0.03; camera.far = 40; camera.updateProjectionMatrix();
    scene.background = null; scene.matrixWorldAutoUpdate = false; renderer.shadowMap.autoUpdate = false;
    renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rigT); renderer.render(scene, camera);
    scene.background = bg; scene.matrixWorldAutoUpdate = mwa; renderer.shadowMap.autoUpdate = auto;
    renderer.setClearColor(clear, alpha);
    camera.layers.mask = mask; camera.near = near; camera.far = far; camera.updateProjectionMatrix();

    // 5. lente e filme
    k = (camera.aspect > 1.1 ? 0.2 : 0.13) * (1 - 0.85 * menu);
    const f = mFinal.uniforms;
    f.uK.value = k; f.uAsp.value = camera.aspect; f.uTime.value = time; f.tExp.value = expA.texture;
    f.uGrain.value = (0.012 + 0.012 * fx.inside) * (1 - 0.5 * menu); f.uVig.value = 0.2;
    pass(mFinal, null);
    renderer.toneMapping = tm;
  }

  // ponto da tela -> ndc na imagem sem lente (mesma conta do shader)
  function undistort(p) {
    const a2 = camera.aspect * camera.aspect, r2 = (p.x * p.x * a2 + p.y * p.y) / (a2 + 1), m = (1 + k * r2) / (1 + k);
    p.x *= m; p.y *= m; return p;
  }
  // só para testes: {ev, alvo, luminância medida, nível, tamanho}
  function probe() { const b = new Uint16Array(4); renderer.readRenderTargetPixels(expA, 0, 0, 1, 1, b); const h = THREE.DataUtils.fromHalfFloat; return { ev: h(b[0]), goal: h(b[1]), L: h(b[2]), level, size: [world.width, world.height], rig: [rigT.width, rigT.height], hdr }; }

  return { setSize, render, undistort, probe };
}
