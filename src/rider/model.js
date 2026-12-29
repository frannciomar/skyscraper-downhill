// Carrega assets/models/rig.bin (malhas feitas em assets/models/_src/build.py) e cria os materiais.
const BASE = new URL('../../assets/models/', import.meta.url);
// começa a baixar assim que o módulo carrega, em paralelo com a montagem da fase
const binP = fetch(new URL('rig.bin', BASE)).then((r) => { if (!r.ok) throw new Error('rig.bin ' + r.status); return r.arrayBuffer(); });
binP.catch(() => {});

export const loadMeshes = (THREE) => binP.then((b) => parse(THREE, b));
export const loadBin = (THREE, url) => fetch(url).then((r) => { if (!r.ok) throw new Error(url + ' ' + r.status); return r.arrayBuffer(); }).then((b) => parse(THREE, b));

function parse(THREE, buf) {
  const dv = new DataView(buf), n = dv.getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))), o0 = 4 + n, out = {};
  for (const [k, h] of Object.entries(head)) {
    if (!h.n) { out[k] = h; continue; }        // informações soltas
    const g = new THREE.BufferGeometry(), q = new Uint16Array(buf, o0 + h.p, h.n * 4), p = new Float32Array(h.n * 3);
    for (let i = 0; i < h.n; i++) for (let a = 0; a < 3; a++) p[i * 3 + a] = h.min[a] + (q[i * 4 + a] / 65535) * h.size[a];
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, o0 + h.nm, h.n * 4), 4, true));
    if ('uv' in h) g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(buf, o0 + h.uv, h.n * 2), 2, true));
    if ('c' in h) {
      g.setAttribute('aC', new THREE.BufferAttribute(new Uint8Array(buf, o0 + h.c, h.n * 4), 4, true));
      g.setAttribute('aM', new THREE.BufferAttribute(new Uint8Array(buf, o0 + h.m, h.n * 4), 4, true));
    }
    if ('l' in h) g.setAttribute('aL', new THREE.BufferAttribute(new Uint8Array(buf, o0 + h.l, h.n * 4), 4, true));
    if ('w' in h) {
      const ix = new Uint8Array(h.n * 4); for (let i = 0; i < ix.length; i++) ix[i] = i & 3;
      g.setAttribute('skinIndex', new THREE.BufferAttribute('wi' in h ? new Uint8Array(buf, o0 + h.wi, h.n * 4) : ix, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(buf, o0 + h.w, h.n * 4), 4, true));
    }
    g.setIndex(new THREE.BufferAttribute(h.b === 2 ? new Uint16Array(buf, o0 + h.ix, h.i) : new Uint32Array(buf, o0 + h.ix, h.i), 1));
    g.computeBoundingSphere(); out[k] = g;
  }
  return out;
}

// Espelha em X (lado esquerdo): posições, normais e ordem dos triângulos. O resto é compartilhado.
export function mirrored(THREE, g) {
  const m = new THREE.BufferGeometry();
  for (const k in g.attributes) m.setAttribute(k, g.attributes[k]);
  const p = g.attributes.position.array.slice(), n = g.attributes.normal, na = n.array.slice(), ix = g.index.array.slice();
  for (let i = 0; i < p.length; i += 3) p[i] = -p[i];
  for (let i = 0; i < na.length; i += n.itemSize) na[i] = -na[i];
  for (let i = 0; i < ix.length; i += 3) { const t = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = t; }
  m.setAttribute('position', new THREE.BufferAttribute(p, 3)); m.setAttribute('normal', new THREE.BufferAttribute(na, n.itemSize, n.normalized));
  m.setIndex(new THREE.BufferAttribute(ix, 1)); m.computeBoundingSphere(); return m;
}

// Sujeira (R) e riscos finos (G), repetível.
function grime(THREE) {
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N;
  const x = c.getContext('2d'), im = x.createImageData(N, N);
  const lat = (s) => { const g = new Float32Array(s * s).map(() => Math.random()); return (u, v) => { u *= s; v *= s; const i = u | 0, j = v | 0; let f = u - i, h = v - j; f = f * f * (3 - 2 * f); h = h * h * (3 - 2 * h); const a = (p, q) => g[(q % s) * s + (p % s)]; return (a(i, j) * (1 - f) + a(i + 1, j) * f) * (1 - h) + (a(i, j + 1) * (1 - f) + a(i + 1, j + 1) * f) * h; }; };
  const o = [lat(5), lat(11), lat(23), lat(51), lat(110)];
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    let v = 0, a = 0.42; for (const f of o) { v += f(i / N, j / N) * a; a *= 0.62; }
    const k = (j * N + i) * 4; im.data[k] = Math.max(0, Math.min(255, (v - 0.12) * 260)); im.data[k + 1] = 0; im.data[k + 2] = Math.random() * 255; im.data[k + 3] = 255;
  }
  x.putImageData(im, 0, 0); x.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * 6.28, l = 6 + Math.random() ** 3 * 90, u = Math.random() * N, v = Math.random() * N;
    x.strokeStyle = `rgba(0,255,0,${0.15 + Math.random() * 0.6})`; x.lineWidth = 0.5 + Math.random() * 0.5;
    for (const [dx, dy] of [[0, 0], [N, 0], [0, N], [-N, 0], [0, -N]]) { x.beginPath(); x.moveTo(u + dx, v + dy); x.lineTo(u + dx + Math.cos(a) * l, v + dy + Math.sin(a) * l); x.stroke(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t;
}

// Reflexos: um céu claro de deserto, horizonte quente, sol e chão de concreto, só para a bike.
function environment(THREE, renderer, sunDir) {
  const sc = new THREE.Scene();
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, uniforms: { s: { value: sunDir } },
    vertexShader: 'varying vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 d; uniform vec3 s; void main(){ vec3 n=normalize(d); float y=n.y;
      vec3 sky=mix(vec3(1.05,1.02,.95),vec3(.30,.47,.78),smoothstep(0.,.75,y)); vec3 gr=mix(vec3(.44,.40,.35),vec3(.16,.15,.14),smoothstep(0.,-.6,y));
      vec3 c=mix(gr,sky,smoothstep(-.03,.03,y));
      float a=atan(n.x,n.z); c*=1.-.45*smoothstep(.2,.9,sin(a*3.)*sin(a*7.+1.))*smoothstep(.5,.1,abs(y-.12));   // prédios em volta
      float k=max(dot(n,s),0.); c+=vec3(1.,.86,.66)*(pow(k,24.)*.9+smoothstep(.985,.995,k)*22.); gl_FragColor=vec4(c,1.); }` })));
  const pm = new THREE.PMREMGenerator(renderer), t = pm.fromScene(sc, 0.01).texture; pm.dispose(); return t;
}

// Dentro do helicóptero: a luz vem das portas (cubo assado) e o sol só entra pelo vão, cortado pelas pás.
const CABV = ['uniform mat4 uCabInv; varying vec3 vCw;\n', '#include <project_vertex>\n vCw=(uCabInv*modelMatrix*vec4(transformed,1.)).xyz;'];
const CABF = `
    if(uCab>0.){ vec3 nL=normalize(mat3(uCabInv)*inverseTransformDirection(normal,viewMatrix)), rL=normalize(mat3(uCabInv)*inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix)), n2=nL*nL;
      vec3 E=(nL.x>0.?uCube[0]:uCube[1])*n2.x+(nL.y>0.?uCube[2]:uCube[3])*n2.y+(nL.z>0.?uCube[4]:uCube[5])*n2.z; E*=1.+.55*smoothstep(-.4,-1.9,vCw.z);
      float S=portal(vCw); vec3 dc=diffuseColor.rgb*(1.-metalnessFactor)*.31831, sun=vec3(5.,4.55,3.85)*S*mix(.45,1.,smoothstep(.15,.75,rAO));
      float sp=pow(max(dot(rL,uSunL),0.),mix(180.,14.,roughnessFactor))*mix(1.2,.10,roughnessFactor);
      reflectedLight.indirectDiffuse=mix(reflectedLight.indirectDiffuse,dc*E*rAO,uCab); reflectedLight.directDiffuse=mix(reflectedLight.directDiffuse,dc*sun*max(dot(nL,uSunL),0.),uCab);
      reflectedLight.indirectSpecular*=mix(1.,mix(.06,.75,smoothstep(.35,.85,abs(rL.z))*smoothstep(-.75,-.1,rL.y)),uCab); reflectedLight.directSpecular=mix(reflectedLight.directSpecular,sun*sp*mix(vec3(.04),diffuseColor.rgb,metalnessFactor),uCab); }`;

export function createMaterials({ THREE, renderer, sunDir, cab, SUNLIGHT }) {
  const useCab = (sh) => { if (!cab) return; Object.assign(sh.uniforms, cab); sh.vertexShader = CABV[0] + sh.vertexShader.replace('#include <project_vertex>', CABV[1]); sh.fragmentShader = `varying vec3 vCw; uniform float uCab; uniform mat4 uCabInv; uniform vec3 uCube[6];\n${SUNLIGHT}\n` + sh.fragmentShader; }, CF = cab ? CABF : '';
  const env = environment(THREE, renderer, sunDir), uAccent = { value: new THREE.Color(1, 0.3, 0.05) }, uAccent2 = { value: new THREE.Color(1, 1, 1) };
  const uWind = { value: new THREE.Vector2() }, uShade = { value: 1 }, uGrime = { value: grime(THREE) }, L = new THREE.TextureLoader(), list = [];
  const tex = (f) => { const t = L.load(new URL(f, BASE).href); t.anisotropy = 4; return t; };
  const AOFRAG = `
    reflectedLight.directDiffuse *= uShade; reflectedLight.directSpecular *= uShade;
    reflectedLight.indirectDiffuse *= rAO; reflectedLight.indirectSpecular *= rAO*rAO;
    reflectedLight.directDiffuse *= mix(.45,1.,smoothstep(.15,.75,rAO)); reflectedLight.directSpecular *= smoothstep(.1,.7,rAO);`;

  function bike(opt = {}) {
    const m = new THREE.MeshStandardMaterial({ envMap: env, metalness: 1, roughness: 1, ...opt });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uShade = uShade; sh.uniforms.uAccent = uAccent; sh.uniforms.uGrime = uGrime;
      sh.vertexShader = 'attribute vec4 aC, aM; varying vec4 vC, vM; varying vec3 vO, vON;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vC=aC; vM=aM; vO=position; vON=normal;');
      sh.fragmentShader = 'varying vec4 vC, vM; varying vec3 vO, vON; uniform vec3 uAccent; uniform float uShade; uniform sampler2D uGrime; float rAO;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `
          vec3 cB=vC.rgb*vC.rgb*1.2; float ac=smoothstep(.4,.6,vM.b); cB=mix(cB,uAccent*1.05,ac); rAO=vC.a;
          vec3 aN=abs(vON); vec2 gU = aN.y>aN.x&&aN.y>aN.z ? vO.xz : (aN.x>aN.z ? vO.zy : vO.xy);
          vec3 g1=texture2D(uGrime,gU*4.3).rgb, g2=texture2D(uGrime,gU*17.+.37).rgb;
          float dust=smoothstep(.42,.78,g1.r*.65+g2.r*.35)*(.45+.55*max(vON.y,0.)) + .35*(1.-smoothstep(.25,.8,rAO))*g2.r;
          float scr=g1.g*.8+g2.g*.35; float met=vM.r;
          cB=mix(cB,cB*1.5+vec3(.06),scr*.5*step(.15,met)); cB=mix(cB,vec3(.30,.265,.22),dust*.16);
          diffuseColor.rgb=cB;`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=clamp(vM.g+(g2.r-.5)*.22+dust*.22-scr*.1,.08,1.);')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=met*(1.-dust*.4);')
        .replace('#include <aomap_fragment>', AOFRAG + CF);
      useCab(sh);
    };
    m.customProgramCacheKey = () => 'sed-bike'; list.push(m); return m;
  }
  function cloth(name, opt = {}) {
    const m = new THREE.MeshStandardMaterial({ envMap: env, metalness: 0, roughness: 1, map: tex(name + '_c.jpg'), normalMap: tex(name + '_n.jpg'), roughnessMap: tex(name + '_m.jpg'), ...opt });
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uAccent = uAccent; sh.uniforms.uShade = uShade;
      if (name === 'cloth') { // tecido batendo no vento: onda curta que corre para trás, com a normal junto
        sh.uniforms.uWind = uWind;
        sh.vertexShader = `uniform vec2 uWind; vec4 flap(vec3 p){ float a=p.z*58.+p.x*31.-uWind.y*47., b=p.z*23.-p.y*44.-uWind.y*29.; float g=.55+.45*sin(p.y*9.+p.x*7.-uWind.y*6.1);
          return vec4((vec3(31.,0.,58.)*cos(a)*.55+vec3(0.,-44.,23.)*cos(b)*.45)*g,(sin(a)*.55+sin(b)*.45)*g)*uWind.x; }\n` + sh.vertexShader
          .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vec4 fl=flap(position); objectNormal=normalize(objectNormal-(fl.xyz-objectNormal*dot(fl.xyz,objectNormal)));')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed+=normal*fl.w;');
      }
      sh.fragmentShader = 'uniform vec3 uAccent; uniform float uShade; float rAO; vec3 rM;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `
          vec3 cB=texture2D(map,vMapUv).rgb; cB*=cB*1.2; rM=texture2D(roughnessMap,vRoughnessMapUv).rgb; rAO=rM.r;
          float lum=clamp(dot(cB,vec3(.333))/.86,0.,1.2); cB=mix(cB,uAccent*lum,smoothstep(.06,.4,rM.b)); diffuseColor.rgb=cB;`)
        // penugem do tecido: brilho suave nas bordas
        .replace('#include <aomap_fragment>', AOFRAG + `
          float fz=pow(1.-saturate(dot(normal,normalize(vViewPosition))),3.)*step(.65,rM.g); reflectedLight.indirectDiffuse*=1.+fz*1.6;` + CF);
      useCab(sh);
    };
    m.customProgramCacheKey = () => 'sed-pano' + (name === 'cloth'); list.push(m); return m;
  }
  return { bike, cloth, setWind(k, t) { uWind.value.set(k * .0024, t % 1000); }, setAccent(a) { uAccent.value.set(a); }, setEnv(k, shade) { uShade.value = shade; for (const m of list) m.envMapIntensity = k; } };
}
