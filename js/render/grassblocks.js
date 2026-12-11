/* ─── render/grassblocks.js — SUPER-CHUNKS: a block of B × B grass chunks at the same level drawn as one mesh per kind (tufts, cards, details). window.GrassBlocks
 *
 *   Why (2026-11-20, the beach cottage, target 120 fps on an RTX 5090): the chunk shrinks with the terrain scale (4.3 m at 0.4), so the mid
 *   ring held ~240 chunks in view, each 4 – 5 draws (blades, cards, the merged details, litter, thatch …) — ~1 000 of ~1 600 draws a frame.
 *   Here, after each live tick (render/grass.js), every block of Quality 'grass.block' (2; was 4) × 2 chunks whose built chunks are all at one level
 *   ≥ 'grass.blockLevel' (1), the same share and segments, none stale or waiting for the details worker, is drawn by ONE mesh per kind:
 *     tufts / cards — the chunks' tuft lists merged in order (a counting sort: tuft number ascending), the chunk's own constants (gfA its
 *       origin + seed, gfB its seed, top, height, width) per TUFT instead of per draw; the vertex shader is the same (render/grassfield.js
 *       gfTuft). Each frame the block draws the prefix its NEAREST chunk's curve reaches — the shader thins every tuft by its own distance
 *       (rank vs the curve: grassfield.js gfLod), so the farther chunks look as before and only spend a few more vertices;
 *     details — the instanced kinds (litter, thatch …: same shape + material + shadow) their instances end to end; the merged details stay
 *       each chunk's own unless light ('grass.blockMergedVerts': copying ~86 000 vertices a chunk cost ~0.5 s a block and twice the memory).
 *   Of the tufts a block keeps only 'grass.blockSpare' (2) × what its nearest chunk draws now (a mid chunk lists ~7 000, draws ~2 500); it is
 *   made again when the camera comes nearer than that. A block is an area's chunks at ONE level (an area over a ring's edge: one each side).
 *   The chunks stay built underneath, what the block took hidden; the block is dropped (those shown again) the moment one of them changes
 *   (rebuilt, thinned, stale, waiting for the details worker) and made again once they agree. At most 'grass.blockPerFrame' (2) a frame
 *   (1 moving, 'grass.blockMoving'), ~0.6 – 1.5 ms each. Quality 'grass.blocks' off = every chunk its own draws.
 *   (2026-11-23, the forest walk, RTX 5090 ultra, 1280 × 720, dev/walkbench.js-style rAF-free timing: a block draws ALL its chunks at its
 *    NEAREST chunk's reach — with 4 × 4 the near blocks drew ~1 M tufts, 64 M triangles of mostly collapsed vertices. 2 × 2: the forest
 *    28.5 → 19.8 ms (80 → 39 M triangles, draws 1 310 → 1 430), the beach view 29.2 → 25.6 ms; 3 × 3: the beach 28.0. No blocks: 32 ms
 *    (3 900 draws) — the default is 2.)
 *   update(THREE, lw, o) after the tick's LOD · release(lw) · stats()
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const ST = { built: 0, dropped: 0, ms: 0, frame: 0 };
  // (how many of an ascending list are below n: render/grassfield.js drawn)
  const GFd = (l, n) => { if (root.GrassField && root.GrassField.drawn) return root.GrassField.drawn(l, n); let lo = 0, hi = l.length; while (lo < hi) { const m = (lo + hi) >> 1; if (l[m] < n) lo = m + 1; else hi = m; } return lo; };

  // ── one block's meshes ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
  const union = (THREE, spheres) => { const b = new THREE.Box3(), s = new THREE.Sphere(); for (const x of spheres) if (x) b.expandByPoint(x.center.clone().addScalar(-x.radius)).expandByPoint(x.center.clone().addScalar(x.radius)); b.getBoundingSphere(s); return s; };
  // the chunks' tufts of one kind as one draw. ORDER (2026-11-23, the forest walk): by each tuft's RELATIVE rank — its number ÷ its own
  // chunk's reach when the block was made (W) — a k-way merge of the chunks' ascending lists. A prefix of the block then holds every chunk's
  // own first tufts in proportion: the draw stops at R* = the largest (reach now ÷ W) of its chunks (update below) instead of drawing every
  // chunk as far as the NEAREST one reaches (~1 M tufts, 64 M triangles of collapsed vertices with 4 × 4 blocks). Each chunk keeps only
  // spare × its own reach (caps[i]) — far chunks store a few. I = the tuft number (the shader's own thinning, unchanged); R = the key.
  function tufts(THREE, L, caps, W) {
    const o0 = L[0], u0 = o0.userData, base = u0.base, K = L.map((o, i) => GFd(o.userData.list, caps[i]));
    let N = 0; for (const k of K) N += k;
    const I = new Float32Array(Math.max(1, N)), R = new Float32Array(Math.max(1, N)), A = new Float32Array(Math.max(1, N) * 4), B = new Float32Array(Math.max(1, N) * 4);
    const head = K.map(() => 0);
    for (let p = 0; p < N; p++) {
      let bi = -1, br = Infinity;
      for (let i = 0; i < L.length; i++) { if (head[i] >= K[i]) continue; const r = L[i].userData.list[head[i]] / W[i]; if (r < br) { br = r; bi = i; } }
      const o = L[bi], j = head[bi]++, a = o.geometry.attributes.gfA.array, b = o.geometry.attributes.gfB.array;
      I[p] = o.userData.list[j]; R[p] = br;
      A[p * 4] = a[0]; A[p * 4 + 1] = a[1]; A[p * 4 + 2] = a[2]; A[p * 4 + 3] = a[3]; B[p * 4] = b[0]; B[p * 4 + 1] = b[1]; B[p * 4 + 2] = b[2]; B[p * 4 + 3] = b[3];
    }
    const g = new THREE.InstancedBufferGeometry(); g.index = base.index;
    for (const k of Object.keys(o0.geometry.attributes)) {
      const src = o0.geometry.attributes[k];
      if (base.attributes[k] === src) g.setAttribute(k, src);                                   // (the shared tuft: not copied)
      else if (k !== 'gfA' && k !== 'gfB' && k !== 'gfI') g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(src.array), src.itemSize, false, src.meshPerAttribute));
    }
    g.setAttribute('gfA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('gfB', new THREE.InstancedBufferAttribute(B, 4)); g.setAttribute('gfI', new THREE.InstancedBufferAttribute(I, 1));
    g.instanceCount = 0;
    g.boundingSphere = union(THREE, L.map((o) => o.geometry.boundingSphere));
    const bb = new THREE.Box3(); for (const o of L) if (o.geometry.boundingBox) bb.union(o.geometry.boundingBox); g.boundingBox = bb;
    const m = new THREE.Mesh(g, o0.material);
    m.castShadow = o0.castShadow; if (o0.customDepthMaterial) m.customDepthMaterial = o0.customDepthMaterial; m.receiveShadow = o0.receiveShadow;
    m.frustumCulled = true; m.matrixAutoUpdate = false; m.raycast = () => {};
    m.userData = Object.assign({}, u0, { list: I, rank: R, block: true });
    return m;
  }
  // the merged details end to end (one material)
  function merged(THREE, L) {
    let nv = 0, ni = 0; for (const o of L) { nv += o.geometry.attributes.position.count; ni += o.geometry.index.count; }
    const g = new THREE.BufferGeometry(), names = Object.keys(L[0].geometry.attributes);
    for (const k of names) { const sz = L[0].geometry.attributes[k].itemSize, arr = new Float32Array(nv * sz); let off = 0; for (const o of L) { const a = o.geometry.attributes[k]; arr.set(a.array, off); off += a.array.length; } g.setAttribute(k, new THREE.BufferAttribute(arr, sz)); }
    const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let oi = 0, ov = 0;
    for (const o of L) { const s = o.geometry.index.array; for (let i = 0; i < s.length; i++) I[oi + i] = s[i] + ov; oi += s.length; ov += o.geometry.attributes.position.count; }
    g.setIndex(new THREE.BufferAttribute(I, 1)); g.boundingSphere = union(THREE, L.map((o) => o.geometry.boundingSphere));
    const m = new THREE.Mesh(g, L[0].material); m.castShadow = L[0].castShadow; m.receiveShadow = L[0].receiveShadow; m.matrixAutoUpdate = false;
    m.userData = Object.assign({}, L[0].userData, { block: true, merged: true });
    return m;
  }
  // one instanced kind: the instances end to end
  function instanced(THREE, L) {
    let n = 0; for (const o of L) n += o.count;
    const m = new THREE.InstancedMesh(L[0].geometry, L[0].material, Math.max(1, n)), M = m.instanceMatrix.array, C = L.some((o) => o.instanceColor) ? new Float32Array(Math.max(1, n) * 3) : null;
    let k = 0; for (const o of L) { M.set(o.instanceMatrix.array.subarray(0, o.count * 16), k * 16); if (C && o.instanceColor) C.set(o.instanceColor.array.subarray(0, o.count * 3), k * 3); k += o.count; }
    if (C) m.instanceColor = new THREE.InstancedBufferAttribute(C, 3);
    m.count = n; m.boundingSphere = union(THREE, L.map((o) => o.boundingSphere || null)); m.castShadow = L[0].castShadow; m.receiveShadow = L[0].receiveShadow; m.matrixAutoUpdate = false;
    m.userData = Object.assign({}, L[0].userData, { block: true });
    return m;
  }
  const fits = (u, cover) => !u.chs || u.chs.every((ch, i) => u.caps[i] >= u.full || reachOf(u, (ch && ch.t) || 0.0625, cover) <= u.caps[i]);
  // the reach (tufts drawn) at the curve value t — render/grass.js tick's smooth LOD, the same formula
  const reachOf = (u, t, cover) => { const f0 = u.full0 || u.full; return Math.min(u.full, u.card ? Math.ceil(f0 * t / cover) + 1 : Math.ceil(f0 * t) + 1); };
  // the block's group from its chunks (null: something there it cannot merge — the chunks stay as they are). It TAKES their tufts, cards and
  // instanced details (litter, thatch …: hidden in the chunks while it stands); the merged details stay the chunks' own (heavy: ~86 000
  // vertices a chunk on the cottage — copied, a block cost ~0.5 s and its memory twice) unless they are light ('grass.blockMergedVerts').
  // Of the tufts it keeps only those it can draw soon: 'grass.blockSpare' (2) × what the nearest chunk reaches now (a block is made again
  // when the camera comes so near that it would need more) — a mid chunk lists ~7 000 and draws ~2 500.
  function build(THREE, lw, members, t, cover, mode) {
    const T = new Map(), D = new Map(), taken = [], owner = new Map();       // (owner: a taken mesh → its chunk)
    let mv = 0; for (const ch of members) for (const o of ch.mesh.children) if (o.userData && o.userData.merged) mv += o.geometry.attributes.position.count;
    const mergeToo = mv <= Q('grass.blockMergedVerts', 60000), spare = Math.max(1.2, Q('grass.blockSpare', 2));
    for (const ch of members) for (const o of ch.mesh.children) {
      const u = o.userData || {};
      let key, map;
      if (u.gpu) { if (mode === 'details') continue; if (!u.list || !u.base || !o.geometry.attributes.gfA) return null; key = (u.card ? 'c' : 'b') + '|' + o.material.uuid + '|' + u.base.uuid + '|' + u.full + '|' + (u.full0 || 0); map = T; }
      else if (mode === 'tufts') continue;
      else if (u.merged && o.geometry.index) { if (!mergeToo) continue; key = 'm|' + o.material.uuid + '|' + Object.keys(o.geometry.attributes).sort().join(','); map = D; }
      else if (o.isInstancedMesh) { key = 'i|' + o.geometry.uuid + '|' + o.material.uuid + '|' + (o.castShadow ? 1 : 0) + (u.bed ? '|bed' : ''); map = D; }   // (the sea floor's apart: the refraction draws it)
      else continue;                                                     // (anything else stays the chunk's own)
      let L = map.get(key); if (!L) map.set(key, (L = [])); L.push(o); taken.push(o); owner.set(o, ch);
    }
    if (!T.size && !D.size) return null;
    const g = new THREE.Group(); g.matrixAutoUpdate = false; g.userData = { grass: true, block: true, id: lw.e.id };
    for (const L of T.values()) {
      const u = L[0].userData, chs = L.map((o) => owner.get(o)), W = chs.map((ch) => Math.max(1, reachOf(u, (ch && ch.t) || t, cover)));
      const caps = W.map((w) => Math.min(u.full, Math.ceil(w * spare) + 64)), m = tufts(THREE, L, caps, W);
      m.userData.cap = Math.max(...caps); m.userData.caps = caps; m.userData.W = W; m.userData.chs = chs; g.add(m);
    }
    for (const [k, L] of D) g.add(k[0] === 'm' ? merged(THREE, L) : instanced(THREE, L));
    return { g, taken };
  }
  function drop(b, show) {
    if (!b) return;
    if (b.g.parent) b.g.parent.remove(b.g);
    b.g.traverse((o) => {
      if (o.userData && o.userData.gpu) { const base = o.userData.base, g = o.geometry; for (const k of Object.keys(g.attributes)) if (base && base.attributes[k] === g.attributes[k]) g.deleteAttribute(k); g.index = null; g.dispose(); }
      else if (o.isInstancedMesh) o.dispose();
      else if (o.isMesh) o.geometry.dispose();
    });
    if (show) for (const o of b.taken) o.visible = true;                  // (a chunk rebuilt: its old meshes are gone anyway)
    ST.dropped++;
  }

  // ── after each live tick ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // o = { dbg (the false-colour view: no blocks), smooth (the smooth LOD — needed), cover, moving, frame }
  // TWO BLOCK SIZES (2026-11-23, round 3): the tufts in 'grass.block' (2) × 2 — their draw is a reach that changes with distance (a big
  // block overreaches) — and the DETAILS (herbs, ferns, litter … ~40 kinds: instances end to end, no reach) in 'grass.detailBlock' (4) × 4:
  // the forest's ~1 500 detail draws were most of three.js's ~15 ms a frame (the view CPU-bound)
  function update(THREE, lw, o) {
    const DB = Math.max(1, Math.round(Q('grass.detailBlock', 4))), TB = Math.max(1, Math.round(Q('grass.block', 2)));
    if (DB === TB || Q('grass.blocks', true) === false) { if (lw.dblocks) { for (const b of lw.dblocks.values()) drop(b, true); lw.dblocks.clear(); } return update1(THREE, lw, o, null, 'blocks', TB); }
    update1(THREE, lw, o, 'tufts', 'blocks', TB);
    update1(THREE, lw, o, 'details', 'dblocks', DB);
  }
  function update1(THREE, lw, o, mode, store, BSz) {
    // (every level since 2026-11-20 — the details are instanced now, not merged a chunk: the near chunks' kinds need a block as much)
    const BS = BSz, L0 = Math.max(0, Q('grass.blockLevel', 0));
    let BL = lw[store]; if (!BL) BL = lw[store] = new Map();
    if (o.dbg || !o.smooth || BS < 2 || Q('grass.blocks', true) === false) { for (const b of BL.values()) drop(b, true); BL.clear(); return; }
    ST.frame++;
    // (nothing built, dropped or made stale since the last look — o.epoch, render/grass.js — and nothing left to build: only the draw counts below;
    //  the grouping walked all the chunks every frame, ~0.6 ms with 1 160 of them, 2026-11-20)
    const ek = store + 'Epoch', mk = store + 'More';
    const same = o.epoch != null && lw[ek] === o.epoch && !lw[mk];
    lw[ek] = o.epoch; lw[mk] = false;
    if (!same) {
    // the chunks by block
    const by = new Map();
    // (a block is an area's chunks at ONE level, share and segments: an area across a ring's edge makes a block on each side)
    for (const ch of lw.chunks.values()) { if (!ch.mesh || ch.level < L0) continue; const k = Math.floor(ch.ix / BS) + ',' + Math.floor(ch.iy / BS) + ':' + ch.level + ':' + ch.frac + ':' + ch.segs; let l = by.get(k); if (!l) by.set(k, (l = [])); l.push(ch); }
    // a block's curve value: its NEAREST chunk's (the largest t; those in view this frame first)
    const tOf = (l) => { let t = 0; for (const ch of l) if (ch.tF === o.frame) t = Math.max(t, ch.t || 0); if (!t) for (const ch of l) t = Math.max(t, ch.t || 0); return t || 0.0625; };
    let built = 0; const cap = Math.max(1, Q(o.moving ? 'grass.blockMoving' : 'grass.blockPerFrame', o.moving ? 1 : 2)), msCap = Q('grass.blockMs', 4), t0f = performance.now();
    for (const k of new Set([...by.keys(), ...BL.keys()])) {
      const l = by.get(k) || [], b = BL.get(k);
      const lv = l.length ? l[0].level : -1;
      const ok = l.length >= 2 && lv >= L0 && l.every((ch) => !ch.stale && !ch.job);
      const sig = ok ? l.map((ch) => ch.mesh.uuid).join(',') : '', t = ok ? tOf(l) : 0;
      // the same chunks, and it holds the tufts it must draw: kept (its taken meshes kept hidden — GRASS.debug shows every chunk)
      if (b && b.sig === sig && b.g.children.every((m) => !m.userData.gpu || fits(m.userData, o.cover))) { for (const x of b.taken) x.visible = false; b.t = t; continue; }
      if (b) { drop(b, true); BL.delete(k); }
      if (ok && (built >= cap || (built && performance.now() - t0f > msCap))) { lw[mk] = true; continue; }   // (more next frame)
      if (!ok) continue;
      const t1 = performance.now(), r = build(THREE, lw, l, t, o.cover, mode);
      if (!r) continue;
      for (const x of r.taken) x.visible = false;
      lw.group.add(r.g); BL.set(k, { sig, g: r.g, taken: r.taken, members: l, t }); built++; ST.built++; ST.ms += performance.now() - t1;
    }
    }
    // the draw: the prefix the NEAREST chunk's curve reaches (the shader thins the rest by their own distance)
    const D = root.GrassField && root.GrassField.drawn;
    for (const b of BL.values()) {
      // (its nearest chunk's curve, this frame — and a block that now needs more tufts than it keeps is made again next frame)
      let t = 0; for (const ch of b.members) if (ch.tF === o.frame) t = Math.max(t, ch.t || 0); if (!t) for (const ch of b.members) t = Math.max(t, ch.t || 0); b.t = t || b.t || 0.0625;
      for (const m of b.g.children) if (m.userData.gpu) {
        const u = m.userData;
        if (u.rank && u.chs) {                                          // (relative order: each chunk up to its own reach)
          let Rs = 0; for (let i = 0; i < u.chs.length; i++) { const ch = u.chs[i], need = reachOf(u, (ch && ch.t) || b.t, o.cover); if (need > u.caps[i] && u.caps[i] < u.full) lw[mk] = true; Rs = Math.max(Rs, need / u.W[i]); }
          m.geometry.instanceCount = GFd(u.rank, Rs + 1e-6);
          continue;
        }
        const need = reachOf(u, b.t, o.cover);
        if (need > u.cap && u.cap < u.full) lw[mk] = true;
        m.geometry.instanceCount = D ? D(u.list, Math.min(u.cap, need)) : u.list.length;
      }
    }
  }
  function release(lw) { if (!lw) return; for (const k of ['blocks', 'dblocks']) if (lw[k]) { for (const b of lw[k].values()) drop(b, false); lw[k].clear(); } }
  const stats = (lw) => ({ blocks: lw && lw.blocks ? lw.blocks.size : 0, built: ST.built, dropped: ST.dropped, msEach: ST.built ? +(ST.ms / ST.built).toFixed(2) : 0 });

  root.GrassBlocks = { update, release, stats, build, _drop: drop };
})(typeof window !== 'undefined' ? window : globalThis);
