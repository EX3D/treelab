/* ─── render/memledger.js — what the app holds in memory, counted by the app (a phone's browser cannot say). window.MemLedger
 *
 *   Why (owner 2026-11-22: the beach cottage crashed an iPhone 11; "the app must never crash"): Safari has no memory API, so a budget needs
 *   the app's own count. docs/ROADMAP-views.md §2.1–2.2 (V2 — measuring only: nothing is refused yet; V3 admits against the budget).
 *   WHAT IS COUNTED (deduplicated by object: a geometry in the scene AND in a cache is counted once)
 *     geometry   every BufferGeometry in the 3D scene or a registered holder: its JS arrays (bytes of the arrays still held) and its GPU
 *                copy (the same size, also once its JS copy was dropped — render/treebatch.js)
 *     textures   every texture the scene's materials use: width × height × 4 (× 4/3 with mipmaps); a DataArrayTexture × its depth
 *     targets    every render target made (shadow maps, the mirror, LiveFX, reflection cubes …): tracked from their constructor
 *     arrays     typed arrays found in registered holders (grass fields, terrain grids …), by their buffer
 *     heap       estimates the holders report themselves (JS objects: the plant shapes, the model, the model's text)
 *     base       the empty app (measured with dev/memprobe.js on an empty project)
 *   register(name, fn) — fn() → { geos?, textures?, arrays?, walk?, heap?, gpu? } (walk: maps / objects searched 3 levels deep for
 *                        geometries, typed arrays and textures). report() → { MB: { total, js, gpu }, budgetMB, cats: {…} }
 *   budget()  the device's budget for the 3D view (§2.1): Quality 'mem.budgetMB', else by class — a phone of ≤ 4 GB 600 MB, more 900,
 *             a laptop 1500, a workstation / ultra 3000.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  const holders = new Map();                    // name → fn
  const targets = new Set();                    // WeakRef → render target
  let BASE_MB = 90;                             // the empty app: JS heap + its own buffers (dev/memprobe.js, an empty project)

  // ── render targets: tracked where they are made (each module's own, never listed by hand) ──
  let hooked = false;
  function hook(T) {
    if (hooked || !T || !T.WebGLRenderTarget || typeof WeakRef === 'undefined') return; hooked = true;
    const wrap = (name) => {
      const C = T[name]; if (!C) return;
      // (a DISPOSED target holds no GPU memory: marked, so the ledger stops counting it before the collector frees the object — 83 impostor
      //  bake targets, 1.2 GB of phantom GPU on the beach cottage, 2026-11-23)
      const W = class extends C { constructor(...a) { super(...a); targets.add(new WeakRef(this)); } dispose() { this.__disposed = true; return super.dispose(); } };
      Object.defineProperty(W, 'name', { value: C.name });
      T[name] = W;
    };
    ['WebGLRenderTarget', 'WebGLCubeRenderTarget', 'WebGLMultipleRenderTargets', 'WebGLArrayRenderTarget', 'WebGL3DRenderTarget'].forEach(wrap);
  }

  const BPP = { 1009: 1, 1015: 4, 1016: 2, 1010: 1, 1011: 2, 1012: 2, 1013: 4, 1014: 4 };   // (three's type constants → bytes a channel)
  function texBytes(t) {
    const im = t.image; if (!im) return 0;
    const w = im.width || (im.data && im.data.width) || 0, h = im.height || (im.data && im.data.height) || 0, d = im.depth || 1;
    if (!w || !h) return 0;
    const ch = t.format === 1023 || t.format === 1021 ? 4 : t.format === 1030 ? 2 : t.format === 1028 || t.format === 1026 ? 1 : 4;
    const b = w * h * d * ch * (BPP[t.type] || 1);
    return t.generateMipmaps !== false && (t.minFilter === 1008 || t.minFilter === 1005 || t.minFilter == null) ? b * 4 / 3 : b;
  }
  function targetBytes(rt) {
    const w = rt.width || 0, h = rt.height || 0, d = rt.depth || 1, faces = rt.isWebGLCubeRenderTarget ? 6 : 1;
    const tex = Array.isArray(rt.texture) ? rt.texture : [rt.texture];
    let b = 0; for (const t of tex) b += w * h * d * faces * 4 * (t && BPP[t.type] ? BPP[t.type] : 1);
    if (rt.depthBuffer !== false) b += w * h * faces * 4;
    if (rt.samples > 1) b *= 1 + rt.samples;                            // (the multisampled buffers beside it)
    return b;
  }
  const arrBytes = (a) => (a && a.buffer ? a.byteLength : 0);
  // (seen: the attributes counted already — geometries may SHARE an attribute, one buffer on the GPU and one array: the high-resolution
  //  trees' wood and young wood, their cards and the cards' shadow, levels 0 and 2 — render/treehiresapp.js; counted per geometry it was 4×)
  function geoBytes(g, seen) {
    let js = 0, gpu = 0;
    const one = (a) => { if (!a || (seen && seen.has(a))) return; if (seen) seen.add(a); const n = a.count * a.itemSize * (a.array ? a.array.BYTES_PER_ELEMENT : 4); gpu += n; if (a.array) js += arrBytes(a.array); };
    one(g.index); for (const a of Object.values(g.attributes || {})) one(a);
    for (const l of Object.values(g.morphAttributes || {})) for (const a of l) one(a);
    return { js, gpu };
  }

  function register(name, fn) { holders.set(name, fn); }

  // ── the count ──
  function report(o) {
    o = o || {};
    const T = root.THREE; hook(T);
    const geos = new Set(), texs = new Set(), bufs = new Set(), cats = {};
    const add = (cat, k, v) => { const c = cats[cat] || (cats[cat] = { js: 0, gpu: 0 }); c[k] += v; };
    const attrs = new Set(), takeGeo = (cat, g) => { if (!g || geos.has(g)) return; geos.add(g); const b = geoBytes(g, attrs); add(cat, 'js', b.js); add(cat, 'gpu', b.gpu);
      for (const a of [g.index, ...Object.values(g.attributes || {})]) if (a && a.array && a.array.buffer) bufs.add(a.array.buffer); };
    const takeTex = (cat, t) => { if (!t || texs.has(t)) return; texs.add(t); add(cat, 'gpu', texBytes(t)); };
    const takeArr = (cat, a) => { if (!a || !a.buffer || bufs.has(a.buffer)) return; bufs.add(a.buffer); add(cat, 'js', a.buffer.byteLength); };
    // the 3D scene (the view's; plants, grass, terrain, the model …) — sorted by what owns each object
    const V = root.View3D, b = root.Store && root.Store.activeBoard && root.Store.activeBoard();
    const scene = o.scene || (V && V._scene ? V._scene() : null);           // (the scene as drawn — never kit(): it rebuilt + left live mode)
    const catOf = (x) => { for (let y = x, k = 0; y && k < 10; k++, y = y.parent) { const u = y.userData || {}; if (u.grass || y.name === 'grass') return 'grass'; if (u.type === 'tree' || u.tree) return 'plants'; if (u.type === 'lawn' || u.ground) return 'terrain'; if (u.asset) return 'imports'; if (u.type) return 'model'; } return 'other'; };
    if (scene) scene.traverse((x) => {
      if (x.geometry) takeGeo(catOf(x), x.geometry);
      for (const m of [].concat(x.material || [])) if (m) for (const v of Object.values(m)) if (v && v.isTexture) takeTex('textures', v);
      if (x.isLight && x.shadow && x.shadow.map) { /* (counted with the targets) */ }
    });
    // the holders (caches the scene does not hold — or holds too: counted once)
    for (const [name, fn] of holders) {
      let h = null; try { h = fn(); } catch (e) { h = null; } if (!h) continue;
      for (const g of h.geos || []) takeGeo(name, g);
      for (const t of h.textures || []) takeTex(name, t);
      for (const a of h.arrays || []) takeArr(name, a);
      if (h.walk) walk(h.walk, name, takeGeo, takeTex, takeArr);
      if (h.heap) add(name, 'js', h.heap);
      if (h.gpu) add(name, 'gpu', h.gpu);
    }
    // render targets alive
    let tb = 0; for (const r of targets) { const rt = r.deref(); if (!rt) { targets.delete(r); continue; } if (!rt.__disposed) tb += targetBytes(rt); }
    add('targets', 'gpu', tb);
    add('base', 'js', BASE_MB * 1e6);
    let js = 0, gpu = 0; const out = {};
    for (const [k, c] of Object.entries(cats)) { js += c.js; gpu += c.gpu; out[k] = { js: Math.round(c.js / 1e6), gpu: Math.round(c.gpu / 1e6) }; }
    return { MB: { total: Math.round((js + gpu) / 1e6), js: Math.round(js / 1e6), gpu: Math.round(gpu / 1e6) }, budgetMB: budget(), cats: out };
  }
  // maps / sets / arrays / plain objects, 3 levels: what they hold that is memory
  function walk(list, cat, takeGeo, takeTex, takeArr) {
    const seen = new Set();
    const go = (v, d) => {
      if (!v || typeof v !== 'object' || seen.has(v)) return; seen.add(v);
      if (ArrayBuffer.isView(v)) return takeArr(cat, v);
      if (v.isBufferGeometry) return takeGeo(cat, v);
      if (v.isTexture) return takeTex(cat, v);
      if (d <= 0) return;
      if (v instanceof Map) { for (const x of v.values()) go(x, d - 1); return; }
      if (v instanceof Set || Array.isArray(v)) { let i = 0; for (const x of v) { go(x, d - 1); if (++i > 20000) break; } return; }
      if (Object.getPrototypeOf(v) === Object.prototype) for (const k in v) go(v[k], d - 1);
    };
    for (const v of [].concat(list)) go(v, 3);
  }

  // ── the device's budget (§2.1) ──
  function budget() {
    const Q = root.Quality, over = Q && Q.get ? +Q.get('mem.budgetMB') : 0;
    if (over > 0) return over;
    const tier = Q && Q.tier ? (typeof Q.tier === 'function' ? Q.tier() : Q.tier) : null;
    const dm = root.navigator && root.navigator.deviceMemory;
    if (tier === 'phone' || tier === 'minimal') return dm && dm >= 6 ? 900 : 600;
    // (desktops, 2026-11-22: 3 000 MB refused 394 of the cottage's plants on a 32 GB workstation — the ledger counts JS AND GPU
    //  together, and a desktop's GPU memory is its own (a discrete card: 8 GB+); a tab's JS heap alone tops out near 4 GB)
    if (tier === 'laptop') return dm && dm < 8 ? 2000 : 3000;
    if (tier === 'workstation') return 6000;
    return 8000;
  }

  // ── ADMISSION (V3): past the budget, what is still to load is refused and a stand-in takes its place (the loading order decides
  // what comes first: docs/LOADING-PROTOCOL.md — architecture is never asked) ──
  let lastAt = -1e9, lastMB = 0, raised = 1, epoch = 0, chip = null; const refusedN = {};
  // HEADROOM: plants and grass come before most textures and render targets have arrived (the loading order) — they stop at 75 % of
  // the budget so what follows still fits (2026-11-22, the cottage: admitted plants, then 200 MB of pictures and targets on top)
  const SHARE = { plants: 0.75, grass: 0.75 };
  function over(cat) {
    const Q = root.Quality; if (Q && Q.get && Q.get('mem.admit') !== true) return false;   // (OFF on every device since 2026-12-11, owner: no automatic system changes the view — the ledger measures, it swaps nothing; Quality 'mem.admit' true = the old admission)
    const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (t - lastAt > 400) { try { lastMB = report().MB.total; } catch (e) { lastMB = 0; } lastAt = t; }
    return lastMB >= budget() * raised * (SHARE[cat] || 1);
  }
  // a stage asks before it makes something heavy: true = refused (make a stand-in instead)
  function refuse(cat, n) {
    if (!over(cat)) return false;
    refusedN[cat] = (refusedN[cat] || 0) + (n || 1);
    tell();
    return true;
  }
  // "Show more": the budget half as much again for this session, what was refused made again (the plants' part rebuilds on epoch)
  function raise() {
    raised *= 1.5; epoch++; lastAt = -1e9; for (const k of Object.keys(refusedN)) delete refusedN[k];
    if (chip) { chip.remove(); chip = null; }
    if (root.View3D && root.View3D.invalidate) root.View3D.invalidate();
    if (root.App && root.App.afterChange) try { root.App.afterChange(); } catch (e) {}
  }
  const NOUN = { plants: ['plant', 'plants', 'lighter shapes (one a species)'], grass: ['lawn', 'lawns', 'their turf only'], imports: ['model', 'models', 'boxes'] };
  function tell() {
    if (typeof document === 'undefined' || !document.body) return;
    const parts = Object.entries(refusedN).map(([k, n]) => { const w = NOUN[k] || [k, k, 'stand-ins']; return n + ' ' + (n === 1 ? w[0] : w[1]) + ' as ' + w[2]; });
    if (!chip) {
      chip = document.createElement('div'); chip.className = 'lg-chip mem-chip'; chip.setAttribute('role', 'status');
      chip.appendChild(document.createElement('span'));
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Show more'; b.title = 'Load more of the scene — on this device it may run out of memory'; b.addEventListener('click', raise); chip.appendChild(b);
      const x = document.createElement('button'); x.type = 'button'; x.className = 'lg-x'; x.textContent = '×'; x.title = 'Hide this note'; x.addEventListener('click', () => { chip.style.display = 'none'; }); chip.appendChild(x);
      document.body.appendChild(chip);
    }
    chip.firstChild.textContent = 'Simplified for this device: ' + parts.join(', ') + '.';
  }

  // (dev: the render targets alive, largest first — what made the 'targets' line)
  function targetList() { const out = []; for (const r of targets) { const rt = r.deref(); if (rt && !rt.__disposed) out.push({ w: rt.width, h: rt.height, d: rt.depth || 1, cube: !!rt.isWebGLCubeRenderTarget, samples: rt.samples || 0, type: rt.texture && rt.texture.type, MB: +(targetBytes(rt) / 1e6).toFixed(1) }); } return out.sort((a, b) => b.MB - a.MB); }
  root.MemLedger = { register, report, budget, hook, refuse, over, raise, targetList, refused: () => Object.assign({}, refusedN), get epoch() { return epoch; },
    setBase(mb) { BASE_MB = mb; }, _walk: walk, _texBytes: texBytes, _targetBytes: targetBytes, _resetAdmission() { lastAt = -1e9; raised = 1; for (const k of Object.keys(refusedN)) delete refusedN[k]; if (chip) { chip.remove(); chip = null; } } };
  if (root.THREE) hook(root.THREE);
})(typeof window !== 'undefined' ? window : globalThis);
