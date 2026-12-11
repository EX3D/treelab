/* ─── render/grassfield.js — ONE placement of every grass tuft for every renderer: the lawn's field map + the tuft hash, in JS and GLSL. window.GrassField
 *
 *   A lawn's FIELD MAP (one RGBA8 texel per 'grass.fieldCell' mm, ≤ 'grass.fieldMax' texels a side), baked once per lawn edit:
 *     R  0 = no grass (outside the outline, in a hole: cut-outs, water) · 1…255 = grass, (R − 1) / 254 = the bump field (× lw.bumps mm)
 *     G  dryness 0…1 · B  clumps (0.35 + B × 1.6, height ×) · A  hue drift (A × 2 − 1)
 *   CLEARINGS (clearAround): the weeds a chunk places (render/greenery.js) shorten the grass round them — B lowered in the map AND
 *   the atlas texture, from the baked value (m.B0: idempotent, chunks rebuilt never stack it); a weedy lawn always reads B (use.clump).
 *   EDGES (growAround): the reverse — the grass grows TALLER in a band along walls, slab edges, columns and tree trunks (where the
 *   mower does not reach), from the pre-edge value (m.G0) into B and the clearings' base B0; the obstacles' signature skips repeats.
 *   The mask is scanline-filled; the noise fields (render/greenery.js) are sampled every ~100 mm and interpolated INTO the bytes —
 *   so the GPU (texelFetch) and the JS twin read the very same values. All lawns share one atlas texture (atlas(THREE)).
 *   TUFT i of a chunk: u32 hash (lowbias32) of (chunk seed + i × golden), then 5 more draws — identical in JS (Math.imul) and
 *   GLSL ES 3.0 (uint): x, y in the chunk, lean, turn, height, colour. The first n of a chunk are an even thinning of it.
 *   Live view (WebGL): a chunk is a Mesh of an InstancedBufferGeometry — the level's tuft shared, instanceCount tufts, the chunk's
 *   and lawn's numbers as ONE-element instanced attributes (divisor ∞, attrs()) — the vertex shader (GLSL) places each tuft:
 *   no per-tuft CPU work, no instance buffers; thinning / budget = instanceCount. Any material that includes GLSL + calls
 *   gfTuft() draws grass chunks right (the live material, the overlay masks, the depth pass); other meshes read gfC.z < 2.
 *   CELLS: a chunk's tufts are drawn by S × S cells (one Mesh each, its own bounding sphere: three.js culls a chunk half in view
 *   cell by cell — measured: one mesh a chunk drew 50 % more triangles). A cell draws the LIST of its live tuft numbers (gfI,
 *   one float a tuft, from tuft(): off-lawn and dry gaps left out), gfA.z < 0 says so; without a list the instance number is it.
 *   BLADE TYPES: textures/grass/blades.jpg + blades_mat.jpg (dev/mkgrassatlas.py, the owner's blade strips: 8 slots — colour as a
 *   ratio, gloss, light through). A tuft's type is one more draw: a dry tuft (draw < dryness) takes the 'dry' slot (4), else one of
 *   the lawn's up to 4 slots (packed in gfF.z; lw.types). blades(THREE) = the shared atlas uniforms (a neutral texel until they load).
 *   P3 (POLYLINES ONLY, 2026-11-29): the A / B bytes below are BAKED FROM THE TERRAIN'S FIELD (fieldTexels — model/terrainfield.js), not
 *   decoded from e.paint; the format is the same, so every reader is unchanged. P5 (2026-12-05): the brush makes polylines (strokes,
 *   model/terrainshape.js) — no painted grid is read or written any more; the paragraphs below name the byte layout the field bakes.
 *   PAINT (the terrain painter, js/modeler/terrainpaint.js): e.paint = { x0, y0, cell (mm), nx, ny, a, b } — two byte maps in the
 *   world (≤ 512² texels, 200 mm): a = R density 0…1 · G height × (128 = 1) · B blade type (0–7, 255 = the lawn's) · A GROUND (GROUNDS:
 *   (low 4 bits; the high 4 = a painted greenery LOOK, render/greenery.js LOOKS order + 1, 0 = the terrain's own — lookAt)
 *   0 the terrain's grass, 1 dirt, 2 dirt with sticks, 3 fallen leaves, 4 forest floor, 5 gravel, 6 sand, 7 moss, 8 mud — each lets a
 *   share of the grass grow (yield) and has its own look + details: render/terrainground.js, render/greenery.js);
 *   b = RGB colour × (128 = none, γ 2.2) · A its probability. a / b are 'z:' + base64 of the deflated bytes (encode / decode; never a
 *   canvas PNG: it premultiplies alpha and a texel with A = 0 lost its RGB — density 0 everywhere after a reload). Decoded once into
 *   PAINT (or written live by the painter), resampled
 *   onto a grid of 4 × 4 field texels aligned with the field map (prepare packs every map at multiples of 4, so a paint texel's
 *   atlas place is the field texel's / 4: no new attributes) — gfPaintA / gfPaintB. A stroke re-uploads only that texture.
 *   HEIGHTS (the terrain's relief, render/terrainheight.js): e.paint.h = the same world grid as Float32 mm over the terrain's top (encoded
 *   like a / b); H joins the paint entry; m.ph = it on the field-aligned grid, gfHeight a float atlas — a tuft's root is lifted by the
 *   height there, bilinear (heightAt / gfH: the same maths in JS and GLSL), so grass, cards and the tracer's twin stand on the relief.
 *   version(id) moves when a terrain's heights change: its turf solid (model/lawn.js terrain) rebuilds.
 *   Two more draws a tuft: rD (density: rD ≥ painted density → no tuft) and rP (rP < probability → the colour ×). Painted-out
 *   tufts stay in the cell lists (cellLists ignores paint): a density stroke rebuilds nothing, the GPU collapses them.
 *   LOD WITHOUT STEPS (owner 2026-10-28: the rings showed as bands, from above as squares): a tuft is kept by its RANK among its chunk's
 *   level-0 tufts (its number / gfF.w) against a smooth curve of its own distance — (near / 2d)², 1 inside near / 2 — so the density falls
 *   continuously (floored at 1/16, the far ring's own); the survivors widen (1 / √density, ≤ 2.5) to keep the cover. A chunk's level only
 *   bounds what it holds: the mid ring (¼) starts at near, where the curve is ¼; the far ring (1/16) at mid ≥ 2 × near, where it is ≤ 1/16
 *   (a level's own lighter tuft changed the cover — squares from above — so every level draws the near tuft). BILLBOARDS fade in from
 *   near to 2 × near (cards: gfB.w < 0,
 *   render/grasscards.js): a card is kept while rank × cover < density × the mix, a blade while rank < density × (1 − 0.6 mix).
 *   A card faces the camera fully and turns with its ELEVATION: upright on its root seen level (a strip of blades), flat and square,
 *   centred on its root seen from above (tufts seen from above) — gfCardOut = 1 + elevation for the fragment's blend.
 *   gfLod = (near m, card cover, cards only, on): one shared uniform, set by render/grass.js tick. CARDS ONLY ('grass.cardsOnly', the
 *   Billboards preset — render/grassprefs.js, Auto on phones): every ring draws cards, full mix from the camera out (no blades).
 *   Path tracer / SSGI's WebGPU build: tuft() — the same tuft, on the CPU, into instance matrices (render/grass.js buildChunk).
 */
(function (root) {
  'use strict';
  const MMm = 0.001, GOLD = 0x9E3779B9, STEP = 0x68E31DA4;
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  function hash(x) { x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16; return x >>> 0; }
  // the chunk's seed: its cell and the lawn's own seed
  const seedOf = (lw, ch) => hash(((Math.imul(ch.ix, 73856093) ^ Math.imul(ch.iy, 19349663) ^ Math.imul(lw.seed | 0, 0x27d4eb2d) ^ 0x5bd1e995) >>> 0));

  // ── the field map ──────────────────────────────────────────────────────────────────────────────────────────────────────
  const MAPS = new Map();          // lawn id → { sig, map }
  function sigOf(lw) {
    const e = lw.e;
    return JSON.stringify([e.pts, lw.holes || [], lw.dry, lw.dryScale, lw.bumps, lw.clump, lw.hue, lw.seed, [lw.weeds, lw.dandelions, lw.tussocks, lw.seedheads, lw.ferns, lw.herbs, lw.sedges, lw.shrubs].join(), anchorSig(lw.e), +lw.e.subdiv || 0, Q('grass.fieldCell', 50), Q('grass.fieldMax', 2048)]);
  }
  // even-odd scanline fill of polygon P at row centre y: texels whose centre lies inside get v
  function fillRow(P, y, x0, cell, nx, row, data, v) {
    const xs = [];
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > y) !== (b.y > y)) xs.push((b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x); }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - x0) / cell - 0.5)), i1 = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / cell - 0.5));
      for (let i = i0; i <= i1; i++) data[(row * nx + i) * 4] = v;
    }
  }
  function bake(lw) { const st = bakeSteps(lw, 1); for (const f of st) f(); return st.result; }
  // THE BAKE IN STEPS (2026-11-26, the beach cottage — docs/PERF-walk-cottage-2026-11-25.md: its 120 × 122 m lawn's map was ~0.5 s inside
  // ONE build task, part of a 1.7 s frozen frame): the bake cut into n row bands per phase (outline → noise fields → texels → holes), so
  // View3D's progressive build can run them as small tasks (render/grass.js prepTasks). → the functions, to call in order; the last puts
  // the map where map() finds it when opts.store (same signature: no bake there) and leaves it on steps.result.
  function bakeSteps(lw, n, opts) {
    n = Math.max(1, n | 0); opts = opts || {};
    const e = lw.e, P = e.pts, G = root.GREENERY, S = {}, steps = [];
    const band = (b, len) => [Math.floor(b * len / n), Math.floor((b + 1) * len / n)];
    steps.push(() => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
      const max = Math.max(2, Q('grass.fieldMax', 2048)), cell = Math.max(Q('grass.fieldCell', 50), (x1 - x0) / max, (y1 - y0) / max);
      const nx = Math.max(2, Math.ceil((x1 - x0) / cell)), ny = Math.max(2, Math.ceil((y1 - y0) / cell));
      // the noise fields on a coarse grid (~100 mm), bilinear into every grass texel; a field the lawn does not use is skipped
      const weedy = ['weeds', 'dandelions', 'tussocks', 'seedheads', 'ferns', 'herbs', 'sedges', 'shrubs'].some((k) => +lw[k] > 0);
      const use = { bump: lw.bumps > 0, dry: lw.dry > 0, clump: lw.clump > 0 || weedy, hue: !!lw.hue };
      const s = Math.max(1, Math.round(100 / cell)), cx = Math.ceil(nx / s) + 1, cy = Math.ceil(ny / s) + 1, F = {};
      for (const k of Object.keys(use)) if (use[k] && G) F[k] = new Float32Array(cx * cy);
      Object.assign(S, { x0, y0, cell, nx, ny, data: new Uint8Array(nx * ny * 4), use, s, cx, cy, F });
    });
    // (the holes are cut at the END: the map as it is without them is kept — `full` — so a hole that moves is patched in place: rehole)
    for (let b = 0; b < n; b++) steps.push(() => { const [r0, r1] = band(b, S.ny); for (let r = r0; r < r1; r++) fillRow(P, S.y0 + (r + 0.5) * S.cell, S.x0, S.cell, S.nx, r, S.data, 1); });
    for (let b = 0; b < n; b++) steps.push(() => {
      const [j0, j1] = band(b, S.cy), { x0, y0, cell, s, cx, F } = S;
      for (const k of Object.keys(F)) {
        const g = F[k];
        for (let j = j0; j < j1; j++) for (let i = 0; i < cx; i++) {
          const x = x0 + (i * s + 0.5) * cell, y = y0 + (j * s + 0.5) * cell;
          g[j * cx + i] = k === 'bump' ? G.bumpAt(lw, x, y) / lw.bumps : k === 'dry' ? G.dryAt(lw, x, y) : k === 'clump' ? G.clumpAt(lw, x, y) : G.hueAt(lw, x, y);
        }
      }
    });
    const B = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
    for (let b = 0; b < n; b++) steps.push(() => {
      const [j0, j1] = band(b, S.ny), { nx, s, cx, F, data } = S;
      const at = (g, i, j) => { const fi = i / s, fj = j / s, a = Math.floor(fi), bb = Math.floor(fj), u = fi - a, v = fj - bb, k = bb * cx + a;
        return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + cx] * (1 - u) + g[k + cx + 1] * u) * v; };
      for (let j = j0; j < j1; j++) for (let i = 0; i < nx; i++) {
        const o = (j * nx + i) * 4; if (!data[o]) continue;
        data[o] = F.bump ? 1 + Math.max(0, Math.min(254, Math.round(at(F.bump, i, j) * 254))) : 1;
        data[o + 1] = F.dry ? B(at(F.dry, i, j)) : 0;
        data[o + 2] = F.clump && lw.clump > 0 ? B((at(F.clump, i, j) - 0.35) / 1.6) : B(0.65 / 1.6);
        data[o + 3] = F.hue ? B((Math.max(-1, Math.min(1, at(F.hue, i, j))) + 1) / 2) : 128;
      }
    });
    steps.push(() => {
      const { x0, y0, cell, nx, ny, data, use } = S, holes = lw.holes || [];
      const full = data.slice();
      for (let r = 0; r < ny; r++) for (const h of holes) if (h && h.length >= 3) fillRow(h, y0 + (r + 0.5) * cell, x0, cell, nx, r, data, 0);
      for (let o = 0; o < data.length; o += 4) if (!data[o]) data[o + 1] = data[o + 2] = data[o + 3] = 0;
      steps.result = { x0, y0, cell, nx, ny, data, full, u: 0, v: 0, use };
      if (opts.store) MAPS.set(lw.e.id, { sig: sigOf(lw), map: steps.result });
    });
    return steps;
  }
  // a lawn's map is baked and current (render/grass.js prepTasks skips it)
  const mapReady = (lw) => { const c = MAPS.get(lw.e.id); return !!(c && c.sig === sigOf(lw)); };
  // HOLES CHANGED (a column moved, a wall drawn on the lawn): the map patched inside box (mm { x0, y0, x1, y1 }) — every texel there as
  // it is without holes, then the new holes cut — in the map (the JS twin, the tracer) and in this three.js' live atlas. Nothing is
  // baked again (a 60 × 55 m lawn's bake: ~145 ms and every chunk dropped). → false when this map cannot be patched (bake it).
  function rehole(THREE, lw, holes, box) {
    const m = lw.gf; if (!m || !m.data || !m.full) return false;
    const i0 = Math.max(0, Math.floor((box.x0 - m.x0) / m.cell)), i1 = Math.min(m.nx - 1, Math.ceil((box.x1 - m.x0) / m.cell));
    const j0 = Math.max(0, Math.floor((box.y0 - m.y0) / m.cell)), j1 = Math.min(m.ny - 1, Math.ceil((box.y1 - m.y0) / m.cell));
    const D = m.data, F = m.full;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) { const o = (j * m.nx + i) * 4; D[o] = F[o]; D[o + 1] = F[o + 1]; D[o + 2] = F[o + 2]; D[o + 3] = F[o + 3]; if (m.G0) m.G0[o >> 2] = F[o + 2]; if (m.B0) m.B0[o >> 2] = F[o + 2]; }
      for (const h of holes || []) if (h && h.length >= 3) fillRow(h, m.y0 + (j + 0.5) * m.cell, m.x0, m.cell, m.nx, j, D, 0);
      for (let i = i0; i <= i1; i++) { const o = (j * m.nx + i) * 4; if (!D[o]) D[o + 1] = D[o + 2] = D[o + 3] = 0; }
    }
    lw.holes = holes; m.growSig = null; m.ver = (m.ver || 0) + 1;      // (ver: cellLists' cache — the ground / dry channels changed)                                 // (the edges' taller grass is worked out again: growAround)
    const c = MAPS.get(lw.e.id); if (c && c.map === m) c.sig = sigOf(lw);
    const A = THREE && ATLAS.get(THREE), T = A && A.tex && A.maps && A.maps.indexOf(m) >= 0 ? A.tex : null;
    if (T) { const TW = T.image.width, TD = T.image.data; for (let j = j0; j <= j1; j++) TD.set(D.subarray((j * m.nx + i0) * 4, (j * m.nx + i1 + 1) * 4), ((m.v + j) * TW + m.u + i0) * 4); T.needsUpdate = true; }
    return true;
  }
  // CLEARINGS: the grass grows shorter round the weeds — pts [{ x, y, r }] mm; at a plant's centre the clump height × (1 − 0.65),
  // back to the baked value at r (smoothstep). Written into the lawn's map (the JS twin, the tracer) and the live atlas texture
  function clearAround(THREE, lw, pts) {
    const m = lw.gf; if (!m || !m.data || !pts || !pts.length) return 0;
    if (!m.B0) { m.B0 = new Uint8Array(m.nx * m.ny); for (let i = 0; i < m.B0.length; i++) m.B0[i] = m.data[i * 4 + 2]; }
    const A = THREE && ATLAS.get(THREE), T = A && A.tex && A.maps && A.maps.indexOf(m) >= 0 ? A.tex : null, TW = T ? T.image.width : 0, TD = T ? T.image.data : null;
    let n = 0;
    for (const p of pts) {
      const r = Math.max(m.cell, p.r), i0 = Math.max(0, Math.floor((p.x - r - m.x0) / m.cell)), i1 = Math.min(m.nx - 1, Math.ceil((p.x + r - m.x0) / m.cell));
      const j0 = Math.max(0, Math.floor((p.y - r - m.y0) / m.cell)), j1 = Math.min(m.ny - 1, Math.ceil((p.y + r - m.y0) / m.cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const o = j * m.nx + i; if (!m.data[o * 4]) continue;
        const d = Math.hypot(m.x0 + (i + 0.5) * m.cell - p.x, m.y0 + (j + 0.5) * m.cell - p.y) / r; if (d >= 1) continue;
        const s = d * d * (3 - 2 * d), h = (0.35 + m.B0[o] / 255 * 1.6) * (0.35 + 0.65 * s);
        const b = Math.max(0, Math.min(255, Math.round((Math.max(0.35, h) - 0.35) / 1.6 * 255)));
        if (b < m.data[o * 4 + 2]) { m.data[o * 4 + 2] = b; if (TD) TD[((m.v + j) * TW + m.u + i) * 4 + 2] = b; n++; }
      }
    }
    if (n && T) T.needsUpdate = true;
    return n;
  }
  // EDGES: obs [{ x, y, r } (a column, a trunk) | { x1, y1, x2, y2 } (a wall, a slab edge)] mm — within band mm of one the clump height
  // × (1 + grow) at the obstacle, back to normal at the band's end (smoothstep); the map, the clearings' base and the live atlas
  function growAround(THREE, lw, obs, band, grow) {
    const m = lw.gf; if (!m || !m.data) return 0;
    band = band || 350; grow = grow == null ? 0.6 : grow;
    const sig = JSON.stringify([obs, band, grow]); if (m.growSig === sig) return 0;
    if (!m.G0) { m.G0 = new Uint8Array(m.nx * m.ny); for (let i = 0; i < m.G0.length; i++) m.G0[i] = m.data[i * 4 + 2]; }
    const k = new Float32Array(m.nx * m.ny);                                   // the strongest edge at each texel (0 … 1)
    const each = (x0, y0, x1, y1, f) => {
      const i0 = Math.max(0, Math.floor((x0 - m.x0) / m.cell)), i1 = Math.min(m.nx - 1, Math.ceil((x1 - m.x0) / m.cell));
      const j0 = Math.max(0, Math.floor((y0 - m.y0) / m.cell)), j1 = Math.min(m.ny - 1, Math.ceil((y1 - m.y0) / m.cell));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const o = j * m.nx + i; if (!m.data[o * 4]) continue; const d = f(m.x0 + (i + 0.5) * m.cell, m.y0 + (j + 0.5) * m.cell) / band; if (d < 1) { const s = 1 - d * d * (3 - 2 * d); if (s > k[o]) k[o] = s; } }
    };
    for (const b of obs || []) {
      if (b.x1 != null) {
        const dx = b.x2 - b.x1, dy = b.y2 - b.y1, L2 = dx * dx + dy * dy || 1;
        each(Math.min(b.x1, b.x2) - band, Math.min(b.y1, b.y2) - band, Math.max(b.x1, b.x2) + band, Math.max(b.y1, b.y2) + band, (x, y) => { const t = Math.max(0, Math.min(1, ((x - b.x1) * dx + (y - b.y1) * dy) / L2)); return Math.hypot(x - b.x1 - dx * t, y - b.y1 - dy * t); });
      } else each(b.x - b.r - band, b.y - b.r - band, b.x + b.r + band, b.y + b.r + band, (x, y) => Math.max(0, Math.hypot(x - b.x, y - b.y) - b.r));
    }
    const A = THREE && ATLAS.get(THREE), T = A && A.tex && A.maps && A.maps.indexOf(m) >= 0 ? A.tex : null, TW = T ? T.image.width : 0, TD = T ? T.image.data : null;
    let n = 0;
    for (let o = 0; o < k.length; o++) {
      const h = (0.35 + m.G0[o] / 255 * 1.6) * (1 + grow * k[o]), b = Math.max(0, Math.min(255, Math.round((Math.min(1.95, h) - 0.35) / 1.6 * 255)));
      if (m.B0) m.B0[o] = b;
      if (m.data[o * 4 + 2] !== b) { m.data[o * 4 + 2] = b; if (TD) TD[((m.v + Math.floor(o / m.nx)) * TW + m.u + (o % m.nx)) * 4 + 2] = b; n++; }
    }
    m.growSig = sig; if (k.some((v) => v > 0)) m.use.clump = true;
    if (n && T) T.needsUpdate = true;
    return n;
  }
  // the lawn's map (baked when its outline, holes or greenery changed)
  function map(lw) {
    const id = lw.e.id, sig = sigOf(lw), c = MAPS.get(id);
    if (c && c.sig === sig) return c.map;
    const m = bake(lw); MAPS.set(id, { sig, map: m }); return m;
  }

  // ── the atlas: every lawn's map in one texture (shelves), one shared uniform ───────────────────────────────────────────
  const ATLAS = new WeakMap();     // THREE → { tex, uni: { value }, key }
  function atlas(THREE) { let A = ATLAS.get(THREE); if (!A) { A = { tex: null, uni: { value: null }, pa: { value: null }, pb: { value: null }, ph: { value: null }, ao: { value: null }, key: '', lawns: [], THREE }; ATLAS.set(THREE, A); } return A; }
  // before a live view's chunks are built: maps for these lawns, packed; lw.gf = its map (with its place in the atlas)
  function prepare(THREE, list) {
    const maps = list.map((lw) => (lw.gf = map(lw)));
    const A = atlas(THREE), key = maps.map((m) => m.nx + 'x' + m.ny + ':' + MAPS.size).join('|') + '|' + list.map((lw) => MAPS.get(lw.e.id).sig.length).join(',');
    if (A.tex && A.key === key && A.maps && A.maps.every((m, i) => m === maps[i])) return A;
    let W = 0, H = 0, sx = 0, sy = 0, sh = 0;
    const MAXW = 4096;
    const c4 = (n) => Math.ceil(n / PK) * PK;                         // every map at a multiple of 4: its paint lands at / 4
    for (const m of maps) {
      if (sx + c4(m.nx) > MAXW) { sy += sh; sx = 0; sh = 0; }
      m.u = sx; m.v = sy; sx += c4(m.nx); sh = Math.max(sh, c4(m.ny)); W = Math.max(W, sx); H = Math.max(H, sy + sh);
    }
    W = Math.max(PK, c4(W)); H = Math.max(PK, c4(H));
    const data = new Uint8Array(W * H * 4);
    for (const m of maps) for (let r = 0; r < m.ny; r++) data.set(m.data.subarray(r * m.nx * 4, (r + 1) * m.nx * 4), ((m.v + r) * W + m.u) * 4);
    if (A.tex) A.tex.dispose();
    const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
    A.tex = t; A.uni.value = t; A.key = key; A.maps = maps; A.lawns = list;
    paintAtlas(THREE, A, W / PK, H / PK);
    return A;
  }

  // ── paint ──────────────────────────────────────────────────────────────────────────────────────────────────────────
  // the ground types of a terrain (paint a.A): name, how much of the grass still grows there (× the painted density)
  const GROUNDS = [['grass', 'Grass', 1], ['dirt', 'Dirt', 0.12], ['sticks', 'Dirt with sticks', 0.1], ['leaves', 'Fallen leaves', 0.35], ['forest', 'Forest floor', 0.2],
    ['gravel', 'Gravel', 0.05], ['sand', 'Sand', 0.06], ['moss', 'Moss', 0.15], ['mud', 'Mud', 0], ['rocky', 'Rocky ground', 0.3],
    ['water', 'Water', 0], ['asphalt', 'Asphalt', 0], ['seaweed', 'Sand with seaweed', 0.03]];   // (12: the wrack line of a beach — 2026-11-20: wet sand + 3D strands, render/greenery.js 'seaweed')   // (11: asphalt, 2026-11-12 — roads, car parks: atlas layer 10)      // (10: painted water — the brush lowers the bed, the terrain's water surface shows there: model/lawn.js)
  // a WATER texel's high 4 bits are its TYPE (not a greenery look): 0 = the terrain's waterLook, k = model/water.js LOOKS' k-th + 1 —
  // the brush writes its own type, painting over water with another type changes it (owner 2026-10-30); waterTypeAt / waterKey
  const YIELD = GROUNDS.map((g) => g[2]), WATER_G = 10;
  const PK = 4, ALL = new Set();   // ALL: the atlases (P5: no painted world grids — the texels are the field's: fieldTexels)
  // PAINTED SCALE (owner 2026-11-13) shares A's blue byte with the blade type: 255 = no type, scale 1; else type (0…7, 8 = none) + 9 × k,
  // k 0 = × 1, 1…27 = 0.25 … 2 — old paint (0…7, 255) reads as it was
  const pType = (b) => (b >= 255 ? 8 : b % 9), pK = (b) => (b >= 255 ? 0 : Math.floor(b / 9));
  const kScale = (k) => (k ? 0.25 + (k - 1) * 1.75 / 26 : 1);
  const scaleK = (s) => (Math.abs(s - 1) < 0.03 ? 0 : 1 + Math.max(0, Math.min(26, Math.round((s - 0.25) / 1.75 * 26))));
  const pScale = (b) => kScale(pK(b));
  const pack = (t, k) => (t >= 8 && !k ? 255 : Math.min(8, t) + 9 * k);
  const setType = (b, t) => pack(t >= 8 ? 8 : t, pK(b)), setScale = (b, s) => pack(pType(b), scaleK(s));
  const DEF_A = [255, 128, 255, 0], DEF_B = [128, 128, 128, 0];
  const VER = new Map();                                     // terrain id → a version of its heights (its turf solid's key)
  const bump = (id) => { RM = null; VER.set(id, (VER.get(id) || 0) + 1); };
  // the LIVE model element of that id: a caller's copy may be stale (grass objects kept across a load / undo when the terrain looked the
  // same) or a plan proxy — one without paint deleted the entry on every refill and the decode never landed (owner 2026-10-28: paint buggy)
  function liveEl(e) {
    const m = root.Store && root.Store.state && root.Store.state.model, x = m && e && (m.elements || []).find((q) => q.id === e.id);
    return x || e;
  }
  // ── the EFFECTIVE terrain: its paint and relief with the earthworks applied (model/earthwork.js) — what every renderer reads;
  const PV = new Map();                                     // paint versions (live strokes)
  // (P2, owner 2026-11-28 — POLYLINES ONLY: the raster relief passes are DELETED — blankOf, smoothed (the grid's subdivision), the coral
  //  reef stage, the coast fill, the sea shelf, worn paths, the earthworks' raster: the relief is the terrain's field (model/lawn.js
  //  fieldOf, model/terrainfield.js height) — height lines, the water's beds + banks, islands, earthworks — nothing per texel)
  function latticeBox(e) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of e.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } return { x0, y0, x1, y1 }; }
  const BIN = [[1], [1, 1], [1, 2, 1], [1, 3, 3, 1], [1, 4, 6, 4, 1], [1, 5, 10, 10, 5, 1]];
  // DISTANCE LATTICE (owner 2026-11-19: "distance based, not number based — if I grow the terrain the lattice generates more points where
  // they meet the new footprint, and solved points don't change"): e.latticeStep = the spacing (mm) of a WORLD grid (nodes at multiples
  // of it, anchored like the paint grids), e.latticeH = [i, j, z, i, j, z …] only the nodes that were moved (mm). The surface interpolates
  // them Catmull-Rom — it passes through each node, smooth (C1) and LOCAL (a node reaches two spacings) — and a node not listed is 0, so
  // growing or reshaping the outline changes nothing already solved. (The old n × n Bézier box — lattice 3…5 + latticeZ — still reads.)
  // latticeH is replaced, never edited in place (cached per array)
  const LGRID = new WeakMap();
  function gridOf(e) {
    const s = +e.latticeStep || 0, L = e.latticeH; if (!(s >= 100) || !Array.isArray(L) || L.length < 3) return null;
    let g = LGRID.get(L); if (!g) { const m = new Map(); for (let k = 0; k + 2 < L.length; k += 3) if (+L[k + 2]) m.set(Math.round(L[k]) + ',' + Math.round(L[k + 1]), +L[k + 2]); g = { m, lo: Math.min(0, ...m.values()) }; LGRID.set(L, g); }
    return g.m.size ? { s, m: g.m, lo: g.lo } : null;
  }
  const CR = (t) => { const t2 = t * t, t3 = t2 * t; return [(-t3 + 2 * t2 - t) / 2, (3 * t3 - 5 * t2 + 2) / 2, (-3 * t3 + 4 * t2 + t) / 2, (t3 - t2) / 2]; };
  function gridAt(e, x, y) {
    const g = gridOf(e); if (!g) return null;
    const fx = x / g.s, fy = y / g.s, i = Math.floor(fx), j = Math.floor(fy), wu = CR(fx - i), wv = CR(fy - j);
    let h = 0;
    for (let b = 0; b < 4; b++) { if (!wv[b]) continue; for (let a = 0; a < 4; a++) { const z = g.m.get((i - 1 + a) + ',' + (j - 1 + b)); if (z) h += z * wu[a] * wv[b]; } }
    return h;
  }
  // the lattice's height at (x, y): the old Bézier box + the distance grid; null when neither is there
  function latticeAt(e, x, y) {
    const a = boxAt(e, x, y), b = gridAt(e, x, y);
    return a == null && b == null ? null : (a || 0) + (b || 0);
  }
  function boxAt(e, x, y) {
    const n = Math.round(+e.lattice || 0), Z = e.latticeZ; if (n < 2 || n > 6 || !Array.isArray(Z) || Z.length !== n * n || !Z.some((z) => +z)) return null;
    const b = latticeBox(e), u = Math.max(0, Math.min(1, (x - b.x0) / (b.x1 - b.x0 || 1))), v = Math.max(0, Math.min(1, (y - b.y0) / (b.y1 - b.y0 || 1))), d = n - 1, C = BIN[d];
    let h = 0;
    for (let j = 0; j < n; j++) { const bv = C[j] * Math.pow(v, j) * Math.pow(1 - v, d - j); if (!bv) continue; for (let i = 0; i < n; i++) h += (+Z[j * n + i] || 0) * bv * C[i] * Math.pow(u, i) * Math.pow(1 - u, d - i); }
    return h;
  }
  // the lattice's control points (mm): [{ i, j, x, y, z }] — the 3D handles (js/points3d.js)
  // (+ the distance grid's nodes over the footprint and one spacing round it: k = 'g' + i + ',' + j — at most ~2500; a finer grid shows
  //  its moved nodes and those nearest the outline's centre)
  function latticePoints(e) {
    if (!e.pts || e.pts.length < 3) return [];
    const out = [], b = latticeBox(e), s = +e.latticeStep || 0;
    if (s >= 100) {
      const g = gridOf(e), P = e.pts, i0 = Math.floor(b.x0 / s) - 1, i1 = Math.ceil(b.x1 / s) + 1, j0 = Math.floor(b.y0 / s) - 1, j1 = Math.ceil(b.y1 / s) + 1;
      const near = (x, y) => { let d = Infinity; for (let k = 0; k < P.length; k++) { const a = P[k], c = P[(k + 1) % P.length], dx = c.x - a.x, dy = c.y - a.y, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)); d = Math.min(d, Math.hypot(x - a.x - t * dx, y - a.y - t * dy)); } return d; };
      const ins = (x, y) => { let q = false; for (let a = 0, c = P.length - 1; a < P.length; c = a++) { const A = P[a], C = P[c]; if ((A.y > y) !== (C.y > y) && x < (C.x - A.x) * (y - A.y) / (C.y - A.y) + A.x) q = !q; } return q; };
      const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2, list = [];
      if ((i1 - i0 + 1) * (j1 - j0 + 1) <= 40000) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = i * s, y = j * s, z = g ? g.m.get(i + ',' + j) || 0 : 0;
        if (z || ins(x, y) || near(x, y) <= s * 0.75) list.push({ i, j, k: 'g' + i + ',' + j, x, y, z, grid: true });
      }
      if (list.length > 2500) list.sort((p, q) => (q.z ? 1 : 0) - (p.z ? 1 : 0) || Math.hypot(p.x - cx, p.y - cy) - Math.hypot(q.x - cx, q.y - cy));
      out.push(...list.slice(0, 2500));
    }
    const n = Math.round(+e.lattice || 0); if (n < 2) return out;
    const Z = Array.isArray(e.latticeZ) && e.latticeZ.length === n * n ? e.latticeZ : null;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out.push({ i, j, k: j * n + i, x: b.x0 + (b.x1 - b.x0) * i / (n - 1), y: b.y0 + (b.y1 - b.y0) * j / (n - 1), z: Z ? +Z[j * n + i] || 0 : 0 });
    return out;
  }
  function anchorAt(e, x, y) {
    const L = e ? latticeAt(e, x, y) : null, c = cornerAt(e, x, y);
    return L == null && c == null ? null : (L || 0) + (c || 0);
  }
  function cornerAt(e, x, y) {
    const P = e && e.pts; if (!P || P.length < 3 || !P.some((p) => +p.z)) return null;
    let W = 0, Z = 0; const n = P.length;
    for (let i = 0; i < n; i++) {
      const a = P[i], dx = a.x - x, dy = a.y - y, r = Math.hypot(dx, dy); if (r < 1e-3) return +a.z || 0;
      const p = P[(i + n - 1) % n], q = P[(i + 1) % n];
      const ang = (u, v) => { const r1 = Math.hypot(u.x - x, u.y - y), r2 = Math.hypot(v.x - x, v.y - y); const c = ((u.x - x) * (v.x - x) + (u.y - y) * (v.y - y)) / (r1 * r2 || 1); return Math.acos(Math.max(-1, Math.min(1, c))); };
      const w = (Math.tan(ang(p, a) / 2) + Math.tan(ang(a, q) / 2)) / r;
      W += w; Z += w * (+a.z || 0);
    }
    return W > 1e-12 ? Z / W : 0;
  }
  const anchorSig = (e) => {
    if (!e || !e.pts) return '';
    const c = e.pts.some((p) => +p.z), L = boxAt(e, 0, 0) != null || (Array.isArray(e.latticeZ) && e.latticeZ.some((z) => +z) && +e.lattice >= 2), G = gridOf(e);
    if (!c && !L && !G) return '';
    return e.pts.map((p) => Math.round(+p.z || 0)).join(',') + '@' + e.pts.map((p) => Math.round(p.x) + ':' + Math.round(p.y)).join(',') + (L ? '#' + e.lattice + ':' + e.latticeZ.map((z) => Math.round(+z || 0)).join(',') : '') + (G ? '#g' + G.s + ':' + e.latticeH.map((z) => Math.round(+z || 0)).join(',') : '');
  };
  // (optimization 2026-11-21, the owner's island bench: a greenery chunk build asked reliefOf ~9 400 times — each one the element search, the
  //  earthworks scan, the version keys — ~14 of its 25 ms. Now remembered within ONE synchronous task: the same live element, paint, model,
  //  element list and versions; forgotten at the next microtask, and at once when paint or relief versions move (paintSet / bump)
  let RM = null;
  let RO = null;                   // (a worker's ADOPTED reliefs — render/greenjobs.js: id → the relief the page computed; never in the page)
  const rmClear = () => { RM = null; };
  const RLF = new Map();                                     // terrain id → { P0, F, P } (the same object while both are the same)
  function reliefOf(e0) {
    if (RO) { const o = RO.get(e0 && e0.id); if (o !== undefined) return o; }
    const e = liveEl(e0); if (!e) return null;
    const m = e.__model || (root.Store && root.Store.state && root.Store.state.model), els = m && m.elements, r = RM && RM.get(e.id);   // (__model: a sandbox's own — js/brushmaker.js)
    if (r && r.e === e && r.pts === e.pts && r.paint === e.paint && r.m === m && r.els === els && r.n === (els ? els.length : 0) && r.pv === PV.get(e.id)) return r.P;
    // the HEIGHT: the terrain's polylines (model/lawn.js fieldOf → model/terrainfield.js height) — hf, and hin (its inputs, plain data:
    // a worker rebuilds the same field from them — gridHeight). P3: the ground / water TEXELS (A, B) are BAKED from the same field
    // (fieldTexels) — the painted e.paint is read by no renderer any more (POLYLINES ONLY; P5 turns the brush's strokes into polylines)
    const F = root.LAWN && root.LAWN.fieldOf ? root.LAWN.fieldOf(e, null, m) : null, c = RLF.get(e.id);
    let P = c && c.F === F ? c.P : null;
    if (!P) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of e.pts || []) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      const cell = Math.max(200, Math.max(x1 - x0, y1 - y0) / TEXMAX), fr = isFinite(x0) ? { x0, y0, cell, nx: Math.max(2, Math.ceil((x1 - x0) / cell)), ny: Math.max(2, Math.ceil((y1 - y0) / cell)) } : null;
      // (the texels: at once for a plain lawn, else BAKED IN SLICES — a valley's 512² took 0.6 s, a frozen frame: the loading protocol —
      //  until they are in, the previous texels (or none) show; then the grass, turf and ground follow once: texBake)
      const hin = F && F.hin, busy = !!(hin && hin.elements.length && fr && fr.nx * fr.ny > 4096 && typeof setTimeout !== 'undefined');
      const old = c && c.P && c.P.A && c.P.nx === (fr && fr.nx) && c.P.ny === (fr && fr.ny) && c.P.x0 === (fr && fr.x0) && c.P.y0 === (fr && fr.y0) ? c.P : null;
      P = fr ? Object.assign({}, fr, F && !busy ? fieldTexels(F, fr) : old ? { A: old.A, B: old.B, fieldWater: old.fieldWater } : null, { H: null, S: null, hf: F ? F.height : null, __F: F || null, hin: F ? F.hin : null, fver: F ? (F.ver || (F.ver = ++FVER)) : 0 }) : null;
      // (the field changed — a height line, the water, a road: its version moves NOW — the build that asked is the one that uses the new
      //  field (js/view3d.js takes the versions it consumed); the grass, turf and ground follow after. Moved later, it re-ran the whole
      //  3D build a frame after a road edit: terrain + water twice, ~2.5 s, 2026-12-06)
      if (c && c.F !== F) { bump(e.id); later(e.id); }
      RLF.set(e.id, { F, P });
      if (busy) texBake(e.id, F, fr);
    }
    if (!RM) { RM = new Map(); Promise.resolve().then(rmClear); }
    RM.set(e.id, { e, pts: e.pts, paint: e.paint, m, els, n: els ? els.length : 0, pv: PV.get(e.id), P });
    return P;
  }
  let FVER = 0;
  // ── P3, THE TEXELS FROM THE FIELD (owner 2026-11-28: POLYLINES ONLY): the bytes every reader decodes — A: R density · G 128 · B 255 (the
  // lawn's blade type) · A the GROUND (low 4 bits) + its greenery LOOK (high 4: render/greenery.js LOOKS order + 1) or, on water, WATER_G
  // + the water's TYPE (model/water.js LOOKS + 1); B: the water's level (setLevel), else 128 grey — baked from the terrain's field
  // (model/terrainfield.js at: its ground areas, paths, woods, meadows, the water and its banks). Derived, never saved, gone with the field;
  // the frame is the outline's box at ≤ TEXMAX texels a side (≥ 200 mm). → { A, B }
  const TEXMAX = 512, TEXJOB = new Map();
  // (rows j0 … j1 into A / B — a slice of the bake; the whole grid when none given)
  // (P5: + the strokes' grass channels — G the blade height ×, B its blade type + scale, and in B the colour × of the terrain's turf + its
  //  probability — the very bytes the brush stamped, now from the strokes)
  const linC = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)), MULC = new Map();
  function mulHex(turf, hex) {
    const k = turf + hex; let v = MULC.get(k); if (v) return v;
    const ch = (h, i) => linC(parseInt(String(h).slice(i, i + 2), 16) / 255 || 0);
    v = [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(128 * Math.pow(ch(hex, i) / Math.max(0.004, ch(turf, i)), 1 / 2.2))))); MULC.set(k, v); return v;
  }
  function fieldTexels(F, fr, A0, B0, j0, j1) {
    const nx = fr.nx, ny = fr.ny, n = nx * ny, A = A0 || new Uint8Array(n * 4), B = B0 || new Uint8Array(n * 4), GI = new Map(GROUNDS.map((g, i) => [g[0], i]));
    const turf = (F.hin && F.hin.base && F.hin.base.turf) || '#5a8738';
    const LK = root.GREENERY && root.GREENERY.LOOKS ? Object.keys(root.GREENERY.LOOKS) : [], WT = new Map();
    const wt = (k) => { let v = WT.get(k); if (v === undefined) WT.set(k, (v = waterType(k))); return v; };
    // GROUND BY RULE (model/terrainfield.js natural): the slope of each texel from the heights at its corners (the original ground, no
    // roads — ~1 µs each, one row of corners more than the rows baked) — rock outcrops, bare scars; e.groundRules 'off' = none
    const TF = root.TERRAINFIELD, rj0 = j0 || 0, rj1 = j1 == null ? ny : j1, NX1 = nx + 1;
    const HC = TF && TF.natural && F.height && !(F.hin && F.hin.base && F.hin.base.rules === 'off') ? new Float32Array((rj1 - rj0 + 1) * NX1) : null;
    if (HC) for (let jj = 0; jj <= rj1 - rj0; jj++) for (let i = 0; i <= nx; i++) HC[jj * NX1 + i] = F.height(fr.x0 + i * fr.cell, fr.y0 + (rj0 + jj) * fr.cell, false, true);
    const DEG = 180 / Math.PI;
    for (let j = j0 || 0; j < (j1 == null ? ny : j1); j++) for (let i = 0; i < nx; i++) {
      const o = (j * nx + i) * 4, q = F.at(fr.x0 + (i + 0.5) * fr.cell, fr.y0 + (j + 0.5) * fr.cell, true);
      A[o + 1] = 128; A[o + 2] = 255; B[o] = B[o + 1] = B[o + 2] = 128;
      if (q.water) { A[o + 3] = (wt(q.water.look) << 4) | WATER_G; setLevel(B, o, q.water.level); continue; }
      if (HC && q.own) { const k = (j - rj0) * NX1 + i, h00 = HC[k], h10 = HC[k + 1], h01 = HC[k + NX1], h11 = HC[k + NX1 + 1];
        TF.natural(fr.x0 + (i + 0.5) * fr.cell, fr.y0 + (j + 0.5) * fr.cell, Math.atan(Math.hypot(h10 + h11 - h00 - h01, h01 + h11 - h00 - h10) / (2 * fr.cell)) * DEG, q); }
      const g = GI.get(q.ground), li = q.look ? LK.indexOf(q.look) + 1 : 0;
      A[o] = Math.round(255 * Math.max(0, Math.min(1, q.inside ? q.density : 1))); A[o + 3] = (g > 0 && g !== WATER_G ? g : 0) | ((li > 0 && li < 16 ? li : 0) << 4);
      if (q.hmul != null && q.hmul !== 1) A[o + 1] = Math.max(0, Math.min(255, Math.round(q.hmul * 128)));
      if (q.type != null || (q.scale != null && q.scale !== 1)) A[o + 2] = pack(q.type != null ? Math.max(0, Math.min(8, q.type | 0)) : 8, scaleK(q.scale != null ? q.scale : 1));
      if (q.colour && q.prob > 0.004) { const c = mulHex(turf, q.colour); B[o] = c[0]; B[o + 1] = c[1]; B[o + 2] = c[2]; B[o + 3] = Math.round(255 * Math.min(1, q.prob)); }
    }
    return { A, B };
  }
  // the bake in idle SLICES of ≤ 4 ms (rows at a time); done → a new relief entry with them (its caches — bodies, shores — start afresh)
  function texBake(id, F, fr) {
    const J = { F, fr, A: new Uint8Array(fr.nx * fr.ny * 4), B: new Uint8Array(fr.nx * fr.ny * 4), j: 0 }; TEXJOB.set(id, J);
    const step = () => {
      if (TEXJOB.get(id) !== J) return;                                           // (superseded: the field changed again)
      const c = RLF.get(id); if (!c || c.F !== F) { TEXJOB.delete(id); return; }
      const t0 = performance.now();
      // (rows by their measured cost, ~2 ms a call: 8 rows of a 4 km terrain's width were ~80 ms in one slice, 2026-12-06)
      while (J.j < fr.ny && performance.now() - t0 < 4) { const ta = performance.now(), j1 = Math.min(fr.ny, J.j + (J.rows || 1)); fieldTexels(F, fr, J.A, J.B, J.j, j1);
        J.rows = Math.max(1, Math.min(64, Math.round((j1 - J.j) * 2 / Math.max(0.05, performance.now() - ta)))); J.j = j1; }
      if (J.j < fr.ny) { later2(step); return; }
      TEXJOB.delete(id); c.P = Object.assign({}, c.P, { A: J.A, B: J.B, fieldWater: true }); RM = null;   // (fieldWater: every water texel is a SHAPE's — model/lawn.js draws none of it again)
      changed(id); if (root.GRASS && root.GRASS.refresh) root.GRASS.refresh(id, null, true);   // (the ground + grass follow; the relief is the same: no turf rebuild)
    };
    later2(step);
  }
  const later2 = (f) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(f, { timeout: 100 }) : setTimeout(f, 16));
  const texBusy = (id) => TEXJOB.has(id);

  const seaDepth = (e) => (e && e.seaDepth != null ? Math.max(0, Math.min(200000, +e.seaDepth || 0)) : 10000), seaShelf = (e) => Math.max(1000, e && e.seaShelf != null ? +e.seaShelf || 25000 : 25000);
  const wears = () => false, pathDepth = () => 0;                        // (worn paths: a polyline path's ground now — model/terrainshape.js)
  // after an earthwork changed: the live paint textures again, and the relief's version (the turf solid's key)
  const LATER = new Set();
  function later(id) {
    if (LATER.has(id)) return; LATER.add(id);
    const f = () => { LATER.delete(id); changed(id); if (root.GRASS && root.GRASS.refresh) root.GRASS.refresh(id, null, true); };   // (the version: bumped by the caller)
    if (root.View3D && root.View3D.afterFrame) root.View3D.afterFrame(f); else setTimeout(f, 0);   // (after the frame, one follow-up a frame)
  }
  // the height (mm over the terrain's top) of a WORLD grid at (x, y) mm: bilinear between texel centres, 0 outside / none
  function gridHeight(P, x, y) {
    if (P && P.hf) return P.hf(x, y);
    if (P && P.hin && root.TERRAINFIELD) { P.__F = P.__F || root.TERRAINFIELD.build(P.hin); P.hf = P.__F.height; return P.hf(x, y); }   // (a worker: the page's field rebuilt from its inputs — kept: render/terrainheight.js asks it for the shores)
    if (!P || !P.H) return 0;
    const fx = Math.max(0, Math.min(P.nx - 1, (x - P.x0) / P.cell - 0.5)), fy = Math.max(0, Math.min(P.ny - 1, (y - P.y0) / P.cell - 0.5));
    const i = Math.min(P.nx - 2, Math.floor(fx)), j = Math.min(P.ny - 2, Math.floor(fy)), u = fx - i, v = fy - j, H = P.H, o = j * P.nx + i;
    if (P.nx < 2 || P.ny < 2) return H[0] || 0;
    return (H[o] * (1 - u) + H[o + 1] * u) * (1 - v) + (H[o + P.nx] * (1 - u) + H[o + P.nx + 1] * u) * v;
  }
  // the lowest point of a terrain's relief (mm, ≤ 0; remembered per grid) — the finals' ground plane goes under it (js/world3d.js)
    function lowest(e) {
    const aLo = e && e.pts ? Math.min(0, ...e.pts.map((p) => +p.z || 0)) + Math.min(0, ...((+e.lattice >= 2 && e.latticeZ) || [0]).map((z) => +z || 0)) + (gridOf(e) ? gridOf(e).lo * 1.15 : 0) : 0;   // (anchors + lattice: their lowest; Catmull-Rom overshoots a little)
    const f = root.LAWN && root.LAWN.lowestOf && e ? root.LAWN.lowestOf(liveEl(e) || e) : 0;
    return Math.min(f, aLo);
  }

  // is any of a terrain painted WATER? (its decoded or live grid; remembered per grid)
  const WET = new WeakMap();
  // PONDS AT THEIR OWN LEVELS (owner 2026-11-12: "a pond 5 m above another, each its own water volume"): every water texel keeps the
  // level of its surface (mm over the terrain's top) in its colour bytes — B r·g = level + 32768, B b = 0xA5 (else: the terrain's
  // waterLevel, as before). The painter writes it (the ground where the stroke began); model/lawn.js draws a surface a (type, level).
  const WLV = 0xA5, WLV10 = 0xA6;
  // (0xA6 — 2026-11-27: the level in CENTIMETRES, ±327 m: past ±32.7 m the mm word wrapped — the valley's upper river, 33–40 m up the
  //  valley, decoded at −32.5 m and its surface sank under the ground. Written only past the mm range: older paint reads as before)
  function setLevel(B, o, lvl) {
    const mm = Math.round(lvl);
    if (mm >= -32768 && mm <= 32767) { const v = mm + 32768; B[o] = v >> 8; B[o + 1] = v & 255; B[o + 2] = WLV; }
    else { const v = Math.max(0, Math.min(65535, Math.round(mm / 10) + 32768)); B[o] = v >> 8; B[o + 1] = v & 255; B[o + 2] = WLV10; }
  }
  const levelOfTexel = (P, o, e) => (P.B && P.B[o + 2] === WLV ? ((P.B[o] << 8) | P.B[o + 1]) - 32768 : P.B && P.B[o + 2] === WLV10 ? (((P.B[o] << 8) | P.B[o + 1]) - 32768) * 10 : (e && e.waterLevel != null ? +e.waterLevel : -150));
  // WATER BODIES: the connected water texels (same type) are ONE pond at ONE level — the highest among them (a split pond heals) —
  // cached per relief grid. bodyLevel(P, o, e): the level of the body texel o (its byte offset) belongs to
  const BODIES = new WeakMap();
  function bodiesOf(P, e) {
    let b = BODIES.get(P); if (b) return b;
    const n = P.nx * P.ny, lab = new Int32Array(n).fill(-1), lv = [], sl = [], st = [], RIV = root.WATER ? Object.keys(root.WATER.LOOKS).indexOf('river') + 1 : 0, RJOIN = 250;
    const riverOk = (q, r, lq) => { if (!RIV) return true; const a = (P.A[q * 4 + 3] >> 4) === RIV, b = (P.A[r * 4 + 3] >> 4) === RIV; return a !== b ? false : !a || Math.abs(levelOfTexel(P, r * 4, e) - lq) <= RJOIN; };
    for (let k = 0; k < n; k++) {
      if (lab[k] >= 0 || (P.A[k * 4 + 3] & 15) !== WATER_G) continue;
      const id = lv.length; let best = -Infinity, low = Infinity; lab[k] = id; st.push(k);
      while (st.length) { const q = st.pop(), lq = levelOfTexel(P, q * 4, e); best = Math.max(best, lq); low = Math.min(low, lq); const i = q % P.nx, j = (q - i) / P.nx;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, c = j + dj; if (a < 0 || c < 0 || a >= P.nx || c >= P.ny) continue; const r = c * P.nx + a;
          // (a RIVER slopes — model/watershape.js: its texels join while the level changes gently, RJOIN a texel; a step (a weir, two
          //  painted reaches) keeps them apart. Was: river texels joined only at the SAME level — flat reaches)
          //  A river and another water (the lake it runs into, the sea of its delta) stay apart: each its own surface — joined, the lake and
          //  the sea became part of the river's sloped body (2026-11-27)
          if (lab[r] < 0 && (P.A[r * 4 + 3] & 15) === WATER_G && riverOk(q, r, lq)) { lab[r] = id; st.push(r); } } }
      lv.push(best); sl.push(best - low > 1 ? 1 : 0);
    }
    const SEA = (root.WATER ? Object.keys(root.WATER.LOOKS).indexOf('sea') + 1 : 0), seaB = new Set(); let seaL = -Infinity;
    if (SEA) for (let k = 0; k < n; k++) if (lab[k] >= 0 && (P.A[k * 4 + 3] >> 4) === SEA) { seaB.add(lab[k]); seaL = Math.max(seaL, lv[lab[k]]); }
    for (const id of seaB) lv[id] = seaL;
    for (const id of seaB) sl[id] = sl[id] || 0;
    b = { lab, lv, sl, seaL: seaB.size ? seaL : null }; BODIES.set(P, b); return b;
  }
  // a texel's water level: its body's — a SLOPED body (a river): the texel's own; bodyTop: the body's top (one surface per body: model/lawn.js)
  const bodyLevel = (P, o, e) => { const b = bodiesOf(P, e), id = b.lab[o >> 2]; return id >= 0 ? (b.sl[id] ? levelOfTexel(P, o, e) : b.lv[id]) : levelOfTexel(P, o, e); };
  const bodyTop = (P, o, e) => { const b = bodiesOf(P, e), id = b.lab[o >> 2]; return id >= 0 ? b.lv[id] : levelOfTexel(P, o, e); };
  const bodySloped = (P, o, e) => { const b = bodiesOf(P, e), id = b.lab[o >> 2]; return id >= 0 && !!b.sl[id]; };
  // THE SHORE FIELD (owner 2026-11-13: a sea's waves break on its beach, parallel to it, as large as the water is wide): per water texel
  // its distance (mm) to the nearest DRY texel (two-pass chamfer, 3–4 weights), and per body its FETCH = the largest such distance (half
  // its width, roughly). shoreAt(P, x, y) → { d mm, dx, dy (unit, plan: toward the shore), F mm } or null where it is dry. Cached per grid.
  const SHORE = new WeakMap();
  function shoreField(P, e) {
    let f = SHORE.get(P); if (f) return f;
    const nx = P.nx, ny = P.ny, n = nx * ny, D = new Float32Array(n), BIG = 1e9, c = P.cell;
    // (owner 2026-11-13: "waves should not break in cropped borders, only the coast" — what lies OUTSIDE the terrain's outline, or off the
    //  grid, counts as more water: the shore is only where the terrain is dry)
    const pts = e && Array.isArray(e.pts) && e.pts.length > 2 ? e.pts : null, inP = (x, y) => { let q = false; for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) { const A = pts[a], Bq = pts[b]; if ((A.y > y) !== (Bq.y > y) && x < (Bq.x - A.x) * (y - A.y) / (Bq.y - A.y) + A.x) q = !q; } return q; };
    // (2026-11-19: a water texel whose bed stands ABOVE its surface — a painted island — is shore too: the surf breaks on it)
    const OUT = new Uint8Array(n);                                       // (outside the terrain's outline: the open sea beyond it)
    // (A POND IS A POND — owner 2026-11-27: "a little pond touching the edge of the terrain is taken for the sea and triggers its sound and
    //  everything": only SEA water opens onto the outside. Outside the outline counts as water only next to the terrain's sea texels — 4
    //  texels round them — and only a body of sea water touching the outline gets the ocean's fetch; a pond, lake or river touching the
    //  edge has its shore there)
    const SEA = root.WATER && root.WATER.LOOKS ? Object.keys(root.WATER.LOOKS).indexOf('sea') + 1 : 0, isSea = (k) => SEA > 0 && (P.A[k * 4 + 3] & 15) === WATER_G && (P.A[k * 4 + 3] >> 4) === SEA;
    let NS = null;
    for (let k = 0; k < n; k++) if (isSea(k)) { if (!NS) NS = new Uint8Array(n); NS[k] = 1; }
    if (NS) for (let it = 0; it < 4; it++) { const N2 = NS.slice(); for (let k = 0; k < n; k++) { if (NS[k]) continue; const i = k % nx; if ((i > 0 && NS[k - 1]) || (i < nx - 1 && NS[k + 1]) || (k >= nx && NS[k - nx]) || (k + nx < n && NS[k + nx])) N2[k] = 1; } NS = N2; }
    for (let k = 0; k < n; k++) { const i = k % nx, j = (k - i) / nx; OUT[k] = pts && !inP(P.x0 + (i + 0.5) * c, P.y0 + (j + 0.5) * c) ? 1 : 0; D[k] = ((P.A[k * 4 + 3] & 15) === WATER_G && !(P.H && P.H[k] > bodyLevel(P, k * 4, e) + 10)) || (OUT[k] && NS && NS[k]) ? BIG : 0; }
    const at = (i, j) => (i < 0 || j < 0 || i >= nx || j >= ny ? (NS ? BIG : 0) : D[j * nx + i]);   // (off the grid: water only with a sea)
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (!D[k]) continue;
      D[k] = Math.min(D[k], at(i - 1, j) + c, at(i, j - 1) + c, at(i - 1, j - 1) + c * 1.4142, at(i + 1, j - 1) + c * 1.4142); }
    for (let j = ny - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (!D[k]) continue;
      D[k] = Math.min(D[k], at(i + 1, j) + c, at(i, j + 1) + c, at(i + 1, j + 1) + c * 1.4142, at(i - 1, j + 1) + c * 1.4142); }
    const b = bodiesOf(P, e), F = new Float32Array(b.lv.length);
    for (let k = 0; k < n; k++) { if (D[k] > 3e5) D[k] = 3e5; const id = b.lab[k]; if (id >= 0 && D[k] > F[id]) F[id] = D[k]; }   // (open water: 300 m)
    // OPEN SEA vs POND (owner 2026-11-21: "a sea water not confined in a terrain but opening to a border = a huge ocean off screen"):
    // a body that touches the terrain's outline or the grid's edge goes on beyond it — its fetch is the ocean's (1e8 mm = 100 km:
    // render/water.js takes it as fully developed, with inertia); an enclosed one keeps its own
    const seaBody = new Set(); for (let k = 0; k < n; k++) if (b.lab[k] >= 0 && isSea(k)) seaBody.add(b.lab[k]);
    for (let k = 0; k < n; k++) { const id = b.lab[k]; if (id < 0 || F[id] >= 1e8 || !seaBody.has(id)) continue; const i = k % nx, j = (k - i) / nx;
      if (i === 0 || j === 0 || i === nx - 1 || j === ny - 1 || OUT[k - 1] || OUT[k + 1] || OUT[k - nx] || OUT[k + nx]) F[id] = 1e8; }
    f = { D, F, lab: b.lab }; SHORE.set(P, f); return f;
  }
  function shoreAt(P, x, y, e) {
    if (!P || !P.A) return null;
    const f = shoreField(P, e), u = (x - P.x0) / P.cell - 0.5, v = (y - P.y0) / P.cell - 0.5;
    const i = Math.max(0, Math.min(P.nx - 1, Math.round(u))), j = Math.max(0, Math.min(P.ny - 1, Math.round(v))), k = j * P.nx + i;
    if (f.lab[k] < 0) return null;
    const S = (a, b2) => { a = Math.max(0, Math.min(P.nx - 1, a)); b2 = Math.max(0, Math.min(P.ny - 1, b2)); return f.D[b2 * P.nx + a]; };
    const i0 = Math.max(0, Math.min(P.nx - 2, Math.floor(u))), j0 = Math.max(0, Math.min(P.ny - 2, Math.floor(v))), fu = Math.max(0, Math.min(1, u - i0)), fv = Math.max(0, Math.min(1, v - j0));
    const d = (S(i0, j0) * (1 - fu) + S(i0 + 1, j0) * fu) * (1 - fv) + (S(i0, j0 + 1) * (1 - fu) + S(i0 + 1, j0 + 1) * fu) * fv;
    // (the direction blended between the four cells round the point, like d — the nearest cell's alone stepped from cell to cell, which a
    //  water mesh finer than the raster (render/waterlod.js) drew as a saw along the shore, 2026-11-21)
    const G = (a, b2, ax) => (ax ? S(a + 1, b2) - S(a - 1, b2) : S(a, b2 + 1) - S(a, b2 - 1));
    const BL = (ax) => (G(i0, j0, ax) * (1 - fu) + G(i0 + 1, j0, ax) * fu) * (1 - fv) + (G(i0, j0 + 1, ax) * (1 - fu) + G(i0 + 1, j0 + 1, ax) * fu) * fv;
    let gx = BL(true), gy = BL(false); const L = Math.hypot(gx, gy);
    if (L > 1e-6) { gx = -gx / L; gy = -gy / L; } else { gx = 0; gy = 0; }
    return { d, dx: gx, dy: gy, F: f.F[f.lab[k]] };
  }
  // the distance to the shore at (x, y) mm, blended between the four cells round it — 0 on dry cells, so it falls smoothly to 0 across the
  // waterline (render/water.js: the waves' calm there; shoreAt answers null on a dry cell)
  function shoreD(P, x, y, e) {
    if (!P || !P.A) return 0;
    const f = shoreField(P, e), u = (x - P.x0) / P.cell - 0.5, v = (y - P.y0) / P.cell - 0.5;
    const S = (a, b2) => { a = Math.max(0, Math.min(P.nx - 1, a)); b2 = Math.max(0, Math.min(P.ny - 1, b2)); return f.D[b2 * P.nx + a]; };
    const i0 = Math.max(0, Math.min(P.nx - 2, Math.floor(u))), j0 = Math.max(0, Math.min(P.ny - 2, Math.floor(v))), fu = Math.max(0, Math.min(1, u - i0)), fv = Math.max(0, Math.min(1, v - j0));
    return (S(i0, j0) * (1 - fu) + S(i0 + 1, j0) * fu) * (1 - fv) + (S(i0, j0 + 1) * (1 - fu) + S(i0 + 1, j0 + 1) * fu) * fv;
  }
  // the water level at or right beside (x, y) mm — its own pond's — or null when it is dry there
  function waterLevelAt(e, x, y) {
    const P = reliefOf(e); if (!P || !P.A) return null;
    const ci = Math.floor((x - P.x0) / P.cell), cj = Math.floor((y - P.y0) / P.cell); let best = null;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= P.nx || j >= P.ny) continue; const o = (j * P.nx + i) * 4;
      if ((P.A[o + 3] & 15) === WATER_G) { const l = bodyLevel(P, o, e); if (best == null || l > best) best = l; } }
    return best;
  }
  function hasWater(e) {
    const P = reliefOf(e); if (!P || !P.A) return false;
    if (WET.has(P.A)) return WET.get(P.A);
    let w = false; for (let o = 3; o < P.A.length; o += 4) if ((P.A[o] & 15) === WATER_G) { w = true; break; }
    WET.set(P.A, w); return w;
  }
  // the height of a terrain element at (x, y) mm (its decoded or live grid)
  const heightOf = (e, x, y) => gridHeight(reliefOf(e), x, y);
  // the same on a lawn's field-aligned grid (m.ph, what the GPU reads): the tuft's lift — JS twin of gfH
  function heightAt(lw, x, y) {
    const m = lw.gf; if (!m || !m.ph) return 0;
    const pc = m.cell * PK, fx = Math.max(0, Math.min(m.pnx - 1, (x - m.x0) / pc - 0.5)), fy = Math.max(0, Math.min(m.pny - 1, (y - m.y0) / pc - 0.5));
    const i0 = Math.floor(fx), j0 = Math.floor(fy), i1 = Math.min(m.pnx - 1, i0 + 1), j1 = Math.min(m.pny - 1, j0 + 1), u = fx - i0, v = fy - j0, H = m.ph;
    return (H[j0 * m.pnx + i0] * (1 - u) + H[j0 * m.pnx + i1] * u) * (1 - v) + (H[j1 * m.pnx + i0] * (1 - u) + H[j1 * m.pnx + i1] * u) * v;
  }
  // a lawn's paint on its field-aligned grid (4 × 4 field texels a paint texel): m.pa / m.pb, the bytes both renderers read
  // lazy (changed(): an edit's relief): the HEIGHTS of a big grid are not asked in this task — the old ones stay meanwhile and a job is
  // returned, { step(ms) → true when done } (m.ph swapped in at its end, the drowned texels again): a valley's 262 k heights were
  // ~0.2 s in one task after every road edit, 2026-12-06 (the terrain's mesh swaps in later the same way: never blank)
  function paintFill(lw, lazy) {
    const m = lw.gf; if (!m) return null;
    const pnx = Math.ceil(m.nx / PK), pny = Math.ceil(m.ny / PK), n = pnx * pny;
    if (!m.pa || m.pa.length !== n * 4) { m.pa = new Uint8Array(n * 4); m.pb = new Uint8Array(n * 4); }
    if (m.phJob) { m.phJob.dead = true; m.phJob = null; m.phKey = null; }          // (a newer fill: the unfinished heights are asked again)
    if (!m.ph || m.ph.length !== n) { m.ph = new Float32Array(n); m.phKey = null; lazy = false; }
    m.pnx = pnx; m.pny = pny;
    const P = reliefOf(lw.e), pc = m.cell * PK, wet = hasWater(lw.e), lvl = (lw.e.waterLevel != null ? +lw.e.waterLevel : -150) + 30;   // (+30: blades at the very edge drown too)
    // drowned only IN the painted water or on its shore (a texel next to it): a dug hollow below the level elsewhere keeps its grass
    const anch = anchorSig(lw.e) !== '';                                         // (the outline's anchors tilt / warp the ground: anchorAt)
    // (the HEIGHTS only when the relief changed — the texels' repaint (a bake done, a ground edit) kept asking 262 k heights each time)
    const hKey = [P ? P.fver || pid(P.H) : 0, m.x0, m.y0, pnx, pny, pc, anchorSig(lw.e)].join('|'); let hNew = m.phKey !== hKey; m.phKey = hKey;
    const hAt = (i, j) => (P && (P.H || P.hf || P.hin) ? gridHeight(P, m.x0 + (i + 0.5) * pc, m.y0 + (j + 0.5) * pc) : 0) + (anch ? anchorAt(lw.e, m.x0 + (i + 0.5) * pc, m.y0 + (j + 0.5) * pc) : 0);
    let job = null;
    if (hNew && lazy && n > 16384) {
      hNew = false; const NH = new Float32Array(n); let k = 0;
      const wetFill = () => { if (!wet || !P || !P.A) return; for (let j = 0; j < pny; j++) for (let i = 0; i < pnx; i++) { const pi = Math.floor((m.x0 + (i + 0.5) * pc - P.x0) / P.cell), pj = Math.floor((m.y0 + (j + 0.5) * pc - P.y0) / P.cell);
        if (pi < 0 || pj < 0 || pi >= P.nx || pj >= P.ny) continue; const L = nearL(pi, pj), o = (j * pnx + i) * 4; m.pa[o] = L != null && m.ph[j * pnx + i] < L + 30 ? 0 : P.A[(pj * P.nx + pi) * 4]; } };
      job = m.phJob = { dead: false, step(ms) { if (job.dead) return true; const t0 = performance.now();
        while (k < n) { const e = Math.min(n, k + 2048); for (; k < e; k++) NH[k] = hAt(k % pnx, (k / pnx) | 0); if (performance.now() - t0 > ms) break; }
        if (k < n) return false; m.ph = NH; m.phJob = null; wetFill(); return true; } };
    }
    const nearL = (pi, pj) => { let best = null; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = pi + di, b = pj + dj; if (a >= 0 && b >= 0 && a < P.nx && b < P.ny && (P.A[(b * P.nx + a) * 4 + 3] & 15) === WATER_G) { const l = bodyLevel(P, (b * P.nx + a) * 4, lw.e); if (best == null || l > best) best = l; } } return best; };   // (its own pond's level)
    const nearW = (pi, pj) => { for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = pi + di, b = pj + dj; if (a >= 0 && b >= 0 && a < P.nx && b < P.ny && (P.A[(b * P.nx + a) * 4 + 3] & 15) === WATER_G) return true; } return false; };
    for (let j = 0; j < pny; j++) for (let i = 0; i < pnx; i++) {
      const o = (j * pnx + i) * 4;
      let qa = DEF_A, qb = DEF_B, qo = -1, pi = -1, pj = -1;
      if (P && P.A) { const x = m.x0 + (i + 0.5) * pc, y = m.y0 + (j + 0.5) * pc; pi = Math.floor((x - P.x0) / P.cell);   // (P2: a relief with no paint has no texels — the field's height only)
        pj = Math.floor((y - P.y0) / P.cell);
        if (pi >= 0 && pj >= 0 && pi < P.nx && pj < P.ny) qo = (pj * P.nx + pi) * 4; }
      for (let c = 0; c < 4; c++) { m.pa[o + c] = qo >= 0 ? P.A[qo + c] : qa[c]; m.pb[o + c] = qo >= 0 ? P.B[qo + c] : qb[c]; }
      if (hNew) m.ph[j * pnx + i] = hAt(i, j);
      if (wet && qo >= 0) { const L = nearL(pi, pj); if (L != null && m.ph[j * pnx + i] < L + 30) m.pa[o] = 0; }     // under its pond's water (or on its shore): no grass
      void lvl; void nearW;
    }
    m.pages = pagesOf(lw, pnx, pny, pc);
    return job;
  }
  // T7 — FINE PAGES (owner 2026-11-27: "a 30 cm flower path in a huge scene"): the GPU reads a terrain's paint at one texel per 4 × 4
  // field texels (a 4 km terrain: ~8 m). Where the terrain's FINE level (js/terrainlayers.js — small strokes at the brush's 0.2 m) painted,
  // each paint texel it touched gets a PAGE of PG × PG texels: the fine paint where painted, the coarse texel's own elsewhere. The shaders
  // look a texel up in the page table (render: pageAtlas) and read the page when there is one — the ground's shading
  // (render/terrainground.js) and the tufts (gfTuft) see the path at its own width. → { pages: Map(paint texel → bytes) } | null
  const PG = 32;
  // which paint texels get a page: the fine level's (a small stroke) and the SHORES (T7, owner 2026-11-27: "river banks" — where water meets
  // land, or a bank's gravel / sand / mud meets the grass: a river's edge drawn at 0.25 m, not in 8 m steps). Each page is COMPOSED at its own
  // cell from the terrain's layers (js/terrainlayers.js composeRect: only the shapes that reach it) in BLOCKS of 4 × 4 paint texels.
  // NEAR THE CAMERA ONLY, by SCREEN SIZE (owner: "screen space … no need to load what is not seen"): a page's texel (pc / 32) is worth it
  // while it is ≥ ~½ px — within R = 2 × that × pixels per radian (a 4 km terrain: ~450 m); the blocks inside R are built nearest first, in
  // the background (one ≤ 4 ms slice per idle moment), kept while the paint is the same, dropped past 1.6 R; a watcher follows the camera
  // (the 3D board's, every 0.4 s) — a CLIPMAP of the fine pages. The atlas holds the blocks within R. → { pages: Map(texel → bytes) } | null
  const PAGEJOB = new Map(), POID = new WeakMap(); let poid = 0, PWATCH = null;
  const pid = (o) => { if (!o || typeof o !== 'object') return 0; let k = POID.get(o); if (!k) POID.set(o, (k = ++poid)); return k; };
  const BS = 4;                                                                          // (a block = 4 × 4 paint texels: ~5 ms composed — 8 × 8 was a frame's worth)
  function pagesOf(lw, pnx, pny, pc) {
    const e = lw.e, m = lw.gf, RP = reliefOf(e);
    if (!FINE_PAGES || !(pc > 600) || typeof setTimeout === 'undefined') return null;   // (off with the shaders' pages)
    // (P3: the pages are COMPOSED FROM THE FIELD — model/terrainfield.js at, its edges at the page's own cell: the water, its banks, the
    //  ground areas and paths; the painted fine level and the layers' raster composition are gone with the paint)
    const shapes = !!(RP && RP.hin && RP.hin.elements && RP.hin.elements.length);
    if (!shapes) { PAGEJOB.delete(e.id); return null; }
    const key = [RP.fver, pid(RP.A), pnx, pny, pc].join('|');
    let J = PAGEJOB.get(e.id);
    if (J && J.key === key) { J.lw = lw; return { pages: J.shown }; }
    // the texels that want a page, by block
    const need = new Set(), WG = WATER_G, BANK = (g) => g === 5 || g === 6 || g === 8, gAt = (q) => m.pa[q * 4 + 3] & 15;
    for (let j = 0; j < pny; j++) for (let i = 0; i < pnx; i++) {
      const q = j * pnx + i, g = gAt(q), w = g === WG, bk = BANK(g);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= pnx || b >= pny) continue;
        const h = gAt(b * pnx + a); if ((h === WG) !== w || (bk && h === 0) || (BANK(h) && g === 0)) { need.add(q); break; }
      }
    }
    const blocks = new Map();
    for (const q of need) { const bi = Math.floor((q % pnx) / BS), bj = Math.floor(Math.floor(q / pnx) / BS), k = bj * 4096 + bi; let B = blocks.get(k); if (!B) blocks.set(k, (B = { bi, bj, qs: [], pages: null })); B.qs.push(q); }
    const old = J;
    J = { key, lw, pnx, pc, blocks, queue: [], busy: false, shown: old ? old.shown : new Map(), cam: null, R: 0, dirty: false };
    PAGEJOB.set(e.id, J);
    pageWatch(true);
    return { pages: J.shown };
  }
  // the camera (mm) and the radius where a page's texel is still ≥ ~½ px (screen space: the view's height and lens)
  function pageCam() {
    const S = root.Store, b = S && S.activeBoard && S.activeBoard(); if (!b || !b.view || b.view.kind !== '3d' || !b.view.camera) return null;
    const c = b.view.camera, BR = root.View3D && root.View3D._boardRenderer ? root.View3D._boardRenderer() : null, vh = (BR && BR.domElement && BR.domElement.height) || 1080;
    return { x: +c.x || 0, y: +c.y || 0, z: +c.z || 0, ppr: vh / (2 * Math.tan(((+c.fov || 50) * Math.PI) / 360)) };
  }
  function pageWatch(now) {
    if (!PWATCH && typeof setInterval !== 'undefined') PWATCH = setInterval(() => pageWatch(false), 400);
    if (!PAGEJOB.size) { if (PWATCH) { clearInterval(PWATCH); PWATCH = null; } return; }
    const cam = pageCam(); if (!cam) return;
    const MAXP = Math.max(0, +Q('terrain.pages', 12000) | 0);
    for (const J of PAGEJOB.values()) {
      const pc = J.pc, R = Math.max(150000, Math.min(2000000, 2 * (pc / PG) * cam.ppr)), m = J.lw.gf; if (!m) continue;
      if (!now && J.cam && Math.hypot(cam.x - J.cam.x, cam.y - J.cam.y, cam.z - J.cam.z) < R / 6) continue;
      J.cam = cam; J.R = R;
      // the blocks by their distance (the nearest point of the block, the camera's height counted)
      const list = [];
      for (const B of J.blocks.values()) {
        const bx0 = m.x0 + B.bi * BS * pc, by0 = m.y0 + B.bj * BS * pc, bs = BS * pc, dx = Math.max(bx0 - cam.x, 0, cam.x - bx0 - bs), dy = Math.max(by0 - cam.y, 0, cam.y - by0 - bs);
        B.d = Math.hypot(dx, dy, cam.z - (J.lw.top || 0)); list.push(B);
      }
      list.sort((a, b) => a.d - b.d);
      let n = 0; J.queue = [];
      for (const B of list) {
        const keep = B.d < R && n + B.qs.length <= MAXP;
        if (keep) { n += B.qs.length; if (!B.pages) J.queue.push(B); }
        else if (B.pages && B.d > R * 1.6) { B.pages = null; J.dirty = true; }                  // (far behind: freed)
      }
      J.want = new Set(list.filter((B) => B.d < R).map((B) => B.bj * 4096 + B.bi));
      J.dirty = true;
      if (J.queue.length && !J.busy) { J.busy = true; pageLater(J); } else pageShow(J);
    }
  }
  // (one slice per idle moment — back-to-back slices starved the frames: ~10 fps while a valley's 10 636 shore pages built)
  const pageLater = (J) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(() => pageSlice(J), { timeout: 200 }) : setTimeout(() => pageSlice(J), 16));
  function pageSlice(J) {
    if (PAGEJOB.get(J.lw.e.id) !== J) return;                                                // (superseded)
    const m = J.lw.gf, e = J.lw.e, t0 = performance.now(), fc = J.pc / PG, F = root.LAWN && root.LAWN.fieldOf ? root.LAWN.fieldOf(e) : null;
    if (!F) { J.busy = false; return; }
    let built = 0;
    // (a block's texels a STRIP of rows at a time — a whole block (128 × 128 field texels) was one 60–90 ms slice, a dozen fps for seconds
    //  while a valley's shores rebuilt after a road edit, 2026-12-06; the strips: the same texels, fieldTexels is per texel)
    const N = BS * PG;
    while (J.queue.length && performance.now() - t0 < 4) {
      const B = J.queue[0]; if (B.pages) { J.queue.shift(); continue; }
      if (!B.tex || B.tex.F !== F) B.tex = { F, A: new Uint8Array(N * N * 4), B: new Uint8Array(N * N * 4), j: 0, rows: 4 };
      const T = B.tex, ta = performance.now(), j1 = Math.min(N, T.j + T.rows);
      fieldTexels(F, { x0: m.x0 + B.bi * BS * J.pc, y0: m.y0 + B.bj * BS * J.pc, cell: fc, nx: N, ny: N }, T.A, T.B, T.j, j1);
      T.rows = Math.max(1, Math.min(32, Math.round((j1 - T.j) * 2 / Math.max(0.05, performance.now() - ta))));   // (~2 ms a strip)
      T.j = j1; if (T.j < N) continue;
      J.queue.shift(); B.tex = null;
      const G = { nx: N, A: T.A, B: T.B };
      B.pages = new Map();
      for (const q of B.qs) {
        const pi = q % J.pnx, pj = Math.floor(q / J.pnx), P = new Uint8Array(PG * PG * 4), ox = (pi - B.bi * BS) * PG, oy = (pj - B.bj * BS) * PG;
        for (let r = 0; r < PG; r++) P.set(G.A.subarray(((oy + r) * G.nx + ox) * 4, ((oy + r) * G.nx + ox + PG) * 4), r * PG * 4);
        B.pages.set(q, P);
      }
      built++;
    }
    if (built) J.dirty = true;
    // shown every ~1 s while building (the atlas is re-uploaded whole), and when done
    const t = performance.now();
    if (J.dirty && (!J.queue.length || !J.shownAt || t - J.shownAt > 1000)) pageShow(J);
    if (J.queue.length) pageLater(J); else J.busy = false;
  }
  // the pages of the blocks within reach → the lawn's, its atlases re-made
  function pageShow(J) {
    if (!J.dirty) return; J.dirty = false; J.shownAt = performance.now();
    const shown = new Map(); for (const B of J.blocks.values()) if (B.pages && J.want && J.want.has(B.bj * 4096 + B.bi)) for (const [q, P] of B.pages) shown.set(q, P);
    J.shown = shown;
    for (const A of ALL) for (const lw of A.lawns || []) if (lw.e.id === J.lw.e.id && lw.gf) { lw.gf.pages = { pages: shown }; if (A.THREE) pageAtlas(A.THREE, A); }
    if (root.Scene) root.Scene.requestRender();
  }
  // the pages live IN THE PAINT TEXTURE ITSELF (gfPaintA — 2026-11-27: as two textures of their own they took the turf's shader past 16
  // texture units on the live site): its first H0 rows the paint as always; the next H0 rows the PAGE TABLE in the same layout (R·G = the
  // page's number + 1, B = 255: there is one); below them the pages, W / PG a row. gfPageP = (PG, pages a row, any, H0). The texture grows
  // (made again) when the pages need more rows; a stroke's blit writes the paint rows as before.
  function pageAtlas(THREE, A) {
    if (!A.pgp) A.pgp = { value: new THREE.Vector4(PG, 1, 0, 0) };
    const W = A.pw || 1, H0 = A.ph0 || 1, ppr = Math.floor(W / PG), MAXH = 8192;
    const list = []; if (ppr > 0) for (const lw of A.lawns || []) { const m = lw.gf; if (m && m.pages) for (const [q, P] of m.pages.pages) list.push([m, q, P]); }
    const cap = Math.max(0, Math.floor((MAXH - 2 * H0) / PG) * ppr); if (list.length > cap) list.length = cap;
    const rows = list.length ? 2 * H0 + Math.ceil(list.length / ppr) * PG : H0, old = A.parr;
    if (!old || old.length !== W * rows * 4) {
      const a = new Uint8Array(W * rows * 4); a.set(old.subarray(0, Math.min(old.length, W * H0 * 4)));
      A.parr = a;
      if (A.paTex) A.paTex.dispose();
      const t = new THREE.DataTexture(a, W, rows, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
      A.paTex = t; A.pa.value = t;
    } else if (list.length) A.parr.fill(0, W * H0 * 4, W * 2 * H0 * 4);
    const D = A.parr;
    list.forEach(([m, q, P], idx) => {
      const pi = q % m.pnx, pj = (q - pi) / m.pnx, u = m.u / PK + pi, v = m.v / PK + pj, o = ((H0 + v) * W + u) * 4, n = idx + 1;
      D[o] = n >> 8; D[o + 1] = n & 255; D[o + 2] = 255;
      const ox = (idx % ppr) * PG, oy = 2 * H0 + Math.floor(idx / ppr) * PG; for (let r = 0; r < PG; r++) D.set(P.subarray(r * PG * 4, (r + 1) * PG * 4), ((oy + r) * W + ox) * 4);
    });
    if (A.paTex) A.paTex.needsUpdate = true;
    A.pgp.value.set(PG, Math.max(1, ppr), list.length ? 1 : 0, H0); A.pageN = list.length;
  }
  function paintAtlas(THREE, A, W, H) {
    const a = new Uint8Array(W * H * 4), b = new Uint8Array(W * H * 4);
    for (let i = 0; i < W * H; i++) { a.set(DEF_A, i * 4); b.set(DEF_B, i * 4); }
    A.pw = W; A.ph0 = H; A.parr = a; A.pbrr = b; A.phrr = new Float32Array(W * H); A.aorr = new Uint8Array(W * H).fill(255);
    for (const lw of A.lawns) { paintFill(lw); aoFill(lw); blit(A, lw.gf); }
    for (const [k, arr] of [['pa', a], ['pb', b]]) {
      if (A[k + 'Tex']) A[k + 'Tex'].dispose();
      const t = new THREE.DataTexture(arr, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.flipY = false; t.needsUpdate = true;
      A[k + 'Tex'] = t; A[k].value = t;
    }
    if (A.phTex) A.phTex.dispose();
    const th = new THREE.DataTexture(A.phrr, W, H, THREE.RedFormat, THREE.FloatType);
    th.magFilter = th.minFilter = THREE.NearestFilter; th.generateMipmaps = false; th.flipY = false; th.needsUpdate = true;
    A.phTex = th; A.ph.value = th;
    // the fake occlusion (render/grassao.js): one byte a paint texel, 255 = open sky
    if (A.aoTex) A.aoTex.dispose();
    const ta = new THREE.DataTexture(A.aorr, W, H, THREE.RedFormat, THREE.UnsignedByteType);
    ta.magFilter = ta.minFilter = THREE.NearestFilter; ta.generateMipmaps = false; ta.flipY = false; ta.unpackAlignment = 1; ta.needsUpdate = true;
    A.aoTex = ta; A.ao.value = ta;
    pageAtlas(THREE, A);
    ALL.add(A);
  }
  // a lawn's occlusion on its paint grid (render/grassao.js)
  function aoFill(lw, fps) {
    const m = lw.gf; if (!m || !m.pnx || !root.GrassAO) return;
    const model = root.Store && root.Store.state && root.Store.state.model; if (!model) return;
    m.ao = root.GrassAO.map(model, lw.top, m.pnx, m.pny, m.x0, m.y0, m.cell * PK, undefined, fps);
  }
  // the model settled after a change (GrassAO.schedule): every live lawn's occlusion again, one re-upload
  // (in the live view: each lawn's outlines in one frame, its map in the next — View3D.afterFrame; both in one task were ~0.13 s on the 4 km
  //  valley, right when an edit's swaps ended, 2026-12-06)
  function refreshAO() {
    const AF = root.View3D && root.View3D.afterFrame, model = root.Store && root.Store.state && root.Store.state.model;
    if (AF && model && root.GrassAO && root.GrassAO.footprints) {
      const tok = (refreshAO.tok = (refreshAO.tok || 0) + 1), live = () => tok === refreshAO.tok && root.Store.state.model === model;
      for (const A of ALL) { if (!A.aorr || !A.aoTex) continue;
        for (const lw of A.lawns || []) { const m = lw.gf; if (!m || !m.pnx) continue; let fps = null;
          AF(() => { if (live()) fps = root.GrassAO.footprints(model, lw.top); });
          AF(() => { if (!live() || !fps || lw.gf !== m) return; aoFill(lw, fps); aoBlit(A, m); A.aoTex.needsUpdate = true; aoShown(); }); } }
      return;
    }
    for (const A of ALL) {
      if (!A.aorr || !A.aoTex) continue;
      for (const lw of A.lawns || []) { const m = lw.gf; if (!m || !m.pnx) continue; aoFill(lw); aoBlit(A, m); }
      A.aoTex.needsUpdate = true;
    }
    aoShown();
  }
  const aoBlit = (A, m) => { if (m.ao) for (let r = 0; r < m.pny; r++) A.aorr.set(m.ao.subarray(r * m.pnx, (r + 1) * m.pnx), (m.v / PK + r) * A.pw + m.u / PK); };
  const aoShown = () => { if (root.View3D && root.View3D.invalidate) root.View3D.invalidate();         // (a texture is not in the frame cache's key)
    else if (root.Scene) root.Scene.requestRender(); };
  function blit(A, m) {
    const u = m.u / PK, v = m.v / PK;
    for (let r = 0; r < m.pny; r++) A.phrr.set(m.ph.subarray(r * m.pnx, (r + 1) * m.pnx), (v + r) * A.pw + u);
    if (m.ao && A.aorr) for (let r = 0; r < m.pny; r++) A.aorr.set(m.ao.subarray(r * m.pnx, (r + 1) * m.pnx), (v + r) * A.pw + u);
    for (let r = 0; r < m.pny; r++) { A.parr.set(m.pa.subarray(r * m.pnx * 4, (r + 1) * m.pnx * 4), ((v + r) * A.pw + u) * 4); A.pbrr.set(m.pb.subarray(r * m.pnx * 4, (r + 1) * m.pnx * 4), ((v + r) * A.pw + u) * 4); }
  }
  // one lawn's paint changed: refill it, re-upload the paint textures (no field rebake, no chunk rebuild)
  // DOES GRASS GROW HERE AT ALL (owner 2026-11-20: "make sure the terrain only activates systems it has — when the terrain loads I see some
  // grass turf without having grass"): its paint holds a ground where ≥ 10 % of the grass still grows (grass, moss, dirt, leaves, forest
  // floor, rocky) — sand, gravel, seaweed, mud, asphalt and water alone start no tufts. null while the paint is still decoding (the tufts
  // wait for it: before, the unpainted default — grass everywhere — was built first, the green strip while loading). Unpainted: grass.
  const GRASSY = new Map();                                                       // lawn id → { A, g }; changed() forgets it
  function grassy(e0) {
    const e = liveEl(e0); if (!e) return true;
    const P = reliefOf(e); if (!P || !P.A) return true;                     // (P3: its field's texels)
    const c = GRASSY.get(e.id); if (c && c.A === P.A) return c.g;
    let g = false; for (let o = 3; o < P.A.length; o += 4) { const t = P.A[o] & 15; if (t !== WATER_G && (YIELD[t] || 0) >= 0.1) { g = true; break; } }
    GRASSY.set(e.id, { A: P.A, g }); return g;
  }
  function changed(id) {
    GRASSY.delete(id);
    const up = (A, lw) => { blit(A, lw.gf); A.paTex.needsUpdate = true; A.pbTex.needsUpdate = true; if (A.phTex) A.phTex.needsUpdate = true; };
    for (const A of ALL) for (const lw of A.lawns || []) if (lw.e.id === id && lw.gf && A.paTex) {
      const job = paintFill(lw, true); up(A, lw); if (A.THREE || root.THREE) pageAtlas(A.THREE || root.THREE, A);
      // (the heights a slice a frame — ~10 ms — then uploaded once)
      if (job) { const tick = () => { if (job.dead || !ALL.has(A)) return; if (job.step(10)) { if (!job.dead) { up(A, lw); if (root.Scene) root.Scene.requestRender(); } return; } next(); },
        next = () => (root.requestAnimationFrame ? root.requestAnimationFrame(() => setTimeout(tick, 0)) : setTimeout(tick, 16)); next(); }
    }
    if (root.Scene) root.Scene.requestRender();
  }
  // the uniforms every material that places tufts binds (render/grass.js, grassoverlay.js, view3d.js depth)
  const uniforms = (THREE) => {
    const A = atlas(THREE); if (!A.lod) A.lod = { value: new THREE.Vector4(10, 5, 0, 1) };
    // (x: how much a thinned tuft may widen (setLod) · y: the patch tone · z: the share of tufts a hollow keeps · w: how far its blades lie — setSun)
    if (!A.lod2) A.lod2 = { value: new THREE.Vector4(2.5, 0.3, 0.55, 1.05) };            // x: how much a thinned tuft may widen (setLod)
    if (!A.ao.value) { const t = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType); t.unpackAlignment = 1; t.needsUpdate = true; A.ao.value = t; }   // open sky until the map is made
    if (!A.sun) A.sun = { value: new THREE.Vector4(0, 0, 1, 0) };
    // (x, y: the cards fade in from x to y × the near ring · z: the floor of the blades' density curve · w: its power — setLod)
    if (!A.lod3) A.lod3 = { value: new THREE.Vector4(3, 6, 0.12, 1) };
    // (SCREEN-SPACE LOD: x pixels per radian · y the on-screen tuft height (px) at full density · z the height under which cards take over · w on)
    if (!A.lod4) A.lod4 = { value: new THREE.Vector4(1000, 60, 10, 0) };
    // (the VIEW camera (m), w = set: the tuft LOD judged from the eye in EVERY pass — the sun's shadow pass included, so what casts is what
    // is drawn; was cameraPosition = the light's own camera there, 2026-11-12)
    if (!A.eye) A.eye = { value: new THREE.Vector4(0, 0, 0, 0) };              // the sun: plan direction (x, y), tan(height), on (setSun)
    if (!A.pgp) A.pgp = { value: new THREE.Vector4(PG, 1, 0, 0) };
    return { gfAtlas: A.uni, gfPaintA: A.pa, gfPaintB: A.pb, gfLod: A.lod, gfLod2: A.lod2, gfHeight: A.ph, gfAO: A.ao, gfSun: A.sun, gfLod3: A.lod3, gfLod4: A.lod4, gfEye: A.eye, gfPageP: A.pgp };
  };
  // the continuous LOD: near (m) of this render, how many tufts a card stands for, on / off
  // widen: how much the survivors of the thinning widen to keep the cover (2.5: the turf showing through used to be the wrong colour;
  //  with the turf wearing the grass's own average — render/turfmatch.js — 1: the blades thin out over ground of the same colour)
  function setEye(THREE, p) { const U = uniforms(THREE); if (p) U.gfEye.value.set(p.x, p.y, p.z, 1); else U.gfEye.value.w = 0; }
  function setLod(THREE, near, cover, on, cardsOnly, widen, px) { const U = uniforms(THREE); U.gfLod.value.set(near, cover, cardsOnly ? 1 : 0, on ? 1 : 0); U.gfLod2.value.x = (Q('grass.widenOld', true) ? -1 : 1) * (widen == null ? 2.5 : Math.max(1, widen));
    if (px) U.gfLod4.value.set(px.ppr, px.full, px.card, 1); else U.gfLod4.value.w = 0;
    U.gfLod3.value.set(Q('grass.cardStart', 3), Math.max(Q('grass.cardStart', 3) + 0.5, Q('grass.cardEnd', 6)), Q('grass.fadeFloor', 0.12), Q('grass.fadePow', 1)); }

  // ── one tuft (the JS twin of gfTuft below) ─────────────────────────────────────────────────────────────────────────────
  // out: { x, y (mm), lean, turn (rad), h (m), bump (mm), r4, dry, odd, hue }; false = no tuft at i
  // forList: the cell lists' test — no paint (painted-out tufts stay listed; the GPU collapses them, a stroke rebuilds nothing)
  function tuft(lw, seed, ch, i, out, forList) {
    let h = hash((seed + Math.imul(i, GOLD)) >>> 0);
    const u0 = (h >>> 8) / 16777216;
    const next = () => { h = hash((h + STEP) >>> 0); return (h >>> 8) / 16777216; };
    const u1 = next(), r1 = next(), r2 = next(), r3 = next(), r4 = next(), rT = next(), rD = next(), rP = next(), rK = next();   // (rK: gfTuft's hollow cull — the rings' CPU twin)
    const C = lw.C, x = ch.ix * C + u0 * C, y = ch.iy * C + u1 * C, m = lw.gf;
    const ti = Math.floor((x - m.x0) / m.cell), tj = Math.floor((y - m.y0) / m.cell);
    if (ti < 0 || tj < 0 || ti >= m.nx || tj >= m.ny) return false;
    const o = (tj * m.nx + ti) * 4, R = m.data[o]; if (!R) return false;
    const dry = m.data[o + 1] / 255;
    if (dry > 0 && r4 < dry * 0.45) return false;                     // dry ground: sparser
    const pa = m.pa, po = pa ? (Math.floor(tj / PK) * m.pnx + Math.floor(ti / PK)) * 4 : -1;
    if (!forList && po >= 0 && rD >= pa[po] / 255 * (YIELD[pa[po + 3] & 15] == null ? 1 : YIELD[pa[po + 3] & 15]) * Math.min(1, 1 / Math.pow(pScale(pa[po + 2]), 2))) return false;   // painted density × the ground's yield
    const band = Math.floor((x * -Math.sin(lw.a) + y * Math.cos(lw.a)) / lw.w), odd = ((band % 2) + 2) % 2 === 1;
    out.x = x; out.y = y; out.r4 = r4; out.dry = dry; out.odd = odd;
    out.lean = lw.stripes ? (odd ? 0.38 : -0.38) + (r1 - 0.5) * 0.35 : (r1 - 0.5) * 0.5;
    out.turn = r2 * 6.283;
    const clump = m.use.clump ? 0.35 + m.data[o + 2] / 255 * 1.6 : 1;
    out.hk = (0.7 + 0.6 * r3) * (1 - dry * 0.45) * clump;               // × lw.H × 'grass.height' = the tuft's height (mm)
    out.rK = rK; out.clumpK = clump; out.useClump = !!m.use.clump;         // (gfTuft drops a hollow's short tufts by these: render/grassringlive.js keeps)
    out.bump = (m.use.bump ? (R - 1) / 254 * lw.bumps : 0) + heightAt(lw, x, y);           // + the terrain's relief
    out.hue = m.use.hue ? m.data[o + 3] / 255 * 2 - 1 : 0;
    const T = lw.types || [0], tk = Math.min(T.length - 1, Math.floor(rT * T.length));
    out.slot = rT < dry ? 4 : T[tk];                                     // the blade type (an atlas slot)
    out.hmul = 1; out.tint = null;
    if (po >= 0) {
      out.hmul = pa[po + 1] / 128;                                       // painted height ×
      const pt = pType(pa[po + 2]); if (pt < 8) out.slot = pt;           // painted blade type
      out.hmul *= pScale(pa[po + 2]);                                    // painted scale
      const pb = m.pb; if (rP < pb[po + 3] / 255) out.tint = [Math.pow(pb[po] / 128, 2.2), Math.pow(pb[po + 1] / 128, 2.2), Math.pow(pb[po + 2] / 128, 2.2)];
    }
    return true;
  }

  // ── the live view's chunk: its numbers as one-element instanced attributes ─────────────────────────────────────────────
  const NAMES = ['gfI', 'gfA', 'gfB', 'gfC', 'gfD', 'gfE', 'gfF', 'gfC1', 'gfC2'];
  // the dry straw and the yellow-green drift, in linear light exactly as THREE.Color('#…') makes them (render/grass.js lw.straw / lw.yellow)
  const lin = (hex) => [0, 2, 4].map((i) => { const c = parseInt(hex.slice(1 + i, 3 + i), 16) / 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); });
  const v3s = (c) => 'vec3(' + c.map((x) => x.toFixed(6)).join(', ') + ')';
  function attrs(THREE, g, lw, ch, wide, hMm, list, full0) {
    const m = lw.gf, seed = seedOf(lw, ch), a = lw.a;
    const v4 = (n, x, y, z, w) => g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array([x, y, z, w]), 4, false, 1e9));
    const v3 = (n, c) => g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array([c.r, c.g, c.b]), 3, false, 1e9));
    v4('gfA', ch.ix * lw.C, ch.iy * lw.C, list ? -lw.C : lw.C, seed >>> 16);
    if (list) g.setAttribute('gfI', new THREE.InstancedBufferAttribute(list.length ? list : new Float32Array(1), 1));
    v4('gfB', seed & 0xffff, lw.top, hMm, wide);
    v4('gfC', m.u, m.v, m.nx, m.ny);
    v4('gfD', m.cell, m.x0, m.y0, m.use.bump ? lw.bumps : 0);
    // the vertex-attribute budget is tight (16 with gl_InstanceID on some GPUs): cos / sin of the stripe angle once (gfE), the
    // blade types packed into one float (4 slots × 3 bits + the count), straw and yellow as GLSL constants (STRAW / YELLOW)
    const T = (lw.types || [0]).slice(0, 4), tp = T.reduce((s, t, i) => s + (t & 7) * Math.pow(8, i), 0) + (T.length - 1) * 4096;
    v4('gfE', -Math.sin(a), Math.cos(a), lw.w, lw.stripes ? 1 : 0);
    v4('gfF', m.use.clump ? 1 : 0, m.use.hue ? 1 : 0, tp, full0 || 0);                  // w: the chunk's level-0 count (the LOD rank)
    v3('gfC1', lw.c1); v3('gfC2', lw.c2);
    return seed;
  }
  // the chunk's live tuft numbers (of its first `full`) by S × S cell, each list ascending (so its first n stay an even thinning)
  // CACHED per map (perf 2026-11-13): a chunk rebuilt by the screen-space LOD (orbit, zoom) asked the same lists again — ~8 ms each,
  // 40-80 rebuilds an orbit on Farnsworth. The lists read the map's ground + dry channels (rehole bumps m.ver), the chunk's seed and the paint under it (paintSig).
  const CL = new WeakMap();
  // THE PAINT UNDER ONE CHUNK as a number (its painted density, scale and ground, texel by texel): the lists below are cut to the painted
  // density, so a chunk's lists are rebuilt when — and only when — the paint under IT changes (a brush stroke rebuilds the chunks it touched)
  function paintSig(lw, ch) {
    const m = lw.gf, pa = m && m.pa; if (!pa || !m.pnx) return 0;
    const C = lw.C, pc = m.cell * PK, i0 = Math.max(0, Math.floor((ch.ix * C - m.x0) / pc)), i1 = Math.min(m.pnx - 1, Math.floor(((ch.ix + 1) * C - m.x0) / pc));
    const j0 = Math.max(0, Math.floor((ch.iy * C - m.y0) / pc)), j1 = Math.min(m.pny - 1, Math.floor(((ch.iy + 1) * C - m.y0) / pc));
    let h = 2166136261;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const o = (j * m.pnx + i) * 4; h = Math.imul(h ^ pa[o], 16777619); h = Math.imul(h ^ pa[o + 2], 16777619); h = Math.imul(h ^ (pa[o + 3] & 15), 16777619); }
    return h >>> 0;
  }
  function cellLists(lw, ch, full, S) {
    const m = lw.gf; let c = m && CL.get(m); if (m && !c) { c = new Map(); CL.set(m, c); }
    const key = seedOf(lw, ch) + '|' + ch.ix + ',' + ch.iy + '|' + full + '|' + S + '|' + lw.C + '|' + (m && m.ver || 0) + '|' + paintSig(lw, ch);
    const hit = c && c.get(key); if (hit) { c.delete(key); c.set(key, hit); return hit; }
    const lists = cellListsRaw(lw, ch, full, S);
    if (c) { c.set(key, lists); let bytes = 0; for (const v of c.values()) for (const l of v) bytes += l.byteLength;
      while (bytes > 48e6 && c.size > 1) { const k0 = c.keys().next().value; for (const l of c.get(k0)) bytes -= l.byteLength; c.delete(k0); } }
    return lists;
  }
  function cellListsRaw(lw, ch, full, S) {
    const C = lw.C, cw = C / S, seed = seedOf(lw, ch), t = {}, per = new Uint32Array(S * S), cellOf = new Uint16Array(full), live = new Uint8Array(full);
    // (2026-11-20, the beach cottage at 10 fps: the lists held EVERY candidate and the shader dropped the unpainted ones — sea and sand
    //  cells drew full instance counts, 26.7 M tufts in 5 650 draw calls for a lawn mostly sand and sea. Cut to the painted density here —
    //  the shader's own test (tuft(…, false)), so the picture is the same; empty cells build no mesh at all)
    for (let i = 0; i < full; i++) {
      if (!tuft(lw, seed, ch, i, t, false)) continue;
      const c = Math.min(S - 1, Math.floor((t.x - ch.ix * C) / cw)) + S * Math.min(S - 1, Math.floor((t.y - ch.iy * C) / cw));
      cellOf[i] = c; live[i] = 1; per[c]++;
    }
    const lists = []; for (let c = 0; c < S * S; c++) lists.push(new Float32Array(per[c]));
    const fill = new Uint32Array(S * S);
    for (let i = 0; i < full; i++) if (live[i]) { const c = cellOf[i]; lists[c][fill[c]++] = i; }
    return lists;
  }
  // how many of a chunk's tufts draw when its first n are asked for (a list: those below n)
  function drawn(list, n) { if (!list) return n; let lo = 0, hi = list.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid] < n) lo = mid + 1; else hi = mid; } return lo; }
  // free a chunk geometry WITHOUT the level's shared tuft buffers (its own attributes only)
  function freeGeo(g, shared) {
    for (const k of Object.keys(g.attributes)) if (shared.attributes[k] === g.attributes[k]) g.deleteAttribute(k);
    g.index = null; g.dispose();
  }

  // ── GLSL (vertex): gfTuft(out M, out col) — the same tuft as tuft() above ─────────────────────────────────────────────
  // T7 fine pages in the tufts' shader (they were OFF while they had textures of their own (2026-11-27: two more samplers — the live site's
  // shaders past 16 texture units); Quality 'terrain.finePages' (read once, at load) turns them on to test
  const FINE_PAGES = !(root.Quality && root.Quality.get && root.Quality.get('terrain.finePages') === false);   // (in the paint texture now: no samplers — on)
  const GLSL = `
attribute vec4 gfA; attribute vec4 gfB; attribute vec4 gfC; attribute vec4 gfD; attribute vec4 gfE; attribute vec4 gfF;
attribute vec3 gfC1; attribute vec3 gfC2; attribute float gfI;
uniform sampler2D gfAtlas; uniform sampler2D gfPaintA; uniform sampler2D gfPaintB;${FINE_PAGES ? ' uniform vec4 gfPageP;' : ''} uniform vec4 gfLod; uniform vec4 gfLod2; uniform vec4 gfEye; uniform sampler2D gfHeight; uniform sampler2D gfAO; uniform vec4 gfSun; uniform vec4 gfLod3; uniform vec4 gfLod4;
// RINGS (render/grassringlive.js, 'grass.rings'): GF_CELLS defined = an instance is a world CELL of grCellMm + a rank (render/grassrings.js's
// rectangles of cells round the eye), not a chunk's tuft number — which tuft only; everything after the identity is the same code
#ifdef GF_CELLS
uniform ivec4 grRect[4];
uniform ivec4 grPre;
uniform ivec4 grRing;
uniform float grFull;
uniform float grCellMm;
uniform int grLawnSeed;
uniform vec4 grCap;            // the chunks' count cap, per tuft: x kn (m) · y slop (m) · z 'grass.shadeThin' · w on
uniform vec4 grLevel;          // the chunks' LEVELS as a smooth share: 1 → ¼ over [x, y], → 1/16 over [z, w] (m) — a level's chunk holds only those tuft numbers
uniform vec4 grBand;           // where this kind grows, by the tuft's OWN distance (m): fades in over [x, x + y], out over [z − w, z] — round, never a ring's square
uniform sampler2D grCnMap;     // render/canopyshade.js's crown map (the same values: thinning under crowns, as shadeK on the CPU)
uniform vec4 grCnBox;
uniform vec3 grCnZ;
uniform float grCnK;
uniform float grCnOn;
#define GF_FULL grFull
#else
#define GF_FULL gfF.w
#endif
float gfDensOut = 1.0;                                     // the canopy's density here (painted density × clump height): the AO
float gfShadeOut = -1.0;                                   // PATCH SHADOW: the height (m above the tuft's root) the clumps towards the sun shade it to
float gfHhOut = 0.0;                                       // the tuft's height (m)
float gfFlatOut = 0.0;                                     // 0 … 1: how far a short clump's blades lie (render/grass.js splays them)
float gfAgeOut = 0.0;                                      // the tuft's age: 0 adult · 1 young · 2 old, dried (render/grass.js: hero blades on adults only)
// the terrain's relief (mm) at (x, y) mm: bilinear on the paint-aligned height grid (its map's place / 4) — JS twin: heightAt
float gfH(float x, float y) {
  vec2 pn = ceil(gfC.zw / 4.0), q = clamp(vec2((x - gfD.y) / (gfD.x * 4.0) - 0.5, (y - gfD.z) / (gfD.x * 4.0) - 0.5), vec2(0.0), pn - 1.0);
  ivec2 b = ivec2(gfC.xy) / 4, i0 = ivec2(floor(q)), i1 = min(i0 + 1, ivec2(pn) - 1); vec2 f = q - floor(q);
  float h00 = texelFetch(gfHeight, b + i0, 0).r, h10 = texelFetch(gfHeight, b + ivec2(i1.x, i0.y), 0).r;
  float h01 = texelFetch(gfHeight, b + ivec2(i0.x, i1.y), 0).r, h11 = texelFetch(gfHeight, b + i1, 0).r;
  return mix(mix(h00, h10, f.x), mix(h01, h11, f.x), f.y);
}
const vec3 gfS = STRAW; const vec3 gfY = YELLOW;
const float GF_YIELD[NG] = float[NG](YIELDS);
float gfSlotOut = 0.0;                                     // the tuft's blade type (an atlas slot), set by gfTuft
float gfSeedOut = 0.0;                                     // the tuft's own random (per-blade colours: render/grass.js gfBlade)
float gfDryOut = 0.0;                                      // how dry the ground is under it (0 … 1)
float gfCardOut = 0.0;                                     // 1 = a billboard card (gfB.w < 0: render/grasscards.js), set by gfTuft
uint gfHash(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float gfNext(inout uint h) { h = gfHash(h + 0x68E31DA4u); return float(h >> 8u) / 16777216.0; }

// PER-BLADE colour (realism pass, 2026-11-12): a tuft was one green; real tufts mix fresh, yellowing and dead leaves, tips browning.
// b = the blade's own random (its angle in the tuft × the tuft's seed): brightness ±18 %, a yellowing share, dead straw blades
// (4 % + more where the ground is dry), a brown tip on a third of them. JS twin: none yet (the tracer keeps the tuft's colour).
vec3 gfBlade(vec3 c, float a, float t) {
  float b1 = fract(sin(a * 12.9898 + gfSeedOut * 78.233) * 43758.5453), b2 = fract(b1 * 7.13 + 0.31), b3 = fract(b1 * 13.7 + 0.57), b4 = fract(b1 * 3.91 + 0.77);
  c *= 0.82 + 0.36 * b1;
  c = mix(c, c * vec3(1.28, 1.12, 0.62), b2 * b2 * 0.55);
  float dead = step(b3, 0.04 + gfDryOut * 0.35);
  c = mix(c, gfS * (0.55 + 0.35 * b2) * (0.45 + 0.55 * t), dead);
  c = mix(c, gfS * 0.75 * (0.45 + 0.55 * t), smoothstep(0.7, 1.0, t) * step(b4, 0.33) * 0.7);
  return c;
}
// THE MEADOW'S LARGE-SCALE COLOUR (2026-12-06, owner: "the original terrain had more texture variation … good near and far"): the
// turf's macro field (render/treelod.js macroTurf: brightness in three octaves ~23 / 140 / 690 m, drier yellow-tan fields and smaller
// dry patches, lusher hollows) was on the TURF only — the blades over it stayed one green and hid it (a 4 km valley read as a flat
// colour). The same field multiplies every tuft here (live chunks, rings, cards) and the turf (GrassField.MACRO_GLSL): one source.
// JS twin: macroTint (render/grass.js CPU tufts — the tracer / SSGI)
GF_MACRO_FIELD
bool gfTuft(out mat4 M, out vec3 col) {
  M = mat4(1.0); col = vec3(1.0);
  if (gfC.z < 2.0) return false;                           // not a grass chunk (the attribute's default)
  M = mat4(0.0); M[3][3] = 1.0;                            // no tuft: collapsed to a point
#ifdef GF_CELLS
  int grPer = max(grRing.x, 1), grCopy = gl_InstanceID / grPer, grRk = gl_InstanceID - grCopy * grPer;
  int grQ = grCopy < grPre.x ? 0 : (grCopy < grPre.y ? 1 : (grCopy < grPre.z ? 2 : 3));
  int grB0 = grQ == 0 ? 0 : (grQ == 1 ? grPre.x : (grQ == 2 ? grPre.y : grPre.z));
  ivec4 grRc = grRect[grQ];
  int grK = grCopy - grB0;
  int grIx = grRing.z + grRc.x + grK % grRc.z;
  int grIy = -(grRing.w + grRc.y + grK / grRc.z) - 1;
  uint seed = gfHash((uint(grIx + 1048576) * 73856093u) ^ (uint(grIy + 1048576) * 19349663u) ^ (uint(grLawnSeed) * 0x27d4eb2du) ^ 0x5bd1e995u);
  uint idx = uint(grRk);
#else
  uint seed = uint(gfA.w) * 65536u + uint(gfB.x);
  uint idx = gfA.z < 0.0 ? uint(gfI + 0.5) : uint(gl_InstanceID);      // an edge chunk: its list of live tufts
#endif
  uint h = gfHash(seed + idx * 0x9E3779B9u);
  float u0 = float(h >> 8u) / 16777216.0;
  float u1 = gfNext(h); float r1 = gfNext(h); float r2 = gfNext(h); float r3 = gfNext(h); float r4 = gfNext(h); float rT = gfNext(h); float rD = gfNext(h); float rP = gfNext(h);
#ifdef GF_CELLS
  float C = grCellMm, x = (float(grIx) + u0) * C, y = (float(grIy) + u1) * C;
#else
  float C = abs(gfA.z), x = gfA.x + u0 * C, y = gfA.y + u1 * C;
#endif
  int ti = int(floor((x - gfD.y) / gfD.x)), tj = int(floor((y - gfD.z) / gfD.x));
  if (ti < 0 || tj < 0 || ti >= int(gfC.z) || tj >= int(gfC.w)) return false;
  vec4 f = texelFetch(gfAtlas, ivec2(int(gfC.x) + ti, int(gfC.y) + tj), 0);
  float R = floor(f.r * 255.0 + 0.5); if (R < 0.5) return false;
  float dry = floor(f.g * 255.0 + 0.5) / 255.0;
  if (dry > 0.0 && r4 < dry * 0.45) return false;
  // the painted maps (a paint texel = 4 × 4 field texels; the maps sit at multiples of 4 in the atlas)
  ivec2 pq = ivec2((int(gfC.x) + ti) / 4, (int(gfC.y) + tj) / 4);
  vec4 pa = texelFetch(gfPaintA, pq, 0), pb = texelFetch(gfPaintB, pq, 0);
  // T7: a FINE page for this paint texel (render/grassfield.js pagesOf): the paint at the tuft's own spot — a 30 cm path keeps its tufts off
  ${FINE_PAGES ? '' : '/*'}
  if (gfPageP.z > 0.5) { vec4 pg = texelFetch(gfPaintA, pq + ivec2(0, int(gfPageP.w)), 0);
    if (pg.b > 0.5) { int pid = int(floor(pg.r * 255.0 + 0.5)) * 256 + int(floor(pg.g * 255.0 + 0.5)) - 1, PGn = int(gfPageP.x), ppr = int(gfPageP.y);
      vec2 fq = (vec2(gfC.x + (x - gfD.y) / gfD.x, gfC.y + (y - gfD.z) / gfD.x)) / 4.0 - vec2(pq);
      ivec2 ft = clamp(ivec2(fq * float(PGn)), ivec2(0), ivec2(PGn - 1));
      pa = texelFetch(gfPaintA, ivec2((pid % ppr) * PGn, 2 * int(gfPageP.w) + (pid / ppr) * PGn) + ft, 0); } }
  ${FINE_PAGES ? '' : '*/'}
  // the continuous LOD: this tuft's rank against the density curve of its distance (blades thin out, cards fade in)
  bool card = gfB.w < 0.0;
  float gd = distance(vec3(x * 0.001, gfB.y * 0.001, -y * 0.001), gfEye.w > 0.5 ? gfEye.xyz : cameraPosition);
  // (near / d)², but never below the far ring's 1/16 (measured: lower, the far lawn went pale — the turf showing through)
  // the knee at near / 2: the curve is ¼ where the mid ring (¼ of the tufts) begins, at near — no step at a chunk's edge
  // LOD TRANSITION (realism pass 2026-11-12, owner: "billboards transition too quickly from high-res grass — a linear fade that first makes
  // bigger, sparser grass patches, and billboards only very far out"): the blades thin as (near/2 ÷ d)^gfLod3.w (1: linear, was 2) down
  // to gfLod3.z (0.12, was 1/16), the thinned tufts widen (gfLod2.x) and grow a little; the cards fade in from gfLod3.x to gfLod3.y × the
  // near ring (3 → 6, was 1 → 2)
  float kn = gfLod.x * 0.5, tgt = gd <= kn ? 1.0 : max(gfLod3.z, pow(kn / gd, gfLod3.w)), cmix = gfLod.z > 0.5 ? 1.0 : smoothstep(gfLod.x * gfLod3.x, gfLod.x * gfLod3.y, gd), rank = float(idx) / max(1.0, GF_FULL);
  // SCREEN-SPACE LOD (2026-11-12, owner: "would the meshlet-style solver benefit from a more linear approach"): the density by the tuft's
  // ON-SCREEN height, as a cluster LOD picks its level by screen-space error — px = its height ÷ distance × pixels per radian, full at
  // gfLod4.y px, then ∝ px (linear in 1/d by nature) down to the floor; cards fade in as px falls from gfLod4.z to 0.4 × it. It follows
  // the resolution, the lens and the camera's height by itself. Quality 'grass.lodPx' (true), 'grass.lodPxFull' (60), 'grass.cardPx' (10).
  if (gfLod4.w > 0.5) { float pxT = gfB.z * 0.001 / max(gd, 0.05) * gfLod4.x; tgt = max(gfLod3.z, min(1.0, pxT / gfLod4.y)); cmix = gfLod.z > 0.5 ? 1.0 : 1.0 - smoothstep(gfLod4.z * 0.4, gfLod4.z, pxT); }
  if (gfLod.w > 0.5 && GF_FULL > 0.0) { if (card ? rank * gfLod.y >= tgt * cmix : rank >= tgt * (1.0 - 0.6 * cmix)) return false; }
  // A TUFT COMES AND GOES BY GROWING (2026-12-11, owner: "tufts appearing from nowhere"): the last gfFw of the tufts a rule keeps are
  // drawn smaller, down to nothing at the rule's edge - gfFd, a factor of the tuft's size. gfFw = grCap.w - 1 (the rings; 0 = as before).
  float gfFd = 1.0, gfFw = 0.0;
#ifdef GF_CELLS
  gfFw = max(grCap.w - 1.0, 0.0);
  if (gfFw > 0.0 && !card && gfLod.w > 0.5 && GF_FULL > 0.0) { float gfT0 = tgt * (1.0 - 0.6 * cmix); gfFd = min(gfFd, smoothstep(0.0, gfFw, (gfT0 - rank) / max(gfT0, 1e-4))); }
#endif
  // THE SHARE OF TUFTS KEPT HERE, by EVERY thinning rule (2026-12-11): the screen-size curve above, and in the rings the cap and the
  // levels below. The widening (comp) followed the curve alone, so where the cap or a level thinned to 1/16 the tufts stayed narrow.
  float gfKp = gfLod.w > 0.5 ? tgt * (1.0 - 0.6 * cmix) : 1.0;
#ifdef GF_CELLS
  // THE CHUNKS' OWN CAP, per tuft (render/grass.js tick: a chunk draws the prefix (kn / d)² of its tufts, ≥ 1/16, × its canopy shade —
  // render/grass.js shadeK, 5 sky samples a chunk there, the tuft's own spot here), judged where the tuft's chunk would begin (d − slop)
  if (grCap.w > 0.5) {
    float dc = max(0.0, gd - grCap.y), capT = dc <= grCap.x ? 1.0 : max(0.0625, (grCap.x * grCap.x) / (dc * dc)), sky = 1.0;
    if (!card) gfKp = min(gfKp, capT);                         // (before the canopy's shade and the band's fade: those are meant to thin)
    if (grCnOn > 0.5) {
      vec2 cu = (vec2(x * 0.001, -y * 0.001) - grCnBox.xy) * grCnBox.z;
      if (cu.x > 0.0 && cu.y > 0.0 && cu.x < 1.0 && cu.y < 1.0) {
        vec4 cc = textureLod(grCnMap, cu, 0.0);
        float clo = grCnZ.x + cc.g * grCnZ.y, chi = grCnZ.x + cc.b * grCnZ.y, cwt = clamp((chi - gfB.y * 0.001) / max(chi - clo, 0.5), 0.0, 1.0);
        sky = exp(-grCnK * cc.r * 8.0 * cwt);
      }
    }
    capT *= 1.0 - grCap.z + grCap.z * pow(sky, 0.7);
    // (the blades' end, the cards' start and end: a smooth thinning round the eye — the chunks' levels were squares, rings are squares too)
    capT *= (grBand.y > 0.0 ? smoothstep(grBand.x, grBand.x + grBand.y, gd) : step(grBand.x, gd)) * (grBand.w > 0.0 ? 1.0 - smoothstep(grBand.z - grBand.w, grBand.z, gd) : step(gd, grBand.z));
    if (card ? rank * gfLod.y >= capT : rank >= capT) return false;
    if (gfFw > 0.0 && !card) gfFd = min(gfFd, smoothstep(0.0, gfFw, (capT - rank) / max(capT, 1e-4)));
    float gfLv = exp2(-2.0 * (smoothstep(grLevel.x, grLevel.y, gd) + smoothstep(grLevel.z, grLevel.w, gd)));
    if (rank >= gfLv) return false;
    if (gfFw > 0.0 && !card) gfFd = min(gfFd, smoothstep(0.0, gfFw, (gfLv - rank) / max(gfLv, 1e-4)));
    if (!card) gfKp = min(gfKp, gfLv);
  }
#endif
  // WIDER AS THEY THIN: kept^-0.6 (the cover falls as kept^0.4, not as kept; the full power keeps the cover but brightens the lawn), up
  // to |gfLod2.x| (Quality 'grass.widen', 4). gfLod2.x < 0 = the rule before (Quality 'grass.widenOld': 1 / sqrt of the curve alone,
  // x 2.2). MEASURED 2026-12-11 (dev/treegen-lab patchWalk): the eye moved 0.25 m, the new rule changed 66 per mille of the near pixels,
  // the rule before 19, no widening 11 - every tuft's width follows its distance. So the rule before is the DEFAULT again ('grass.widenOld'
  // true); false = this one, for a far band only once the near grass is at full density. Decide by 2027-01-11.
  float gfWx = abs(gfLod2.x);
  float comp = card ? 1.0 : gfLod2.x < 0.0 ? (gfLod.w > 0.5 ? clamp(inversesqrt(max(tgt * (1.0 - 0.6 * cmix), 0.016)), 1.0, gfWx) : 1.0) : clamp(pow(max(gfKp, 0.02), -0.6), 1.0, gfWx);
  float gnd = float(int(floor(pa.a * 255.0 + 0.5)) & 15);                         // (the high bits: a painted look)
  float pBy = floor(pa.b * 255.0 + 0.5), pk = pBy > 254.0 ? 0.0 : floor(pBy / 9.0), pS = pk < 0.5 ? 1.0 : 0.25 + (pk - 1.0) * (1.75 / 26.0);   // painted scale
  if (rD >= pa.r * (gnd < 0.5 ? 1.0 : GF_YIELD[int(min(gnd, NG1))]) * min(1.0, 1.0 / (pS * pS))) return false;      // painted density × the ground's yield
  float nT = floor(gfF.z / 4096.0) + 1.0, tk = min(nT - 1.0, floor(rT * nT));
  gfSlotOut = rT < dry ? 4.0 : mod(floor(gfF.z / pow(8.0, tk)), 8.0);
  gfSeedOut = rP * 97.0 + r3; gfDryOut = dry;
  float ptype = pBy > 254.0 ? 8.0 : mod(pBy, 9.0); if (ptype < 8.0) gfSlotOut = ptype;
  float band = floor((x * gfE.x + y * gfE.y) / gfE.z); bool odd = mod(band, 2.0) > 0.5;
  float lean = gfE.w > 0.5 ? (odd ? 0.38 : -0.38) + (r1 - 0.5) * 0.35 : (r1 - 0.5) * 0.5;
  float clump = gfF.x > 0.5 ? 0.35 + floor(f.b * 255.0 + 0.5) / 255.0 * 1.6 : 1.0;
  // SHORT GRASS LIES FLATTER (realism pass 2026-11-12, owner: "smaller grass patches should not be smaller plantules but flatter — those
  // very small blades do very small work to cover the ground and waste memory"): below the mean clump the blades keep most of their
  // length (× 0.76 at the shortest) and LIE — splayed out from the tuft's centre up to gfLod2.w rad (render/grass.js) — and a hollow
  // keeps fewer tufts (gfLod2.z at the shortest: each flat tuft covers more ground). Cards (far) keep all theirs: the far cover.
  float rK = gfNext(h);
  if (!card && gfF.x > 0.5 && clump < 1.0 && rK > mix(gfLod2.z, 1.0, clamp((clump - 0.35) / 0.65, 0.0, 1.0))) return false;
  // PLANT AGES (realism pass 2026-11-12, owner: "young plantules, adults with thicker blades, dried old plantules covering the floor"):
  // per tuft — OLD (8 % + 40 % × the dryness): straw, lying flat over the ground; YOUNG (12 %): short, narrow, a fresh yellow-green,
  // upright; ADULT: thicker blades. Cards (far) stay adult: the far turf's tint averages the same mix (render/turfmatch.js).
  float rA = gfNext(h), oldK = 0.08 + dry * 0.4;
  gfAgeOut = card ? 0.0 : rA < oldK ? 2.0 : rA < oldK + 0.12 ? 1.0 : 0.0;
  // the LIE eases in (owner: "a smoother transition between standing and lying grass"): a smoothstep over the clump heights 1.1 → 0.45,
  // each tuft its own share of it (× 0.75 … 1.25); old tufts lie anyway, young ones stand
  gfFlatOut = gfF.x > 0.5 && !card ? clamp(smoothstep(1.1, 0.45, clump) * (0.75 + 0.5 * fract(rK * 7.31)), 0.0, 1.0) : 0.0;
  if (gfAgeOut > 1.5) gfFlatOut = max(gfFlatOut, 0.85); else if (gfAgeOut > 0.5) gfFlatOut = 0.0;
  gfDensOut = clamp(pa.r * clump, 0.0, 1.6);
  float clumpL = (clump < 1.0 ? mix(1.0, clump, 0.45) : clump) * (gfAgeOut > 1.5 ? 1.05 : gfAgeOut > 0.5 ? 0.6 : 1.0);
  float hh = gfB.z * (0.7 + 0.6 * r3) * (1.0 - dry * 0.45) * clumpL * 0.001 * (floor(pa.g * 255.0 + 0.5) / 128.0) * pS;
  gfHhOut = hh;
  // PATCH SHADOW (realism pass 2026-11-12, owner: taller patches must shade the grass beside them): three steps towards the sun
  // (110 · 440 · 990 mm) in the field's own clump heights — where a neighbour's top stands above the sun ray rising from here, the
  // blades below that line lose the sun (render/grass.js vGfPatch). A heightfield shadow from data already read: no shadow map.
  if (gfSun.w > 0.5 && gfF.x > 0.5) {
    for (int k = 1; k <= 3; k++) {
      float dmm = float(k * k) * 110.0, xs = x + gfSun.x * dmm, ys = y + gfSun.y * dmm;
      int ti2 = int(floor((xs - gfD.y) / gfD.x)), tj2 = int(floor((ys - gfD.z) / gfD.x));
      if (ti2 < 0 || tj2 < 0 || ti2 >= int(gfC.z) || tj2 >= int(gfC.w)) continue;
      vec4 f2 = texelFetch(gfAtlas, ivec2(int(gfC.x) + ti2, int(gfC.y) + tj2), 0);
      if (f2.r < 0.002) continue;
      float hn = gfB.z * (0.35 + floor(f2.b * 255.0 + 0.5) / 255.0 * 1.6) * 0.0011;
      gfShadeOut = max(gfShadeOut, hn - dmm * 0.001 * gfSun.z);
    }
  }
  float bump = (gfD.w > 0.0 ? (R - 1.0) / 254.0 * gfD.w : 0.0) + gfH(x, y);       // + the terrain's relief
  // Euler YXZ (lean · cos a, turn, −lean · sin a) as three.js makes it, then T · R · S
  float ex = lean * gfE.y, ey = r2 * 6.283, ez = lean * gfE.x;              // (lean · cos a, turn, −lean · sin a)
  float a = cos(ex), b = sin(ex), c = cos(ey), d = sin(ey), e = cos(ez), ff = sin(ez);
  float ce = c * e, cf = c * ff, de = d * e, df = d * ff;
  float wAge = gfAgeOut > 1.5 ? 1.0 : gfAgeOut > 0.5 ? 0.8 : 1.12;                 // (young narrow, adults thicker)
  vec3 s = vec3(hh * gfB.w * comp * wAge, hh * (1.0 + (min(comp, 2.2) - 1.0) * 0.2), hh * gfB.w * comp * wAge);   // (a thinned tuft: wider, a little taller)
  s *= gfFd;
  M[0] = vec4(vec3(ce + df * b, a * ff, cf * b - de) * s.x, 0.0);
  M[1] = vec4(vec3(de * b - cf, a * e, df + ce * b) * s.y, 0.0);
  M[2] = vec4(vec3(a * d, -b, a * c) * s.z, 0.0);
  M[3] = vec4(x * 0.001, (gfB.y + bump) * 0.001, -y * 0.001, 1.0);
  if (card) {                                              // a CARD: facing the camera, upright seen level → flat and square seen from above
    vec3 r0 = M[3].xyz, vd = normalize(cameraPosition - r0);
    float el = clamp(vd.y, 0.0, 1.0);
    vec3 rt = vd.y > 0.999 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), vd)), up = cross(vd, rt);
    float w = -gfB.w * hh, ht = hh * mix(1.0, 3.0, el);
    M[0] = vec4(rt * w, 0.0); M[1] = vec4(up * ht, 0.0); M[2] = vec4(vd * w, 0.0); M[3] = vec4(r0 - up * ht * 0.5 * el, 1.0);
    gfCardOut = 1.0 + el;
  }
  col = mix(gfE.w > 0.5 && odd ? gfC2 : gfC1, gfS, dry * 0.85) * (0.8 + 0.4 * r4);
  // PATCH TONE (realism pass 2026-11-12, owner: patches to the horizon): taller clumps catch more light, the short grass in the hollows
  // less (the sky's share too) — × 1 + tone · (clump − its mean) · 1.4, the mean kept (render/turfmatch.js tint does the same: the far
  // turf and cards carry the patches the near blades show). Strength gfLod2.y = Quality 'grass.patchTone' (0.6)
  if (gfF.x > 0.5) col *= 1.0 + gfLod2.y * (f.b - 0.406) * 1.4;
  if (gfAgeOut > 1.5) col = gfS * (0.55 + 0.35 * r4); else if (gfAgeOut > 0.5) col *= vec3(1.08, 1.2, 0.72);   // (old: straw · young: fresher)
  if (gfF.y > 0.5) { float hu = floor(f.a * 255.0 + 0.5) / 255.0 * 2.0 - 1.0; if (hu > 0.0) col = mix(col, gfY, hu * 0.45); else if (hu < 0.0) col *= 1.0 + hu * 0.35; }
  if (rP < pb.a) col *= pow(floor(pb.rgb * 255.0 + 0.5) / 128.0, vec3(2.2));      // the painted colour ×, with its probability
  col *= gfMacroTint(vec2(x, -y) * 0.001, 0.0);                                           // the meadow's large-scale colour (one field with the turf)
  col *= texelFetch(gfAO, pq, 0).r;                                                  // the fake occlusion: under and round what stands here (render/grassao.js)
  return true;
}
`;
  // the blade atlas (shared uniforms; a neutral texel — ratio 1, no gloss, no light through — until the files arrive)
  const BL = new WeakMap();
  function blades(THREE) {
    let B = BL.get(THREE); if (B) return B;
    const px = (v) => { const t = new THREE.DataTexture(new Uint8Array(v), 1, 1); t.needsUpdate = true; return t; };
    B = { col: { value: px([128, 128, 128, 255]) }, mat: { value: px([0, 0, 0, 255]) } }; BL.set(THREE, B);
    if (THREE.TextureLoader && root.document) {
      const L = new THREE.TextureLoader();
      for (const [k, f] of [['col', 'blades.jpg'], ['mat', 'blades_mat.jpg']]) L.load('textures/grass/' + f + '?v=2', (t) => {
        if ('colorSpace' in t) t.colorSpace = THREE.NoColorSpace != null ? THREE.NoColorSpace : '';   // data, not a picture
        t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.anisotropy = 1; B[k].value = t;      // mipmaps, no anisotropy: thin blades x heavy overdraw (measured: 4x cost ~5 ms)
        if (root.View3D && root.View3D.invalidate) root.View3D.invalidate(); if (root.Scene) root.Scene.requestRender();
      });
    }
    return B;
  }
  // lawn kinds → blade slots (0 green · 1 green-b · 2 fine · 3 blue-green · 4 dry · 5 dark · 6 green-m · 7 fine-m)
  // (wild: unmown, uneven grass of several species — green, fine, blue-green and dark blades side by side; owner 2026-11-11: "wild grass
  //  with more variety")
  const TYPES = { short: [0, 1, 6, 7], meadow: [0, 1, 3, 5], wild: [0, 2, 3, 5] };
  // (NG / NG1 are bare tokens replaced EVERYWHERE in the template: no identifier may contain 'NG' — 'GF_RING' became 'GF_RI13', 2026-11-27)
  // (the field's GLSL and its JS twin: the same hash and value noise; w = world metres (x, −y) — exMacroP.xz of the turf)
  const MACRO_GLSL = `
float gfMH(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float gfMN(vec2 p) { vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gfMH(i), gfMH(i + vec2(1.0, 0.0)), u.x), mix(gfMH(i + vec2(0.0, 1.0)), gfMH(i + vec2(1.0, 1.0)), u.x), u.y); }
// (value noise sums sit near their mean: the first field's ±0.3 … 0.5 octaves were ~±5 % brightness on screen — a flat colour. Now four
//  octaves 9 / 35 / 140 / 690 m at ~±14 %, dry fields + patches + spots, and lush dark hollows of their own)
// gfMacroF: (brightness v, DRY 0..1, lusher −hue 0..1, LUSH hollow 0..1) — the turf's photo variants follow the same fields (render/treelod.js)
// CLUMPS (2026-12-06): the grass photos hold only 4–6 % contrast at metre scales (measured) — from 20 m out a meadow's grain is its
// clumps and their shade: two fine octaves 1.6 / 4 m, faded by their size ON SCREEN (fw = the pixel's footprint in m; 0 = full —
// a tuft's root): no shimmer far off (screen-space LOD)
vec4 gfMacroF(vec2 w, float fw) {
  float v = (gfMN(w / 1.6 + 9.0) - 0.5) * 0.4 * (1.0 - smoothstep(0.25, 0.6, fw / 1.6)) + (gfMN(w / 4.0 - 6.0) - 0.5) * 0.4 * (1.0 - smoothstep(0.25, 0.6, fw / 4.0))
    + (gfMN(w / 9.0 + 3.0) - 0.5) * 0.35 + (gfMN(w / 35.0 + 5.0) - 0.5) * 0.4 + (gfMN(w / 140.0 + 17.0) - 0.5) * 0.45 + (gfMN(w / 690.0 - 41.0) - 0.5) * 0.4;
  float hue = (gfMN(w / 260.0 + 9.0) - 0.5) * 2.0 + (gfMN(w / 55.0 - 3.0) - 0.5) * 1.4 + (gfMN(w / 17.0 + 11.0) - 0.5) * 0.8;   // wide fields, patches, spots
  return vec4(v, smoothstep(0.05, 0.8, hue), clamp(-hue, 0.0, 1.0), smoothstep(0.58, 0.82, gfMN(w / 90.0 - 23.0) * 0.75 + gfMN(w / 21.0 + 7.0) * 0.25));
}
vec3 gfMacroTint(vec2 w, float fw) {
  vec4 f = gfMacroF(w, fw);
  return (1.0 + f.x) * mix(vec3(1.0), vec3(1.45, 1.12, 0.5), f.y) * mix(vec3(1.0), vec3(0.84, 1.06, 0.92), f.z) * mix(vec3(1.0), vec3(0.72, 0.9, 0.8), f.w);
}`;
  const fr1 = (v) => v - Math.floor(v), sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mH = (x, y) => { x = fr1(x * 0.1031); y = fr1(y * 0.1030); const d = x * (y + 33.33) + y * (x + 33.33); x += d; y += d; return fr1((x + y) * x); };
  const mN = (x, y) => { const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = mH(i, j), b = mH(i + 1, j), c = mH(i, j + 1), d = mH(i + 1, j + 1); return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v; };
  function macroTint(wx, wz, out) {                                   // → [r, g, b] multiplier at world metres (wx, wz) — gfMacroTint's twin
    const v = (mN(wx / 1.6 + 9, wz / 1.6 + 9) - 0.5) * 0.4 + (mN(wx / 4 - 6, wz / 4 - 6) - 0.5) * 0.4 + (mN(wx / 9 + 3, wz / 9 + 3) - 0.5) * 0.35 + (mN(wx / 35 + 5, wz / 35 + 5) - 0.5) * 0.4 + (mN(wx / 140 + 17, wz / 140 + 17) - 0.5) * 0.45 + (mN(wx / 690 - 41, wz / 690 - 41) - 0.5) * 0.4;
    const hue = (mN(wx / 260 + 9, wz / 260 + 9) - 0.5) * 2 + (mN(wx / 55 - 3, wz / 55 - 3) - 0.5) * 1.4 + (mN(wx / 17 + 11, wz / 17 + 11) - 0.5) * 0.8, s1 = sm(0.05, 0.8, hue), s2 = Math.max(0, Math.min(1, -hue));
    const l = sm(0.58, 0.82, mN(wx / 90 - 23, wz / 90 - 23) * 0.75 + mN(wx / 21 + 7, wz / 21 + 7) * 0.25);
    const o = out || [0, 0, 0]; o[0] = (1 + v) * (1 + 0.45 * s1) * (1 - 0.16 * s2) * (1 - 0.28 * l); o[1] = (1 + v) * (1 + 0.12 * s1) * (1 + 0.06 * s2) * (1 - 0.1 * l); o[2] = (1 + v) * (1 - 0.5 * s1) * (1 - 0.08 * s2) * (1 - 0.2 * l); return o;
  }
  const GLSL_OUT = GLSL.replace('GF_MACRO_FIELD', MACRO_GLSL).replace('STRAW', v3s(lin('#b9a263'))).replace('YELLOW', v3s(lin('#8e9a44'))).replace('YIELDS', YIELD.map((v) => v.toFixed(3)).join(', ')).replace(/NG1/g, (YIELD.length - 1).toFixed(1)).replace(/NG/g, String(YIELD.length));
  // the painted ground under (x, y) mm of a lawn (0 = its grass) — the details (greenery) and the tracer ask it
  // THE LAWN'S QUESTIONS (was in render/grass.js objects(); here since 2026-11-20 so the details worker — render/greenjobs.js — asks the
  // same): is (x, y) on its land (the outline minus its holes: cut-outs), on the grass (and not under its painted water), the water's level
  function bindLawn(lw) {
    const e = lw.e, inside = lw.inside;
    const onLand = (x, y) => (root.CARVE ? root.CARVE.contains(e.pts, lw.holes || (lw.holes = root.CARVE.holesOf(root.Store && root.Store.state && root.Store.state.model, e)), x, y) : inside(e.pts, x, y));
    // … and not under its painted water: the relief there is below the water level (leaves, dandelions, weeds, flowers keep out)
    const lvlW = (e.waterLevel != null ? +e.waterLevel : -150) + 30;
    const nearW = (x, y) => [[0, 0], [250, 0], [-250, 0], [0, 250], [0, -250]].some(([dx, dy]) => groundAt(lw, x + dx, y + dy) === WATER_G);   // (in it or on its shore)
    lw.onLand = onLand; lw.waterZ = e.waterLevel != null ? +e.waterLevel : -150;          // (water lilies: on the outline, at the water's surface)
    lw.waterAt = (x, y) => { const l = waterLevelAt(e, x, y); return l == null ? lw.waterZ : l; };   // (its own pond's level)
    lw.on = (x, y) => onLand(x, y) && !(lw.gf && hasWater(lw.e) && heightAt(lw, x, y) < ((waterLevelAt(e, x, y) ?? lvlW - 30) + 30) && nearW(x, y));
    return lw;
  }
  // (the worker: the relief and the scenery layer the page computed for a terrain — reliefOf / sceneryAt read them there)
  function adopt(id, o) { if (!RO) RO = new Map(); RO.set(id, (o && o.relief) || null); }
  // what a terrain's details depend on beyond its element and map: its paint versions, its heights' version, its decoded paint
  const verOf = (id) => { const P = (RLF.get(id) || {}).P || {}; return (VER.get(id) || 0) + ':' + (P.fver || 0) + ':' + pid(P.A); };      // (P3: the field's version + its baked texels — no paint)
  function groundAt(lw, x, y) {
    const m = lw.gf; if (!m || !m.pa) return 0;
    const ti = Math.floor((x - m.x0) / m.cell), tj = Math.floor((y - m.y0) / m.cell);
    if (ti < 0 || tj < 0 || ti >= m.nx || tj >= m.ny) return 0;
    return m.pa[(Math.floor(tj / PK) * m.pnx + Math.floor(ti / PK)) * 4 + 3] & 15;
  }
  // how much TURF grows at (x, y): the painted density × its ground's yield (dug soil, gravel: almost none) — the details ask it
  function turfAt(lw, x, y) {
    const m = lw.gf; if (!m || !m.pa) return 1;
    const ti = Math.floor((x - m.x0) / m.cell), tj = Math.floor((y - m.y0) / m.cell);
    if (ti < 0 || tj < 0 || ti >= m.nx || tj >= m.ny) return 1;
    const o = (Math.floor(tj / PK) * m.pnx + Math.floor(ti / PK)) * 4, g = m.pa[o + 3] & 15;
    return (m.pa[o] / 255) * (g ? YIELD[Math.min(g, YIELD.length - 1)] : 1);
  }
  // WATER LILIES painted at (x, y), 0…1: on a water texel its height byte above 128 (modeler/terrainpaint.js lilies), elsewhere none
  // THE SCENERY LAYER (owner 2026-11-12: "water lilies, flowers and other ad hoc scenery painted regardless of the ground type"): its own
  // grid in e.paint.s (modeler/terrainpaint.js Scenery), apart from ground and look — r flower cover, g the species (0 = the terrain's
  // mix, i + 1 = render/greenery.js FLOWERS[i]), b water-lily cover (grown on its water only). Read raw (not through earthworks).
  // (P3, POLYLINES ONLY: the painted SCENERY layer — flowers, water lilies, sea-floor life, fallen leaves painted per texel (e.paint.s) — is
  //  read no more: none until scenery comes as polylines (P5). The readers keep their answers for "nothing painted")
  const sceneryAt = () => null, hasScenery = () => false, seaLifeAt = () => 1, lilyAt = () => 0;
  // the GROUND painted at (x, y) on terrain e, its key ('grass', 'sand', 'asphalt' … GROUNDS) — js/walk3d.js's footsteps; no paint: 'grass'
  function groundKey(e, x, y) {
    const c = e && reliefOf(e); if (!c || !c.A) return 'grass';
    const i = Math.floor((x - c.x0) / c.cell), j = Math.floor((y - c.y0) / c.cell);
    if (i < 0 || j < 0 || i >= c.nx || j >= c.ny) return 'grass';
    const g = c.A[(j * c.nx + i) * 4 + 3] & 15; return (GROUNDS[g] && GROUNDS[g][0]) || 'grass';
  }
  // the painted LILY cover round (x, y) on terrain e, 0 … 1: the most of the 3 × 3 scenery cells round it (a pad reaches past its cell) —
  // render/water.js calms the waves there (lily pads lie on still water: 2026-11-25, they z-fought the waves). No lilies painted: 0
  const lilyCover = () => 0;                                              // (P3: no painted lilies — see sceneryAt)
  // the painted greenery look under (x, y): 0 = the terrain's own, i = render/greenery.js LOOKS (in order) i − 1
  function lookAt(lw, x, y) {
    const m = lw.gf; if (!m || !m.pa) return 0;
    const ti = Math.floor((x - m.x0) / m.cell), tj = Math.floor((y - m.y0) / m.cell);
    if (ti < 0 || tj < 0 || ti >= m.nx || tj >= m.ny) return 0;
    const a = m.pa[(Math.floor(tj / PK) * m.pnx + Math.floor(ti / PK)) * 4 + 3]; return (a & 15) === WATER_G ? 0 : a >> 4;      // (water: its bits are a water type)
  }
  // the painted water's types: the LOOKS key of a type number (0 = the terrain's own) · the number of a key
  const waterKey = (e, t) => { const K = root.WATER ? Object.keys(root.WATER.LOOKS) : []; return (t > 0 && K[t - 1]) || (e && e.waterLook) || 'pond'; };
  const waterType = (k) => { const K = root.WATER ? Object.keys(root.WATER.LOOKS) : []; return Math.max(0, K.indexOf(k) + 1); };
  // the sun for the patch shadow: dir = the world direction TO the sun (y up); on = Quality 'grass.patchShadow' (true)
  function setSun(THREE, dir, on) {
    const U = uniforms(THREE), u = U.gfSun, h = Math.hypot(dir.x, dir.z);
    U.gfLod2.value.y = Q('grass.patchTone', 0.3); U.gfLod2.value.z = Q('grass.hollowKeep', 0.55); U.gfLod2.value.w = Q('grass.flatLie', 1.05);
    if (!(h > 1e-4) || !(dir.y > 0.02) || on === false) { u.value.w = 0; return; }
    u.value.set(dir.x / h, -dir.z / h, dir.y / h, 1);
  }
  // (P3: does a terrain's field draw anything on it — water, ground areas, paths, woods, height lines, earthworks? the gates that were `e.paint`)
  const fielded = (e) => { const P = e && reliefOf(e), h = P && P.hin; return !!(h && (h.elements.length || h.heights.length || h.earthworks.length || (h.corridors && h.corridors.length))); };
  root.GrassField = { MACRO_GLSL, macroTint, fielded, texBusy, pageJobs: () => [...PAGEJOB.entries()].map(([id, J]) => { const B = [...J.blocks.values()]; return { id, blocks: B.length, texels: B.reduce((a, b) => a + b.qs.length, 0), built: B.filter((b) => b.pages).length, queued: J.queue.length, shown: J.shown.size, R: Math.round(J.R / 1000), done: !J.queue.length && !J.busy }; }), bakeSteps, mapReady, seaLifeAt, lilyCover, groundKey, bindLawn, adopt, verOf, grassy, pType, pScale, setType, setScale, seaLevel: (P, e) => (P && P.A ? bodiesOf(P, e).seaL : null), shoreAt, shoreD, shoreField, waterLevelAt, levelOfTexel, bodyLevel, bodyTop, bodySloped, WLV, WLV10, setLevel, lilyAt, sceneryAt, hasScenery, setSun, setEye, rehole, anchorAt, anchorSig, latticeAt, latticePoints, gridAt, worn: wears, pathDepth, seaDepth, seaShelf, waterKey, waterType, clearAround, growAround, turfAt, reliefOf, refreshAO, GLSL: GLSL_OUT, TYPES, GROUNDS, YIELD, WATER_G, hasWater, lowest, groundAt, lookAt, blades, NAMES, hash, seedOf, map, prepare, atlas, tuft, attrs, cellLists, drawn, freeGeo, uniforms, setLod, heightAt, heightOf, gridHeight, version: (id) => VER.get(id) || 0, versions: () => [...VER.entries()].join(';') + (TEXJOB.size ? ';bake:' + [...TEXJOB.keys()].join(',') : ''),   // (a bake running: its end changes the key — the water drawn before it is made again, its shore, fetch, solver)
    paintFill, paintChanged: changed, PK, DEF_A, DEF_B, forget: (id) => (id ? MAPS.delete(id) : MAPS.clear()), get maps() { return MAPS.size; } };
  // what this module holds, for the memory ledger (render/memledger.js — the phone budget, docs/ROADMAP-views.md V2)
  if (root.MemLedger) root.MemLedger.register('grass', () => { const T = root.THREE; return { walk: [MAPS, RLF, GRASSY, T ? ATLAS.get(T) : null, T ? BL.get(T) : null] }; });
})(typeof window !== 'undefined' ? window : globalThis);
