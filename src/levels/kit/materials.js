// Materiais do mundo estático: difuso + luz assada por vértice (rgb = indireta, a = sol visível) + sombra dinâmica perto.
import * as THREE from 'three';
import { BAKE_MAX } from './builder.js';

// Reforço da luz indireta nos cantos escuros (a câmera não alcança o contraste real entre interior e sol). Vale para o mundo e para a luz da bike.
export const LIFT = [4.2, 2.2];
export const lift = (o, i) => { const k = 1 + LIFT[0] * Math.exp(-LIFT[1] * (o[i] + o[i + 1] + o[i + 2]) / 3); o[i] *= k; o[i + 1] *= k; o[i + 2] *= k; };
// Quebra a repetição das fotos: cada chapa de compensado sorteia desgaste e tom; o piso mistura duas leituras deslocadas.
const TILE = {
  ply: `vec2 pu = vMapUv, dxu = dFdx( pu ), dyu = dFdy( pu ); float pr = floor( pu.y * 2. + .5 ), odd = mod( pr, 2. ); float pc = floor( pu.x - ( odd > .5 ? .25 : .75 ) );
    vec3 hq = fract( sin( vec3( dot( vec2( pc, pr ), vec2( 127.1, 311.7 ) ), dot( vec2( pc, pr ), vec2( 269.5, 183.3 ) ), dot( vec2( pc, pr ), vec2( 419.2, 371.9 ) ) ) ) * 43758.5453 );
    if ( hq.x > .5 ) pu += .5; vec4 sharp = textureGrad( map, pu, dxu, dyu ), soft = textureGrad( map, pu + vec2( .13, 0. ), dxu + vec2( .05, 0. ), dyu + vec2( .05, 0. ) );
    float blob = smoothstep( .03, .13, abs( dot( sharp.rgb - soft.rgb, vec3( .33 ) ) ) ) * step( .0, sharp.r - soft.r );
    vec3 wood = mix( sharp.rgb, soft.rgb * ( .82 + .3 * sharp.g / max( soft.g, .05 ) ), blob * smoothstep( .25, .5, hq.y ) ); diffuseColor.rgb *= wood * mix( vec3( .74, .73, .74 ), vec3( 1.12, 1.07, .99 ), hq.z );`,
  // fachada de obra: a laje de cobertura (uv marcado em .01-.02, .985-.99) usa o concreto do piso em metros reais
  fac: `vec4 wl = texture2D( map, vMapUv ), rf = texture2D( uConc, vWp.xz * .137 ), rg = texture2D( uConc, vWp.zx * .031 + .4 ); float onR = step( .0099, vMapUv.x ) * step( vMapUv.x, .0201 ) * step( .9849, vMapUv.y ) * step( vMapUv.y, .9901 ); diffuseColor.rgb *= mix( wl.rgb, rf.rgb * ( .45 + 1.1 * rg.g ), onR );`,
  duo: `vec4 fa = texture2D( map, vMapUv ), fb = texture2D( map, vec2( - vMapUv.y, vMapUv.x ) * .87 + vec2( .31, .57 ) ); float fk = smoothstep( .42, .58, texture2D( uMacro, vWp.xz * .061 + .3 ).g ); diffuseColor.rgb *= mix( fa.rgb, fb.rgb, fk );`,
};
// Brilho sem mapa de ambiente: a luz assada do ponto vira um céu/horizonte falso refletido, mais o sol. gloss = cimento queimado, madeira; metal = chapas.
const SHINE = (gloss, metal) => `{ float nv = saturate( dot( geometryNormal, geometryViewDir ) ); vec3 Rw = inverseTransformDirection( reflect( - geometryViewDir, geometryNormal ), viewMatrix );
      float hz = ( .3 + 1.25 * smoothstep( -.22, .2, Rw.y ) ) * ( 1. - .45 * smoothstep( .3, 1., Rw.y ) ), F = ${(0.035 + metal * .55).toFixed(3)} + ${(0.55 - metal * .2).toFixed(3)} * pow( 1. - nv, 4. );
      vec3 sp = vBake.rgb * .318 * hz * F * ${(gloss + metal).toFixed(2)} * ( .45 + 1.1 * gWet );
      vec3 H = normalize( geometryViewDir + directionalLights[ 0 ].direction ); float e = mix( ${(16 + 40 * metal).toFixed(1)}, 140., gWet );
      sp += directionalLights[ 0 ].color * gSun * pow( max( dot( geometryNormal, H ), 0. ), e ) * ( e + 8. ) * .04 * F * ${(gloss + metal).toFixed(2)};
      reflectedLight.indirectDiffuse += ${metal ? 'mix( vec3( 1. ), diffuseColor.rgb * 1.6, .6 ) * ' : ''}sp; }`;
// Troca a luz indireta pela assada, limita ao sol (1ª luz direcional) e, fora do mapa de sombra, usa a visibilidade assada.
// Pano visto pelas costas: só a cor média do tecido, sem o texto espelhado. A fita zebrada (linha própria da folha) continua listrada.
TILE.sign = `vec4 sg = texture2D( map, vMapUv ); if ( ! gl_FrontFacing && ! ( vMapUv.x > .5 && vMapUv.y > .218 && vMapUv.y < .2501 ) ) sg = vec4( textureLod( map, vMapUv, 6. ).rgb * .8, sg.a ); diffuseColor *= sg;`;
export function patch(m, U, { macro = 1, thin = 0, tile = '', sway = null, grain = 0, gloss = 0, metal = 0 } = {}) {
  m.onBeforeCompile = (s) => {
    s.uniforms.uMacro = U.uMacro; s.uniforms.uShR = U.uShR; if (tile === 'fac') s.uniforms.uConc = U.uConc;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 bake; varying vec4 vBake; varying vec3 vWp;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvBake = vec4(bake.rgb * bake.rgb * ${BAKE_MAX.toFixed(1)}, bake.a); vBake.rgb *= 1. + ${LIFT[0].toFixed(2)} * exp( - ${LIFT[1].toFixed(2)} * dot( vBake.rgb, vec3( .333 ) ) ); vWp = position;`);
    if (sway) { s.uniforms.uT = sway; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('vWp = position;', `vWp = position; { float a = uv.x * 6.283, w = uv.y, l = min( w, 1. ); transformed.x += ( sin( uT * 1.1 + a ) + .5 * sin( uT * 2.3 + a * 3. ) ) * .016 * l; transformed.z += sin( uT * .9 + a * 5. ) * .016 * l; transformed.y += max( w - .78, 0. ) * abs( sin( uT * ( 4.5 + uv.x * 2. ) + a ) ) * .13; }`); }
    let light = THREE.ShaderChunk.lights_fragment_begin.replace(/i < NUM_DIR_LIGHTS; i \+\+/, 'i < 1; i ++')
      .replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? getShadow\( directionalShadowMap\[ i \][^;]*;/, `{
        vec3 sc = vDirectionalShadowCoord[ i ].xyz / vDirectionalShadowCoord[ i ].w; vec2 e = abs( sc.xy * 2. - 1. );
        float inM = 1. - smoothstep( .86, .98, max( e.x, e.y ) );
        float sh = inM > 0. ? getShadow( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, directionalLightShadow.shadowIntensity, directionalLightShadow.shadowBias, directionalLightShadow.shadowRadius, vDirectionalShadowCoord[ i ] ) : 1.;
        gSun = mix( vBake.a, sh, inM ); directLight.color *= gSun; }`)
      .replace('vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', 'vec3 irradiance = vBake.rgb;')
      .replace(/#if defined\( USE_LIGHT_PROBES \)[\s\S]*?#endif/, '').replace(/#if \( NUM_HEMI_LIGHTS > 0 \)[\s\S]*?#pragma unroll_loop_end\s*#endif/, '')
      // relevo também aparece na luz indireta, que vem mais de cima
      .replace('#if defined( RE_IndirectSpecular )', `irradiance *= clamp( 1. + dot( normal - nonPerturbedNormal, normalize( viewMatrix[ 1 ].xyz * .6 + vec3( .25, .3, .3 ) ) ) * 1.3, .35, 1.6 );\n#if defined( RE_IndirectSpecular )`);
    if (thin) light = light.replace('IncidentLight directLight;', 'IncidentLight directLight;').replace(/RE_Direct\( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight \);(?=[^#]*#pragma unroll_loop_end[^#]*#endif\s*#if \( NUM_RECT)/, `RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight ); directLight.color *= ${thin.toFixed(2)}; RE_Direct( directLight, geometryPosition, - geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );`);
    if (gloss || metal) light += '\n' + SHINE(gloss, metal);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nfloat gSun = 1., gWet = 0.; varying vec4 vBake; varying vec3 vWp; uniform sampler2D uMacro;' + (tile === 'fac' ? ' uniform sampler2D uConc;' : ''))
      .replace('#include <map_fragment>', `${TILE[tile] || '#include <map_fragment>'}\n${macro ? `vec2 mq = texture2D( uMacro, vWp.xz * .043 + vWp.y * vec2( .031, .047 ) ).rg; diffuseColor.rgb *= mix( vec3( 1. ), mix( vec3( .66, .65, .63 ), vec3( 1.17, 1.13, 1.05 ), mq.r * .65 + mq.g * .35 ), ${macro.toFixed(2)} );` : ''}
        ${grain ? `{ float nr = 1. - smoothstep( 3., 13., length( vViewPosition ) ); if ( nr > 0. ) { float g1 = texture2D( uMacro, vMapUv * 5.3 ).b, g2 = texture2D( uMacro, vMapUv.yx * 17.1 ).b; diffuseColor.rgb *= 1. + ( ( g1 - .5 ) * .5 + ( g2 - .5 ) * .5 ) * nr * ${grain.toFixed(2)}; } }` : ''}
        ${gloss && macro ? `gWet = smoothstep( .52, .8, mq.g ) * ${Math.min(1, gloss).toFixed(2)}; diffuseColor.rgb *= 1. - .22 * gWet;` : ''}`)
      .replace('#include <lights_fragment_begin>', light);
  };
  m.customProgramCacheKey = () => `burj${macro}|${thin}|${tile}|${sway ? 1 : 0}|${grain}|${gloss}|${metal}`;
  return m;
}

export function makeMaterials(T, { small = false } = {}) {
  const U = { uMacro: { value: T.macro }, uShR: { value: 1 } }, M = {};
  const L = (o, p) => patch(new THREE.MeshLambertMaterial({ vertexColors: true, ...o }), U, p), S = (o, p) => patch(new THREE.MeshStandardMaterial({ vertexColors: true, ...o }), U, p);
  const nm = (k, v = 1) => ({ map: T[k].map, normalMap: T[k].normal, normalScale: new THREE.Vector2(v, v) });
  M.floor = L(nm('floor', .55), { tile: 'duo', grain: .55, gloss: .85 }); M.wall = L(nm('wall', 1), { grain: .5, gloss: .3 }); M.block = L(nm('block', .8), { grain: .6 }); M.plywood = L(nm('plywood', .7), { macro: .7, tile: 'ply', grain: .4, gloss: .45 });
  M.rust = S({ ...nm('rust', .8), roughness: .6 }, { macro: .4, metal: .3, grain: .4 }); M.plate = S({ ...nm('plate', .8), roughness: .45 }, { macro: .5, metal: .5 });
  M.carpet = L({ ...nm('carpet', .8), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }, { macro: .6, grain: .5 });
  M.dirt = L({ ...nm('dirt', .9), alphaMap: T.edge, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, { macro: .6, grain: .7 });
  M.dirt.map = T.dirt.map.clone(); M.dirt.map.repeat.set(1.4, 1); M.dirt.normalMap = T.dirt.normal.clone(); M.dirt.normalMap.repeat.set(1.4, 1);
  M.dirt2 = L(nm('dirt', 1), { macro: .5, grain: .7 }); M.dirt2.map = T.dirt.map.clone(); M.dirt2.map.repeat.set(1.5, .5); M.dirt2.normalMap = null;
  M.skin = S({ ...nm('skin', .7), roughness: .5, side: THREE.DoubleSide }, { macro: .5, metal: .4 });
  M.duct = S({ ...nm('tarp', .9), roughness: .32, metalness: .25, side: THREE.DoubleSide }, { macro: 0, metal: .7 }); M.vinyl = S({ ...nm('tarp', .7), roughness: .42 }, { macro: .4 });
  M.tarp = L({ ...nm('tarp', .8), side: THREE.DoubleSide }, { macro: .4, thin: .35 });
  M.prop = S({ roughness: .5 }, { macro: .55, metal: .12 }); M.paint = L({ map: T.plywood.map.clone(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }, { macro: 1 });
  M.paint.map.repeat.set(.41, .41); M.paint.color.setRGB(1.9, 2.1, 2.4);
  const uT = { value: 0 }; M.gente = S({ roughness: .82, side: THREE.DoubleSide }, { macro: .25, sway: uT }); M.gente.userData.uT = uT;
  M.net = L({ map: T.net, transparent: true, side: THREE.DoubleSide, depthWrite: false }, { macro: .5, thin: .55 });
  M.mesh = L({ map: T.mesh, transparent: true, side: THREE.DoubleSide, depthWrite: false }, { macro: .3, thin: .4 });
  M.sign = L({ map: T.signs, alphaTest: .4, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }, { macro: .5, thin: .3, tile: 'sign' });
  M.glass = S({ transparent: true, opacity: .3, roughness: .12, side: THREE.DoubleSide, depthWrite: false }, { macro: .8, metal: 1 });
  M.glow = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(5, 5, 5) });
  if (small) for (const m of Object.values(M)) m.normalMap = null;
  return M;
}
const LIN = new Uint8Array(256).map((_, i) => Math.round(255 * Math.pow(i / 255, 2.2)));
const NOCAST = new Set(['glass', 'glow', 'paint', 'dirt', 'sign', 'carpet', 'mesh']);
export function toMeshes(b, baked, M) {
  const out = []; let o = 0;
  for (const c of b.list) {
    const n = c.count, g = new THREE.BufferGeometry(), nn = new Int8Array(n * 4), col = new Uint8Array(n * 4);
    for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { nn[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, c.n[i * 3 + k])) * 127); col[i * 4 + k] = LIN[Math.max(0, Math.min(255, c.col[i * 3 + k] | 0))]; } col[i * 4 + 3] = 255; }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(c.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(c.uv), 2));
    g.setAttribute('color', new THREE.BufferAttribute(col, 4, true)); g.setAttribute('bake', new THREE.BufferAttribute(baked.slice(o, o + n * 4), 4, true)); o += n * 4;
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(c.idx) : new Uint16Array(c.idx), 1)); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, M[c.mat]); m.matrixAutoUpdate = false; m.receiveShadow = true; m.castShadow = !NOCAST.has(c.mat); m.userData = { detail: c.detail, group: c.group, level: c.level, mat: c.mat }; m.name = c.key;
    if (['net', 'mesh', 'glass', 'dirt'].includes(c.mat)) m.renderOrder = c.mat === 'dirt' ? 1 : 2;
    out.push(m); c.p = c.n = c.uv = c.col = c.probe = c.idx = null;
  }
  return out;
}
