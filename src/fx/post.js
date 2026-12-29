// Pipeline de imagem: mundo (HDR) -> borrão de movimento em meia resolução -> fotômetro/exposição (GPU, sem leitura) ->
// piloto nítido em alvo próprio -> composição com lente, curva, vinheta e grão.
import * as THREE from 'three';

const RAD = Math.PI / 180;
const VS = `precision highp float; in vec3 position; out vec2 vUv; void main(){ vUv = position.xy*.5+.5; gl_Position = vec4(position.xy,0.,1.); }`;
const HEAD = `precision highp float; precision highp sampler2D; in vec2 vUv; out vec4 o;`;
const CURVE = `
vec3 filmic(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }`;

const FS_BLUR = HEAD + `
uniform sampler2D tWorld; uniform vec2 uTan, uPx; uniform vec3 uT, uW, uUp; uniform float uEye, uRad, uOpen, uMax, uDefocus, uSeed;
#define N 8
vec3 S(vec2 u){ return min(texture(tWorld, clamp(u, vec2(.002), vec2(.998))).rgb, vec3(48.)); }
void main(){
  vec2 p = (vUv*2.-1.)*uTan;
  // fluxo óptico da translação (uT = deslocamento durante o obturador) com profundidade estimada: chão + túnel
  vec2 m = -(uT.xy + p*uT.z);
  float ground = max(0., -(dot(p,uUp.xy)-uUp.z))/uEye;
  float above = smoothstep(-.05,.25, dot(p,uUp.xy)-uUp.z);
  float tun = min(length(m)/max(length(uT),1e-4),1.6)/uRad*(1.-above*uOpen);
  vec2 f = m*max(ground,tun);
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
  float goal=clamp(-1.02-.5*max(L+2.5,0.)-.78*clamp(L+2.5,-1.5,0.)-.92*min(L+4.,0.), -3., 3.);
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
uniform sampler2D tWorld, tBlur, tRig, tExp; uniform float uK, uAsp, uTime, uGrain, uVig, uSharp, uRigGain; uniform vec2 uOut;
float h12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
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
  w=min(w,vec3(48.));
  vec3 hi=w-b.rgb; w+=clamp(hi*uSharp*(1.-b.a),-.25*w-.02,.25*w+.02); // nitidez de câmera, só onde não há borrão
  w=mix(w,b.rgb,b.a);
  vec4 g=texture(tRig,u);
  vec3 c=max(w*(1.-clamp(g.a,0.,1.))+g.rgb*uRigGain,0.);
  float e=exp2(texelFetch(tExp,ivec2(0),0).r);
  c*=e*(1.-uVig*r2);
  c*=vec3(1.035,1.,.955);                                     // sol levemente quente
  c=min(filmic(c)*1.12,1.);                                 // céu estoura chapado, sem brilho vazando
  float l=dot(c,vec3(.2126,.7152,.0722));
  c=mix(vec3(l),c,mix(.86,1.06,smoothstep(.02,.5,l)));         // cor contida, sobretudo na sombra
  c=mix(12.92*c, 1.055*pow(max(c,1e-5),vec3(1./2.4))-.055, step(.0031308,c));
  c=mix(c,c*c*(3.-2.*c),.36);                                 // contraste de câmera de ação
  float gr=h12(gl_FragCoord.xy+fract(uTime*7.13)*vec2(517.,911.))+h12(gl_FragCoord.yx+fract(uTime*3.71)*vec2(313.,677.))-1.;
  c+=gr*uGrain*(1.7-1.2*l)*(1.-.8*smoothstep(.85,1.,l));
  o=vec4(c,1.);
}`;

// degraus de resolução interna, em milhões de pixels
const LEVELS = [2.2, 1.5, 1.2, 0.95, 0.75, 0.6, 0.47, 0.36];

export function createPost({ THREE: _T, renderer, scene, camera, settings = {} }) {
  const gl = renderer.getContext();
  const hdr = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
  const type = hdr ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const maxSamples = renderer.capabilities.maxSamples || 0;
  const touch = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  const opt = { type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, stencilBuffer: false };
  const mk = (w, h, o) => new THREE.WebGLRenderTarget(w, h, { ...opt, ...o });
  const world = mk(4, 4, { depthBuffer: true, samples: Math.min(4, maxSamples), resolveDepthBuffer: false });
  const rigT = mk(4, 4, { depthBuffer: true, samples: Math.min(4, maxSamples), resolveDepthBuffer: false });
  const blur = mk(4, 4, { depthBuffer: false });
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
  const mBlur = mat(FS_BLUR, { tWorld: world.texture, uTan: v2(), uPx: v2(), uT: v3(), uW: v3(), uUp: v3(), uEye: 1.5, uRad: 4, uOpen: 0.7, uMax: 0.11, uDefocus: 0, uSeed: 0 });
  const mMeter = mat(FS_METER, { tWorld: world.texture });
  const mAdapt = mat(FS_ADAPT, { tMeter: meter.texture, tPrev: null, uDt: 0, uCut: 1, uFixed: hdr ? 0 : 1 });
  const mFinal = mat(FS_FINAL, { tWorld: world.texture, tBlur: blur.texture, tRig: rigT.texture, tExp: null, uK: 0, uAsp: 1, uTime: 0, uGrain: 0.018, uVig: 0.2, uSharp: 0.45, uRigGain: 1, uOut: v2() }, { CA: 1 });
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
            { vec3 y=clamp(gl_FragColor.rgb,0.,1.)*.93; vec3 A=2.51-2.43*y, B=.03-.59*y;
              gl_FragColor.rgb=(-B+sqrt(max(B*B+.56*A*y,0.)))/(2.*A)*exp2(-texelFetch(tScreenExp,ivec2(0),0).r); }\n}`);
        };
        m.customProgramCacheKey = () => key + '|tela';
        m.needsUpdate = true;
      }
    });
  }

  // ---- resolução adaptativa
  let W = 1, H = 1, level = 0, avg = 1 / 60, n = 0, calm = 0, hold = 0, before = 0, trial = false, ceiling = 0, quality = null;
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
    const ca = level < 6; if (!!mFinal.defines.CA !== ca) { if (ca) mFinal.defines.CA = 1; else delete mFinal.defines.CA; mFinal.needsUpdate = true; }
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
    camera.layers.set(0); camera.near = 0.12; camera.updateProjectionMatrix();
    renderer.setRenderTarget(world); renderer.render(scene, camera);

    // 2. borrão
    const u = mBlur.uniforms, th = Math.tan(camera.fov * RAD / 2);
    q.copy(camera.quaternion).invert();
    const shutter = 1 / 85;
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
    pass(mBlur, blur);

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
