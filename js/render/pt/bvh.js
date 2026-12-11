/* ─── render/pt/bvh.js — the EX3D tracer's BVH builder: binned SAH over boxes (triangles or instances). window.PTBVH
 *
 *   One builder for both levels of the two-level scene:
 *     BLAS — the triangles of ONE mesh (built once per shape, shared by every copy of it)
 *     TLAS — the instances' world boxes (rebuilt in a few ms whenever something moves)
 *   build(boxes, { maxLeaf, bins }) → { nodes: Float32Array (8 floats a node), order: Uint32Array, count }
 *     boxes = { min: Float32Array(3n), max: Float32Array(3n) } — a primitive's bounds; the centroid is
 *     the middle of its box.
 *   Node layout (32 bytes, what the WGSL kernel reads as two vec4s):
 *     [minx, miny, minz, leftFirst (u32), maxx, maxy, maxz, count (u32)]
 *     count > 0: a leaf over order[leftFirst … leftFirst + count); count = 0: children leftFirst, leftFirst + 1.
 *   triangleBoxes(pos, index) → boxes of a triangle list. All pure: Node tests (tests/test_ptbvh.js) and
 *   the build worker (render/pt/worker.js) use the same code.
 *   Method: J. Bikker, "How to build a BVH" (2022) parts 1–3 — binned SAH on centroid bounds, children
 *   allocated in pairs, a leaf when no split beats it.
 * ───────────────────────────────────────────────────────────────────────────*/
(function (root) {
  'use strict';

  function triangleBoxes(pos, index) {
    const n = index ? index.length / 3 : pos.length / 9;
    const min = new Float32Array(n * 3), max = new Float32Array(n * 3);
    for (let t = 0; t < n; t++) {
      const a = (index ? index[t * 3] : t * 3) * 3, b = (index ? index[t * 3 + 1] : t * 3 + 1) * 3, c = (index ? index[t * 3 + 2] : t * 3 + 2) * 3;
      for (let k = 0; k < 3; k++) {
        const x = pos[a + k], y = pos[b + k], z = pos[c + k];
        min[t * 3 + k] = x < y ? (x < z ? x : z) : (y < z ? y : z);
        max[t * 3 + k] = x > y ? (x > z ? x : z) : (y > z ? y : z);
      }
    }
    return { min, max };
  }

  const area = (ex, ey, ez) => (ex < 0 || ey < 0 || ez < 0 ? 0 : ex * ey + ey * ez + ez * ex);

  function build(boxes, opts) {
    opts = opts || {};
    const maxLeaf = Math.max(1, opts.maxLeaf || 4), BINS = Math.max(4, opts.bins || 16);
    const bmin = boxes.min, bmax = boxes.max, n = bmin.length / 3;
    const order = new Uint32Array(n);
    for (let i = 0; i < n; i++) order[i] = i;
    // centroids ×2 (the factor cancels out in the binning)
    const cen = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++) cen[i] = bmin[i] + bmax[i];
    // at most 2n − 1 nodes (the root, then children in pairs)
    const cap = Math.max(2, 2 * n);
    const buf = new ArrayBuffer(cap * 32), F = new Float32Array(buf), U = new Uint32Array(buf);
    let used = 1;
    const binMin = new Float32Array(BINS * 3), binMax = new Float32Array(BINS * 3), binCnt = new Uint32Array(BINS);
    const lA = new Float32Array(BINS), rA = new Float32Array(BINS), lC = new Uint32Array(BINS), rC = new Uint32Array(BINS);

    function bounds(node, first, count) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let i = first; i < first + count; i++) {
        const p = order[i] * 3;
        if (bmin[p] < x0) x0 = bmin[p]; if (bmin[p + 1] < y0) y0 = bmin[p + 1]; if (bmin[p + 2] < z0) z0 = bmin[p + 2];
        if (bmax[p] > x1) x1 = bmax[p]; if (bmax[p + 1] > y1) y1 = bmax[p + 1]; if (bmax[p + 2] > z1) z1 = bmax[p + 2];
      }
      const o = node * 8;
      F[o] = x0; F[o + 1] = y0; F[o + 2] = z0; U[o + 3] = first;
      F[o + 4] = x1; F[o + 5] = y1; F[o + 6] = z1; U[o + 7] = count;
    }

    if (!n) { F.fill(0); return { nodes: new Float32Array(8), order, count: 1 }; }
    bounds(0, 0, n);
    const stack = [0];
    while (stack.length) {
      const node = stack.pop(), o = node * 8, first = U[o + 3], count = U[o + 7];
      if (count <= maxLeaf) continue;
      // the centroids' bounds: the bins span them
      let c0x = Infinity, c0y = Infinity, c0z = Infinity, c1x = -Infinity, c1y = -Infinity, c1z = -Infinity;
      for (let i = first; i < first + count; i++) {
        const p = order[i] * 3, x = cen[p], y = cen[p + 1], z = cen[p + 2];
        if (x < c0x) c0x = x; if (x > c1x) c1x = x; if (y < c0y) c0y = y; if (y > c1y) c1y = y; if (z < c0z) c0z = z; if (z > c1z) c1z = z;
      }
      const cmin = [c0x, c0y, c0z], cext = [c1x - c0x, c1y - c0y, c1z - c0z];
      let bestAxis = -1, bestSplit = 0, bestCost = Infinity;
      for (let axis = 0; axis < 3; axis++) {
        if (!(cext[axis] > 0)) continue;
        binMin.fill(Infinity); binMax.fill(-Infinity); binCnt.fill(0);
        const k = BINS / cext[axis], c0 = cmin[axis];
        for (let i = first; i < first + count; i++) {
          const p = order[i] * 3;
          let b = ((cen[p + axis] - c0) * k) | 0; if (b >= BINS) b = BINS - 1;
          binCnt[b]++;
          const q = b * 3;
          if (bmin[p] < binMin[q]) binMin[q] = bmin[p]; if (bmin[p + 1] < binMin[q + 1]) binMin[q + 1] = bmin[p + 1]; if (bmin[p + 2] < binMin[q + 2]) binMin[q + 2] = bmin[p + 2];
          if (bmax[p] > binMax[q]) binMax[q] = bmax[p]; if (bmax[p + 1] > binMax[q + 1]) binMax[q + 1] = bmax[p + 1]; if (bmax[p + 2] > binMax[q + 2]) binMax[q + 2] = bmax[p + 2];
        }
        // sweep from both sides: the area and count left / right of each plane
        let ax0 = Infinity, ay0 = Infinity, az0 = Infinity, ax1 = -Infinity, ay1 = -Infinity, az1 = -Infinity, sum = 0;
        let bx0 = Infinity, by0 = Infinity, bz0 = Infinity, bx1 = -Infinity, by1 = -Infinity, bz1 = -Infinity, sum2 = 0;
        for (let i = 0; i < BINS - 1; i++) {
          const q = i * 3;
          if (binCnt[i]) {
            sum += binCnt[i];
            if (binMin[q] < ax0) ax0 = binMin[q]; if (binMin[q + 1] < ay0) ay0 = binMin[q + 1]; if (binMin[q + 2] < az0) az0 = binMin[q + 2];
            if (binMax[q] > ax1) ax1 = binMax[q]; if (binMax[q + 1] > ay1) ay1 = binMax[q + 1]; if (binMax[q + 2] > az1) az1 = binMax[q + 2];
          }
          lC[i] = sum; lA[i] = area(ax1 - ax0, ay1 - ay0, az1 - az0);
          const j = BINS - 1 - i, r = j * 3;
          if (binCnt[j]) {
            sum2 += binCnt[j];
            if (binMin[r] < bx0) bx0 = binMin[r]; if (binMin[r + 1] < by0) by0 = binMin[r + 1]; if (binMin[r + 2] < bz0) bz0 = binMin[r + 2];
            if (binMax[r] > bx1) bx1 = binMax[r]; if (binMax[r + 1] > by1) by1 = binMax[r + 1]; if (binMax[r + 2] > bz1) bz1 = binMax[r + 2];
          }
          rC[j - 1] = sum2; rA[j - 1] = area(bx1 - bx0, by1 - by0, bz1 - bz0);
        }
        for (let i = 0; i < BINS - 1; i++) {
          if (!lC[i] || !rC[i]) continue;
          const cost = lC[i] * lA[i] + rC[i] * rA[i];
          if (cost < bestCost) { bestCost = cost; bestAxis = axis; bestSplit = c0 + (i + 1) / k; }
        }
      }
      // a leaf when no split beats intersecting everything here (a cap keeps leaves short anyway)
      const leafCost = count * area(F[o + 4] - F[o], F[o + 5] - F[o + 1], F[o + 6] - F[o + 2]);
      if (bestAxis < 0 || (bestCost >= leafCost && count <= maxLeaf * 4)) {
        if (bestAxis >= 0 || count <= maxLeaf * 4) continue;
        // every centroid in one point (duplicates): split the list in half
        bestAxis = -2;
      }
      let mid;
      if (bestAxis === -2) mid = first + (count >> 1);
      else {
        // partition: centroids below the plane to the left
        let i = first, j = first + count - 1;
        while (i <= j) {
          if (cen[order[i] * 3 + bestAxis] < bestSplit) i++;
          else { const t = order[i]; order[i] = order[j]; order[j] = t; j--; }
        }
        mid = i;
        if (mid === first || mid === first + count) mid = first + (count >> 1);
      }
      const l = used, r = used + 1; used += 2;
      bounds(l, first, mid - first); bounds(r, mid, first + count - mid);
      U[o + 3] = l; U[o + 7] = 0;
      stack.push(r, l);
    }
    return { nodes: new Float32Array(buf, 0, used * 8).slice(), order, count: used };
  }

  // LBVH (Karras 2012, top-down form): Morton codes of the centroids, radix-sorted, split where the highest
  // differing bit changes — O(n), ~10× faster than binned SAH on millions of near-uniform boxes (a lawn's
  // tufts), at a somewhat looser tree. Same node layout and order semantics as build().
  function buildLBVH(boxes, opts) {
    opts = opts || {};
    const maxLeaf = Math.max(1, opts.maxLeaf || 2);
    const bmin = boxes.min, bmax = boxes.max, n = bmin.length / 3;
    if (!n) return build(boxes, opts);
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < n; i++) {
      const cx = bmin[i * 3] + bmax[i * 3], cy = bmin[i * 3 + 1] + bmax[i * 3 + 1], cz = bmin[i * 3 + 2] + bmax[i * 3 + 2];
      if (cx < x0) x0 = cx; if (cx > x1) x1 = cx; if (cy < y0) y0 = cy; if (cy > y1) y1 = cy; if (cz < z0) z0 = cz; if (cz > z1) z1 = cz;
    }
    const kx = 1023 / Math.max(1e-20, x1 - x0), ky = 1023 / Math.max(1e-20, y1 - y0), kz = 1023 / Math.max(1e-20, z1 - z0);
    const spread = (v) => { v = (v * 0x00010001) & 0xFF0000FF; v = (v * 0x00000101) & 0x0F00F00F; v = (v * 0x00000011) & 0xC30C30C3; v = (v * 0x00000005) & 0x49249249; return v >>> 0; };
    let codes = new Uint32Array(n), order = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const cx = ((bmin[i * 3] + bmax[i * 3] - x0) * kx) | 0, cy = ((bmin[i * 3 + 1] + bmax[i * 3 + 1] - y0) * ky) | 0, cz = ((bmin[i * 3 + 2] + bmax[i * 3 + 2] - z0) * kz) | 0;
      codes[i] = ((spread(cx) << 2) | (spread(cy) << 1) | spread(cz)) >>> 0; order[i] = i;
    }
    // LSD radix sort, 3 passes of 10 bits (codes carry 30)
    let c2 = new Uint32Array(n), o2 = new Uint32Array(n);
    const cnt = new Uint32Array(1024);
    for (let shift = 0; shift < 30; shift += 10) {
      cnt.fill(0);
      for (let i = 0; i < n; i++) cnt[(codes[i] >>> shift) & 1023]++;
      for (let i = 0, s = 0; i < 1024; i++) { const t = cnt[i]; cnt[i] = s; s += t; }
      for (let i = 0; i < n; i++) { const d = cnt[(codes[i] >>> shift) & 1023]++; c2[d] = codes[i]; o2[d] = order[i]; }
      let t = codes; codes = c2; c2 = t; t = order; order = o2; o2 = t;
    }
    const cap = Math.max(2, 2 * n);
    const buf = new ArrayBuffer(cap * 32), F = new Float32Array(buf), U = new Uint32Array(buf);
    let used = 1;
    U[3] = 0; U[7] = n;
    const stack = [0];
    while (stack.length) {
      const node = stack.pop(), o = node * 8, first = U[o + 3], count = U[o + 7];
      if (count <= maxLeaf) continue;
      const a = codes[first], b = codes[first + count - 1];
      let mid;
      if (a === b) mid = first + (count >> 1);
      else {
        // the last index whose code shares more than the range's common prefix with the first
        const common = Math.clz32(a ^ b);
        let lo = first, step = count - 1;
        do { step = (step + 1) >> 1; const s = lo + step; if (s < first + count && Math.clz32(a ^ codes[s]) > common) lo = s; } while (step > 1);
        mid = lo + 1;
      }
      const l = used, r = used + 1; used += 2;
      U[l * 8 + 3] = first; U[l * 8 + 7] = mid - first; U[r * 8 + 3] = mid; U[r * 8 + 7] = first + count - mid;
      U[o + 3] = l; U[o + 7] = 0;
      stack.push(r, l);
    }
    // bounds bottom-up: children always sit after their parent
    for (let node = used - 1; node >= 0; node--) {
      const o = node * 8, c = U[o + 7];
      let ax = Infinity, ay = Infinity, az = Infinity, bx = -Infinity, by = -Infinity, bz = -Infinity;
      if (c) {
        for (let i = U[o + 3]; i < U[o + 3] + c; i++) {
          const p = order[i] * 3;
          if (bmin[p] < ax) ax = bmin[p]; if (bmin[p + 1] < ay) ay = bmin[p + 1]; if (bmin[p + 2] < az) az = bmin[p + 2];
          if (bmax[p] > bx) bx = bmax[p]; if (bmax[p + 1] > by) by = bmax[p + 1]; if (bmax[p + 2] > bz) bz = bmax[p + 2];
        }
      } else {
        const l = U[o + 3] * 8, r = l + 8;
        ax = Math.min(F[l], F[r]); ay = Math.min(F[l + 1], F[r + 1]); az = Math.min(F[l + 2], F[r + 2]);
        bx = Math.max(F[l + 4], F[r + 4]); by = Math.max(F[l + 5], F[r + 5]); bz = Math.max(F[l + 6], F[r + 6]);
      }
      F[o] = ax; F[o + 1] = ay; F[o + 2] = az; F[o + 4] = bx; F[o + 5] = by; F[o + 6] = bz;
    }
    return { nodes: new Float32Array(buf, 0, used * 8).slice(), order, count: used };
  }

  // Reference traversal (tests and the CPU picker): nearest hit of a ray on a triangle BLAS.
  function intersect(bvh, pos, index, o, d, tMax) {
    const F = bvh.nodes, U = new Uint32Array(F.buffer, F.byteOffset, F.length);
    const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
    let best = tMax == null ? Infinity : tMax, hit = -1;
    const stack = [0];
    const slab = (n) => {
      const q = n * 8;
      let t0 = 0, t1 = best;
      for (let k = 0; k < 3; k++) {
        let a = (F[q + k] - o[k]) * inv[k], b = (F[q + 4 + k] - o[k]) * inv[k];
        if (a > b) { const t = a; a = b; b = t; }
        if (a > t0) t0 = a; if (b < t1) t1 = b;
      }
      return t0 <= t1;
    };
    while (stack.length) {
      const n = stack.pop(), q = n * 8;
      if (!slab(n)) continue;
      const cnt = U[q + 7], lf = U[q + 3];
      if (!cnt) { stack.push(lf, lf + 1); continue; }
      for (let i = lf; i < lf + cnt; i++) {
        const t = bvh.order[i], ia = index[t * 3] * 3, ib = index[t * 3 + 1] * 3, ic = index[t * 3 + 2] * 3;
        const e1 = [pos[ib] - pos[ia], pos[ib + 1] - pos[ia + 1], pos[ib + 2] - pos[ia + 2]];
        const e2 = [pos[ic] - pos[ia], pos[ic + 1] - pos[ia + 1], pos[ic + 2] - pos[ia + 2]];
        const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
        const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
        if (Math.abs(det) < 1e-12) continue;
        const id = 1 / det, s = [o[0] - pos[ia], o[1] - pos[ia + 1], o[2] - pos[ia + 2]];
        const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * id; if (u < 0 || u > 1) continue;
        const qv = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
        const v = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) * id; if (v < 0 || u + v > 1) continue;
        const tt = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) * id;
        if (tt > 1e-7 && tt < best) { best = tt; hit = t; }
      }
    }
    return hit < 0 ? null : { t: best, tri: hit };
  }

  // SAH cost of a built tree (lower = faster to trace): what the tests and the lab report
  function sahCost(bvh) {
    const F = bvh.nodes, U = new Uint32Array(F.buffer, F.byteOffset, F.length);
    const A = (q) => area(F[q + 4] - F[q], F[q + 5] - F[q + 1], F[q + 6] - F[q + 2]);
    const rootA = A(0) || 1; let cost = 0;
    const stack = [0];
    while (stack.length) {
      const n = stack.pop(), q = n * 8, c = U[q + 7];
      if (c) cost += c * A(q) / rootA; else { cost += 1.2 * A(q) / rootA; stack.push(U[q + 3], U[q + 3] + 1); }
    }
    return cost;
  }

  root.PTBVH = { build, buildLBVH, triangleBoxes, intersect, sahCost };
})(typeof window !== 'undefined' ? window : globalThis);
