// Longe: céu panorâmico, cidade com relevo e sombra, corpos dos prédios até o chão, carros e rotor.
// Tudo aqui divide o mesmo ar (AIR): bruma por altura integrada no caminho da vista, azulada longe do sol e dourada perto dele.
import * as THREE from 'three';
import { canvas, wrap, rng, sm, facadeTexture, fbm, bake as px } from './tex.js';
import { patch } from './materials.js';
import { CITY } from './city-data.js';

export const HAZE = new THREE.Color(1.12, 1.16, 1.2);
const TILE = 1250;                                   // metros por repetição da foto aérea
const v3 = (a) => new THREE.Vector3(...a);

const AIR = `
  uniform vec3 uSun;
  vec3 hazeCol( vec3 v ){ float s = max( dot( v, uSun ), 0. ), a = max( dot( normalize( v.xz + 1e-4 ), normalize( uSun.xz ) ), 0. ); return mix( vec3( 1.02, 1.12, 1.26 ), vec3( 1.5, 1.4, 1.24 ), .55 * a * a + .45 * pow( s, 6. ) ); }
  // espessura do ar entre a câmera (altura y0) e um ponto (altura y1) a d metros: camada de poeira de ~170 m sobre um fundo ralo
  float airDepth( float y0, float y1, float d ){ const float H = 170.; float dy = y1 - y0; float k = abs( dy ) < 1. ? exp( - y0 / H ) : H * ( exp( - y0 / H ) - exp( - y1 / H ) ) / dy; return d * ( .00005 + .00055 * k ); }
  vec3 air( vec3 c, vec3 w, vec3 cam ){ vec3 r = w - cam; float d = length( r ); vec3 t = exp( - airDepth( cam.y, max( w.y, 0. ), d ) * vec3( .86, 1., 1.2 ) ); return mix( hazeCol( r / d ), c, t ); }`;
const SKYFN = `
  uniform sampler2D tSky, tMac; uniform float uRot;
  vec3 skyCol( vec3 v, float cy ){
    float u = fract( atan( v.z, v.x ) / 6.2831853 - uRot );
    vec3 c = textureLod( tSky, vec2( u, asin( clamp( v.y, -1., 1. ) ) / 3.14159265 + .5 ), 0. ).rgb; c = mix( vec3( dot( c, vec3( .3, .59, .11 ) ) ), c, .85 ) * 1.5;
    float e = max( v.y, 0. ); vec3 hz = hazeCol( v );
    // acima de ~8 graus, gradiente liso (a foto tem compressão visível) com cirros finos
    vec3 grad = mix( mix( hz, vec3( 1.02, 1.2, 1.42 ), smoothstep( 0., .16, e ) ), vec3( .2, .42, .92 ), pow( smoothstep( .02, .9, e ), .62 ) );
    vec2 q = v.xz / ( e + .16 ); vec2 wv = textureLod( tMac, q * .021 + .11, 0. ).rg; float ci = textureLod( tMac, vec2( q.x * .9 + q.y * .5, q.y * .9 - q.x * .5 ) * vec2( .035, .16 ) + wv * .16, 0. ).r * .6 + textureLod( tMac, q * vec2( .11, .33 ) + wv * .3, 0. ).g * .4;
    grad = mix( grad, vec3( 1.42, 1.44, 1.48 ), smoothstep( .5, .95, ci * ( .55 + .75 * wv.x ) ) * .62 * smoothstep( .05, .22, e ) );
    // a foto já traz a bruma dela: perto do horizonte só é igualada em brilho ao nosso ar, para a silhueta da cidade ficar
    vec3 r0 = textureLod( tSky, vec2( u, .568 ), 0. ).rgb * 1.5; float g0 = dot( hz, vec3( .33 ) ) / dot( r0, vec3( .33 ) );
    vec3 m = mix( vec3( dot( c, vec3( .33 ) ) ), c, .5 ) * g0 / hz; m = hz * min( pow( m, vec3( 1.35 ) ), vec3( 1.02 ) );
    c = mix( c, m, smoothstep( -.2, -.04, v.y ) ); c = mix( c, grad, smoothstep( .0, .06, v.y ) * smoothstep( .8, 1., dot( m / hz, vec3( .333 ) ) ) ); c = mix( c, grad, smoothstep( .05, .1, v.y ) );
    if ( v.y < -.0005 ) c = mix( c, hz, 1. - exp( - airDepth( cy, 0., min( cy / - v.y, 9000. ) ) * .3 ) ); else c = mix( c, hz, .24 * exp( - v.y * 26. ) );
    float s = max( dot( v, uSun ), 0. ); return c + smoothstep( -.02, .02, v.y ) * vec3( 1., .92, .78 ) * ( pow( s, 10. ) * .22 + pow( s, 90. ) * .7 + pow( s, 700. ) * 3. );
  }`;
const SKYU = {};                                     // uniformes do céu, divididos com o vidro das fachadas

export function makeSky(T, sunDir) {
  let tex = SKYU.tex, rot = 0;
  if (T.files.sky) {
    if (!tex) {
      const c = canvas(2048, 1024), g = c.getContext('2d'); g.drawImage(T.files.sky, 0, 0, 2048, 1024);
      { const im = g.getImageData(730, 460, 56, 84), D = im.data, r = rng(6); for (let y = 0; y < 84; y++) for (let x = 0; x < 56; x++) { const k = sm(8, 16, x) * (1 - sm(40, 48, x)) * (1 - sm(66, 82, y)); if (!k) continue; const a = (y * 56 + 4) * 4, b = (y * 56 + 52) * 4, i = (y * 56 + x) * 4, t = x / 56, n = (r() - .5) * 2; for (let c = 0; c < 3; c++) D[i + c] += (D[a + c] * (1 - t) + D[b + c] * t + n - D[i + c]) * k; } g.putImageData(im, 730, 460); } // a torre pronta ainda não existe: é ela que está em obra
      tex = wrap(c, { aniso: 4 }); tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.wrapT = THREE.ClampToEdgeWrapping;
    }
    rot = Math.atan2(sunDir[2], sunDir[0]) / (Math.PI * 2) - 0.47; // o clarão da foto fica no azimute do sol
  } else if (!tex) {
    const n = fbm(512, 256, 5, 4, 6, 5); tex = wrap(px(512, 256, (i, x, y, o) => { const e = (128 - y) / 128, k = Math.pow(1 - Math.max(0, e), 3), w = Math.max(0, n[i] - .55) * 160 * (1 - k); if (e > 0) { o[0] = 96 + 110 * k + w; o[1] = 138 + 74 * k + w; o[2] = 186 + 30 * k + w; } else { o[0] = 196 + e * 40; o[1] = 184 + e * 45; o[2] = 168 + e * 50; } }));
  }
  SKYU.tex = tex;
  const m = new THREE.ShaderMaterial({
    uniforms: { tSky: { value: tex }, tMac: { value: T.macro }, uRot: { value: rot }, uSun: { value: v3(sunDir) } }, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1. ); gl_Position = p.xyww; }',
    fragmentShader: AIR + SKYFN + `varying vec3 d;
      void main(){ vec3 v = normalize( d ); vec3 c = skyCol( v, max( cameraPosition.y, 120. ) );
        c += smoothstep( .99965, .99985, max( dot( v, uSun ), 0. ) ) * vec3( 1., .93, .8 ) * 60.;
        c *= 1. + ( fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ) - .5 ) * .012;
        gl_FragColor = vec4( c, 1. ); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), m); mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.name = 'ceu';
  return mesh;
}

// Fachadas: função única para prédios da foto, torres de vidro e a pele do prédio da prova. m = metros na face, k: 0 = alvenaria, 1 = vidro.
const FACE = `
  float h1( vec2 p ){ return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
  float band( float x, float a, float b, float w ){ return smoothstep( a - w, a + w, x ) - smoothstep( b - w, b + w, x ); }
  vec3 face( vec2 m, vec3 n, vec3 base, float k, float seed, float sh, vec3 w ){
    vec3 V = normalize( cameraPosition - w ); vec2 cell = k > .5 ? vec2( 1.5, 4. ) : vec2( 2.6 + floor( seed * 5. ) * .5, 3.4 );
    vec2 q = m / cell, id = floor( q ), f = q - id, fw = fwidth( q ); float far = smoothstep( .35, 1.1, max( fw.x, fw.y ) );
    float r = h1( id + seed * 17. ), rf = h1( vec2( floor( id.x / 6. ), id.y ) + seed );
    vec3 sun = vec3( 5., 4.55, 3.85 ) * .318 * max( dot( n, uSun ), 0. ) * sh, amb = vec3( .34, .38, .43 ) * ( .7 + .3 * n.y ) + vec3( .1, .085, .065 ) * exp( - w.y / 60. );
    vec3 N = n; if ( k > .5 ) N = normalize( n + ( vec3( r, h1( id + 3.7 ), h1( id + 9.1 ) ) - .5 ) * .022 * ( 1. - far ) );
    vec3 R = reflect( - V, N ); float fr = pow( 1. - max( dot( N, V ), 0. ), 5. );
    float wx = k > .5 ? band( f.x, .035, .965, fw.x ) : band( f.x, .2, .8, fw.x ), wy = k > .5 ? band( f.y, .2, .985, fw.y ) : band( f.y, .3, .82, fw.y );
    float win = mix( wx * wy, k > .5 ? .74 : .3, far );
    vec3 room = mix( vec3( .012, .016, .02 ), vec3( .2, .19, .17 ) * ( amb + sun * .25 ), step( k > .5 ? .78 : .7, r ) * .8 * ( 1. - far ) + far * .18 );   // sala escura; algumas com cortina
    vec3 sky = skyCol( normalize( vec3( R.x, max( R.y, -.35 ), R.z ) ), w.y + 30. );
    vec3 glass = room + sky * mix( k > .5 ? .2 : .1, 1., fr ) * ( k > .5 ? vec3( .78, .92, 1. ) : vec3( 1. ) );
    vec3 wall = base * ( k > .5 ? mix( .55, 1., step( f.y, .2 ) ) : 1. ) * ( .9 + .2 * rf );
    wall *= 1. - .3 * band( f.y, .82, .9, fw.y ) * wx * ( 1. - far );                                 // sombra da verga
    return mix( wall * ( sun + amb ), glass, win );
  }`;
const SHADOW = `
  uniform highp sampler2D tSh; uniform mat4 uShM; uniform float uShOn;
  float shade( vec3 w ){ if ( uShOn < .5 ) return 1.; vec3 p = ( uShM * vec4( w, 1. ) ).xyz; if ( abs( p.x - .5 ) > .495 || abs( p.y - .5 ) > .495 ) return 1.; float s = 0., j = fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) ) * 1.5708;
    for ( int i = 0; i < 4; i ++ ) { float a = float( i ) * 1.5708 + j; s += step( p.z - .00045, texture2D( tSh, p.xy + vec2( cos( a ), sin( a ) ) * .00055 ).r ); } return s * .25; }`;

export function makeCity(T, U, b, sunDir) {
  const group = new THREE.Group(), r = rng(41); group.name = 'cidade';
  let cx0 = 0, cz0 = 0; for (const q of b.buildings) { const [a0, b0, a1, b1] = q.rect; cx0 += q.f.x((a0 + a1) / 2, (b0 + b1) / 2) / b.buildings.length; cz0 += q.f.z((a0 + a1) / 2, (b0 + b1) / 2) / b.buildings.length; }
  if (!b.buildings.length) { cx0 = 150; cz0 = -70; }
  let tex, data = null; const S = 512;
  { const c = canvas(S), g = c.getContext('2d', { willReadFrequently: true }); if (T.files.city) g.drawImage(T.files.city, 0, 0, S, S); else { g.fillStyle = '#b9a27e'; g.fillRect(0, 0, S, S); g.fillStyle = '#55524e'; for (let i = 0; i < 9; i++) { g.fillRect(i * 58, 0, 7, S); g.fillRect(0, i * 58, S, 7); } g.fillStyle = '#cfc3ab'; for (let i = 0; i < 1500; i++) g.fillRect(r() * S, r() * S, 4 + r() * 9, 4 + r() * 9); } data = g.getImageData(0, 0, S, S).data; }
  if (T.files.city) { const c = canvas(1024); c.getContext('2d').drawImage(T.files.city, 0, 0, 1024, 1024); tex = wrap(c, { aniso: 8 }); } else tex = T.dirt.map;
  if (!SKYU.tex) makeSky(T, sunDir);
  const A = { map: { value: tex }, tMac: { value: T.macro }, tSky: { value: SKYU.tex }, uRot: { value: T.files.sky ? Math.atan2(sunDir[2], sunDir[0]) / (Math.PI * 2) - 0.47 : 0 }, uSun: { value: v3(sunDir) }, tSh: { value: null }, uShM: { value: new THREE.Matrix4() }, uShOn: { value: 0 }, uC: { value: new THREE.Vector2(cx0, cz0) }, uConc: { value: T.floor.map } };
  const PHOTO = `uniform sampler2D map; uniform vec2 uC;
    vec2 uvA( vec2 w ){ return vec2( w.x, - w.y ) / ${TILE.toFixed(1)}; } vec2 uvB( vec2 u ){ return vec2( - u.y, u.x ) * .83 + .37; }
    vec3 tone( vec3 c ){ return mix( vec3( dot( c, vec3( .3, .59, .11 ) ) ), c, .92 ) * 1.55; }`;
  // chão: foto aérea perto (duas leituras costuradas), sombra dos prédios, dissolvendo na foto panorâmica ao longe
  const gm = new THREE.ShaderMaterial({ uniforms: A, transparent: true, depthWrite: true, toneMapped: false,
    vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4( position, 1. ); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }',
    fragmentShader: AIR + `uniform sampler2D tMac;` + PHOTO + SHADOW + `varying vec3 w;
      void main(){ vec2 u = uvA( w.xz ); float h = distance( w.xz, uC ), z = distance( w, cameraPosition );
        float k = smoothstep( .47, .53, texture2D( tMac, u * .13 + .2 ).r ) * smoothstep( 640., 700., h );
        vec3 a = texture2D( map, u ).rgb, b = texture2D( map, uvB( u ) ).rgb, c = tone( mix( a, b, k ) );
        // de perto a foto (1,2 m por ponto) não basta: o próprio desenho dela, 9x menor, vira o miúdo do chão (telhas, entulho, copas, meio-fio)
        float nr = 1. - smoothstep( 120., 620., z ); if ( nr > 0. ) { vec2 ud = vec2( u.x * .8 - u.y * .6, u.x * .6 + u.y * .8 ); float d1 = dot( texture2D( map, ud * 9.3 ).rgb, vec3( .33 ) ), d2 = dot( texture2D( map, ud.yx * 41.7 ).rgb, vec3( .33 ) ); c *= mix( 1., clamp( .28 + d1 * 1.45 + ( d2 - .5 ) * .9 * ( 1. - smoothstep( 40., 200., z ) ), .35, 1.7 ), nr * .62 ); }
        float l = dot( c, vec3( .33 ) ), s = shade( w ); c *= mix( mix( vec3( .2, .255, .34 ), vec3( 1. ), .55 * ( 1. - smoothstep( .05, .2, l ) ) ), vec3( 1. ), s );
        gl_FragColor = vec4( air( c, w, cameraPosition ), 1. - smoothstep( 2300., 4300., h ) ); }` });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(4400, 48).rotateX(-Math.PI / 2), gm); ground.position.set(cx0, 0, cz0); ground.renderOrder = -5; ground.name = 'chao'; group.add(ground);

  // ---- caixas instanciadas: [x, z, giro, y0, largura, prof., y1, tipo] tipo: 0..1 = foto A, 2..3 = foto B, 4..5 = torre de vidro, 6..7 = torre de alvenaria
  const I = [], mac = T.macro.image.getContext('2d').getImageData(0, 0, 256, 256).data, fr = (x) => x - Math.floor(x);
  const macro = (x, z) => { const u = fr(x / TILE * .13 + .2), v = fr(-z / TILE * .13 + .2); return mac[(Math.min(255, (1 - v) * 256 | 0) * 256 + (u * 256 | 0)) * 4] / 255; };
  const prova = b.buildings.map((q) => [q.f, ...q.rect]), hit = (x, z, g) => prova.some(([f, a0, b0, a1, b1]) => { const u = f.a(x, z), v = f.b(x, z); return u > a0 - g && u < a1 + g && v > b0 - g && v < b1 + g; });
  const M = TILE / 1024, tiles = 3;
  if (T.files.city) for (let n = 0; n < CITY.length; n += 6) {
    const [X, Y, W, D, deg, H] = CITY.slice(n, n + 6), yaw = deg * Math.PI / 180;
    for (let i = -tiles; i <= tiles; i++) for (let j = -tiles; j <= tiles; j++) {
      const s = r() * .98, hv = .85 + r() * .3;
      { const x = (X / 1024 + i) * TILE, z = (Y / 1024 + j) * TILE, h = Math.hypot(x - cx0, z - cz0); if (h < 1750 && !(h > 670 && macro(x, z) > .5) && !hit(x, z, 14)) I.push(x, z, yaw, 0, W * M, D * M, H * hv, s); }
      { const x = (1 - Y / 1024 + i - .37) / .83 * TILE, z = (X / 1024 + j - .37) / .83 * TILE, h = Math.hypot(x - cx0, z - cz0); if (h > 670 && h < 2000 && macro(x, z) > .5) I.push(x, z, yaw + Math.PI / 2, 0, W * M / .83, D * M / .83, H * hv, 2 + s); }
    }
  }
  // torres nos terrenos vazios (areia) da foto, com recuos e coroamento
  const spots = [], lum = (x, z) => { const u = ((x / TILE) % 1 + 1) % 1, v = ((z / TILE) % 1 + 1) % 1, i = ((v * S | 0) * S + (u * S | 0)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  for (let i = 0; i < 9000 && spots.length < 130; i++) { const a = r() * 6.283, d = 170 + Math.sqrt(r()) * 1250, x = cx0 + Math.cos(a) * d, z = cz0 + Math.sin(a) * d; if (d > 640 && macro(x, z) > .47) continue; let ok = true; for (const [p, q] of [[0, 0], [15, 0], [-15, 0], [0, 15], [0, -15]]) { const c = lum(x + p, z + q); if (c[0] < 165 || c[0] - c[2] < 32) { ok = false; break; } } if (!ok || spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 66) || hit(x, z, 45)) continue; spots.push([x, z]); }
  for (const [x, z] of spots) {
    const h = 45 + r() * r() * 230, w = 21 + r() * 15, e = 21 + r() * 15, yaw = .72 + (r() > .5 ? 1.571 : 0), t = (r() < .62 ? 4 : 6) + r() * .98, C = Math.cos(yaw), s = Math.sin(yaw);
    I.push(x, z, yaw, 0, w * 1.7, e * 1.6, 9 + r() * 8, 6 + r() * .9);                                  // embasamento
    if (h > 95 && r() > .35) { const k = .55 + r() * .25, o = (r() - .5) * w * .2; I.push(x, z, yaw, 0, w, e, h * k, t); I.push(x + C * o, z + s * o, yaw, h * k, w * .74, e * .78, h, t); I.push(x + C * o, z + s * o, yaw, h, w * .3, e * .4, h + 5 + r() * 6, 6.2); }
    else { I.push(x, z, yaw, 0, w, e, h, t); I.push(x, z, yaw, h, w * .5, e * .45, h + 4, 6.2); if (r() > .5) I.push(x + C * w * .5, z + s * w * .5, yaw, 0, 3, e * .5, h + 3, 6.4); }
  }
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), ig = new THREE.InstancedBufferGeometry(); ig.index = box.index.clone(); { const ix = []; for (let i = 0; i < 36; i++) if (!(i >= 18 && i < 24)) ix.push(box.index.getX(i)); ig.setIndex(ix); } // sem a face de baixo
  ig.setAttribute('position', box.attributes.position); ig.setAttribute('normal', box.attributes.normal);
  { const ib = new THREE.InstancedInterleavedBuffer(new Float32Array(I), 8); ig.setAttribute('iA', new THREE.InterleavedBufferAttribute(ib, 4, 0)); ig.setAttribute('iB', new THREE.InterleavedBufferAttribute(ib, 4, 4)); ig.instanceCount = I.length / 8; }
  const PLACE = `attribute vec4 iA, iB; vec3 place(){ float C = cos( iA.z ), S = sin( iA.z ); vec2 l = position.xz * iB.xy; return vec3( iA.x + l.x * C - l.y * S, mix( iA.w, iB.z, position.y ), iA.y + l.x * S + l.y * C ); }`;
  const bm = new THREE.ShaderMaterial({ uniforms: A, toneMapped: false,
    vertexShader: PLACE + `varying vec3 w, vN; varying vec2 vM; varying vec4 vT; flat varying float vK;
      void main(){ w = place(); float C = cos( iA.z ), S = sin( iA.z ); vN = vec3( normal.x * C - normal.z * S, normal.y, normal.x * S + normal.z * C ); vec2 l = position.xz * iB.xy; vM = vec2( abs( normal.x ) > .5 ? l.y + iB.y * .5 : l.x + iB.x * .5, w.y ); vK = iB.w; vT = vec4( iA.xy, l ); gl_Position = projectionMatrix * viewMatrix * vec4( w, 1. ); }`.replace(/flat varying/g, 'flat out'),
    fragmentShader: AIR + SKYFN + PHOTO + SHADOW + FACE + `varying vec3 w, vN; varying vec2 vM; varying vec4 vT; flat in float vK;
      void main(){ vec3 n = normalize( vN ); float t = floor( vK * .5 ), seed = fract( vK ), sh = shade( w + n * 1.2 ); vec3 c;
        if ( n.y > .5 ) { if ( t < 1.5 ) { vec2 u = uvA( w.xz ); if ( t > .5 ) u = uvB( u ); c = tone( texture2D( map, u ).rgb ); } else c = vec3( .5, .47, .43 ) * ( .7 + .6 * texture2D( tMac, w.xz * .05 ).b ) * ( .8 + .3 * seed ); c *= mix( vec3( .2, .255, .34 ), vec3( 1. ), sh ); }
        else { vec3 base; if ( t < 1.5 ) { vec2 u = uvA( vT.xy ); if ( t > .5 ) u = uvB( u ); base = textureLod( map, u, 4.5 ).rgb; base = mix( vec3( .42, .37, .31 ), base * 1.25, .6 ); } else base = t < 2.5 ? mix( vec3( .32, .36, .4 ), vec3( .5, .48, .45 ), seed ) : mix( vec3( .52, .46, .38 ), vec3( .38, .37, .37 ), fract( seed * 7. ) );
          float glassy = t > 1.5 && t < 2.5 ? 1. : 0.; c = face( vM, n, base, glassy, seed, sh, w ); c *= mix( .55, 1., smoothstep( 0., 16., w.y ) ); }
        gl_FragColor = vec4( air( c, w, cameraPosition ), 1. ); }` });
  const boxes = new THREE.Mesh(ig, bm); boxes.frustumCulled = false; boxes.matrixAutoUpdate = false; boxes.name = 'predios'; boxes.renderOrder = 5; group.add(boxes);

  // corpo dos prédios da prova: pavimentos crus em cima (material da obra), pele de vidro embaixo
  const facB = facadeTexture('bare'); facB.wrapS = facB.wrapT = THREE.RepeatWrapping;
  const boxGeo = (list) => { // caixas [x,z,yaw,w,d,y0,y1,tint] com uv em unidades de 8 x 16 m
    const p = [], n = [], u = [], c = [], ix = [], bk = []; let k = 0; const f = (P, N, UV, t, top) => { P.forEach((v, i) => { p.push(...v); n.push(...N); u.push(...UV[i]); c.push(...t, 255); const e = top ? 150 : 128 + 0 * i; bk.push(e, e, e + 6, 255); }); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); k += 4; };
    for (const [x, z, yaw, w, d, y0, y1, t] of list) { const C = Math.cos(yaw), s = Math.sin(yaw), Q = [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([a, e]) => [x + a * C - e * s, z + a * s + e * C]); for (let i = 0; i < 4; i++) { const a = Q[i], e = Q[(i + 1) % 4], L = i % 2 ? d : w, dx = (e[0] - a[0]) / L, dz = (e[1] - a[1]) / L, U = Math.max(1, Math.round(L / 8)); f([[a[0], y0, a[1]], [e[0], y0, e[1]], [e[0], y1, e[1]], [a[0], y1, a[1]]], [-dz, 0, dx], [[0, y0 / 16], [U, y0 / 16], [U, y1 / 16], [0, y1 / 16]], t); } f(Q.map((q) => [q[0], y1, q[1]]), [0, 1, 0], [[.01, .985], [.02, .985], [.02, .99], [.01, .99]], [200, 195, 185], true); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(c), 4, true)); g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(bk), 4, true)); g.setIndex(ix); return g;
  };
  const MB = patch(new THREE.MeshLambertMaterial({ map: facB, vertexColors: true }), Object.assign(U, { uConc: { value: T.floor.map } }), { macro: .5, tile: 'fac' });
  const MG = new THREE.ShaderMaterial({ uniforms: A, toneMapped: false,
    vertexShader: 'varying vec3 w, vN; varying vec2 vM; void main(){ w = ( modelMatrix * vec4( position, 1. ) ).xyz; vN = normal; vM = uv * vec2( 8., 16. ); gl_Position = projectionMatrix * viewMatrix * vec4( w, 1. ); }',
    fragmentShader: AIR + SKYFN + SHADOW + FACE + `uniform sampler2D uConc; varying vec3 w, vN; varying vec2 vM; void main(){ vec3 n = normalize( vN ); float sh = shade( w + n * 1.5 ); vec3 c = n.y > .5 ? texture2D( uConc, w.xz * .137 ).rgb * ( .5 + 1.3 * texture2D( uConc, w.zx * .031 + .4 ).g ) * mix( vec3( .2, .255, .34 ), vec3( 1.2 ), sh ) : face( vM, n, vec3( .5, .53, .56 ), 1., .37, sh, w ); gl_FragColor = vec4( air( c, w, cameraPosition ), 1. ); }` });
  const add = (list, m, nm) => { if (!list.length) return; const q = new THREE.Mesh(boxGeo(list), m); q.receiveShadow = true; q.name = nm; group.add(q); };
  const bare = [], glass = []; for (const q of b.buildings) { const [a0, b0, a1, b1] = q.rect, ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, x = q.f.x(ca, cb), z = q.f.z(ca, cb), top = q.base - .02, mid = top - 44; bare.push([x, z, q.f.yaw, a1 - a0 - .1, b1 - b0 - .1, mid, top, [235, 232, 226]]); glass.push([x, z, q.f.yaw, a1 - a0 + .5, b1 - b0 + .5, 0, mid, [225, 232, 238]]); }
  // asas escalonadas (planta em Y) que sobem em espiral até a obra
  const lobes = [], ctr = [62, -66], wing = (ang, R, w, y) => { const h = ang * Math.PI / 180, dx = Math.cos(h), dz = Math.sin(h); glass.push([ctr[0] + dx * R / 2, ctr[1] + dz * R / 2, h, R, w, 0, y, [226, 234, 240]]); lobes.push([ctr[0] + dx * R, ctr[1] + dz * R, w / 2 + .25, y]); };
  [[205, [[96, 500], [112, 392], [128, 268], [140, 130]]], [325, [[98, 470], [114, 350], [130, 226], [142, 96]]], [85, [[92, 440], [106, 312], [120, 188], [132, 70]]]].forEach(([ang, st]) => st.forEach(([R, y], i) => wing(ang, R, 30 + i * 5, y)));
  add(bare, MB, 'corpo'); add(glass, MG, 'pele');
  const cy = []; for (const [x, z, R, y] of lobes) { const g = new THREE.CylinderGeometry(R, R, y, 20, 1).toNonIndexed(); g.translate(x, y / 2, z); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * Math.round(R * .785), u.getY(i) * y / 16); cy.push(g); }
  for (const g of cy) { const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(232), 4, true)); g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => i % 4 === 3 ? 255 : 132), 4, true)); const q = new THREE.Mesh(g, MG); q.name = 'asa'; group.add(q); }
  // carros: pontos que correm pelas avenidas da foto (diagonais do trevo)
  const N = 520, p = new Float32Array(N * 3), sp = new Float32Array(N * 4); for (let i = 0; i < N; i++) { const d = i % 2, lane = (r() - .5) * 34; sp.set([r(), (14 + r() * 14) * (lane > 0 ? 1 : -1), lane, d], i * 4); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(p, 3)); cg.setAttribute('car', new THREE.BufferAttribute(sp, 4)); cg.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx0, 0, cz0), 3000);
  const cu = { t: { value: 0 }, px: { value: 900 } };
  const cm = new THREE.ShaderMaterial({ uniforms: { ...A, ...cu }, toneMapped: false, vertexShader: `attribute vec4 car; uniform float t, px; varying vec3 c, w; void main(){ float L = ${(TILE * 1.4142).toFixed(1)} * 1.5; float s = mod( car.x * L + car.y * t, L ) - L * .5; vec2 a = car.w < .5 ? vec2( .7071, - .7071 ) : vec2( .7071, .7071 ); vec2 q = vec2( ${(TILE * .5).toFixed(1)} , -${(TILE * .5).toFixed(1)} ) + a * s + vec2( a.y, - a.x ) * car.z; float h = fract( car.x * 37. ); c = h > .55 ? vec3( .05, .055, .065 ) : h > .1 ? vec3( .95 ) : vec3( .45, .06, .04 ); w = vec3( q.x, 1.6, q.y ); vec4 v = viewMatrix * vec4( w, 1. ); gl_Position = projectionMatrix * v; gl_PointSize = clamp( px * 4.2 / length( v.xyz ), 1., 9. ); }`, fragmentShader: AIR + SHADOW + 'varying vec3 c, w; void main(){ gl_FragColor = vec4( air( c * mix( .35, 1., shade( w ) ), w, cameraPosition ), 1. ); }' });
  const cars = new THREE.Points(cg, cm); cars.name = 'carros'; group.add(cars); group.userData.cars = cm.uniforms;

  // ---- sombra da cidade inteira: um mapa só, desenhado uma vez no primeiro quadro (o sol não anda)
  const R = 1900, SM = 2048, sc = new THREE.OrthographicCamera(-R, R, R, -R, 10, 6200); sc.position.set(cx0, 0, cz0).addScaledVector(v3(sunDir), 3100); sc.up.set(0, 1, 0); sc.lookAt(cx0, 0, cz0); sc.updateMatrixWorld();
  ground.onBeforeRender = (gl) => {
    ground.onBeforeRender = () => {};
    const rt = new THREE.WebGLRenderTarget(SM, SM, { depthTexture: new THREE.DepthTexture(SM, SM, THREE.UnsignedIntType), generateMipmaps: false }), s = new THREE.Scene();
    const di = new THREE.ShaderMaterial({ vertexShader: PLACE + 'void main(){ gl_Position = projectionMatrix * viewMatrix * vec4( place(), 1. ); }', fragmentShader: 'void main(){ gl_FragColor = vec4( 1. ); }', side: THREE.DoubleSide }), dm = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const q = new THREE.Mesh(ig, di); q.frustumCulled = false; s.add(q); for (const m of group.children) if (['corpo', 'pele', 'asa'].includes(m.name)) s.add(new THREE.Mesh(m.geometry, dm));
    const old = gl.getRenderTarget(), au = gl.shadowMap.autoUpdate; gl.shadowMap.autoUpdate = false; gl.setRenderTarget(rt); gl.clear(); gl.render(s, sc); gl.setRenderTarget(old); gl.shadowMap.autoUpdate = au;
    A.tSh.value = rt.depthTexture; A.uShM.value.makeScale(.5, .5, .5).setPosition(.5, .5, .5).multiply(sc.projectionMatrix).multiply(sc.matrixWorldInverse); A.uShOn.value = 1; di.dispose(); dm.dispose();
  };
  return group;
}

export function makeRotor() {
  // quatro pás com borrão de obturador: núcleo escuro, rastro curto, ponta amarela; disco quase transparente por baixo
  const N = 512, g = new THREE.Group(), c = canvas(N), q = c.getContext('2d'), im = q.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const X = x - N / 2 + .5, Y = y - N / 2 + .5, R = Math.hypot(X, Y) / (N / 2), a = Math.atan2(Y, X), k = ((a / 6.2832 * 4 % 1) + 1) % 1 / 4 * 6.2832, i = (y * N + x) * 4;
    const half = .28 / 8.6 / Math.max(R, .05), sweep = .3, d = Math.max(0, k - half * 2 - sweep), v = R < .07 ? 1 : Math.min(1, k / .03) * (1 - sm(0, .1, d)) * Math.min(1, half * 2 / sweep + .4) * .92 + .07, tip = R > .935 && R < .97;
    im.data[i] = tip ? 205 : 34; im.data[i + 1] = tip ? 165 : 36; im.data[i + 2] = tip ? 40 : 40; im.data[i + 3] = R < .995 ? 255 * Math.min(1, v) : 0;
  }
  q.putImageData(im, 0, 0); const t = wrap(c, { repeat: false }); t.anisotropy = 8;
  const disc = new THREE.Mesh(new THREE.CircleGeometry(8.6, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: t, transparent: true, side: THREE.DoubleSide, depthWrite: false })); disc.name = 'rotor'; disc.renderOrder = 3; g.add(disc); g.userData.disc = disc; return g;
}
