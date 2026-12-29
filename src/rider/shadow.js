// Sombra do piloto e da bike no chão: silhueta (cápsulas) desenhada do ponto de vista do sol em 192x192
// e projetada numa malha que acompanha o piso da pista (inclusive no ar: é o altímetro do jogo).
export function createShadow({ THREE, renderer, track, sunDir }) {
  const MAX = 96, NU = 9, NV = 17;
  const rt = new THREE.WebGLRenderTarget(192, 192, { depthBuffer: false });
  const caps = new THREE.InstancedMesh(new THREE.CapsuleGeometry(1, 1, 3, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false, depthTest: false }), MAX);
  caps.frustumCulled = false; caps.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const scene = new THREE.Scene(); scene.add(caps);
  const HALF = 1.55, cam = new THREE.OrthographicCamera(-HALF, HALF, HALF, -HALF, 0.1, 12);
  const g = new THREE.BufferGeometry(), P = new Float32Array(NU * NV * 3), U = new Float32Array(NU * NV * 2), A = new Float32Array(NU * NV), ix = [];
  for (let j = 0; j < NV - 1; j++) for (let i = 0; i < NU - 1; i++) { const a = j * NU + i; ix.push(a, a + 1, a + NU + 1, a, a + NU + 1, a + NU); }
  g.setIndex(ix); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setAttribute('aA', new THREE.BufferAttribute(A, 1));
  const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, side: THREE.DoubleSide, toneMapped: false,
    uniforms: { t: { value: rt.texture }, r: { value: 0.01 }, k: { value: 0.6 } },
    vertexShader: 'attribute float aA; varying vec2 u; varying float a; void main(){ u=uv; a=aA; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform sampler2D t; uniform float r,k; varying vec2 u; varying float a;
      void main(){ float s=texture2D(t,u).r*.16; for(int i=0;i<12;i++){ float f=float(i); s+=texture2D(t,u+r*sqrt((f+.7)/12.)*vec2(cos(f*2.4),sin(f*2.4))).r*.07; }
        vec2 e=smoothstep(vec2(0.),vec2(.06),u)*smoothstep(vec2(1.),vec2(.94),u); gl_FragColor=vec4(.012,.014,.02,s*k*a*e.x*e.y); }` });
  const mesh = new THREE.Mesh(g, mat); mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.layers.set(0);

  const a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), m = new THREE.Matrix4(), sc = new THREE.Vector3();
  const L = new THREE.Vector3(), C = new THREE.Vector3(), rx = new THREE.Vector3(), ry = new THREE.Vector3(), clr = new THREE.Color(), nd = {}, pt = {};
  const vp = new THREE.Matrix4(); let n = 0;
  return {
    mesh, texture: rt.texture,
    begin() { n = 0; },
    // cápsula entre dois pontos do mundo
    seg(x, y, r) {
      if (n >= MAX) return; a.copy(x); b.copy(y); d.subVectors(b, a); const l = d.length() || 1e-4;
      q.setFromUnitVectors(Y, d.divideScalar(l)); m.compose(a.add(b).multiplyScalar(0.5), q, sc.set(r, l / 1 * 1, r)); caps.setMatrixAt(n++, m);
    },
    end(state, inside, on, cabDir) {   // cabDir: dentro do helicóptero só desenha a silhueta; quem recebe a sombra é o piso da cabine
      mesh.visible = on && !cabDir; if (!on) return null;
      caps.count = n; caps.instanceMatrix.needsUpdate = true;
      const p = state.pos, h = state.heading;
      if (cabDir) L.copy(cabDir); else { L.copy(sunDir).lerp(Y, inside).normalize(); L.y = Math.max(L.y, 0.42); L.normalize(); }     // sombra não estica além do quadro
      C.set(p.x, p.y + 0.85, p.z);
      cam.position.copy(C).addScaledVector(L, 5); cam.up.set(Math.sin(h), 0, -Math.cos(h)); cam.lookAt(C); cam.updateMatrixWorld();
      rx.setFromMatrixColumn(cam.matrixWorld, 0); ry.setFromMatrixColumn(cam.matrixWorld, 1);
      const old = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(); renderer.getClearColor(clr);
      renderer.setClearColor(0x000000, 0); renderer.setRenderTarget(rt); renderer.clear(); renderer.render(scene, cam); renderer.setRenderTarget(old); renderer.setClearColor(clr, alpha);
      if (cabDir) return vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      // centro da sombra no chão
      const gy = Number.isFinite(state.groundY) ? state.groundY : p.y, H = Math.max(0, C.y - gy);
      const ox = -L.x / L.y * H, oz = -L.z / L.y * H, ds = ox * Math.sin(h) - oz * Math.cos(h), dl = ox * Math.cos(h) + oz * Math.sin(h);
      const slant = Math.hypot(L.x, L.z) / L.y, sv = 1.35 + slant * 0.9, su = 0.85 + slant * 0.9, cs = state.s + ds, cl = state.lat + dl;
      track.sample(cs, nd); mesh.position.set(nd.x, nd.y, nd.z);
      const menu = state.mode === 'menu' || state.mode === 'drop';
      for (let j = 0, i = 0; j < NV; j++) {
        const s = cs + (j / (NV - 1) * 2 - 1) * sv; track.sample(s, nd); const ch = Math.cos(nd.heading), sh = Math.sin(nd.heading);
        for (let k = 0; k < NU; k++, i++) {
          const l = cl + (k / (NU - 1) * 2 - 1) * su; let x, y, z;
          if (menu) { const v = s - state.s, w = l - state.lat; x = p.x + Math.sin(h) * v + Math.cos(h) * w; y = p.y; z = p.z - Math.cos(h) * v + Math.sin(h) * w; A[i] = state.mode === 'menu' ? 0.8 : 0; }
          else { x = nd.x + ch * l; y = nd.y; z = nd.z + sh * l; A[i] = nd.ground && s > 0 ? Math.max(0, Math.min(1, (nd.width / 2 + 0.15 - Math.abs(l)) / 0.15)) : 0; }
          P[i * 3] = x - mesh.position.x; P[i * 3 + 1] = y + 0.012 - mesh.position.y; P[i * 3 + 2] = z - mesh.position.z;
          d.set(x, y, z).sub(C); U[i * 2] = d.dot(rx) / (2 * HALF) + 0.5; U[i * 2 + 1] = d.dot(ry) / (2 * HALF) + 0.5;
        }
      }
      g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = g.attributes.aA.needsUpdate = true;
      const hh = Math.max(0, state.height || 0);
      mat.uniforms.r.value = 0.006 + Math.min(0.05, hh * 0.006) + inside * 0.045; mat.uniforms.k.value = (0.74 - 0.3 * inside) * Math.max(0.25, 1 - hh * 0.03);
    },
  };
}
