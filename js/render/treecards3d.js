/* ─── render/treecards3d.js — level 2 of the high-resolution tree: its clump CARDS baked from level 0 into an atlas, and the level-2 tree (the shared wood + the cards). window.TreeCards3D
 *
 *   docs/ROADMAP-trees-hires.md H4. The pure part (frames, prototypes, card quads) is model/treelevels.js cards(); here three.js:
 *   bake(THREE, renderer, built, K?, o?) → { K, color, normal, size, G, ms }   K = TreeLevels.cards(built) if not given. Each prototype
 *       clump's own leaves / needles / petioles / wood (level 0's geometry, its triangles only) drawn ORTHOGRAPHIC onto its three tiles:
 *       colour (unlit: the materials' colour × map × vertex colour — the season's) with coverage in alpha, and the normal as the card sees
 *       it (x = the card's right, y its up, z towards the viewer: a tangent-space map for the card's own uv). o: { size 1024, samples 4, season }.
 *       The level-0 meshes are only read: nothing of the shown tree changes. Re-bake after a season change.
 *       The normal atlas' ALPHA = the leaves' OCCLUSION (model/treelevels.js occlusion: each leaf's sun through its own clump; o.occlusion
 *       false = none): the cards scale their direct (sun) light by it; the sky stays the view's. The background is painted with the leaves'
 *       colour AS BAKED (material × vertex colour × map mean), so a filtered edge shows leaf colour.
 *   group(THREE, built, A, o?) → THREE.Group   the level-2 tree: bark faces whose node is shared (TreeLevels.clumps: r ≥ the cut, the
 *       grower's exact wood — level 0 and 2 share it) + one mesh of cards (alpha-tested, two-sided, the sun through them as a leaf), wind
 *       as level 0's (a card sways with its clump's limb + twig pivot). o: { still, at }.
 *   pick(camera, G0, G2, viewPx, minFrac?) → 0 | 2   SCREEN-SPACE (owner 2026-11-12: never by distance): level 0 while the tree's
 *       projected height ≥ minFrac (TreeHires.plan minPx, 0.25) of the view's, else level 2; sets the two groups' visibility.
 *   match(THREE, renderer, G0, G2, o?) → { alphaTest, gain, before, after }   level 2 MEASURED against level 0 (silhouettes(…): both drawn
 *       small from 4 sides under a sun WITH its shadows — a crown's look is its own shade): the alpha threshold until they cover alike, a
 *       colour gain until as bright. o: { px 96, views 4, shadows }. matchFar(…) the same for level 3 (its cut, its colour by channel).
 *   VEIL (model/treelevels.js policy): a species of thin leaves (a willow's, a palm's leaflets, needles) is at this size mostly pixels a
 *       leaf covers in part — its cards and its impostor then give that SHARE as coverage (a soft ramp round the cut) instead of a cut.
 *   far(THREE, built, o?) → THREE.Group | null   LEVEL 3: the WHOLE tree as ONE impostor (owner 2026-12-07: "at some point the tree has to
 *       become 100 % an impostor") — the app's own (render/treeimpostor.js: level 0 photographed from a hemi-octahedral grid of
 *       directions — colour, normal, depth — one quad turned to the camera, the three nearest photographs blended by depth, lit by the baked
 *       normals, its shadow cut out), fed the high-resolution tree, still, in its season. It bakes over the next ticks:
 *       userData.treeFar.ready() (it draws nothing until then). No wind (it is far). null = impostors off / over their budget.
 *       o: { season, at, shadows }. pick(…, G3, farFrac): level 3 below farFrac of the view's height (model/treelevels.js policy).
 *   dispose(A or G). Atlases are render targets (MemLedger counts them where they are made); groups under 'trees.cards'.
 */
(function (root) {
  'use strict';
  const made = new Set();
  const TH3 = () => root.TreeHires3D, LV = () => root.TreeLevels;

  // one prototype clump's level-0 triangles: leaves (per leaf nv), petioles (spread evenly, as model/treelevels.js reads them), needles
  // (per fascicle), and its own wood (bark faces whose three nodes are in the clump)
  function subsets(b, K) {
    const C = K.C, S = root.TreeHires.SPECIES[b.species], broad = S.kind === 'broad', want = new Map(K.protos.map((p, i) => [p.clump, i]));
    const out = K.protos.map(() => ({ leaf: [], stalk: [], needle: [], bark: [] }));
    const tris = (idx, perV, ownOf, key) => { for (let t = 0; t < idx.length; t += 3) { const c = ownOf(idx[t]); const i = c == null ? undefined : want.get(c); if (i !== undefined) out[i][key].push(idx[t], idx[t + 1], idx[t + 2]); } };
    if (broad) {
      const nv = b.leaf.nv, nl = C.leafClump.length;
      tris(b.leaf.idx, nv, (v) => C.leafClump[Math.floor(v / nv)], 'leaf');
      const snv = b.stalk.pos.length / 3 / Math.max(1, nl);
      tris(b.stalk.idx, snv, (v) => C.leafClump[Math.min(nl - 1, Math.floor(v / snv))], 'stalk');
    } else {
      const nvF = root.TreeHires.TEMPLATES[S.template].pts.length * S.per;
      tris(b.needle.idx, nvF, (v) => C.fasClump[Math.floor(v / nvF)], 'needle');
    }
    const bn = b.wind.barkNode, nc = C.nodeClump;
    for (let t = 0; t < b.bark.idx.length; t += 3) { const c = nc[bn[b.bark.idx[t]]]; if (c < 0 || nc[bn[b.bark.idx[t + 1]]] !== c || nc[bn[b.bark.idx[t + 2]]] !== c) continue; const i = want.get(c); if (i !== undefined) out[i].bark.push(b.bark.idx[t], b.bark.idx[t + 1], b.bark.idx[t + 2]); }
    return out;
  }
  // the unlit bake materials (the shown materials' colour × map × vertex colour) — and the normal pass
  function flat(THREE, m) {
    const x = new THREE.MeshBasicMaterial({ color: m.color ? m.color.clone() : 0xffffff, map: m.map || null, vertexColors: !!m.vertexColors, side: THREE.DoubleSide });
    x.name = 'bake ' + (m.name || ''); return x;
  }
  // the mean leaf colour (the atlas' background: a filtered edge bleeds the leaves' own colour, never black)
  // the leaves' colour AS BAKED (the atlas' background: a filtered edge or a texel the alpha test lets through shows the leaves' own colour,
  // never black or another): the leaf / needle material's colour × its vertex colours' mean (when it uses them) × its map's mean
  function mapMean(tex) {
    const u = tex.userData || (tex.userData = {}); if (u.mean) return u.mean;
    const im = tex.image; let m = [1, 1, 1];
    try {
      const c = document.createElement('canvas'), w = 64; c.width = c.height = w; const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, w); const d = g.getImageData(0, 0, w, w).data;
      const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; m = [0, 0, 0];
      for (let i = 0; i < d.length; i += 4) for (let e = 0; e < 3; e++) m[e] += lin(d[i + e]) / (w * w);
      if (tex.colorSpace !== 'srgb') m = m.map(() => 1);   // (a linear map: not a colour — leave it)
    } catch (e) { /* no image yet */ }
    return (u.mean = m);
  }
  function meanCol(b, mat) {
    const L = b.leaf.idx.length ? b.leaf : b.needle, m = L === b.leaf ? mat.leaf : mat.needle; if (!m) return [0.2, 0.3, 0.12];
    const out = [m.color.r, m.color.g, m.color.b];
    if (m.vertexColors && L.col && L.col.length) { const c = L.col, n = c.length / 3, st = Math.max(1, Math.floor(n / 4000)), v = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i += st) { v[0] += c[i * 3]; v[1] += c[i * 3 + 1]; v[2] += c[i * 3 + 2]; k++; } for (let e = 0; e < 3; e++) out[e] *= v[e] / k; }
    if (m.map && m.map.image) { const mm = mapMean(m.map); for (let e = 0; e < 3; e++) out[e] *= mm[e]; }
    return out;
  }


  function bake(THREE, R, b, K, o) {
    o = o || {}; const t0 = performance.now();
    // (a season: its colours + the kept leaves — model/treelevels.js season — baked in; the shown tree is untouched)
    if (o.season != null && o.season !== 'summer' && o.season !== 1) { const r = LV().season(b, o.season); b = Object.assign({}, b, r.col ? (b.leaf.idx.length ? { leaf: Object.assign({}, b.leaf, { col: r.col, idx: r.idx }), stalk: Object.assign({}, b.stalk, { idx: r.stalk }) } : { needle: Object.assign({}, b.needle, { col: r.col, idx: r.idx }) }) : {}); }
    K = K || LV().cards(b, o); const size = o.size || LV().policy(b.species).atlas || 1024, G = K.G, tile = Math.floor(size / G);
    const M = TH3().materials(THREE, b.species), sub = o.sub || subsets(b, K), geo = TH3().geo;   // (o.sub: worked out already — render/treehiresworker.js)
    // (o.attrs: the shown level 0's own attributes { leaf, stalk, needle, bark: { position, normal, uv?, color? } } — render/treehiresapp.js:
    //  uploaded once for both, never given back here)
    const SH = o.attrs || {}, fromA = (A) => { const g = new THREE.BufferGeometry(); for (const n of Object.keys(A)) g.setAttribute(n, A[n]); return g; };
    const base = {
      leaf: SH.leaf && b.leaf.idx.length ? fromA(SH.leaf) : b.leaf.idx.length ? geo(THREE, b.leaf.pos, new Uint32Array(0), b.leaf.uv, b.leaf.col) : null,
      stalk: SH.stalk && b.stalk.idx.length ? fromA(SH.stalk) : b.stalk.idx.length ? geo(THREE, b.stalk.pos, new Uint32Array(0)) : null,
      needle: SH.needle && b.needle.idx.length ? fromA(SH.needle) : b.needle.idx.length ? geo(THREE, b.needle.pos, new Uint32Array(0), null, b.needle.col) : null,
      bark: SH.bark ? fromA(SH.bark) : geo(THREE, b.bark.pos, new Uint32Array(0), b.bark.uv, b.bark.col),
    };
    // (level 0 normals from the full index: a clump's own triangles alone would give the same — computeVertexNormals is per vertex of its faces)
    for (const [k, src] of [['leaf', b.leaf], ['stalk', b.stalk], ['needle', b.needle], ['bark', b.bark]]) if (base[k] && !SH[k]) { base[k].setIndex(new THREE.BufferAttribute(src.idx, 1)); if (src.nrm && src.nrm.length === src.pos.length) base[k].setAttribute('normal', new THREE.BufferAttribute(src.nrm, 3)); else base[k].computeVertexNormals(); }   // (src.nrm: made by render/treehiresworker.js)
    const mat = { leaf: M.leafFront, stalk: M.petiole, needle: M.needle, bark: M.bark };
    // the OCCLUSION (model/treelevels.js occlusion: each leaf's sun through its own clump) rides in the normal pass' alpha — per vertex on
    // the leaves / needles, the clump's mean on its wood; nothing drawn = 1 (open)
    const OC = o.occlusion === false ? null : o.occ || LV().occlusion(b, { C: K.C });   // (o.occ: worked out already — render/treehiresworker.js)
    if (OC) {
      const L = base.leaf || base.needle, n = L.attributes.position.count, per = n / OC.occ.length, a = new Float32Array(n);
      for (let v = 0; v < n; v++) a[v] = OC.occ[Math.min(OC.occ.length - 1, Math.floor(v / per))];
      L.setAttribute('occ', new THREE.BufferAttribute(a, 1));
    }
    const nmat = (attr) => { const m = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending }),   // (not 'opaque': three would force the alpha to 1)
      U = { uOcc: { value: OC ? OC.mean : 1 } };
      m.onBeforeCompile = (sh) => { sh.uniforms.uOcc = U.uOcc;
        if (attr) sh.vertexShader = 'attribute float occ;\nvarying float vOcc;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvOcc = occ;');
        sh.fragmentShader = (attr ? 'varying float vOcc;\n' : '') + 'uniform float uOcc;\n' + sh.fragmentShader.replace('gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, diffuseColor.a );', 'gl_FragColor = vec4( normalize( normal ) * 0.5 + 0.5, ' + (attr ? 'vOcc' : 'uOcc') + ' );'); };
      m.customProgramCacheKey = () => 'treecards-nrm-' + (attr ? 'a' : 'u'); return m; };
    const FL = {}, NM = nmat(false), NMo = OC ? nmat(true) : NM;
    for (const k of Object.keys(mat)) if (mat[k]) FL[k] = flat(THREE, mat[k]);
    // each tile drawn into a small multisampled target, then copied into its place in the atlas (a multisampled atlas would lose the
    // tiles drawn before: three discards a resolved target's samples)
    const mk = () => new THREE.WebGLRenderTarget(size, size, { generateMipmaps: true,   // (allocated WITH its mip levels; made once, at the last tile)
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
    const color = mk(), normal = mk(); color.texture.colorSpace = THREE.SRGBColorSpace; color.texture.name = 'tree cards colour'; normal.texture.name = 'tree cards normal';
    // (each tile drawn SS× larger with 4× MSAA, its mips made, and filtered down into the atlas: a texel's alpha = the share of 4·SS² samples
    //  the leaves cover — a needle a fraction of a texel wide still counts)
    const SS = o.ss || 4, tOpt = { samples: o.samples == null ? 4 : o.samples, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter };
    const tc = new THREE.WebGLRenderTarget(tile * SS, tile * SS, tOpt), tn = new THREE.WebGLRenderTarget(tile * SS, tile * SS, tOpt);
    tc.texture.colorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.001, 10);
    const cpS = new THREE.Scene(), cpC = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), cpM = new THREE.MeshBasicMaterial({ blending: THREE.NoBlending, toneMapped: false, depthTest: false, depthWrite: false });
    cpS.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), cpM));
    // (the background painted, not cleared: three premultiplies a clear colour by its alpha — a clear to alpha 0 is BLACK, and every
    //  filtered edge and mip of the atlas went dark with it: level 2 a third darker, measured)
    const bgM = new THREE.MeshBasicMaterial({ opacity: 0, blending: THREE.NoBlending, toneMapped: false, depthTest: false, depthWrite: false }), bgS = new THREE.Scene(); bgS.add(new THREE.Mesh(cpS.children[0].geometry, bgM));
    const paint = (c, a) => { bgM.color.copy(c); bgM.opacity = a || 0; R.render(bgS, cpC); };
    const meshes = {};
    for (const k of Object.keys(base)) if (base[k]) { const g = new THREE.BufferGeometry(); for (const a of Object.keys(base[k].attributes)) g.setAttribute(a, base[k].attributes[a]); meshes[k] = new THREE.Mesh(g, FL[k]); meshes[k].frustumCulled = false; scene.add(meshes[k]); }
    const keep = { rt: R.getRenderTarget(), cc: R.getClearColor(new THREE.Color()), ca: R.getClearAlpha(), tm: R.toneMapping, ae: R.autoClear, sh: R.shadowMap.enabled };
    R.toneMapping = THREE.NoToneMapping; R.autoClear = false; R.shadowMap.enabled = false;
    const bgO = OC ? OC.mean : 1;   // (the occlusion beside the leaves = the crown's mean, not "open": a filtered edge, a small mip or a veil's part pixel is lit as its leaves are)
    const mc = meanCol(b, mat), bgC = new THREE.Color().setRGB(mc[0], mc[1], mc[2], THREE.LinearSRGBColorSpace), bgN = new THREE.Color().setRGB(0.5, 0.5, 1, THREE.LinearSRGBColorSpace);
    for (const [rt, tr, normalPass] of [[color, tc, false], [normal, tn, true]]) {
      for (const k of Object.keys(meshes)) meshes[k].material = normalPass ? ((k === 'leaf' || k === 'needle') ? NMo : NM) : FL[k];
      const nT = K.protos.length * 3;
      K.protos.forEach((p, pi) => {
        for (const k of Object.keys(meshes)) { const ix = sub[pi][k]; meshes[k].geometry.setIndex(ix.length ? new THREE.BufferAttribute(ix instanceof Uint32Array ? ix : new Uint32Array(ix), 1) : null); meshes[k].visible = ix.length > 0; }
        p.planes.forEach((pl, j) => {
          const t = pi * 3 + j, x = (t % G) * tile, y = Math.floor(t / G) * tile, d = p.ext[[2, 1, 0][j]] / 2 + 0.5;
          R.setRenderTarget(tr); R.clear(true, true, false); paint(normalPass ? bgN : bgC, normalPass ? bgO : 0); R.clear(false, true, false);
          Object.assign(cam, { left: -pl.w / 2, right: pl.w / 2, top: pl.h / 2, bottom: -pl.h / 2, near: 0.001, far: 2 * d });
          cam.position.set(p.centre[0] + pl.n[0] * d, p.centre[1] + pl.n[1] * d, p.centre[2] + pl.n[2] * d); cam.up.set(...pl.up);
          cam.lookAt(p.centre[0], p.centre[1], p.centre[2]); cam.updateProjectionMatrix(); cam.updateMatrixWorld(true);
          R.render(scene, cam);
          // (into the atlas: mipmaps made once, with the last tile)
          if (t === 0) { rt.scissorTest = false; rt.viewport.set(0, 0, size, size); R.setRenderTarget(rt); rt.texture.generateMipmaps = false; paint(normalPass ? bgN : bgC, normalPass ? bgO : 0); }
          rt.texture.generateMipmaps = t === nT - 1; rt.viewport.set(x, y, tile, tile); rt.scissor.set(x, y, tile, tile); rt.scissorTest = true;
          cpM.map = tr.texture; cpM.needsUpdate = true; R.setRenderTarget(rt); R.render(cpS, cpC);
        });
      });
      rt.scissorTest = false; rt.viewport.set(0, 0, size, size); rt.scissor.set(0, 0, size, size); rt.texture.generateMipmaps = true;
    }
    // the alpha test's threshold, measured: the texels kept must cover what the leaves truly cover (the mean alpha of the used tiles) —
    // a needle thinner than a texel bakes a faint alpha a fixed 0.5 would drop (spruce: two thirds of the crown gone)
    const px = new Uint8Array(size * size * 4); R.readRenderTargetPixels(color, 0, 0, size, size, px);
    const hist = new Float64Array(256), nT = K.protos.length * 3; let sumA = 0, cntA = 0;
    for (let t = 0; t < nT; t++) { const x0 = (t % G) * tile, y0 = Math.floor(t / G) * tile; for (let y = y0; y < y0 + tile; y++) for (let x = x0; x < x0 + tile; x++) { const a = px[(y * size + x) * 4 + 3]; hist[a]++; sumA += a / 255; cntA++; } }
    let want = sumA, thr = 255; for (let a = 255; a > 0 && want > 0; a--) { want -= hist[a]; thr = a; }
    const alphaTest = Math.max(0.08, Math.min(0.6, thr / 255));
    R.setRenderTarget(keep.rt); R.setClearColor(keep.cc, keep.ca); R.toneMapping = keep.tm; R.autoClear = keep.ae; R.shadowMap.enabled = keep.sh;
    // (a shared attribute is taken off first: disposing a geometry deletes its attributes' GPU buffers — the shown tree's)
    const free = (g, k) => { if (SH[k]) for (const n of Object.keys(SH[k])) g.deleteAttribute(n); g.dispose(); };
    for (const k of Object.keys(meshes)) free(meshes[k].geometry, k); for (const k of Object.keys(base)) if (base[k]) free(base[k], k);
    for (const k of Object.keys(FL)) FL[k].dispose(); NM.dispose(); if (NMo !== NM) NMo.dispose(); tc.dispose(); tn.dispose(); cpM.dispose(); bgM.dispose(); cpS.children[0].geometry.dispose();
    return { K, color, normal, size, G, tile, alphaTest: +alphaTest.toFixed(3), occlusion: OC ? { mean: OC.mean, min: OC.min, ms: OC.ms } : null, coverage: +(sumA / Math.max(1, cntA)).toFixed(3), ms: Math.round(performance.now() - t0), season: o.season == null ? 'summer' : o.season };
  }

  function cardMaterial(THREE, b, A, o2) {
    o2 = o2 || {};
    const Mt = root.TreeHires.MATS[b.species], L = Mt.leafFront || Mt.needle, tint = Mt.transmission;
    // (the leaves' own sheen, as level 0's front material)
    const m = new THREE.MeshPhysicalMaterial({ name: 'tree cards', color: 0xffffff, map: A.color.texture, normalMap: A.normal.texture, roughness: L.roughness, alphaTest: A.alphaTest || 0.5, side: THREE.DoubleSide, alphaToCoverage: true,
      sheen: L.sheen || 0, sheenColor: new THREE.Color(L.sheenColor || 0xffffff), sheenRoughness: L.sheenRoughness == null ? 0.5 : L.sheenRoughness });
    m.userData = { translucency: L.translucency, transTint: tint };
    TH3().sheet(m, { transl: L.translucency, tint: new THREE.Vector3(...tint) });
    // (a far card samples a small mip, where the coverage has averaged down and the alpha test would thin the crown out: the alpha is
    //  raised by the mip level — coverage kept at every size)
    const prev = m.onBeforeCompile, sz = A.size;
    m.onBeforeCompile = (sh, r) => { prev.call(m, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>',
      '#ifdef USE_MAP\n{ vec2 dx = dFdx(vMapUv) * ' + sz.toFixed(1) + ', dy = dFdy(vMapUv) * ' + sz.toFixed(1) + '; float lod = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy)))); diffuseColor.a *= 1.0 + 0.08 * lod; }\n#endif\n'
      // (the VEIL: thin leaves' cards give their coverage as a soft ramp round the cut — the multisampled view keeps that share of its samples)
      + '#if defined( USE_ALPHATEST ) && defined( ALPHA_TO_COVERAGE )\nif (uVeil > 0.0) { diffuseColor.a = clamp((diffuseColor.a - alphaTest) / max(fwidth(diffuseColor.a), min(uVeil, 1.9 * alphaTest)) + 0.5, 0.0, 1.0); if (diffuseColor.a < 0.04) discard; } else {\n#include <alphatest_fragment>\n}\n#else\n#include <alphatest_fragment>\n#endif'); };
    const prev2 = m.onBeforeCompile, U = { uOccK: { value: o2.occlusion === false ? 0 : 1 }, uVeil: { value: o2.veil == null ? (LV().policy(b.species).veil || 0) : o2.veil } };
    m.onBeforeCompile = (sh, r) => { prev2.call(m, sh, r); sh.uniforms.uOccK = U.uOccK; sh.uniforms.uVeil = U.uVeil;
      sh.fragmentShader = 'uniform float uOccK;\nuniform float uVeil;\n' + sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#ifdef USE_NORMALMAP\n{ float occ = mix(1.0, texture2D(normalMap, vNormalMapUv).a, uOccK); reflectedLight.directDiffuse *= occ; reflectedLight.directSpecular *= occ; }\n#endif'); };
    m.userData.occK = U.uOccK; m.userData.veil = U.uVeil;
    m.customProgramCacheKey = () => 'treecards-v-' + sz;
    return m;
  }

  function group(THREE, b, A, o) {
    o = o || {}; const K = A.K, C = K.C, M = TH3().materials(THREE, b.species), G = new THREE.Group(); G.name = 'tree (level 2: cards) ' + b.species;
    G.rotation.x = -Math.PI / 2;
    const sway = !o.still && b.wind && TH3().Q('trees.wind', true) !== false && THREE.WebGLRenderer, tex = sway ? TH3().pivTex(THREE, b.wind.piv) : null, WM = new Map();
    const wm = (m) => { if (!sway) return { m }; if (Array.isArray(m)) { const r = m.map((x) => wm(x)); return { m: r.map((x) => x.m), dm: r[r.length - 1].dm }; } if (!WM.has(m)) WM.set(m, TH3().windMat(THREE, m, tex)); return WM.get(m); };
    const add = (g, m, name, w) => { if (sway && w) g.setAttribute('wid', new THREE.BufferAttribute(w, 3)); const W = wm(m), x = new THREE.Mesh(g, W.m); x.name = name; x.castShadow = x.receiveShadow = true; if (W.dm) x.customDepthMaterial = W.dm; G.add(x); return x; };
    // the shared wood: level 0's bark, only the faces on shared nodes (the two groups kept: young wood · bark)
    const bn = b.wind.barkNode, nc = C.nodeClump, I = b.bark.idx, y1 = b.bark.young[1], keepY = [], keepO = [];
    for (let t = 0; t < I.length; t += 3) if (nc[bn[I[t]]] < 0 && nc[bn[I[t + 1]]] < 0 && nc[bn[I[t + 2]]] < 0) (t < y1 ? keepY : keepO).push(I[t], I[t + 1], I[t + 2]);
    const idx = new Uint32Array(keepY.length + keepO.length); idx.set(keepY); idx.set(keepO, keepY.length);
    const bg = TH3().geo(THREE, b.bark.pos, idx, b.bark.uv, b.bark.col); bg.addGroup(0, keepY.length, 0); bg.addGroup(keepY.length, keepO.length, 1);
    add(bg, [M.stalk, M.bark], 'bark', b.wind.bark);
    const cg = new THREE.BufferGeometry(), g = K.geo;
    cg.setAttribute('position', new THREE.BufferAttribute(g.pos, 3)); cg.setAttribute('normal', new THREE.BufferAttribute(g.nrm, 3)); cg.setAttribute('uv', new THREE.BufferAttribute(g.uv, 2));
    cg.setIndex(new THREE.BufferAttribute(g.idx, 1)); cg.computeBoundingSphere();
    const cm = cardMaterial(THREE, b, A, o), cx = add(cg, cm, 'cards', g.wid); cx.castShadow = false;
    // the SHADOW: only the top cards cast (three crossed cards would shade the crown three times over — measured: level 2 a third darker);
    // a mesh that draws nothing in the view (no colour, no depth) and casts the leaves' shadow (alpha-tested), not the card's square
    const top = new Uint32Array(g.idx.length / 3); for (let q = 0, o2 = 0; q < g.idx.length; q += 18, o2 += 6) top.set(g.idx.subarray(q + 6, q + 12), o2);
    const sg = new THREE.BufferGeometry(); for (const a of Object.keys(cg.attributes)) sg.setAttribute(a, cg.attributes[a]); sg.setIndex(new THREE.BufferAttribute(top, 1)); sg.boundingSphere = cg.boundingSphere;
    const ghost = new THREE.MeshBasicMaterial({ map: A.color.texture, alphaTest: A.alphaTest || 0.5, colorWrite: false, depthWrite: false, side: THREE.DoubleSide }); ghost.name = 'tree cards (shadow)';
    const sx = add(sg, ghost, 'cards shadow', g.wid); sx.receiveShadow = false; sx.renderOrder = -1;
    if (sx.customDepthMaterial) { sx.customDepthMaterial.map = A.color.texture; sx.customDepthMaterial.alphaTest = A.alphaTest || 0.5; sx.customDepthMaterial.needsUpdate = true; }
    G.userData = { treeCards: { species: b.species, cards: K.cards, tris: K.tris + idx.length / 3, woodTris: idx.length / 3, protos: K.K } };
    Object.defineProperty(G.userData, 'own', { value: [cm, ghost], enumerable: false });
    if (tex) Object.defineProperty(G.userData, 'pivTex', { value: tex.value, enumerable: false, configurable: true });
    if (o.at) G.position.set(o.at[0], o.at[1] || 0, o.at[2] || 0);
    G.updateMatrixWorld(true); made.add(G); return G;
  }

  // the level by the tree's size ON SCREEN (never by distance): its bounding sphere's projected diameter ÷ the view's height
  function pick(cam, G0, G2, viewPx, minFrac, G3, farFrac) {
    const g = G0 || G2; if (!g) return null;
    let r = 0, cx = 0, cy = 0, cz = 0;
    g.updateMatrixWorld(true);
    g.traverse((x) => { if (!x.isMesh || r) return; x.geometry.computeBoundingSphere(); const s = x.geometry.boundingSphere, e = x.matrixWorld.elements, c = s.center; cx = e[0] * c.x + e[4] * c.y + e[8] * c.z + e[12]; cy = e[1] * c.x + e[5] * c.y + e[9] * c.z + e[13]; cz = e[2] * c.x + e[6] * c.y + e[10] * c.z + e[14]; r = s.radius; });
    const p = cam.position, d = Math.max(1e-3, Math.hypot(cx - p.x, cy - p.y, cz - p.z));
    const frac = cam.isOrthographicCamera ? 2 * r / ((cam.top - cam.bottom) / cam.zoom) : 2 * r / (2 * d * Math.tan((cam.fov * Math.PI / 180) / 2));
    // (three levels: the tree — its cards — ONE impostor, each from a share of the view's height down; a tree without cards (G2 null: its
    //  species' policy) stays level 0 until it is the impostor's; an impostor still baking: the level before it)
    const f3 = G3 && G3.userData.treeFar && G3.userData.treeFar.ready() && frac < (farFrac == null ? 0.1 : farFrac);
    let lv = f3 ? 3 : frac >= (minFrac == null ? 0.25 : minFrac) ? 0 : 2; if (lv === 2 && !G2 && G0) lv = 0;
    if (G0) G0.visible = lv === 0; if (G2) G2.visible = lv === 2; if (G3) G3.visible = lv === 3;
    return { level: lv, frac: +frac.toFixed(3), px: viewPx ? Math.round(frac * viewPx) : undefined };
  }

  // ── MATCH: level 2 measured against level 0, small, from n sides under one neutral light (a temporary scene: the groups are lent and
  // put back): silhouettes(…) → { cover (level 2's ÷ level 0's), iou, lum0, lum2 (mean linear luminance of the covered part), rgb0, rgb2, B0 }
  function silhouettes(THREE, R, G0, G2, o) {
    o = o || {}; const px = o.px || 96, n = o.views || 4, rt = new THREE.WebGLRenderTarget(px, px, { samples: 4 }); rt.texture.colorSpace = THREE.SRGBColorSpace;
    const S = new THREE.Scene(), hemi = new THREE.HemisphereLight(0xbfd4ff, 0x4a4030, 0.9), sun = new THREE.DirectionalLight(0xfff1dc, 3.2); S.add(hemi, sun, sun.target);
    const lend = [G0, G2].map((G) => ({ G, p: G.parent, v: G.visible })); for (const l of lend) S.add(l.G);
    const box = new THREE.Box3().setFromObject(G0), ctr = box.getCenter(new THREE.Vector3()), sz = box.getSize(new THREE.Vector3()), hgt = Math.max(sz.x, sz.y, sz.z);
    // (the sun WITH its shadows — o.shadows false = none: a crown's brightness is mostly its own shade, and the levels shade themselves
    //  differently — level 0 leaf by leaf, the cards by their top cards + baked occlusion, the impostor in its photographs)
    const shOn = o.shadows !== false, shKeep = R.shadowMap.enabled, rad = 0.5 * Math.hypot(sz.x, sz.y, sz.z) + 0.2;
    sun.position.set(ctr.x + 0.48 * 3 * rad, ctr.y + 0.62 * 3 * rad, ctr.z + 0.36 * 3 * rad); sun.target.position.copy(ctr); sun.target.updateMatrixWorld();
    if (shOn) { sun.castShadow = true; Object.assign(sun.shadow.camera, { left: -rad, right: rad, top: rad, bottom: -rad, near: 0.1, far: 6 * rad }); sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.autoUpdate = false; R.shadowMap.enabled = true; }
    const c = new THREE.PerspectiveCamera(30, 1, 0.5, 5000), dist = hgt / 0.92 / (2 * Math.tan(15 * Math.PI / 180));
    const keep = { rt: R.getRenderTarget(), cc: R.getClearColor(new THREE.Color()), ca: R.getClearAlpha() };
    const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    // one level from one side, on black and on white: a pixel's COVERAGE = 1 − (white − black) — the share of it the level covers, whatever
    // made it part covered (an edge, a veil of thin leaves as alpha to coverage); its colour = what it adds on black
    const shot = (j) => {
      G0.visible = j === 0; G2.visible = j === 1; if (shOn) sun.shadow.needsUpdate = true;
      const d = [0x000000, 0xffffff].map((bg) => { R.setClearColor(bg, 1); R.setRenderTarget(rt); R.clear(); R.render(S, c); const b = new Uint8Array(px * px * 4); R.readRenderTargetPixels(rt, 0, 0, px, px, b); return b; });
      const a = new Float32Array(px * px), col = [0, 0, 0]; let sum = 0;
      // (the colour as SHOWN: a film curve a pixel before the mean — a crown of sunlit leaves and deep shade reads darker than its mean light,
      //  a smooth impostor of the same mean does not; ÷ its coverage, so a part pixel counts as its leaves)
      for (let i = 0; i < px * px; i++) {
        let t = 0; const k = [0, 0, 0]; for (let e = 0; e < 3; e++) { k[e] = lin(d[0][i * 4 + e]); t += lin(d[1][i * 4 + e]) - k[e]; }
        const al = a[i] = Math.max(0, Math.min(1, 1 - t / 3)); sum += al;
        if (al > 0.05) for (let e = 0; e < 3; e++) { const x = k[e] / al; col[e] += al * (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); }
      }
      return { a, col, sum };
    };
    const Y = (m) => 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2], views = [], sd = [0.48, 0.62, 0.36].map((v) => v / Math.hypot(0.48, 0.62, 0.36));
    let I = 0, U = 0, a0 = 0, a2 = 0; const c0 = [0, 0, 0], c2 = [0, 0, 0], B0 = o.B0 || [];   // (o.B0: level 0 as read by an earlier call — it does not change while the other level is tuned)
    for (let k = 0; k < n; k++) {
      const az = (o.az == null ? 0.6 : o.az) + k * Math.PI * 2 / n, el = o.el == null ? 0.12 : o.el; c.position.set(ctr.x + Math.sin(az) * dist, ctr.y + el * dist, ctr.z + Math.cos(az) * dist); c.lookAt(ctr); c.updateMatrixWorld(true);
      const P = B0[k] || (B0[k] = shot(0)), Q = shot(1);
      for (let i = 0; i < px * px; i++) { I += Math.min(P.a[i], Q.a[i]); U += Math.max(P.a[i], Q.a[i]); }
      a0 += P.sum; a2 += Q.sum; for (let e = 0; e < 3; e++) { c0[e] += P.col[e]; c2[e] += Q.col[e]; }
      views.push({ az: +az.toFixed(2), sun: +((Math.sin(az) * sd[0] + el * sd[1] + Math.cos(az) * sd[2]) / Math.hypot(1, el)).toFixed(2), lum0: Y(P.col) / Math.max(1e-6, P.sum), lum2: Y(Q.col) / Math.max(1e-6, Q.sum) });
    }
    for (const l of lend) { if (l.p) l.p.add(l.G); else S.remove(l.G); l.G.visible = l.v; }
    R.setRenderTarget(keep.rt); R.setClearColor(keep.cc, keep.ca); R.shadowMap.enabled = shKeep; rt.dispose(); if (sun.shadow && sun.shadow.map) sun.shadow.map.dispose();
    const m0 = c0.map((v) => v / Math.max(1e-6, a0)), m2 = c2.map((v) => v / Math.max(1e-6, a2));
    return { px, B0, views, cover: +(a2 / Math.max(1e-6, a0)).toFixed(3), iou: +(I / Math.max(1e-6, U)).toFixed(3), lum0: +Y(m0).toFixed(4), lum2: +Y(m2).toFixed(4), rgb0: m0, rgb2: m2 };
  }
  // match(…) tunes level 2 to level 0: the alpha threshold (bisection) until the silhouettes cover alike, then a colour gain until the
  // crowns are as bright (crossed cards lose a flat spray seen edge-on; their faces shade a clump as one) → { alphaTest, gain, before, after }
  // one step of the colour gain: T { gy (brightness), g [r, g, b], hue (how far a channel may leave the brightness: 0.15; the species' policy) }
  // towards level 0's measured colour; true = already there
  function tone(m, T, lo, hi) {
    const y = m.lum2 > 0 ? m.lum0 / m.lum2 : 1, k = m.rgb2.map((v, e) => v > 1e-5 ? m.rgb0[e] / v : y);
    if (k.every((v) => Math.abs(v - 1) < 0.03)) return true;
    const h = T.hue == null ? 0.15 : T.hue; T.gy = Math.max(lo, Math.min(hi, T.gy * y)); for (let e = 0; e < 3; e++) T.g[e] = Math.max((1 - h) * T.gy, Math.min((1 + h) * T.gy, T.g[e] * k[e]));
    return false;
  }
  function match(THREE, R, G0, G2, o) {
    o = o || {}; const by = (n) => G2.children.find((x) => x.name === n), cards = by('cards'), ghost = by('cards shadow');
    const set = (t) => { for (const m of [cards.material, ghost && ghost.material, ghost && ghost.customDepthMaterial]) if (m) m.alphaTest = t; };
    cards.material.color.setRGB(1, 1, 1); const before = silhouettes(THREE, R, G0, G2, o); o = Object.assign({}, o, { B0: before.B0 });
    let lo = 0.04, hi = 0.85, t = cards.material.alphaTest, m = before;
    if (Math.abs(m.cover - 1) > 0.03) for (let i = 0; i < 7; i++) { t = (lo + hi) / 2; set(t); m = silhouettes(THREE, R, G0, G2, o); if (Math.abs(m.cover - 1) < 0.02) break; if (m.cover < 1) hi = t; else lo = t; }
    // (the gain iterated: tone mapping, sheen and the shared wood do not scale with it)
    // (… by channel, the hue within ±15 % of the brightness: unlit albedo on a card is greener than a crown of leaves with their sheen)
    const T = { gy: 1, g: [1, 1, 1], hue: LV().policy(G2.userData.treeCards.species).hue }; for (let i = 0; i < 4; i++) { if (tone(m, T, 0.35, 2)) break; cards.material.color.setRGB(T.g[0], T.g[1], T.g[2]); m = silhouettes(THREE, R, G0, G2, o); }
    const after = m, gain = T.gy, pt = LV().policy(G2.userData.treeCards.species).tone; if (pt && pt !== 1) cards.material.color.multiplyScalar(pt);   // (… and the species' own tone, judged by eye: model/treelevels.js policy)
    G2.userData.treeCards.match = { alphaTest: +t.toFixed(3), gain: +gain.toFixed(3), tint: T.g.map((v) => +v.toFixed(3)) };
    return { alphaTest: +t.toFixed(3), gain: +gain.toFixed(3), tint: T.g.map((v) => +v.toFixed(3)), before: { cover: before.cover, iou: before.iou, lum: [before.lum0, before.lum2] }, after: { cover: after.cover, iou: after.iou, lum: [after.lum0, after.lum2] } };
  }

  // ── LEVEL 3: the whole tree as one impostor
  let FID = 0; const FKEY = new WeakMap();
  function far(THREE, b, o) {
    o = o || {}; const TI = root.TreeImpostor; if (!TI || !TI.on(THREE)) return null;
    let G0 = null;
    const drop = () => { if (!G0) return; G0.traverse((x) => { if (x.isMesh) x.geometry.dispose(); }); G0 = null; };
    // WHAT IS PHOTOGRAPHED: level 0's own triangles, still, in the season — with the crown's own light baked in, because one quad has no
    // shadows of its own (model/treelevels.js crown): every leaf's / needle's colour × the open sky where it sits (the crown's inside
    // darker), its normal bent towards the way out of the foliage (`vol` of the species' policy: the crown lights as a volume); the wood's
    // colour × the sky at it. The bake reads of a material only its map, colour, alpha test and side — plain stand-ins; a leaf is
    // photographed from both sides with the SAME normal (two windings, front side only: the bake would turn a back face's normal round).
    const build = () => {
      if (G0) return G0;
      if (b.photo) return (G0 = b.photo(THREE, { shade: o.shade, steep: o.steep, vol: o.vol == null ? LV().policy(b.species).vol : o.vol }));   // (a MODEL species — render/treemodel.js: the file's own triangles, in the photograph's frame)
      let bb = b; if (o.season != null && o.season !== 'summer' && o.season !== 1) { const r = LV().season(b, o.season); bb = Object.assign({}, b, r.col ? (b.leaf.idx.length ? { leaf: Object.assign({}, b.leaf, { col: r.col, idx: r.idx }), stalk: Object.assign({}, b.stalk, { idx: r.stalk }) } : { needle: Object.assign({}, b.needle, { col: r.col, idx: r.idx }) }) : {}); }
      const M = TH3().materials(THREE, b.species), CR = LV().crown(b), P = LV().policy(b.species), vol = o.vol == null ? P.vol : o.vol, lo = o.shade == null ? 0.25 : o.shade, sp = o.steep == null ? 1.5 : o.steep, shade = (s) => lo + (1 - lo) * Math.min(1, Math.pow(s / 0.62, sp));   // (open from ~0.6 of the sky up; the inside falls off fast, as a shadow does)
      G0 = new THREE.Group();
      const stub = (m, side) => ({ map: m.map || null, color: m.color, alphaTest: m.alphaTest || 0, vertexColors: !!m.vertexColors, side: side == null ? m.side : side });
      const add = (g, m, name, trunk) => { const x = new THREE.Mesh(g, m); x.name = name; x.userData.trunk = !!trunk; G0.add(x); };
      const foliage = (L, m, name, back) => {
        if (!L.idx.length) return;
        const g = TH3().geo(THREE, L.pos, L.idx, L.uv || null, L.col), nA = g.attributes.normal.array, n = L.pos.length / 3, col = new Float32Array(L.col.length), I = L.idx, two = new Uint32Array(I.length * 2);
        for (let v = 0; v < n; v++) {
          const c = CR.at(L.pos[v * 3], L.pos[v * 3 + 1], L.pos[v * 3 + 2]), k = shade(c[0]); col[v * 3] = L.col[v * 3] * k; col[v * 3 + 1] = L.col[v * 3 + 1] * k; col[v * 3 + 2] = L.col[v * 3 + 2] * k;
          let x = nA[v * 3], y = nA[v * 3 + 1], z = nA[v * 3 + 2]; if (x * c[1] + y * c[2] + z * c[3] < 0) { x = -x; y = -y; z = -z; }
          x += (c[1] - x) * vol; y += (c[2] - y) * vol; z += (c[3] - z) * vol; const l = Math.hypot(x, y, z) || 1; nA[v * 3] = x / l; nA[v * 3 + 1] = y / l; nA[v * 3 + 2] = z / l;
        }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3));
        // (the leaves' BACKS their own mesh, in the back's colour: a laurel's pale undersides, a silver palm's — the flecks a crown is known by)
        if (back) { const rv = new Uint32Array(I.length); for (let t = 0; t < I.length; t += 3) { rv[t] = I[t]; rv[t + 1] = I[t + 2]; rv[t + 2] = I[t + 1]; }
          const g2 = new THREE.BufferGeometry(); for (const a of Object.keys(g.attributes)) g2.setAttribute(a, g.attributes[a]); g2.setIndex(new THREE.BufferAttribute(rv, 1));
          g.setIndex(new THREE.BufferAttribute(I, 1)); add(g, stub(m, THREE.FrontSide), name); add(g2, stub(back, THREE.FrontSide), name + ' (backs)'); return; }
        two.set(I); for (let t = 0; t < I.length; t += 3) { two[I.length + t] = I[t]; two[I.length + t + 1] = I[t + 2]; two[I.length + t + 2] = I[t + 1]; }
        g.setIndex(new THREE.BufferAttribute(two, 1)); add(g, stub(m, THREE.FrontSide), name);
      };
      foliage(bb.leaf, M.leafFront || {}, 'leaves', M.leafBack); foliage(bb.needle, M.needle || {}, 'needles');
      if (bb.stalk.idx.length) add(TH3().geo(THREE, bb.stalk.pos, bb.stalk.idx), stub(M.petiole), 'petioles');
      // (the wood: young wood · bark as two meshes — the photograph takes ONE material a mesh; the bark is the TRUNK, never thinner than a frame's pixel)
      const I = b.bark.idx, y1 = b.bark.young[1], bc = new Float32Array(b.bark.col.length), bp = b.bark.pos;
      for (let v = 0; v < bp.length / 3; v++) { const k = shade(CR.at(bp[v * 3], bp[v * 3 + 1], bp[v * 3 + 2])[0]); bc[v * 3] = b.bark.col[v * 3] * k; bc[v * 3 + 1] = b.bark.col[v * 3 + 1] * k; bc[v * 3 + 2] = b.bark.col[v * 3 + 2] * k; }
      for (let i = 0; i < bc.length; i++) bc[i] *= 0.65;                       // (the wood under a crown stands in its shadow)
      const bg = TH3().geo(THREE, bp, I, b.bark.uv, bc);
      for (const [s, n, m, name] of [[0, y1, M.stalk, 'young wood'], [y1, I.length - y1, M.bark, 'old bark']]) {
        if (!n) continue; const g = new THREE.BufferGeometry(); for (const a of Object.keys(bg.attributes)) g.setAttribute(a, bg.attributes[a]);
        g.setIndex(new THREE.BufferAttribute(I.subarray(s, s + n), 1)); add(g, stub(m), name, m === M.bark && !(b.T && b.T.stems > 1));   // (a clump of thin stems widened to a pixel each = a block)
      }
      return G0;
    };
    if (!FKEY.has(b)) FKEY.set(b, ++FID);
    const rec = TI.shapeRec(THREE, 'hires#' + FKEY.get(b) + '|' + b.species + '|' + (o.season == null ? 'summer' : o.season) + '|' + (o.vol == null ? '' : o.vol) + '|' + (o.shade == null ? '' : o.shade) + '|' + (o.bias == null ? '' : o.bias) + '|' + (o.steep == null ? '' : o.steep), build); if (!rec) return null;
    rec.mat.color.setScalar(o.gain == null ? 1.1 : o.gain);   // (measured: the crown as bright as level 0's, from the sun's side and against it)
    TI.setFade(THREE, 0, 0.01, rec.fade);                                 // (shown whole: the level is picked by the tree's size on screen — pick())
    const G = new THREE.Group(); G.name = 'tree (level 3: impostor) ' + b.species; G.rotation.x = -Math.PI / 2;
    // (it casts its shadow; it takes none: the shadow of a quad turned to the sun falls across the quad turned to the eye — a line through
    //  the crown; its own shade is in its photographs)
    const m = TI.mesh(THREE, rec, o.shadows !== false); m.name = 'impostor'; m.receiveShadow = false; G.add(m);
    // COVERAGE, not a cut (o.a2c false = the impostor's own alpha test): a crown this small is mostly pixels a leaf covers in PART — the
    // tree's own, antialiased, are airy; a hard cut made them solid or gone (a blob with holes). The blended coverage of the three
    // photographs goes out as the pixel's alpha → the multisampled view keeps that share of its samples (alpha to coverage, as the cards).
    // The cut stays as the middle of a short ramp (matchFar tunes it): crisp gaps, soft edges. A patch of this record's own material: if the impostor's
    // shader text changes, nothing is replaced and it draws with its alpha test, as before.
    if (o.a2c !== false && !rec.a2c) {
      rec.a2c = true; const prev = rec.mat.onBeforeCompile, key = rec.mat.customProgramCacheKey; rec.mat.alphaToCoverage = true;
      // (and the LEAVES' light, as level 0's sheets: the sun through them from behind — a crown seen against the sun glows at its rim, it is
      //  not black — and no mirror glint off a quad: a crown's leaves face every way)
      const ramp = (0.36 + 0.5 * (o.veil == null ? (LV().policy(b.species).veil || 0) : o.veil)).toFixed(2);
      const Ms = root.TreeHires.MATS[b.species] || { leafFront: { translucency: 0.35 } }, Lf = Ms.leafFront || Ms.needle || {}, tt = Ms.transmission || [1, 1, 1], tr = (Lf.translucency || 0) * 0.95, UT = { value: new THREE.Vector3(tt[0] * tr, tt[1] * tr, tt[2] * tr) }; rec.farTr = UT;
      const UR = { value: +ramp }; rec.farRamp = UR;   // (the ramp's width, live: the lab's impostor panel)
      rec.mat.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); sh.uniforms.uFarTr = UT; sh.uniforms.uFarRamp = UR; sh.fragmentShader = 'uniform vec3 uFarTr; uniform float uFarRamp;\n' + sh.fragmentShader
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n#if NUM_DIR_LIGHTS > 0\n{ float bl = max( 0.0, dot( -normal, directionalLights[ 0 ].direction ) ); reflectedLight.directDiffuse += directionalLights[ 0 ].color * bl * uFarTr * diffuseColor.rgb; }\n#endif\nreflectedLight.directSpecular *= 0.15;')
        .replace('if (impA < uImpCut || impHash(gl_FragCoord.xy) >= impFadeT()) discard;',
        'if (impHash(gl_FragCoord.xy) >= impFadeT()) discard; diffuseColor.a = clamp((impA - uImpCut) / min(uFarRamp, 1.9 * uImpCut) + 0.5, 0.0, 1.0); if (diffuseColor.a < 0.06) discard;')
        .split('texture2D(uImpAlb, impAt(ij, l))').join('texture2D(uImpAlb, impAt(ij, l), ' + (o.bias == null ? -0.75 : o.bias).toFixed(2) + ')'); };   // (a finer mip: a far crown keeps its grain)
      rec.mat.customProgramCacheKey = function () { return key.call(this) + '|a2c'; }; rec.mat.needsUpdate = true;
    }
    G.userData = { treeFar: { species: b.species, tris: 2, grid: rec.N, res: rec.res, ready: () => { const ok = rec.state === 'ready'; if (ok) drop(); return ok; }, failed: () => rec.state === 'failed', rec } };
    if (o.at) G.position.set(o.at[0], o.at[1] || 0, o.at[2] || 0);
    G.updateMatrixWorld(true); return G;
  }

  // level 3 MEASURED against level 0 (silhouettes(…), small, from 4 sides, the sun with its shadows): the coverage cut until the impostor
  // covers what the tree covers at that size (a blend of three photographs fills the crown's gaps), then its COLOUR by channel until the
  // crown is as bright and as green as level 0's in its own shade (the bake's crown shade is a model; this is the measure — the hue kept
  // within ±15 % of the brightness' gain) → { cut, gain [r, g, b], before, after }
  function matchFar(THREE, R, G0, G3, o) {
    o = Object.assign({ px: 96 }, o || {}); const rec = G3.userData.treeFar.rec, U = rec.U.uImpCut, v3 = G3.visible; G3.visible = true;
    const before = silhouettes(THREE, R, G0, G3, o); let lo = 0.15, hi = 0.9, t = U.value, m = before; o.B0 = before.B0;
    if (Math.abs(m.cover - 1) > 0.03) for (let i = 0; i < 7; i++) { t = (lo + hi) / 2; U.value = t; m = silhouettes(THREE, R, G0, G3, o); if (Math.abs(m.cover - 1) < 0.02) break; if (m.cover < 1) hi = t; else lo = t; }
    // … and the sun THROUGH the crown: level 0 seen against the sun ÷ from the sun's side, the impostor's the same (a willow's veil is as
    // bright from behind; a boxwood is not) — the impostor's back light scaled until the two sides stand as level 0's do
    const g0 = rec.mat.color.r, T = { gy: g0, g: [g0, g0, g0], hue: LV().policy(G3.userData.treeFar.species).hue }, FT = rec.farTr; let thru = 1;
    const sides = (q) => { let f0 = 0, f2 = 0, b0 = 0, b2 = 0; for (const v of q.views) if (v.sun > 0) { f0 += v.lum0; f2 += v.lum2; } else { b0 += v.lum0; b2 += v.lum2; } return f2 > 0 && b2 > 0 && f0 > 0 ? (b0 / f0) / (b2 / f2) : 1; };
    if (o.tone !== false) for (let i = 0; i < 6; i++) {
      const sd = FT ? sides(m) : 1, okT = tone(m, T, 0.3, 2.2), okS = Math.abs(sd - 1) < 0.05 || thru <= 0.2 || thru >= 8; if (okT && okS) break;
      if (!okS) { const k = Math.max(0.6, Math.min(1.8, Math.pow(sd, 1.5))); thru = Math.max(0.2, Math.min(8, thru * k)); if (FT.value.lengthSq() < 1e-4) FT.value.set(0.06, 0.07, 0.03); else FT.value.multiplyScalar(k); }
      rec.mat.color.setRGB(T.g[0], T.g[1], T.g[2]); m = silhouettes(THREE, R, G0, G3, o);
    }
    const g = T.g, pt = LV().policy(G3.userData.treeFar.species).tone; if (pt && pt !== 1) rec.mat.color.multiplyScalar(pt);
    G3.visible = v3; G3.userData.treeFar.cut = +t.toFixed(3); G3.userData.treeFar.gain = g.map((v) => +v.toFixed(3)); G3.userData.treeFar.thru = +thru.toFixed(2);
    return { cut: +t.toFixed(3), gain: g.map((v) => +v.toFixed(3)), thru: +thru.toFixed(2), sides: +sides(m).toFixed(2), before: { cover: before.cover, iou: before.iou, lum: [before.lum0, before.lum2] }, after: { cover: m.cover, iou: m.iou, lum: [m.lum0, m.lum2] } };
  }

  function dispose(x) {
    if (!x) return;
    if (x.userData && x.userData.treeFar) { if (x.parent) x.parent.remove(x); return; }   // (its atlases are the impostor cache's: least recently used out first)
    if (x.color && x.normal) { x.color.dispose(); x.normal.dispose(); return; }
    x.traverse((m) => { if (m.isMesh) { m.geometry.dispose(); for (const q of [].concat(m.material)) if (q.customProgramCacheKey && /wind/.test(q.customProgramCacheKey())) q.dispose(); } });
    for (const m of (x.userData.own || [])) m.dispose(); if (x.userData.pivTex) x.userData.pivTex.dispose(); made.delete(x); if (x.parent) x.parent.remove(x);
  }

  if (root.MemLedger && root.MemLedger.register) root.MemLedger.register('trees.cards', () => ({ walk: [...made] }));
  root.TreeCards3D = { bake, group, far, matchFar, pick, match, silhouettes, dispose, subsets, made, cardMaterial };   // (cardMaterial: render/treehiresapp.js)
})(typeof window !== 'undefined' ? window : globalThis);
