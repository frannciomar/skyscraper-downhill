// Longe: céu panorâmico, cidade lá embaixo, corpos dos prédios até o chão, carros e rotor.
import * as THREE from 'three';
import { canvas, wrap, rng, sm, facadeTexture, fbm, bake as px } from './tex.js';
import { patch } from './materials.js';

export const HAZE = new THREE.Color(0.95, 0.97, 0.99);

export function makeSky(T, sunDir) {
  let tex, rot = 0;
  if (T.files.sky) {
    const c = canvas(2048, 1024), g = c.getContext('2d'); g.drawImage(T.files.sky, 0, 0, 2048, 1024);
    { const im = g.getImageData(730, 460, 56, 84), D = im.data, r = rng(6); for (let y = 0; y < 84; y++) for (let x = 0; x < 56; x++) { const k = sm(8, 16, x) * (1 - sm(40, 48, x)) * (1 - sm(66, 82, y)); if (!k) continue; const a = (y * 56 + 4) * 4, b = (y * 56 + 52) * 4, i = (y * 56 + x) * 4, t = x / 56, n = (r() - .5) * 2; for (let c = 0; c < 3; c++) D[i + c] += (D[a + c] * (1 - t) + D[b + c] * t + n - D[i + c]) * k; } g.putImageData(im, 730, 460); } // a torre pronta ainda não existe: é ela que está em obra
    tex = wrap(c, { aniso: 4 }); tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; tex.wrapT = THREE.ClampToEdgeWrapping;
    rot = Math.atan2(sunDir[2], sunDir[0]) / (Math.PI * 2) - 0.47; // o clarão da foto fica no azimute do sol
  } else {
    const n = fbm(512, 256, 5, 4, 6, 5); tex = wrap(px(512, 256, (i, x, y, o) => { const e = (128 - y) / 128, k = Math.pow(1 - Math.max(0, e), 3), w = Math.max(0, n[i] - .55) * 160 * (1 - k); if (e > 0) { o[0] = 96 + 110 * k + w; o[1] = 138 + 74 * k + w; o[2] = 186 + 30 * k + w; } else { o[0] = 196 + e * 40; o[1] = 184 + e * 45; o[2] = 168 + e * 50; } }));
  }
  const m = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, rot: { value: rot }, sun: { value: new THREE.Vector3(...sunDir) } }, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position, 1. ); gl_Position = p.xyww; }',
    fragmentShader: `uniform sampler2D map; uniform float rot; uniform vec3 sun; varying vec3 d;
      void main(){ vec3 v = normalize( d ); float a = atan( v.z, v.x ) / 6.2831853; float u = fract( a - rot );
        vec2 dx = vec2( dFdx( v.y ), dFdy( v.y ) ); vec3 c = textureLod( map, vec2( u, asin( clamp( v.y, -1., 1. ) ) / 3.14159265 + .5 ), 0. ).rgb;
        float s = max( dot( v, sun ), 0. ); float up = smoothstep( -.02, .02, v.y );
        // acima de ~8 graus o céu é gradiente liso (a foto tem compressão visível); embaixo, a foto com bruma do deserto
        float e = max( v.y, 0. ); vec3 grad = mix( vec3( .92, .945, .96 ), vec3( .27, .43, .69 ), pow( smoothstep( 0., .95, e ), .6 ) );
        float dn = fract( sin( dot( gl_FragCoord.xy, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); grad += ( dn - .5 ) * .006;
        c = mix( vec3( dot( c, vec3( .3, .59, .11 ) ) ), c, .72 ) * 1.25; c = mix( c, grad, smoothstep( .03, .15, v.y ) ); c = mix( c, vec3( .86, .875, .88 ), exp( - abs( v.y ) * 30. ) * .8 ); c += up * vec3( 1., .93, .8 ) * ( pow( s, 24. ) * .35 + pow( s, 220. ) * 1.6 + smoothstep( .99965, .99985, s ) * 60. );
        gl_FragColor = vec4( c * 1.5, 1. ); }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 32), m); mesh.frustumCulled = false; mesh.renderOrder = -10; mesh.name = 'ceu';
  return mesh;
}

export function makeCity(T, U, b, sunDir) {
  const group = new THREE.Group(), r = rng(41); group.name = 'cidade'; const TILE = 1250;
  let tex, data = null; const S = 512;
  { const c = canvas(S), g = c.getContext('2d', { willReadFrequently: true }); if (T.files.city) g.drawImage(T.files.city, 0, 0, S, S); else { g.fillStyle = '#b9a27e'; g.fillRect(0, 0, S, S); g.fillStyle = '#55524e'; for (let i = 0; i < 9; i++) { g.fillRect(i * 58, 0, 7, S); g.fillRect(0, i * 58, S, 7); } g.fillStyle = '#cfc3ab'; for (let i = 0; i < 1500; i++) g.fillRect(r() * S, r() * S, 4 + r() * 9, 4 + r() * 9); } data = g.getImageData(0, 0, S, S).data; }
  if (T.files.city) { const c = canvas(1024); c.getContext('2d').drawImage(T.files.city, 0, 0, 1024, 1024); tex = wrap(c, { aniso: 8 }); } else tex = T.dirt.map;
  // chão: foto aérea perto, dissolvendo na foto panorâmica ao longe
  const gm = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, mac: { value: T.macro }, haze: { value: HAZE } }, transparent: true, depthWrite: true, toneMapped: false,
    vertexShader: 'varying vec3 w; varying float z; void main(){ vec4 p = modelMatrix * vec4( position, 1. ); w = p.xyz; vec4 q = viewMatrix * p; z = length( q.xyz ); gl_Position = projectionMatrix * q; }',
    fragmentShader: `uniform sampler2D map, mac; uniform vec3 haze; varying vec3 w; varying float z;
      void main(){ vec2 u = vec2( w.x, - w.z ) / ${TILE.toFixed(1)}; vec3 a = texture2D( map, u ).rgb; vec3 b = texture2D( map, vec2( - u.y, u.x ) * .83 + .37 ).rgb;
        float h = distance( w.xz, cameraPosition.xz ); float k = smoothstep( .42, .58, texture2D( mac, u * .13 + .2 ).r ) * smoothstep( 500., 900., h );
        vec3 c = mix( a, b, k ); c = mix( vec3( dot( c, vec3( .3, .59, .11 ) ) ), c, .8 ) * 1.2; c = mix( c, haze, 1. - exp( - pow( z / 3100., 1.6 ) ) );
        gl_FragColor = vec4( c, 1. - smoothstep( 2300., 4300., h ) ); }` });
  const ground = new THREE.Mesh(new THREE.CircleGeometry(4400, 48).rotateX(-Math.PI / 2), gm); ground.position.set(150, 0, -70); ground.renderOrder = -5; group.add(ground);
  // torres nos terrenos vazios (areia) da foto, para dar paralaxe na queda
  const spots = [], lum = (x, z) => { const u = ((x / TILE) % 1 + 1) % 1, v = ((z / TILE) % 1 + 1) % 1, i = ((v * S | 0) * S + (u * S | 0)) * 4; return [data[i], data[i + 1], data[i + 2]]; };
  for (let i = 0; i < 9000 && spots.length < 150; i++) { const a = r() * 6.283, d = 170 + Math.sqrt(r()) * 1150, x = 150 + Math.cos(a) * d, z = -70 + Math.sin(a) * d; let ok = true; for (const [p, q] of [[0, 0], [15, 0], [-15, 0], [0, 15], [0, -15]]) { const c = lum(x + p, z + q); if (c[0] < 165 || c[0] - c[2] < 32) { ok = false; break; } } if (!ok || spots.some((s) => Math.hypot(s[0] - x, s[1] - z) < 62) || b.buildings.some((q) => { const u = q.f.a(x, z), v = q.f.b(x, z); return u > q.rect[0] - 45 && u < q.rect[2] + 45 && v > q.rect[1] - 45 && v < q.rect[3] + 45; })) continue; spots.push([x, z, d]); }
  const facG = facadeTexture('glass'), facB = facadeTexture('bare'), ts = [facG, facB]; ts.forEach((t) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; });
  const boxGeo = (list) => { // caixas [x,z,yaw,w,d,y0,y1,tint] com uv em metros
    const p = [], n = [], u = [], c = [], ix = [], bk = []; let k = 0; const f = (P, N, UV, t, top) => { P.forEach((v, i) => { p.push(...v); n.push(...N); u.push(...UV[i]); c.push(...t, 255); const e = top ? 150 : 128 + 0 * i; bk.push(e, e, e + 6, 255); }); ix.push(k, k + 1, k + 2, k, k + 2, k + 3); k += 4; };
    for (const [x, z, yaw, w, d, y0, y1, t] of list) { const C = Math.cos(yaw), s = Math.sin(yaw), Q = [[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([a, e]) => [x + a * C - e * s, z + a * s + e * C]); for (let i = 0; i < 4; i++) { const a = Q[i], e = Q[(i + 1) % 4], L = i % 2 ? d : w, dx = (e[0] - a[0]) / L, dz = (e[1] - a[1]) / L, U = Math.max(1, Math.round(L / 8)); f([[a[0], y0, a[1]], [e[0], y0, e[1]], [e[0], y1, e[1]], [a[0], y1, a[1]]], [-dz, 0, dx], [[0, y0 / 16], [U, y0 / 16], [U, y1 / 16], [0, y1 / 16]], t); } f(Q.map((q) => [q[0], y1, q[1]]), [0, 1, 0], [[.01, .985], [.02, .985], [.02, .99], [.01, .99]], [200, 195, 185], true); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(c), 4, true)); g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(bk), 4, true)); g.setIndex(ix); return g;
  };
  const fm = (map) => patch(new THREE.MeshLambertMaterial({ map, vertexColors: true }), U, { macro: .5 }), MG = fm(facG), MB = fm(facB);
  const city = spots.map(([x, z, d]) => { const h = 35 + r() * r() * 210, w = 22 + r() * 16, e = 22 + r() * 16, t = 110 + r() * 120; return [x, z, .72 + (r() > .5 ? 1.571 : 0), w, e, 0, h, [t, t, t * (.9 + r() * .2)]]; });
  const add = (list, m, nm) => { if (!list.length) return; const q = new THREE.Mesh(boxGeo(list), m); q.receiveShadow = true; q.name = nm; group.add(q); };
  add(city.filter((_, i) => i % 5), MG, 'torres'); add(city.filter((_, i) => i % 5 === 0), MB, 'torres-obra');
  // corpo dos prédios da prova: pavimentos crus em cima, pele de vidro embaixo
  const bare = [], glass = []; for (const q of b.buildings) { const [a0, b0, a1, b1] = q.rect, ca = (a0 + a1) / 2, cb = (b0 + b1) / 2, x = q.f.x(ca, cb), z = q.f.z(ca, cb), top = q.base - .02, mid = top - 44; bare.push([x, z, q.f.yaw, a1 - a0 - .1, b1 - b0 - .1, mid, top, [235, 232, 226]]); glass.push([x, z, q.f.yaw, a1 - a0 + .5, b1 - b0 + .5, 0, mid, [225, 232, 238]]); }
  // asas escalonadas (planta em Y) que sobem em espiral até a obra
  const lobes = [], ctr = [62, -66], wing = (ang, R, w, y) => { const h = ang * Math.PI / 180, dx = Math.cos(h), dz = Math.sin(h); glass.push([ctr[0] + dx * R / 2, ctr[1] + dz * R / 2, h, R, w, 0, y, [226, 234, 240]]); lobes.push([ctr[0] + dx * R, ctr[1] + dz * R, w / 2 + .25, y]); };
  [[205, [[96, 500], [112, 392], [128, 268], [140, 130]]], [325, [[98, 470], [114, 350], [130, 226], [142, 96]]], [85, [[92, 440], [106, 312], [120, 188], [132, 70]]]].forEach(([ang, st]) => st.forEach(([R, y], i) => wing(ang, R, 30 + i * 5, y)));
  add(bare, MB, 'corpo'); add(glass, MG, 'pele');
  const cy = []; for (const [x, z, R, y] of lobes) { const g = new THREE.CylinderGeometry(R, R, y, 20, 1).toNonIndexed(); g.translate(x, y / 2, z); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * Math.round(R * .785), u.getY(i) * y / 16); cy.push(g); }
  for (const g of cy) { const n = g.attributes.position.count; g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 4).fill(232), 4, true)); g.setAttribute('bake', new THREE.BufferAttribute(new Uint8Array(n * 4).map((_, i) => i % 4 === 3 ? 255 : 132), 4, true)); const q = new THREE.Mesh(g, MG); q.name = 'asa'; group.add(q); }
  // carros: pontos que correm pelas avenidas da foto (diagonais do trevo)
  const N = 420, p = new Float32Array(N * 3), sp = new Float32Array(N * 4); for (let i = 0; i < N; i++) { const d = i % 2, lane = (r() - .5) * 34; sp.set([r(), (14 + r() * 14) * (lane > 0 ? 1 : -1), lane, d], i * 4); }
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.BufferAttribute(p, 3)); cg.setAttribute('car', new THREE.BufferAttribute(sp, 4)); cg.boundingSphere = new THREE.Sphere(new THREE.Vector3(150, 0, -70), 3000);
  const cm = new THREE.ShaderMaterial({ uniforms: { t: { value: 0 }, haze: { value: HAZE }, px: { value: 900 } }, toneMapped: false, vertexShader: `attribute vec4 car; uniform float t, px; varying vec3 c; varying float z; void main(){ float L = ${(TILE * 1.4142).toFixed(1)} * 1.5; float s = mod( car.x * L + car.y * t, L ) - L * .5; vec2 a = car.w < .5 ? vec2( .7071, - .7071 ) : vec2( .7071, .7071 ); vec2 q = vec2( ${(TILE * .5).toFixed(1)} , -${(TILE * .5).toFixed(1)} ) + a * s + vec2( a.y, - a.x ) * car.z; c = mix( vec3( .8 ), vec3( .12, .13, .15 ), step( .55, fract( car.x * 37. ) ) ); vec4 v = viewMatrix * vec4( q.x, 1.6, q.y, 1. ); z = length( v.xyz ); gl_Position = projectionMatrix * v; gl_PointSize = clamp( px * 4.6 / z, 1., 6. ); }`, fragmentShader: 'uniform vec3 haze; varying vec3 c; varying float z; void main(){ gl_FragColor = vec4( mix( c, haze, 1. - exp( - pow( z / 3100., 1.6 ) ) ), 1. ); }' });
  const cars = new THREE.Points(cg, cm); cars.name = 'carros'; group.add(cars); group.userData.cars = cm.uniforms;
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
