/* ─── render/impatlas.js — impostor atlases in GPU block compression (DXT5 / BC3): a quarter of the memory, same frames. window.ImpAtlas
 *
 *   Why (2026-12-06, docs/ROADMAP-impostors.md): a baked shape (render/treeimpostor.js) was two RGBA8 atlases + mips — 8 bytes a texel,
 *   ~19 MB a shape on a workstation (12 × 12 frames of 112 px), and a shape past 'trees.impMB' stays GEOMETRY (its plants keep their
 *   polygon levels): in a big world memory turned into triangles. Block compression is 1 byte a texel (DXT5), read by the GPU as is.
 *   Plain data in, plain data out (docs/SANDBOX-CONTRACT.md): RGBA8 pixels → { levels: [{ data, width, height }], format } — no three.js,
 *   no Store, no Quality; render/treeimpostor.js is the adapter (and a worker runs `encodeAtlas` off the page: render/impatlasworker.js).
 *     plan({ N, res, format })      bytes of one shape (both atlases + mips) — the cache budget and the ledger read it (the cost model)
 *     mipChain(px, S)               box-filtered levels down to the last one DXT allows (a multiple of 4 wide)
 *     encodeDXT5(px, w, h, mode)    16 texels → 16 bytes: alpha block (8 levels between two 8-bit ends) + colour block (565 ends, 4 levels)
 *     decodeDXT5(data, w, h)        the GPU's reading of it (tests, the error number)
 *     packNormal(px)                the normal atlas (nx, ny, depth, coverage) → (nx, ny, 0, depth): depth into the ALPHA block, the
 *                                   precise one (the parallax step reads it); coverage is read from the albedo atlas instead
 *     encodeAtlas(albPx, nrmPx, S)  both atlases, every level — what the worker does
 *   Formats: 'dxt5' (desktop: WEBGL_compressed_texture_s3tc + _srgb for the albedo) | 'rgba8' (as before: phones, no extension).
 */
(function (root) {
  'use strict';

  // ── the cost model ─────────────────────────────────────────────────────────────────────────────────────────────
  // the levels DXT can hold: each a multiple of 4 wide (WebGL: a level > 0 must be a multiple of 4, or 1 / 2)
  function levelSizes(S) { const out = [S]; let s = S; while (s % 8 === 0 && s / 2 >= 4) { s /= 2; out.push(s); } return out; }
  function plan(o) {
    const S = o.N * o.res, fmt = o.format || 'rgba8';
    if (fmt === 'dxt5') { const L = levelSizes(S), texels = L.reduce((a, s) => a + s * s, 0); return { S, levels: L.length, bytes: texels * 2, perTexel: 1, format: fmt }; }
    return { S, levels: Math.floor(Math.log2(S)) + 1, bytes: Math.round(S * S * 4 * 2 * 1.34), perTexel: 4, format: 'rgba8' };
  }
  const mbOf = (o) => plan(o).bytes / 1048576;

  // ── mips (a 2 × 2 box: the atlases are dilated, so empty texels already hold their neighbours' colour) ──────────────
  function half(px, S) {
    const h = S >> 1, out = new Uint8Array(h * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) {
      const a = ((2 * y) * S + 2 * x) * 4, b = a + 4, c = a + S * 4, d = c + 4, o = (y * h + x) * 4;
      for (let k = 0; k < 4; k++) out[o + k] = (px[a + k] + px[b + k] + px[c + k] + px[d + k] + 2) >> 2;
    }
    return out;
  }
  function mipChain(px, S) {
    const L = levelSizes(S), out = [{ data: px, width: S, height: S }];
    for (let i = 1; i < L.length; i++) { const p = out[i - 1]; out.push({ data: half(p.data, p.width), width: L[i], height: L[i] }); }
    return out;
  }

  // ── DXT5 ───────────────────────────────────────────────────────────────────────────────────────────────────────
  const to565 = (r, g, b) => ((r * 31 + 127) / 255 << 11) | ((g * 63 + 127) / 255 << 5) | ((b * 31 + 127) / 255);
  const r5 = (c) => { const v = (c >> 11) & 31; return (v << 3) | (v >> 2); };
  const g6 = (c) => { const v = (c >> 5) & 63; return (v << 2) | (v >> 4); };
  const b5 = (c) => { const v = c & 31; return (v << 3) | (v >> 2); };
  const BLK = new Uint8Array(64), PAL = new Int32Array(12);
  // one 4 × 4 block of RGBA (BLK) → 16 bytes at out[o]
  function block(out, o) {
    // alpha: 8 levels between max and min (a0 > a1 mode)
    let amin = 255, amax = 0;
    for (let i = 0; i < 16; i++) { const a = BLK[i * 4 + 3]; if (a < amin) amin = a; if (a > amax) amax = a; }
    out[o] = amax; out[o + 1] = amin;
    let bits = 0, nb = 0, p = o + 2;
    for (let i = 0; i < 16; i++) {
      let idx = 0;
      if (amax > amin) { const k = Math.round((BLK[i * 4 + 3] - amin) * 7 / (amax - amin)); idx = k === 7 ? 0 : k === 0 ? 1 : 8 - k; }
      bits |= idx << nb; nb += 3;
      while (nb >= 8) { out[p++] = bits & 255; bits >>>= 8; nb -= 8; }
    }
    // colour: the box's diagonal, turned by the covariance's signs, inset by a 16th; ends in 565
    let r0 = 255, g0 = 255, b0 = 255, r1 = 0, g1 = 0, b1 = 0, mr = 0, mg = 0, mb = 0;
    for (let i = 0; i < 16; i++) { const r = BLK[i * 4], g = BLK[i * 4 + 1], b = BLK[i * 4 + 2]; mr += r; mg += g; mb += b; if (r < r0) r0 = r; if (g < g0) g0 = g; if (b < b0) b0 = b; if (r > r1) r1 = r; if (g > g1) g1 = g; if (b > b1) b1 = b; }
    mr /= 16; mg /= 16; mb /= 16;
    let crg = 0, crb = 0, cgb = 0;
    for (let i = 0; i < 16; i++) { const r = BLK[i * 4] - mr, g = BLK[i * 4 + 1] - mg, b = BLK[i * 4 + 2] - mb; crg += r * g; crb += r * b; cgb += g * b; }
    // the widest channel sets the direction; the others follow it or run against it
    const wr = r1 - r0, wg = g1 - g0, wb = b1 - b0;
    if (wr >= wg && wr >= wb) { if (crg < 0) { const t = g0; g0 = g1; g1 = t; } if (crb < 0) { const t = b0; b0 = b1; b1 = t; } }
    else if (wg >= wb) { if (crg < 0) { const t = r0; r0 = r1; r1 = t; } if (cgb < 0) { const t = b0; b0 = b1; b1 = t; } }
    else { if (crb < 0) { const t = r0; r0 = r1; r1 = t; } if (cgb < 0) { const t = g0; g0 = g1; g1 = t; } }
    const ins = (lo, hi) => { const d = (hi - lo) / 16; return [Math.max(0, Math.min(255, Math.round(lo + d))), Math.max(0, Math.min(255, Math.round(hi - d)))]; };
    [r0, r1] = ins(r0, r1); [g0, g1] = ins(g0, g1); [b0, b1] = ins(b0, b1);
    let c0 = to565(r1, g1, b1), c1 = to565(r0, g0, b0);
    if (c0 < c1) { const t = c0; c0 = c1; c1 = t; }
    out[o + 8] = c0 & 255; out[o + 9] = c0 >> 8; out[o + 10] = c1 & 255; out[o + 11] = c1 >> 8;
    if (c0 === c1) { out[o + 12] = out[o + 13] = out[o + 14] = out[o + 15] = 0; return; }
    PAL[0] = r5(c0); PAL[1] = g6(c0); PAL[2] = b5(c0); PAL[3] = r5(c1); PAL[4] = g6(c1); PAL[5] = b5(c1);
    for (let k = 0; k < 3; k++) { PAL[6 + k] = (2 * PAL[k] + PAL[3 + k] + 1) / 3 | 0; PAL[9 + k] = (PAL[k] + 2 * PAL[3 + k] + 1) / 3 | 0; }
    let w = 0;
    for (let i = 15; i >= 0; i--) {
      const r = BLK[i * 4], g = BLK[i * 4 + 1], b = BLK[i * 4 + 2];
      let best = 0, bd = 1e9;
      for (let j = 0; j < 4; j++) { const dr = r - PAL[j * 3], dg = g - PAL[j * 3 + 1], db = b - PAL[j * 3 + 2], d = dr * dr + dg * dg + db * db; if (d < bd) { bd = d; best = j; } }
      w = (w << 2) | best;                                      // (PAL order c0, c1, ⅔c0+⅓c1, ⅓c0+⅔c1 = DXT's indices 0 1 2 3)
    }
    out[o + 12] = w & 255; out[o + 13] = (w >>> 8) & 255; out[o + 14] = (w >>> 16) & 255; out[o + 15] = (w >>> 24) & 255;
  }
  function encodeDXT5(px, w, h) {
    const bw = Math.max(1, (w + 3) >> 2), bh = Math.max(1, (h + 3) >> 2), out = new Uint8Array(bw * bh * 16);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
        const sx = Math.min(w - 1, bx * 4 + x), sy = Math.min(h - 1, by * 4 + y), s = (sy * w + sx) * 4, d = (y * 4 + x) * 4;
        BLK[d] = px[s]; BLK[d + 1] = px[s + 1]; BLK[d + 2] = px[s + 2]; BLK[d + 3] = px[s + 3];
      }
      block(out, (by * bw + bx) * 16);
    }
    return out;
  }
  function decodeDXT5(data, w, h) {
    const bw = Math.max(1, (w + 3) >> 2), out = new Uint8Array(w * h * 4), A = new Int32Array(8), C = new Int32Array(16);
    for (let by = 0; by < (h + 3) >> 2; by++) for (let bx = 0; bx < bw; bx++) {
      const o = (by * bw + bx) * 16, a0 = data[o], a1 = data[o + 1];
      A[0] = a0; A[1] = a1;
      for (let i = 2; i < 8; i++) A[i] = a0 > a1 ? ((8 - i) * a0 + (i - 1) * a1 + 3) / 7 | 0 : i < 6 ? ((6 - i) * a0 + (i - 1) * a1 + 2) / 5 | 0 : i === 6 ? 0 : 255;
      let lo = data[o + 2] | (data[o + 3] << 8) | (data[o + 4] << 16), hi = data[o + 5] | (data[o + 6] << 8) | (data[o + 7] << 16);
      const c0 = data[o + 8] | (data[o + 9] << 8), c1 = data[o + 10] | (data[o + 11] << 8);
      C[0] = r5(c0); C[1] = g6(c0); C[2] = b5(c0); C[4] = r5(c1); C[5] = g6(c1); C[6] = b5(c1);
      for (let k = 0; k < 3; k++) { C[8 + k] = (2 * C[k] + C[4 + k] + 1) / 3 | 0; C[12 + k] = (C[k] + 2 * C[4 + k] + 1) / 3 | 0; }
      let wv = (data[o + 12] | (data[o + 13] << 8) | (data[o + 14] << 16) | (data[o + 15] << 24)) >>> 0;
      for (let i = 0; i < 16; i++) {
        const x = bx * 4 + (i & 3), y = by * 4 + (i >> 2), ai = i < 8 ? (lo >> (3 * i)) & 7 : (hi >> (3 * (i - 8))) & 7, ci = (wv >>> (2 * i)) & 3;
        if (x >= w || y >= h) continue;
        const d = (y * w + x) * 4; out[d] = C[ci * 4]; out[d + 1] = C[ci * 4 + 1]; out[d + 2] = C[ci * 4 + 2]; out[d + 3] = A[ai];
      }
    }
    return out;
  }
  // (nx, ny, depth, coverage) → (nx, ny, 0, depth): in place
  function packNormal(px) { for (let i = 0; i < px.length; i += 4) { px[i + 3] = px[i + 2]; px[i + 2] = 0; } return px; }
  // both atlases, every level: { alb: [levels], nrm: [levels], bytes }
  function encodeAtlas(albPx, nrmPx, S) {
    const enc = (px) => mipChain(px, S).map((l) => ({ data: encodeDXT5(l.data, l.width, l.height), width: l.width, height: l.height }));
    const alb = enc(albPx), nrm = enc(packNormal(nrmPx));
    return { alb, nrm, bytes: alb.concat(nrm).reduce((b, l) => b + l.data.byteLength, 0) };
  }
  // mean absolute error per channel over the texels a mask keeps (the tests' and the lab's number)
  function error(a, b, mask) {
    const e = [0, 0, 0, 0]; let n = 0;
    for (let i = 0; i < a.length; i += 4) { if (mask && !mask(i)) continue; n++; for (let k = 0; k < 4; k++) e[k] += Math.abs(a[i + k] - b[i + k]); }
    return e.map((v) => v / Math.max(1, n));
  }

  root.ImpAtlas = { plan, mbOf, levelSizes, mipChain, encodeDXT5, decodeDXT5, packNormal, encodeAtlas, error };
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : globalThis);
