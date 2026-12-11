/* ─── render/grassringlive.js — the live view's grass TUFTS drawn by rings (render/grassrings.js) instead of chunks: our tufts, our material, nothing built. window.GrassRingLive
 *
 *   Why (owner 2026-11-27, "keep our look, take the gains" — docs/SANDBOX-CONTRACT.md): the chunks of render/grass.js are state — built,
 *   levelled, thinned, merged into blocks, rebuilt — ~1.4 ms CPU a frame, ~200 tuft draws, seconds of building after a jump, a view that
 *   fills in after a walk stops. Here a lawn's tufts are a pure function of the camera: per lawn, per kind (blades · cards), one instanced
 *   draw per ring of world CELLS round the eye ('grass.ringCell' m), cut to the view and the lawn (render/grassrings.js plan), each cell
 *   the tuft numbers 0 … per − 1 of its own seed. Quality 'grass.rings' (ON by default since 2026-11-27; false = chunks), the live FAST view only (SSGI / the tracers
 *   keep the chunks); the chunks stay for the greenery details (built without tufts — render/grass.js 'bare').
 *   THE LOOK IS OURS: the tufts are render/grassfield.js gfTuft with GF_CELLS defined — only WHICH tuft an instance is changes (a cell +
 *   a rank); the material and the shadow pass are render/grass.js's own, copied per ring (their raw hooks: userData.gfRaw) with the ring's
 *   uniforms. The chunks' LOD is kept: the shader's own rank curve (gfLod*) AND the chunks' count cap ((kn / d)², ≥ 1/16) with the canopy's
 *   thinning (shadeK) — per tuft in the shader (grCap, grCn*), per ring here as the instance count's upper bound. Levels as the chunks
 *   have them: blades to the mid ring (+ cards from the near ring) — cards only past mid; segments by the near / curve rings — each
 *   kind's start and end a ROUND fade by the tuft's own distance (grBand), never a ring's square.
 *   tuft density: the level-0 count of a chunk (60 000 at most — its cap kept) ÷ its area × a cell's.
 *   API update(THREE, camera, list, ctx) → { draws, tufts } · hide(list) · stats() — called by render/grass.js tick.
 */
(function (root) {
  'use strict';
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const ST = new WeakMap();                       // lawn record → { group, slots, sig, base, depth }
  const MAXR = 16;
  let CAP = null, last = { lawns: 0, draws: 0, tufts: 0, rings: 0 };

  // the uniforms every ring material shares: the cap + the canopy's map (render/canopyshade.js's own value objects)
  function capU(THREE) {
    if (CAP) return CAP;
    const C = root.CanopyShade && root.CanopyShade.uniforms ? root.CanopyShade.uniforms(THREE) : null;
    CAP = { grCap: { value: new THREE.Vector4(1, 0, 0.7, 1) }, grCnMap: C ? C.cnMap : { value: null }, grCnBox: C ? C.cnBox : { value: new THREE.Vector4(0, 0, 1, 0) },
      grCnZ: C ? C.cnZ : { value: new THREE.Vector3(0, 1, 8) }, grCnK: C ? C.cnK : { value: 0.7 }, grCnOn: C ? C.cnOn : { value: 0 } };
    return CAP;
  }
  // a ring copy of a grass material (or its shadow material): its raw hook, GF_CELLS, the ring's uniforms — one program for every ring
  function ringMat(THREE, base, U, depth) {
    const raw = base && base.userData && base.userData.gfRaw; if (!raw) return null;
    const m = depth ? new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide }) : base.clone();
    const extra = Object.assign({}, U, capU(THREE));
    m.onBeforeCompile = function (sh, r) { raw.call(base, sh, r); sh.vertexShader = '#define GF_CELLS\n' + sh.vertexShader; Object.assign(sh.uniforms, extra); };
    const k0 = base.customProgramCacheKey;
    m.customProgramCacheKey = function () { return (k0 ? k0.call(base) : '') + '-ring'; };
    m.userData.ringOf = true;
    return m;
  }

  // the ground's height range of a lawn (m): its top + the terrain's relief (render/grassfield.js m.ph, mm) + its bumps
  const RELIEF = new WeakMap();
  function slabOf(lw) {
    const top = (lw.top || 0) * 0.001, ph = lw.gf && lw.gf.ph;
    let lo = 0, hi = 0;
    if (ph && ph.length) { let r = RELIEF.get(ph); if (!r) { let a = Infinity, b = -Infinity; for (let i = 0; i < ph.length; i++) { const v = ph[i]; if (v < a) a = v; if (v > b) b = v; } r = [a, b]; RELIEF.set(ph, r); } lo = r[0]; hi = r[1]; }
    return [top + lo * 0.001, top + (hi + (+lw.bumps || 0)) * 0.001];
  }
  function boundsOf(lw) {
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of lw.e.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    return [x0 * 0.001, -y1 * 0.001, x1 * 0.001, -y0 * 0.001];          // (three's world: x, z = −y)
  }

  // ── the lawn's draws: per kind, MAXR ring slots, each its own geometry per segment count and its own uniforms ──
  function stateOf(THREE, lw, info) {
    let S = ST.get(lw);
    const sig = [info.N, info.hMm, info.wide, info.wk, info.cell, info.material && info.material.uuid, info.depth && info.depth.uuid].join('|');
    if (S && S.sig === sig) return S;
    if (S) drop(S);
    const group = new THREE.Group(); group.name = 'grass rings'; group.matrixAutoUpdate = false; group.userData = { ringGrass: true };
    S = { group, sig, slots: { blade: [], card: [] }, lw };
    for (const kind of ['blade', 'card']) for (let k = 0; k < MAXR; k++) {
      const U = { grRect: { value: new Int32Array(16) }, grPre: { value: new Int32Array(4) }, grRing: { value: new Int32Array(4) }, grFull: { value: info.N },
        grCellMm: { value: info.cell * 1000 }, grLawnSeed: { value: (lw.seed | 0) }, grBand: { value: new THREE.Vector4(0, 0, 1e6, 0) }, grLevel: { value: new THREE.Vector4(1e6, 1e6 + 1, 1e6, 1e6 + 1) } };
      const mat = ringMat(THREE, info.material, U, false);
      const mesh = new THREE.Mesh(new THREE.InstancedBufferGeometry(), mat);
      mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.visible = false; mesh.receiveShadow = true; mesh.raycast = () => {};
      if (kind === 'blade' && info.depth) { const dm = ringMat(THREE, info.depth, U, true); if (dm) { mesh.customDepthMaterial = dm; mesh.castShadow = true; } }
      mesh.userData = { grass: true, ringGrass: true, packed: true, kind: 'tuft', card: kind === 'card', id: lw.e.id, turf: lw.turf, ringU: U };
      group.add(mesh); S.slots[kind].push({ mesh, U, geos: {} });
    }
    lw.group.add(group);
    ST.set(lw, S);
    return S;
  }
  function geoOf(THREE, S, slot, kind, segs, info) {
    if (slot.geos[segs]) return slot.geos[segs];
    const base = kind === 'card' ? root.GrassCards.geometry(THREE) : root.GRASS._tuftGeo(THREE, 0, segs, info.wk), g = new THREE.InstancedBufferGeometry();
    g.index = base.index; for (const k of Object.keys(base.attributes)) g.setAttribute(k, base.attributes[k]);
    root.GrassField.attrs(THREE, g, S.lw, { ix: 0, iy: 0 }, kind === 'card' ? -Q('grass.cardWide', 1) : info.wide, info.hMm, null, info.N);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9); g.instanceCount = 0;
    g.userData = { ringBase: base };
    return (slot.geos[segs] = g);
  }
  function drop(S) {
    if (S.group.parent) S.group.parent.remove(S.group);
    for (const kind of ['blade', 'card']) for (const sl of S.slots[kind]) {
      for (const g of Object.values(sl.geos)) { for (const k of Object.keys(g.attributes)) if (g.userData.ringBase && g.userData.ringBase.attributes[k] === g.attributes[k]) g.deleteAttribute(k); g.index = null; g.dispose(); }
      if (sl.mesh.material) sl.mesh.material.dispose(); if (sl.mesh.customDepthMaterial) sl.mesh.customDepthMaterial.dispose();
    }
  }

  // ── the plan: render/grassrings.js with the chunks' LOD (render/grassfield.js gfTuft's curve + render/grass.js tick's count cap) ──
  // ctx: { ppr, near, mid, far, cNear, cMid (m, the lens's, not the lawn's), kn (m: half the budget-squeezed near), hK(lw), info(lw) }
  function plansOf(THREE, lw, info, view, ctx) {
    // (ctx.U: the LIVE view's LOD uniforms — the tracer's CPU twin plans with the very values the live shader thins by)
    const GR = root.GrassRings, U = ctx.U || root.GrassField.uniforms(THREE), L = U.gfLod.value, L3 = U.gfLod3.value, L4 = U.gfLod4.value;
    const hK = ctx.hK(lw), hMm = info.hMm, slop = 0.7 * lw.C / 1000, kn = ctx.kn;
    const near = ctx.near * hK, mid = ctx.mid * hK, far = ctx.far * hK, cNear = ctx.cNear * hK, cMid = ctx.cMid * hK;
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const lod = (d) => {                                                    // { tgt, cmix } as gfTuft computes them
      d = Math.max(d, 0.05);
      const k2 = L.x * 0.5; let tgt = d <= k2 ? 1 : Math.max(L3.z, Math.pow(k2 / d, L3.w)), cmix = L.z > 0.5 ? 1 : ss(L.x * L3.x, L.x * L3.y, d);
      if (L4.w > 0.5) { const px = hMm * 0.001 / d * L4.x; tgt = Math.max(L3.z, Math.min(1, px / L4.y)); cmix = L.z > 0.5 ? 1 : 1 - ss(L4.z * 0.4, L4.z, px); }
      return { tgt, cmix };
    };
    const cap = (d) => { const dc = Math.max(0, d - slop); return dc <= kn ? 1 : Math.max(0.0625, (kn * kn) / (dc * dc)); };
    const on = L.w > 0.5, cover = Math.max(1e-3, L.y);
    const cards = !!root.GrassCards && Q('grass.cards', true) !== false && !ctx.noCards, only = cards && !!Q('grass.cardsOnly', false);
    const P0 = { tile: info.cell, fixedN: info.N, height: hMm * 0.001, clumpMax: 1.95, ground: (lw.top || 0) * 0.001, slab: slabOf(lw), bounds: boundsOf(lw), maxRings: MAXR, ratio: Math.SQRT2 };
    // (a chunk's level by the distance of its near edge: blades to mid (to far without cards), cards from near (everywhere: Billboards))
    const segsAt = (d) => { const dc = Math.max(0, d - slop); return dc <= near ? (dc <= cNear ? 3 : dc <= cMid ? 2 : 1) : 1; };
    // BANDS, ROUND (owner 2026-11-27: "rotate the camera — a square limit between the tufts and the cards"): where the chunks changed level
    // (blades end at mid, cards begin at near and end at far — each an 8 m chunk's staircase, then a ring's square) each kind now thins in
    // and out by the tuft's own distance (render/grassfield.js grBand): blades fade out over 30 % round mid, cards in over 30 % round near
    // and out over the last 20 % to far — the same levels, no edge to see from any heading
    const ss2 = (a, b, x) => (b <= a ? (x >= a ? 1 : 0) : ss(a, b, x));
    const bE = ctx.bladeEnd > 0 ? Math.min(ctx.bladeEnd, far + slop) : (cards ? mid : far) + slop, bF = (ctx.bladeEnd > 0 && ctx.bladeFade > 0 ? ctx.bladeFade : 0.3) * bE, cS = only ? 0 : near + slop, cF = 0.3 * cS, cE = far + slop, cEF = 0.2 * cE;
    const band = { blade: [0, 0, bE + bF / 2, bF], card: [Math.max(0, cS - cF / 2), cF, cE, cEF] };
    const inB = (B, d) => ss2(B[0], B[0] + B[1], d) * (1 - ss2(B[2] - B[3], B[2], d));
    // THE LEVELS' SHARE (a level-1 chunk lists ¼ of the tuft numbers, level 2 1/16 — blades AND cards; without it the rings drew 40 % cards
    // where the chunks drew ≤ 25 %): 1 → ¼ eased over 30 % round near + slop, → 1/16 round mid + slop — by distance, round, no step
    const nL = near + slop, mL = mid + slop, level = [nL * 0.85, nL * 1.15, mL * 0.85, mL * 1.15];
    const lvCap = (d) => Math.pow(0.25, ss(level[0], level[1], d) + ss(level[2], level[3], d));
    const blades = only ? null : GR.plan(GR.params(Object.assign({}, P0, { reach: band.blade[2], segsAt,
      keep: (d) => Math.min(cap(d), lvCap(d), on ? (({ tgt, cmix }) => tgt * (1 - 0.6 * cmix))(lod(d)) : 1) * inB(band.blade, d) })), view);
    const cardP = !cards ? null : GR.plan(GR.params(Object.assign({}, P0, { reach: band.card[2], segsAt: () => 1,
      keep: (d) => { const { tgt, cmix } = lod(d); return (on ? Math.min(cap(d) / cover, tgt * cmix / cover, lvCap(d)) : 0) * inB(band.card, d); } })), view);
    return { blades, cards: cardP, slop, kn, band, level };
  }

  function update(THREE, camera, list, ctx) {
    let draws = 0, tufts = 0, rings = 0, lawns = 0;
    const view = root.GrassRings.viewOf(camera, ctx.vpH);
    const C = capU(THREE);
    C.grCap.value.set(ctx.kn, 0, Q('grass.shadeThin', 0.7), 1 + Math.max(0, Math.min(0.9, +ctx.tuftFade || 0)));   // (w: on + the share of tufts that fade by growing - gfFd)
    for (const lw of list) {
      const info = ctx.info(lw);
      if (!info || !info.N || !lw.e || !Array.isArray(lw.e.pts)) { hideOne(lw); continue; }
      const S = stateOf(THREE, lw, info); S.group.visible = true; lawns++;
      const P = plansOf(THREE, lw, info, view, ctx);
      C.grCap.value.y = P.slop;                                             // (one slop for all lawns: the chunk size is the tier's, scaled alike)
      for (const kind of ['blade', 'card']) {
        const pl = kind === 'blade' ? P.blades : P.cards, slots = S.slots[kind];
        for (let k = 0; k < slots.length; k++) {
          const sl = slots[k], ring = pl && pl.rings[k];
          if (!ring) { sl.mesh.visible = false; continue; }
          const rc = sl.U.grRect.value, pre = sl.U.grPre.value; rc.fill(0); let acc = 0;
          for (let i = 0; i < 4; i++) { const q = ring.rects[i]; if (q) { rc.set(q, i * 4); acc += q[2] * q[3]; } pre[i] = q ? acc : 1 << 30; }
          sl.U.grRing.value.set([ring.per, ring.segs, pl.eyeTile[0], pl.eyeTile[1]]); sl.U.grBand.value.fromArray(P.band[kind]); sl.U.grLevel.value.fromArray(P.level);
          const g = geoOf(THREE, S, sl, kind, kind === 'card' ? 1 : ring.segs, info);
          sl.mesh.geometry = g; g.instanceCount = ring.instances; sl.mesh.visible = true;
          draws++; tufts += ring.instances; rings++;
        }
      }
    }
    last = { lawns, draws, tufts, rings };
    return last;
  }
  function hideOne(lw) { const S = ST.get(lw); if (S) S.group.visible = false; }
  function hide(list) { for (const lw of list || []) hideOne(lw); }
  function release(lw) { const S = ST.get(lw); if (S) { drop(S); ST.delete(lw); } const C = CPU.get(lw); if (C) { dropCpu(C); CPU.delete(lw); } }

  // ── THE SAME TUFTS ELSEWHERE (owner 2026-11-28: "tracer and SSGI match") ──────────────────────────────────────────────────────
  // A ring cell's seed — render/grassfield.js GF_CELLS: gfHash((ix + 2²⁰)·73856093 ^ (iy + 2²⁰)·19349663 ^ seed·0x27d4eb2d ^ 0x5bd1e995)
  const OFF = 1048576;
  const ringSeed = (ix, iy, seed) => root.GrassField.hash(((Math.imul(ix + OFF, 73856093) ^ Math.imul(iy + OFF, 19349663) ^ Math.imul(seed | 0, 0x27d4eb2d) ^ 0x5bd1e995) >>> 0));
  // THE OVERLAY'S MASK (render/grassoverlay.js: where the live frame's blades show in front of SSGI / the tracer): its tuft shader with
  // GF_CELLS and this ring's own uniforms — the mask and the live picture place the very same tufts
  const MASK = new WeakMap();
  function maskOf(THREE, mesh, base) {
    const U = mesh.userData && mesh.userData.ringU; if (!U || !base) return base;
    let m = MASK.get(mesh); if (m && m.userData.of === base) return m;
    if (m) m.dispose();
    m = new THREE.ShaderMaterial({ vertexShader: '#define GF_CELLS\n' + base.vertexShader, fragmentShader: base.fragmentShader, uniforms: Object.assign({}, base.uniforms, U, capU(THREE)),
      vertexColors: true, side: THREE.DoubleSide });
    m.toneMapped = false; m.userData.of = base; MASK.set(mesh, m);
    return m;
  }
  // THE TRACER'S BLADES (render/grasstrace.js, 'grass.path' 'geometry': the Dense finals): the ring tufts built on the CPU — the same
  // cells, seeds and ranks as the live shader (render/grassfield.js tuft(), the JS twin of gfTuft, on a cell-sized origin), kept by the
  // same rules: the live LOD's rank curve (the LIVE view's uniforms, ctx.U), the chunks' cap with the canopy's thinning (CanopyShade.skyAt),
  // the level share, the blades' round band — as InstancedMeshes in the lawn's group, where the tracer collects every tuft.
  // (Not in the twin: the shader's ages and lying blades — the tracer's tufts never had them; its hollow cull IS in it: keeps)
  const CPU = new WeakMap();
  function dropCpu(C) { if (C.group.parent) C.group.parent.remove(C.group); for (const o of C.group.children) if (o.isInstancedMesh) o.dispose(); }
  // one tuft's keep test, as the GF_CELLS shader decides it (exported for the tests): rank 0…1, gd m from the eye, sky 0…1 the canopy,
  // tf the tuft (render/grassfield.js tuft(): its hollow draw rK and clump — gfTuft's "a hollow keeps fewer tufts")
  function keeps(R, rk, gd, sky, tf) {
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const L = R.L, L3 = R.L3, L4 = R.L4;
    if (tf && tf.useClump && tf.clumpK < 1 && tf.rK > (R.lod2z == null ? 0.55 : R.lod2z) + (1 - (R.lod2z == null ? 0.55 : R.lod2z)) * Math.max(0, Math.min(1, (tf.clumpK - 0.35) / 0.65))) return false;
    if (L.w > 0.5) {
      const k2 = L.x * 0.5; let tgt = gd <= k2 ? 1 : Math.max(L3.z, Math.pow(k2 / gd, L3.w)), cmix = L.z > 0.5 ? 1 : ss(L.x * L3.x, L.x * L3.y, gd);
      if (L4.w > 0.5) { const px = R.hMm * 0.001 / gd * L4.x; tgt = Math.max(L3.z, Math.min(1, px / L4.y)); cmix = L.z > 0.5 ? 1 : 1 - ss(L4.z * 0.4, L4.z, px); }
      if (rk >= tgt * (1 - 0.6 * cmix)) return false;
    }
    const dc = Math.max(0, gd - R.slop), B = R.band, LV = R.level;
    let capT = dc <= R.kn ? 1 : Math.max(0.0625, (R.kn * R.kn) / (dc * dc));
    capT *= 1 - R.kThin + R.kThin * Math.pow(sky, 0.7);
    capT *= (B[1] > 0 ? ss(B[0], B[0] + B[1], gd) : (gd >= B[0] ? 1 : 0)) * (1 - (B[3] > 0 ? ss(B[2] - B[3], B[2], gd) : (gd > B[2] ? 1 : 0)));
    if (rk >= capT) return false;
    return rk < Math.pow(0.25, ss(LV[0], LV[1], gd) + ss(LV[2], LV[3], gd));
  }
  // the widening of a tuft kept at gd m (render/grassfield.js gfTuft comp, the JS twin): kept^-0.6 by the curve, the cap and the levels
  function widenOf(R, gd) {
    const wx = R.widen == null ? 4 : R.widen; if (!(wx > 1)) return 1;                 // (the rule before never widened the tracer's tufts)
    const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, L = R.L, L3 = R.L3, L4 = R.L4, LV = R.level;
    let kp = 1;
    if (L.w > 0.5) { const k2 = L.x * 0.5; let tgt = gd <= k2 ? 1 : Math.max(L3.z, Math.pow(k2 / gd, L3.w)), cmix = L.z > 0.5 ? 1 : ss(L.x * L3.x, L.x * L3.y, gd);
      if (L4.w > 0.5) { const px = R.hMm * 0.001 / gd * L4.x; tgt = Math.max(L3.z, Math.min(1, px / L4.y)); cmix = L.z > 0.5 ? 1 : 1 - ss(L4.z * 0.4, L4.z, px); }
      kp = tgt * (1 - 0.6 * cmix); }
    const dc = Math.max(0, gd - R.slop); kp = Math.min(kp, dc <= R.kn ? 1 : Math.max(0.0625, (R.kn * R.kn) / (dc * dc)), Math.pow(0.25, ss(LV[0], LV[1], gd) + ss(LV[2], LV[3], gd)));
    return Math.max(1, Math.min(wx, Math.pow(Math.max(kp, 0.02), -0.6)));
  }
  function cpu(THREE, camera, list, ctx) {
    const GF = root.GrassField, U = ctx.U, CS = root.CanopyShade;
    const view = root.GrassRings.viewOf(camera, ctx.vpH), eye = camera.position, kv = root.Quality ? root.Quality.get('grass.shadeThin') : null, kThin = kv == null ? 0.7 : +kv;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler(), sc = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color(), t = {};
    let total = 0;
    for (const lw of list) {
      const old = CPU.get(lw); if (old) { dropCpu(old); CPU.delete(lw); }
      const info = ctx.info(lw); if (!info || !info.N || !lw.e || !Array.isArray(lw.e.pts) || !lw.gf) continue;
      const P = plansOf(THREE, lw, info, view, ctx), pl = P.blades; if (!pl || !pl.rings.length) continue;
      const lwC = Object.create(lw); lwC.C = info.cell * 1000;                     // (tuft() places in a chunk of lw.C: a ring cell's)
      const top = lw.top || 0, N = info.N, hMm = info.hMm, wide = info.wide;
      const R = { L: U.gfLod.value, L3: U.gfLod3.value, L4: U.gfLod4.value, lod2z: U.gfLod2 ? U.gfLod2.value.z : 0.55, hMm, slop: P.slop, kn: P.kn, band: P.band.blade, level: P.level, kThin, widen: U.gfLod2 && U.gfLod2.value.x > 0 ? U.gfLod2.value.x : 0 };
      const bySegs = new Map(), group = new THREE.Group(); group.name = 'grass rings (tracer)'; group.userData = { ringGrass: true };
      for (const ring of pl.rings) {
        let acc = bySegs.get(ring.segs); if (!acc) { acc = { M: [], C: [] }; bySegs.set(ring.segs, acc); }
        for (const [rx, rz, rw, rh] of ring.rects) for (let cz = rz; cz < rz + rh; cz++) for (let cx = rx; cx < rx + rw; cx++) {
          const ix = pl.eyeTile[0] + cx, iy = -(pl.eyeTile[1] + cz) - 1, seed = ringSeed(ix, iy, lw.seed | 0), ch = { ix, iy };
          for (let rank = 0; rank < ring.per; rank++) {
            if (!GF.tuft(lwC, seed, ch, rank, t)) continue;
            const wx = t.x * 0.001, wz = -t.y * 0.001, gd = Math.max(0.05, Math.hypot(wx - eye.x, top * 0.001 - eye.y, wz - eye.z));
            if (!keeps(R, rank / Math.max(1, N), gd, CS && CS.skyAt ? CS.skyAt(t.x, t.y, top) : 1, t)) continue;
            // the tuft, as render/grass.js cpuChunk makes it
            eul.set(t.lean * Math.cos(lw.a), t.turn, -t.lean * Math.sin(lw.a), 'YXZ'); q.setFromEuler(eul);
            const h = hMm * t.hk * t.hmul * 0.001, wk = widenOf(R, gd); sc.set(h * wide * wk, h * (1 + (Math.min(wk, 2.2) - 1) * 0.2), h * wide * wk); p.set(wx, (top + t.bump) * 0.001, wz);
            m4.compose(p, q, sc); for (let k = 0; k < 16; k++) acc.M.push(m4.elements[k]);
            col.copy(lw.stripes && t.odd ? lw.c2 : lw.c1).lerp(lw.straw, t.dry * 0.85).multiplyScalar(0.8 + 0.4 * t.r4);
            if (t.hue > 0) col.lerp(lw.yellow, t.hue * 0.45); else if (t.hue < 0) col.multiplyScalar(1 + t.hue * 0.35);
            if (t.tint) { col.r *= t.tint[0]; col.g *= t.tint[1]; col.b *= t.tint[2]; }
            acc.C.push(col.r, col.g, col.b);
          }
        }
      }
      const mat = root.GRASS.material(THREE), wk = info.wk;
      for (const [segs, acc] of bySegs) {
        const n = acc.C.length / 3; if (!n) continue;
        const im = new THREE.InstancedMesh(root.GRASS._tuftGeo(THREE, 0, segs, wk), mat, n);
        im.instanceMatrix.array.set(acc.M); im.instanceMatrix.needsUpdate = true;
        im.instanceColor = new THREE.InstancedBufferAttribute(Float32Array.from(acc.C), 3);
        im.frustumCulled = false; im.matrixAutoUpdate = false; im.raycast = () => {};
        im.userData = { grass: true, ringGrass: true, kind: 'tuft', id: lw.e.id, turf: lw.turf, full: n };
        group.add(im); total += n;
      }
      lw.group.add(group); CPU.set(lw, { group });
    }
    return total;
  }

  root.GrassRingLive = { update, hide, release, cpu, keeps, widenOf, maskOf, ringSeed, stats: () => Object.assign({}, last), _plansOf: plansOf, _slabOf: slabOf, _boundsOf: boundsOf };

  if (root.MemLedger && root.MemLedger.register) root.MemLedger.register('grass rings', () => ({ heap: last.draws * 512 }));
})(typeof window !== 'undefined' ? window : globalThis);
