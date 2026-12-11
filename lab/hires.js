/* ─── lab/hires.js — LAB: the high-resolution tree (model/treehires.js) — one tree, orbit, tracer stills, the CC0 references beside it. (dev only)
 *   Page: index.html. Console: window.HiresLab
 *     grow({ species, seed, H })       → the build's stats + plan() (also shown in the panel)
 *     view('tree' | 'branch' | 'under' | 'edge', { on: 'ref' })   the camera: whole tree · a sunlit branch close up · under a branch against
 *                                        the sun (back-lit: the light through the leaves) · a branch edge-on (no flat sheet from the side)
 *     await ref('island_tree_01' | 'jacaranda_tree' | 'fir_tree_01' | '')   a Poly Haven CC0 tree (reference/trees/) beside ours, same light
 *     await trace({ spp, w })          the EX3D tracer (WebGPU) on the current view: the same three.js meshes and materials through
 *                                        PTFromApp.builder → PTScene → PTTracer, as a final render takes them; resolves when done
 *     await measure(frames)            live view: GPU ms a frame with / without the tree (timer queries, the median; sun shadows on)
 *     plan()                           TreeHires.plan for the grown tree: tris / MB / ms per level and tier
 *     season(s)                        'spring' · 'summer' · 'autumn' · 'late' · 'winter' or 0 … 3 (leaf colours + the kept leaves)
 *     wind({ speed, dir, gusts })      the project's wind (render/wind.js — here a stand-in model; the app's own when it runs): the live
 *                                        view sways (leaf flutter · twig · limb · stem) while speed > 0; the tracer takes the rest pose
 *     level(0 | 3 | 'auto')            which level shows (the tree · its impostor; no cards, no levels between - owner 2026-12-10): auto = by the tree's height on screen (≥ 25 % of the view: level 0)
 */
(function (root) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const state = (s) => { $('state').textContent = s; console.log('[hires] ' + s); };
  const SUN = (() => { const v = [0.48, 0.62, 0.36], L = Math.hypot(...v); return v.map((x) => x / L); })();
  let THREE, R, scene, cam, sunL, ground, tree = null, tree3 = null, lvMode = '0', built = null, refG = null, refName = '', T = null, traced = false, showMode = 'shaded', sk3 = null, heroOn = false, C2 = null, key2 = '';
  const orbit = { az: 0.6, el: 0.25, dist: 30, tgt: null };
  const walk = { on: false, x: 0, z: 0, yaw: 0, pitch: -0.06, v: 1.4, eye: 1.7, t: 0, raf: 0, stop: false };   // the Field's walk: an eye that moves in a straight line

  // (the lab has no project: render/wind.js reads its wind from a stand-in model; the Quality settings: a small table of the lab's own)
  if (!root.Quality) root.Quality = { v: {}, get(k) { return this.v[k]; }, set(k, x) { this.v[k] = x; } };
  if (!root.Store) root.Store = { state: { model: { wind: { on: true, speed: 0, dir: 30, gusts: 0.3, seed: 1 } } } };
  let loop = 0;
  function wind(o) {
    const w = root.Store.state.model.wind = Object.assign({}, root.Store.state.model.wind, o || {});
    if ($('wind')) { $('wind').value = w.speed; $('windv').textContent = w.speed + ' m/s'; $('wdir').value = w.dir; $('wgust').value = w.gusts; }
    if (!loop && w.on && w.speed > 0) { const step = () => { loop = 0; if (traced || !(root.Store.state.model.wind.speed > 0)) { draw(); return; } root.Wind.tick(THREE); root.TreeHires3D.tick(); draw(); loop = requestAnimationFrame(step); }; loop = requestAnimationFrame(step); }
    else { try { root.Wind.tick(THREE); } catch (e) { /* no wind system */ } draw(); }   // (a last tick: at 0 m/s the uniform kept its old amount and the grass went on swaying)
    return w;
  }
  async function init() {
    const P = await root.PTFromApp.bundle(); THREE = P.THREE;
    R = new THREE.WebGLRenderer({ canvas: $('view'), antialias: true });
    R.setPixelRatio(Math.min(2, devicePixelRatio)); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap;
    R.toneMapping = THREE.ACESFilmicToneMapping; R.outputColorSpace = THREE.SRGBColorSpace;
    scene = new THREE.Scene(); scene.background = new THREE.Color(0x9fb9d6);
    cam = new THREE.PerspectiveCamera(45, 1, 0.01, 2000); orbit.tgt = new THREE.Vector3(0, 6, 0);
    scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x4a4030, 0.9));
    sunL = new THREE.DirectionalLight(0xfff1dc, 3.2); sunL.position.set(SUN[0] * 60, SUN[1] * 60, SUN[2] * 60); sunL.castShadow = true;
    Object.assign(sunL.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, near: 1, far: 140 }); sunL.shadow.mapSize.set(4096, 4096); sunL.shadow.bias = -0.0004; sunL.shadow.normalBias = 0.02;
    scene.add(sunL, sunL.target);
    ground = new THREE.Mesh(new THREE.CircleGeometry(80, 64), new THREE.MeshStandardMaterial({ color: 0x55603f, roughness: 1 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
    const cv = $('view'); let drag = null;
    const PT = new Map(); let pinch = 0;                                 // (a phone: two fingers = zoom)
    cv.addEventListener('pointerdown', (e) => { PT.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; drag = { x: e.clientX, y: e.clientY, b: e.button }; cv.setPointerCapture(e.pointerId); });
    const up = (e) => { PT.delete(e.pointerId); pinch = 0; drag = null; }; cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointermove', (e) => {
      if (PT.has(e.pointerId)) PT.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (PT.size >= 2) { const [a, b] = [...PT.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch > 0 && d > 0) { orbit.dist = Math.max(0.15, orbit.dist * pinch / d); place(); } pinch = d; return; }
      if (!drag) return; const dx = e.clientX - drag.x, dy = e.clientY - drag.y; drag.x = e.clientX; drag.y = e.clientY;
      if (walk.on && field) { walk.yaw += dx * 0.004; walk.pitch = Math.max(-1.3, Math.min(0.6, walk.pitch + dy * 0.004)); place(); return; }
      if (drag.b === 2 || e.shiftKey) { const k = orbit.dist * 0.0015, r = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), u = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1); orbit.tgt.addScaledVector(r, -dx * k).addScaledVector(u, dy * k); }
      else { orbit.az -= dx * 0.006; orbit.el = Math.max(-1.4, Math.min(1.5, orbit.el + dy * 0.006)); }
      place();
    });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('wheel', (e) => { if (walk.on && field) { walk.eye = Math.max(0.25, Math.min(30, walk.eye * Math.exp(e.deltaY * 0.001))); place(); e.preventDefault(); return; } orbit.dist = Math.max(0.15, orbit.dist * Math.exp(e.deltaY * 0.001)); place(); e.preventDefault(); }, { passive: false });
    addEventListener('resize', () => draw());
    $('go').onclick = () => grow();
    for (const b of document.querySelectorAll('[data-v]')) b.onclick = () => view(b.dataset.v);
    $('trace').onclick = () => trace();
    $('park').onclick = () => parkAll(); $('lvs').onchange = () => grow({ keepView: true });
    $('live').onclick = () => { document.body.classList.remove('traced'); traced = false; if (T) T.stop(); wind(); };
    $('ref').onchange = () => ref($('ref').value);
    $('sp').onchange = () => grow();
    $('season').onchange = () => season($('season').value);
    $('wind').oninput = () => wind({ speed: +$('wind').value || 0 });
    $('wdir').onchange = () => wind({ dir: +$('wdir').value || 0 }); $('wgust').onchange = () => wind({ gusts: +$('wgust').value || 0 });
    for (const b of document.querySelectorAll('[data-m]')) b.onclick = () => mode(b.dataset.m);
    for (const b of document.querySelectorAll('[data-l]')) b.onclick = () => lod(b.dataset.l);
    for (const b of document.querySelectorAll('[data-px]')) b.onclick = () => onScreen(+b.dataset.px);
    $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
    if ($('mfile')) { $('mload').onclick = () => $('mfile').click(); $('mfile').onchange = () => { if ($('mfile').files.length) modelLoad($('mfile').files).then(() => { $('mfile').value = ''; }); }; $('msave').onclick = () => modelSave(); $('mdel').onclick = () => modelRemove(); modelList(); } $('form').onchange = () => grow();
    $('sdp').onclick = () => seedStep(-1); $('sdn').onclick = () => seedStep(1); $('seed').onchange = () => grow({ keepView: true });
    $('habr').onclick = () => habit(null);
    $('habc').onclick = () => { const sp = $('sp').value, t = JSON.stringify({ [sp]: habitOf(sp) || {} }); console.log('habit', t); if (navigator.clipboard) navigator.clipboard.writeText(t).catch(() => 0); state('copied ' + t); };
    $('fold').onclick = () => { document.body.classList.toggle('min'); draw(); }; impUI(); calInit(); fieldInit(); if (matchMedia('(pointer: coarse)').matches && !/[?&]tier=/.test(location.search)) $('tier').value = 'phone';
    addEventListener('keydown', (e) => { if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return; if (e.key === 'ArrowLeft') step(-1); if (e.key === 'ArrowRight') step(1); if (e.key === 'ArrowUp') seedStep(1); if (e.key === 'ArrowDown') seedStep(-1); });
    grow();
  }
  function place() {
    if (walk.on && field && !patch.busy) { const cp = Math.cos(walk.pitch); cam.position.set(walk.x, walk.eye, walk.z); cam.lookAt(walk.x + Math.sin(walk.yaw) * cp, walk.eye + Math.sin(walk.pitch), walk.z + Math.cos(walk.yaw) * cp); cam.near = 0.03; cam.updateProjectionMatrix(); draw(); return; }
    const c = Math.cos(orbit.el);
    cam.position.set(orbit.tgt.x + Math.sin(orbit.az) * c * orbit.dist, orbit.tgt.y + Math.sin(orbit.el) * orbit.dist, orbit.tgt.z + Math.cos(orbit.az) * c * orbit.dist);
    cam.lookAt(orbit.tgt); cam.near = Math.max(0.005, orbit.dist * 0.004); cam.updateProjectionMatrix();
    draw();
  }
  function draw() {
    if (showMode === '2d' && !park) return draw2d();
    const w = innerWidth, h = innerHeight; R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    if (park) { parkPick(h); R.render(scene, cam); return; }
    if (field) return fieldDraw();
    thinFrame(h, !forest); if (thin.on && thin.ready === tree) $('thinout').textContent = forest ? '' : 'leaves × ' + (1 / (thin.s * thin.s)).toFixed(2) + ', each × ' + thin.s.toFixed(2) + ' · ' + thin.tris.toLocaleString() + ' of ' + built.stats.tris.total.toLocaleString() + ' triangles';
    if (forest) return forestDraw(w, h);
    if (imp.view && tree && showMode !== 'skel') { if (tree3 && tree3.userData.treeFar.ready()) return impDraw(w, h); if (!imp.busy && built) impBake(); }
    if (lvMode === 'auto' && showMode !== 'skel' && tree3) { const p = pol(); root.TreeCards3D.pick(cam, tree, null, h, 0, tree3, p.far); }
    R.render(scene, cam);
  }

  // ── THE LAWN'S PLANTS (render/greenery.js: dandelions, weeds, clover, herbs, ferns, shrubs, tussocks, the wildflowers) in the SAME
  // pipeline: each one alone at its real size, photographed into an impostor and measured like a tree. 'g:<name>' in the species list.
  const GROUND = (() => { const L = { 'dandelion': [['dandelion#0', 'dhead#1'], 0.12], 'dandelion clock': [['dandelion#1', 'clock#1'], 0.13], 'weed rosette': [['rosette#0'], 0.17], 'ribwort': [['rosette#1'], 0.17], 'low rosette': [['rosette#2'], 0.15],
      'clover': [['clover#1'], 0.16], 'herb': [['herb'], 0.22], 'fern': [['fern'], 0.67], 'tussock': [['tussock#0'], 0.57], 'seed grass': [['seedgrass#0'], 0.87], 'sedge': [['sedge#0'], 0.7], 'low shrub': [['shrub#0'], 0.67] };
    const F = (root.GREENERY && root.GREENERY.FLOWERS) || [], k = [1, 1, 1, 1, 1.6, 0.6, 1, 1.5, 2.2, 1.1, 3.4, 3.8, 2.4, 2.6, 4.6, 1.5, 8.2],
      tint = { 0: 0x8a6fd1, 6: 0xf2d23c, 7: 0x4f6fd8, 8: 0x8d4fb0, 9: 0xe08ab8, 10: 0xd86aa0, 11: 0x9a8ae0, 12: 0x7a6fc0, 13: 0xfff7b8 };
    F.forEach((n, v) => { L['flower: ' + n] = [['fstem', 'fhead#' + v], 0.29 * (k[v] || 1), tint[v]]; }); return L; })();
  function groundGroup(name, zUp) {
    const [kinds, size, tint] = GROUND[name], G = new THREE.Group(), base = root.GREENERY.material(THREE);
    for (const kd of kinds) { let mt = base; if (tint != null && /^fhead/.test(kd)) { mt = base.clone(); mt.color.setHex(tint); }
      const m = new THREE.Mesh(root.GREENERY.geo(THREE, kd), mt); m.castShadow = true; m.receiveShadow = true; G.add(m); }
    if (zUp) { const M = new THREE.Matrix4().makeRotationX(Math.PI / 2).multiply(new THREE.Matrix4().makeScale(size, size, size)); for (const m of G.children) { m.geometry = m.geometry.clone().applyMatrix4(M); } G.updateMatrixWorld(true); return G; }   // (the photograph's frame: z up, real size, in the triangles themselves)
    G.scale.setScalar(size);
    return G;
  }
  function groundGrow(sp, o) {
    const name = sp.slice(2), t0 = performance.now(); if (!GROUND[name]) { state('no such lawn plant: ' + name); return null; }
    tree = groundGroup(name); scene.add(tree); tree.updateMatrixWorld(true); let tris = 0; tree.traverse((x) => { if (x.isMesh) tris += (x.geometry.index ? x.geometry.index.count : x.geometry.attributes.position.count) / 3; });
    const bb = new THREE.Box3().setFromObject(tree);
    built = { species: sp, ground: true, H: Math.max(0.02, bb.max.y - bb.min.y), stats: { ms: Math.round(performance.now() - t0), tris: { total: tris } } }; heroOn = false;
    if (!(o && o.keepView)) view('tree'); vis(); draw(); setTimeout(draw, 400);                 // (its photographed leaves: one atlas, on its way)
    state(name + ' · ' + (built.H * 100).toFixed(0) + ' cm · ' + tris + ' triangles'); return { stats: built.stats };
  }
  async function groundFar() {
    const TI = root.TreeImpostor, name = built.species.slice(2), t0 = performance.now(); if (!TI || !TI.on(THREE)) return null;
    const rec = TI.shapeRec(THREE, 'ground|' + name, () => groundGroup(name, true)); if (!rec) { state('no impostor (over the budget)'); return null; }
    TI.setFade(THREE, 0, 0.01, rec.fade);
    const G = new THREE.Group(); G.rotation.x = -Math.PI / 2; const m = TI.mesh(THREE, rec, true); m.receiveShadow = false; G.add(m);
    G.userData = { treeFar: { species: built.species, tris: 2, grid: rec.N, res: rec.res, ready: () => rec.state === 'ready', failed: () => rec.state === 'failed', rec } };
    tree3 = G; tree3.visible = false; scene.add(tree3); G.updateMatrixWorld(true); const of = tree3, u = G.userData.treeFar;
    await new Promise((ok) => { const t = setInterval(() => { if (tree3 !== of || u.ready() || u.failed() || performance.now() - t0 > 30000) { clearInterval(t); ok(); } }, 50); });
    if (tree3 !== of) return null; vis(); draw();
    return { match: null, ready: u.ready(), grid: u.grid, res: u.res, atlas: u.grid * u.res, ms: Math.round(performance.now() - t0) };
  }

  // ── THE NEAR TREE THINNED BY ITS SIZE ON SCREEN (owner 2026-12-10: "thin near trees") — the same mesh, nothing baked, no extra memory:
  //   the leaves (fascicles) are DRAWN IN A SHUFFLED ORDER, so any share k of them is the first k of the index (a draw range);
  //   each vertex knows its leaf's base and its leaf's rank (0 … 1): the shader grows the kept leaves by s = 1 / √k about their bases (the
  //   crown as full) and shrinks those about to go (rank just under k) to nothing — zooming never pops; s comes from the LEAF'S size on
  //   screen (thin.px: the smallest a leaf is drawn) — no distance anywhere; the wood is drawn thickest first: twigs under ~0.25 px go.
  //   In the forest the plants are grouped in steps of √2 of s (one instanced draw a step), the shader's s exact per plant.
  const thin = { on: false, px: 1.5, U: null, ready: null, leaf: 0.1, H: 1, parts: [], smax: 8 };
  const THIN_HEAD = 'attribute vec3 tBase; attribute float tRank; uniform vec4 uThin; uniform vec4 uThinC;\n';
  const THIN_GLSL = `
  if (uThin.x > 0.5) {
  #ifdef USE_INSTANCING
    vec3 tO = (modelMatrix * instanceMatrix)[3].xyz;
  #else
    vec3 tO = modelMatrix[3].xyz;
  #endif
    float tS = clamp(uThin.z * distance(uThinC.xyz, tO + vec3(0.0, uThinC.w, 0.0)) / (uThin.y * uThin.w), 1.0, ${'8.0'}), tK = 1.0 / (tS * tS);
    transformed = tBase + (transformed - tBase) * tS * mix(1.0, 1.11, clamp((tS - 1.0) * 4.0, 0.0, 1.0)) * (1.0 - smoothstep(tK * 0.7, tK, tRank));   // (× 1.11: the area the shrinking leaves give up)
  }`;
  function thinPatch(m) {
    if (!m || m.userData.thinPatched) return; const prev = m.onBeforeCompile, key = m.customProgramCacheKey ? m.customProgramCacheKey.bind(m) : null;
    m.onBeforeCompile = (sh, r) => { if (prev) prev.call(m, sh, r); sh.uniforms.uThin = thin.U.a; sh.uniforms.uThinC = thin.U.c; sh.vertexShader = THIN_HEAD + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + THIN_GLSL); };
    m.customProgramCacheKey = () => (key ? key() : '') + '|thin'; Object.defineProperty(m.userData, 'thinPatched', { value: true, enumerable: false }); m.needsUpdate = true;
  }
  // the tree in view made ready: the shuffled order, the two attributes, the wood sorted — once per tree
  const THINNED = new WeakMap();
  function thinPrepOf(G, b) {
    if (THINNED.has(G)) return THINNED.get(G);
    if (!thin.U) thin.U = { a: { value: new THREE.Vector4(0, 0.1, 2.5, 500) }, c: { value: new THREE.Vector4(0, 0, 0, 1) } };
    const parts = []; let leaf = 0.1;
    const foliage = (mesh, nv, nt, n, sizeOf, extra) => {
      const g = mesh.geometry, I = g.index.array; if (I.length !== n * nt * 3 || g.attributes.position.count < n * nv) return false;
      const P = g.attributes.position.array, order = new Uint32Array(n), rank = new Float32Array(n), key = new Float32Array(n);
      for (let i = 0; i < n; i++) { order[i] = i; key[i] = (i * 0.6180339887498949) % 1; } order.sort((x, y) => key[x] - key[y]);
      const I2 = new Uint32Array(I.length), base = new Float32Array(g.attributes.position.count * 3), rk = new Float32Array(g.attributes.position.count);
      for (let j = 0; j < n; j++) { const i = order[j]; rank[i] = j / n; I2.set(I.subarray(i * nt * 3, (i + 1) * nt * 3), j * nt * 3); }
      for (let i = 0; i < n; i++) { let bx, by, bz; const c = sizeOf(i);
        if (c) { bx = c[0]; by = c[1]; bz = c[2]; } else { bx = by = bz = 0; for (let v = 0; v < nv; v++) { bx += P[(i * nv + v) * 3]; by += P[(i * nv + v) * 3 + 1]; bz += P[(i * nv + v) * 3 + 2]; } bx /= nv; by /= nv; bz /= nv; }
        for (let v = 0; v < nv; v++) { const q = i * nv + v; base[q * 3] = bx; base[q * 3 + 1] = by; base[q * 3 + 2] = bz; rk[q] = rank[i]; } }
      g.setIndex(new THREE.BufferAttribute(I2, 1)); g.setAttribute('tBase', new THREE.BufferAttribute(base, 3)); g.setAttribute('tRank', new THREE.BufferAttribute(rk, 1));
      thinPatch(mesh.material); if (mesh.customDepthMaterial) thinPatch(mesh.customDepthMaterial);
      parts.push({ mesh, kind: 'leaf', n, per: nt * 3 });
      if (extra && extra.geometry.index.array.length === n * extra.st * 3) { const J = extra.geometry.index.array, J2 = new Uint32Array(J.length); for (let j = 0; j < n; j++) J2.set(J.subarray(order[j] * extra.st * 3, (order[j] + 1) * extra.st * 3), j * extra.st * 3); extra.geometry.setIndex(new THREE.BufferAttribute(J2, 1)); parts.push({ mesh: extra.mesh, kind: 'stalk', n, per: extra.st * 3 }); }
      return true;
    };
    const by = {}; G.traverse((x) => { if (x.isMesh) by[x.name] = x; });
    if (by.leaves && b.leaf.turn && b.leaf.nv) { const n = b.leaf.turn.length, B = b.leaf.base;
      if (foliage(by.leaves, b.leaf.nv, b.leaf.nt, n, (i) => (B ? [B[i * 3], B[i * 3 + 1], B[i * 3 + 2]] : null), by.petioles ? { mesh: by.petioles, geometry: by.petioles.geometry, st: b.leaf.stalkTris } : null)) {
        const P = by.leaves.geometry.attributes.position.array, nv = b.leaf.nv; let s = 0, m = Math.min(n, 400); for (let q = 0; q < m; q++) { const i = Math.floor(q * n / m); let e = 0; for (let v = 0; v < nv; v++) e = Math.max(e, Math.hypot(P[(i * nv + v) * 3] - B[i * 3], P[(i * nv + v) * 3 + 1] - B[i * 3 + 1], P[(i * nv + v) * 3 + 2] - B[i * 3 + 2])); s += e; } leaf = s / m; } }
    if (by.needles && b.needle.idx.length) { const S = root.TreeHires.SPECIES[b.species], T = root.TreeHires.TEMPLATES[S.template], nv = T.pts.length * b.needle.per, nt = T.tris.length * b.needle.per, n = Math.floor(b.needle.pos.length / 3 / nv);
      if (foliage(by.needles, nv, nt, n, () => null)) { const P = by.needles.geometry.attributes.position.array; let s = 0, m = Math.min(n, 400); for (let q = 0; q < m; q++) { const i = Math.floor(q * n / m); s += Math.hypot(P[i * nv * 3] - P[(i * nv + nv - 1) * 3], P[i * nv * 3 + 1] - P[(i * nv + nv - 1) * 3 + 1], P[i * nv * 3 + 2] - P[(i * nv + nv - 1) * 3 + 2]); } leaf = Math.max(leaf === 0.1 ? 0 : leaf, s / m) || 0.1; } }
    if (by.bark && b.bark.r) {                                              // the wood: each material's triangles thickest first → a thinner twig = further down the index
      const g = by.bark.geometry, I = g.index.array, r = b.bark.r, I2 = new Uint32Array(I.length), G = g.groups.length ? g.groups.map((q) => ({ start: q.start, count: q.count, materialIndex: q.materialIndex })) : [{ start: 0, count: I.length, materialIndex: 0 }], rs = [];
      for (const q of G) { const nT = q.count / 3, ord = new Uint32Array(nT), mr = new Float32Array(nT); for (let t = 0; t < nT; t++) { ord[t] = t; const a = q.start + t * 3; mr[t] = Math.max(r[I[a]], r[I[a + 1]], r[I[a + 2]]); } ord.sort((x, y) => mr[y] - mr[x]);
        const sr = new Float32Array(nT); for (let j = 0; j < nT; j++) { const a = q.start + ord[j] * 3; I2[q.start + j * 3] = I[a]; I2[q.start + j * 3 + 1] = I[a + 1]; I2[q.start + j * 3 + 2] = I[a + 2]; sr[j] = mr[ord[j]]; } rs.push(sr); }
      g.setIndex(new THREE.BufferAttribute(I2, 1)); parts.push({ mesh: by.bark, kind: 'wood', groups: G, rs });
    }
    for (const p of parts) p.full = p.mesh.geometry.index.count;
    const out = { parts, leaf }; THINNED.set(G, out); return out;
  }
  function thinPrep() {
    if (!tree || !built || built.ground || built.model) return null; if (thin.ready === tree) return thin;
    const q = thinPrepOf(tree, built); thin.parts = q.parts; thin.leaf = q.leaf; thin.H = built.H; thin.ready = tree; return thin;
  }
  // how much of each part a plant at growth s draws: leaves / stalks the first 1 / s², the wood down to a twig 0.6 px thick
  function thinCounts(p, s) {
    if (p.kind === 'wood') { const rmin = s > 1.001 ? 0.12 * thin.leaf * s / thin.px : 0; return p.groups.map((q, gi) => { const sr = p.rs[gi]; let lo = 0, hi = sr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (sr[m] >= rmin) lo = m + 1; else hi = m; } return lo * 3; }); }
    if (p.kind === 'stalk' && s > 4) return [0];
    return [Math.min(p.n, Math.ceil(p.n / (s * s))) * p.per];
  }
  const thinS = (dist, h) => Math.max(1, Math.min(thin.smax, thin.px * dist / (thin.leaf * (h / (2 * Math.tan(cam.fov * Math.PI / 360))))));
  // before a frame: the uniforms, and (the single tree) its own draw ranges
  function thinFrame(h, single) {
    const on = thin.on && thinPrep(); if (!thin.U) return 0; thin.U.a.value.set(on ? 1 : 0, thin.leaf, thin.px, h / (2 * Math.tan(cam.fov * Math.PI / 360))); thin.U.c.value.set(cam.position.x, cam.position.y, cam.position.z, thin.H / 2);
    if (thin.ready !== tree) return 0; let tris = 0;
    const s = on && single ? thinS(cam.position.distanceTo(new THREE.Vector3(tree.position.x, tree.position.y + thin.H / 2, tree.position.z)), h) : 1;
    for (const p of thin.parts) { const c = thinCounts(p, s), g = p.mesh.geometry;
      if (p.kind === 'wood') { g.clearGroups(); p.groups.forEach((q, gi) => g.addGroup(q.start, c[gi], q.materialIndex)); if (!p.groups.length || g.groups.length === 1 && !Array.isArray(p.mesh.material)) g.setDrawRange(0, c[0]); tris += c.reduce((x, y) => x + y, 0) / 3; }
      else { g.setDrawRange(0, c[0]); p.mesh.visible = c[0] > 0 && tree.visible; tris += c[0] / 3; } }
    thin.s = s; thin.tris = Math.round(tris); return s;
  }
  const thinOff = () => { const o = thin.on; if (o) { thin.on = false; thinFrame(innerHeight, true); } return o; };
  const thinBack = (o) => { if (o) { thin.on = true; draw(); } };
  // the thinned tree against the full tree, size by size (the impostor's own measure): { rows [{ px, s, tris, d, noise, sil, ok }] }
  async function thinMeasure(o) {
    o = o || {}; if (!thinPrep()) return { err: 'no thinning for this plant' };
    const sizes = o.sizes || [600, 400, 300, 200, 150, 100, 70, 50, 35], a0 = Math.atan2(SUN[0], SUN[2]), views = o.views || [[a0 + 0.5, 0.12], [a0 + 2.6, 0.2], [a0 + 4.4, 0.45]], BS = 4, was = thin.on, keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone(), far: cam.far, view: imp.view };
    if (imp.view) impView(''); const fo = forest; if (fo) forestOff();
    const b = new THREE.Box3().setFromObject(tree), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()), hh = Math.max(sz.x, sz.y, sz.z), tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently: true });
    const aim = (px, az, el, sub) => { const FULL = Math.max(1080, px), off = (FULL - px) / 2, dist = hh / 0.9 / (2 * Math.tan(cam.fov * Math.PI / 360)) * FULL / px, cs = Math.cos(el); R.setSize(px, px, false); tmp.width = tmp.height = px; cam.aspect = 1;
      cam.position.set(c.x + Math.sin(az) * cs * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(az) * cs * dist); cam.lookAt(c); cam.near = Math.max(0.005, dist * 0.004); cam.far = Math.max(keep.far, dist * 3); cam.setViewOffset(FULL, FULL, off + (sub || 0), off + (sub || 0), px, px); cam.updateProjectionMatrix(); return FULL; };
    const grab = (px) => { R.render(scene, cam); tg.drawImage(R.domElement, 0, 0, px, px); return tg.getImageData(0, 0, px, px).data; };
    const blocks = (d, bg, px) => { const n = Math.ceil(px / BS), B = new Float32Array(n * n * 4), C = new Uint16Array(n * n);
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const i = (y * px + x) * 4, k = Math.floor(y / BS) * n + Math.floor(x / BS); B[k * 4] += d[i]; B[k * 4 + 1] += d[i + 1]; B[k * 4 + 2] += d[i + 2]; C[k]++; if (Math.abs(d[i] - bg[i]) + Math.abs(d[i + 1] - bg[i + 1]) + Math.abs(d[i + 2] - bg[i + 2]) > 24) B[k * 4 + 3]++; }
      for (let k = 0; k < n * n; k++) { const m = C[k] || 1; B[k * 4] /= m; B[k * 4 + 1] /= m; B[k * 4 + 2] /= m; B[k * 4 + 3] /= m; } return B; };
    const cmp = (A, Bq) => { let s = 0, n = 0, ca = 0, cb = 0; for (let k = 0; k < A.length; k += 4) { ca += A[k + 3]; cb += Bq[k + 3]; if (A[k + 3] < 0.02 && Bq[k + 3] < 0.02) continue; n++; s += (Math.abs(A[k] - Bq[k]) + Math.abs(A[k + 1] - Bq[k + 1]) + Math.abs(A[k + 2] - Bq[k + 2])) / 3; } return { d: s / Math.max(1, n), sil: Math.abs(ca - cb) / Math.max(1e-6, ca) }; };
    const rows = []; tree.visible = true; if (tree3) tree3.visible = false;
    for (const px of sizes) { const r = { px, s: 0, tris: 0, d: 0, noise: 0, sil: 0, ok: true };
      for (const [az, el] of views) {
        const ref = o.ref || null, show = (v) => { tree.visible = v; for (const p of thin.parts) p.mesh.visible = v; if (ref && !v) ref.visible = false; }, showA = ref ? (v) => { ref.visible = v; } : show;
        let FULL = aim(px, az, el); thin.on = false; thinFrame(FULL, true); show(false); const bg = grab(px); showA(true); thinFrame(FULL, true); const T = blocks(grab(px), bg, px);
        FULL = aim(px, az, el, 0.5); show(false); const bg2 = grab(px); showA(true); thinFrame(FULL, true); const T2 = blocks(grab(px), bg2, px);
        FULL = aim(px, az, el); if (ref) { ref.visible = false; show(true); thin.on = false; thinFrame(FULL, true); r.s = 1; r.tris = built.stats.tris.total; } else { thin.on = true; r.s = +thinFrame(FULL, true).toFixed(2); r.tris = thin.tris; } const m = cmp(T, blocks(grab(px), bg, px)), nz = cmp(T, T2).d;
        r.d = Math.max(r.d, m.d); r.noise += nz / views.length; r.sil = Math.max(r.sil, m.sil); if (!(m.d <= Math.max(1.5 * nz, 2) && m.sil <= 0.06)) r.ok = false; }
      r.d = +r.d.toFixed(2); r.noise = +r.noise.toFixed(2); r.sil = +r.sil.toFixed(3); rows.push(r); }
    thin.on = was; cam.clearViewOffset(); cam.far = keep.far; Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt); R.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); if (keep.view) impView(keep.view); place();
    $('thinout').textContent = ''; if (ref) ref.visible = false; $('impout').textContent = (ref ? 'the ' + ($('tier').value || 'light') + ' tree against the full tree (' + o.full + ' triangles)\n' : 'thinning, leaf ' + thin.px + ' px (full tree ' + built.stats.tris.total + ' triangles)\n') + 'size  grow  triangles      d  noise    sil\n' + rows.map((x) => String(x.px).padStart(4) + String(x.s).padStart(6) + String(x.tris).padStart(11) + String(x.d).padStart(7) + String(x.noise).padStart(7) + String(x.sil).padStart(7) + (x.ok ? '  ✓' : '')).join('\n');
    return { species: built.species, px: thin.px, leaf: +thin.leaf.toFixed(3), full: built.stats.tris.total, rows };
  }

  async function liteMeasure(o) {
    if (!built || !built.stats.lite || !bopt) { $('liteout').textContent = 'choose a device first (this is the full tree)'; return null; }
    $('liteout').textContent = 'measuring…'; await new Promise((q) => setTimeout(q, 30));
    const full = root.TreeHires.build(bopt), G = root.TreeHires3D.group(THREE, full, { still: true }); G.visible = false; scene.add(G); G.updateMatrixWorld(true);
    const r = await thinMeasure(Object.assign({ ref: G, full: full.stats.tris.total, sizes: [600, 400, 300, 200, 150, 100] }, o || {})); scene.remove(G); root.TreeHires3D.dispose(G);
    if (r && r.rows) { const okTo = r.rows.filter((x) => x.ok).map((x) => x.px); $('liteout').textContent = r.rows.map((x) => x.px + ' px: ' + x.d + ' / ' + x.noise + (x.ok ? ' ✓' : '')).join(' · '); r.tier = $('tier').value; r.passes = okTo; }
    draw(); return r;
  }

  // ── CALIBRATION, PLANT BY PLANT (owner 2026-12-11: "some plants have better impostors than others — this is a perceptual test"): the eye
  //   judges; the lab keeps, per plant, the impostor's settings as they stand (sliders, frame px, grid, hand-over px), a verdict and a note —
  //   in this browser (CKEY), applied again whenever the plant comes back. Looks: alone (blink / side by side) and in a group of 100.
  const CKEY = 'hireslab.calib', CAL_KEYS = ['cut', 'gain', 'ramp', 'steps', 'thick', 'sharp', 'self', 'bias']; let calib = {};
  try { calib = JSON.parse(localStorage.getItem(CKEY) || '{}') || {}; } catch (e) { calib = {}; }
  const calKeep = () => { try { localStorage.setItem(CKEY, JSON.stringify(calib)); } catch (e) { /* private mode */ } };
  function calPre(sp) { const c = calib[sp]; if (c && c.res) $('impres').value = c.res; if (c && c.grid) $('impgrid').value = c.grid; if (c && c.px) $('fopx').value = c.px; calUI(); }
  const calKey = () => (field ? 'field:' + field.look : $('sp').value);
  function calApply() { const c = calib[$('sp').value]; if (c && c.imp) impSet(c.imp); }
  function calSave(verdict) {
    const sp = calKey(); if (verdict === null) { delete calib[sp]; calKeep(); calUI(); return null; }
    const c = calib[sp] || (calib[sp] = {}); c.verdict = verdict; c.note = $('calnote').value; c.imp = {}; for (const k of CAL_KEYS) c.imp[k] = imp[k];
    c.res = +$('impres').value; c.grid = +$('impgrid').value; c.px = +$('fopx').value; c.tier = $('tier').value; c.at = new Date().toISOString().slice(0, 16); calKeep(); calUI(); return c;
  }
  function calUI() {
    const e = $('sp'), sp = calKey(), c = calib[sp] || {}, all = [...e.options].map((x) => x.value), done = all.filter((x) => calib[x] && calib[x].verdict);
    $('calnote').value = c.note || ''; $('calok').classList.toggle('on', c.verdict === 'ok'); $('calfix').classList.toggle('on', c.verdict === 'fix');
    $('caln').textContent = '· ' + done.length + ' of ' + all.length + ' judged · ' + all.filter((x) => calib[x] && calib[x].verdict === 'fix').length + ' need work';
    $('calstate').textContent = c.verdict ? sp.replace('g:', '') + ': ' + (c.verdict === 'ok' ? 'looks right' : 'needs work') + ' · saved ' + c.at + ' · frame ' + c.res + ' px, grid ' + c.grid + ', hand-over ' + c.px + ' px' : sp.replace('g:', '') + ': not judged yet';
    if ($('sCalList').open) { const L = $('callist'); L.textContent = ''; for (const o of e.options) { const b = document.createElement('button'), q = calib[o.value]; b.textContent = (q && q.verdict === 'ok' ? '✓ ' : q && q.verdict === 'fix' ? '✗ ' : '') + o.textContent; b.className = (q && q.verdict ? q.verdict : '') + (o.value === sp ? ' cur' : ''); if (q && q.note) b.title = q.note; b.onclick = () => { e.value = o.value; grow(); }; L.appendChild(b); } }
  }
  async function calLook(how) {
    if (!tree3 || !tree3.userData.treeFar.ready()) await impBake();
    if (how === 'blink' || how === 'split') { if (forest) await forestOn(0); impView(how); view('tree'); }
    else { impView(''); $('fotint').checked = how === 'mark'; $('fomode').value = 'auto'; if (!forest) await forestOn(100); else draw(); }
  }
  function calNext() { const e = $('sp'), n = e.options.length; for (let i = 1; i <= n; i++) { const o = e.options[(e.selectedIndex + i) % n]; if (!(calib[o.value] && calib[o.value].verdict)) { e.value = o.value; return grow(); } } $('calstate').textContent = 'every plant has a verdict'; return null; }
  function calExport() { const t = JSON.stringify({ made: new Date().toISOString(), plants: calib }, null, 1); try { navigator.clipboard.writeText(t); } catch (e) { /* no clipboard here */ } const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'application/json' })); a.download = 'tree-lab-calibration.json'; a.click(); return calib; }
  function calInit() {
    $('calalone').onclick = () => calLook('blink'); $('calsplit').onclick = () => calLook('split'); $('calgroup').onclick = () => calLook('group'); $('calmark').onclick = () => calLook('mark');
    $('calok').onclick = () => calSave('ok'); $('calfix').onclick = () => calSave('fix'); $('calclr').onclick = () => calSave(null); $('calnext').onclick = calNext; $('calexp').onclick = calExport;
    $('sCalList').addEventListener('toggle', calUI); $('litemeas').onclick = () => liteMeasure(); $('tier').onchange = () => grow();
    // the sections: which are open is remembered
    let open = {}; try { open = JSON.parse(localStorage.getItem('hireslab.open') || '{}') || {}; } catch (e) { open = {}; }
    for (const d of document.querySelectorAll('#hud details[id]')) { if (d.id in open && d.id !== 'impd') d.open = !!open[d.id]; d.addEventListener('toggle', () => { open[d.id] = d.open; try { localStorage.setItem('hireslab.open', JSON.stringify(open)); } catch (e) { /* private mode */ } }); }
  }

  // ── THE FOREST TEST (owner 2026-12-10: "a single tree and 100 trees … how it behaves on the camera frustum"): the plant n times over on a
  // jittered grid, each one drawn as the TREE or as its IMPOSTOR by its own height on screen (the hand-over size — no distance anywhere),
  // those outside the view not drawn at all. forest(n, { px, spacing }) → the counts and the frame's time.
  let forest = null;
  // ── THE FIELD (owner 2026-12-11: "all the types of the existing grass system … a big grass field with its variations: meadow, pasture …"):
  //   the APP'S OWN ground cover on a square of the lab — a lawn element with one of the terrain's looks (render/greenery.js LOOKS), grown by
  //   render/grass.js exactly as a view grows it (GRASS.objects + tick, its own live state FKEY; the chunk tufts — the rings need a view).
  //   Nothing is rebuilt here: what shows is what the app draws; the statistics bar reads the cost.
  let field = null; const FKEY = 'tree-lab-field';
  function fieldOff() { if (!field) return; walkSet(false); if (field.sunOff) { sunL.target.position.set(0, 0, 0); sunL.position.copy(field.sunOff); sunL.target.updateMatrixWorld(); } for (const o of field.objs) scene.remove(o); try { root.GRASS.release(THREE, FKEY); } catch (e) { /* nothing live */ } patchHide(); if (field && field.fm) field.fm.tex.dispose(); field = null; if (ground && ground.userData.c0) ground.material.color.copy(ground.userData.c0); if (ground) { ground.scale.setScalar(1); ground.visible = true; } if (tree) tree.visible = true; }
  function fieldOn(o) {
    o = o || {}; const look = o.look || (field && field.look) || $('flook').value || 'meadow', size = Math.max(4, +(o.size || field && field.size || 30)), L = root.GREENERY.LOOKS[look]; fieldOff();
    if (!root.GRASS || !root.LAWN || !L) { $('fout').textContent = 'the grass system is not loaded here'; return null; }
    if (imp.view) impView(''); $('flook').value = look;   // (a forest stays: grass + trees together - owner 2026-12-11)
    try { if (root.GrassPrefs && root.GrassPrefs.use) root.GrassPrefs.use({ id: 'tree-lab', grass: { live: $('famt').value, render: $('famt').value } }, 'live'); } catch (e) { /* the presets need the app's Quality */ }
    const h = size * 500, e = Object.assign(JSON.parse(JSON.stringify(root.LAWN.DEFAULTS)), L, { id: 'lab-lawn-' + look + '-' + size, type: 'lawn', storyId: 's', look, seed: +$('seed').value || 3, z: 0, pts: [{ x: -h, y: -h }, { x: h, y: -h }, { x: h, y: h }, { x: -h, y: h }] });
    delete e.label; const model = { stories: [{ id: 's', elevation: 0 }], elements: [e], materials: [] }; Object.defineProperty(e, '__model', { value: model, enumerable: false });
    const objs = root.GRASS.objects(THREE, model, { key: FKEY }) || []; for (const x of objs) scene.add(x);
    field = { objs, look, size, model, t0: performance.now(), calm: 0 };
    /* THE GROUND WEARS THE GRASS'S COLOUR, as a lawn's turf does in the app (render/turfmatch.js): the lab drew the blades over a plain olive soil, so every thinning read as bare ground (owner 2026-12-11: "too sparse") */ try { const lw0 = root.GRASS.live(FKEY)[0], tf = $('fturf') ? +$('fturf').value : 0.45; if (ground && lw0 && lw0.turf && tf > 0) { if (!ground.userData.c0) ground.userData.c0 = ground.material.color.clone(); ground.material.color.setRGB(lw0.turf[0] * tf, lw0.turf[1] * tf, lw0.turf[2] * tf); } else if (ground && ground.userData.c0) ground.material.color.copy(ground.userData.c0); } catch (e) { /* the plain ground */ } if (ground) { if (!ground.geometry.boundingSphere) ground.geometry.computeBoundingSphere(); const k = Math.max(1, size * 0.8 / ground.geometry.boundingSphere.radius); ground.scale.setScalar(k); ground.visible = true; } if (tree) tree.visible = false; if (tree3) tree3.visible = false;
    /* the shadow map follows the eye, 32 m wide (8 mm a texel): over the whole field a texel was 2.4 - 7 cm, wider than a blade, and blade shadows flickered as the wind moved them (owner 2026-12-11) */ const half = Math.min(size / 2, 16); field.sunOff = sunL.position.clone().sub(sunL.target.position); Object.assign(sunL.shadow.camera, { left: -half, right: half, top: half, bottom: -half }); sunL.shadow.camera.updateProjectionMatrix();
    for (const b of document.querySelectorAll('[data-fs]')) b.classList.toggle('on', +b.dataset.fs === size);
    calUI(); if (o.view === 'keep') place(); else fieldView(o.view || 'stand'); return field;
  }
  function fieldView(v) { if (!field) return; const s = field.size;
    if (v === 'over') { orbit.tgt.set(0, 0, 0); orbit.dist = s * 1.15; orbit.el = 0.6; } else if (v === 'kneel') { orbit.tgt.set(0, 0.15, 0); orbit.dist = 1.2; orbit.el = 0.18; } else { orbit.tgt.set(0, 0.9, 0); orbit.dist = 4; orbit.el = 0.17; }
    cam.far = Math.max(cam.far, s * 4); cam.updateProjectionMatrix(); place(); }
  // TIME OF DAY (owner 2026-12-11: "plug a version of the app's sky system"): the app's own render/sun.js (where the sun stands, how
  // strong sun and sky are) and render/sky.js (the sky's picture, the light's colours) drive the lab's sun, sky light and background.
  // The site is the app's default (Bogota), 21 June. The grass photographs' light is measured again for the hour.
  const tod = { h: 15, site: null, bg0: null };
  function todSet(h, quiet) {
    if (!root.Sun || !root.Sky || !sunL) return null; tod.h = Math.max(0, Math.min(24, +h || 0)); const hh = Math.floor(tod.h), mm = Math.round((tod.h - hh) * 60) % 60;
    const site = Object.assign({}, root.Sun.DEFAULT, { date: '2026-06-21', time: String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') }); tod.site = site;
    const v = root.Sky.sunVector(site), L = root.Sun.lighting(site); let C = null; try { C = root.Sky.light(site); } catch (e) { C = null; }
    const d = new THREE.Vector3(v[0], Math.max(v[1], 0.04), v[2]).normalize(); sunL.position.copy(sunL.target.position).addScaledVector(d, 60); if (field && field.sunOff) field.sunOff.copy(d).multiplyScalar(60);
    sunL.color.set((C && C.sunColor) || L.sunColor); sunL.intensity = 3.2 * L.sunStrength;
    const hemi = scene.children.find((x) => x.isHemisphereLight); if (hemi) { hemi.color.set(L.skyColor); hemi.groundColor.set(L.groundColor); hemi.intensity = 0.9 * L.skyStrength * 1.6; }
    try { const t = root.Sky.texture(THREE, site, { kind: 'ldr', sun: true }); if (t) { t.mapping = THREE.EquirectangularReflectionMapping; if (!tod.bg0) tod.bg0 = scene.background; scene.background = t; } } catch (e) { if (scene.background && scene.background.isColor) scene.background.set(L.background); }
    if ($('todv')) $('todv').textContent = site.time + ' · sun ' + Math.round(L.dir.altitude) + '° up'; if ($('tod')) $('tod').value = tod.h;
    draw(); if (!quiet && field && patch.mode === 'imp' && !patch.busy) sleep(50).then(patchMatch).then(() => draw());
    return { time: site.time, altitude: +L.dir.altitude.toFixed(1), sun: L.sunStrength, sky: L.skyStrength };
  }
  // THE DISTANCE SCALE (owner 2026-12-11: "see at what distance in real units it starts changing"): rings on the ground at round distances
  // FROM THE EYE (metres, the straight line — what the hand-over is measured in), and the hand-over itself in orange with its fade band.
  function scaleDraw() {
    const cv = $('ovl'); if (!cv) return; const on = !!field && $('fscale') && $('fscale').checked && !patch.busy, w = innerWidth, h = innerHeight;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } const g = cv.getContext('2d'); g.clearRect(0, 0, w, h); if (!on) return;
    cam.updateMatrixWorld(); const P = new THREE.Vector3(), eh = cam.position.y, f = cam.getWorldDirection(new THREE.Vector3()), a0 = Math.atan2(f.x, f.z), N = 96, mvi = cam.matrixWorldInverse; let lastY = -99;
    const ring = (D, col, lw, dash, label) => { if (D <= eh * 1.02 || D > cam.far * 0.9) return; const r = Math.sqrt(D * D - eh * eh); g.strokeStyle = col; g.lineWidth = lw; g.setLineDash(dash || []); g.beginPath(); let pen = false;
      for (let i = 0; i <= N; i++) { const a = a0 + (i / N - 0.5) * Math.PI * 2; P.set(cam.position.x + Math.sin(a) * r, 0.02, cam.position.z + Math.cos(a) * r).applyMatrix4(mvi); if (P.z > -cam.near) { pen = false; continue; } P.applyMatrix4(cam.projectionMatrix); const x = (P.x * 0.5 + 0.5) * w, y = (0.5 - P.y * 0.5) * h; if (pen) g.lineTo(x, y); else g.moveTo(x, y); pen = true; }
      g.stroke(); g.setLineDash([]); if (!label) return;
      P.set(cam.position.x + Math.sin(a0) * r, 0.02, cam.position.z + Math.cos(a0) * r).applyMatrix4(mvi); if (P.z > -cam.near) return; P.applyMatrix4(cam.projectionMatrix); const x = (P.x * 0.5 + 0.5) * w, y = (0.5 - P.y * 0.5) * h; if (y < 0 || y > h || Math.abs(y - lastY) < 15) return; lastY = y;
      g.font = '600 11px system-ui, sans-serif'; const tw = g.measureText(label).width; g.fillStyle = 'rgba(10,14,11,0.72)'; g.fillRect(x - tw / 2 - 4, y - 8, tw + 8, 15); g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, x, y); };
    const dh = patch.mode === 'imp' ? patch.dhNow : 0; if (dh > 0.05 && dh < 1e6) { ring(dh * 0.85, 'rgba(255,170,60,0.8)', 1, [4, 4]); ring(dh * 1.15, 'rgba(255,170,60,0.8)', 1, [4, 4]); ring(dh, '#ffaa3c', 2, null, 'blades > photographs ' + dh.toFixed(1) + ' m'); }
    for (const D of [2, 5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300]) ring(D, 'rgba(255,255,255,0.75)', 1, null, D + ' m');
  }
  // THE WALK (owner 2026-12-11: "how it behaves in a linear movement"): an eye 1.7 m up that goes straight ahead at a steady speed; drag
  // looks round (and steers), the wheel changes the eye's height, Space stops and goes; at the field's edge it turns back.
  function walkSet(on) { walk.on = !!on && !!field; if ($('fwalk')) $('fwalk').classList.toggle('on', walk.on); if (!walk.on) { if (walk.raf) cancelAnimationFrame(walk.raf); walk.raf = 0; return; }
    walk.x = 0; walk.z = -field.size * 0.45; walk.yaw = 0; walk.pitch = -0.06; walk.eye = 1.7; walk.t = 0; walk.stop = false; cam.far = Math.max(cam.far, field.size * 4); if (!walk.raf) walk.raf = requestAnimationFrame(walkStep); place(); }
  function walkStep(t) { walk.raf = 0; if (!walk.on || !field) return; const dt = walk.t ? Math.min(0.1, (t - walk.t) / 1000) : 0; walk.t = t; walk.raf = requestAnimationFrame(walkStep); if (patch.busy) return;
    if (!walk.stop) { walk.x += Math.sin(walk.yaw) * walk.v * dt; walk.z += Math.cos(walk.yaw) * walk.v * dt; const e = field.size / 2 - 1; if (Math.abs(walk.x) > e || Math.abs(walk.z) > e) { walk.x = Math.max(-e, Math.min(e, walk.x)); walk.z = Math.max(-e, Math.min(e, walk.z)); walk.yaw += Math.PI; } }
    place(); }
  function fieldDraw() {
    const F = field; if (tree) tree.visible = false; let more = false;
    if (F.sunOff) { const ax = walk.on ? walk.x + Math.sin(walk.yaw) * 8 : orbit.tgt.x, az = walk.on ? walk.z + Math.cos(walk.yaw) * 8 : orbit.tgt.z; sunL.target.position.set(Math.round(ax), 0, Math.round(az)); sunL.position.copy(sunL.target.position).add(F.sunOff); sunL.target.updateMatrixWorld(); } try { more = !!root.GRASS.tick(THREE, cam, patchTick()); } catch (e) { $('fout').textContent = 'grass: ' + e.message; }
    try { patchPlace(innerHeight); } catch (e) { $('fpout').textContent = 'patches: ' + e.message; }
    if (forest) { try { forestDraw(innerWidth, innerHeight, true); } catch (e) { $('foout').textContent = 'forest: ' + e.message; } }
    R.render(scene, cam); F.calm = more ? 0 : F.calm + 1; scaleDraw();
    let st = null; try { st = root.GRASS.stats(FKEY); } catch (e) { st = null; }
    $('fout').textContent = root.GREENERY.LOOKS[F.look].label + ' · ' + F.size + ' × ' + F.size + ' m' + (st ? ' · ' + (st.built || 0) + ' pieces built' + (st.tufts ? ' · ' + Math.round(st.tufts).toLocaleString() + ' tufts' : '') : '') + ' · ' + $('famt').selectedOptions[0].textContent + (more ? ' · growing…' : '');
    if (more && !stat.raf) setTimeout(draw, 16);
  }
  // ── FAR GRASS AS PATCH IMPOSTORS (owner 2026-12-11: "unify every system to work with impostors — the billboards do not look like the near
  //   geometrical grass"). The unit is a PATCH of ground, one grass chunk wide: the REAL ground cover of the look — every blade, every lawn
  //   plant, as the app hands them to the path tracer (GRASS.objects { plain } on the app's own three.js build: plain attributes, real
  //   instance matrices) — merged into meshes and photographed by the trees' own baker (render/treeimpostor.js) from a grid of directions.
  //   A chunk whose width on screen is under patch.px is drawn as that photograph (turned by quarters, a few variants) and its blades are
  //   not drawn. Screen-space only. The app's far cards left the lab 2026-12-11: blades, then photographs.
  const patch = { mode: 'imp', px: 400, res: 160, grid: 8, az: 8, el: 7, els: [0.035, 0.075, 0.14, 0.26, 0.45, 0.85, 1.5708], elMin: 0.035, variants: 1, drift: true, plants: 1, fade: 0.9, reach: 3, steady: true, fullPx: 0, tuftFade: 0.7, sets: new Map(), busy: false }, PKEY = 'tree-lab-patch';
  const sleep = (ms) => new Promise((q) => setTimeout(q, ms));
  // (Quality.set takes a PATCH object — the lab called it (key, value) since it loads the app's own render/quality.js: every such call did nothing)
  function QS(k, v) { root.Quality.set({ [k]: v }); }
  // THE ENGINE'S OWN (2026-12-11, owner: "move to engine"): the patch, its photographs, their material, the light match and the blades'
  // options are render/grassfar.js now - the app's views run the same code (js/view3d.js: GrassFar.frame). The lab keeps the field, the
  // dials and the measures; its photographs lie on one plane over the field, as they lie on a lawn's turf in the app.
  const pkey = () => field && (field.look + '|' + $('famt').value + '|' + patch.res + '|' + patch.els.length);
  // THE HAND-OVER IS A WIDE BAND (owner 2026-12-11: "the seam is visible"): the photographs come in over (1 - fade / 2) … (1 + fade / 2)
  // of the hand-over distance; the brightness match measures with a narrow one, the blades whole just before it.
  const PF = () => (patch.matching ? 0.3 : Math.max(0.05, Math.min(1.6, patch.fade)));
  const GFcfg = () => ({ px: patch.px, res: patch.res, az: patch.az, els: patch.els, fade: PF(), reach: patch.reach, steady: patch.steady, tuftFade: patch.tuftFade, widen: patch.widen, drift: patch.drift });
  async function patchBake() {
    const F = field, GF = root.GrassFar; if (!F || patch.busy || !GF) return null;
    const key = pkey(); if (patch.sets.has(key)) return patch.sets.get(key);
    patch.busy = true;
    try {
      const lw0 = root.GRASS.live(FKEY)[0], e0 = F.model.elements[0];
      const gf = await GF.bake(THREE, R, e0, lw0.C, GFcfg(), { key: 'lab|' + key + '|' + (e0.seed || 3), fov: cam.fov, aspect: innerWidth / innerHeight, vh: innerHeight, status: (t) => { if (t) $('fpout').textContent = t; } });
      if (!gf) return null;
      const mat = GF.material(THREE, gf), pl = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat); pl.rotation.x = -Math.PI / 2; pl.position.y = 0.012; pl.renderOrder = 2; pl.receiveShadow = true; pl.frustumCulled = false; pl.visible = false; scene.add(pl);
      const set = { key, gf, mat, pl, C: gf.C, mb: gf.mb, ms: gf.ms, tris: gf.tris, worst: gf.worst, layers: gf.ats.filter(Boolean).length, matched: null };
      patch.sets.set(key, set); return set;
    } finally { patch.busy = false; }
  }
  const patchHide = () => { for (const st of patch.sets.values()) st.pl.visible = false; };
  function patchTick() {
    const F = field, st = F && patch.sets.get(pkey()), lw = st && root.GRASS.live(FKEY)[0]; if (!lw || !(patch.px > 0) || patch.px >= 1e6) return { key: FKEY, noCards: true };
    if (patch.shrink) { const far0 = +root.Quality.get('grass.far') || 60; return { key: FKEY, noCards: true, ring: Math.max(0.05, Math.min(1, (lw.C / 1000) * (1080 / (2 * Math.tan(Math.PI / 6))) / (patch.px * far0))) }; }
    return Object.assign({ key: FKEY }, root.GrassFar.tickOpts(st.gf, cam, innerHeight, GFcfg(), patch.matching));
  }
  // a frame: the blades to the hand-over (thinning past it), the photographs from it, the lawn plants past it hidden
  function patchPlace(h) {
    const F = field, lw = root.GRASS.live(FKEY)[0], GF = root.GrassFar; patchHide(); if (!F || !lw || !GF) return;
    const st = patch.sets.get(pkey()) || null, tint = $('fpmark').checked;
    if (!st && !patch.busy) patchBake().then((b) => (b ? sleep(50).then(patchMatch) : null)).then(() => draw());
    const dh = st ? GF.handOver(st.gf, cam, h, { px: patch.px }) : 1e9; patch.dhNow = dh; patch.dh = dh;
    for (const g of lw.group.children) if (g.userData && g.userData.ringGrass) g.visible = dh > 0.02;
    GF.cull(THREE, lw, cam, dh, PF(), !!st);
    if (st) { if (!F.fm) F.fm = GF.fieldMap(THREE, lw, [-F.size * 500, -F.size * 500, F.size * 1000, F.size * 1000]);
      const u = st.mat.userData.U; u.uPF.value = F.fm.tex; u.uPFb.value.set(F.fm.box[0], F.fm.box[1], F.fm.box[2], F.fm.box[3]); u.uPFs.value.y = patch.drift ? 1 : 0; u.uPH.value = dh >= 1e8 ? 1e9 : dh; u.uPHf.value = PF();
      st.pl.scale.set(F.size, F.size, 1); st.pl.visible = !patch.noPhoto; st.mat.color.setRGB(1, 1, 1); if (tint) st.mat.color.setRGB(1.7, 0.75, 0.6); }
    if (!patch.busy) $('fpout').textContent = st ? 'blades to ' + (dh >= 1e8 ? 'everywhere' : dh.toFixed(0) + ' m') + ', thinning to ' + (dh * patch.reach).toFixed(0) + ' m · photographs: 1 patch of ' + st.C.toFixed(1) + ' m in ' + st.layers + ' layers (green · dry · in flower · clover), ' + patch.az + ' × ' + patch.els.length + ' views of ' + patch.res + ' px · ' + st.mb.toFixed(1) + ' MB · baked in ' + (st.ms / 1000).toFixed(1) + ' s (longest pause ' + st.worst + ' ms) from ' + st.tris.toLocaleString() + ' triangles' : $('fpout').textContent;
  }
  // the photographs' light and cover brought to the blades', a viewing height each: render/grassfar.js match - in a scene of its own,
  // under this scene's lights, read from a render target (a hidden tab measures as well as a shown one)
  async function patchMatch() {
    const F = field, st = F && patch.sets.get(pkey()); if (!st || patch.busy) return null;
    patch.busy = true; patch.matching = true;
    try { st.matched = await root.GrassFar.match(THREE, R, st.gf, F.model.elements[0], GFcfg(), { fov: cam.fov, vh: innerHeight, aspect: innerWidth / innerHeight, scene, ground: ground.material.color.getHex() }); return st.matched; }
    finally { patch.matching = false; patch.busy = false; R.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); place(); statOn(); }
  }
  // THE BLADES' COVER BY DISTANCE (2026-12-11: short lawns are bare long before the hand-over): from a standing eye (1.7 m), the ground
  // d metres ahead over a white and over a black ground — the share the grass hides — and its colour over the real ground. Blades only.
  async function patchCover(dists, o) {
    const F = field; if (!F || patch.busy) return null; o = o || {};
    patch.busy = true; const keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone(), px: patch.px, mode: patch.mode, live: $('statlive').checked, wk: walk.on }, S = 256, tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently: true }); tmp.width = tmp.height = S; $('statlive').checked = false; walk.on = false;
    const g0 = ground.material, gW = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false }), gK = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false, fog: false }), out = [];
    const frame = () => { let more = false; try { more = !!root.GRASS.tick(THREE, cam, patchTick()); } catch (e) { more = false; } patchPlace(innerHeight); R.render(scene, cam); return more; };
    const mean = () => { tg.drawImage(R.domElement, 0, 0, S, S); const d = tg.getImageData(0, Math.round(S * 0.48), S, Math.round(S * 0.04)).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) { m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; } return m.map((x) => x / (d.length / 4)); };
    try { patch.mode = 'imp'; patch.px = o.photos ? 1e9 : o.px || 400; patch.noPhoto = !o.photos;   /* (o.photos: the photographs alone; o.px: the blades' hand-over size - small = blades far out) */
      for (const d of dists || [3, 6, 9, 11]) { orbit.tgt.set(0, 0, 0); orbit.dist = d; orbit.el = Math.asin(Math.min(0.99, 1.7 / d)); place(); let calm = 0; for (let i = 0; i < 200 && calm < 4; i++) { calm = frame() ? 0 : calm + 1; await sleep(8); }
        ground.material = gW; frame(); const w = mean(); ground.material = gK; frame(); const k = mean(); ground.material = g0; frame(); const c = mean();
        out.push({ d, cover: +(1 - ((w[0] - k[0]) + (w[1] - k[1]) + (w[2] - k[2])) / 765).toFixed(3), rgb: c.map(Math.round), tris: R.info.render.triangles }); }
    } finally { ground.material = g0; gW.dispose(); gK.dispose(); patch.noPhoto = false; walk.on = keep.wk; Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt); patch.px = keep.px; patch.mode = keep.mode; $('statlive').checked = keep.live; patch.busy = false; place(); statOn(); }
    return out;
  }
  // THE WALK, FRAME BY FRAME (owner 2026-12-11: "frame by frame you will see inconsistency"). Two frames of a walk differ by parallax
  // (right) and by what the level of detail did to the grass between them (wrong). To see the second ALONE: the picture is drawn from
  // one eye twice - once with the grass decided for that eye, once with the grass decided for an eye `step` m further on (the grass
  // system is ticked with a moved copy of the camera) - wind off. Whatever differs is a tuft that appeared, vanished or changed width.
  // `pop` = pixels (per mille) whose green changed by more than 24 / 255, `mad` = the mean change, in three bands of the picture:
  // near (the bottom third) | mid | far (round the hand-over). 0 = the grass does not depend on where the eye stands.
  async function patchWalk(o) {
    const F = field; if (!F || patch.busy) return null; o = o || {}; const n = o.steps || 6, step = o.step != null ? o.step : 0.25, S = 384;
    patch.busy = true; const keepW = Object.assign({}, walk), live = $('statlive').checked, tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently: true }); tmp.width = tmp.height = S; $('statlive').checked = false;
    const eye2 = cam.clone();
    const set = (c, z) => { c.position.set(0, 1.7, z); c.lookAt(0, 1.7 - 0.06, z + 1); c.near = 0.03; c.updateProjectionMatrix(); c.updateMatrixWorld(); };
    const frame = (c) => { let more = false; try { more = !!root.GRASS.tick(THREE, c, patchTick()); } catch (e) { more = false; } patchPlace(innerHeight); R.render(scene, cam); return more; };
    const grab = () => { tg.drawImage(R.domElement, 0, 0, S, S); return tg.getImageData(0, 0, S, S).data; };
    const pop = [0, 0, 0], mad = [0, 0, 0]; const z0 = -F.size * 0.3;
    try { set(cam, z0); let calm = 0; for (let i = 0; i < 300 && calm < 6; i++) { calm = frame(cam) ? 0 : calm + 1; await sleep(8); }
      for (let i = 0; i < n; i++) { const z = z0 + i * 1.3; set(cam, z); set(eye2, z + step); frame(cam); frame(cam); frame(cam); const a = grab(); frame(eye2); frame(eye2); frame(eye2); const d = grab();
        const y0 = Math.round(S * 0.5); for (let b = 0; b < 3; b++) { const ya = [y0 + 60, y0 + 14, y0 + 2][b] | 0, yb = [S, y0 + 60, y0 + 14][b] | 0; let c = 0, m = 0, t = 0; for (let y = ya; y < yb; y++) for (let x = 0; x < S; x++) { const k = (y * S + x) * 4, dg = Math.abs(d[k + 1] - a[k + 1]); m += dg; if (dg > 24) c++; t++; } pop[b] += c / t * 1000 / n; mad[b] += m / t / n; } }
    } finally { Object.assign(walk, keepW); $('statlive').checked = live; patch.busy = false; place(); statOn(); }
    return { step, views: n, pop: pop.map((x) => +x.toFixed(2)), mad: mad.map((x) => +x.toFixed(2)), bands: 'near | mid | far', tris: R.info.render.triangles };
  }
  // blades against photographs, the same camera: mean colour (display values) and d = the mean difference of 16 px blocks, a view each
  async function patchCompare(views) {
    const F = field, key = F && (F.look + '|' + $('famt').value + '|' + patch.res + '|' + patch.els.length), st = F && patch.sets.get(key); if (!st || patch.busy) return null;
    patch.busy = true; const keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone(), px: patch.px, mode: patch.mode, live: $('statlive').checked }, S = 256, tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently: true }); tmp.width = tmp.height = S; $('statlive').checked = false;
    const grab = () => { tg.drawImage(R.domElement, 0, 0, S, S); return tg.getImageData(0, 0, S, S).data; };
    const shot = async (asPatch) => { patch.mode = 'imp'; patch.px = asPatch ? 1e9 : 0; let calm = 0; for (let i = 0; i < (asPatch ? 2 : 600); i++) { R.setSize(S, S, false); cam.aspect = 1; cam.updateProjectionMatrix(); let more = false; try { more = !!root.GRASS.tick(THREE, cam, patchTick()); } catch (e) { more = false; } patchPlace(S); R.render(scene, cam); calm = more ? 0 : calm + 1; if (calm > 3 || asPatch && i >= 1) break; await sleep(8); } return grab(); };
    const out = [];
    try { for (const v of views || [{ dist: 7, el: 0.6 }, { dist: 20, el: 0.3 }, { dist: 40, el: 0.45 }]) { orbit.tgt.set(0, 0.2, 0); orbit.dist = v.dist; orbit.el = v.el; place(); await sleep(20);
        const A = await shot(false), B = await shot(true), mA = [0, 0, 0], mB = [0, 0, 0]; let d = 0, nb = 0;
        for (let by = 0; by < S; by += 16) for (let bx = 0; bx < S; bx += 16) { const a = [0, 0, 0], b = [0, 0, 0]; for (let y = by; y < by + 16; y++) for (let x = bx; x < bx + 16; x++) { const o = (y * S + x) * 4; for (let c = 0; c < 3; c++) { a[c] += A[o + c]; b[c] += B[o + c]; } }
          const same = Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < 1; if (same && by < S / 2) continue;   // (sky and bare disc: not the field)
          for (let c = 0; c < 3; c++) { mA[c] += a[c] / 256; mB[c] += b[c] / 256; } d += (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 768; nb++; }
        out.push({ dist: v.dist, el: v.el, blades: mA.map((x) => Math.round(x / Math.max(1, nb))), patches: mB.map((x) => Math.round(x / Math.max(1, nb))), d: +(d / Math.max(1, nb)).toFixed(1) }); }
    } finally { Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt); patch.px = keep.px; patch.mode = keep.mode; $('statlive').checked = keep.live; patch.busy = false; R.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); place(); statOn(); }
    return out;
  }
  // every look of the ground cover: field, bake, colour match, compare
  async function patchSurvey(looks, size) {
    const res = {}; for (const look of looks || Object.keys(root.GREENERY.LOOKS).filter((k) => k !== 'none')) { fieldOn({ look, size: size || 60 }); await sleep(300); while (patch.busy) await sleep(100);
      const set = await patchBake(); if (!set) { res[look] = { err: $('fpout').textContent }; continue; } await sleep(50); const m = await patchMatch(); res[look] = { mb: +set.mb.toFixed(1), ms: set.ms, states: set.layers, gain: m && m.gain, views: await patchCompare() }; }
    return res;
  }
  function patchInit() {
    $('fppx').onchange = () => { patch.px = Math.max(20, +$('fppx').value || 400); draw(); };
    $('fpres').onchange = () => { patch.res = +$('fpres').value || 160; draw(); }; $('fpmark').onchange = () => draw(); if ($('fpreach')) $('fpreach').onchange = () => { patch.reach = +$('fpreach').value || 1; draw(); }; if ($('fpfade')) $('fpfade').onchange = () => { patch.fade = +$('fpfade').value || 0.9; draw(); }; $('fpdrift').onchange = () => { patch.drift = $('fpdrift').checked; draw(); };
  }
  function fieldInit() {
    patchInit();
    const e = $('flook'); if (!e) return; const LK = (root.GREENERY && root.GREENERY.LOOKS) || {};
    for (const k of Object.keys(LK)) if (k !== 'none') { const o = document.createElement('option'); o.value = k; o.textContent = LK[k].label || k; e.appendChild(o); } e.value = 'meadow';
    e.onchange = () => { if (field) fieldOn({ look: e.value, view: 'keep' }); }; $('famt').onchange = () => { if (field) fieldOn({ view: 'keep' }); }; if (matchMedia('(pointer: coarse)').matches) $('famt').value = 'light';
    for (const b of document.querySelectorAll('[data-fs]')) b.onclick = () => (+b.dataset.fs ? fieldOn({ size: +b.dataset.fs }) : (fieldOff(), draw()));
    for (const b of document.querySelectorAll('[data-fv]')) b.onclick = () => { if (!field) fieldOn({}); walkSet(false); fieldView(b.dataset.fv); };
    if ($('tod')) { $('tod').onchange = () => todSet(+$('tod').value); $('tod').oninput = () => { $('todv').textContent = (+$('tod').value).toFixed(2) + ' h'; }; }
    if ($('ftrees')) $('ftrees').onclick = async () => { if (forest) { forestOff(); draw(); } else { if (!field) fieldOn({ size: 100 }); await forestOn(64, { spacing: 2.6 });   /* (a park, not a wood: 64 trees 2.6 crowns apart) */ if (walk.on) place(); } $('ftrees').classList.toggle('on', !!forest); };
    if ($('fwalk')) { $('fwalk').onclick = () => { if (!field) fieldOn({ size: 100 }); walkSet(!walk.on); if (!walk.on) fieldView('stand'); }; $('fwspd').onchange = () => { walk.v = +$('fwspd').value || 1.4; }; $('fscale').onchange = () => draw(); if ($('fturf')) $('fturf').onchange = () => { if (field) fieldOn({ view: 'keep' }); };
      addEventListener('keydown', (e) => { if (walk.on && e.code === 'Space' && !/INPUT|SELECT|TEXTAREA|BUTTON/.test(e.target.tagName)) { walk.stop = !walk.stop; e.preventDefault(); } }); }
    $('fprev').onclick = () => { e.selectedIndex = (e.selectedIndex - 1 + e.options.length) % e.options.length; fieldOn({ look: e.value, view: 'keep' }); };
    $('fnext').onclick = () => { e.selectedIndex = (e.selectedIndex + 1) % e.options.length; fieldOn({ look: e.value, view: 'keep' }); };
  }
  let bopt = null;
  // the tree as the chosen device carries it (model/treelite.js): '' = as built
  const buildTree = (o) => { const t = $('tier').value, n = t && root.TreeLite ? root.TreeLite.TIERS[t] : 0; return n && !o.hero ? root.TreeLite.build(o, n) : root.TreeHires.build(o); };
  function forestOff() { if (!forest) return; for (const m of forest.meshes) { scene.remove(m.parent === scene ? m : m.parent); if (m.dispose) m.dispose(); } for (const v of forest.V.slice(1)) { scene.remove(v.G); root.TreeHires3D.dispose(v.G); scene.remove(v.F); root.TreeCards3D.dispose(v.F); } forest = null; Object.assign(sunL.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16 }); sunL.shadow.camera.updateProjectionMatrix();
    for (const b of document.querySelectorAll('[data-fo]')) b.classList.toggle('on', b.dataset.fo === '0'); if ($('foout')) $('foout').textContent = ''; if (tree) { vis(); } }
  // (2026-12-10) SEEDS: 1 … 8 different trees of the species in one forest (each its own mesh AND its own impostor atlas — what that costs is
  // on the statistics bar); VARY: every plant its own turn about the trunk and its own size (× 0.75 … 1.25) — an impostor turned with its
  // plant shows the photograph of the side that faces the eye (render/treeimpostor.js vImpYaw).
  async function forestOn(n, o) {
    o = o || {}; forestOff(); if (!(n > 1) || !tree) { draw(); return null; }
    if (!tree3 || !tree3.userData.treeFar.ready()) await impBake(); if (!tree3) return null;
    const K = built.ground || built.model || !bopt ? 1 : Math.max(1, Math.min(8, +(o.seeds || $('foseeds').value) || 1)), vary = o.vary != null ? !!o.vary : $('fovar').checked, sv = $('season').value, V = [{ G: tree, b: built, F: tree3 }], me = tree;
    for (let v = 1; v < K; v++) {
      state('forest: growing seed ' + (v + 1) + ' of ' + K + '…'); await new Promise((q) => setTimeout(q, 30)); if (tree !== me) return null;
      const b = buildTree(Object.assign({}, bopt, { seed: bopt.seed + v * 17 })), G = root.TreeHires3D.group(THREE, b); if (sv !== 'summer') root.TreeHires3D.season(G, b, sv); scene.add(G); G.updateMatrixWorld(true);
      const F = root.TreeCards3D.far(THREE, b, { season: isNaN(+sv) ? sv : +sv, shade: imp.shade, vol: imp.vol < 0 ? undefined : imp.vol });
      if (!F) { scene.remove(G); root.TreeHires3D.dispose(G); state('forest: no impostor for seed ' + (v + 1) + ' (the atlas budget) — ' + v + ' seed(s)'); break; }
      F.visible = false; scene.add(F); const u = F.userData.treeFar, t0 = performance.now();
      await new Promise((ok) => { const t = setInterval(() => { if (u.ready() || u.failed() || performance.now() - t0 > 30000) { clearInterval(t); ok(); } }, 50); });
      if (tree !== me) { scene.remove(G); root.TreeHires3D.dispose(G); scene.remove(F); root.TreeCards3D.dispose(F); return null; }
      if (u.ready() && $('impmatch').checked) { try { root.TreeCards3D.matchFar(THREE, R, G, F); } catch (e) { /* its colour stays as baked */ } }
      G.visible = false; F.visible = false; V.push({ G, b, F });
    }
    const meshes = [], thinned = thin.on && !!thinPrep() && thin.parts.length > 0; let maxX = 0, maxY = 0; if (thinned) thinFrame(innerHeight, false);
    for (const v of V) {
      v.G.updateMatrixWorld(true); const bb = new THREE.Box3().setFromObject(v.G), sz = bb.getSize(new THREE.Vector3()); v.H = v.b.H; v.R = sz.length() / 2; v.cy = (bb.min.y + bb.max.y) / 2; maxX = Math.max(maxX, sz.x, sz.z); maxY = Math.max(maxY, sz.y);
      const inst = (x, g) => { const im = new THREE.InstancedMesh(g, x.material, n); im.castShadow = x.castShadow; im.receiveShadow = x.receiveShadow; im.frustumCulled = false; im.userData.local = x.matrixWorld.clone(); if (x.customDepthMaterial) im.customDepthMaterial = x.customDepthMaterial; scene.add(im); meshes.push(im); return im; };
      // the trees: one set of instanced meshes — or, thinned, one set a step of growth (s = 1, √2, 2 … 8), each drawing its own share of the SAME buffers
      v.buckets = [];
      if (thinned) { const q = v.G === tree ? thin : thinPrepOf(v.G, v.b);
        for (let j = 0; j <= 6; j++) { const sj = Math.pow(2, j / 2), B = { s: sj, ims: [], tris: 0 };
          for (const p of q.parts) { const c = thinCounts(p, sj), g0 = p.mesh.geometry, g = new THREE.BufferGeometry(); for (const a of Object.keys(g0.attributes)) g.setAttribute(a, g0.attributes[a]); g.setIndex(g0.index); g.boundingSphere = g0.boundingSphere;
            if (p.kind === 'wood') p.groups.forEach((gq, gi) => g.addGroup(gq.start, c[gi], gq.materialIndex)); else g.setDrawRange(0, c[0]);
            const t = c.reduce((x, y) => x + y, 0) / 3; if (!t) continue; B.tris += t; B.ims.push(inst(p.mesh, g)); }
          v.buckets.push(B); } }
      else { const B = { s: 1, ims: [], tris: v.b.stats.tris.total }; v.G.traverse((x) => { if (x.isMesh) B.ims.push(inst(x, x.geometry)); }); v.buckets.push(B); }
      const rec = v.F.userData.treeFar.rec, IG = new THREE.Group(); IG.rotation.x = -Math.PI / 2; const ii = new THREE.InstancedMesh(rec.geo, rec.mat, n); ii.customDepthMaterial = rec.depth; ii.castShadow = true; ii.frustumCulled = false; IG.add(ii); scene.add(IG); IG.updateMatrixWorld(true); meshes.push(ii);
      v.imp = ii; v.col0 = rec.mat.color.clone(); v.nI = 0;
    }
    const sp = maxX * (o.spacing || 0.9), side = Math.ceil(Math.sqrt(n)), P = []; let s = 12345;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) { const ix = i % side, iz = Math.floor(i / side), x = (ix - (side - 1) / 2 + (rnd() - 0.5) * 0.6) * sp, z = (iz - (side - 1) / 2 + (rnd() - 0.5) * 0.6) * sp, yaw = rnd() * 6.2832, sc = 0.75 + 0.5 * rnd(), vi = Math.min(V.length - 1, Math.floor(rnd() * V.length));
      P.push([x, z, vary ? yaw : 0, vary ? sc : 1, vi]); }
    const half = side * sp / 2 + maxY * 1.25; if (!field) { Object.assign(sunL.shadow.camera, { left: -half, right: half, top: half, bottom: -half }); sunL.shadow.camera.updateProjectionMatrix(); }   // (over a field the shadow map follows the eye)
    forest = { n, P, meshes, V, thinned, vary, ms: 0 };
    for (const b of document.querySelectorAll('[data-fo]')) b.classList.toggle('on', +b.dataset.fo === n);
    orbit.tgt.set(0, maxY * 0.5, 0); orbit.dist = Math.max(orbit.dist, side * sp * 0.9); orbit.el = Math.max(orbit.el, 0.25); place(); return forestStats();
  }
  const forestStats = () => { const F = forest; if (!F) return null; let tris = F.nI * 2; const steps = F.thinned ? F.V[0].buckets.map(() => 0) : undefined;
    for (const v of F.V) v.buckets.forEach((B, j) => { tris += (B.count || 0) * B.tris; if (steps) steps[j] += B.count || 0; });
    return { n: F.n, seeds: F.V.length, vary: F.vary, trees: F.nT, impostors: F.nI, outside: F.n - F.nT - F.nI, tris: Math.round(tris), steps, ms: +F.ms.toFixed(1) }; };
  function forestDraw(w, h, noRender) {
    const F = forest, fm = $('fomode').value, px0 = fm === 'trees' ? -1 : fm === 'imp' ? Infinity : +$('fopx').value || 0, k = h / (2 * Math.tan(cam.fov * Math.PI / 360)), M = new THREE.Matrix4(), fr = new THREE.Frustum(), S = new THREE.Sphere(new THREE.Vector3(), 1), T = new THREE.Matrix4();
    const Q = new THREE.Quaternion(), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1), PV = new THREE.Vector3(), SV = new THREE.Vector3(), tint = $('fotint').checked;
    cam.updateMatrixWorld(); fr.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)); let nT = 0, nI = 0; for (const v of F.V) { v.nI = 0; for (const B of v.buckets) B.count = 0; }
    for (const [x, z, yaw, sc, vi] of F.P) {
      const v = F.V[vi]; S.center.set(x, v.cy * sc, z); S.radius = v.R * sc; if (!fr.intersectsSphere(S)) continue;
      const dist = cam.position.distanceTo(S.center), px = v.H * sc * k / Math.max(1e-3, dist);                  // (its height on screen: the only thing asked)
      if (px > px0) { T.compose(PV.set(x, 0, z), Q.setFromAxisAngle(AY, yaw), SV.set(sc, sc, sc)); const B = v.buckets[F.thinned ? Math.max(0, Math.min(v.buckets.length - 1, Math.floor(2 * Math.log2(thinS(dist, h))))) : 0]; for (const im of B.ims) im.setMatrixAt(B.count, M.multiplyMatrices(T, im.userData.local)); B.count++; nT++; }
      else { v.imp.setMatrixAt(v.nI++, T.compose(PV.set(x, -z, 0), Q.setFromAxisAngle(AZ, yaw), SV.set(sc, sc, sc))); nI++; }
    }
    for (const v of F.V) { for (const B of v.buckets) for (const im of B.ims) { im.count = B.count; im.instanceMatrix.needsUpdate = true; im.visible = B.count > 0; }
      v.imp.count = v.nI; v.imp.instanceMatrix.needsUpdate = true; v.imp.visible = v.nI > 0; v.imp.material.color.copy(v.col0); if (tint) v.imp.material.color.multiply(new THREE.Color(1.6, 0.7, 0.7)); v.G.visible = false; v.F.visible = false; }
    F.nT = nT; F.nI = nI; if (!noRender) { const t0 = performance.now(); R.render(scene, cam); R.getContext().finish(); F.ms = F.ms ? F.ms * 0.8 + (performance.now() - t0) * 0.2 : performance.now() - t0; }
    const st = forestStats(); $('foout').textContent = st.trees + ' trees · ' + st.impostors + ' impostors · ' + st.outside + ' outside the view · ' + st.seeds + ' seed' + (st.seeds > 1 ? 's' : '') + ' · ' + (st.tris / 1e6).toFixed(2) + ' M triangles · ' + st.ms + ' ms a frame' + (st.steps ? ' · trees by growth step ' + st.steps.join(' ') : '');
  }

  // ── THE IMPOSTOR PANEL: the tree and its impostor under one camera and one light, every setting live ───────────────────────────
  const imp = { view: '', dbg: 0, steps: 0, thick: 0.15, sharp: 0, cut: 0.45, gain: 1, self: 0, bias: 0.04, shade: 0.25, vol: -1, ramp: 0.4, busy: false, flip: false, col0: null, timer: 0, spin: 0 };
  const IMP_SL = [['steps', 'march steps', 0, 48, 1, 'how many steps the eye\'s ray takes through each photograph\'s depth (0 = one parallax step, as the app today)'],
    ['thick', 'thickness', 0.02, 2, 0.01, 'how far behind a photograph\'s surface the ray may be and still hit it (share of the plant\'s radius): small = leaves are sheets (holes when too small), 2 = a solid'],
    ['sharp', 'nearest wins', 0, 60, 1, 'of the 3 photographs, how much the one that hit nearest to the eye outweighs the others (0 = plain blend: ghosting where they saw different leaves)'],
    ['cut', 'coverage cut', 0.05, 0.95, 0.005, 'the blended coverage below which a pixel is empty: lower = a fuller crown'],
    ['ramp', 'coverage ramp', 0.02, 1, 0.01, 'how wide the step from empty to solid is: small = a hard cut (dense parts go solid, sparse parts vanish), 1 with a cut of 0.5 = the photographs\' own coverage, as it is'],
    ['gain', 'brightness ×', 0.4, 2, 0.01, 'the impostor\'s colour × this (on top of the match to the tree)'],
    ['self', 'self-shadow', 0, 1, 0.01, 'the crown\'s own shade in sunlight, read from the photograph taken from nearest the sun (needs march steps > 0)'],
    ['bias', 'shadow bias', 0, 0.3, 0.005, 'how far behind the sun-side surface a leaf must be to count as shaded (share of the radius): too small = speckle'],
    ['shade', 'baked shade', 0.1, 1, 0.01, 'BAKE: how dark the inside of the crown is painted into the photographs (1 = not at all: leave it to the self-shadow) — re-bakes', 1],
    ['vol', 'baked normal bend', -1, 1, 0.05, 'BAKE: leaf normals bent towards the way out of the crown (−1 = the species\' own value, 0 = the leaves\' true normals) — re-bakes', 1]];
  function impDraw(w, h) {
    const show = (a, b) => { tree.visible = a; tree3.visible = b; };
    if (imp.view === 'split') {
      const hw = Math.floor(w / 2); cam.aspect = hw / h; cam.updateProjectionMatrix(); R.setScissorTest(true);
      R.setViewport(0, 0, hw, h); R.setScissor(0, 0, hw, h); show(true, false); R.render(scene, cam);
      R.setViewport(hw, 0, w - hw, h); R.setScissor(hw, 0, w - hw, h); show(false, true); R.render(scene, cam);
      R.setScissorTest(false); R.setViewport(0, 0, w, h); cam.aspect = w / h; cam.updateProjectionMatrix();
    } else { const t3 = imp.view === 'imp' || (imp.view === 'blink' && imp.flip); show(!t3, t3); R.render(scene, cam); }
    impTag();
  }
  function impTag() {
    let t = $('imptag'); if (!t) { t = document.createElement('div'); t.id = 'imptag'; t.style.cssText = 'position:fixed;left:0;right:0;bottom:6px;display:flex;justify-content:space-around;pointer-events:none;font:600 11px system-ui;color:#fff;text-shadow:0 1px 2px #000;z-index:2'; document.body.appendChild(t); }
    const s = imp.view === 'split' ? ['TREE', 'IMPOSTOR'] : imp.view === 'blink' ? [imp.flip ? 'IMPOSTOR' : 'TREE'] : imp.view === 'imp' ? ['IMPOSTOR'] : [];
    const k = s.join('|'); if (t.dataset.k !== k) { t.dataset.k = k; t.innerHTML = s.map((x) => '<span>' + x + '</span>').join(''); }
  }
  // the panel's values → the impostor's uniforms (o: values to set first — the API's way in)
  function impSet(o) {
    if (o) for (const k of Object.keys(o)) if (k in imp) { imp[k] = o[k]; if (k === 'ramp') imp.rampSet = true; }
    for (const [k] of IMP_SL) { const r = $('imp_' + k), n = $('impn_' + k); if (r) { r.value = imp[k]; n.value = imp[k]; } }
    for (const b of document.querySelectorAll('[data-iv]')) b.classList.toggle('on', b.dataset.iv === imp.view);
    for (const b of document.querySelectorAll('[data-id]')) b.classList.toggle('on', +b.dataset.id === imp.dbg);
    const u = tree3 && tree3.userData.treeFar; if (!u) return imp;
    const U = u.rec.U; U.uImpMarch.value.set(imp.steps, imp.thick, imp.dbg); U.uImpSharp.value = imp.sharp; U.uImpCut.value = imp.cut; U.uImpSh.value.x = imp.self; U.uImpSh.value.y = imp.bias; if (u.rec.farRamp) u.rec.farRamp.value = imp.ramp;
    if (imp.col0) u.rec.mat.color.copy(imp.col0).multiplyScalar(imp.gain);
    return imp;
  }
  async function impBake(o) {
    if (imp.busy || !built) return null; imp.busy = true; let f = null;
    try {
      QS('trees.impMB', 4000);
      f = await far({ res: +((o && o.res) || $('impres').value), grid: +((o && o.grid) || $('impgrid').value), match: $('impmatch').checked, shade: imp.shade, vol: imp.vol < 0 ? undefined : imp.vol });
      if (f && f.ready) { const u = tree3.userData.treeFar; imp.col0 = u.rec.mat.color.clone(); imp.cut = +u.rec.U.uImpCut.value.toFixed(3); imp.gain = 1; if (u.rec.farRamp && !imp.rampSet) imp.ramp = +u.rec.farRamp.value.toFixed(2); impSet(); calApply();
        $('impn').textContent = '· ' + f.grid + ' × ' + f.grid + ' photographs of ' + f.res + ' px = ' + f.atlas + '² · ' + (u.rec.mb ? u.rec.mb.toFixed(1) + ' MB · ' : '') + f.ms + ' ms to bake'; }
    } finally { imp.busy = false; }
    draw(); return f;
  }
  function impView(v) {
    imp.view = v || ''; clearInterval(imp.timer); imp.timer = 0; if (imp.view === 'blink') imp.timer = setInterval(() => { imp.flip = !imp.flip; draw(); }, 600);
    if (!imp.view) { impTag(); vis(); } impSet(); draw();
  }
  function impTurn(on) { cancelAnimationFrame(imp.spin); imp.spin = 0; if (!on) return; let t0 = performance.now(); const st = (t) => { orbit.az += (t - t0) * 0.0004; t0 = t; place(); imp.spin = requestAnimationFrame(st); }; imp.spin = requestAnimationFrame(st); }
  const impRows = (r) => 'size   d   noise   sil   con   sides failing\n' + r.rows.map((x) => String(x.px).padStart(4) + String(x.d).padStart(7) + String(x.noise).padStart(7) + String(x.sil).padStart(7) + String(x.con).padStart(6) + '   ' + x.bad + '/5' + (x.ok ? '  ✓' : '')).join('\n');
  async function impMeasure(all) {
    if (!tree3) await impBake(); const px = +$('imppx').value || 200; $('impout').textContent = 'measuring…';
    const r = await handover({ keep: true, sizes: all ? [600, 400, 300, 200, 150, 100, 70, 50, 35, 20] : [px] }), q = r.byRes[Object.keys(r.byRes)[0]];
    $('impout').textContent = (all ? 'passes from ' + (q.at || '— (no size)') + ' px down\n' : '') + impRows(q); onScreen(px); return q;
  }
  function impUI() {
    const box = $('impsl'); if (!box || box.firstChild) return;
    for (const [k, name, lo, hi, st, tip, rb] of IMP_SL) {
      const l = document.createElement('label'); l.textContent = name; l.title = tip; const r = document.createElement('input'); r.type = 'range'; r.min = lo; r.max = hi; r.step = st; r.id = 'imp_' + k; r.style.width = '150px';
      const n = document.createElement('input'); n.type = 'number'; n.min = lo; n.max = hi; n.step = st; n.id = 'impn_' + k; n.style.width = '52px';
      r.oninput = () => { impSet({ [k]: +r.value }); draw(); }; n.onchange = () => { impSet({ [k]: +n.value }); if (rb) impBake(); else draw(); }; if (rb) r.onchange = () => impBake(); box.append(l, r, n);
    }
    for (const b of document.querySelectorAll('[data-iv]')) b.onclick = () => impView(b.dataset.iv);
    for (const b of document.querySelectorAll('[data-id]')) b.onclick = () => { impSet({ dbg: +b.dataset.id }); draw(); };
    $('impbake').onclick = () => impBake(); $('impres').onchange = () => impBake(); $('impgrid').onchange = () => impBake(); $('impmatch').onchange = () => impBake();
    $('imppx').onchange = () => onScreen(+$('imppx').value); $('impturn').onchange = () => impTurn($('impturn').checked);
    $('impmeas').onclick = () => impMeasure(false); $('impfind').onclick = () => impMeasure(true);
    for (const b of document.querySelectorAll('[data-fo]')) b.onclick = () => forestOn(+b.dataset.fo); $('fopx').onchange = () => draw(); $('fotint').onchange = () => draw(); $('fomode').onchange = () => draw(); $('foseeds').onchange = $('fovar').onchange = () => { if (forest) forestOn(forest.n); };
    { const g = document.createElement('optgroup'); g.label = 'lawn plants'; for (const n of Object.keys(GROUND)) { const op = document.createElement('option'); op.value = 'g:' + n; op.textContent = n; g.appendChild(op); } $('sp').appendChild(g); }
    $('thinon').onchange = () => { thin.on = $('thinon').checked; if (forest) forestOn(forest.n); else draw(); }; $('thinpx').onchange = () => { thin.px = Math.max(0.5, +$('thinpx').value || 2.5); if (forest) forestOn(forest.n); else draw(); }; $('thinmeas').onclick = () => thinMeasure();
    $('impd').addEventListener('toggle', () => { if ($('impd').open && !imp.view) impView('split'); });
    impSet();
  }

  // ── MODEL SPECIES (owner 2026-12-11; render/treemodel.js): a tree brought in as a finished model — the species list's "model species",
  //    'm:<name>'. Level 0 = the file's own triangles; Impostor / Auto / the forest / the hand-over measure are the SAME calls a grown
  //    species takes (render/treecards3d.js far photographs b.photo). Load model… = .glb, or .gltf + .bin + images picked together;
  //    Save = kept in this browser with its measured impostor (cut, colour); the three CC0 references are listed when their folder is served.
  const MREF = [];   // (the reference models of the EX3D workshop are not part of this repository: Load model… takes your own)
  function modelOpt(id, name, note) {
    let g = $('mgroup'); if (!g) { g = document.createElement('optgroup'); g.id = 'mgroup'; g.label = 'model species'; $('sp').appendChild(g); }
    let op = [...g.children].find((x) => x.value === id); if (!op) { op = document.createElement('option'); op.value = id; g.appendChild(op); } op.textContent = name + (note ? ' (' + note + ')' : ''); return op;
  }
  async function modelList() {
    const TM = root.TreeModel; if (!TM) return [];
    try { for (const r of await TM.saved()) modelOpt(r.id, r.name, 'saved'); } catch (er) { /* no storage here */ }
    if (/^(localhost|127\.)/.test(location.hostname)) for (const n of MREF) if (![...$('sp').options].some((x) => x.value === 'm:' + TM.slug(n))) modelOpt('m:' + TM.slug(n), n, 'reference');
    return [...$('sp').options].map((x) => x.value).filter((x) => x.indexOf('m:') === 0);
  }
  async function modelLoad(files, o) {
    const TM = root.TreeModel, fs = [...files], main = fs.find((f) => /\.(glb|gltf)$/i.test(f.name)); if (!main) { state('pick a .glb, or a .gltf with its .bin and images'); return null; }
    state('reading ' + main.name + '…'); await sleep(30);
    try { const id = await TM.add(THREE, main.name, fs, o); modelOpt(id, TM.get(id).name, 'not saved'); $('sp').value = id; return await grow({ species: id }); }
    catch (er) { console.warn('[model species]', er); state('could not read ' + main.name + ': ' + (er && er.message || er)); return null; }
  }
  async function modelGrow(sp, o) {
    const TM = root.TreeModel, me = ++modelTok, Hw = +(o.H || $('h').value) || 0; $('season').value = 'summer';
    try {
      let P = TM.get(sp); if (P && Hw && Math.abs(Hw - P.H) > 0.01) { Object.assign(P, TM.prepare(THREE, P.G, { H: Hw }), { own: Hw, b: null }); }
      if (!P) { state('loading ' + sp.slice(2) + '…'); await sleep(30);
        if (!(await TM.restore(THREE, sp))) { const n = MREF.find((x) => 'm:' + TM.slug(x) === sp); if (!n) throw new Error('not in this browser — Load model…'); await TM.addUrl(THREE, n, 'reference/trees/' + n + '/', { H: Hw }); }
        P = TM.get(sp); }
      if (me !== modelTok) return null;
      // (its hand-over settings travel WITH the species — the record's `imp`, written by Save; this browser's calibration, when the eye has judged it, leads)
      { const si = P.extra && P.extra.imp; if (si && si.set && !(calib[sp] && calib[sp].verdict)) { calib[sp] = { imp: Object.assign({}, si.set), res: si.res, grid: si.grid, px: si.px, from: 'species' }; calPre(sp); } }
      built = TM.build(sp); bopt = null; heroOn = false; C2 = null; key2 = ''; tree = P.G; scene.add(tree); tree.updateMatrixWorld(true);
      $('stats').textContent = P.name + ' · model species · H ' + P.H + ' m · crown radius ' + P.R + ' m\ntris ' + (P.tris.total / 1e6).toFixed(2) + ' M  (leaves ' + (P.tris.leaf / 1e6).toFixed(2) + ' M · wood ' + (P.tris.bark / 1e6).toFixed(2) + ' M)\n' + (P.saved ? 'saved in this browser' : 'not saved — Save keeps it in this browser') + (P.extra && P.extra.imp ? ' · impostor cut ' + P.extra.imp.cut : '');
      if (!o.keepView) view('tree'); if (lvMode !== '0') level(lvMode); else mode();
      state(P.name + ': ' + P.tris.total.toLocaleString() + ' triangles, ' + P.H + ' m — Detail › Impostor / Auto and the forest work as for any species');
      return { stats: built.stats, model: { id: sp, H: P.H, R: P.R } };
    } catch (er) { console.warn('[model species]', er); state('model species: ' + (er && er.message || er)); built = null; return null; }
  }
  async function modelSave() {
    const TM = root.TreeModel; if (!built || !built.model) { state('Save keeps a MODEL species — load one first'); return null; }
    // the hand-over SEARCHED against the model before it is kept (tune: cover, colour, ramp — ~1 s), unless the eye has judged this plant already
    let u = tree3 && tree3.userData.treeFar, tn = null; if (!(u && u.ready())) { await impBake(); u = tree3 && tree3.userData.treeFar; }
    if (u && u.ready() && !(calib[built.species] && calib[built.species].verdict)) { state('measuring the hand-over…'); await sleep(30); tn = await tune({ sizes: [150, 70, 35] }); }
    const set = {}; for (const k of CAL_KEYS) set[k] = imp[k];
    const extra = u && u.ready() ? { imp: { set, cut: imp.cut, gain: u.gain, thru: u.thru, grid: u.grid, res: u.res, px: +$('fopx').value || null, score: tn ? tn.score : null, rows: tn ? tn.rows : null, at: new Date().toISOString().slice(0, 10) } } : null;
    if (extra) { const P = TM.get(built.species); if (P) P.extra = extra; }
    try { const r = await TM.save(built.species, extra); modelOpt(r.id, r.name, 'saved'); state('saved ' + r.name + ' as a species in this browser (' + r.mb + ' MB' + (extra ? ', with its hand-over settings' + (tn ? ' — score ' + tn.score + ' (1 = passing)' : '') : '; no impostor here to measure') + ')'); return r; }
    catch (er) { state('could not save: ' + (er && er.message || er)); return null; }
  }
  async function modelRemove() {
    if (!built || !built.model) return null; const id = built.species; forestOff(); unbake(); if (tree) { scene.remove(tree); tree = null; } built = null;
    await root.TreeModel.remove(id); const op = [...$('sp').options].find((x) => x.value === id); if (op && !MREF.some((n) => 'm:' + root.TreeModel.slug(n) === id)) op.remove(); $('sp').selectedIndex = 0; return grow();
  }
  let modelTok = 0;

  function grow(o) {
    o = o || {};
    const sp = o.species || $('sp').value, seed = +(o.seed || $('seed').value) || 3, H = +(o.H || $('h').value) || undefined;
    $('sp').value = sp; $('seed').value = seed;
    state('growing ' + sp + '…'); parkOff(); forestOff(); fieldOff();
    if (tree) { if (built && (built.ground || built.model)) scene.remove(tree); else root.TreeHires3D.dispose(tree); tree = null; }
    unbake();
    if (sp.indexOf('g:') === 0) { calPre(sp); return groundGrow(sp, o); }
    if (sp.indexOf('m:') === 0) { calPre(sp); return modelGrow(sp, o); }
    const form = o.form != null ? o.form : $('form').value || undefined; $('form').value = form || '';     // (needle trees: '' = the species' own form, 'grower' = the light grower's skeleton)
    const frond = habOf(sp) !== root.TreeGrown, ov = o.grow || (form && !frond ? undefined : habitOf(sp)); habitPanel(sp, form);                       // (the Habit panel's changed values: age, pruning, habit — model/treegrown.js PARAMS)
    const lvk = o.leaves != null ? +o.leaves : $('lvs') && $('lvs').value !== '' ? +$('lvs').value : 1;
    bopt = { species: sp, seed, H, hero: o.hero, stand: o.stand, cap: o.cap, form, grow: ov, leaves: lvk }; if (o.tier != null) $('tier').value = o.tier; built = buildTree(bopt); calPre(sp); heroOn = !!o.hero; C2 = null; key2 = '';   // (hero { x, y, z, r } in the tree's own axes, z up: every needle there at true size)
    tree = root.TreeHires3D.group(THREE, built); scene.add(tree);
    if ($('season').value !== 'summer') root.TreeHires3D.season(tree, built, $('season').value);
    const P = root.TreeHires.plan({ species: sp, seed, H, form, grow: ov });
    show(P);
    if (!o.keepView) view('tree');
    if (lvMode !== '0' && !o.hero) level(lvMode); else mode();                          // (the level and the display mode stay while stepping through the species)
    state((built.stats.lite ? $('tier').value + ' tree: ' + built.stats.tris.total.toLocaleString() + ' of ' + built.stats.lite.from.toLocaleString() + ' triangles' + (built.stats.lite.keep < 1 ? ', ' + Math.round(built.stats.lite.keep * 100) + ' % of the leaves × ' + built.stats.lite.grow : '') + ' · ' : '') + 'grown in ' + built.stats.ms + ' ms' + (heroOn ? ' · hero: every needle true size within ' + o.hero.r + ' m of the view\'s centre' : ''));
    return { stats: built.stats, plan: P };
  }
  // ── the Habit panel: a grown broadleaf's age, pruning, habit and foliage (TreeGrown.PARAMS) as sliders. Only what differs from the species'
  // own value is kept (per species, in this browser) and handed to TreeHires.build as `grow`; a change regrows the tree, the view stays.
  const HKEY = 'hireslab.habit'; let overs = {}, habFor = '', habT = 0;
  try { overs = JSON.parse(localStorage.getItem(HKEY) || '{}') || {}; } catch (e) { overs = {}; }
  const habitOf = (sp) => { const o = overs[sp]; return o && Object.keys(o).length ? Object.assign({}, o) : undefined; };
  const habSave = () => { try { localStorage.setItem(HKEY, JSON.stringify(overs)); } catch (e) { /* private mode */ } };
  // (whose parameters a species' are: a stem with great leaves — FrondForm; a clump of canes — CaneForm; else a grown broadleaf's)
  const habOf = (sp) => (root.FrondForm && root.FrondForm.covers(sp) ? root.FrondForm : root.CaneForm && root.CaneForm.covers(sp) ? root.CaneForm : root.TreeGrown);
  function habitPanel(sp, form) {
    const TG = habOf(sp), ok = !!(TG && TG.covers(sp) && (!form || TG !== root.TreeGrown)), box = $('habp'), o = overs[sp] || {}, n = ok ? Object.keys(o).length : 0;
    $('habit').classList.toggle('off', !ok); $('habn').textContent = ok ? (n ? '· ' + n + ' changed' : '') : '· grown broadleaves only';
    const k = sp + '|' + ok; if (k === habFor) return; habFor = k; box.innerHTML = '';
    if (!ok) { box.innerHTML = '<div class="hint">' + (form ? 'Set skeleton to “grown” to use these.' : 'This species is not grown year by year yet (shrub and needle trees are drawn into a form).') + '</div>'; return; }
    const def = TG.habit(sp);
    const PR = TG.paramsOf ? TG.paramsOf(sp) : TG.PARAMS;   // (a fan palm: its blade's own group)
    for (const gname in PR) {
      const G = document.createElement('div'); G.className = 'hg'; G.innerHTML = '<h4>' + gname + '</h4>';
      for (const [key, label, min, max, st, tip] of PR[gname]) {
        const L = document.createElement('label'), r = document.createElement('input'), v = document.createElement('input'), d = +def[key] || 0;
        L.textContent = label; L.title = tip + ' — the species\' own: ' + d; r.type = 'range'; v.type = 'number';
        for (const e of [r, v]) { if (e === r) { e.min = Math.min(min, d); e.max = Math.max(max, d); } e.step = st; e.value = o[key] != null ? o[key] : d; e.title = L.title; }   // (the slider: the species' range; the number box: ANY value — a tree no species grows)
        L.classList.toggle('ch', o[key] != null); L.dataset.k = key;
        const set = (val) => {
          val = Math.min(+r.max, Math.max(+r.min, +val)); if (!isFinite(val)) return; r.value = val; v.value = val;
          const O = overs[sp] || (overs[sp] = {}); if (Math.abs(val - d) < st * 0.5) delete O[key]; else O[key] = +val.toFixed(4);
          if (!Object.keys(O).length) delete overs[sp]; L.classList.toggle('ch', O[key] != null); habSave();
          clearTimeout(habT); habT = setTimeout(() => grow({ keepView: true }), 350);
        };
        r.oninput = () => { v.value = r.value; }; r.onchange = () => set(r.value); v.onchange = () => set(v.value);
        L.ondblclick = () => set(d);                                                  // (double-click a name: that one back to the species' own)
        G.appendChild(L); G.appendChild(r); G.appendChild(v);
      }
      box.appendChild(G);
    }
  }
  // console: HiresLab.habit({ age: 25, lift: 3 }) merges into this species' changes · .habit(null) resets it · .habit() reads them
  function habit(o) {
    const sp = $('sp').value; if (o === undefined) return { species: sp, changed: habitOf(sp) || {}, own: habOf(sp).habit(sp) };
    if (o === null) delete overs[sp]; else overs[sp] = Object.assign(overs[sp] || {}, o);
    habSave(); habFor = ''; return grow({ keepView: true });
  }
  function seedStep(d) { $('seed').value = Math.max(1, (+$('seed').value || 1) + d); return grow({ keepView: true }); }
  // the season (model/treehires.js season): leaf colours + the kept leaves; the tracer then shows the same
  function season(s) {
    if (!tree) return null; if (built && built.model) { $('season').value = 'summer'; state('a model species has the one season its file holds'); return null; }
    $('season').value = String(s);
    const r = root.TreeHires3D.season(tree, built, isNaN(+s) ? s : +s); draw();
    state('season ' + s + ': ' + r.kept + ' of ' + r.of + (built.needle.turn ? ' tufts' : ' leaves') + ' on the tree'); return { kept: r.kept, of: r.of, s: r.s };
  }
  function show(P) {
    const s = built.stats, t = s.tris, f = (x) => (x / 1e6).toFixed(2) + ' M';
    let out = built.species + ' · H ' + built.H + ' m · seed ' + built.seed + ' · ' + s.ms + ' ms\n'
      + (s.fascicles ? 'needles ' + s.leaves + ' in ' + s.fascicles + ' fascicles' : 'leaves ' + s.leaves) + ' · branchlets ' + s.branchlets + '\n'
      + 'tris ' + f(t.total) + '  (leaf ' + f(t.leaf + t.needle) + ' · petiole ' + f(t.stalk) + ' · twig ' + f(t.twig) + ' · bark ' + f(t.bark) + ')\n'
      + 'leaf area ' + s.leafArea + ' m² · crown ' + s.crownArea + ' m² · LAI ' + s.lai + ' · verts ' + f(s.verts) + '\n\nplan() — the cost model:\n';
    for (const L of P.levels) out += '  L' + L.level + ' ' + String(L.tris).padStart(8) + ' tris ' + String(L.MB).padStart(6) + ' MB  ' + L.what + '\n';
    for (const [k, v] of Object.entries(P.tiers)) out += '  ' + k.padEnd(12) + ' starts at L' + v.level + ' · ' + v.ms + ' ms (model)\n';
    if (root.MemLedger && root.MemLedger.report) { try { const r = root.MemLedger.report(); out += '\nMemLedger trees.hires: ' + JSON.stringify((r.cats || {})['trees.hires'] || r.cats) + '\n'; } catch (e) { /* the ledger outside the app */ } }
    $('stats').textContent = out;
  }

  // a point of the tree in the view's space (model z up → y up)
  const W = (x, y, z) => new THREE.Vector3(x, z, -y);
  function pick(on, hh) {
    // the leaves / needles of the shown tree (or the reference's leaf meshes): a point near the crown's sunny side, two thirds up
    const pts = [];
    if (on === 'ref' && refG) {
      refG.updateMatrixWorld(true); const v = new THREE.Vector3();
      refG.traverse((m) => { if (!m.isMesh) return; const nm = ((m.material && m.material.name) || '') + m.name; if (!/leav|twig|needle/i.test(nm)) return; const p = m.geometry.attributes.position; for (let i = 0; i < p.count; i += 97) pts.push(v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld).clone()); });
    } else {
      const A = built.leaf.pos.length ? built.leaf.pos : built.needle.pos;
      for (let i = 0; i < A.length; i += 3 * 61) pts.push(W(A[i], A[i + 1], A[i + 2]).applyMatrix4(tree.parent ? new THREE.Matrix4().makeTranslation(tree.position.x, tree.position.y, tree.position.z) : new THREE.Matrix4()));
    }
    if (!pts.length) return null;
    let y0 = Infinity, y1 = -Infinity, c = new THREE.Vector3(); for (const p of pts) { y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); c.add(p); } c.multiplyScalar(1 / pts.length);
    const sh = new THREE.Vector3(SUN[0], 0, SUN[2]).normalize();
    // (the outermost point towards the sun within a band round `h` of the crown's height — a branch end, not the stem)
    let best = null, bs = -Infinity;
    for (const band of [0.08, 0.16, 0.5]) {
      for (const p of pts) { const h = (p.y - y0) / Math.max(1e-6, y1 - y0); if (Math.abs(h - (hh != null ? hh : 0.6)) > band) continue; const s = new THREE.Vector3(p.x - c.x, 0, p.z - c.z).dot(sh); if (s > bs) { bs = s; best = p; } }
      if (best) break;
    }
    return { p: best, c, y0, y1 };
  }
  // a sheet of views to a file (the save server, python dev/save-server.py :8097 → dev/rt-lab/projects/shots/<name>.jpg): views = [{ az, el,
  //   dist, tgt [x, y, z], fov, label }] — what a view leaves out stays as the camera is; el 1.57 = the plan (from above)
  async function shot(name, views, w, h) {
    w = w || 900; h = h || 900; views = views && views.length ? views : [{}];
    const cv = document.createElement('canvas'); cv.width = w * views.length; cv.height = h; const g = cv.getContext('2d'), keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone(), fov: cam.fov };
    views.forEach((v, i) => {
      if (v.az != null) orbit.az = v.az; if (v.el != null) orbit.el = Math.min(1.5699, v.el); if (v.dist) orbit.dist = v.dist; if (v.tgt) orbit.tgt.set(v.tgt[0], v.tgt[1], v.tgt[2]); cam.fov = v.fov || keep.fov;
      const c = Math.cos(orbit.el); cam.position.set(orbit.tgt.x + Math.sin(orbit.az) * c * orbit.dist, orbit.tgt.y + Math.sin(orbit.el) * orbit.dist, orbit.tgt.z + Math.cos(orbit.az) * c * orbit.dist);
      cam.up.set(0, orbit.el > 1.5 ? 0 : 1, orbit.el > 1.5 ? -1 : 0); cam.lookAt(orbit.tgt); cam.near = Math.max(0.005, orbit.dist * 0.004); R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); if (park) parkPick(h); R.render(scene, cam);   // (all species: each its level at THIS picture's size)
      g.drawImage(R.domElement, i * w, 0, w, h);
      if (v.label) { g.font = '600 20px system-ui'; g.fillStyle = '#000a'; g.fillText(v.label, i * w + 14, 28); }
    });
    cam.up.set(0, 1, 0); Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt); cam.fov = keep.fov; place();
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.9));
    return (await fetch('http://127.0.0.1:8097/rt-project?file=shots/' + name + '.jpg', { method: 'POST', body: blob })).status;
  }
  // the WIND as a strip of frames (to the save server, as shot()): the view as it stands n times, dt seconds apart — what moves together
  // shows as one wave, what flutters on its own as noise. o: { frames 6, dt 0.12, w, h, t0, wind: { speed, dir, gusts } }
  async function strip(name, o) {
    o = o || {}; const n = o.frames || 6, dt = o.dt || 0.12, w = o.w || 420, h = o.h || 520, cv = document.createElement('canvas'); cv.width = w * n; cv.height = h; const g = cv.getContext('2d');
    if (o.wind) wind(o.wind);
    R.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix();
    for (let i = 0; i < n; i++) {
      root.Wind.tick(THREE); root.TreeHires3D.tick((o.t0 == null ? 20 : o.t0) + i * dt); R.render(scene, cam); g.drawImage(R.domElement, i * w, 0, w, h);
      g.font = '600 15px system-ui'; g.fillStyle = '#000a'; g.fillText('t + ' + (i * dt).toFixed(2) + ' s', i * w + 10, 20);
    }
    draw();
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.9));
    return (await fetch('http://127.0.0.1:8097/rt-project?file=shots/' + name + '.jpg', { method: 'POST', body: blob })).status;
  }
  // the tree as a drawing (model/treelevels.js outline): every bough's scalloped canopy line + the wood at true width, elevation and plan, on a
  // canvas → the same file server as shot(). o: { az, by: 'bough' | 'limb' | 'clump', pads (how many boughs), detail (the lobe, m; false = hulls), px (a metre) }
  async function outlines(name, o) {
    o = o || {}; const LVm = root.TreeLevels, C = LVm.clumps(built), q = { by: o.by || 'bough', pads: o.pads, detail: o.detail == null ? true : o.detail, wood: true, C };
    const E = LVm.outline(built, Object.assign({ view: 'elevation', az: o.az || 0 }, q)), Pn = LVm.outline(built, Object.assign({ view: 'plan' }, q));
    const px = o.px || 40, m = 30, wE = (E.box[2] - E.box[0]) * px, hE = (E.box[3] - 0) * px, wP = (Pn.box[2] - Pn.box[0]) * px, hP = (Pn.box[3] - Pn.box[1]) * px;
    const cv = document.createElement('canvas'); cv.width = wE + wP + m * 3; cv.height = Math.max(hE, hP) + m * 2; const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
    const draw = (D, ox, oy, y0) => paint2d(g, D, (u) => ox + (u - D.box[0]) * px, (v) => oy - (v - y0) * px, px, { line: Math.max(1.2, px / 32) });
    draw(E, m, m + Math.max(hE, hP), 0); draw(Pn, m * 2 + wE, m + (Math.max(hE, hP) + hP) / 2, Pn.box[1]);
    g.fillStyle = '#333'; g.font = '600 15px system-ui'; g.fillText('elevation · ' + built.species + ' ' + built.H + ' m · ' + E.pads.length + ' pads (' + E.by + ')', m, 20); g.fillText('plan', m * 2 + wE, 20);
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.92)), lines = (D) => D.pads.reduce((a, p) => a + (p.lines ? p.lines.length : 1), 0);
    return { status: (await fetch('http://127.0.0.1:8097/rt-project?file=shots/' + name + '.jpg', { method: 'POST', body: blob })).status, pads: E.pads.length, lines: lines(E), plan: Pn.pads.length, planLines: lines(Pn) };
  }
  // every needle at true size within r metres of what the camera looks at (a needle tree's close-up: model/conifershoots.js hero step)
  function hero(r) { const t = orbit.tgt; return grow({ hero: { x: t.x, y: -t.z, z: t.y, r: r || 1.5 }, keepView: true }); }
  function view(kind, o) {
    o = o || {}; kind = kind || 'tree';
    const sh = new THREE.Vector3(SUN[0], 0, SUN[2]).normalize();
    if (kind === 'tree') {
      const G = o.on === 'ref' && refG ? refG : tree, b = new THREE.Box3().setFromObject(G), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3());
      orbit.tgt.copy(c); orbit.dist = Math.max(sz.x, sz.y, sz.z) * 1.35; orbit.el = 0.12; orbit.az = Math.atan2(sh.x, sh.z) + 0.5;
    } else {
      const k = pick(o.on === 'ref' ? 'ref' : null, o.h); if (!k) return;
      orbit.tgt.copy(k.p);
      if (kind === 'branch') {                                                // (from outside the crown, through the branch towards the stem; the sun over the camera's shoulder)
        // (across the crown's edge: outward + along it, so behind the branch is the sky and the crown's side — not the bare inside)
        const rad = new THREE.Vector3(k.p.x - k.c.x, 0, k.p.z - k.c.z).normalize(), tan = new THREE.Vector3(-rad.z, 0, rad.x); if (tan.dot(sh) < 0) tan.negate();
        const d = rad.multiplyScalar(0.55).addScaledVector(tan, 0.85); d.y = o.up != null ? o.up : 0.22; d.normalize();
        orbit.dist = o.dist || 0.9; orbit.el = Math.asin(d.y); orbit.az = Math.atan2(d.x, d.z);
      }
      else if (kind === 'under') { orbit.dist = o.dist || 1.1; orbit.el = -0.5; orbit.az = Math.atan2(-sh.x, -sh.z); }                  // (below, looking up towards the sun through the leaves)
      else if (kind === 'edge') { orbit.dist = o.dist || 0.8; orbit.el = 0.02; orbit.az = Math.atan2(sh.x, sh.z) + Math.PI / 2; }        // (level, the sun from the side)
    }
    place();
    if (traced) return trace();
  }

  // a CC0 reference beside the tree (its own height; on the sun-facing side of ours, 2 m clear of both crowns)
  async function ref(name) {
    if (refG) { scene.remove(refG); refG = null; refName = ''; }
    $('ref').value = name || '';
    if (!name) { draw(); return null; }
    state('loading ' + name + '…');
    const base = 'reference/trees/' + name + '/', g = JSON.parse(await (await fetch(base + name + '.gltf')).text());
    const urls = [base + name + '.gltf', ...g.buffers.map((b) => base + b.uri), ...(g.images || []).map((i) => base + i.uri)];
    const files = await Promise.all(urls.map(async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('Could not load ' + u); return new File([await r.blob()], u.split('/').pop()); }));
    const desc = await root.GLTF.parse(files);
    const G = root.GLTF.build(THREE, desc, 'ref:' + name);
    for (let i = 0; i < 600 && root.GLTF.pending(THREE); i++) await new Promise((ok) => setTimeout(ok, 50));
    let b = new THREE.Box3().setFromObject(G), s = b.getSize(new THREE.Vector3());
    const k = Math.max(s.x, s.y, s.z) > 500 ? 0.001 : Math.max(s.x, s.y, s.z) > 60 ? 0.01 : 1; if (k !== 1) G.scale.setScalar(k);
    G.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(G); s = b.getSize(new THREE.Vector3());
    const tb = new THREE.Box3().setFromObject(tree), ts = tb.getSize(new THREE.Vector3()), side = new THREE.Vector3(-SUN[2], 0, SUN[0]).normalize();
    const off = side.multiplyScalar(Math.max(ts.x, ts.z) / 2 + Math.max(s.x, s.z) / 2 + 2), c = b.getCenter(new THREE.Vector3());
    G.position.add(new THREE.Vector3(off.x - c.x, -b.min.y, off.z - c.z)); G.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
    G.updateMatrixWorld(true); scene.add(G); refG = G; refName = name;
    let tris = 0; G.traverse((m) => { if (m.isMesh) tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });
    state(name + ' · ' + (tris / 1e6).toFixed(2) + ' M tris · ' + s.y.toFixed(1) + ' m tall');
    draw(); return { name, tris, size: s.toArray() };
  }

  async function trace(o) {
    o = o || {};
    const spp = o.spp || +$('spp').value || 256, w = o.w || Math.min(1600, innerWidth), h = Math.round(w * innerHeight / innerWidth);
    state('tracer: building the scene…');
    const cv = $('pt'); cv.width = w; cv.height = h;
    if (!T || T.status.state === 'lost') T = await root.PTTracer.create(cv, {});
    T.stop();
    const B = root.PTFromApp.builder(THREE, { texMax: 2048 });
    B.addObject(tree); if (refG) B.addObject(refG);
    const gm = B.material(new THREE.MeshStandardMaterial({ name: 'ground', color: 0x55603f, roughness: 1 }));
    const r = B.result();
    const textures = await Promise.all(r.textures.map((t) => createImageBitmap(t.canvas, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })));
    const t0 = performance.now();
    const packed = await root.PTScene.pack(r.desc, { workerUrl: 'js/render/pt/worker.js', onProgress: (s, f) => state('tracer: ' + s + ' ' + Math.round(f * 100) + ' %') });
    await T.load(packed, { textures, texSize: 1024, env: root.PTSynth.sky(SUN), budgetMB: 4096 });
    T.setSize(w, h);
    Object.assign(T.light, { sunDir: SUN, sunColor: [6.5, 6.1, 5.4], sunRadius: 0.0047, envK: 1, lights: [], ground: { on: true, y: 0, mat: gm } });
    Object.assign(T.view, { pos: cam.position.toArray(), target: orbit.tgt.toArray(), up: [0, 1, 0], fov: cam.fov, aperture: 0, focus: orbit.dist });
    T.setSettings({ target: spp, bounces: 8, exposure: Math.pow(2, +$('ev').value || 0) });
    document.body.classList.add('traced'); traced = true;
    T.reset(); T.start();
    const info = { tris: r.tris, uniqueTris: packed.stats.uniqueTris, materials: r.desc.materials.length, buildMs: Math.round(performance.now() - t0) };
    state('tracing ' + w + '×' + h + ' · ' + (info.tris / 1e6).toFixed(2) + ' M tris · ' + info.materials + ' materials');
    await new Promise((ok) => { const k = setInterval(() => { if (!T || T.status.state === 'done' || T.status.state === 'error' || T.status.state === 'lost' || !traced) { clearInterval(k); ok(); } }, 200); });
    info.samples = T.status.samples; info.state = T.status.state; info.seconds = +((performance.now() - t0) / 1000).toFixed(1);
    state('traced ' + info.samples + ' spp in ' + info.seconds + ' s · ' + (info.tris / 1e6).toFixed(2) + ' M tris');
    return info;
  }

  // the live view's cost of the tree: GPU time of a frame with / without it (WebGL2 timer queries — the CPU clock says nothing of the GPU)
  async function measure(frames) {
    const n = frames || 30, gl = R.getContext(), ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    if (!ext) return { error: 'no GPU timer queries here' };
    const one = () => new Promise((ok) => { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); R.render(scene, cam); gl.endQuery(ext.TIME_ELAPSED_EXT);
      const poll = () => { if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) return requestAnimationFrame(poll); const bad = gl.getParameter(ext.GPU_DISJOINT_EXT), ns = gl.getQueryParameter(q, gl.QUERY_RESULT); gl.deleteQuery(q); ok(bad ? null : ns / 1e6); }; requestAnimationFrame(poll); });
    const run = async () => { const v = []; for (let i = 0; i < n; i++) { const t = await one(); if (t != null) v.push(t); } v.sort((a, b) => a - b); return v[v.length >> 1]; };
    const a = await run(); tree.visible = false; const b = await run(); tree.visible = true; draw();
    return { msWith: +a.toFixed(2), msWithout: +b.toFixed(2), treeMs: +(a - b).toFixed(2), px: [R.domElement.width, R.domElement.height], shadows: true };
  }

  // ── THE LEVELS: the tree, and its impostor - nothing between (the clump cards, level 2, left the lab 2026-12-11)
  function unbake() { if (tree3) root.TreeCards3D.dispose(tree3); tree3 = null; }
  // the species' level policy (model/treelevels.js policy): the impostor from which share of the view's height down
  const pol = () => ({ far: built && !built.ground && root.TreeLevels.policy ? root.TreeLevels.policy(built.species).far : 0.1 });
  // level 3: the whole tree as ONE impostor (render/treecards3d.js far → render/treeimpostor.js); resolves once its atlas is baked
  async function far(o) {
    o = o || {}; if (tree3) { root.TreeCards3D.dispose(tree3); tree3 = null; }
    if (o.res) QS('trees.impRes', o.res); if (o.grid) QS('trees.impGrid', o.grid);
    if (built.ground) return groundFar();
    const sv = $('season').value, t0 = performance.now(); tree3 = root.TreeCards3D.far(THREE, built, { season: isNaN(+sv) ? sv : +sv, vol: o.vol, shade: o.shade, bias: o.bias, steep: o.steep, a2c: o.a2c, gain: o.gain });
    if (!tree3) { state('no impostor here (off, or no WebGL)'); return null; }
    tree3.visible = false; scene.add(tree3); const u = tree3.userData.treeFar, of = tree3;
    await new Promise((ok) => { const t = setInterval(() => { if (tree3 !== of || u.ready() || u.failed() || performance.now() - t0 > 30000) { clearInterval(t); ok(); } }, 50); });
    if (tree3 !== of) return null;
    const mt = u.ready() && o.match !== false ? root.TreeCards3D.matchFar(THREE, R, tree, tree3) : null;   // (its coverage measured against level 0's)
    vis(); marks(); draw(); const out = { match: mt, ready: u.ready(), grid: u.grid, res: u.res, atlas: u.grid * u.res, ms: Math.round(performance.now() - t0), coverage: u.rec.coverage == null ? null : +u.rec.coverage.toFixed(3) };
    state('impostor: ' + out.grid + ' × ' + out.grid + ' photographs of ' + out.res + ' px → ' + out.atlas + '² · ' + out.ms + ' ms'); return out;
  }
  function level(v) {
    if (park) { park.mode = String(v) === '3' ? '3' : String(v) === 'auto' ? 'auto' : 'near'; draw(); state('all species · ' + (park.mode === '3' ? 'impostors only' : park.mode === 'auto' ? 'each level by its size on screen' : 'the trees only')); return park.mode; }
    lvMode = String(v) === '2' ? '0' : String(v);
    if ((lvMode === '3' || lvMode === 'auto') && !tree3) far();                  // (bakes over the next ticks; drawn once ready)
    vis(); marks(); draw(); return lvMode;
  }
  // ── the SANDBOX's display modes (owner 2026-12-06: "see the tree geometry, the 2D mode, the LODs and the wind — test each family") ──────
  //    show   shaded · wire (every triangle's edges) · parts (flat colours: bark, young wood, needles / leaves,
  //           petioles, cards) · skel (the skeleton's axes by order + where the needle sprays sit) · 2d (plan + elevation: pads and limb axes)
  //    detail hero (every needle true size round the view's centre) · 0 (the tree step) · 2 (cards) · auto (by size on screen)
  //    on screen: the tree n pixels tall — what a level looks like at that size
  const vis = () => { if (!tree) return; const sk = showMode === 'skel', l3 = lvMode === '3' && tree3 && tree3.userData.treeFar.ready(); if (lvMode !== 'auto' || sk) { tree.visible = !sk && !l3; if (tree3) tree3.visible = !sk && !!l3; } };
  const marks = () => {
    for (const b of document.querySelectorAll('[data-m]')) b.classList.toggle('on', b.dataset.m === showMode);
    for (const b of document.querySelectorAll('[data-l]')) b.classList.toggle('on', b.dataset.l === (heroOn ? 'hero' : lvMode));
  };
  const FLAT = new Map(), flat = (c) => { if (!FLAT.has(c)) FLAT.set(c, new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })); return FLAT.get(c); };
  const PART = { bark: [0xe08a2c, 0x6e4a30], leaves: [0x58b63e], petioles: [0xe6d23c], needles: [0x2f9a55] }, ORD = ['#f4f4f4', '#ff7a3d', '#4d9bff', '#c56bf0'];
  const sw = (c, t) => '<i style="background:' + (typeof c === 'number' ? '#' + c.toString(16).padStart(6, '0') : c) + '"></i>' + t;
  function mode(m) {
    if (m) showMode = m; if (!tree) return showMode;
    if (built && built.model && (showMode === 'skel' || showMode === '2d')) { showMode = 'shaded'; state('a model species has no skeleton or drawing yet — its triangles only'); }
    const each = (f) => { for (const G of [tree]) if (G) G.traverse((x) => { if (x.isMesh) f(x, G); }); };
    each((x) => { if (x.userData.mat0) { x.material = x.userData.mat0; x.userData.mat0 = null; } for (const mt of [].concat(x.material)) mt.wireframe = false; });
    if (sk3) { scene.remove(sk3); sk3.traverse((x) => { if (x.geometry) x.geometry.dispose(); if (x.material) x.material.dispose(); }); sk3 = null; }
    $('d2').style.display = showMode === '2d' ? 'block' : 'none'; key2 = '';
    if (scene.background && scene.background.isColor) scene.background.set(showMode === 'skel' ? 0x14181a : 0x9fb9d6); ground.visible = showMode !== 'skel';   // (the axes on a dark, empty ground)
    const t = built.stats.tris; let lg = '';
    if (showMode === 'wire') { each((x) => { for (const mt of [].concat(x.material)) mt.wireframe = true; }); lg = 'every triangle\'s edges · ' + (t.total / 1e6).toFixed(2) + ' M in the tree step — zoom in (view Branch); detail Cards = level 2\'s quads'; }
    if (showMode === 'parts') {
      each((x, G) => { x.userData.mat0 = x.material; const c = PART[x.name] || [0x999999]; x.material = Array.isArray(x.material) ? x.material.map((_, i) => flat(c[i] != null ? c[i] : c[0])) : flat(c[c.length - 1]); });
      lg = sw(PART.bark[1], 'bark ' + t.bark) + sw(PART.bark[0], 'young wood + twigs ' + t.twig) + (t.needle ? sw(PART.needles[0], 'needles ' + t.needle) : sw(PART.leaves[0], 'leaves ' + t.leaf) + sw(PART.petioles[0], 'petioles ' + t.stalk)) + ' — triangles';
    }
    if (showMode === 'skel') {
      const N = built.nodes, pos = [], col = [], hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), OC = ORD.map(hex); let n = 0;
      for (const a of N) { if (!a.sk || a.parent < 0) continue; const b = N[a.parent], c = OC[Math.min(3, a.order != null ? a.order : a.r > 0.05 ? 0 : a.r > 0.015 ? 1 : 2)]; pos.push(b.x, b.y, b.z, a.x, a.y, a.z); col.push(c[0], c[1], c[2], c[0], c[1], c[2]); n++; }
      sk3 = new THREE.Group(); sk3.rotation.x = -Math.PI / 2;
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      sk3.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, toneMapped: false })));
      const S = built.sprays || [], pp = [], pc = [];
      for (const q of S) { pp.push(q.o[0], q.o[1], q.o[2]); const e = q.proto.kind === 0; pc.push(e ? 0.1 : 1, e ? 0.8 : 0.85, e ? 0.25 : 0.1); }
      if (pp.length) { const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.Float32BufferAttribute(pp, 3)); g2.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3)); sk3.add(new THREE.Points(g2, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true, toneMapped: false }))); }
      scene.add(sk3);
      lg = n + ' axes:' + sw(ORD[0], 'trunk') + sw(ORD[1], 'limbs') + sw(ORD[2], 'side branches') + (S.length ? ' · ' + S.length + ' needle sprays:' + sw('#19cc40', 'at an end') + sw('#ffd919', 'along young wood') : '');
    }
    if (showMode === '2d') lg = sw('#2f9e2f', 'a foliage pad a limb (outline)') + sw('#c0188c', 'limb axes') + sw('#8d7b6c', 'wood, true width') + ' — drag turns the elevation';
    $('legend').innerHTML = lg; $('legend').style.display = lg ? '' : 'none';
    vis(); marks(); draw(); return showMode;
  }
  // the 2D mode: the tree as a drawing, in the pane — elevation (seen from where the 3D view stands) and plan, to one scale
  // one drawing of the tree (model/treelevels.js outline { by: 'bough', detail, wood }): the fine wood first, then every bough's foliage as its
  // scalloped canopy line, far to near — a nearer bough covers the lines behind it — then the trunk and limbs in black at their true width
  let P2 = null;
  function paint2d(g, D, X, Y, s, o) {
    o = o || {}; const W = D.wood || [], thin = (o.limbPx || 1.5) / (2 * s);
    // (a segment [u0, v0, u1, v1, r0, r1, depth]: a stroke while thin, a tapered quad + a round joint once it has a width to show)
    const wood = (from, to, col) => {
      g.strokeStyle = col; g.fillStyle = col;
      for (let i = 0; i < W.length; i += 7) {
        const r = W[i + 5]; if (r < from || r >= to) continue; const x0 = X(W[i]), y0 = Y(W[i + 1]), x1 = X(W[i + 2]), y1 = Y(W[i + 3]), w = 2 * r * s;
        if (w < 3) { g.lineWidth = Math.max(0.45, w); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); continue; }
        const l = Math.hypot(x1 - x0, y1 - y0) || 1, nx = -(y1 - y0) / l, ny = (x1 - x0) / l, a = W[i + 4] * s, b = r * s;
        g.beginPath(); g.moveTo(x0 + nx * a, y0 + ny * a); g.lineTo(x1 + nx * b, y1 + ny * b); g.lineTo(x1 - nx * b, y1 - ny * b); g.lineTo(x0 - nx * a, y0 - ny * a); g.closePath(); g.fill();
        g.beginPath(); g.arc(x1, y1, b, 0, 6.2832); g.fill();
      }
    };
    g.setLineDash([]); g.lineCap = 'round'; g.lineJoin = 'round'; wood(0, thin, '#5a5148');
    for (const pd of D.pads.slice().sort((a, b) => a.depth - b.depth)) {
      g.strokeStyle = '#23862b'; g.fillStyle = o.fill || 'rgba(240,248,234,0.88)'; g.lineWidth = o.line || 1.15; g.beginPath();
      if (pd.lines) for (const l of pd.lines) { l.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.closePath(); }
      else { pd.poly.forEach((p, i) => (i ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1])))); g.closePath(); }
      g.fill('evenodd'); g.stroke();
    }
    wood(thin, Infinity, '#141414');
  }
  function draw2d() {
    const cv = $('d2'), dpr = Math.min(2, devicePixelRatio || 1), w = innerWidth, h = innerHeight, top = Math.min(h * 0.5, $('hud').offsetHeight + 26);
    const k = [built && built.stats.ms, built && built.species, orbit.az.toFixed(3), w, h, top].join('|'); if (k === key2) return; key2 = k;
    cv.width = w * dpr; cv.height = h * dpr; const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); if (!built) return;
    const LVm = root.TreeLevels; C2 = C2 || LVm.clumps(built);
    const az = orbit.az, E = LVm.outline(built, { view: 'elevation', az, C: C2, by: 'bough', detail: true, wood: true });
    if (!P2 || P2.of !== built) { P2 = LVm.outline(built, { view: 'plan', C: C2, by: 'bough', detail: true, wood: true }); P2.of = built; }   // (the plan does not turn with the view)
    const Pn = P2;
    const m = 14, wE = E.box[2] - E.box[0], hE = E.box[3], wP = Pn.box[2] - Pn.box[0], hP = Pn.box[3] - Pn.box[1], wide = w > h * 1.05;
    const s = wide ? Math.min((w - m * 3) / (wE + wP), (h - top - m * 2 - 14) / Math.max(hE, hP)) : Math.min((w - m * 2) / Math.max(wE, wP), (h - top - m * 3 - 14) / (hE + hP));
    const base = h - m - 14, eX = wide ? m + ((w - m * 3) - (wE + wP) * s) / 2 : (w - wE * s) / 2, eY = wide ? base : base - hP * s - m, pX = wide ? eX + wE * s + m : (w - wP * s) / 2, pY = wide ? base - (Math.max(hE, hP) - hP) * s / 2 : base;
    const part = (D, ox, oy, v0) => paint2d(g, D, (u) => ox + (u - D.box[0]) * s, (v) => oy - (v - v0) * s, s);
    part(E, eX, eY, 0); part(Pn, pX, pY, Pn.box[1]);
    g.strokeStyle = '#555'; g.lineWidth = 1; g.beginPath(); g.moveTo(eX - 6, eY + 0.5); g.lineTo(eX + wE * s + 6, eY + 0.5); g.stroke();
    const bar = s * 5 > w * 0.4 ? 1 : 5; g.fillStyle = '#333'; g.fillRect(m, h - m - 3, bar * s, 3); g.font = '11px system-ui'; g.fillText(bar + ' m', m + bar * s + 5, h - m + 1);
    g.font = '600 12px system-ui'; g.fillText('elevation · ' + built.species + ' ' + built.H + ' m · ' + E.pads.length + ' boughs, ' + E.pads.reduce((a, p) => a + p.lines.length, 0) + ' canopy lines', eX, eY - hE * s - 5 < top ? top - 6 : eY - hE * s - 5); g.fillText('plan · crown ' + wP.toFixed(1) + ' m', pX, pY - hP * s - 5);
  }
  function lod(l) {
    l = String(l);
    if (l === 'hero') { if (root.TreeHires.SPECIES[built.species].kind !== 'needle') { state('hero step: needle trees only — a broadleaf\'s level 0 already has every leaf'); return null; } lvMode = '0'; unbake(); return hero(2); }
    if (heroOn) { lvMode = l; return grow({ keepView: true }); }
    return level(l);
  }
  function onScreen(px) {
    px = +px || 0; for (const b of document.querySelectorAll('[data-px]')) b.classList.toggle('on', +b.dataset.px === px);
    view('tree'); if (px > 0) { orbit.dist = built.H / (2 * Math.tan(cam.fov * Math.PI / 360)) * innerHeight / px; place(); }
    const p = pol(), k = tree3 && lvMode === 'auto' ? root.TreeCards3D.pick(cam, tree, null, innerHeight, 0, tree3, p.far) : null, lv = k ? k.level : lvMode === '3' ? 3 : 0;
    const out = { px: px || 'fit', level: heroOn ? 'hero' : lv, tris: lv === 3 ? 2 : built.stats.tris.total };
    state((px ? px + ' px tall' : 'fit') + ' · drawing ' + (heroOn ? 'the hero step' : 'level ' + lv + (k ? ' (auto, by size on screen)' : '')) + ' · ' + out.tris + ' triangles'); return out;
  }
  // THE LEVELS SIDE BY SIDE, by size on screen (to the save server, as shot()): a row a size — the tree that many pixels tall, drawn at that
  // size and shown magnified (every pixel a block: what the eye gets at that size) — a column a level: 0 the tree · 3 the
  // impostor. Each tile's difference from level 0's is written on it (mean |Δ| of the pixels, 0 … 255). o: { sizes [400, 200, 100, 50],
  // az, el, tile 400, crop: [u0, v0, u1, v1] (a part of the frame, 0 … 1: zoom into the crown), levels [0, 3] }
  async function levels(name, o) {
    o = o || {}; const sizes = o.sizes || [400, 200, 100, 50], LV = (o.levels || [0, 3]).filter((x) => x !== 2), tile = o.tile || 400;
    if (LV.includes(3) && (!tree3 || !tree3.userData.treeFar.ready())) await far();
    const G = { 0: tree, 3: tree3 }, keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone(), v: [tree.visible, false, tree3 && tree3.visible] };
    const cv = document.createElement('canvas'); cv.width = tile * LV.length; cv.height = tile * sizes.length; const g = cv.getContext('2d'); g.imageSmoothingEnabled = false;
    const b = new THREE.Box3().setFromObject(tree), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()), hh = Math.max(sz.x, sz.y, sz.z), cr = o.crop || [0, 0, 1, 1];
    const tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently: true }), out = [];
    orbit.tgt.copy(c); orbit.el = o.el == null ? 0.12 : o.el; orbit.az = o.az == null ? Math.atan2(SUN[0], SUN[2]) + 0.5 : o.az; orbit.dist = hh / 0.9 / (2 * Math.tan(cam.fov * Math.PI / 360));
    const cs = Math.cos(orbit.el); cam.position.set(orbit.tgt.x + Math.sin(orbit.az) * cs * orbit.dist, orbit.tgt.y + Math.sin(orbit.el) * orbit.dist, orbit.tgt.z + Math.cos(orbit.az) * cs * orbit.dist); cam.lookAt(orbit.tgt); cam.near = Math.max(0.005, orbit.dist * 0.004);
    sizes.forEach((px, row) => {
      R.setSize(px, px, false); cam.aspect = 1; cam.updateProjectionMatrix(); tmp.width = tmp.height = px; let ref = null; const r = { px };
      // (the empty scene first: a pixel that differs from it is the tree's or its shadow's — its share of the frame and its mean colour)
      for (const k of [0, 2, 3]) if (G[k]) G[k].visible = false; R.render(scene, cam); tg.drawImage(R.domElement, 0, 0, px, px); const bg = tg.getImageData(0, 0, px, px).data;
      LV.forEach((lv, col) => {
        for (const k of [0, 2, 3]) if (G[k]) G[k].visible = k === lv; if (!G[lv]) return;
        R.render(scene, cam); tg.drawImage(R.domElement, 0, 0, px, px);
        g.drawImage(tmp, cr[0] * px, cr[1] * px, (cr[2] - cr[0]) * px, (cr[3] - cr[1]) * px, col * tile, row * tile, tile, tile);
        const d = tg.getImageData(0, 0, px, px).data; let e = null;
        { let n = 0; const m = [0, 0, 0]; for (let i = 0; i < d.length / 2; i += 4) if (Math.abs(d[i] - bg[i]) + Math.abs(d[i + 1] - bg[i + 1]) + Math.abs(d[i + 2] - bg[i + 2]) > 24) { n++; m[0] += d[i]; m[1] += d[i + 1]; m[2] += d[i + 2]; }
          r['c' + lv] = [+(n / (d.length / 8)).toFixed(3), ...m.map((v) => Math.round(v / Math.max(1, n)))]; }   // (the upper half of the frame: the crown — [its share, r, g, b])
        if (lv === 0) ref = d; else if (ref) { let s = 0; for (let i = 0; i < d.length; i += 4) s += Math.abs(d[i] - ref[i]) + Math.abs(d[i + 1] - ref[i + 1]) + Math.abs(d[i + 2] - ref[i + 2]); e = +(s / (d.length / 4) / 3).toFixed(2); r['L' + lv] = e; }
        g.font = '600 15px system-ui'; g.fillStyle = '#000c'; g.fillText((lv === 0 ? 'level 0 · tree' : 'level 3 · impostor') + ' · ' + px + ' px' + (e == null ? '' : ' · Δ ' + e), col * tile + 8, row * tile + 20);
      });
      out.push(r);
    });
    tree.visible = keep.v[0]; if (tree3) tree3.visible = keep.v[2];
    Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt); place();
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.92));
    return { status: (await fetch('http://127.0.0.1:8097/rt-project?file=shots/' + name + '.jpg', { method: 'POST', body: blob })).status, rows: out };
  }
  function step(d) { const e = $('sp'); e.selectedIndex = (e.selectedIndex + (d || 1) + e.options.length) % e.options.length; return grow(); }

  // THE SURVEY: species by species, the impostor baked, measured against the tree and put
  // beside it at the sizes it is shown at — one sheet a species (shots/<tag><species>.jpg) + the numbers. Slow: ~5 s a species.
  async function survey(list, o) {
    o = o || {}; const out = {}; QS('trees.impMB', 4000);
    for (const sp of list || Object.keys(root.TreeHires.SPECIES)) {
      const r = {}, t0 = performance.now();
      try {
        lod(0); r.tris = grow({ species: sp, seed: o.seed || 3, grow: {} }).stats.tris.total; await new Promise((q) => setTimeout(q, 2200));
        const P = root.TreeLevels.policy(sp); r.policy = P;
        const f = await far({}); r.far = f && f.match;
        r.rows = (await levels((o.tag || 'survey-') + sp, { sizes: o.sizes || [200, 100, 50], tile: 300, levels: [0, 3] })).rows;
      } catch (e) { r.err = String(e && e.stack || e).slice(0, 400); }
      r.ms = Math.round(performance.now() - t0); out[sp] = r;
    }
    return out;
  }
  // ALL THE SPECIES SIDE BY SIDE (owner 2026-12-07: "see all the current tree types in a single test to see their impostor behaviour"):
  // each grown, its impostor baked and measured against level 0 — then the heavy level 0 is
  // let go where it is heavy (a broadleaf's 1.5 M triangles × 29 would not fit; a palm's, a shrub's stays). Orbit and zoom: each
  // tree takes its level by its own size on screen. park({ season, leaves, seed, list, gap }) → { species: { level0, impostor } }
  let park = null;
  function parkOff() {
    if (!park) return; for (const p of park.items) { if (p.G0) { scene.remove(p.G0); root.TreeHires3D.dispose(p.G0); } if (p.G3) root.TreeCards3D.dispose(p.G3); if (p.tag) { scene.remove(p.tag); p.tag.material.map.dispose(); p.tag.material.dispose(); } }
    park = null; if (tree) tree.visible = true; ground.scale.setScalar(1);
    Object.assign(sunL.shadow.camera, { left: -16, right: 16, top: 16, bottom: -16, far: 140 }); sunL.shadow.camera.updateProjectionMatrix(); sunL.position.set(SUN[0] * 60, SUN[1] * 60, SUN[2] * 60); sunL.target.position.set(0, 0, 0); sunL.target.updateMatrixWorld();
  }
  function parkPick(h) {
    for (const p of park.items) {
      const set = (n, f) => { if (p.G0) p.G0.visible = n; if (p.G3) p.G3.visible = p.G0 ? f : true; };   /* (a heavy tree let go: its impostor at every size) */
      if (park.mode === '3' && p.G3) set(false, true); else if (park.mode === 'near' || !p.G3) set(true, false);
      else { const k = root.TreeCards3D.pick(cam, p.G0, null, h, 0, p.G3, p.pol.far); set(!k || k.level !== 3, !!k && k.level === 3); p.level = k ? k.level : 0; }
    }
  }
  async function parkAll(o) {
    o = o || {}; parkOff(); unbake(); if (tree) tree.visible = false; QS('trees.impMB', 4000);
    const list = o.list || [...$('sp').options].map((x) => x.value).filter((x) => x.indexOf('m:') !== 0), sv = o.season || $('season').value, season = isNaN(+sv) ? sv : +sv, summer = season === 'summer' || season === 1;
    const leaves = o.leaves != null ? +o.leaves : +$('lvs').value, gap = o.gap || 17, cols = Math.ceil(Math.sqrt(list.length * 1.4)), rows = Math.ceil(list.length / cols), out = {}, TH3 = root.TreeHires3D, TC = root.TreeCards3D, wait = (ms) => new Promise((q) => setTimeout(q, ms));
    park = { items: [], mode: 'auto' }; const mine = park, cx = (cols - 1) * gap / 2, cz = (rows - 1) * gap / 2, span = Math.max(cols, rows) * gap * 0.75 + 20;
    ground.scale.setScalar(Math.max(1, span / 60));
    Object.assign(sunL.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: 6 * span }); sunL.shadow.camera.updateProjectionMatrix(); sunL.position.set(SUN[0] * 3 * span, SUN[1] * 3 * span, SUN[2] * 3 * span);
    orbit.tgt.set(0, 3, 4); orbit.az = 0.3; orbit.dist = span * 1.18; orbit.el = 0.62; place();   // (from the sun's side, above: every row seen)
    for (let i = 0; i < list.length; i++) {
      if (park !== mine) return out;
      const sp = list[i], at = [(i % cols) * gap - cx, 0, Math.floor(i / cols) * gap - cz], pol = root.TreeLevels.policy(sp), p = { sp, pol, at }, t0 = performance.now();
      state('all species: ' + (i + 1) + ' / ' + list.length + ' · ' + sp + ' …');
      try {
        const b = root.TreeHires.build({ species: sp, seed: o.seed || +$('seed').value || 3, leaves, grow: (o.grow || {})[sp] }); p.built = b;
        p.G0 = TH3.group(THREE, b); p.G0.position.set(at[0], 0, at[2]); p.G0.updateMatrixWorld(true); scene.add(p.G0); if (!summer) TH3.season(p.G0, b, season);
        mine.items.push(p); await wait(i < 3 ? 2200 : 1200); if (park !== mine) return out;                                     // (its leaf / bark photographs arrive)
        p.G3 = TC.far(THREE, b, { season, at });
        if (p.G3) { scene.add(p.G3); const u = p.G3.userData.treeFar; while (!u.ready() && !u.failed() && performance.now() - t0 < 40000 && park === mine) await wait(50); if (park !== mine) return out; if (u.ready()) p.far = TC.matchFar(THREE, R, p.G0, p.G3); else { TC.dispose(p.G3); p.G3 = null; } }
        const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d'); g.font = '600 44px system-ui, sans-serif'; g.textAlign = 'center'; g.fillStyle = 'rgba(20,24,20,0.55)'; g.fillRect(0, 0, 512, 96); g.fillStyle = '#fff'; g.fillText($('sp').options[[...$('sp').options].findIndex((x) => x.value === sp)].textContent, 256, 62, 500);
        p.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, toneMapped: false })); p.tag.scale.set(gap * 0.55, gap * 0.55 * 96 / 512, 1); p.tag.position.set(at[0], 0.6, at[2] + gap * 0.42); p.tag.renderOrder = 10; scene.add(p.tag);
        out[sp] = { level0: b.stats.tris.total, impostor: !!p.G3, far: p.far && { cut: p.far.cut, gain: p.far.gain, thru: p.far.thru, cover: p.far.after.cover }, keeps: p.G3 && b.stats.tris.total > 600000 ? 'impostor' : 'tree', ms: Math.round(performance.now() - t0) };
        if (p.G3 && b.stats.tris.total > 600000) { scene.remove(p.G0); TH3.dispose(p.G0); p.G0 = null; p.built = null; }                 // (a heavy level 0 let go - 29 of them would not fit: its impostor stands at every size; its cards did before)
      } catch (e) { out[sp] = { err: String(e && e.stack || e).slice(0, 300) }; }
      draw();
    }
    state('all species: ' + list.length + ' — zoom out: each becomes its impostor by its own size on screen · detail: Tree = the trees only, Impostor = impostors only, Auto'); draw(); return out;
  }

  // THE HAND-OVER, MEASURED (owner 2026-12-10: "no leaf cards, no intermediate steps … sandbox each species and fine tune the impostor
  // transition so it perceptually looks the same"): the TREE (level 0) against its IMPOSTOR (level 3) — nothing between — at each size on
  // screen and from several sides. What the eye gets at a size = the frame in 4 px blocks (acuity + the temporal average), so:
  //   d     mean |Δ| of the blocks' colour over the plant (0 … 255): the POP when one is swapped for the other
  //   noise the same between the tree and itself moved HALF A PIXEL — the shimmer the eye already accepts when the camera moves a hair
  //   sil   the difference of their cover (share of the plant's pixels) · con  the ratio of their contrast (block luma spread: a smooth
  //         impostor of the right mean colour fails here)
  // A size PASSES when d ≤ max(o.k (1.5) × noise, o.floor (2)) and sil ≤ 0.06 and con within 0.8 … 1.25, on every side.
  // handover({ sizes, views [[az, el] …], res [impostor frame px …], grid }) → { species, byRes: { res: { at (the largest size from which
  // every smaller one passes, 0 = none), rows [{ px, d, noise, sil, con, ok } (the worst side)] } } }
  async function handover(o) {
    o = o || {}; const th0 = thinOff(); const sizes = (o.sizes || [600, 400, 300, 200, 150, 100, 70, 50, 35]).slice().sort((a, b) => b - a), a0 = Math.atan2(SUN[0], SUN[2]);
    const views = o.views || [[a0 + 0.5, 0.12], [a0 + 2.2, 0.12], [a0 + 3.6, 0.12], [a0 + 5.3, 0.3], [a0 + 1.2, 0.75]], K = o.k || 1.5, FL = o.floor == null ? 2 : o.floor, BS = 4;
    const keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone(), lv: lvMode, res: root.Quality.get ? root.Quality.get('trees.impRes') : null };
    const b = new THREE.Box3().setFromObject(tree), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()), hh = Math.max(sz.x, sz.y, sz.z);
    const tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently: true }), out = { species: built.species, tris: built.stats && built.stats.tris ? built.stats.tris.total : null, byRes: {} };
    const grab = (px) => { R.render(scene, cam); tg.drawImage(R.domElement, 0, 0, px, px); return tg.getImageData(0, 0, px, px).data; };
    const show = (t0, t3) => { tree.visible = t0; if (tree3) tree3.visible = t3; };
    // blocks: [r, g, b, cover] a block — colour over the WHOLE block (the background where the plant is not: what is seen), cover = the plant's share
    const blocks = (d, bg, px) => { const n = Math.ceil(px / BS), B = new Float32Array(n * n * 4), C = new Uint16Array(n * n);
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const i = (y * px + x) * 4, k = (Math.floor(y / BS) * n + Math.floor(x / BS)); B[k * 4] += d[i]; B[k * 4 + 1] += d[i + 1]; B[k * 4 + 2] += d[i + 2]; C[k]++;
        if (Math.abs(d[i] - bg[i]) + Math.abs(d[i + 1] - bg[i + 1]) + Math.abs(d[i + 2] - bg[i + 2]) > 24) B[k * 4 + 3]++; }
      for (let k = 0; k < n * n; k++) { const m = C[k] || 1; B[k * 4] /= m; B[k * 4 + 1] /= m; B[k * 4 + 2] /= m; B[k * 4 + 3] /= m; } return B; };
    const cmp = (A, Bq) => { let s = 0, n = 0, ca = 0, cb = 0, la = 0, lb = 0, la2 = 0, lb2 = 0;
      for (let k = 0; k < A.length; k += 4) { ca += A[k + 3]; cb += Bq[k + 3]; if (A[k + 3] < 0.02 && Bq[k + 3] < 0.02) continue; n++;
        s += (Math.abs(A[k] - Bq[k]) + Math.abs(A[k + 1] - Bq[k + 1]) + Math.abs(A[k + 2] - Bq[k + 2])) / 3;
        const ya = 0.299 * A[k] + 0.587 * A[k + 1] + 0.114 * A[k + 2], yb = 0.299 * Bq[k] + 0.587 * Bq[k + 1] + 0.114 * Bq[k + 2]; la += ya; lb += yb; la2 += ya * ya; lb2 += yb * yb; }
      const m = Math.max(1, n), sa = Math.sqrt(Math.max(0, la2 / m - (la / m) * (la / m))), sb = Math.sqrt(Math.max(0, lb2 / m - (lb / m) * (lb / m)));
      return { d: s / m, sil: Math.abs(ca - cb) / Math.max(1e-6, ca), con: sa > 0.5 ? sb / sa : 1, dl: (lb - la) / m }; };
    const cell = {};                                                         // res → px → the worst side
    for (const res of (o.res || [keep.res || 96])) {
      const f = o.keep && tree3 && tree3.userData.treeFar.ready() ? { ready: true, grid: tree3.userData.treeFar.grid, atlas: tree3.userData.treeFar.grid * tree3.userData.treeFar.res } : await far({ res, grid: o.grid, match: o.match }); if (!f || !f.ready) { out.byRes[res] = { err: 'no impostor' }; continue; }
      if (!o.keep) { const u = tree3.userData.treeFar; imp.col0 = u.rec.mat.color.clone(); imp.cut = u.rec.U.uImpCut.value; imp.gain = 1; impSet(o.imp || null); }
      cell[res] = {};
      for (const px of sizes) {
        R.setSize(px, px, false); cam.aspect = 1; tmp.width = tmp.height = px; let worst = null, bad = 0;
        for (const [az, el] of views) {
          orbit.tgt.copy(c); orbit.az = az; orbit.el = el; const FULL = Math.max(o.screen || 1080, px), off = (FULL - px) / 2; orbit.dist = hh / 0.9 / (2 * Math.tan(cam.fov * Math.PI / 360)) * FULL / px;   // (the tree px tall on a screen `screen` px high: at its TRUE distance — a photograph has no perspective of its own — the frame = that window of the screen)
          const cs = Math.cos(el); cam.position.set(c.x + Math.sin(az) * cs * orbit.dist, c.y + Math.sin(el) * orbit.dist, c.z + Math.cos(az) * cs * orbit.dist); cam.lookAt(c); cam.near = Math.max(0.005, orbit.dist * 0.004); far0 = far0 || cam.far; cam.far = Math.max(far0, orbit.dist * 3);
          cam.setViewOffset(FULL, FULL, off, off, px, px); cam.updateProjectionMatrix();
          show(false, false); const bg = grab(px); show(true, false); const T = blocks(grab(px), bg, px);
          show(false, true); const I = blocks(grab(px), bg, px);
          cam.setViewOffset(FULL, FULL, off + 0.5, off + 0.5, px, px); cam.updateProjectionMatrix(); show(false, false); const bg2 = grab(px); show(true, false); const T2 = blocks(grab(px), bg2, px); cam.clearViewOffset(); cam.updateProjectionMatrix();
          const m = cmp(T, I), nz = cmp(T, T2).d, okv = m.d <= Math.max(K * nz, FL) && m.sil <= 0.06 && m.con >= 0.8 && m.con <= 1.25;
          const r = { px, az: +az.toFixed(2), el, d: +m.d.toFixed(2), noise: +nz.toFixed(2), sil: +m.sil.toFixed(3), con: +m.con.toFixed(2), dl: +m.dl.toFixed(1), ok: okv };
          if (!worst || (worst.ok && !r.ok) || (worst.ok === r.ok && r.d / Math.max(r.noise, 1) > worst.d / Math.max(worst.noise, 1))) worst = r;
          if (!okv) bad++;
        }
        worst.bad = bad; cell[res][px] = worst;
      }
      let at = 0; for (let i = sizes.length - 1; i >= 0; i--) { if (cell[res][sizes[i]].ok) at = sizes[i]; else break; }
      out.byRes[res] = { at, grid: f.grid, atlas: f.atlas, bakeMs: f.ms, rows: sizes.map((px) => cell[res][px]) };
    }
    show(true, false); if (keep.res && !o.keep) QS('trees.impRes', keep.res);
    Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt); R.setSize(R.domElement.clientWidth || 800, R.domElement.clientHeight || 600, false); cam.aspect = (R.domElement.clientWidth || 800) / (R.domElement.clientHeight || 600); if (far0) cam.far = far0; cam.clearViewOffset(); cam.updateProjectionMatrix(); place(); vis(); draw();
    thinBack(th0); state('hand-over ' + built.species + ': ' + Object.keys(out.byRes).map((r) => r + ' px frames → from ' + (out.byRes[r].at || '—') + ' px').join(' · '));
    return out;
  }
  // every species: grown, its impostor baked at each frame size, the hand-over measured — the table a species' policy is set from
  async function handoverAll(list, o) {
    o = o || {}; const out = {}; QS('trees.impMB', 4000);
    for (const sp of list || Object.keys(root.TreeHires.SPECIES)) {
      const t0 = performance.now();
      try { lod(0); grow({ species: sp, seed: o.seed || 3, grow: {} }); await new Promise((q) => setTimeout(q, o.settle || 2200)); out[sp] = await handover(o); }
      catch (e) { out[sp] = { err: String(e && e.stack || e).slice(0, 300) }; }
      out[sp].ms = Math.round(performance.now() - t0);
    }
    return out;
  }

  // WHERE the hand-over's difference comes from, one view and size: diag({ px, az, el, res }) → the tree against its impostor
  //   all · crown (upper 60 % of the frame) · ground (the rest: trunk + cast shadow) → { d, dl (mean luma shift), cover [tree, impostor] }
  //   gain  d once the impostor's mean colour is scaled to the tree's (what a colour match alone would leave)
  //   refs  the tree against ITSELF: moved half a pixel · turned 1° · 3° · its shadows off (how much self-shadow is worth)
  let far0 = 0;                                                            // (the camera's own far plane: the measures stand far back)
  async function diag(o) {
    o = o || {}; const px = o.px || 200, a0 = Math.atan2(SUN[0], SUN[2]), az = o.az == null ? a0 + 0.5 : o.az, el = o.el == null ? 0.12 : o.el, BS = 4, n = Math.ceil(px / BS);
    const keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone() };
    if (o.res || !tree3 || !tree3.userData.treeFar.ready()) await far({ res: o.res, match: o.match, shade: o.shade, vol: o.vol, gain: o.gain });
    const b = new THREE.Box3().setFromObject(tree), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()), hh = Math.max(sz.x, sz.y, sz.z), FULL = Math.max(o.screen || 1080, px), off = (FULL - px) / 2, dist = hh / 0.9 / (2 * Math.tan(cam.fov * Math.PI / 360)) * FULL / px;
    const tmp = document.createElement('canvas'); tmp.width = tmp.height = px; const tg = tmp.getContext('2d', { willReadFrequently: true });
    R.setSize(px, px, false); cam.aspect = 1;
    const aim = (a) => { const cs = Math.cos(el); cam.position.set(c.x + Math.sin(a) * cs * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(a) * cs * dist); cam.lookAt(c); cam.near = Math.max(0.005, dist * 0.004); far0 = far0 || cam.far; cam.far = Math.max(far0, dist * 3); cam.setViewOffset(FULL, FULL, off, off, px, px); cam.updateProjectionMatrix(); };
    const grab = () => { R.render(scene, cam); tg.drawImage(R.domElement, 0, 0, px, px); return tg.getImageData(0, 0, px, px).data; };
    const show = (t0, t3) => { tree.visible = t0; if (tree3) tree3.visible = t3; };
    const blocks = (d, bg) => { const B = new Float32Array(n * n * 4), C = new Uint16Array(n * n);
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const i = (y * px + x) * 4, k = Math.floor(y / BS) * n + Math.floor(x / BS); B[k * 4] += d[i]; B[k * 4 + 1] += d[i + 1]; B[k * 4 + 2] += d[i + 2]; C[k]++; if (Math.abs(d[i] - bg[i]) + Math.abs(d[i + 1] - bg[i + 1]) + Math.abs(d[i + 2] - bg[i + 2]) > 24) B[k * 4 + 3]++; }
      for (let k = 0; k < n * n; k++) { const m = C[k] || 1; B[k * 4] /= m; B[k * 4 + 1] /= m; B[k * 4 + 2] /= m; B[k * 4 + 3] /= m; } return B; };
    const cmp = (A, Bq, y0, y1, g) => { let s = 0, m = 0, ca = 0, cb = 0, la = 0, lb = 0, cv = 0; g = g || [1, 1, 1];
      for (let k = 0; k < n * n; k++) { const y = Math.floor(k / n) / n; if (y < y0 || y >= y1) continue; const i = k * 4; ca += A[i + 3]; cb += Bq[i + 3]; if (A[i + 3] < 0.02 && Bq[i + 3] < 0.02) continue; m++; cv += Math.abs(A[i + 3] - Bq[i + 3]);
        s += (Math.abs(A[i] - Bq[i] * g[0]) + Math.abs(A[i + 1] - Bq[i + 1] * g[1]) + Math.abs(A[i + 2] - Bq[i + 2] * g[2])) / 3; la += 0.299 * A[i] + 0.587 * A[i + 1] + 0.114 * A[i + 2]; lb += 0.299 * Bq[i] + 0.587 * Bq[i + 1] + 0.114 * Bq[i + 2]; }
      m = Math.max(1, m); return { cv: +(cv / m).toFixed(3), d: +(s / m).toFixed(2), dl: +((lb - la) / m).toFixed(1), cover: [+(ca / (n * n)).toFixed(3), +(cb / (n * n)).toFixed(3)] }; };
    const mean = (A) => { const q = [0, 0, 0]; let w = 0; for (let k = 0; k < n * n; k++) { const i = k * 4, c2 = A[i + 3]; if (c2 < 0.5 || Math.floor(k / n) / n >= 0.6) continue; q[0] += A[i]; q[1] += A[i + 1]; q[2] += A[i + 2]; w++; } return q.map((v) => v / Math.max(1, w)); };
    const tiles = o.show ? document.createElement('canvas') : null, zg = tiles && (tiles.width = 1600, tiles.height = 800, tiles.getContext('2d')); if (zg) zg.imageSmoothingEnabled = false;
    aim(az); show(false, false); const bg = grab(); show(true, false); const T = blocks(grab(), bg); if (zg) zg.drawImage(tmp, 0, 0, 800, 800); show(false, true); if (o.dAz || o.dEl) { const e0 = el; aim(az + (o.dAz || 0)); if (o.dEl) { const cs = Math.cos(e0 + o.dEl); cam.position.set(c.x + Math.sin(az + (o.dAz || 0)) * cs * dist, c.y + Math.sin(e0 + o.dEl) * dist, c.z + Math.cos(az + (o.dAz || 0)) * cs * dist); cam.lookAt(c); cam.setViewOffset(FULL, FULL, off, off, px, px); cam.updateProjectionMatrix(); } } const I = blocks(grab(), bg); if (zg) zg.drawImage(tmp, 800, 0, 800, 800);
    if (tiles) { const old = document.getElementById('diagTiles'); if (old) old.remove(); tiles.id = 'diagTiles'; tiles.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:99999;background:#fff;object-fit:contain'; tiles.onclick = () => tiles.remove(); document.body.appendChild(tiles); }
    const mt = mean(T), mi = mean(I), g = mt.map((v, i) => v / Math.max(1, mi[i]));
    const out = { px, all: cmp(T, I, 0, 1), crown: cmp(T, I, 0, 0.6), ground: cmp(T, I, 0.6, 1), gain: cmp(T, I, 0, 0.6, g).d, meanTree: mt.map(Math.round), meanImp: mi.map(Math.round), refs: {} };
    show(true, false);
    cam.setViewOffset(FULL, FULL, off + 0.5, off + 0.5, px, px); cam.updateProjectionMatrix(); out.refs.halfPixel = cmp(T, blocks(grab(), bg), 0, 0.6).d;
    for (const dg of [1, 3]) { aim(az + dg * Math.PI / 180); show(false, false); const bg2 = grab(); show(true, false); const q = cmp(T, blocks(grab(), bg2), 0, 0.6); out.refs['turn' + dg] = q.d; out.refs['turnCv' + dg] = q.cv; }
    aim(az); const cs0 = sunL.castShadow; sunL.castShadow = false; show(false, false); const bg3 = grab(); show(true, false); const ns = cmp(T, blocks(grab(), bg3), 0, 0.6); out.refs.noShadow = [ns.d, ns.dl]; sunL.castShadow = cs0;
    Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt); R.setSize(R.domElement.clientWidth || 800, R.domElement.clientHeight || 600, false); cam.aspect = (R.domElement.clientWidth || 800) / (R.domElement.clientHeight || 600); cam.clearViewOffset(); cam.updateProjectionMatrix(); if (far0) cam.far = far0; place(); vis(); draw();
    return out;
  }

  // THE TUNER (owner 2026-12-10: "iterating on each species … fine tune the impostor for each one"): for the plant in view, the impostor's
  // settings SEARCHED against the tree — the tree's own frames (and its noise) taken once per size and side, then only the impostor redrawn
  // per try. The score of a try = mean over sizes and sides of colour ÷ its bar + cover ÷ its bar + the contrast's miss (1 = just passing).
  // tune({ sizes, views, steps [..], res }) → { species, set (the best values), score, first (the score before), rows [{ px, d, noise, sil, con, ok }], at }
  async function tune(o) {
    o = o || {}; const th0 = thinOff(); if (!tree3 || !tree3.userData.treeFar.ready()) await impBake({ res: o.res, grid: o.grid }); if (!tree3) return { species: built.species, err: 'no impostor' };
    const sizes = o.sizes || [150, 75, 30], a0 = Math.atan2(SUN[0], SUN[2]), views = o.views || [[a0 + 0.5, 0.12], [a0 + 2.6, 0.2], [a0 + 4.4, 0.45]], BS = o.bs || 4, K = 1.5, FL = 2;   // (o.bs: the block the colours are compared over, px — 4 = leaf detail, 16+ = the crown's light and tone)
    const keep = { az: orbit.az, el: orbit.el, dist: orbit.dist, tgt: orbit.tgt.clone(), view: imp.view, far: cam.far }; if (imp.view) impView('');
    const b = new THREE.Box3().setFromObject(tree), c = b.getCenter(new THREE.Vector3()), sz = b.getSize(new THREE.Vector3()), hh = Math.max(sz.x, sz.y, sz.z);
    const tmp = document.createElement('canvas'), tg = tmp.getContext('2d', { willReadFrequently: true });
    const show = (t0, t3) => { tree.visible = t0; tree3.visible = t3; };
    const aim = (px, az, el, sub) => { const FULL = Math.max(1080, px), off = (FULL - px) / 2, dist = hh / 0.9 / (2 * Math.tan(cam.fov * Math.PI / 360)) * FULL / px, cs = Math.cos(el);
      if (R.domElement.width !== px || R.domElement.height !== px) R.setSize(px, px, false); tmp.width = tmp.height = px; cam.aspect = 1;
      cam.position.set(c.x + Math.sin(az) * cs * dist, c.y + Math.sin(el) * dist, c.z + Math.cos(az) * cs * dist); cam.lookAt(c); cam.near = Math.max(0.005, dist * 0.004); cam.far = Math.max(keep.far, dist * 3);
      cam.setViewOffset(FULL, FULL, off + (sub || 0), off + (sub || 0), px, px); cam.updateProjectionMatrix(); };
    const grab = (px) => { R.render(scene, cam); tg.drawImage(R.domElement, 0, 0, px, px); return tg.getImageData(0, 0, px, px).data; };
    const blocks = (d, bg, px) => { const n = Math.ceil(px / BS), B = new Float32Array(n * n * 4), C = new Uint16Array(n * n);
      for (let y = 0; y < px; y++) for (let x = 0; x < px; x++) { const i = (y * px + x) * 4, k = Math.floor(y / BS) * n + Math.floor(x / BS); B[k * 4] += d[i]; B[k * 4 + 1] += d[i + 1]; B[k * 4 + 2] += d[i + 2]; C[k]++; if (Math.abs(d[i] - bg[i]) + Math.abs(d[i + 1] - bg[i + 1]) + Math.abs(d[i + 2] - bg[i + 2]) > 24) B[k * 4 + 3]++; }
      for (let k = 0; k < n * n; k++) { const m = C[k] || 1; B[k * 4] /= m; B[k * 4 + 1] /= m; B[k * 4 + 2] /= m; B[k * 4 + 3] /= m; } return B; };
    const cmp = (A, Bq) => { let s = 0, n = 0, ca = 0, cb = 0, la = 0, lb = 0, la2 = 0, lb2 = 0;
      for (let k = 0; k < A.length; k += 4) { ca += A[k + 3]; cb += Bq[k + 3]; if (A[k + 3] < 0.02 && Bq[k + 3] < 0.02) continue; n++; s += (Math.abs(A[k] - Bq[k]) + Math.abs(A[k + 1] - Bq[k + 1]) + Math.abs(A[k + 2] - Bq[k + 2])) / 3;
        const ya = 0.299 * A[k] + 0.587 * A[k + 1] + 0.114 * A[k + 2], yb = 0.299 * Bq[k] + 0.587 * Bq[k + 1] + 0.114 * Bq[k + 2]; la += ya; lb += yb; la2 += ya * ya; lb2 += yb * yb; }
      const m = Math.max(1, n), sa = Math.sqrt(Math.max(0, la2 / m - (la / m) * (la / m))), sb = Math.sqrt(Math.max(0, lb2 / m - (lb / m) * (lb / m)));
      return { d: s / m, sil: Math.abs(ca - cb) / Math.max(1e-6, ca), con: sa > 0.5 ? sb / sa : 1 }; };
    const cells = [];                                                        // the tree's side of every size and side: once
    for (const px of sizes) for (const [az, el] of views) { aim(px, az, el); show(false, false); const bg = grab(px); show(true, false); const T = blocks(grab(px), bg, px);
      aim(px, az, el, 0.5); show(false, false); const bg2 = grab(px); show(true, false); const T2 = blocks(grab(px), bg2, px); cells.push({ px, az, el, bg, T, noise: cmp(T, T2).d }); }
    const run = (set) => { impSet(set); show(false, true); let sc = 0; const by = {};
      for (const q of cells) { aim(q.px, q.az, q.el); const m = cmp(q.T, blocks(grab(q.px), q.bg, q.px)), bar = Math.max(K * q.noise, FL), cm = m.con < 0.8 ? 0.8 / Math.max(0.05, m.con) - 1 : m.con > 1.25 ? m.con / 1.25 - 1 : 0;
        sc += m.d / bar + m.sil / 0.06 * 0.5 + cm; const r = by[q.px] || (by[q.px] = { px: q.px, d: 0, noise: 0, sil: 0, con: 0, ok: true, n: 0 });
        r.d += m.d; r.noise += q.noise; r.sil = Math.max(r.sil, m.sil); r.con += m.con; r.n++; if (!(m.d <= bar && m.sil <= 0.06 && cm === 0)) r.ok = false; }
      return { score: sc / cells.length, rows: Object.values(by).map((r) => ({ px: r.px, d: +(r.d / r.n).toFixed(2), noise: +(r.noise / r.n).toFixed(2), sil: +r.sil.toFixed(3), con: +(r.con / r.n).toFixed(2), ok: r.ok })).sort((x, y) => y.px - x.px) }; };
    const set = { steps: imp.steps, thick: imp.thick, sharp: imp.sharp, cut: imp.cut, ramp: imp.ramp, gain: imp.gain, self: imp.self, bias: imp.bias }, first = run(set); let best = first;
    const AX = [['cut', [0.1, 0.18, 0.26, 0.34, 0.42, 0.5, 0.6]], ['gain', [0.75, 0.85, 0.95, 1.05, 1.15, 1.3]], ['ramp', built.ground ? [] : [0.15, 0.36, 0.6, 1]], ['steps', o.steps || [0, 16, 32]], ['self', [0, 0.5, 1]], ['cut', [-0.04, 0.04]], ['gain', [-0.05, 0.05]]];
    for (let pass = 0; pass < (o.passes || 2); pass++) for (const [k, vals] of AX) {
      if (k === 'self' && !(set.steps > 0)) continue;
      for (const v of vals) { const val = v < 0 || (vals.length === 2 && k !== 'steps') ? +(set[k] + v).toFixed(3) : v; if (val === set[k] || val <= 0 && k !== 'steps' && k !== 'self') continue;
        const t = Object.assign({}, set, { [k]: val }); if (k === 'steps' && val > 0) { t.thick = 0.08; t.sharp = 20; } const r = run(t); if (r.score < best.score - 1e-3) { best = r; Object.assign(set, t); } }
    }
    const fin = run(set); show(true, false); cam.clearViewOffset(); cam.far = keep.far; Object.assign(orbit, { az: keep.az, el: keep.el, dist: keep.dist }); orbit.tgt.copy(keep.tgt);
    R.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); if (keep.view) impView(keep.view); place(); vis(); draw();
    thinBack(th0); const u = tree3.userData.treeFar; state('tuned ' + built.species + ': ' + first.score.toFixed(2) + ' → ' + fin.score.toFixed(2) + ' (1 = passing)');
    return { species: built.species, tris: built.stats.tris.total, res: u.res, grid: u.grid, set, first: +first.score.toFixed(3), score: +fin.score.toFixed(3), rows: fin.rows };
  }
  // every plant — the tree species and the lawn's plants — grown, photographed, tuned; the table kept (HiresLab.tuned) and, when the save
  // server runs (python dev/save-server.py), written to dev/rt-lab/projects/handover/<name>.json
  async function tuneAll(list, o) {
    o = o || {}; const out = {}, t00 = performance.now(); QS('trees.impMB', 4000); tuneAll.done = 0; tuneAll.out = out;
    list = list || Object.keys(root.TreeHires.SPECIES).concat(Object.keys(GROUND).map((n) => 'g:' + n));
    for (const sp of list) {
      const t0 = performance.now();
      try { if (root.TreeImpostor.clear) root.TreeImpostor.clear(THREE); grow({ species: sp, seed: o.seed || 3, grow: sp.indexOf('g:') === 0 ? undefined : {} }); await new Promise((q) => setTimeout(q, sp.indexOf('g:') === 0 ? 500 : (o.settle || 1500)));
        Object.assign(imp, { steps: 0, self: 0, gain: 1, rampSet: false }); await impBake({ res: o.res || 128, grid: o.grid || 12 }); out[sp] = await tune(o); }
      catch (e) { out[sp] = { species: sp, err: String(e && e.stack || e).slice(0, 300) }; }
      out[sp].ms = Math.round(performance.now() - t0); tuneAll.done++;
    }
    const doc = { date: new Date().toISOString().slice(0, 10), note: 'tree vs impostor, tuned per plant (dev/treegen-lab/hires.js tune): score 1 = just passing; rows: d colour difference, noise = the tree against itself half a pixel off, sil = worst cover difference, ok = every side passes', opts: o, minutes: +((performance.now() - t00) / 60000).toFixed(1), plants: out };
    try { await fetch('http://127.0.0.1:8097/rt-project?file=handover/' + (o.name || 'tuned') + '.json', { method: 'POST', body: JSON.stringify(doc, null, 1) }); doc.saved = true; } catch (e) { doc.saved = false; }
    tuneAll.doc = doc; return doc;
  }
  // ── THE STATISTICS BAR (owner 2026-12-10): frames a second + memory along the bottom. "live" draws every frame (the lab otherwise draws
  //   only on a change), so the rate is the screen's real one; the frame time is the slowest of the last half second. Memory: the page's JS
  //   heap (Chromium only — it counts garbage too), the vertex / index data of the meshes in the scene, the textures the renderer holds.
  const stat = { n: 0, t0: 0, worst: 0, last: 0, raf: 0, memAt: 0, fps: 0, ms: 0, tris: 0, calls: 0, geoMB: 0, heapMB: 0 };
  function statMem() {
    const seen = new Set(); let b = 0;
    scene.traverse((x) => { const g = x.geometry; if (!g || seen.has(g)) return; seen.add(g); const A = new Set(); for (const k of Object.keys(g.attributes)) A.add(g.attributes[k].array); if (g.index) A.add(g.index.array); for (const a of A) if (!seen.has(a)) { seen.add(a); b += a.byteLength; } });
    stat.geoMB = b / 1048576; const pm = performance.memory; stat.heapMB = pm ? pm.usedJSHeapSize / 1048576 : 0;
    $('statmem').textContent = 'memory: ' + (pm ? 'JS heap ' + stat.heapMB.toFixed(0) + ' MB · ' : '') + 'meshes ' + stat.geoMB.toFixed(1) + ' MB · ' + R.info.memory.geometries + ' geometries · ' + R.info.memory.textures + ' textures';
  }
  function statStep(t) {
    stat.raf = 0; if (!$('statlive').checked) { $('statfps').textContent = 'paused'; return; } if (!R || !scene || !cam) { stat.raf = requestAnimationFrame(statStep); return; }
    if (stat.last) stat.worst = Math.max(stat.worst, t - stat.last); stat.last = t; stat.n++;
    if (!traced && showMode !== '2d') { R.info.autoReset = false; R.info.reset(); draw(); stat.tris = R.info.render.triangles; stat.calls = R.info.render.calls; R.info.autoReset = true; }
    if (t - stat.t0 >= 500) { stat.fps = stat.n * 1000 / (t - stat.t0); stat.ms = stat.worst; stat.n = 0; stat.t0 = t; stat.worst = 0;
      $('statfps').textContent = stat.fps.toFixed(0) + ' fps · slowest frame ' + stat.ms.toFixed(1) + ' ms'; $('statdraw').textContent = (stat.tris >= 1e6 ? (stat.tris / 1e6).toFixed(2) + ' M' : Math.round(stat.tris).toLocaleString()) + ' triangles · ' + stat.calls + ' draws · ' + R.domElement.width + ' × ' + R.domElement.height + ' px';
      if (t - stat.memAt > 1000) { stat.memAt = t; statMem(); } }
    stat.raf = requestAnimationFrame(statStep);
  }
  function statOn() { if ($('statbar') && !stat.raf) { stat.last = 0; stat.n = 0; stat.t0 = performance.now(); stat.raf = requestAnimationFrame(statStep); } }
  if ($('statlive')) { $('statlive').onchange = statOn; statOn(); }

  root.HiresLab = { model: { load: modelLoad, save: modelSave, remove: modelRemove, list: modelList }, time: todSet, walk: { get state() { return walk; }, set: walkSet }, patch: { get state() { return patch; }, bake: patchBake, match: patchMatch, cover: patchCover, walk: patchWalk, compare: patchCompare, survey: patchSurvey, sets: () => [...patch.sets.values()].map((x) => ({ key: x.key, mb: x.mb, ms: x.ms, tris: x.tris, matched: x.matched })), set: (o) => { Object.assign(patch, o || {}); patch.mode = 'imp'; $('fppx').value = patch.px; $('fpres').value = patch.res; draw(); return patch; } }, field: { on: fieldOn, off: () => { fieldOff(); draw(); }, view: fieldView, get state() { return field; } }, calib: { get table() { return calib; }, save: calSave, look: calLook, next: calNext, export: calExport }, lite: { measure: liteMeasure }, stats: () => ({ fps: +stat.fps.toFixed(1), worstMs: +stat.ms.toFixed(1), tris: stat.tris, draws: stat.calls, meshMB: +stat.geoMB.toFixed(1), heapMB: +stat.heapMB.toFixed(0) }), thin: { get state() { return thin; }, set: (o) => { Object.assign(thin, o || {}); $('thinon').checked = thin.on; $('thinpx').value = thin.px; if (forest) return forestOn(forest.n); draw(); return thin; }, measure: thinMeasure }, tune, tuneAll, forest: forestOn, forestStats, ground: () => Object.keys(GROUND).map((n) => 'g:' + n), imp: { get state() { return imp; }, set: (o) => { const r = impSet(o); draw(); return r; }, bake: impBake, view: impView, measure: impMeasure }, diag, handover, handoverAll, habit, seedStep, mode, lod, onScreen, step, draw2d, shot, strip, levels, far, survey, park: parkAll, parkOff, get parkItems() { return park ? park.items : null; }, get tree3() { return tree3; }, outlines, hero, orbit, place, level, grow, view, ref, trace, measure, season, wind, plan: () => built && root.TreeHires.plan({ species: built.species, seed: built.seed, H: built.H, form: $('form').value || undefined, grow: $('form').value ? undefined : habitOf(built.species) }), get built() { return built; }, get tree() { return tree; }, get T() { return T; }, get THREE() { return THREE; }, get R() { return R; }, get scene() { return scene; }, orbit };
  init().catch((e) => { console.error(e); state('ERROR ' + e.message); });
})(window);
