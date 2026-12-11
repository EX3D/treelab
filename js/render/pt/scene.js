/* ─── render/pt/scene.js — the EX3D tracer's scene: a neutral description → GPU-ready buffers (two-level BVH). window.PTScene
 *
 *   pack(desc, { onProgress, workerUrl, signal }) → Promise of
 *     { nodes, inst, tris, verts, vattr, mats, matTable (typed arrays, the kernel's bindings 2–8), tlasRoot,
 *       bytes { … per buffer, total }, stats { meshes, uniqueTris, instances, sceneTris, ms { blas, tlas, pack } } }
 *   desc (metres, y up — the units of every three.js view of the app):
 *     meshes     [{ pos Float32Array 3v, nrm? 3v, uv? 2v, col? Float32Array 4v | Uint8Array 4v, index Uint32Array 3t,
 *                   slot? Uint16Array t (material slot per triangle), name }]
 *     instances  { mesh Uint32Array n, xf Float32Array 12n (object → world, 3 × 4 row-major), mats Uint32Array n
 *                  (offset into matTable: the materials of the mesh's slots), tint? Uint32Array n (RGBA8) }
 *     matTable   Uint32Array — material ids
 *     materials  [{ color [r,g,b] linear, opacity, emissive [r,g,b] (× its intensity), roughness, metalness,
 *                   glass 0…1, ior, alphaTest, map / normalMap / ormMap (texture layer, −1 none), uv [sx,sy,ox,oy],
 *                   normalScale, translucency, specular, vertexColors, thin, castShadow,
 *                   coat, coatRoughness, sheen, sheenRoughness, sheenColor [r,g,b], anisotropy, bevel (mm),
 *                   back (the material of the sheet's back side: a leaf's underside, −1 none), transTint [r,g,b] (translucency × it) }]   — the OpenPBR layers
 *   BLAS builds go to a pool of workers (render/pt/worker.js) — the page never stalls on them — or run here
 *   in slices when workers are not possible (file://). Every typed array is sized from the counts first, so
 *   estimate(desc) tells what the GPU will hold BEFORE a byte is allocated.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';
  const B = () => root.PTBVH;
  const MAT_FLOATS = 36;                // 9 vec4 a material (bsdf.js header)
  const F_DOUBLE = 1, F_VCOL = 2, F_THIN = 4, F_NOSHADOW = 8, F_ALPHA = 16, F_GLASS = 32, F_LAYER = 64;      // F_LAYER: coat / fuzz / anisotropy / bevel to read
  const HAS_NRM = 0x10000;

  // ── sizes first ───────────────────────────────────────────────────────────
  function counts(desc) {
    let v = 0, t = 0;
    for (const m of desc.meshes) { v += m.pos.length / 3; t += m.index.length / 3; }
    const n = desc.instances.mesh.length;
    let sceneTris = 0;
    for (let i = 0; i < n; i++) sceneTris += desc.meshes[desc.instances.mesh[i]].index.length / 3;
    return { verts: v, tris: t, instances: n, sceneTris };
  }
  // bytes the GPU will hold: BLAS nodes ≤ 2 per triangle / maxLeaf × 2, TLAS ≤ 2 per instance
  function estimate(desc, opts) {
    opts = opts || {};
    const c = counts(desc), leaf = opts.maxLeaf || 4;
    const b = {
      verts: c.verts * 16, vattr: c.verts * 12, tris: c.tris * 16,
      nodes: Math.ceil(c.tris / leaf * 2.2) * 32 + c.instances * 2 * 32,
      inst: c.instances * 64, mats: desc.materials.length * MAT_FLOATS * 4 + (desc.matTable ? desc.matTable.length * 4 : 0),
      textures: (opts.texLayers || 0) * (opts.texSize || 0) ** 2 * 4,
      env: (opts.envW || 0) * (opts.envH || 0) * 8,
      film: (opts.width || 0) * (opts.height || 0) * 48,
    };
    b.total = Object.values(b).reduce((a, x) => a + x, 0);
    return { bytes: b, counts: c };
  }

  // ── packing helpers ───────────────────────────────────────────────────────
  const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
  const bits = (x) => { f32[0] = x; return u32[0]; };
  const snorm16 = (x) => (Math.round(Math.max(-1, Math.min(1, x)) * 32767) & 0xffff);
  function oct(x, y, z) {
    const l = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
    let u = x / l, v = y / l;
    if (z < 0) { const ou = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1), ov = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); u = ou; v = ov; }
    return (snorm16(u) | (snorm16(v) << 16)) >>> 0;
  }
  const byte = (x) => Math.max(0, Math.min(255, Math.round(x * 255)));
  // the inverse of a 3 × 4 affine (row-major) — world → object for the kernel
  function invert34(m, o, out, k) {
    const a = m[o], b = m[o + 1], c = m[o + 2], d = m[o + 4], e = m[o + 5], f = m[o + 6], g = m[o + 8], h = m[o + 9], i = m[o + 10];
    const A = e * i - f * h, Bc = -(d * i - f * g), C = d * h - e * g;
    let det = a * A + b * Bc + c * C;
    if (Math.abs(det) < 1e-30) det = 1e-30;
    const id = 1 / det;
    const r = [A * id, -(b * i - c * h) * id, (b * f - c * e) * id,
      Bc * id, (a * i - c * g) * id, -(a * f - c * d) * id,
      C * id, -(a * h - b * g) * id, (a * e - b * d) * id];
    const tx = m[o + 3], ty = m[o + 7], tz = m[o + 11];
    for (let row = 0; row < 3; row++) {
      out[k + row * 4] = r[row * 3]; out[k + row * 4 + 1] = r[row * 3 + 1]; out[k + row * 4 + 2] = r[row * 3 + 2];
      out[k + row * 4 + 3] = -(r[row * 3] * tx + r[row * 3 + 1] * ty + r[row * 3 + 2] * tz);
    }
  }

  // ── BVH builds: a worker pool, or here in slices ──────────────────────────
  function pool(url, size) {
    const ws = [], q = [], wait = new Map(); let next = 1, ok = true;
    try { for (let i = 0; i < size; i++) { const w = new Worker(url); w.onmessage = (e) => { const p = wait.get(e.data.id); wait.delete(e.data.id); w.busy = false; pump(); if (e.data.error) p.bad(new Error(e.data.error)); else p.ok(e.data); }; w.onerror = (e) => { ok = false; for (const p of wait.values()) p.bad(new Error('BVH worker failed: ' + (e.message || 'load'))); wait.clear(); }; ws.push(w); } } catch (e) { ok = false; }
    function pump() { for (const w of ws) { if (w.busy || !q.length) continue; const job = q.shift(); w.busy = true; w.postMessage(job.msg); } }
    return {
      get ok() { return ok && ws.length > 0; },
      run(msg) { return new Promise((res, rej) => { const id = next++; wait.set(id, { ok: res, bad: rej }); q.push({ msg: Object.assign({ id }, msg) }); pump(); }); },
      close() { for (const w of ws) w.terminate(); },
    };
  }
  // (yields every ~12 ms of work through a message: setTimeout(0) is ≥ 4 ms nested, far longer in a hidden tab)
  let lastYield = 0;
  const yieldNow = () => (performance.now() - lastYield < 12 ? Promise.resolve() : new Promise((r) => { const ch = new MessageChannel(); ch.port1.onmessage = () => { lastYield = performance.now(); r(); }; ch.port2.postMessage(0); }));

  // opts.blasCache (a WeakMap, a film's frames — js/anim/export.js): a mesh whose `src` (its three geometry) was built before keeps its BVH
  async function buildAll(desc, opts, report) {
    const meshes = desc.meshes, out = new Array(meshes.length), maxLeaf = opts.maxLeaf || 4, C = opts.blasCache || null;
    let reused = 0;
    const hit = opts.hit = new Uint8Array(meshes.length);                // (which meshes were seen before: static — pack keeps their packed form)
    if (C) for (let i = 0; i < meshes.length; i++) { const m = meshes[i], b = m.src && C.get(m.src); if (b && b.tris === m.index.length) { out[i] = b.blas; reused++; hit[i] = 1; } }
    const keep = (i, r) => { const m = meshes[i]; if (C && m.src) C.set(m.src, { blas: r, tris: m.index.length }); };
    opts.reused = reused;
    let P = null;
    if (opts.workerUrl && root.Worker && meshes.length) {
      const n = Math.max(1, Math.min(meshes.length, (root.navigator && navigator.hardwareConcurrency || 4) - 1, 12));
      P = pool(opts.workerUrl, n);
    }
    let done = 0;
    try {
      if (P && P.ok) {
        // biggest first: the long builds start at once
        const ord = meshes.map((m, i) => i).filter((i) => !out[i]).sort((a, b) => meshes[b].index.length - meshes[a].index.length);
        await Promise.all(ord.map((i) => P.run({ kind: 'tri', pos: meshes[i].pos, index: meshes[i].index, maxLeaf })
          .then((r) => { out[i] = r; keep(i, r); report('blas', ++done / meshes.length); })));
      } else {
        for (let i = 0; i < meshes.length; i++) {
          const m = meshes[i];
          if (out[i]) continue;
          out[i] = B().build(B().triangleBoxes(m.pos, m.index), { maxLeaf }); keep(i, out[i]);
          report('blas', ++done / meshes.length);
          await yieldNow();
          if (opts.signal && opts.signal.aborted) throw new Error('cancelled');
        }
      }
    } finally { if (P) P.close(); }
    return out;
  }

  async function pack(desc, opts) {
    opts = opts || {};
    const report = (stage, f) => { if (opts.onProgress) opts.onProgress(stage, f); };
    const c = counts(desc), ms = {};
    let t0 = performance.now();
    const blas = await buildAll(desc, opts, report);
    ms.blas = Math.round(performance.now() - t0); ms.blasReused = opts.reused || 0;
    if (opts.signal && opts.signal.aborted) throw new Error('cancelled');

    // vertices, triangles, BLAS nodes — every mesh once
    t0 = performance.now();
    let nNodes = 0; for (const b of blas) nNodes += b.count;
    const nInst = c.instances;
    // which instances cast shadows: one of their materials does (the live look's grass does not)
    const slotsOf = desc.meshes.map((m) => { let n = 1; if (m.slot) for (let i = 0; i < m.slot.length; i++) if (m.slot[i] + 1 > n) n = m.slot[i] + 1; return n; });
    const castMat = desc.materials.map((m) => m.castShadow !== false), mt = desc.matTable || new Uint32Array([0]);
    const casts = new Uint8Array(nInst); let nCast = 0;
    for (let i = 0; i < nInst; i++) {
      const o = desc.instances.mats[i], n = slotsOf[desc.instances.mesh[i]];
      for (let k = 0; k < n; k++) if (castMat[mt[o + k]]) { casts[i] = 1; nCast++; break; }
    }
    const tlasCap = Math.max(2, 2 * nInst) + Math.max(2, 2 * nCast);
    const nodes = new Uint32Array((nNodes + tlasCap) * 8), nodesF = new Float32Array(nodes.buffer);
    const verts = new Uint32Array(c.verts * 4), vattr = new Uint32Array(c.verts * 3), tris = new Uint32Array(c.tris * 4);
    const roots = new Uint32Array(desc.meshes.length), mb = new Float32Array(desc.meshes.length * 6);
    let vb = 0, tb = 0, nb = 0;
    // opts.packCache (a WeakMap, a film — js/anim/export.js): a mesh seen in an earlier frame (opts.hit) keeps its ENCODED vertices, attributes,
    // triangles (local indices) and BVH nodes (local offsets): the next frames copy them in blocks instead of encoding millions of vertices
    const PC = opts.packCache || null, HIT = opts.hit || null;
    let fromCache = 0;
    for (let mi = 0; mi < desc.meshes.length; mi++) {
      const m = desc.meshes[mi], b = blas[mi], nv = m.pos.length / 3, nt = m.index.length / 3;
      const enc = PC && m.src ? PC.get(m.src) : null;
      if (enc && enc.nv === nv && enc.nt === nt && enc.nn === b.count) {
        verts.set(enc.verts, vb * 4); vattr.set(enc.vattr, vb * 3);
        const T = enc.tris; for (let k = 0, o = tb * 4; k < nt * 4; k += 4, o += 4) { tris[o] = T[k] + vb; tris[o + 1] = T[k + 1] + vb; tris[o + 2] = T[k + 2] + vb; tris[o + 3] = T[k + 3]; }
        const N = enc.nodes; nodes.set(N, nb * 8); for (let k = 0, o = nb * 8; k < b.count * 8; k += 8, o += 8) nodes[o + 3] = N[k + 3] + (N[k + 7] ? tb : nb);
        roots[mi] = nb; for (let j = 0; j < 6; j++) mb[mi * 6 + j] = enc.box[j];
        vb += nv; tb += nt; nb += b.count; blas[mi] = null; fromCache++;
        continue;
      }
      const hasN = !!(m.nrm && m.nrm.length === nv * 3), col = m.col, c8 = col instanceof Uint8Array || col instanceof Uint8ClampedArray, cs = col ? col.length / nv : 0;
      for (let v = 0; v < nv; v++) {
        const o = (vb + v) * 4;
        verts[o] = bits(m.pos[v * 3]); verts[o + 1] = bits(m.pos[v * 3 + 1]); verts[o + 2] = bits(m.pos[v * 3 + 2]);
        verts[o + 3] = hasN ? oct(m.nrm[v * 3], m.nrm[v * 3 + 1], m.nrm[v * 3 + 2]) : 0;
        const a = (vb + v) * 3;
        vattr[a] = m.uv ? bits(m.uv[v * 2]) : 0; vattr[a + 1] = m.uv ? bits(m.uv[v * 2 + 1]) : 0;
        if (col) {
          const r = c8 ? col[v * cs] : byte(col[v * cs]), g = c8 ? col[v * cs + 1] : byte(col[v * cs + 1]), bl = c8 ? col[v * cs + 2] : byte(col[v * cs + 2]);
          const al = cs > 3 ? (c8 ? col[v * cs + 3] : byte(col[v * cs + 3])) : 255;
          vattr[a + 2] = (r | (g << 8) | (bl << 16) | (al << 24)) >>> 0;
        } else vattr[a + 2] = 0xffffffff;
      }
      for (let k = 0; k < nt; k++) {
        const t = b.order[k], o = (tb + k) * 4;
        tris[o] = vb + m.index[t * 3]; tris[o + 1] = vb + m.index[t * 3 + 1]; tris[o + 2] = vb + m.index[t * 3 + 2];
        tris[o + 3] = ((m.slot ? m.slot[t] : 0) | (hasN ? HAS_NRM : 0)) >>> 0;
      }
      const src = new Uint32Array(b.nodes.buffer, b.nodes.byteOffset, b.count * 8);
      for (let k = 0; k < b.count; k++) {
        const o = (nb + k) * 8;
        for (let j = 0; j < 8; j++) nodes[o + j] = src[k * 8 + j];
        if (src[k * 8 + 7]) nodes[o + 3] = src[k * 8 + 3] + tb; else nodes[o + 3] = src[k * 8 + 3] + nb;
      }
      roots[mi] = nb;
      for (let j = 0; j < 3; j++) { mb[mi * 6 + j] = nodesF[nb * 8 + j]; mb[mi * 6 + 3 + j] = nodesF[nb * 8 + 4 + j]; }
      if (PC && m.src && HIT && HIT[mi]) {                                    // (static: its packed form kept for the film's next frames)
        const T = tris.slice(tb * 4, (tb + nt) * 4); for (let k = 0; k < T.length; k += 4) { T[k] -= vb; T[k + 1] -= vb; T[k + 2] -= vb; }
        PC.set(m.src, { nv, nt, nn: b.count, verts: verts.slice(vb * 4, (vb + nv) * 4), vattr: vattr.slice(vb * 3, (vb + nv) * 3), tris: T, nodes: src.slice(0, b.count * 8), box: mb.slice(mi * 6, mi * 6 + 6) });
      }
      vb += nv; tb += nt; nb += b.count;
      blas[mi] = null;
      if (mi % 64 === 63) { report('pack', mi / desc.meshes.length); await yieldNow(); }
    }
    ms.pack = Math.round(performance.now() - t0); ms.packCached = fromCache;

    // instances: world boxes → the TLAS
    t0 = performance.now();
    const I = desc.instances, wmin = new Float32Array(nInst * 3), wmax = new Float32Array(nInst * 3);
    for (let i = 0; i < nInst; i++) {
      if ((i & 262143) === 262143) await yieldNow();
      const mi = I.mesh[i], x = I.xf, o = i * 12;
      for (let k = 0; k < 3; k++) {
        // the transformed box: centre ± |M| · half-extent (Arvo)
        const cx = (mb[mi * 6] + mb[mi * 6 + 3]) / 2, cy = (mb[mi * 6 + 1] + mb[mi * 6 + 4]) / 2, cz = (mb[mi * 6 + 2] + mb[mi * 6 + 5]) / 2;
        const hx = (mb[mi * 6 + 3] - mb[mi * 6]) / 2, hy = (mb[mi * 6 + 4] - mb[mi * 6 + 1]) / 2, hz = (mb[mi * 6 + 5] - mb[mi * 6 + 2]) / 2;
        const r = o + k * 4, ctr = x[r] * cx + x[r + 1] * cy + x[r + 2] * cz + x[r + 3];
        const ext = Math.abs(x[r]) * hx + Math.abs(x[r + 1]) * hy + Math.abs(x[r + 2]) * hz;
        wmin[i * 3 + k] = ctr - ext; wmax[i * 3 + k] = ctr + ext;
      }
    }
    // the TLAS: binned SAH up to opts.lbvhFrom instances, LBVH (an order of magnitude faster) beyond
    let tl;
    const method = opts.tlas || (nInst > (opts.lbvhFrom || 250000) ? 'lbvh' : 'sah');
    if (nInst > 20000 && opts.workerUrl && root.Worker) {
      const P = pool(opts.workerUrl, 1);
      try { tl = P.ok ? await P.run({ kind: 'box', min: wmin, max: wmax, maxLeaf: 2, method }) : null; } finally { P.close(); }
    }
    if (!tl) tl = (method === 'lbvh' ? B().buildLBVH : B().build)({ min: wmin, max: wmax }, { maxLeaf: 2 });
    const tlasRoot = nb, tsrc = new Uint32Array(tl.nodes.buffer, tl.nodes.byteOffset, tl.count * 8);
    for (let k = 0; k < tl.count; k++) {
      const o = (nb + k) * 8;
      for (let j = 0; j < 8; j++) nodes[o + j] = tsrc[k * 8 + j];
      if (!tsrc[k * 8 + 7]) nodes[o + 3] = tsrc[k * 8 + 3] + nb;
    }
    // no instances (an empty project: the ground plane alone): a BVH over nothing is one all-zero node — an INNER node whose child is
    // itself, a ray near the origin walked it forever and hung the GPU (2026-11-26). One leaf with an inverted box instead (no ray enters)
    if (!nInst) { nodesF.fill(1e30, tlasRoot * 8, tlasRoot * 8 + 3); nodesF.fill(-1e30, tlasRoot * 8 + 4, tlasRoot * 8 + 7); nodes[tlasRoot * 8 + 3] = 0; nodes[tlasRoot * 8 + 7] = 1; }
    nb += Math.max(1, tl.count);
    // the SHADOW TLAS: only the instances that cast shadows — shadow rays never walk a lawn of blades that
    // cast none (2 M tuft instances against ~4 k casters on the Farnsworth lawn); their records are copies
    const castIdx = new Uint32Array(nCast);
    for (let i = 0, j = 0; i < nInst; i++) if (casts[i]) castIdx[j++] = i;
    const cmin = new Float32Array(nCast * 3), cmax = new Float32Array(nCast * 3);
    for (let j = 0; j < nCast; j++) for (let k = 0; k < 3; k++) { cmin[j * 3 + k] = wmin[castIdx[j] * 3 + k]; cmax[j * 3 + k] = wmax[castIdx[j] * 3 + k]; }
    const ct = (nCast > 250000 ? B().buildLBVH : B().build)({ min: cmin, max: cmax }, { maxLeaf: 2 });
    const castRoot = nb, csrc = new Uint32Array(ct.nodes.buffer, ct.nodes.byteOffset, ct.count * 8);
    for (let k = 0; k < ct.count; k++) {
      const o = (nb + k) * 8;
      for (let j = 0; j < 8; j++) nodes[o + j] = csrc[k * 8 + j];
      nodes[o + 3] = csrc[k * 8 + 3] + (csrc[k * 8 + 7] ? nInst : nb);
    }
    // nothing casts: one leaf with an inverted box (no ray enters it)
    if (!nCast) { nodesF.fill(1e30, castRoot * 8, castRoot * 8 + 3); nodesF.fill(-1e30, castRoot * 8 + 4, castRoot * 8 + 7); nodes[castRoot * 8 + 3] = 0; nodes[castRoot * 8 + 7] = 1; }
    nb += Math.max(1, ct.count);
    // instance records: the TLAS's order, then the casters in the shadow TLAS's order
    // (world → object 3 × 4, BLAS root, material table offset, tint, flags)
    const inst = new Uint32Array((nInst + nCast) * 16), instF = new Float32Array(inst.buffer);
    const record = (k, i) => {
      invert34(I.xf, i * 12, instF, k * 16);
      inst[k * 16 + 12] = roots[I.mesh[i]];
      inst[k * 16 + 13] = I.mats[i];
      inst[k * 16 + 14] = I.tint ? I.tint[i] : 0xffffffff;
      inst[k * 16 + 15] = casts[i];
    };
    for (let k = 0; k < nInst; k++) { if ((k & 262143) === 262143) await yieldNow(); record(k, tl.order[k]); }
    for (let k = 0; k < nCast; k++) record(nInst + k, castIdx[ct.order[k]]);
    ms.tlas = Math.round(performance.now() - t0);

    const mats = packMaterials(desc.materials);
    const matTable = desc.matTable && desc.matTable.length ? desc.matTable : new Uint32Array([0]);
    const nodesOut = nodes.subarray(0, nb * 8);
    const bytes = { nodes: nodesOut.byteLength, inst: inst.byteLength, tris: tris.byteLength, verts: verts.byteLength, vattr: vattr.byteLength, mats: mats.byteLength + matTable.byteLength };
    bytes.total = Object.values(bytes).reduce((a, x) => a + x, 0);
    return { nodes: nodesOut, inst, tris, verts, vattr, mats, matTable, tlasRoot, castRoot, bytes,
      stats: { meshes: desc.meshes.length, uniqueTris: c.tris, instances: nInst, casters: nCast, sceneTris: c.sceneTris, nodes: nb, tlas: method, ms } };
  }

  function packMaterials(list) {
    const a = new Float32Array(Math.max(1, list.length) * MAT_FLOATS);
    list.forEach((m, i) => {
      const o = i * MAT_FLOATS, col = m.color || [0.8, 0.8, 0.8], em = m.emissive || [0, 0, 0], uv = m.uv || [1, 1, 0, 0];
      const glass = +m.glass || 0, sc = m.sheenColor || [1, 1, 1];
      let fl = 0;
      if (m.doubleSided !== false) fl |= F_DOUBLE;
      if (m.vertexColors) fl |= F_VCOL;
      if (m.thin !== false && glass > 0) fl |= F_THIN;
      if (m.castShadow === false) fl |= F_NOSHADOW;
      if ((m.alphaTest > 0 && m.map >= 0) || (m.opacity != null && m.opacity < 1 && !glass)) fl |= F_ALPHA;
      if (glass > 0) fl |= F_GLASS;
      if (m.coat > 0 || m.sheen > 0 || m.anisotropy > 0 || m.bevel > 0) fl |= F_LAYER;
      if (m.back >= 0 && m.back < 65535) fl += (m.back + 1) * 256;     // (a sheet's back material: bits 8…23, its index + 1 — a leaf's underside)
      const ab = m.absorb || (glass > 0 ? null : m.transTint);          // (yzw: a volume's absorption, or a thin sheet's transmission tint)
      a.set([col[0], col[1], col[2], m.opacity == null ? 1 : m.opacity,
        em[0], em[1], em[2], m.roughness == null ? 0.8 : m.roughness,
        m.metalness || 0, glass, m.ior || 1.5, m.alphaTest > 0 ? m.alphaTest : (m.opacity < 1 && !glass ? 0.5 : 0),
        m.map >= 0 ? m.map : -1, m.normalMap >= 0 ? m.normalMap : -1, m.ormMap >= 0 ? m.ormMap : -1, fl,
        uv[0], uv[1], uv[2], uv[3],
        m.normalScale == null ? 1 : m.normalScale, m.translucency || 0, m.specular == null ? 1 : m.specular, (+m.bevel || 0) / 1000,
        +m.coat || 0, m.coatRoughness || 0, +m.sheen || 0, m.sheenRoughness == null ? 1 : m.sheenRoughness,
        sc[0], sc[1], sc[2], Math.max(0, Math.min(1, +m.anisotropy || 0)),
        m.emissiveMap >= 0 ? m.emissiveMap : -1, ab ? ab[0] : 0, ab ? ab[1] : 0, ab ? ab[2] : 0], o);   // (yzw: a volume's absorption, σ / m)
    });
    return a;
  }

  root.PTScene = { pack, estimate, counts, packMaterials, invert34, oct, FLAGS: { F_DOUBLE, F_VCOL, F_THIN, F_NOSHADOW, F_ALPHA, F_GLASS, F_LAYER } };
})(typeof window !== 'undefined' ? window : globalThis);
