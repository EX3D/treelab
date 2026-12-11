/* ─── render/flowerheads.js — the terrain's flower HEADS past the first five: meadow species (chamomile, golden marguerite, blue spike, thistle, mallow) and border species (foxglove, delphinium, Russian sage), waterside (iris, cattail, common reed). window.FlowerHeads
 *
 *   render/greenery.js geo('fhead#V') builds V 0–4 itself and hands V ≥ 5 here with its card helpers (unit plant: y up, the stem's top
 *   at ~1, bending to x 0.08 — render/greenery.js fstem); colours come from the placement (vertex colour × the white petal photo).
 *   Split out of greenery.js (2026-11-12, over 600 lines) when the border species came.
 */
(function (root) {
  'use strict';
  // V: the variant · H: greenery's helpers { petal, topCard, cardLeaf, quadStrip, stem, R } (they write into geo()'s own buffers)
  function build(V, H) {
    const { petal, topCard, cardLeaf, quadStrip, R } = H;
    // (2026-11-25, owner: "waterside cattails are not textured"): straps and stems on the atlas's photographed BLADE (its alpha cuts the
    // edges), tinted by c0 → c1 root → tip — was a flat vertex colour
    const cardRows = H.cardRows || ((rows, slot, c0, c1) => quadStrip(rows, c0, c1)), blade = (rows, c0, c1) => cardRows(rows, 'blade', c0, c1);
      // ── MEADOW SPECIES (owner 2026-11-12: meadow families after the meadow ecotopes of a commercial scan library — reinterpreted with our
      //    own cards, nothing of theirs): chamomile, golden marguerite, viper's bugloss / bellflower spike, thistle, mallow / cranesbill
      if (V === 5) {                          // CHAMOMILE: a small daisy — 13 short white petals bent down round a tall yellow dome
        const n = 13, off = R() * 6.283;
        for (let k = 0; k < n; k++) petal(0.08, 1.03, 0, off + k / n * 6.283 + (R() - 0.5) * 0.15, 0.02, 0.045 + 0.01 * R(), 0.9, -0.25 - 0.25 * R(), 0.1, 'petalw');
        topCard(0.08, 1.045, 0, 0.024, 'eye', R() * 6.283, 0.6); topCard(0.08, 1.052, 0, 0.016, 'eye', R() * 6.283, 0.6);
      }
      else if (V === 6) {                          // GOLDEN MARGUERITE: a daisy's flat star in yellow (the white petals tinted: colour below)
        const n = 21, off = R() * 6.283;
        for (let k = 0; k < n; k++) petal(0.08, 1.03, 0, off + k / n * 6.283 + (R() - 0.5) * 0.1, 0.024, 0.07 + 0.015 * R(), 0.75, 0.05 + 0.08 * R(), 0.2, 'petalw');
        topCard(0.08, 1.036, 0, 0.03, 'eye', R() * 6.283, 0.45);
      }
      else if (V === 7) {                          // BLUE SPIKE (viper's bugloss, bellflower): florets up the top third of the stem
        for (let k = 0; k < 14; k++) {
          const t = k / 13, y = 0.72 + t * 0.32, a = k * 2.4 + R() * 0.5, r = 0.035 * (1 - t * 0.6);
          petal(0.08 * (1 - t) + 0.08 * t, y, 0, a, 0.006, r + 0.02, 1.4, 0.6 + 0.3 * R(), -0.2, 'petals');
        }
      }
      else if (V === 8) {                          // THISTLE: a green spiny bulb under an upright purple brush
        for (let k = 0; k < 18; k++) petal(0.08, 1.0, 0, k * 0.349 + R() * 0.3, 0.012, 0.04 + 0.012 * R(), 0.5, 1.15 + 0.3 * (R() - 0.5), 0.05, 'petals');
        for (let k = 0; k < 10; k++) petal(0.08, 0.975, 0, k * 0.628 + R() * 0.4, 0.004, 0.035, 0.9, 0.35 + 0.3 * R(), -0.15, 'dandleaf2');
      }
      else if (V === 9) {                          // MALLOW / CRANESBILL: five broad notched petals, a shallow pink cup
        const off = R() * 6.283;
        for (let k = 0; k < 5; k++) petal(0.08, 1.02, 0, off + k * 1.2566 + (R() - 0.5) * 0.15, 0.008, 0.05 + 0.01 * R(), 2.3, 0.45 + 0.15 * R(), -0.05, 'petalw');
        topCard(0.08, 1.026, 0, 0.012, 'eye', R() * 6.283, 0.3);
      }

      // ── BORDER SPECIES (owner 2026-11-12, a cottage-garden border after the reference garden): tall spikes over leafy rosettes and a
      //    silvery clump — foxglove, delphinium, Russian sage. Their heights are the placement's (render/greenery.js: × 3.4 · 3.8 · 2.4)
      else if (V === 10) {                                           // FOXGLOVE: a rosette of broad leaves; bells hang on ONE side of the top half
        for (let k = 0; k < 7; k++) cardLeaf(k * 0.9 + R() * 0.4, 0.2 + 0.06 * R(), 0.05, 'dock');
        const a0 = R() * 6.283;
        for (let k = 0; k < 22; k++) {
          const t = k / 21, y = 0.5 + t * 0.52, cx = 0.08 * y * y, a = a0 + (R() - 0.5) * 1.5, sz = 1 - t * 0.65;
          for (let j = 0; j < 3; j++) petal(cx, y, 0, a + (j - 1) * 0.55, 0.004, 0.052 * sz, 1.5, -0.55 - 0.2 * R(), -0.12, 'petalw');
        }
      }
      else if (V === 11) {                                           // DELPHINIUM: a dense spike of open florets all round the top half
        for (let k = 0; k < 6; k++) cardLeaf(k * 1.05 + R() * 0.4, 0.16 + 0.05 * R(), 0.06, 'dock');
        for (let k = 0; k < 34; k++) {
          const t = k / 33, y = 0.46 + t * 0.6, cx = 0.08 * y * y, a = k * 2.39996 + R() * 0.4, sz = 1 - t * 0.55;
          petal(cx, y, 0, a, 0.006, 0.034 * sz + 0.006, 1.9, 0.2 + 0.2 * R(), 0.02, 'petalw');
          petal(cx, y, 0, a + 1.4, 0.006, 0.03 * sz + 0.006, 1.9, 0.1 + 0.2 * R(), 0.02, 'petalw');
        }
      }
      else if (V === 12) {                                           // RUSSIAN SAGE: a clump of thin silvery stems fanning out, lavender spikes on them
        const n = 9;
        for (let k = 0; k < n; k++) {
          const az = k * 2.39996 + R() * 0.5, lean = 0.12 + 0.3 * R(), h = 0.75 + 0.3 * R(), ux = Math.cos(az), uz = Math.sin(az), w = 0.0045, rows = [];
          for (let i = 0; i <= 4; i++) { const t = i / 4, d = Math.sin(lean) * h * t * (0.6 + 0.4 * t), y = Math.cos(lean) * h * t; rows.push([[ux * d - uz * w, y, uz * d + ux * w], [ux * d + uz * w, y, uz * d - ux * w]]); }
          quadStrip(rows, [0.36, 0.42, 0.34], [0.55, 0.6, 0.52]);
          for (let f = 0; f < 9; f++) {
            const t = 0.45 + 0.55 * f / 8, d = Math.sin(lean) * h * t * (0.6 + 0.4 * t), y = Math.cos(lean) * h * t;
            petal(ux * d, y, uz * d, az + f * 2.4, 0.003, 0.022 + 0.008 * R(), 1.4, 0.5 + 0.4 * R(), -0.05, 'petalw');
          }
        }
      }
      // ── WATERSIDE + SHADE (2026-11-12, after the reference garden): yellow flag iris, cattail, hosta — their colours in their vertices
      else if (V === 13) {                                           // YELLOW FLAG IRIS: a fan of tall sword leaves, a flower of three falls and three standards
        const strap = (a, h, w, bend, c0, c1) => { const ux = Math.cos(a), uz = Math.sin(a), rows = []; for (let i = 0; i <= 5; i++) { const t = i / 5, d = bend * t * t, ww = w * (1 - 0.45 * t); rows.push([[ux * d - uz * ww, h * t, uz * d + ux * ww], [ux * d + uz * ww, h * t, uz * d - ux * ww]]); } blade(rows, c0, c1); };
        for (let k = 0; k < 9; k++) strap(k * 0.7 + R() * 0.3, 0.75 + 0.3 * R(), 0.034, 0.12 + 0.18 * R(), [0.62, 0.7, 0.58], [0.95, 1, 0.9]);
        const fx = 0.08, fy = 1.0, a0 = R() * 6.283;
        for (let k = 0; k < 3; k++) { petal(fx, fy, 0, a0 + k * 2.094, 0.01, 0.075, 1.6, -0.5, 0.25, 'petalw'); petal(fx, fy + 0.01, 0, a0 + 1.047 + k * 2.094, 0.006, 0.05, 1.1, 1.1, 0.0, 'petalw'); }
      }
      else if (V === 14) {                                           // CATTAIL (bulrush): tall arching straps, a stiff stem with its brown velvet spike
        const strap = (a, h, w, bend) => { const ux = Math.cos(a), uz = Math.sin(a), rows = []; for (let i = 0; i <= 6; i++) { const t = i / 6, d = bend * t * t, ww = w * (1 - 0.4 * t); rows.push([[ux * d - uz * ww, h * t - bend * 0.3 * t * t * t, uz * d + ux * ww], [ux * d + uz * ww, h * t - bend * 0.3 * t * t * t, uz * d - ux * ww]]); } blade(rows, [0.6, 0.66, 0.5], [0.92, 0.95, 0.82]); };
        for (let k = 0; k < 11; k++) strap(k * 0.57 + R() * 0.3, 0.7 + 0.35 * R(), 0.02, 0.1 + 0.25 * R());
        const sx = 0.05, rows = []; for (let i = 0; i <= 4; i++) { const t = i / 4; rows.push([[sx * t * t - 0.006, t * 1.05, 0], [sx * t * t + 0.006, t * 1.05, 0]]); } blade(rows, [0.7, 0.72, 0.55], [0.85, 0.82, 0.62]);
        for (let s = 0; s < 3; s++) { const a = s * 1.047, ca = Math.cos(a), sa = Math.sin(a), w = 0.016, r2 = []; for (let i = 0; i <= 3; i++) { const t = i / 3, y = 0.8 + t * 0.17, ww = w * Math.sin(Math.PI * (0.15 + 0.7 * t)) + 0.006; r2.push([[sx * 0.64 - ca * ww * 1.5, y, -sa * ww * 1.5], [sx * 0.64 + ca * ww * 1.5, y, sa * ww * 1.5]]); } cardRows(r2, 'bladedry', [0.42, 0.27, 0.15], [0.5, 0.33, 0.18]); }   // (the velvet spike: the dry blade photo, dark brown)
      }
      else if (V === 15) {                                           // HOSTA: a low mound of broad ribbed leaves, a few pale lilac flower stalks
        for (let k = 0; k < 11; k++) cardLeaf(k * 0.571 + R() * 0.3, 0.32 + 0.08 * R(), 0.12 + 0.06 * R(), 'dock');
        for (let s = 0; s < 2; s++) { const a = R() * 6.283; for (let k = 0; k < 7; k++) petal(Math.cos(a) * 0.05, 0.62 + k * 0.05, Math.sin(a) * 0.05, a + k * 2.4, 0.004, 0.03, 1.2, -0.3, 0.0, 'petalw'); }
      }
      // COMMON REED (Phragmites australis; 2026-11-25, owner: "add some phragmites australis to the mix"): a clump of tall culms, each with
      // long grey-green leaves standing off it on alternate sides and drooping at the tips, a feathery plume nodding at the top — straw to
      // silver-mauve (the placement tints it). Unit plant: ~1 tall (render/greenery.js flSize: 1.6 – 3 m)
      else if (V === 16) {
        const n = 6 + Math.floor(R() * 3);
        for (let k = 0; k < n; k++) {
          const az = k * 2.39996 + R() * 0.6, rr = 0.03 + 0.05 * R(), bx = Math.cos(az) * rr, bz = Math.sin(az) * rr, h = 0.78 + 0.25 * R(), lean = 0.05 + 0.08 * R(), lx = Math.cos(az) * lean, lz = Math.sin(az) * lean;
          const at = (t) => [bx + lx * t * t, h * t, bz + lz * t * t], w = 0.0045, rows = [];
          for (let i = 0; i <= 5; i++) { const t = i / 5, p = at(t), ww = w * (1 - 0.5 * t); rows.push([[p[0] - Math.sin(az) * ww, p[1], p[2] + Math.cos(az) * ww], [p[0] + Math.sin(az) * ww, p[1], p[2] - Math.cos(az) * ww]]); }
          blade(rows, [0.62, 0.62, 0.48], [0.8, 0.78, 0.6]);                            // the culm, yellowing green
          for (let j = 0; j < 6; j++) {                                                 // the leaves: off the culm, alternate sides, drooping
            const t = 0.12 + j * 0.12 + 0.04 * R(), p = at(t), a = az + (j % 2 ? 1.6 : -1.6) + (R() - 0.5) * 0.8, ux = Math.cos(a), uz = Math.sin(a), len = 0.2 + 0.1 * R() - j * 0.012, lw2 = 0.014, lr = [];
            for (let i = 0; i <= 5; i++) { const s = i / 5, d = len * s, y = p[1] + len * (0.55 * s - 0.75 * s * s), ww = lw2 * Math.sin(Math.PI * Math.min(1, 0.15 + s * 0.95)) + 0.002; lr.push([[p[0] + ux * d - uz * ww, y, p[2] + uz * d + ux * ww], [p[0] + ux * d + uz * ww, y, p[2] + uz * d - ux * ww]]); }
            blade(lr, [0.55, 0.62, 0.52], [0.78, 0.84, 0.68]);
          }
          if (R() < 0.82) {                                                             // the plume: three crossed cards of the seed plume, nodding
            const top = at(1), ph = 0.13 + 0.05 * R(), pw = ph * 0.12, nod = 0.04 + 0.05 * R();   // (slender: a wide card of the plume photo read as a fern frond)
            for (let c = 0; c < 3; c++) { const a = az + c * 1.047, ca = Math.cos(a), sa = Math.sin(a), pr = [];
              for (let i = 0; i <= 3; i++) { const s = i / 3, ww = pw * Math.sin(Math.PI * (0.12 + 0.76 * s)) + 0.002, ox = top[0] + Math.cos(az) * nod * s * s, oz = top[2] + Math.sin(az) * nod * s * s, y = top[1] - 0.02 + ph * s - nod * 0.4 * s * s * s;
                pr.push([[ox - ca * ww, y, oz - sa * ww], [ox + ca * ww, y, oz + sa * ww]]); }
              cardRows(pr, c ? 'plume2' : 'plume', [0.86, 0.8, 0.74], [1.05, 1, 0.92]); }
          }
        }
      }
      else return false;
    return true;
  }
  root.FlowerHeads = { build };
})(typeof window !== 'undefined' ? window : globalThis);
