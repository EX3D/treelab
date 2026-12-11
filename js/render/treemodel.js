/* ─── render/treemodel.js — a MODEL SPECIES: a tree brought in as a finished high-resolution model (glTF / GLB) — level 0 is the model itself, its far picture is photographed from it like a grown species'. window.TreeModel
 *
 *   Owner 2026-12-11: "a user could introduce their own tree, like a sequoia, test it in the lab from its HD model and make it a native,
 *   fully compatible species within the engine". The greenery pipeline is real geometry → impostor, nothing between (2026-12-10) — so a
 *   species needs exactly two things, and a model has both: its triangles (level 0) and a photograph of them (render/treeimpostor.js).
 *   No grower, no seasons, no wind of its own (yet): what the file holds is what stands.
 *
 *     await add(THREE, name, files, { H })   .glb, or .gltf + .bin + images picked together (render/gltf.js) → the species' id 'm:<name>'
 *     await addUrl(THREE, name, base)        the same from a folder: base + name + '.gltf' (the lab's CC0 references)
 *     get(id) → P { id, name, G, H, R, tris: { total, leaf, bark }, ms }     G: y up, metres, standing on y = 0, its trunk on the axis
 *     build(id) → b                          what render/treecards3d.js far(THREE, b) photographs (b.photo) — the SAME call a grown species takes:
 *                                            coverage as alpha, the sun through the crown, matchFar's cut and colour all apply
 *     photo(THREE, P) → Group                the model in the photograph's frame: z up, real size, transforms in the triangles; a leaf (two-sided
 *                                            material) with both windings and ONE normal, as the grown leaves are photographed
 *     await save(id, extra) · await saved() · await restore(THREE, id) · await remove(id)     kept in THIS browser (IndexedDB 'ex3d-treemodels'):
 *                                            the files as picked + name, height, the impostor's measured cut / colour (extra)
 *     list() → [{ id, name, H, tris, saved }]
 *   UNITS: a model taller than 500 is read as millimetres, taller than 130 as centimetres (no tree is 130 m); o.H = the height wanted.
 *   IN THE APP (2026-12-11): boot() lists the species saved in this browser as TREES.SPECIES entries ('m:<name>', `model`) — a tree or a wood's
 *   mix (model/plantmix.js) names them like any plant. render/treelod.js asks level(THREE, kit, p, glv, lv, shadows) before the grown trees:
 *   the model's own triangles at every near level (one shared geometry, the plant's meshes — never copied into a wood's batch), and its far
 *   picture through the same shape records (impostorOf → level(still)). Read from the browser's store the first time it is drawn; until
 *   then, in a tracer, in the plan and wherever the files are missing, a grown stand-in (a maple of its height) is what shows.
 *     await pick() → id | null      a file dialog: the model becomes a species, saved here · epoch (the view's trees signature)
 *   NOT YET: its own plan symbol, the files saved WITH a project (they stay in this browser), level 0 read off the page's thread,
 *   the lab's hand-over settings (extra.imp) applied to the app's impostor.
 */
(function (root) {
  'use strict';
  const REG = new Map(), DB = 'ex3d-treemodels', STORE = 'species';
  const slug = (s) => String(s || 'tree').toLowerCase().replace(/\.(glb|gltf)$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'tree';
  const leafy = (m) => !!m && (m.alphaTest > 0 || m.transparent || !!m.alphaMap);   // (cut or blended = foliage; a two-sided opaque material is still wood)
  const trisOf = (g) => (g.index ? g.index.count : g.attributes.position.count) / 3;

  // the group as a species' level 0: metres, on the ground, the trunk on the axis; leaves cut (never blended: a crown of blended sheets
  // sorts wrong and casts no shadow)
  function prepare(THREE, G, o) {
    o = o || {}; const t0 = performance.now(); G.position.set(0, 0, 0); G.scale.setScalar(1); G.updateMatrixWorld(true);
    let b = new THREE.Box3().setFromObject(G), s = b.getSize(new THREE.Vector3()), h = s.y || 1;
    let k = h > 500 ? 0.001 : h > 130 ? 0.01 : 1; if (o.H > 0) k = o.H / h;
    G.scale.setScalar(k); G.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(G); s = b.getSize(new THREE.Vector3());
    // the trunk's foot: the mean of the lowest 3 % of the wood (a crown leans; the box's centre is not where the tree stands)
    let sx = 0, sz = 0, n = 0; const v = new THREE.Vector3(), top = b.min.y + s.y * 0.03, tris = { total: 0, leaf: 0, bark: 0, twig: 0, stalk: 0, needle: 0 };
    G.traverse((m) => {
      if (!m.isMesh) return; const mt = [].concat(m.material)[0], lf = leafy(mt), t = trisOf(m.geometry); tris.total += t; tris[lf ? 'leaf' : 'bark'] += t;
      m.name = lf ? 'leaves' : 'bark'; m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      for (const q of [].concat(m.material)) if (q && q.metalness > 0) { q.metalness = 0; q.metalnessMap = null; q.needsUpdate = true; }   // (no tree is metal: a file without the factor reads as metal 1 — black wherever no sky is mirrored, as in the impostor's measure)
      for (const q of [].concat(m.material)) if (q && q.transparent && !q.transmission) { q.transparent = false; q.depthWrite = true; if (!(q.alphaTest > 0)) q.alphaTest = 0.4; q.needsUpdate = true; }
      if (lf) return; const P = m.geometry.attributes.position, st = Math.max(1, Math.floor(P.count / 20000));
      for (let i = 0; i < P.count; i += st) { v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld); if (v.y <= top) { sx += v.x; sz += v.z; n++; } } });
    const c = b.getCenter(new THREE.Vector3()), fx = n ? sx / n : c.x, fz = n ? sz / n : c.z;
    G.position.set(-fx, -b.min.y, -fz); G.updateMatrixWorld(true);
    const R = Math.max(Math.abs(b.min.x - fx), Math.abs(b.max.x - fx), Math.abs(b.min.z - fz), Math.abs(b.max.z - fz));
    return { G, H: +s.y.toFixed(2), R: +R.toFixed(2), tris, scale: k, ms: Math.round(performance.now() - t0) };
  }

  // o { shade 0.25, steep 1.5, vol 0.7 }: the crown's own light, painted in as a grown species' is (render/treecards3d.js far) — a quad has
  // no shadows of its own: every vertex × the open sky where it stands in the crown (model/treelevels.js crown, from the leaves' own
  // triangles), a leaf's normal bent towards the way out of the foliage, the wood under the crown in its shadow
  // what is photographed, a mesh each: { geo, mats, M (into the photograph's frame: z up) } — the lab's group, wherever it stands
  function sourcesOf(THREE, P) {
    const up = new THREE.Matrix4().makeRotationX(Math.PI / 2), out = []; P.G.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(P.G.parent ? P.G.parent.matrixWorld : new THREE.Matrix4()).invert();
    P.G.traverse((m) => { if (m.isMesh) out.push({ geo: m.geometry, mats: [].concat(m.material), M: new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld).premultiply(up) }); });
    return out;
  }
  function photo(THREE, P, o) {
    o = o || {}; const LVL = root.TreeLevels, lo = o.shade == null ? 0.25 : o.shade, sp = o.steep == null ? 1.5 : o.steep, vol = o.vol == null ? 0.7 : o.vol, shade = (s) => lo + (1 - lo) * Math.min(1, Math.pow(s / 0.62, sp)), made = [];
    const G0 = new THREE.Group();
    for (const src of P.sources || sourcesOf(THREE, P)) {
      const mats = src.mats, g0 = src.geo, M = src.M;
      const g = new THREE.BufferGeometry(); for (const a of ['position', 'normal', 'uv', 'color']) if (g0.attributes[a]) g.setAttribute(a, g0.attributes[a].clone());
      if (!g.attributes.normal) g.computeVertexNormals(); g.applyMatrix4(M);
      const I = g0.index ? g0.index.array : null, n = I ? I.length : g.attributes.position.count, at = (i) => (I ? I[i] : i);
      const parts = g0.groups && g0.groups.length && mats.length > 1 ? g0.groups : [{ start: 0, count: n, materialIndex: 0 }];
      for (const gr of parts) {
        const mt = mats[gr.materialIndex] || mats[0], lf = leafy(mt), cnt = Math.min(gr.count, n - gr.start), idx = new Uint32Array(cnt * (lf ? 2 : 1));
        for (let i = 0; i < cnt; i++) idx[i] = at(gr.start + i);
        if (lf) for (let t = 0; t < cnt; t += 3) { idx[cnt + t] = idx[t]; idx[cnt + t + 1] = idx[t + 2]; idx[cnt + t + 2] = idx[t + 1]; }
        const gg = new THREE.BufferGeometry(); for (const a of Object.keys(g.attributes)) gg.setAttribute(a, g.attributes[a]); gg.setIndex(new THREE.BufferAttribute(idx, 1));
        const x = new THREE.Mesh(gg, { map: mt.map || null, color: mt.color || new THREE.Color(1, 1, 1), alphaTest: mt.alphaTest || 0, vertexColors: !!mt.vertexColors && !!g.attributes.color, side: lf ? THREE.FrontSide : mt.side });
        x.name = lf ? 'leaves' : 'bark'; x.userData.trunk = false; G0.add(x); made.push({ g: gg, lf, idx, cnt, mesh: x }); }
    }
    if (LVL && LVL.crown && made.some((q) => q.lf)) {
      // the foliage as points: a triangle's centre each (every k-th past 300 000), their area ÷ 2 (a leaf is cut out of its sheet)
      let nt = 0; for (const q of made) if (q.lf) nt += q.cnt / 3; const st = Math.max(1, Math.ceil(nt / 300000)), pts = new Float32Array(Math.ceil(nt / st) * 3 + 3); let np = 0, area = 0, ti = 0;
      for (const q of made) { if (!q.lf) continue; const A = q.g.attributes.position.array, I = q.idx;
        for (let t = 0; t < q.cnt; t += 3, ti++) { const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3, ux = A[b] - A[a], uy = A[b + 1] - A[a + 1], uz = A[b + 2] - A[a + 2], vx = A[c] - A[a], vy = A[c + 1] - A[a + 1], vz = A[c + 2] - A[a + 2];
          area += 0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx); if (ti % st) continue;
          pts[np++] = (A[a] + A[b] + A[c]) / 3; pts[np++] = (A[a + 1] + A[b + 1] + A[c + 1]) / 3; pts[np++] = (A[a + 2] + A[b + 2] + A[c + 2]) / 3; } }
      const CR = LVL.crown({ crownOf: { pos: pts.subarray(0, np), area: area * 0.5 }, stats: {} }), done = new Set();
      for (const q of made) { const at = q.g.attributes; if (done.has(at.position)) { q.mesh.material.vertexColors = true; continue; } done.add(at.position);
        const A = at.position.array, N = at.normal.array, n = at.position.count, c0 = at.color ? at.color.array : null, cs = at.color ? at.color.itemSize : 3, col = new Float32Array(n * 3), w = q.lf ? 1 : 0.65;
        for (let v = 0; v < n; v++) { const c = CR.at(A[v * 3], A[v * 3 + 1], A[v * 3 + 2]), k = shade(c[0]) * w; for (let e = 0; e < 3; e++) col[v * 3 + e] = (c0 ? c0[v * cs + e] : 1) * k;
          if (!q.lf || !(vol > 0)) continue; let x = N[v * 3], y = N[v * 3 + 1], z = N[v * 3 + 2]; if (x * c[1] + y * c[2] + z * c[3] < 0) { x = -x; y = -y; z = -z; }
          x += (c[1] - x) * vol; y += (c[2] - y) * vol; z += (c[3] - z) * vol; const l = Math.hypot(x, y, z) || 1; N[v * 3] = x / l; N[v * 3 + 1] = y / l; N[v * 3 + 2] = z / l; }
        q.g.setAttribute('color', new THREE.BufferAttribute(col, 3)); q.mesh.material.vertexColors = true; }
    }
    G0.updateMatrixWorld(true); return G0;
  }

  const build = (id) => { const P = REG.get(id); if (!P) return null; if (!P.b) P.b = { species: id, model: true, H: P.H, seed: 0, photo: (THREE, o) => photo(THREE, P, o), stats: { ms: P.ms, tris: P.tris, leaves: 0, branchlets: 0 } }; return P.b; };

  async function fromFiles(THREE, name, files, o) {
    const GL = root.GLTF; if (!GL) throw new Error('TreeModel: the glTF reader is not loaded');
    const id = 'm:' + slug(name), old = REG.get(id); if (old) drop(id);
    const desc = await GL.parse(files), G = GL.build(THREE, desc, 'treemodel:' + id + ':' + Date.now());
    for (let i = 0; i < 1200 && GL.pending(THREE); i++) await new Promise((ok) => setTimeout(ok, 50));   // (its images decoded: the photograph reads them)
    const P = Object.assign(prepare(THREE, G, o), { id, T: THREE, name: (o && o.label) || slug(name), files, saved: !!(o && o.saved), extra: (o && o.extra) || null, own: o && o.H > 0 ? o.H : 0 });
    REG.set(id, P); return id;
  }
  const add = (THREE, name, files, o) => fromFiles(THREE, name, [...files], o);
  async function addUrl(THREE, name, base, o) {
    const u0 = base + name + '.gltf', g = JSON.parse(await (await fetch(u0)).text()), urls = [u0, ...(g.buffers || []).filter((b) => b.uri && !/^data:/.test(b.uri)).map((b) => base + b.uri), ...(g.images || []).filter((i) => i.uri && !/^data:/.test(i.uri)).map((i) => base + i.uri)];
    const files = await Promise.all(urls.map(async (u) => { const r = await fetch(u); if (!r.ok) throw new Error('Could not load ' + u); return new File([await r.blob()], u.split('/').pop()); }));
    return fromFiles(THREE, name, files, o);
  }
  function drop(id) { const P = REG.get(id); if (!P) return; if (P.G.parent) P.G.parent.remove(P.G); P.G.traverse((m) => { if (m.isMesh) m.geometry.dispose(); }); REG.delete(id); }

  // ── kept in this browser ────────────────────────────────────────────────────────────────────────────────────────────────────
  const idb = () => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = async (mode, f) => { const d = await idb(); try { return await new Promise((ok, no) => { const t = d.transaction(STORE, mode), q = f(t.objectStore(STORE)); t.oncomplete = () => ok(q && q.result); t.onerror = t.onabort = () => no(t.error); }); } finally { d.close(); } };
  async function save(id, extra) {
    const P = REG.get(id); if (!P) throw new Error('TreeModel: no such model species ' + id);
    if (extra) P.extra = Object.assign({}, P.extra, extra);
    await tx('readwrite', (s) => s.put({ id, name: P.name, H: P.H, own: P.own, tris: P.tris.total, extra: P.extra, at: Date.now(), files: P.files.map((f) => ({ name: f.name, type: f.type, blob: f })) }));
    P.saved = true; return { id, name: P.name, H: P.H, mb: +(P.files.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1) };
  }
  const saved = async () => ((await tx('readonly', (s) => s.getAll())) || []).map((r) => ({ id: r.id, name: r.name, H: r.H, tris: r.tris, extra: r.extra, mb: +(r.files.reduce((s, f) => s + f.blob.size, 0) / 1048576).toFixed(1) }));
  async function restore(THREE, id) {
    if (REG.has(id)) return id; const r = await tx('readonly', (s) => s.get(id)); if (!r) return null;
    return fromFiles(THREE, r.id.slice(2), r.files.map((f) => new File([f.blob], f.name, { type: f.type })), { H: r.own || 0, label: r.name, saved: true, extra: r.extra });
  }
  async function remove(id) { drop(id); await tx('readwrite', (s) => s.delete(id)); }

  // ── IN THE APP ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  let epoch = 0; const KNOWN = new Map(), LOADING = new Set(), FAILED = new Set();
  const isModel = (id) => typeof id === 'string' && id.indexOf('m:') === 0;
  const redraw = () => { epoch++; if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); if (root.Scene && root.Scene.requestRender) root.Scene.requestRender(); };
  // the species as the tree system lists it: a plant of TREES.SPECIES — its stand-in grows as a maple of the model's height
  function register(id, name, Hm) {
    const S = root.TREES && root.TREES.SPECIES; if (!S || !S.maple) return false;
    S[id] = Object.assign({}, S.maple, { name: name || id.slice(2), H: Math.max(300, Math.round(Hm * 1000)), model: id }); KNOWN.set(id, { name, H: Hm }); return true;
  }
  async function boot() {
    if (typeof indexedDB === 'undefined') return 0; let n = 0;
    try { for (const r of await saved()) if (register(r.id, r.name, r.H)) n++; } catch (e) { /* no store in this browser: no model species */ }
    if (n) redraw(); return n;
  }
  // the species' model in memory, or null while it is read (asked once; the trees are drawn again when it is in)
  function want(THREE, id) {
    const P = REG.get(id); if (P) return P.T === THREE ? P : null;
    if (!KNOWN.has(id) || LOADING.has(id) || FAILED.has(id) || !root.GLTF) return null;
    LOADING.add(id);
    restore(THREE, id).then((ok) => { LOADING.delete(id); if (!ok) FAILED.add(id); redraw(); }, (e) => { LOADING.delete(id); FAILED.add(id); console.warn('[model species] ' + id + ': ' + (e && e.message || e)); });
    return null;
  }
  // the model as the app draws it: its triangles ONCE in the plant's frame (mm, z up, the foot at the origin), a part a mesh
  function appParts(THREE, P) {
    if (P.app) return P.app;
    const out = []; for (const src of sourcesOf(THREE, P)) {
      const g = src.geo; if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(new THREE.Matrix4().makeScale(1000, 1000, 1000).multiply(src.M)); g.computeBoundingBox(); g.computeBoundingSphere();
      if (!g.groups.length) g.addGroup(0, g.index ? g.index.count : g.attributes.position.count, 0);   // (a material LIST keeps the mesh out of a wood's batch: the geometry is shared, never copied)
      out.push({ geo: g, mats: src.mats, lf: src.mats.some(leafy), name: src.mats.some(leafy) ? 'leaves' : 'bark' });
    }
    P.G.traverse((m) => { m.position.set(0, 0, 0); m.quaternion.set(0, 0, 0, 1); m.scale.set(1, 1, 1); m.updateMatrix(); }); P.G.updateMatrixWorld(true);   // (the transforms are in the triangles now)
    P.app = out; return out;
  }
  // what render/treelod.js draws (levelGroup / impostorOf): the plant's group in its own frame, or null = not a model species here
  function level(THREE, kit, p, glv, lv, shadows) {
    const id = p && p.spec && p.spec.species; if (!isModel(id) || (kit && kit.trace)) return null;
    const P = want(THREE, id); if (!P) return null;
    const parts = appParts(THREE, P), k = (+p.spec.height || P.H * 1000) / (P.H * 1000), g = new THREE.Group();
    if (kit && kit.still) {                                               // (its photograph: its own scaled copy, the crown's shade painted in — photo)
      const M = new THREE.Matrix4().makeScale(k, k, k), G0 = photo(THREE, { sources: parts.map((q) => ({ geo: q.geo, mats: q.mats, M })) }, { vol: root.TreeLevels ? root.TreeLevels.policy(id).vol : 0.7 });
      G0.userData.tris = P.tris.total; G0.userData.model = id; return G0;
    }
    for (const q of parts) {
      const mesh = new THREE.Mesh(q.geo, q.mats); mesh.scale.setScalar(k); mesh.name = q.name; mesh.castShadow = !!shadows && lv < 2; mesh.receiveShadow = true;
      mesh.userData = { id: p.id, type: 'tree', lod0: lv === 0, shared: true, leaf: q.lf || undefined, lv, model: id }; g.add(mesh);
    }
    g.userData.tris = P.tris.total; g.userData.model = id; return g;
  }
  const ready = (THREE, id) => (isModel(id) ? want(THREE, id) : null);
  // a file dialog → the model as a species of this browser (saved), or null
  function pick() {
    return new Promise((ok) => {
      const T3 = root.THREE, i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = '.glb,.gltf,.bin,image/*';
      i.onchange = async () => {
        const fs = [...i.files], main = fs.find((f) => /\.(glb|gltf)$/i.test(f.name)); if (!main || !T3) return ok(null);
        try { const id = await fromFiles(T3, main.name, fs), P = REG.get(id); await save(id); register(id, P.name, P.H); redraw(); ok(id); }
        catch (e) { console.warn('[model species]', e); if (root.App && root.App.toast) root.App.toast('Could not read ' + main.name + ': ' + (e && e.message || e)); ok(null); }
      };
      i.click();
    });
  }

  if (root.MemLedger && root.MemLedger.register) root.MemLedger.register('trees.models', () => ({ walk: [...REG.values()].map((P) => P.G) }));
  if (root.TREES && root.TREES.SPECIES && typeof indexedDB !== 'undefined') setTimeout(boot, 0);   // (the app: the species saved in this browser join the tree system)
  root.TreeModel = { boot, register, level, ready, pick, isModel, get epoch() { return epoch; }, known: () => [...KNOWN.keys()], loading: () => LOADING.size, prepare, photo, build, add, addUrl, drop, save, saved, restore, remove, get: (id) => REG.get(id) || null, has: (id) => REG.has(id), slug,
    list: () => [...REG.values()].map((P) => ({ id: P.id, name: P.name, H: P.H, tris: P.tris.total, saved: !!P.saved })) };
})(typeof window !== 'undefined' ? window : globalThis);
