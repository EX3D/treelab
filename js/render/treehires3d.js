/* ─── render/treehires3d.js — the high-resolution tree (model/treehires.js) as three.js meshes with its SEPARATE materials, for the live view and the EX3D tracer. window.TreeHires3D
 *
 *   group(THREE, built, o?) → THREE.Group (y up, metres — rotated from the model's z up), children:
 *     bark     one geometry, two groups: young wood (the stalk material: young → old colour by age, per vertex) · bark (the species' photo
 *              + normal, tinted per vertex: Scots pine orange above)
 *     leaves   ONE sheet a leaf: the FRONT material carries its back side — live: gl_FrontFacing picks colour + roughness; the tracer:
 *              userData.back (render/pt/fromapp.js → the kernel's back material) — and the light through it (userData.transTint)
 *     stalks   petioles (the young-wood colour, no photo) · needles (waxy, a little coat)
 *   materials(THREE, species) → { leafFront, leafBack, stalk, petiole, bark, needle }   (cached a species)
 *   Live translucency: the sun from behind a sheet lights it through (× transmission tint), a cheap stand-in for the tracer's thin-sheet light.
 *   season(group, built, s) → the season's leaf colours + the kept leaves (model/treehires.js season) — the tracer sees the same.
 *   WIND (H3): each group gets its own material copies that sway it (leaf flutter · twig · limb · stem, render/wind.js's wind) unless
 *   o.still / Quality 'trees.wind' off; tick(t?) moves the clock before a live frame (→ windy()). The tracer reads the rest pose.
 *   MemLedger 'trees.hires': every group made here, until dispose(group).
 */
(function (root) {
  'use strict';
  const made = new Set(), MATC = new Map(), TEX = new Map();
  const Mt = () => root.TreeHires.MATS;

  // a leaf's veins — a light map the colour multiplies, in the template's own uv (model/treehires.js TEMPLATES[…].uv):
  //   palmate: five main veins from the base (uv 0.5 + x·0.48) · pinnate: a midrib along u, side veins every ~9 % towards the tip (u 0.02 + x·0.96)
  function veinTex(THREE, kind) {
    kind = kind || 'palmate'; const key = 'veins:' + kind;
    if (TEX.has(key)) return TEX.get(key);
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
    g.fillStyle = '#d8d8d8'; g.fillRect(0, 0, S, S);
    // (mottling: a leaf is never one flat colour)
    for (let i = 0; i < 900; i++) { const x = Math.random() * S, y = Math.random() * S, r = 2 + Math.random() * 9, l = 196 + Math.random() * 40; g.fillStyle = 'rgba(' + l + ',' + l + ',' + l + ',0.25)'; g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fill(); }
    g.strokeStyle = 'rgba(255,255,240,0.85)'; g.lineCap = 'round';
    if (kind === 'parallel' || kind === 'fan') {   // (a banana blade's strip: fine veins side by side from the midrib to the margin — along u)
      g.lineWidth = 1;
      for (let i = 0; i < 64; i++) { const y = (i + 0.5 + (Math.random() - 0.5) * 0.5) / 64 * S, l = 215 + Math.random() * 40; g.strokeStyle = 'rgba(' + l + ',' + l + ',' + (l - 12) + ',' + (0.35 + 0.4 * Math.random()) + ')'; g.beginPath(); g.moveTo(0, y); g.lineTo(S, y + (Math.random() - 0.5) * 3); g.stroke(); }
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.name = 'leaf veins (parallel)'; tx.anisotropy = 4; TEX.set(key, tx); return tx;
    }
    if (kind === 'pinnate') {
      const Q = (u, v) => [u * S, (1 - v) * S];
      g.lineWidth = 3; g.beginPath(); g.moveTo(...Q(0.02, 0.5)); g.lineTo(...Q(0.98, 0.5)); g.stroke();
      g.lineWidth = 1.3;
      for (let u = 0.08; u < 0.9; u += 0.09) for (const s of [1, -1]) { g.beginPath(); g.moveTo(...Q(u, 0.5)); g.quadraticCurveTo(...Q(u + 0.07, 0.5 + s * 0.22), ...Q(u + 0.16, 0.5 + s * 0.46)); g.stroke(); }
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.name = 'leaf veins (pinnate)'; tx.anisotropy = 4; TEX.set(key, tx); return tx;
    }
    const P = (x, y) => [(0.5 + x * 0.48) * S, (1 - (0.5 + y * 0.48)) * S];
    for (const [a, r] of [[-100, 0.66], [-50, 0.92], [0, 1], [50, 0.92], [100, 0.66]]) {
      const t = a * Math.PI / 180; g.lineWidth = 2.6; g.beginPath(); g.moveTo(...P(0, 0)); g.lineTo(...P(Math.cos(t) * r * 0.95, Math.sin(t) * r * 0.95)); g.stroke();
      g.lineWidth = 1.1;
      for (let k = 1; k <= 4; k++) { const f = k / 5 * r, bx = Math.cos(t) * f, by = Math.sin(t) * f; for (const s of [-1, 1]) { const t2 = t + s * 0.75, L = 0.22 * r * (1 - k / 6); g.beginPath(); g.moveTo(...P(bx, by)); g.lineTo(...P(bx + Math.cos(t2) * L, by + Math.sin(t2) * L)); g.stroke(); } }
    }
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; tx.name = 'leaf veins'; tx.anisotropy = 4; TEX.set(key, tx); return tx;
  }
  function photo(THREE, url, srgb, clamp) {
    if (TEX.has(url)) return TEX.get(url);
    const t = new THREE.TextureLoader().load(url); t.wrapS = t.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.anisotropy = 8; t.name = url.split('/').pop();
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; TEX.set(url, t); return t;
  }

  // the sun through a sheet + (for a leaf) its back side's own colour and roughness — one material, two sides
  function sheet(m, o) {
    const U = { uTransl: { value: o.transl || 0 }, uTint: { value: o.tint }, uBack: { value: o.back || m.color }, uBackRough: { value: o.backRough == null ? m.roughness : o.backRough }, uHasBack: { value: o.back ? 1 : 0 } };
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.fragmentShader = 'uniform float uTransl; uniform vec3 uTint; uniform vec3 uBack; uniform float uBackRough; uniform float uHasBack;\n' + sh.fragmentShader
        .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4( ( uHasBack > 0.5 && !gl_FrontFacing ) ? uBack : diffuse, opacity );')
        .replace('float roughnessFactor = roughness;', 'float roughnessFactor = ( uHasBack > 0.5 && !gl_FrontFacing ) ? uBackRough : roughness;')
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\n{ float bl = max( 0.0, dot( -normal, directionalLights[ 0 ].direction ) );\n  reflectedLight.directDiffuse += directionalLights[ 0 ].color * bl * uTransl * mix( uTint, vec3( 1.1 ), step( diffuseColor.g * 1.15, diffuseColor.b ) ) * diffuseColor.rgb * 0.6; }\n#endif');
    };
    m.customProgramCacheKey = () => 'treehires-sheet';
    return m;
  }

  function materials(THREE, sp) {
    if (MATC.has(sp)) return MATC.get(sp);
    const M = Mt()[sp], col = (h) => new THREE.Color(h), out = {}, Sp = root.TreeHires.SPECIES[sp], vk = Sp && Sp.template && root.TreeHires.TEMPLATES[Sp.template].veins;
    const tint = M.transmission;
    if (M.leafFront) {
      // (the leaf's colour is in its vertex colours — model/treehires.js: front × the leaf's own variation, the season's — so the front
      //  material is WHITE and the back the ratio back ÷ front, × the same vertex colour on the underside)
      const F = M.leafFront, B = M.leafBack, fc = col(F.color), ratio = col(B.color); ratio.r /= fc.r; ratio.g /= fc.g; ratio.b /= fc.b;
      // (a PHOTO of the leaf — the owner's, textures/palm/: TreeHires.PHOTOS — cut out by its alpha; divided by its own mean colour, so the
      //  vertex colour stays the leaf's true colour and the photo gives the veins, the folds, the dry ends)
      const PH = Sp && Sp.photo && root.TreeHires.PHOTOS[Sp.photo], lmap = PH ? photo(THREE, 'textures/palm/' + PH.file, true, true) : veinTex(THREE, vk), front = new THREE.Color(1, 1, 1);
      if (PH) { front.setRGB(1 / PH.mean[0], 1 / PH.mean[1], 1 / PH.mean[2]); ratio.r *= front.r; ratio.g *= front.g; ratio.b *= front.b; }
      out.leafBack = new THREE.MeshStandardMaterial({ name: 'leaf back', color: ratio, roughness: B.roughness, map: lmap, alphaTest: PH ? 0.4 : 0, vertexColors: true, side: THREE.DoubleSide });
      out.leafBack.userData = { translucency: B.translucency, transTint: tint };
      out.leafFront = sheet(new THREE.MeshPhysicalMaterial({ name: 'leaf front', color: front, roughness: F.roughness, map: lmap, alphaTest: PH ? 0.4 : 0, vertexColors: true, sheen: F.sheen, sheenColor: col(F.sheenColor), sheenRoughness: F.sheenRoughness, side: THREE.DoubleSide }),
        { transl: F.translucency, tint: new THREE.Vector3(...tint), back: ratio, backRough: B.roughness });
      // (the tracer — render/pt/fromapp.js: userData.translucency = the thin-sheet light through it, .back its underside, .transTint that light's tint;
      //  three's own transmission stays OFF: live, the shader patch above does it)
      out.leafFront.userData = { back: out.leafBack, translucency: F.translucency, transTint: tint };
    }
    if (M.needle) {
      const N = M.needle;
      out.needle = sheet(new THREE.MeshPhysicalMaterial({ name: 'needle', color: 0xffffff, roughness: N.roughness, clearcoat: N.coat, clearcoatRoughness: N.coatRoughness, side: THREE.DoubleSide, vertexColors: true }), { transl: N.translucency, tint: new THREE.Vector3(...tint) });
      out.needle.userData = { translucency: N.translucency, transTint: tint };
    }
    out.stalk = new THREE.MeshStandardMaterial({ name: 'young wood', color: 0xffffff, vertexColors: true, roughness: M.stalk.roughness });
    out.petiole = new THREE.MeshStandardMaterial({ name: 'petiole', color: col(M.stalk.young), roughness: M.stalk.roughness, side: THREE.DoubleSide });
    // (a palm's trunk: the owner's photo set — colour, normal, roughness — divided by its mean: the bark tint is the trunk's true colour)
    const BS = M.bark.set && root.TreeHires.PHOTOS[M.bark.set], bdir = BS ? 'textures/palm/' + BS.dir + '/' : '';
    out.bark = new THREE.MeshStandardMaterial({ name: 'bark', color: BS ? new THREE.Color(1 / BS.mean[0], 1 / BS.mean[1], 1 / BS.mean[2]) : 0xffffff, vertexColors: true, roughness: M.bark.roughness,
      map: photo(THREE, BS ? bdir + 'color.jpg' : 'textures/trees/' + M.bark.photo + '_color_1k.jpg', true), normalMap: photo(THREE, BS ? bdir + 'normal.jpg' : 'textures/trees/' + M.bark.photo + '_normal_1k.jpg', false) });
    if (BS) out.bark.roughnessMap = photo(THREE, bdir + 'roughness.jpg', false);
    if (M.bark.normalScale != null) out.bark.normalScale.set(M.bark.normalScale, M.bark.normalScale);   // (smooth barks: beech, fir — the photo's relief toned down)
    MATC.set(sp, out); return out;
  }

  // ── WIND (H3) — the live view only (the tracer and bakes stay still, as every tree): the project's wind (render/wind.js: uWind, the
  // indoor air map at the root, the gust envelope; Quality 'trees.wind'), in the tree's own frame (metres, z up), inner to outer:
  //   LEAF   flutter about its petiole's foot — a twist about the petiole's way + a small bob, 5–11 Hz, its own phase; a tree whose LEAF MODE
  //          says unison (pivot 0 — model/treehires.js `sway`: palms, bananas): its leaflets as one slow wave along each great leaf
  //   TWIG   a side branch / branchlet swings about its base: leans downwind + sways ~2 Hz
  //   LIMB   a first-order branch about where it leaves the stem, slow (~0.8 Hz), stiff by its girth
  //   STEM   the whole tree bends by height² (as the app's other trees)
  // Pivots: model/treehires.js build().wind — a float texture of (x, y, z, amplitude), per vertex `wid` = (limb, twig, leaf) ids.
  const WT = { value: 0 }, PW = 1024;
  const Q = (k, d) => { const q = root.Quality; const v = q && q.get ? q.get(k) : undefined; return v === undefined || v === null ? d : v; };
  const WIND_GLSL = `
  {
    ${root.Wind && root.Wind.MAP_GLSL ? root.Wind.MAP_GLSL : 'vec4 uWindL = uWind;'}
    vec3 wd = vec3(uWindL.x, -uWindL.y, 0.0); float amt = uWindL.z, wp = uTime * max(0.2, uWindL.w), ph = modelMatrix[3].x * 0.21 + modelMatrix[3].z * 0.17;
    vec3 bx = normalize(cross(vec3(0.0, 0.0, 1.0), wd) + vec3(1e-5, 0.0, 0.0));           // (turning about bx leans +z downwind)
    if (amt > 0.0) {
      if (wid.z > 0.5) { vec4 L = thPiv(wid.z); vec3 LM = thPiv(0.0).xyz; float h = fract(sin(wid.z * 12.9898) * 43758.5), f = 5.0 + 6.0 * h;
        vec3 ax = normalize(thPiv(wid.z + 1.0).xyz + vec3(0.0, 0.0, 1e-5));                   // (the leaf's own axis: its petiole's way — one for the whole leaf)
        float own = sin(uTime * f + h * 40.0) * 0.7 + sin(uTime * f * 1.9 + h * 13.0) * 0.3, bob = sin(uTime * f * 0.8 + h * 7.0), tw = 1.0, bk = 0.4;
        if (LM.x > 0.0) {
          // IN UNISON (the tree's leaf mode — pivot 0: a frond's leaflets, a fan's segments, a blade's strips): ONE wave, running out along
          // the great leaf from where it leaves the stem and across the crown with the wind; a gust comes and goes over it; a leaflet is
          // only a little out of step with its neighbours — and it flaps about the leaf's axis more than it twists
          float fid = wid.y > 0.5 ? wid.y : wid.x, hf = fract(sin(fid * 7.133) * 43758.5), across = dot(L.xyz, wd);
          float run = across * 0.4 + (fid > 0.5 ? distance(L.xyz, thPiv(fid).xyz) : 0.0) * LM.z;
          float env = 0.5 + 0.5 * sin(wp * 0.41 + ph - across * 0.15 + hf * 1.3);
          float u1 = (sin(wp * LM.y - run + hf * 6.283 + h * 0.6) * 0.75 + sin(wp * LM.y * 2.3 - run * 1.7 + hf * 9.0 + h * 0.9) * 0.25) * (0.35 + 0.65 * env);
          own = mix(own, u1, LM.x); bob = mix(bob, u1, LM.x); tw = mix(1.0, 0.35, LM.x); bk = mix(0.4, 1.0, LM.x);
        }
        float a = L.w * min(1.8, amt) * own * tw;
        transformed = thRot(transformed, L.xyz, ax, a);
        vec3 a2 = normalize(cross(ax, vec3(0.0, 0.0, 1.0)) + vec3(1e-5, 0.0, 0.0));
        transformed = thRot(transformed, L.xyz, a2, bk * L.w * min(1.8, amt) * bob); }
      if (wid.y > 0.5) { vec4 T = thPiv(wid.y); float h = fract(sin(wid.y * 7.133) * 43758.5);
        float a = T.w * amt * (0.45 + 0.55 * sin(wp * (1.6 + 0.8 * h) + h * 31.0 + ph)) * (0.7 + 0.3 * sin(wp * 0.37 + h * 5.0));
        vec3 ax = normalize(bx + 0.35 * vec3(sin(h * 17.0), cos(h * 23.0), 0.0));
        transformed = thRot(transformed, T.xyz, ax, a); }
      if (wid.x > 0.5) { vec4 B = thPiv(wid.x); float h = fract(sin(wid.x * 3.71) * 43758.5);
        float a = B.w * amt * (0.5 + 0.5 * sin(wp * (0.7 + 0.25 * h) + h * 11.0 + ph));
        transformed = thRot(transformed, B.xyz, bx, a); }
      float k = clamp(transformed.z / 10.0, 0.0, 2.5); k *= k;
      float gust = 0.55 + 0.45 * sin(wp * 0.37 + ph) * sin(wp * 0.23 + ph * 1.7), sway = (sin(wp * 0.9 + ph) * 0.6 + sin(wp * 1.7 + ph * 1.3) * 0.25) * amt;
      vec3 d = wd * (amt * gust * 0.05 + sway * 0.025) * k;
      transformed += d; transformed.z -= 0.15 * dot(d, d);
    }
  }`;
  const WIND_HEAD = 'uniform float uTime;\nuniform vec4 uWind;\nuniform sampler2D uWindTex;\nuniform vec4 uWMap;\nuniform float uGust;\nuniform highp sampler2D uPiv;\nattribute vec3 wid;\n'
    + 'vec4 thPiv(float id) { int i = int(id + 0.5); return texelFetch(uPiv, ivec2(i % ' + PW + ', i / ' + PW + '), 0); }\n'
    + 'vec3 thRot(vec3 p, vec3 c, vec3 ax, float a) { vec3 q = p - c; return c + q * cos(a) + cross(ax, q) * sin(a) + ax * dot(ax, q) * (1.0 - cos(a)); }\n';
  function windUniforms(THREE, sh, tex) {
    const W = root.Wind;
    sh.uniforms.uTime = WT; sh.uniforms.uWind = W ? W.uniform(THREE) : { value: new THREE.Vector4(1, 0, 1, 1) };
    if (W && W.mapUniforms) { const MU = W.mapUniforms(THREE); sh.uniforms.uWindTex = MU.tex; sh.uniforms.uWMap = MU.rect; } else { sh.uniforms.uWindTex = { value: null }; sh.uniforms.uWMap = { value: new THREE.Vector4(0, 0, 0, 0) }; }
    sh.uniforms.uGust = W && W.gustUniform ? W.gustUniform(THREE) : { value: 1 }; sh.uniforms.uPiv = tex;
    sh.vertexShader = WIND_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + WIND_GLSL);
  }
  // a tree's own copy of a material with the sway (+ its shadow's twin), reading that tree's pivot texture
  function windMat(THREE, base, tex) {
    const ud = base.userData; base.userData = {}; const m = base.clone(); base.userData = ud; m.userData = ud;   // (userData holds the back material: no JSON round trip)
    const prev = base.onBeforeCompile, key = base.customProgramCacheKey ? base.customProgramCacheKey() : '';
    m.onBeforeCompile = (sh, r) => { if (prev) prev.call(m, sh, r); windUniforms(THREE, sh, tex); };
    m.customProgramCacheKey = () => key + '|treehires-wind';
    const dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: base.side });
    if (base.alphaTest > 0 && base.map) { dm.map = base.map; dm.alphaTest = base.alphaTest; }   // (a photographed leaf casts its cut-out's shadow)
    dm.onBeforeCompile = (sh) => windUniforms(THREE, sh, tex); dm.customProgramCacheKey = () => 'treehires-wind-depth';
    return { m, dm };
  }
  function pivTex(THREE, piv) {
    const n = piv.length / 4, h = Math.max(1, Math.ceil(n / PW)), d = new Float32Array(PW * h * 4); d.set(piv);
    const t = new THREE.DataTexture(d, PW, h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.NearestFilter; t.needsUpdate = true; t.name = 'tree pivots';
    return { value: t };
  }
  // the clock (the app's SimClock if there is one) and whether anything sways — call before a live frame
  function tick(t) { WT.value = t != null ? t : root.SimClock ? root.SimClock.sec() : performance.now() / 1000; return windy(); }
  const windy = () => Q('trees.wind', true) !== false && !!(root.Wind && root.Wind.active && root.Wind.active());

  function geo(THREE, pos, idx, uv, col, all) {   // (all: every triangle the points have — the normals come from those; a tree in bloom draws its panicles only in their season)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(new THREE.BufferAttribute(all || idx, 1)); g.computeVertexNormals(); if (all) g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
    return g;
  }

  function group(THREE, b, o) {
    o = o || {};
    const M = materials(THREE, b.species), G = new THREE.Group(); G.name = 'tree (high resolution) ' + b.species;
    G.rotation.x = -Math.PI / 2;                                              // (model z up → the view's y up)
    // (the wind: a tree's own material copies reading its pivots — o.still or Quality 'trees.wind' off: the shared materials, standing still)
    const sway = !o.still && b.wind && Q('trees.wind', true) !== false && THREE.WebGLRenderer, tex = sway ? pivTex(THREE, b.wind.piv) : null, WM = new Map();
    const wm = (m) => { if (!sway) return { m }; if (Array.isArray(m)) { const r = m.map((x) => wm(x)); return { m: r.map((x) => x.m), dm: r[r.length - 1].dm }; } if (!WM.has(m)) WM.set(m, windMat(THREE, m, tex)); return WM.get(m); };
    const add = (g, m, name, w) => {
      if (sway && w) g.setAttribute('wid', new THREE.BufferAttribute(w, 3));
      const W = wm(m), x = new THREE.Mesh(g, W.m); x.name = name; x.castShadow = x.receiveShadow = true; if (W.dm) x.customDepthMaterial = W.dm; G.add(x); return x;
    };
    const bg = geo(THREE, b.bark.pos, b.bark.idx, b.bark.uv, b.bark.col);
    bg.addGroup(0, b.bark.young[1], 0); bg.addGroup(b.bark.young[1], b.bark.idx.length - b.bark.young[1], 1);
    const w = b.wind || {};
    add(bg, [M.stalk, M.bark], 'bark', w.bark);
    if ((b.leaf.all || b.leaf.idx).length) add(geo(THREE, b.leaf.pos, b.leaf.idx, b.leaf.uv, b.leaf.col, b.leaf.all), M.leafFront, 'leaves', w.leaf);
    if ((b.stalk.all || b.stalk.idx).length) add(geo(THREE, b.stalk.pos, b.stalk.idx, null, null, b.stalk.all), M.petiole, 'petioles', w.stalk);
    if (b.needle.idx.length) add(geo(THREE, b.needle.pos, b.needle.idx, null, b.needle.col), M.needle, 'needles', w.needle);
    G.userData = { treeHires: { species: b.species, stats: b.stats, season: 1 } };
    Object.defineProperty(G.userData, 'THREE', { value: THREE, enumerable: false });   // (season() makes new index buffers with the same three)
    if (tex) Object.defineProperty(G.userData, 'pivTex', { value: tex.value, enumerable: false, configurable: true });
    if (o.at) G.position.set(o.at[0], o.at[1] || 0, o.at[2] || 0);
    G.updateMatrixWorld(true); made.add(G);
    return G;
  }
  // the SEASON (model/treehires.js season): new leaf / needle vertex colours + the kept leaves' index (petioles with them); the materials stay
  // — the tracer reads the same geometry, so a trace shows the same season. s: 'spring' · 'summer' · 'autumn' · 'late' · 'winter' or 0 … 3
  function season(G, b, s) {
    const r = root.TreeHires.season(b, s), by = (n) => G.children.find((x) => x.name === n);
    const L = by('leaves') || by('needles'), P = by('petioles');
    if (L) {
      // (the season's colours take the attribute's place — never written INTO it: its first array is the tree's own base colours, which every
      //  later season is worked out from; written over, summer after winter came out black)
      const ca = L.geometry.attributes.color; if (r.col && ca && ca.array !== r.col) { ca.array = r.col; ca.needsUpdate = true; }
      L.geometry.setIndex(new (THREE_(G).BufferAttribute)(r.idx, 1)); L.visible = r.idx.length > 0;
    }
    if (P) { P.geometry.setIndex(new (THREE_(G).BufferAttribute)(r.stalk, 1)); P.visible = r.stalk.length > 0; }
    G.userData.treeHires.season = r.s; return r;
  }
  const THREE_ = (G) => G.userData.THREE;
  function dispose(G) { G.traverse((x) => { if (x.isMesh) { x.geometry.dispose(); for (const m of [].concat(x.material)) if (m.customProgramCacheKey && /wind/.test(m.customProgramCacheKey())) m.dispose(); } }); if (G.userData.pivTex) G.userData.pivTex.dispose(); made.delete(G); if (G.parent) G.parent.remove(G); }

  if (root.MemLedger && root.MemLedger.register) root.MemLedger.register('trees.hires', () => ({ walk: [...made] }));
  root.TreeHires3D = { group, materials, dispose, made, veinTex, season, tick, windy, WT, sheet, windMat, pivTex, geo, Q };   // (sheet · windMat · pivTex · geo: render/treecards3d.js)
})(typeof window !== 'undefined' ? window : globalThis);
