/* ─── render/grassfar.js — a lawn's FAR GRASS as photographs of its own ground cover, lying on the lawn's surface. window.GrassFar
 *
 *   One greenery pipeline (owner 2026-12-10 / 11): real geometry near, then its own photographs — no cards, no levels between. Past the
 *   hand-over a lawn is drawn as PHOTOGRAPHS of a patch of its REAL ground cover (every blade and lawn plant of the look, one grass
 *   chunk wide), taken periodic from a grid of directions (az × viewing heights) and addressed by GROUND POINT: a tiling texture of the
 *   ground a view. The photographs lie ON the lawn's own surface (the turf mesh: its shape, its slopes), blended per pixel by the eye's
 *   direction; the blades stay whole to the hand-over, then thin out tuft by tuft — standing over the photographs — to `reach` × it.
 *   Grown in the sandbox dev/treegen-lab/ (notes: docs/HANDOFF-vegetation-2026-12-09.md § G); the lab runs on THIS file.
 *
 *     DEF                         the dials (px: the hand-over = a patch this wide on screen · res · az · els: the viewing heights, rad ·
 *                                 fade: the blend band, a share of the hand-over distance · reach · tuftFade)
 *     bake(T, R, e, C, cfg, env)  → set { key, C (m), ats [green, dry, in flower, clover], gains, mb, tris, ms } | null — async, sliced:
 *                                 a patch of lawn `e` grown as plain meshes (GRASS.objects { plain } on a SECOND three.js build: plain
 *                                 is a property of the build), merged, photographed a layer a slice. env: { fov, aspect, vh, status }
 *     match(T, R, set, e, cfg, env) → heights — the photographs' light and cover brought to the blades', a viewing height each, in a
 *                                 scene of its own (a lawn of `e`, the lights of env.scene), read from a render target: never the view
 *     material(T, set)            the photographs' material for one surface (its own field map / tint; textures and gains shared)
 *     overlay(T, set, mesh)       → Mesh on `mesh`'s geometry (its top material only), a child of it
 *     tickOpts(set, cam, vh, cfg, matching) → GRASS.tick's options (bladeEnd, bladeFade, steady, tuftFade, noCards)
 *     handOver(set, cam, vh, cfg) → the hand-over distance, m
 *     cull(T, lw, cam, dh, fade, on) the lawn plants of pieces wholly past the photographs' start: hidden (they are in the photographs)
 *     fieldMap(T, lw, box)        the lawn's drifts over box [x0, y0, w, h] mm: R dry · G hue · B flowers · A clover (render/greenery.js)
 *     frame(T, R, scene, cam, view) → tick options | null — THE APP (js/view3d.js, before GRASS.tick): sets baked for the live lawns'
 *                                 looks (one at a time, after the view settled), the overlays on their turf, this frame's uniforms.
 *                                 Photographs show once EVERY live lawn has its set; until then the grass is as before.
 *   WHAT AN EDIT REBUILDS (owner 2026-12-11: "no need to reconstruct a whole landscape each time there is a change in a corner"): a set
 *   belongs to a LOOK (sigOf: the lawn's settings, never its outline, holes or place) - cutting a slab into a lawn, painting a road or a
 *   river over it, moving its points bakes NOTHING: the photographs lie on whatever turf the model builds, and where grass no longer
 *   grows the turf's own tint map (render/turfmatch.js) cuts them. Per lawn only a small drift map, redone when its box changes.
 *   Quality: 'grass.photos' (on; false = the far cards, the comparison switch — to be removed 2027-01) · 'grass.photoMB' (240) ·
 *   'grass.photoPx' · 'grass.photoRes' · 'grass.photoReach' · 'grass.photoGain'. MemLedger 'grassfar'.
 */
(function (root) {
  'use strict';
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const sleep = (ms) => new Promise((q) => setTimeout(q, ms));
  const DEF = { px: 400, res: 160, az: 8, els: [0.035, 0.075, 0.14, 0.26, 0.45, 0.85, 1.5708], fade: 0.9, reach: 3, tuftFade: 0.7, steady: true, drift: true, eye: 1.7 };
  const SETS = new Map(), PKEY = 'grassfar-patch', MKEY = 'grassfar-match';
  const cfgOf = (c) => Object.assign({}, DEF, { px: Q('grass.photoPx', DEF.px), res: Q('grass.photoRes', DEF.res), reach: Q('grass.photoReach', DEF.reach) }, c || {});

  // a SECOND three.js build, never on window: GRASS.objects({ plain }) marks the build it is given (render/grass.js PLAIN)
  let T2p = null;
  function three2() {
    if (!T2p) T2p = fetch('vendor/three/three.min.js').then((r) => { if (!r.ok) throw new Error('three.js: ' + r.status); return r.text(); })
      .then((src) => { const ex = {}; new Function('exports', 'module', 'define', src)(ex, { exports: ex }, undefined); if (!ex.Matrix4) throw new Error('three.js (second build) did not load'); return ex; })
      .catch((e) => { T2p = null; throw e; });
    return T2p;
  }
  // what of a lawn element makes its look (not where it lies)
  const SKIP = { id: 1, pts: 1, holes: 1, storyId: 1, z: 1, label: 1, name: 1, layer: 1, layerId: 1, locked: 1, hidden: 1, groupId: 1 };
  function sigOf(e, C, cfg) { const o = {}; for (const k of Object.keys(e).sort()) if (!SKIP[k]) o[k] = e[k]; const s = JSON.stringify(o); let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h.toString(36) + '|' + Math.round(C) + '|' + cfg.res + '|' + cfg.els.length + '|' + cfg.az; }

  // every visible mesh of a grown lawn → a few merged meshes (one a texture), plant frame z up, metres; only what stands on the square
  // 0…Cm of the larger lawn (a lawn thins towards its own edge), moved to the origin
  function group(T, lws, Cm, ox, oy, noTufts) {
    ox = ox || 0; oy = oy || 0; const inC = (x, y) => x >= ox && x < ox + Cm && y >= oy && y < oy + Cm;
    const B = new Map(), T2 = lws.T2 || T, m4 = new T2.Matrix4(), n3 = new T2.Matrix3(), v = new T2.Vector3(), c = new T2.Color(); let nItems = 0;
    const shown = (o) => { for (let q = o; q; q = q.parent) if (!q.visible) return false; return true; };
    for (const lw of lws) { lw.group.updateMatrixWorld(true); lw.group.traverse((o) => { if (!o.isMesh || !shown(o) || !o.geometry.attributes.position) return; const kind = o.userData && o.userData.kind; if (kind === 'card' || kind === 'cards' || o.userData && o.userData.card || noTufts && kind === 'tuft') return;
      const m = [].concat(o.material)[0] || {}, key = m.map ? m.map.uuid : 'none'; let b = B.get(key); if (!b) { b = { map: m.map || null, color: m.color ? [m.color.r, m.color.g, m.color.b] : [1, 1, 1], alphaTest: m.alphaTest || 0, nv: 0, ni: 0, items: [] }; B.set(key, b); }
      const g = o.geometry, n = o.isInstancedMesh ? o.count : 1, vc = g.attributes.position.count, ic = g.index ? g.index.count : vc; b.nv += vc * n; b.ni += ic * n; b.items.push(o); nItems++; }); }
    const G = new T.Group(); let tris = 0;
    for (const b of B.values()) { if (!b.ni) continue;
      const pos = new Float32Array(b.nv * 3), nor = new Float32Array(b.nv * 3), col = new Float32Array(b.nv * 3), uv = new Float32Array(b.nv * 2), idx = new Uint32Array(b.ni); let ov = 0, oi = 0;
      for (const o of b.items) { const g = o.geometry, gp = g.attributes.position.array, gn = g.attributes.normal ? g.attributes.normal.array : null, ca = g.attributes.color, gc = ca ? ca.array : null, cs = ca ? ca.itemSize : 3, gu = g.attributes.uv ? g.attributes.uv.array : null, gi = g.index ? g.index.array : null, vc = g.attributes.position.count, ic = gi ? gi.length : vc, n = o.isInstancedMesh ? o.count : 1;
        for (let k = 0; k < n; k++) {
          if (o.isInstancedMesh) { o.getMatrixAt(k, m4); m4.premultiply(o.matrixWorld); if (o.instanceColor) o.getColorAt(k, c); else c.setRGB(1, 1, 1); } else { m4.copy(o.matrixWorld); c.setRGB(1, 1, 1); }
          if (o.isInstancedMesh && !inC(m4.elements[12], -m4.elements[14])) continue;
          n3.getNormalMatrix(m4);
          for (let i = 0; i < vc; i++) { const a = (ov + i) * 3; v.set(gp[i * 3], gp[i * 3 + 1], gp[i * 3 + 2]).applyMatrix4(m4); pos[a] = v.x - ox - Cm / 2; pos[a + 1] = -v.z - oy - Cm / 2; pos[a + 2] = v.y;
            if (gn) v.set(gn[i * 3], gn[i * 3 + 1], gn[i * 3 + 2]).applyMatrix3(n3).normalize(); else v.set(0, 1, 0); nor[a] = v.x; nor[a + 1] = -v.z; nor[a + 2] = v.y;
            col[a] = (gc ? gc[i * cs] : 1) * c.r; col[a + 1] = (gc ? gc[i * cs + 1] : 1) * c.g; col[a + 2] = (gc ? gc[i * cs + 2] : 1) * c.b; if (gu) { uv[(ov + i) * 2] = gu[i * 2]; uv[(ov + i) * 2 + 1] = gu[i * 2 + 1]; } }
          if (o.isInstancedMesh) { for (let i = 0; i < ic; i++) idx[oi + i] = (gi ? gi[i] : i) + ov; oi += ic; }
          else for (let i = 0; i + 2 < ic; i += 3) { const a = (gi ? gi[i] : i) + ov, b2 = (gi ? gi[i + 1] : i + 1) + ov, c2 = (gi ? gi[i + 2] : i + 2) + ov;   // (a merged piece of lawn plants: by triangle)
            if (!inC((pos[a * 3] + pos[b2 * 3] + pos[c2 * 3]) / 3 + ox + Cm / 2, (pos[a * 3 + 1] + pos[b2 * 3 + 1] + pos[c2 * 3 + 1]) / 3 + oy + Cm / 2)) continue; idx[oi++] = a; idx[oi++] = b2; idx[oi++] = c2; }
          ov += vc; } }
      if (!oi) continue; b.ni = oi;
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('normal', new T.BufferAttribute(nor, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 3)); geo.setAttribute('uv', new T.BufferAttribute(uv, 2)); geo.setIndex(new T.BufferAttribute(idx.subarray(0, oi), 1));
      let map = null; const sm = b.map, img = sm && sm.image;
      if (img) { map = img.data ? new T.DataTexture(img.data, img.width, img.height, T.RGBAFormat) : (typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) ? new T.CanvasTexture(img) : new T.Texture(img);
        map.flipY = sm.flipY; map.wrapS = sm.wrapS; map.wrapT = sm.wrapT; map.repeat.set(sm.repeat.x, sm.repeat.y); map.offset.set(sm.offset.x, sm.offset.y); map.colorSpace = T.SRGBColorSpace; map.needsUpdate = true; }
      const mat = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, map, alphaTest: map ? (b.alphaTest || 0.5) : 0, roughness: 0.9 }); mat.color.setRGB(b.color[0], b.color[1], b.color[2]);
      G.add(new T.Mesh(geo, mat)); tris += b.ni / 3; }
    G.userData.tris = Math.round(tris); G.userData.meshes = nItems; return G;
  }

  // THE PHOTOGRAPHS: each view (az × viewing height) drawn PERIODIC — the patch with its neighbours, 3 each way: at 2° a ray runs 8 m
  // through 30 cm of grass before it meets the ground — and addressed by GROUND POINT (every vertex slid along the view ray to the
  // ground: an oblique photograph). A layer a slice, the renderer's state put back each time: the view draws in between.
  // ONE array texture for every state's colour (green, dry, in flower, the clover: layers base …), one for the green state's normals:
  // two samplers, not five - the app's materials are at the GPU's 16 units already (the lights' shadow maps, the probes, the clouds)
  const target = (T, res, layers) => { const rt = new T.WebGLArrayRenderTarget(res, res, layers, { depthBuffer: true }); const t = rt.texture; t.wrapS = t.wrapT = T.RepeatWrapping; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.magFilter = T.LinearFilter; t.anisotropy = 16; return rt; };
  async function atlas(T, R, grp, C, cfg, slice, rtA, base, rtN) {
    const A = cfg.az, E = cfg.els.length, bb = new T.Box3().setFromObject(grp), zmax = Math.max(0.05, bb.max.z * 1.05);
    const sc = new T.Scene(), mats = [], camB = new T.Camera();
    const VS = 'uniform vec2 uS; uniform float uC; uniform float uZ; uniform mat3 uvT; varying vec2 vUv; varying vec3 vCol; varying vec3 vN;\nvoid main() { vec3 p = (modelMatrix * vec4(position, 1.0)).xyz; vUv = (uvT * vec3(uv, 1.0)).xy; vCol = color; vN = normal; vec2 g = p.xy - max(p.z, 0.0) * uS; gl_Position = vec4(g / (uC * 0.5), 0.9 - 1.8 * clamp(p.z / uZ, 0.0, 1.0), 1.0); }';
    // (textureLod 0 = the sharpest level: a leaf a few texels wide, read from a blurred level, passed the cut-out whole — a carpet of green squares)
    const FS = 'uniform sampler2D map; uniform float uHasMap; uniform float uCut; uniform float uMode; uniform vec3 uCol; varying vec2 vUv; varying vec3 vCol; varying vec3 vN;\nvoid main() { vec4 t = uHasMap > 0.5 ? textureLod(map, vUv, 0.0) : vec4(1.0); if (t.a < max(uCut, 0.5)) discard; vec3 n = normalize(vN); if (n.z < 0.0) n = -n;\n if (uMode < 0.5) gl_FragColor = vec4(pow(max(t.rgb * vCol * uCol, vec3(0.0)), vec3(1.0 / 2.2)), 1.0); else gl_FragColor = vec4(n * 0.5 + 0.5, 1.0); }';
    for (const m of grp.children) { const m0 = m.material, map = m0.map; if (map) map.updateMatrix();
      const bm = new T.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, vertexColors: true, side: T.DoubleSide, uniforms: { uS: { value: new T.Vector2() }, uC: { value: C }, uZ: { value: zmax }, uvT: { value: map ? map.matrix : new T.Matrix3() }, map: { value: map }, uHasMap: { value: map ? 1 : 0 }, uCut: { value: map ? (m0.alphaTest || 0.5) : 0 }, uMode: { value: 0 }, uCol: { value: m0.color.clone() } } }); mats.push(bm);
      for (let dx = -3; dx <= 3; dx++) for (let dy = -3; dy <= 3; dy++) { const q = new T.Mesh(m.geometry, bm); q.position.set(dx * C, dy * C, 0); q.frustumCulled = false; q.updateMatrixWorld(true); sc.add(q); } }
    const cc = new T.Color();
    for (let e = 0; e < E; e++) for (let a = 0; a < A; a++) {
      const keep = { rt: R.getRenderTarget(), ca: R.getClearAlpha(), ac: R.autoClear, sh: R.shadowMap.enabled, tm: R.toneMapping }; R.getClearColor(cc); R.autoClear = true; R.shadowMap.enabled = false; R.toneMapping = T.NoToneMapping;
      const el = cfg.els[e], az = a / A * Math.PI * 2, fz = Math.max(0.02, Math.sin(el)), sx = Math.cos(el) * Math.cos(az) / fz, sy = Math.cos(el) * Math.sin(az) / fz;
      for (const m of mats) m.uniforms.uS.value.set(sx, sy);
      for (const m of mats) m.uniforms.uMode.value = 0; R.setRenderTarget(rtA, base + e * A + a); R.setClearColor(0x000000, 0); R.clear(); R.render(sc, camB);
      if (rtN) { for (const m of mats) m.uniforms.uMode.value = 1; R.setRenderTarget(rtN, e * A + a); R.setClearColor(0x8080ff, 0); R.clear(); R.render(sc, camB); }
      R.setRenderTarget(keep.rt); R.setClearColor(cc, keep.ca); R.autoClear = keep.ac; R.shadowMap.enabled = keep.sh; R.toneMapping = keep.tm;
      if (slice) await slice(); }
    for (const m of mats) m.dispose();
    return { base, A, E };
  }

  // the lawn's drifts as a map over a box (mm, the lawn's own frame): the SAME functions that place and colour the blades and the plants
  function fieldMap(T, lw, box, n) {
    const GR = root.GREENERY; n = n || (Math.max(box[2], box[3]) > 60000 ? 512 : 256); const d = new Uint8Array(n * n * 4), sp = Math.max(0, Math.min(1, +lw.flowerSpread || 0));
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = box[0] + (i + 0.5) / n * box[2], y = box[1] + (j + 0.5) / n * box[3], o = (j * n + i) * 4;
      d[o] = 255 * GR.dryAt(lw, x, y); d[o + 1] = 127.5 + 127.5 * GR.hueAt(lw, x, y); d[o + 2] = 255 * Math.min(1, (sp + (1 - sp) * GR.patchAt(lw, x, y)) / 1.6); d[o + 3] = 255 * Math.min(1, GR.cloverAt(lw, x, y)); }
    const tex = new T.DataTexture(d, n, n, T.RGBAFormat); tex.minFilter = tex.magFilter = T.LinearFilter; tex.generateMipmaps = false; tex.premultiplyAlpha = false; tex.needsUpdate = true;
    return { tex, box: box.map((x) => x / 1000), mb: n * n * 4 / 1048576 };
  }

  // THE MATERIAL: a transparent layer on the lawn's own surface. The ground point (world x, −z) picks the patch cell — each cell turned
  // by quarters, by its hash — and the photograph's texel; the eye's direction picks the 4 views round it. No gloss of its own (a
  // photograph lying on the ground shone like a wet floor toward a high sun — a light no gain takes away).
  function material(T, set) {
    const at = set.ats[0], ats = set.ats, n = set.els.length, off = (i) => (ats[i] ? ats[i].base : 0);
    const mat = new T.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const U = { uPA: { value: set.rtA.texture }, uPN: { value: set.rtN.texture }, uPSo: { value: new T.Vector3(off(1), off(2), off(3)) }, uPCk: { value: new T.Vector2(ats[3] ? 1 : 0, 1 / Math.max(0.15, set.cloverW || 1)) },
      uPH: { value: 1e9 }, uPHf: { value: 0.3 }, uPGn: { value: set.gains }, uPEl: { value: set.els }, uPG: { value: new T.Vector4(at.A, at.E, set.gainK == null ? 1 : set.gainK, set.C) },
      uPF: { value: null }, uPFb: { value: new T.Vector4(0, 0, 1, 1) }, uPFs: { value: new T.Vector4(1, 0, ats[1] ? 1 : 0, ats[2] ? 1 : 0) }, uPY: { value: new T.Color('#8e9a44') },
      uPT: { value: null }, uPTb: { value: new T.Vector4(0, 0, 1, 1) }, uPTo: { value: 0 } };   // (uPFs: · drifts on · has a dry state · has a flower state; uPT: where grass grows — the turf's tint, render/turfmatch.js)
    mat.userData.U = U; mat.userData.grassFar = true;
    mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vPW;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
    vPW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    vPW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif`);
      sh.fragmentShader = `precision highp sampler2DArray; uniform sampler2DArray uPA; uniform sampler2DArray uPN; uniform vec3 uPSo; uniform vec2 uPCk; uniform float uPH; uniform float uPHf; uniform vec4 uPGn[${n}]; uniform float uPEl[${n}]; uniform sampler2D uPF; uniform vec4 uPFb; uniform vec4 uPFs; uniform vec3 uPY; uniform vec4 uPG; uniform sampler2D uPT; uniform vec4 uPTb; uniform float uPTo; varying vec3 vPW;
vec2 pGx; vec2 pGy; vec2 pYaw;
vec4 pTap(sampler2DArray t, vec2 uv, vec4 L, vec2 f) { return mix(mix(textureGrad(t, vec3(uv, L.x), pGx, pGy), textureGrad(t, vec3(uv, L.y), pGx, pGy), f.x), mix(textureGrad(t, vec3(uv, L.z), pGx, pGy), textureGrad(t, vec3(uv, L.w), pGx, pGy), f.x), f.y); }
` + sh.fragmentShader
        .replace('#include <map_fragment>', `
    vec2 pXY = vec2(vPW.x, -vPW.z) / uPG.w, pCell = floor(pXY), pLoc = fract(pXY) - 0.5;
    float pQ = floor(fract(sin(dot(pCell, vec2(127.1, 311.7))) * 43758.5453) * 4.0);
    pYaw = pQ < 0.5 ? vec2(1.0, 0.0) : pQ < 1.5 ? vec2(0.0, 1.0) : pQ < 2.5 ? vec2(-1.0, 0.0) : vec2(0.0, -1.0);
    vec2 pUv = vec2(pYaw.x * pLoc.x + pYaw.y * pLoc.y, pYaw.x * pLoc.y - pYaw.y * pLoc.x) + 0.5;
    { vec2 gx = dFdx(pXY), gy = dFdy(pXY); pGx = vec2(pYaw.x * gx.x + pYaw.y * gx.y, pYaw.x * gx.y - pYaw.y * gx.x); pGy = vec2(pYaw.x * gy.x + pYaw.y * gy.y, pYaw.x * gy.y - pYaw.y * gy.x); }
    vec3 pV = normalize(cameraPosition - vPW); pV = vec3(pV.x, -pV.z, pV.y); pV = vec3(pYaw.x * pV.x + pYaw.y * pV.y, pYaw.x * pV.y - pYaw.y * pV.x, pV.z);
    float pAz = atan(pV.y, pV.x) / 6.2831853 * uPG.x, pA0 = floor(pAz);
    float pEl = asin(clamp(pV.z, 0.0, 1.0)), pE0 = 0.0, pFe = 0.0;
    for (int i = 0; i < ${n - 1}; i++) if (pEl >= uPEl[i]) { pE0 = float(i); pFe = clamp((pEl - uPEl[i]) / (uPEl[i + 1] - uPEl[i]), 0.0, 1.0); }
    vec2 pF = vec2(pAz - pA0, pFe); vec4 pL = vec4(mod(pA0, uPG.x) + pE0 * uPG.x, mod(pA0 + 1.0, uPG.x) + pE0 * uPG.x, 0.0, 0.0); pL.zw = pL.xy + uPG.x;
    vec4 pFd = uPFs.y > 0.5 ? texture2D(uPF, (vec2(vPW.x, -vPW.z) - uPFb.xy) / uPFb.zw) : vec4(0.0, 0.5, 0.0, 0.3);
    vec4 pC = pTap(uPA, pUv, pL, pF);
    if (uPFs.z > 0.5 && pFd.r > 0.004) pC = mix(pC, pTap(uPA, pUv, pL + uPSo.x, pF), pFd.r);
    if (uPFs.w > 0.5) pC = mix(pC, pTap(uPA, pUv, pL + uPSo.y, pF), uPFs.y > 0.5 ? min(1.0, pFd.b * 1.6) : 0.5);
    if (uPCk.x > 0.5) pC += (1.0 - pC.a) * pTap(uPA, pUv, pL + uPSo.z, pF) * min(1.0, pFd.a * uPCk.y);
    vec3 pRgb = pow(pC.rgb / max(pC.a, 1e-3), vec3(2.2)); float pH = pFd.g * 2.0 - 1.0;
    pRgb = pH > 0.0 ? mix(pRgb, uPY, pH * 0.45) : pRgb * (1.0 + pH * 0.35);
    { int pEi = int(pE0); vec4 pG = mix(uPGn[pEi], uPGn[pEi + 1], pF.y); pRgb *= pG.rgb * uPG.z; pC.a = 1.0 - pow(1.0 - min(pC.a, 0.999), pG.w); }
    if (uPTo > 0.5) pC.a *= texture2D(uPT, (vec2(vPW.x * 1000.0, -vPW.z * 1000.0) - uPTb.xy) / uPTb.zw).a;
    diffuseColor.rgb *= pRgb; diffuseColor.a *= pC.a * (uPH > 1e8 ? 0.0 : smoothstep(uPH * (1.0 - uPHf * 0.5), uPH * (1.0 + uPHf * 0.5), distance(cameraPosition, vPW)));`)
        .replace('#include <normal_fragment_maps>', `
    { vec4 pN4 = pTap(uPN, pUv, pL, pF);
      vec3 pN = normalize(pN4.rgb / max(pN4.a, 1e-3) * 2.0 - 1.0 + vec3(0.0, 0.0, 1e-4)); pN = vec3(pYaw.x * pN.x - pYaw.y * pN.y, pYaw.y * pN.x + pYaw.x * pN.y, pN.z);
      normal = normalize(mat3(viewMatrix) * vec3(pN.x, pN.z, -pN.y)); }`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n    reflectedLight.directSpecular = vec3(0.0); reflectedLight.indirectSpecular = vec3(0.0);'); };
    mat.customProgramCacheKey = () => 'grassfar-2-' + n; return mat;
  }
  let HID = null;
  function overlay(T, set, mesh, mat) {
    mat = mat || material(T, set); if (!HID) { HID = new T.MeshBasicMaterial({ visible: false }); }
    const ov = new T.Mesh(mesh.geometry, Array.isArray(mesh.material) ? mesh.material.map((m, i) => (i === 0 ? mat : HID)) : mat);   // (the top only — material 0, the turf)
    ov.userData = { grassFar: true, set: set.key }; ov.raycast = () => {}; ov.castShadow = false; ov.receiveShadow = true; ov.renderOrder = 2; ov.frustumCulled = mesh.frustumCulled; ov.matrixAutoUpdate = false; ov.visible = false;
    mesh.add(ov); ov.updateMatrixWorld(true); return ov;
  }

  // the look's patch: grown as plain meshes on the second build, photographed here — once a look + chunk width + frame size
  let busy = false, status = '';
  const say = (env, s) => { status = s; if (env && env.status) env.status(s); };
  async function bake(T, R, e0, C, cfg, env) {
    cfg = cfgOf(cfg); env = env || {}; const G = root.GRASS, key = env.key || sigOf(e0, C, cfg); if (SETS.has(key)) return SETS.get(key);
    if (busy || !G || !R.capabilities || R.capabilities.isWebGL2 === false) return null;
    busy = true; const t0 = performance.now(), set = { key, C: C / 1000, ats: [], els: cfg.els.slice(), gains: cfg.els.map(() => new T.Vector4(1, 1, 1, 1)), gainK: Q('grass.photoGain', 1), cloverW: 1, ms: 0, tris: 0, mb: 0, matched: null, worst: 0 };
    let last = performance.now(); const slice = async () => { set.worst = Math.max(set.worst, performance.now() - last); await sleep(0); last = performance.now(); };
    try {
      say(env, 'far grass: growing a patch of the real ground cover…'); await sleep(30); last = performance.now();
      const T2 = await three2(); last = performance.now();
      // THE DRIFTS: the same patch (same seed = the same tufts) in three states — green · dry · in flower — none with the field's own
      // drift in it; the material blends them per pixel by the field's map, as the blades are placed. CLOVER is a layer of its own —
      // the clover alone, grown where it is thickest — drawn UNDER the patch by the field's clover map.
      const NOPL = { weeds: 0, dandelions: 0, flowers: 0, leaves: 0, tussocks: 0, seedheads: 0, ferns: 0, herbs: 0, sedges: 0, shrubs: 0 };
      const STATES = [{ dry: 0, hue: 0, flowers: 0, clover: 0 }, { dry: 1, hue: 0, flowers: 0, clover: 0 }, { dry: 0, hue: 0, flowerSpread: 1, clover: 0 }, Object.assign({ dry: 0, hue: 0 }, NOPL)], NAMES = ['green', 'dry', 'in flower', 'the clover'];
      const sd = (e0.seed || 3) + 11, cw = (i, j) => { let w = 0; for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) w += Math.min(1, root.GREENERY.cloverAt({ seed: sd }, (i + (a + 0.5) / 5) * C, (j + (b + 0.5) / 5) * C)); return w / 25; };
      let site = [0, 0, 0]; if (+e0.clover > 0) for (let i = -8; i <= 8; i++) for (let j = -8; j <= 8; j++) { const w = cw(i, j); if (w > site[2]) site = [i, j, w]; }
      set.cloverW = site[2]; const fov = env.fov || 50, vh = env.vh || 1080, has = [true, +e0.dry > 0, +e0.flowers > 0, site[2] > 0.15], L = cfg.az * cfg.els.length, nS = has.filter(Boolean).length; let base = 0;
      set.rtA = target(T, cfg.res, L * nS); set.rtN = target(T, cfg.res, L); set.mb = (L * nS + L) * cfg.res * cfg.res * 4 * 1.34 / 1048576;
      for (let si = 0; si < 4; si++) {
        if (!has[si]) { set.ats.push(null); continue; }
        const ox = si === 3 ? site[0] * C : 0, oy = si === 3 ? site[1] * C : 0, raw = JSON.parse(JSON.stringify(e0)); delete raw.holes;
        const e = Object.assign(raw, STATES[si], { id: 'grassfar-' + key + '-' + si, type: 'lawn', storyId: 's', z: 0, seed: (e0.seed || 3) + 11, pts: [{ x: ox - C, y: oy - C }, { x: ox + 2 * C, y: oy - C }, { x: ox + 2 * C, y: oy + 2 * C }, { x: ox - C, y: oy + 2 * C }] });
        const model = { stories: [{ id: 's', elevation: 0 }], elements: [e], materials: [] }; Object.defineProperty(e, '__model', { value: model, enumerable: false });
        G.objects(T2, model, { plain: true, key: PKEY });
        // WHERE THE GRASS IS GROWN FROM: the grass thins and changes its tufts by their size on screen, ring by ring round the eye — so
        // from eye height at the hand-over distance: the grass as it is just before the photographs take over.
        const hd = Math.max(3, (C / 1000) * (vh / (2 * Math.tan(fov * Math.PI / 360))) / 400);
        const c2 = new T2.PerspectiveCamera(fov, env.aspect || 1.5, 0.05, 500); c2.position.set((ox + C / 2) / 1000 + hd, cfg.eye, -(oy + C / 2) / 1000); c2.lookAt((ox + C / 2) / 1000, 0, -(oy + C / 2) / 1000); c2.updateMatrixWorld(); c2.updateProjectionMatrix();
        for (let i = 0; i < 80; i++) { if (!G.tick(T2, c2, { key: PKEY, all: true, budget: 4e6, dmul: 1, ring: 1, noCards: true })) break; await slice(); }
        // (the photographs of the lawn plants load on their own: wait for them)
        const live = G.live(PKEY), maps = new Set(); for (const lw of live) lw.group.traverse((o) => { const m = o.isMesh && [].concat(o.material)[0]; if (m && m.map) maps.add(m.map); });
        for (let i = 0; i < 80 && [...maps].some((m) => !m.image || (m.image.complete === false)); i++) await sleep(60);
        last = performance.now(); live.T2 = T2; const grp = group(T, live, C / 1000, ox / 1000, oy / 1000, si === 3); try { G.release(T2, PKEY); } catch (er) { /* nothing live */ }
        await slice();
        if (!grp.children.length) { if (si) { set.ats.push(null); base += L; continue; } throw new Error('the patch grew nothing'); }
        say(env, 'far grass: photographing the patch, ' + NAMES[si] + ' (' + grp.userData.tris.toLocaleString() + ' triangles)…');
        const at1 = await atlas(T, R, grp, C / 1000, cfg, slice, set.rtA, base, si === 0 ? set.rtN : null); base += L; set.ats.push(at1); set.tris += grp.userData.tris;
        for (const x of grp.children) { x.geometry.dispose(); if (x.material.map) x.material.map.dispose(); x.material.dispose(); }
      }
      set.ms = Math.round(performance.now() - t0); set.worst = Math.round(set.worst); SETS.set(key, set); say(env, ''); return set;
    } catch (er) { say(env, 'far grass: ' + er.message); console.warn('[grassfar]', er); if (set.rtA) set.rtA.dispose(); if (set.rtN) set.rtN.dispose(); return null; } finally { busy = false; }
  }

  const handOver = (set, cam, vh, cfg) => { const px = (cfg && cfg.px) || DEF.px; return px >= 1e6 ? 0.01 : px <= 0 ? 1e9 : set.C * (vh / (2 * Math.tan(cam.fov * Math.PI / 360))) / px; };
  // the blades stay whole to the hand-over, then thin out — tuft by tuft, standing over the photographs — to reach × that distance;
  // matching: they END in a narrow band at the hand-over (the photographs are measured against the blades whole just before it)
  function tickOpts(set, cam, vh, cfg, matching) {
    cfg = cfg || DEF; const dh = handOver(set, cam, vh, cfg), rc = matching ? 1 : Math.max(1, +cfg.reach || 1);
    return { bladeEnd: rc > 1 ? dh * (1 + rc) / 2 : dh, bladeFade: rc > 1 ? 2 * (rc - 1) / (rc + 1) : (matching ? 0.3 : cfg.fade), steady: cfg.steady !== false, tuftFade: cfg.steady !== false ? cfg.tuftFade : 0, noCards: true, widen: cfg.widen != null ? cfg.widen : undefined };
  }
  // the lawn plants of the pieces and blocks wholly past the photographs' start go (they are in the photographs)
  function cull(T, lw, cam, dh, fade, on) {
    const lim = dh * (1.05 + fade / 2), C = lw.C / 1000, top = (lw.top || 0) / 1000;
    for (const g of lw.group.children) { const u = g.userData; if (!u || !u.block) continue;
      if (!u.gfS) { u.gfS = new T.Sphere(); new T.Box3().setFromObject(g).getBoundingSphere(u.gfS); }
      const hid = on && cam.position.distanceTo(u.gfS.center) - u.gfS.radius * 0.6 > lim; if (hid) { if (g.visible) { g.visible = false; u.gfHid = true; } } else if (u.gfHid) { g.visible = true; u.gfHid = false; } }
    for (const [k, ch] of lw.chunks) { if (!ch.mesh) continue; const i = k.indexOf(','), cx = (+k.slice(0, i) + 0.5) * C, cy = (+k.slice(i + 1) + 0.5) * C;
      const dx = cam.position.x - cx, dy = cam.position.y - top - 0.2, dz = cam.position.z + cy, far = on && Math.sqrt(dx * dx + dy * dy + dz * dz) - C * 0.75 > lim;
      if (far) { if (ch.mesh.visible) { ch.mesh.visible = false; ch.gfHid = true; } } else if (ch.gfHid) { ch.mesh.visible = true; ch.gfHid = false; } }
  }

  // THE PHOTOGRAPHS' LIGHT AND COVER BROUGHT TO THE BLADES', A VIEWING HEIGHT EACH. In a scene of its own: a lawn of the look, the
  // lights of env.scene, the photographs on a plane — drawn into a render target the view's height tall (the hand-over is a size on
  // screen) and read back there (linear light; a hidden tab's canvas reads stale). Cover first (the same view over a white and a
  // black ground: 1 − (white − black) = the share the grass hides; the photographs' alpha gets an exponent a height), then the light
  // (a gain a channel). From the highest height DOWN, each starting from the one above; the two lowest (2°, 4° — everything past
  // ~13 m seen standing) from a standing eye at the distance that height is seen from, against blades drawn that far.
  async function match(T, R, set, e0, cfg, env) {
    cfg = cfgOf(cfg); env = env || {}; const G = root.GRASS; if (busy || !set || !G) return null;
    busy = true; const fov = env.fov || 50, vh = Math.max(240, Math.min(2160, env.vh || 1080)), W = 192, WF = Math.max(W, Math.round(vh * Math.min(2.4, env.aspect || 1.6))), S = 130000, out = [];   // (the target as wide as the view: the grass budgets what it draws by what is in view - a narrow one drew denser blades than the view has)
    const sc = new T.Scene(), cam = new T.PerspectiveCamera(fov, WF / vh, 0.05, 600), FL = !!(R.extensions && R.extensions.has && R.extensions.has('EXT_color_buffer_float')), rt = new T.WebGLRenderTarget(WF, vh, FL ? { type: T.FloatType } : {}), y0 = Math.round(vh * 0.455), hs = Math.max(2, Math.round(vh * 0.045)), buf = FL ? new Float32Array(W * hs * 4) : new Uint8Array(W * hs * 4), BK = FL ? 255 : 1;   // (a float target where the GPU has one: sunlit tips are over 1, a byte clips them and the photographs come out dark)
    const LK = FL ? 1 : 1.5;   // (bytes: the lights x 1.5, both shots alike - lit grass is ~10 / 255 in linear light, coarse to divide; x 4 clipped the sunlit tips)
    let sunDir = new T.Vector3(0.5, 0.6, 0.4).normalize(); const suns = [];
    if (env.scene) { sc.environment = env.scene.environment || null; if ('environmentIntensity' in sc && 'environmentIntensity' in env.scene) sc.environmentIntensity = env.scene.environmentIntensity * LK;
      env.scene.traverse((o) => { if (!o.isLight || !o.visible) return;
        if (o.isDirectionalLight) { const d = o.getWorldPosition(new T.Vector3()).sub(o.target.getWorldPosition(new T.Vector3())).normalize(), l = new T.DirectionalLight(o.color, o.intensity * LK); l.position.copy(d).multiplyScalar(80); if (o.castShadow) { l.castShadow = true; l.shadow.mapSize.set(2048, 2048); Object.assign(l.shadow.camera, { left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 200 }); l.shadow.bias = o.shadow.bias; l.shadow.normalBias = o.shadow.normalBias; sunDir = d; suns.push(l); } sc.add(l); sc.add(l.target); }
        else if (o.isHemisphereLight || o.isAmbientLight) { const c = o.clone(false); c.intensity *= LK; sc.add(c); } }); }
    else { sc.add(new T.HemisphereLight(0xbfd4ff, 0x4a4030, 0.9 * LK)); const l = new T.DirectionalLight(0xfff1dc, 3.2 * LK); l.position.copy(sunDir).multiplyScalar(80); sc.add(l); }
    const gm = new T.MeshStandardMaterial({ color: env.ground || 0x2a3518, roughness: 1 }), gW = new T.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }), gK = new T.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: false });
    const ground = new T.Mesh(new T.PlaneGeometry(S / 1000 * 3, S / 1000 * 3), gm); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; sc.add(ground);
    const raw = JSON.parse(JSON.stringify(e0)); delete raw.holes; const h = S / 2;
    const e = Object.assign(raw, { id: 'grassfar-match-' + set.key, type: 'lawn', storyId: 's', z: 0, pts: [{ x: -h, y: -h }, { x: h, y: -h }, { x: h, y: h }, { x: -h, y: h }] });
    const model = { stories: [{ id: 's', elevation: 0 }], elements: [e], materials: [] }; Object.defineProperty(e, '__model', { value: model, enumerable: false });
    const objs = G.objects(T, model, { key: MKEY }) || []; for (const x of objs) sc.add(x);
    const pm = material(T, set), plane = new T.Mesh(new T.PlaneGeometry(S / 1000, S / 1000), pm); plane.rotation.x = -Math.PI / 2; plane.position.y = 0.012; plane.renderOrder = 2; plane.receiveShadow = true; sc.add(plane);
    const U = pm.userData.U, gains = set.gains, dhS = set.C * (vh / (2 * Math.tan(fov * Math.PI / 360))) / 400, az = Math.atan2(sunDir.z, sunDir.x) + Math.PI / 2;
    const cc = new T.Color(), keep = { rt: R.getRenderTarget(), ca: R.getClearAlpha(), ac: R.autoClear }; R.getClearColor(cc);
    const draw = () => { R.autoClear = true; R.setRenderTarget(rt); R.setClearColor(0x000000, 1); R.clear(); R.render(sc, cam); R.setRenderTarget(keep.rt); R.setClearColor(cc, keep.ca); R.autoClear = keep.ac; };
    const mean = () => { R.readRenderTargetPixels(rt, Math.floor((WF - W) / 2), y0, W, hs, buf); const m = [0, 0, 0]; for (let i = 0; i < buf.length; i += 4) { m[0] += buf[i]; m[1] += buf[i + 1]; m[2] += buf[i + 2]; } return m.map((x) => x * BK / (buf.length / 4)); };   // (a thin strip under the aim: 2° of viewing height)
    let bpx = 400; const lawns = () => G.live(MKEY);
    const shot = async (asPatch) => {
      for (const x of objs) x.visible = !asPatch; plane.visible = asPatch; U.uPH.value = asPatch ? 0.01 : 1e9; U.uPHf.value = 0.3;
      if (!asPatch) { let calm = 0; const o = Object.assign(tickOpts(set, cam, vh, { px: bpx, steady: env.steady === true, tuftFade: cfg.tuftFade, fade: 0.3 }, true), { key: MKEY }); for (let i = 0; i < 200 && calm < 4; i++) { let more = false; try { more = !!G.tick(T, cam, o); } catch (er) { more = false; } calm = more ? 0 : calm + 1; if (i % 3 === 2) await sleep(8); } }
      draw(); return mean(); };
    const cover = async (asPatch) => { ground.material = gW; const w = await shot(asPatch); ground.material = gK; const k = await shot(asPatch); ground.material = gm; return Math.max(0.005, Math.min(0.995, 1 - ((w[0] - k[0]) + (w[1] - k[1]) + (w[2] - k[2])) / 765)); };
    try {
      for (const g of gains) g.set(1, 1, 1, 1); const low = [], n = set.els.length;
      for (let ei = n - 1; ei >= 0; ei--) { const lo = set.els[ei] < 0.13, dLo = cfg.eye / Math.sin(set.els[ei]); if (lo && dLo > S / 1000 * 0.45) { low.push(ei); continue; }
        // (the low heights are the FAR field: a view's fine shadow map does not reach it - blade on blade shadow there made the reference, and so the photographs, ~18 % dark)
        for (const l of suns) l.castShadow = !lo;
        if (ei < n - 1) gains[ei].copy(gains[ei + 1]); bpx = lo ? 400 * dhS / (dLo * 1.6) : 400;
        const el = Math.min(1.45, set.els[ei]), dist = lo ? dLo : Math.max(1, dhS * 0.85), ty = lo ? 0 : 0.1, u = gains[ei];
        cam.position.set(Math.cos(az) * Math.cos(el) * dist, ty + Math.sin(el) * dist, Math.sin(az) * Math.cos(el) * dist); cam.lookAt(0, ty, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
        const cA = await cover(false); let cB = 0;
        for (let pass = 0; pass < 4; pass++) { cB = await cover(true); const f = Math.max(0.5, Math.min(2, Math.log(1 - cA) / Math.log(1 - cB))); u.w = Math.max(0.2, Math.min(6, u.w * f)); if (Math.abs(f - 1) < 0.03) break; }
        cB = await cover(true);
        const A = await shot(false); let B = null;
        for (let pass = 0; pass < 6; pass++) { B = await shot(true); const g = [0, 1, 2].map((c) => Math.max(0.25, Math.min(2.5, Math.max(0.5, A[c]) / Math.max(0.5, B[c])))); u.x = Math.max(0.02, Math.min(4, u.x * g[0])); u.y = Math.max(0.02, Math.min(4, u.y * g[1])); u.z = Math.max(0.02, Math.min(4, u.z * g[2])); if (Math.max(Math.abs(g[0] - 1), Math.abs(g[1] - 1), Math.abs(g[2] - 1)) < 0.02) break; }
        B = await shot(true);
        out.push({ el: +el.toFixed(2), blades: A.map(Math.round), patches: B.map(Math.round), cover: [+cA.toFixed(2), +cB.toFixed(2)], k: +u.w.toFixed(2), gain: [u.x, u.y, u.z].map((x) => +x.toFixed(2)) }); }
      const e0i = set.els.findIndex((x) => x >= 0.13); for (const ei of low) gains[ei].copy(gains[e0i]);
      out.reverse(); set.matched = { heights: out, gain: out.map((o) => o.gain.join('/')), sun: [sunDir.x, sunDir.y, sunDir.z].map((x) => +x.toFixed(2)) }; return set.matched;
    } catch (er) { console.warn('[grassfar] match', er); return null; } finally {
      R.setRenderTarget(keep.rt); R.setClearColor(cc, keep.ca); R.autoClear = keep.ac;
      try { G.release(T, MKEY); } catch (er) { /* nothing live */ }
      rt.dispose(); pm.dispose(); plane.geometry.dispose(); ground.geometry.dispose(); gm.dispose(); gW.dispose(); gK.dispose(); sc.traverse((o) => { if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose(); });
      busy = false; if (env.after) env.after(); }
  }

  function drop(key) { const s = SETS.get(key); if (!s) return; s.rtA.dispose(); s.rtN.dispose(); SETS.delete(key); }

  // ── THE APP: js/view3d.js calls frame() before GRASS.tick ────────────────────────────────────────────────────────────────────
  const APP = { sig: '', turf: [], per: new Map(), since: 0, lightWant: '', lightAt: 0, shown: false, failed: new Set() };
  const lightSig = (scene) => { let s = ''; scene.traverse((o) => { if (o.isDirectionalLight && o.visible && o.castShadow) { const p = o.position, t = o.target.position; s += [p.x - t.x, p.y - t.y, p.z - t.z].map((x) => Math.round(x * 4)).join() + '|' + o.color.getHex() + '|' + Math.round(o.intensity * 20); } }); return s; };
  function hide(T, cam) { if (!APP.shown) return; APP.shown = false; for (const p of APP.per.values()) { for (const ov of p.ovs) ov.visible = false; if (p.lw && cam) cull(T, p.lw, cam, 0, 0, false); } }
  function frame(T, R, scene, cam, view) {
    const G = root.GRASS; if (!G || !T || !R || !scene || !cam || !cam.isPerspectiveCamera) return null;
    if (Q('grass.photos', true) === false || Q('grass.on', true) === false || (root.LoadGuard && root.LoadGuard.safe > 0)   /* (a number, not a function: calling it threw on every frame of a safe-mode visit, 2026-12-11) */ || !R.capabilities || R.capabilities.isWebGL2 === false) { hide(T, cam); return null; }
    const lws = G.live(T).filter((l) => l && l.e && l.C && l.group); if (!lws.length) { hide(T, cam); return null; }
    const cfg = cfgOf(), vh = (R.domElement && R.domElement.height) || 1080, now = performance.now();
    const sig = (root.View3D ? root.View3D.rebuilds : 0) + '|' + scene.children.length + '|' + lws.map((l) => l.e.id).join();
    if (sig !== APP.sig) { APP.sig = sig; APP.since = now; const ids = new Set(lws.map((l) => l.e.id)); APP.turf = [];
      scene.traverse((o) => { const u = o.isMesh && o.userData; if (!u || u.type !== 'lawn' || u.grass || u.gf || u.grassFar) return; const id = String(u.ownerId || u.id || '').split('#')[0]; if (ids.has(id)) APP.turf.push([o, id]); });
      for (const [id, p] of APP.per) if (!ids.has(id)) { if (p.fm) p.fm.tex.dispose(); if (p.mat) p.mat.dispose(); APP.per.delete(id); } }
    let all = true, first = null;
    for (const lw of lws) { const key = sigOf(lw.e, lw.C, cfg), set = SETS.get(key); let p = APP.per.get(lw.e.id); if (!p || p.key !== key) { if (p) { if (p.mat) p.mat.dispose(); for (const ov of p.ovs) if (ov.parent) ov.parent.remove(ov); } p = { key, ovs: [], mat: null, fm: p && p.fm || null, lw }; APP.per.set(lw.e.id, p); } p.lw = lw;
      if (!set || !set.matched) { all = false;
        if (!busy && !APP.failed.has(key) && now - APP.since > 1500) {                               // (after the view settled: architecture > terrain > vegetation > decor)
          let mb = 0; for (const s of SETS.values()) mb += s.mb;
          const env = { fov: cam.fov, aspect: cam.aspect, vh, scene, after: () => { if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); } };
          if (!set) { if (mb > Q('grass.photoMB', 240)) APP.failed.add(key); else bake(T, R, lw.e, lw.C, cfg, env).then((s) => { if (!s) APP.failed.add(key); env.after(); }); }
          else { set.lightSig = lightSig(scene); match(T, R, set, lw.e, cfg, env).then((m) => { if (!m) APP.failed.add(key); }); }
        }
        continue; }
      if (!first) first = set; }
    if (!all || !first) { hide(T, cam); return null; }
    // the light moved (the hour, the sun): each look's gains are measured again — once it has stood still a moment, one look a turn
    { const ls = lightSig(scene); if (APP.lightWant !== ls) { APP.lightWant = ls; APP.lightAt = now; }
      else if (!busy && now - APP.lightAt > 800) for (const lw of lws) { const set = SETS.get(sigOf(lw.e, lw.C, cfg)); if (set.lightSig === ls) continue; set.lightSig = ls;
        match(T, R, set, lw.e, cfg, { fov: cam.fov, aspect: cam.aspect, vh, scene, after: () => { if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); } }); break; } }
    const dh = handOver(first, cam, vh, cfg); APP.shown = true;
    for (const [o, id] of APP.turf) { const p = APP.per.get(id), set = p && SETS.get(p.key); if (!p || !set || !o.parent) continue; let ov = o.children.find((c) => c.userData && c.userData.grassFar);
      if (!p.mat) p.mat = material(T, set);
      if (!ov || ov.userData.set !== set.key) { if (ov) o.remove(ov); ov = overlay(T, set, o, p.mat); p.ovs = p.ovs.filter((x) => x.parent); p.ovs.push(ov); }
      ov.visible = o.visible; }
    for (const p of APP.per.values()) { const set = SETS.get(p.key), lw = p.lw, u = p.mat && p.mat.userData.U; if (!set || !u) continue;
      u.uPH.value = handOver(set, cam, vh, cfg); u.uPHf.value = cfg.fade; u.uPG.value.z = Q('grass.photoGain', 1);
      if (cfg.drift && lw.gf && lw.gf.pnx) { const m = lw.gf, bs = [m.x0, m.y0, m.pnx * m.cell * 4, m.pny * m.cell * 4], bk = bs.join(); if (!p.fm || p.fm.bk !== bk) { if (p.fm) p.fm.tex.dispose(); try { p.fm = fieldMap(T, lw, bs); p.fm.bk = bk; } catch (er) { p.fm = null; } } }   // (only when the lawn's own box changed)
      if (p.fm) { u.uPF.value = p.fm.tex; u.uPFb.value.set(p.fm.box[0], p.fm.box[1], p.fm.box[2], p.fm.box[3]); u.uPFs.value.y = 1; }
      if (root.TurfMatch && root.TurfMatch.textureOf && lw.gf && lw.gf.pnx && lw.c1 && lw.straw) { const m = lw.gf; try { u.uPT.value = root.TurfMatch.textureOf(T, lw); u.uPTb.value.set(m.x0, m.y0, m.pnx * m.cell * 4, m.pny * m.cell * 4); u.uPTo.value = u.uPT.value ? 1 : 0; } catch (er) { u.uPTo.value = 0; } }
      cull(T, lw, cam, dh, cfg.fade, true); }
    return tickOpts(first, cam, vh, cfg, false);
  }

  if (root.MemLedger && root.MemLedger.register) root.MemLedger.register('grassfar', () => { let gpu = 0; for (const s of SETS.values()) gpu += s.mb * 1048576; for (const p of APP.per.values()) if (p.fm) gpu += p.fm.mb * 1048576; return { gpu: Math.round(gpu), heap: 0 }; });
  root.GrassFar = { DEF, cfg: cfgOf, three2, sigOf, group, atlas, fieldMap, material, overlay, bake, match, tickOpts, handOver, cull, frame, drop,
    sets: () => [...SETS.values()].map((s) => ({ key: s.key, mb: +s.mb.toFixed(1), ms: s.ms, worst: s.worst, tris: s.tris, layers: s.ats.filter(Boolean).length, matched: s.matched })), get: (k) => SETS.get(k),
    get busy() { return busy; }, get status() { return status; }, state: () => ({ shown: APP.shown, lawns: APP.per.size, turf: APP.turf.length, failed: [...APP.failed], sets: SETS.size }) };
})(typeof window !== 'undefined' ? window : globalThis);
