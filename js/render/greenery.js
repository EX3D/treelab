/* ─── render/greenery.js — what grows in a lawn besides grass: the greenery maker's details. window.GREENERY
 *
 *   A lawn (model/lawn.js) carries its look — a preset (manicured / natural / meadow / wild) and the
 *   values it sets, each one editable:
 *     dry, dryScale   dry patches: a seeded noise field over the lawn; where it is dry the grass is
 *                     shorter, sparser and straw-coloured, and flat thatch lies on the ground
 *     leaves          fallen leaves: a thin scatter everywhere, heaped under the real crowns of the
 *                     trees and scatter plants (TreeLOD.plantsOf + TREES.shape crown radii)
 *     weeds           broadleaf rosettes (plantain, hosta-like) per m²
 *     dandelions      rosettes of jagged leaves with a stem and a yellow head — or a white clock
 *     flowers         wildflowers in patches (per m² where the patch noise is high), flowerColor
 *     tussocks        long arching clumps of blades (unmown grass), in patches
 *     sedges          wetland grass: upright clumps — sedge with brown spikes, broad reed-grass, rushes — in damp drifts
 *     shrubs          low bushes of arching stems with photographed leaf clusters, in open groups and by the trees
 *     seedheads       tall grasses gone to seed: thin stems with pale feathery plumes, in drifts
 *     ferns           bracken-like fronds, mostly near and under the trees
 *     herbs           low broadleaf ground cover (ground ivy, small plantains): dense patches between the grass
 *     hue             how much the grass's colour drifts in patches (yellow-green ↔ deep green)
 *   GRASS builds these per chunk next to its tufts: chunk(THREE, lw, ch, level, frac) → meshes
 *   (level 0 all of them, level 1 half, level 2 only the flower heads and the leaves' colour);
 *   'grass.details' (Quality) scales them per device. The path tracer shows the turf only.
 *   Each plant is one of a few seeded shape VARIANTS (geo 'rosette#1'), stretched, leaning and tinted per instance (hue drift,
 *   yellowing where it is dry and in autumn); weeds and dandelions grow in clumps (weedAt), wildflowers as species patches
 *   (violet / daisy / umbel / buttercup / poppy, flowerAt; daisy and poppy petals: the owner's photographed petals, 2026-11-11).
 *   Leaves, clover, dandelion heads, petals and fronds are PHOTOGRAPHED cards from one atlas (textures/grass/weeds.webp, alpha
 *   cut-out, dev/mkweedatlas.py: Poly Haven CC0 + the owner's fern and leaf); stems and the rest sample its white slot — so the
 *   merged chunk stays one mesh, one material, in the live views and the tracer alike.
 *   dryAt(lw, x, y) · LOOKS · planDots(el, k) for the lawn's plan (dry blotches, flower dots).
 */
(function (root) {
  'use strict';
  // a lawn's trees binned in a grid (cell ≥ the widest reach 1.3 × 1.6 × r, ≥ 8 m) — cached per tree list (a new list: a new grid)
  const TGRID = new WeakMap();
  function treeGrid(trees) {
    if (!Array.isArray(trees) || !trees.length) return null;
    let g = TGRID.get(trees); if (g) return g;
    let rm = 0; for (const t of trees) rm = Math.max(rm, +t.r || 0);
    const R = rm * 1.3 * 1.6, c = Math.max(8000, R), map = new Map();
    for (const t of trees) { const k = Math.floor(t.x / c) * 73856093 ^ Math.floor(t.y / c) * 19349663; let B = map.get(k); if (!B) map.set(k, (B = [])); B.push(t); }
    g = { R, c, map }; TGRID.set(trees, g); return g;
  }
  const MMm = 0.001;
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  const rng = (s) => (root.TREES ? root.TREES.rng(s) : Math.random);

  // bumps (mm, the ground's undulation under the blades), clump (0…1: tall and short patches), clover (per m², in patches)
  const LOOKS = {
    manicured: { label: 'Manicured', stripes: true, grass: 'short', bladeH: 55, tufts: 70, dry: 0.06, dryScale: 6000, leaves: 0.08, weeds: 0.02, dandelions: 0.01, flowers: 0, bumps: 15, clump: 0.15, clover: 0.1 },
    natural: { label: 'Natural lawn', stripes: false, grass: 'short', bladeH: 95, tufts: 60, dry: 0.28, dryScale: 9000, leaves: 0.35, weeds: 0.35, dandelions: 0.15, flowers: 0.25, bumps: 70, clump: 0.6, clover: 0.9 },
    meadow: { label: 'Meadow', stripes: false, grass: 'meadow', bladeH: 90, tufts: 45, dry: 0.3, dryScale: 12000, leaves: 0.2, weeds: 0.3, dandelions: 0.35, flowers: 1.4, bumps: 90, clump: 0.8, clover: 0.5 },
    wild: { label: 'Wild garden', stripes: false, grass: 'wild', bladeH: 150, tufts: 55, dry: 0.4, dryScale: 7000, leaves: 0.55, weeds: 0.7, dandelions: 0.45, flowers: 0.8, bumps: 120, clump: 0.9, clover: 1.2, tussocks: 0.25, seedheads: 0.2, herbs: 0.6, hue: 0.5 },
    forest: { label: 'Forest edge', stripes: false, grass: 'wild', bladeH: 160, tufts: 70, dry: 0.1, dryScale: 9000, leaves: 0.45, weeds: 0.5, dandelions: 0.04, flowers: 0.12, bumps: 140, clump: 0.95, clover: 0.9, tussocks: 0.55, seedheads: 0.4, ferns: 0.3, herbs: 1.4, hue: 0.6 },
    sports: { label: 'Sports turf', stripes: true, grass: 'short', bladeH: 35, tufts: 95, dry: 0, dryScale: 6000, leaves: 0, weeds: 0, dandelions: 0, flowers: 0, bumps: 5, clump: 0.05, clover: 0, hue: 0.05 },
    drysummer: { label: 'Dry summer lawn', stripes: false, grass: 'short', bladeH: 80, tufts: 55, dry: 0.65, dryScale: 7000, leaves: 0.15, weeds: 0.25, dandelions: 0.05, flowers: 0.05, bumps: 50, clump: 0.5, clover: 0.3, tussocks: 0.1, seedheads: 0.25, hue: 0.7 },
    shade: { label: 'Shade lawn (under trees)', stripes: false, grass: 'short', bladeH: 90, tufts: 38, dry: 0.12, dryScale: 5000, leaves: 0.9, weeds: 0.45, dandelions: 0.02, flowers: 0, bumps: 80, clump: 0.7, clover: 0.9, herbs: 1.6, ferns: 0.15, hue: 0.45 },
    pasture: { label: 'Pasture', stripes: false, grass: 'short', bladeH: 220, tufts: 60, dry: 0.2, dryScale: 12000, leaves: 0.05, weeds: 0.5, dandelions: 0.35, flowers: 0.35, bumps: 130, clump: 0.9, clover: 1.4, tussocks: 0.45, seedheads: 0.6, herbs: 0.6, hue: 0.55 },
    wildflower: { label: 'Wildflower meadow', stripes: false, grass: 'meadow', bladeH: 110, tufts: 45, dry: 0.15, dryScale: 12000, leaves: 0.05, weeds: 0.3, dandelions: 0.4, flowers: 3, bumps: 100, clump: 0.8, clover: 0.6, tussocks: 0.3, seedheads: 0.55, herbs: 0.5, hue: 0.5 },
    autumn: { label: 'Autumn lawn', stripes: false, grass: 'short', bladeH: 85, tufts: 55, dry: 0.3, dryScale: 8000, leaves: 1.7, weeds: 0.3, dandelions: 0.02, flowers: 0, bumps: 60, clump: 0.5, clover: 0.5, herbs: 0.4, hue: 0.6 },
    // NONE (owner 2026-10-29): nothing scattered on it — no blades, no weeds, flowers, leaves, stones; the terrain keeps its turf, its
    // painted ground, relief, strata and earthworks. LAST in this list: a painted look is stored by its place here (grassfield lookAt)
    none: { label: 'None', scatter: false, stripes: false, grass: 'short', bladeH: 70, tufts: 60, dry: 0, dryScale: 9000, leaves: 0, weeds: 0, dandelions: 0, flowers: 0, bumps: 0, clump: 0, clover: 0, hue: 0 },
  };
  // every look sets the new plants too (0 where it has none)
  for (const L of Object.values(LOOKS)) for (const k of ['tussocks', 'seedheads', 'ferns', 'herbs', 'sedges', 'shrubs']) if (L[k] == null) L[k] = 0;
  // (more variety, owner 2026-11-11: wetland grass and low shrubs in the wilder looks)
  Object.assign(LOOKS.wild, { sedges: 0.2, shrubs: 0.08 }); Object.assign(LOOKS.forest, { sedges: 0.06, shrubs: 0.15 });
  if (LOOKS.wildflower) Object.assign(LOOKS.wildflower, { sedges: 0.12, shrubs: 0.03 }); if (LOOKS.pasture) Object.assign(LOOKS.pasture, { sedges: 0.08 });
  for (const L of Object.values(LOOKS)) if (L.hue == null) L.hue = L.stripes ? 0.15 : 0.35;
  for (const L of Object.values(LOOKS)) if (L.scatter == null) L.scatter = true;            // (picking a look after None scatters again)

  // ── noise (value noise, smooth, seeded) ──────────────────────────────────────
  const hash = (x, y, s) => { let h = (x * 374761393 + y * 668265263 + s * 982451653) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const sm = (t) => t * t * (3 - 2 * t);
  function noise(x, y, s) {
    const xi = Math.floor(x), yi = Math.floor(y), fx = sm(x - xi), fy = sm(y - yi);
    const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }
  const fbm = (x, y, s) => noise(x, y, s) * 0.6 + noise(x * 2.1, y * 2.1, s + 7) * 0.3 + noise(x * 4.3, y * 4.3, s + 13) * 0.1;
  // 0 (green) … 1 (dry) at a point (mm)
  function dryAt(lw, x, y) {
    const dry = +lw.dry || 0; if (dry <= 0) return 0;
    const S = Math.max(1000, +lw.dryScale || 9000), n = fbm(x / S, y / S, lw.seed || 1);
    const t = 1 - dry;                                           // the higher the dryness, the lower the bar
    return Math.max(0, Math.min(1, (n - t) / 0.12));
  }
  // the ground's bumps (mm above the lawn's top: blades and plants sit on them) and the clump factor of the grass
  const bumpAt = (lw, x, y) => { const a = +lw.bumps || 0; if (a <= 0) return 0; return a * fbm(x / 2600, y / 2600, (lw.seed || 1) + 55); };
  // (realism pass 2026-11-12, owner: "taller patches that shade the grass beside them, even on a flat terrain": the blend of noises sits
  //  near its middle — a natural lawn's clumps ranged only ± 22 % of its height; stretched ×2.5 to the full ± c · 0.9: ± 54 %)
  const clumpAt = (lw, x, y) => { const c = +lw.clump || 0; if (c <= 0) return 1; const n = fbm(x / 900, y / 900, (lw.seed || 1) + 77) * 0.7 + noise(x / 260, y / 260, (lw.seed || 1) + 91) * 0.3; return Math.max(0.35, 1 + c * Math.max(-1, Math.min(1, (n - 0.5) * 5)) * 0.9); };
  const cloverAt = (lw, x, y) => { const n = fbm(x / 1800, y / 1800, (lw.seed || 1) + 133); return Math.max(0, (n - 0.5) / 0.25); };
  const patchAt = (lw, x, y) => { const n = fbm(x / 4000, y / 4000, (lw.seed || 1) + 101); return Math.max(0, (n - 0.45) / 0.35); };
  // wetland grass in low, damp drifts; shrubs in a few open groups, more of them by the trees (owner 2026-11-11)
  const sedgeAt = (lw, x, y) => { const n = fbm(x / 4200, y / 4200, (lw.seed || 1) + 611); return Math.max(0, Math.min(1, (n - 0.45) / 0.25)); };
  const shrubAt = (lw, x, y) => { const n = fbm(x / 6000, y / 6000, (lw.seed || 1) + 617); return Math.max(0, Math.min(1, (n - 0.5) / 0.2)); };
  const tussockAt = (lw, x, y) => { const n = fbm(x / 3200, y / 3200, (lw.seed || 1) + 211); return Math.max(0, Math.min(1, (n - 0.38) / 0.3)); };
  const seedAt = (lw, x, y) => { const n = fbm(x / 5200, y / 5200, (lw.seed || 1) + 307); return Math.max(0, Math.min(1, (n - 0.42) / 0.28)); };
  const herbAt = (lw, x, y) => { const n = fbm(x / 1400, y / 1400, (lw.seed || 1) + 419) * 0.75 + noise(x / 420, y / 420, (lw.seed || 1) + 421) * 0.25; return Math.max(0, Math.min(1, (n - 0.3) / 0.3)); };
  // weeds and dandelions in clumps (0 … 1, mean ≈ 0.6: the counts are sized up to keep the per-m² amount); which wildflower grows where
  const weedAt = (lw, x, y, k) => { const n = fbm(x / 1500, y / 1500, (lw.seed || 1) + 601 + (k || 0)) * 0.8 + noise(x / 400, y / 400, (lw.seed || 1) + 607 + (k || 0)) * 0.2; return Math.max(0, Math.min(1, 0.1 + 1.5 * (n - 0.35) / 0.4)); };
  // (poppies — 4 — only where flowers are plenty: a meadow, a wild garden; a natural lawn keeps its violets, daisies, buttercups, yarrow)
  // FLOWER MIX (2026-11-12): lw.flowerMix = 'poppy 2, chamomile 3, bugloss 1' — a family's own species and shares, grown in drifts (the
  // patch noise shifts the pick, so a species gathers in places); none = the old drift of five (violet · daisy · umbel · buttercup · poppy)
  const FLOWERS = ['violet', 'daisy', 'umbel', 'buttercup', 'poppy', 'chamomile', 'marguerite', 'bugloss', 'thistle', 'mallow', 'foxglove', 'delphinium', 'sage', 'iris', 'cattail', 'hosta', 'reed'];   // (10–12: the border species · 13–15: waterside and shade, 2026-11-12 · 16 common reed, 2026-11-25)
  const MIXES = new Map();
  function mixOf(s) {
    if (!s) return null; if (MIXES.has(s)) return MIXES.get(s);
    const W = []; for (const part of String(s).split(',')) { const m = part.trim().toLowerCase().match(/^([a-z]+)\s*([0-9.]*)$/); const i = m ? FLOWERS.indexOf(m[1]) : -1; if (i >= 0) W.push([i, m[2] === '' ? 1 : +m[2] || 0]); }
    const tot = W.reduce((a, w) => a + w[1], 0), out = tot > 0 ? W.map(([i, w]) => [i, w / tot]) : null; MIXES.set(s, out); return out;
  }
  const flowerAt = (lw, x, y, r) => {
    const mix = mixOf(lw.flowerMix);
    if (mix) { let u = fbm(x / 2500, y / 2500, (lw.seed || 1) + 701) * 1.6 + r * 0.7; u -= Math.floor(u); for (const [i, w] of mix) { if (u < w) return i; u -= w; } return mix[mix.length - 1][0]; }
    return flowerAt0(lw, x, y, r);
  };
  // THE WATERSIDE MIX (2026-11-25, owner: "add some phragmites australis to the mix"): a painted IRIS cell (the Waterside brush paints it)
  // grows the bank's mix — yellow flag iris 30 %, cattails 30 %, common reed 40 %, the reed in stands (a patch noise); any other species: itself
  const waterside = (sp, t) => { if (sp !== 13) return sp; const u = (fbm(t.x / 1800, t.y / 1800, 977) + (((t.r4 * 7919) % 1) - 0.5) * 0.5); return u > 0.56 ? 16 : u > 0.44 ? 14 : 13; };
  const flowerAt0 = (lw, x, y, r) => { const n = fbm(x / 2500, y / 2500, (lw.seed || 1) + 701) + (r - 0.5) * 0.3; return n < 0.46 ? 0 : n < 0.54 ? 1 : n < 0.62 ? 3 : n > 0.7 && (+lw.flowers || 0) >= 0.8 ? 4 : 2; };
  // the grass's colour drift: −1 (deep green) … +1 (yellow-green), two scales of patches
  const hueAt = (lw, x, y) => { const h = +lw.hue || 0; if (h <= 0) return 0; return Math.max(-1, Math.min(1, (fbm(x / 2400, y / 2400, (lw.seed || 1) + 503) * 0.7 + noise(x / 700, y / 700, (lw.seed || 1) + 509) * 0.3 - 0.5) * 2.6)) * h; };

  // ── unit geometries (y up, 1 = the plant's size), per three.js build ──────────
  const GEO = new WeakMap();
  // the atlas's cards: [u0, v0, u1, v1, width / height] (textures/grass/weeds.json, dev/mkweedatlas.py)
  const SLOTS = { wrack: [0.39917, 0.25049, 0.47534, 0.49951, 0.6133], wrack2: [0.89673, 0.25049, 0.97778, 0.49951, 0.6523], seagrass: [0.02563, 0.00049, 0.09888, 0.24951, 0.5898], kelp: [0.14917, 0.00049, 0.22583, 0.24951, 0.6172], drift: [0.28882, 0.00049, 0.33618, 0.24951, 0.3828], drift2: [0.41577, 0.00049, 0.45874, 0.24951, 0.3477], dandleaf: [0.04126, 0.75049, 0.08374, 0.99951, 0.3438], dandleaf2: [0.17944, 0.75049, 0.19507, 0.99951, 0.1289], dandhead: [0.25024, 0.75439, 0.37476, 0.99561, 1.0323], dock: [0.41382, 0.75049, 0.46118, 0.99951, 0.3828], dockdry: [0.53198, 0.75049, 0.59302, 0.99951, 0.4922], nettle: [0.63843, 0.75049, 0.73608, 0.99951, 0.7852], nettle2: [0.77563, 0.75049, 0.84888, 0.99951, 0.5898], clover: [0.87524, 0.76318, 0.99976, 0.98682, 1.113], clover2: [0.00024, 0.50928, 0.12476, 0.74072, 1.0756], petals: [0.12524, 0.50244, 0.24976, 0.74756, 1.0159], buttercup: [0.25317, 0.50049, 0.37134, 0.74951, 0.9492], roundleaf: [0.37866, 0.50049, 0.49585, 0.74951, 0.9414], fern: [0.52222, 0.50049, 0.60278, 0.74951, 0.6484], herbleaf: [0.6272, 0.50049, 0.7478, 0.74951, 0.9688], blade: [0.8064, 0.50049, 0.8186, 0.74951, 0.1016], bladedry: [0.9314, 0.50049, 0.9436, 0.74951, 0.1016], clockfluff: [0.00024, 0.26514, 0.12476, 0.48486, 1.1327], plume: [0.17407, 0.25049, 0.20093, 0.49951, 0.2188], plume2: [0.29956, 0.25049, 0.32544, 0.49951, 0.2109], white: [0.9365, 0.125, 0.9375, 0.126, 1], petalw: [0.53394, 0.25049, 0.59106, 0.49951, 0.4609], petalr: [0.65894, 0.25049, 0.71606, 0.49951, 0.4609], eye: [0.75024, 0.25049, 0.87476, 0.49951, 1.0] };
  function geo(THREE, kind) {
    let m = GEO.get(THREE); if (!m) { m = new Map(); GEO.set(THREE, m); }
    // a plant the owner remodelled as a mesh (render/terrainlib.js override: model.terrainLib.plants) grows in place of the built-in shape
    if (root.TerrainLib && root.TerrainLib.override) { const ov = root.TerrainLib.override(THREE, kind.indexOf('#') < 0 && VARS[kind] ? kind + '#0' : kind); if (ov) return ov; }
    if (m.has(kind)) return m.get(kind);
    const key = kind, V = +(kind.split('#')[1] || 0); kind = kind.split('#')[0];      // 'rosette#2': the shape's variant
    const pos = [], col = [], idx = [], uvs = [], R = rng(kind.length * 7919 + 3 + V * 104729);
    const quadStrip = (pts, c0, c1) => {               // pts: [[l, r]…] rows of two vertices, root → tip
      const base = pos.length / 3;
      pts.forEach((row, i) => { const t = i / (pts.length - 1), c = c0.map((v, j) => v + (c1[j] - v) * t); for (const p of row) { pos.push(p[0], p[1], p[2]); col.push(c[0], c[1], c[2]); } });
      for (let i = 0; i + 1 < pts.length; i++) { const r = base + i * 2; idx.push(r, r + 1, r + 3, r, r + 3, r + 2); }
    };
    const leafRow = (a, t, len, w, lift) => { const ca = Math.cos(a), sa = Math.sin(a), d = t * len, y = lift * Math.sin(t * Math.PI * 0.9); return [[ca * d - sa * w, y, sa * d + ca * w], [ca * d + sa * w, y, sa * d - ca * w]]; };
    const leaf = (a, len, width, lift, c0, c1, jag) => {
      const rows = []; for (let i = 0; i <= 5; i++) { const t = i / 5, w = width * Math.sin(Math.PI * Math.min(1, t * 1.15)) * (jag && i % 2 ? 0.45 : 1) + 0.002; rows.push(leafRow(a, t, len, w, lift)); }
      quadStrip(rows, c0, c1);
    };
    const disc = (y, r, n, c, lift) => { const base = pos.length / 3; pos.push(0, y, 0); col.push(...c); for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, rr = r * (i % 2 ? 0.75 : 1); pos.push(Math.cos(a) * rr, y + (lift || 0), Math.sin(a) * rr); col.push(...c); } for (let i = 1; i <= n; i++) idx.push(base, base + i, base + i + 1); };
    // CARDS: a strip of rows mapped onto an atlas slot (root → tip = v0 → v1); UVAT keeps their UVs by vertex, the rest gets white
    const UVAT = [], CW0 = [0.72, 0.74, 0.68], CW1 = [1, 1, 1];
    const cardRows = (rows, slot, c0, c1) => { const S = SLOTS[slot], b = pos.length / 3, n = rows.length - 1; quadStrip(rows, c0 || CW0, c1 || CW1);
      rows.forEach((r, i) => { const v = S[1] + (S[3] - S[1]) * i / n; UVAT[b + i * 2] = [S[0], v]; UVAT[b + i * 2 + 1] = [S[2], v]; }); };
    const cardLeaf = (a, len, lift, slot) => { const w = len * SLOTS[slot][4] / 2, rows = []; for (let i = 0; i <= 4; i++) rows.push(leafRow(a, i / 4, len, w, lift)); cardRows(rows, slot); };
    // a card seen from above (a flower head, a clover sprig): radius r, turned rot, its rim cupped up by cup
    const topCard = (cx, y, cz, r, slot, rot, cup) => { const ca = Math.cos(rot), sa = Math.sin(rot), w = r * SLOTS[slot][4], rows = [];
      for (const t of [-1, 0, 1]) { const yy = y + (cup || 0) * r * t * t, d = t * r; rows.push([[cx + ca * d - sa * w, yy + (cup || 0) * r, cz + sa * d + ca * w], [cx + ca * d + sa * w, yy + (cup || 0) * r, cz + sa * d - ca * w]]); }
      cardRows(rows, slot, CW1, CW1); };
    const stem = (h, w, c0, c1, bend) => { const rows = [], cross = []; for (let i = 0; i <= 4; i++) { const t = i / 4, x = bend * t * t; rows.push([[x - w, t * h, 0], [x + w, t * h, 0]]); cross.push([[x, t * h, -w], [x, t * h, w]]); } quadStrip(rows, c0, c1); quadStrip(cross, c0, c1); };   // (two crossed strips: one alone vanished seen edge-on)
    // a PETAL card (render/grasscards.js weeds atlas: the owner's photographed petals): from (cx, y, cz) out along a, its root on the
    // eye's rim, rising `tilt` (rad) and arching back by `arch` at the tip — a daisy's flat star, a poppy's cup
    const petal = (cx, y, cz, a, r0, len, wk, tilt, arch, slot) => {
      const ca = Math.cos(a), sa = Math.sin(a), rows = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4, w = len * SLOTS[slot][4] * wk * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, 0.25 + t * 0.85))) / 2;
        const d = r0 + t * len * Math.cos(tilt), yy = y + t * len * Math.sin(tilt) - arch * len * t * t;
        rows.push([[cx + ca * d - sa * w, yy, cz + sa * d + ca * w], [cx + ca * d + sa * w, yy, cz + sa * d - ca * w]]);
      }
      cardRows(rows, slot, CW1, CW1);
    };
    const G = [0.09, 0.22, 0.04], G2 = [0.2, 0.4, 0.08], STRAW = [0.72, 0.63, 0.4];   // greens as saturated as the turf (the overlay colours by ratio to it)
    if (kind === 'rosette') {                                        // broad plantain · narrow ribwort with a seed spike · low round rosette
      const S = [[7, 0.8, 0.22, 0.28], [9, 1.0, 0.08, 0.45], [11, 0.55, 0.16, 0.12]][V % 3];
      const card = [['dock', 'dockdry'], ['dandleaf2', 'dandleaf2'], ['roundleaf', 'nettle']][V % 3];
      for (let k = 0; k < S[0]; k++) cardLeaf(k * 6.283 / S[0] * 1.13 + R() * 0.4, (S[1] + 0.3 * R()) * (V % 3 === 2 ? 0.7 : 1.1), S[3], card[R() < 0.8 ? 0 : 1]);
      if (V % 3 === 1) stem(1.1, 0.01, [0.14, 0.28, 0.07], [0.3, 0.24, 0.12], 0.1);
    }
    else if (kind === 'dandelion') { for (let k = 0; k < 7 + 2 * V; k++) cardLeaf(k * 6.283 / (7 + 2 * V) * 1.1 + R() * 0.3, 0.7 + 0.12 * V + 0.3 * R(), 0.12 + 0.05 * V, R() < 0.7 ? 'dandleaf' : 'dandleaf2'); stem(1.2, 0.012, [0.16, 0.32, 0.07], [0.26, 0.46, 0.12], 0.12); }
    // 'dhead#1' / 'clock#1' (owner 2026-12-10: "very basic, not photorealistic"): the head as REAL geometry on the stem's tip — rings of strap
    // florets (the photographed petal, tinted) rising from flat at the rim to upright at the heart, a green cup under them: a dome from
    // every side, where the one photo card lay flat and went dark seen low. The lab's dandelion (dev/treegen-lab); the lawn's after its gate.
    else if (kind === 'dhead' && V >= 1) {
      const cx = 0.12, y0 = 1.2, tintFrom = (b, c) => { for (let i = b; i < pos.length / 3; i++) { const k = 0.85 + 0.3 * R(); col[i * 3] = c[0] * k; col[i * 3 + 1] = c[1] * k; col[i * 3 + 2] = c[2] * k; } };
      [[18, 0.15, 0.22, [1, 0.66, 0.02]], [14, 0.13, 0.6, [1, 0.62, 0.015]], [11, 0.1, 0.98, [1, 0.56, 0.01]], [8, 0.07, 1.3, [0.98, 0.48, 0.01]]].forEach(([n, L, tilt, c], w) => {
        const a0 = R() * 6.283, b = pos.length / 3; for (let i = 0; i < n; i++) petal(cx, y0 + w * 0.006, 0, a0 + (i + 0.3 * R()) * 6.283 / n, 0.012 - w * 0.003, L * (0.85 + 0.3 * R()), 0.5, tilt + 0.15 * (R() - 0.5), 0.12 - w * 0.06, 'petalw'); tintFrom(b, c); });
      { const b = pos.length / 3; pos.push(cx, y0 + 0.05, 0); col.push(0.95, 0.45, 0.01); for (let i = 0; i <= 8; i++) { const t = i / 8 * 6.283; pos.push(cx + Math.cos(t) * 0.03, y0 + 0.028, Math.sin(t) * 0.03); col.push(1, 0.55, 0.01); } for (let i = 1; i <= 8; i++) idx.push(b, b + i + 1, b + i); }   // (the heart: a low dome, so no hole shows between the upright florets)
      const b0 = pos.length / 3; pos.push(cx - 0.004, y0 - 0.075, 0); col.push(0.13, 0.26, 0.06);                      // the cup (its bracts): a green cone opening under the florets
      for (let i = 0; i <= 8; i++) { const t = i / 8 * 6.283; pos.push(cx + Math.cos(t) * 0.03, y0 + 0.004, Math.sin(t) * 0.03); col.push(0.2, 0.36, 0.09); }
      for (let i = 1; i <= 8; i++) idx.push(b0, b0 + i + 1, b0 + i, b0, b0 + i, b0 + i + 1);
    }
    else if (kind === 'clock' && V >= 1) {                             // the seed head: the fluff photo on four upright cards and one lying across — a ball from above too
      const cx = 0.12, r = 0.14, w = r * SLOTS.clockfluff[4];
      for (let k = 0; k < 4; k++) { const a = k * 0.785, ca = Math.cos(a), sa = Math.sin(a); cardRows([[[cx - ca * w, 1.14, -sa * w], [cx + ca * w, 1.14, sa * w]], [[cx - ca * w, 1.14 + 2 * r, -sa * w], [cx + ca * w, 1.14 + 2 * r, sa * w]]], 'clockfluff', CW1, CW1); }
      topCard(cx, 1.14 + r, 0, r, 'clockfluff', 0.4, 0);
    }
    else if (kind === 'dhead') topCard(0, 1.21, 0, 0.15, 'dandhead', 0, 0.25);
    else if (kind === 'clock') for (let k = 0; k < 3; k++) {         // gone to seed: three crossed cards of the seed-head photo
      const a = k * 1.047, r = 0.14, w = r * SLOTS.clockfluff[4], ca = Math.cos(a), sa = Math.sin(a);
      cardRows([[[-ca * w, 1.15, -sa * w], [ca * w, 1.15, sa * w]], [[-ca * w, 1.15 + 2 * r, -sa * w], [ca * w, 1.15 + 2 * r, sa * w]]], 'clockfluff', CW1, CW1);
    }
    // (realism pass 2026-11-12: the stem was 6 mm wide on a 290 mm plant and its leaf a plain saturated-green quad — the green stubs
    //  in the lawn; now ~2.6 mm, a stem's darker green, two photographed narrow leaves low on it)
    else if (kind === 'fstem') { stem(1, 0.0045, [0.06, 0.13, 0.03], [0.11, 0.22, 0.05], 0.08); cardLeaf(0.4 + R() * 0.6, 0.2 + 0.06 * R(), 0.12, 'dandleaf2'); cardLeaf(3.4 + R() * 0.6, 0.16 + 0.05 * R(), 0.1, 'dandleaf2'); }
    if (kind === 'fhead' && V === 1) {                              // a DAISY (owner 2026-11-11: realistic flowers): 17 photographed white
      const n = 17, off = R() * 6.283;                              // petals, slightly cupped and arching, round a domed yellow eye
      for (let k = 0; k < n; k++) petal(0.08, 1.03, 0, off + k / n * 6.283 + (R() - 0.5) * 0.12, 0.022, 0.085 + 0.02 * R(), 0.9, 0.12 + 0.1 * R(), 0.25 + 0.2 * R(), 'petalw');
      topCard(0.08, 1.036, 0, 0.026, 'eye', R() * 6.283, 0.45);
    }
    else if (kind === 'fhead' && V === 2) {                          // an umbel (yarrow-like): a flat cluster of small florets
      for (let k = 0; k < 8; k++) { const a = k * 2.4, r = 0.075 * Math.sqrt((k + 0.5) / 8), cx = 0.08 + Math.cos(a) * r, cz = Math.sin(a) * r, y = 1.03 - r * 0.3, b = pos.length / 3;
        pos.push(cx, y + 0.005, cz); col.push(1, 1, 1); for (let i = 0; i <= 6; i++) { const t = i / 6 * 6.283; pos.push(cx + Math.cos(t) * 0.028, y, cz + Math.sin(t) * 0.028); col.push(0.95, 0.95, 0.92); }
        for (let i = 1; i <= 6; i++) idx.push(b, b + i + 1, b + i); }
    }
    else if (kind === 'fhead' && V === 3) topCard(0.08, 1.03, 0, 0.09, 'buttercup', R() * 6.283, 0.3);
    else if (kind === 'fhead' && V === 4) {                          // a POPPY: four broad red petals (the owner's photo) in an open cup
      const off = R() * 6.283;
      for (let k = 0; k < 4; k++) petal(0.08, 1.02, 0, off + k * 1.571 + (R() - 0.5) * 0.2, 0.012, 0.075 + 0.015 * R(), 2.1, 0.75 + 0.2 * R(), -0.15, 'petalr');
      const b0 = pos.length / 3; pos.push(0.08, 1.05, 0); col.push(0.2, 0.3, 0.12);         // the seed pod: a little green cone, a dark ring round it
      for (let i = 0; i <= 8; i++) { const t = i / 8 * 6.283; pos.push(0.08 + Math.cos(t) * 0.014, 1.025, Math.sin(t) * 0.014); col.push(0.06, 0.05, 0.05); }
      for (let i = 1; i <= 8; i++) idx.push(b0, b0 + i + 1, b0 + i);
    }
    else if (kind === 'fhead' && V === 0) topCard(0.08, 1.03, 0, 0.1, 'petals', R() * 6.283, 0.25);
    // a WATER-LILY pad: a disc of 18 with its V notch, the pad photo on it once (textures/foliage/lilypad.jpg: its notch to +u), y 0
    else if (kind === 'lilypad') {
      const n = 18, notch = 0.25, b = pos.length / 3;
      pos.push(0, 0, 0); col.push(1, 1, 1); UVAT[b] = [0.53, 0.5];
      for (let i = 0; i <= n; i++) { const f = notch / 2 + (6.283 - notch) * i / n; pos.push(Math.cos(f) * 0.5, 0.004 * Math.cos(f), -Math.sin(f) * 0.5); col.push(1, 1, 1); UVAT[b + 1 + i] = [0.5 + 0.485 * Math.cos(f), 0.5 + 0.485 * Math.sin(f)]; }
      for (let i = 0; i < n; i++) idx.push(b, b + 2 + i, b + 1 + i);
    }
    // its FLOWER: three whorls of pointed petals, the outer spread, the inner cupped, a gold heart (petal photo, tinted white / pink)
    else if (kind === 'lilyflower') {
      [[10, 0.5, 0.25], [8, 0.4, 0.7], [7, 0.3, 1.1]].forEach(([n, L, lift], w) => { const a0 = R() * 6.283; for (let i = 0; i < n; i++) petal(0, 0.02 + w * 0.03, 0, a0 + i * 6.283 / n, 0.02, L, 0.9, lift, 0.0, 'petalw'); });
      topCard(0, 0.1, 0, 0.09, 'eye', R() * 6.283, 0.3);
    }
    // (V ≥ 5: meadow and border species — render/flowerheads.js)
    else if (kind === 'fhead' && V >= 5 && root.FlowerHeads && root.FlowerHeads.build(V, { petal, topCard, cardLeaf, quadStrip, cardRows, stem, R })) { /* built there */ }
    else if (kind === 'fhead') { for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2; const base = pos.length / 3; pos.push(0.08, 1.02, 0); col.push(1, 1, 1); pos.push(0.08 + Math.cos(a - 0.35) * 0.07, 1.03, Math.sin(a - 0.35) * 0.07); col.push(1, 1, 1); pos.push(0.08 + Math.cos(a) * 0.1, 1.05, Math.sin(a) * 0.1); col.push(0.95, 0.95, 0.95); pos.push(0.08 + Math.cos(a + 0.35) * 0.07, 1.03, Math.sin(a + 0.35) * 0.07); col.push(1, 1, 1); idx.push(base, base + 1, base + 2, base, base + 2, base + 3); } }
    else if (kind === 'litterq') {                                   // fallen leaves, PHOTOGRAPHED: a quad lying on the ground, a little curled (UVs: a leaf-set photo)
      pos.push(-0.5, 0.02, -0.5, 0.5, 0.05, -0.5, 0.5, 0.02, 0.5, -0.5, 0.06, 0.5, 0, 0.035, 0);
      for (let i = 0; i < 5; i++) col.push(1, 1, 1);
      uvs.push(0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5); idx.push(4, 1, 0, 4, 2, 1, 4, 3, 2, 4, 0, 3);
    }
    else if (kind === 'rock') {                                      // a stone: an icosphere pushed out by noise, flattened, darker underneath
      const t = (1 + Math.sqrt(5)) / 2, V0 = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
      let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
      const V = V0.map((v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; }), mid = new Map();
      const mp = (a, b) => { const k = a < b ? a + ',' + b : b + ',' + a; if (mid.has(k)) return mid.get(k); const m = [(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2, (V[a][2] + V[b][2]) / 2], l = Math.hypot(m[0], m[1], m[2]); V.push([m[0] / l, m[1] / l, m[2] / l]); mid.set(k, V.length - 1); return V.length - 1; };
      for (let r = 0; r < 2; r++) { const NF = []; for (const [a, b, c] of F) { const ab = mp(a, b), bc = mp(b, c), ca = mp(c, a); NF.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); } F = NF; }
      const ph = [R() * 9, R() * 9, R() * 9];
      for (const v of V) {
        const n = 0.72 + 0.22 * Math.sin(v[0] * 2.7 + ph[0]) * Math.cos(v[1] * 3.1 + ph[1]) + 0.12 * Math.sin(v[2] * 5.3 + ph[2]) + 0.06 * Math.sin((v[0] + v[2]) * 9 + ph[1]);
        const y = v[1] * n * 0.55 + 0.18;                                  // flattened, sunk a little into the ground
        pos.push(v[0] * n * 0.5, Math.max(-0.05, y), v[2] * n * 0.5);
        uvs.push(Math.atan2(v[2], v[0]) / 6.2832 + 0.5, v[1] * 0.5 + 0.5);           // (the tracer's: it maps the photo by UV, the live view three ways)
        // (the photo gives the albedo: textures/ground/rock_*): here only the soil's darkening towards where it sits
        const g = 0.55 + 0.45 * Math.min(1, Math.max(0, (y + 0.05) / 0.5));
        col.push(g, g * 0.98, g * 0.94);
      }
      for (const f of F) idx.push(f[0], f[1], f[2]);                     // (the icosahedron's own order: outward — reversed, the normals pointed in: hollow, inside-out stones)
    }
    // CORAL (owner 2026-11-23: "a coral reef just below the water level"): 'coral' a BOULDER / BRAIN coral — a dome pushed out by lumps,
    // its surface furrowed by meandering ridges (vertex colour darker in the grooves), sitting on the rock; 'coralb' BRANCHING coral —
    // tapering arms forking up and out from a base (staghorn / finger), tubes of 5 sides. Unit size; the colour per instance (place)
    else if (kind === 'coral') {
      const n = 18, m = 10, ph = [R() * 9, R() * 9, R() * 9], b0 = pos.length / 3;
      for (let j = 0; j <= m; j++) { const th = (j / m) * Math.PI * 0.5;
        for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI * 2, x = Math.cos(a) * Math.cos(th), z = Math.sin(a) * Math.cos(th), y = Math.sin(th);
          const lump = 0.85 + 0.12 * Math.sin(x * 3.1 + ph[0]) * Math.cos(z * 2.7 + ph[1]) + 0.06 * Math.sin(y * 4 + ph[2]);
          const ridge = 0.5 + 0.5 * Math.sin((x * 7 + Math.sin(z * 5 + ph[0]) * 1.6) * 3.2 + y * 6), r = lump * (1 + 0.025 * ridge);
          pos.push(x * r * 0.5, y * r * 0.36 - 0.02, z * r * 0.5); uvs.push(i / n, j / m);
          const g = 0.62 + 0.38 * ridge; col.push(g, g * 0.97, g * 0.93); } }
      for (let j = 0; j < m; j++) for (let i = 0; i < n; i++) { const a = b0 + j * (n + 1) + i, b = a + n + 1; idx.push(a, b, a + 1, a + 1, b, b + 1); }
    }
    else if (kind === 'coralb') {
      const tube = (p0, d, len, r0, r1, depth) => {
        const S = 5, b = pos.length / 3, up = Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
        const ex = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]], el = Math.hypot(ex[0], ex[1], ex[2]) || 1; ex[0] /= el; ex[1] /= el; ex[2] /= el;
        const ey = [d[1] * ex[2] - d[2] * ex[1], d[2] * ex[0] - d[0] * ex[2], d[0] * ex[1] - d[1] * ex[0]];
        for (let k = 0; k <= 1; k++) { const c = [p0[0] + d[0] * len * k, p0[1] + d[1] * len * k, p0[2] + d[2] * len * k], r = k ? r1 : r0, g = k ? 1 : 0.7 + 0.1 * depth;
          for (let s = 0; s < S; s++) { const a = s / S * Math.PI * 2, ca = Math.cos(a) * r, sa = Math.sin(a) * r; pos.push(c[0] + ex[0] * ca + ey[0] * sa, c[1] + ex[1] * ca + ey[1] * sa, c[2] + ex[2] * ca + ey[2] * sa); uvs.push(s / S, k); col.push(g, g, g); } }
        for (let s = 0; s < S; s++) { const a = b + s, c = b + ((s + 1) % S); idx.push(a, a + S, c, c, a + S, c + S); }
        return [p0[0] + d[0] * len, p0[1] + d[1] * len, p0[2] + d[2] * len];
      };
      const grow = (p, d, len, r, depth) => {
        const tip = tube(p, d, len, r, r * 0.72, depth); if (depth >= 3) return;
        const kids = depth === 0 ? 3 + Math.floor(R() * 2) : 2;
        for (let c = 0; c < kids; c++) { const a = R() * 6.28, s = 0.35 + 0.35 * R(); let nd = [d[0] * 0.7 + Math.cos(a) * s, d[1] * 0.7 + 0.25, d[2] * 0.7 + Math.sin(a) * s]; const l = Math.hypot(nd[0], nd[1], nd[2]); nd = nd.map((v) => v / l);
          grow(tip, nd, len * (0.68 + 0.2 * R()), r * 0.72, depth + 1); }
      };
      grow([0, -0.02, 0], [0, 1, 0], 0.22, 0.06, 0);
    }
    else if (kind === 'stick') {                                     // a fallen twig: a bent main stick + a side shoot, as two crossed ribbons each
      const BARK = [0.13, 0.09, 0.055], BARK2 = [0.2, 0.14, 0.09];
      const twig = (x0, z0, a, len, w, n) => { const ca = Math.cos(a), sa = Math.sin(a), rowsA = [], rowsB = []; let bend = (R() - 0.5) * 0.25;
        for (let i = 0; i <= n; i++) { const t = i / n, x = x0 + ca * len * t - sa * bend * t * t, z = z0 + sa * len * t + ca * bend * t * t, ww = w * (1 - 0.6 * t), y = 0.03 + ww;
          rowsA.push([[x - sa * ww, y, z + ca * ww], [x + sa * ww, y, z - ca * ww]]); rowsB.push([[x, y - ww, z], [x, y + ww, z]]); }
        const u0 = uvs.length; quadStrip(rowsA, [1, 1, 1], [1, 1, 1]); quadStrip(rowsB, [1, 1, 1], [1, 1, 1]); void BARK; void BARK2;
        for (let r = 0, n2 = (pos.length / 3) - u0 / 2; r < n2; r++) { const row = Math.floor((r % ((n + 1) * 2)) / 2); uvs.push(r % 2, row / n * len * 3); } };   // (the bark photo tints it)
      twig(-0.5, 0, (R() - 0.5) * 0.3, 1, 0.022, 4); twig(-0.1 + R() * 0.3, 0, 0.6 + R() * 0.5, 0.35, 0.012, 2);
    }
    else if (kind === 'seaweed') {                                   // washed-up SEAWEED (a wrack line): 5–9 flat, wavy ribbons from a tangle, lying on the sand
      const n = 5 + Math.floor(R() * 5), a0 = R() * 6.283;
      for (let k = 0; k < n; k++) {
        const a = a0 + (k / n) * 6.283 * (0.6 + 0.4 * R()), len = 0.35 + 0.65 * R(), w = 0.025 + 0.035 * R(), segs = 6, ph = R() * 6.283, amp = 0.05 + 0.08 * R();
        // (owner 2026-11-21: "sea weed is textureless" — flat olive ribbons read as cardboard: now PHOTOGRAPHED strands of bladder wrack, the
        //  atlas's wrack cards — dev/seacards.py — laid along each wavy ribbon, a little darker where it lies wet)
        const slot = k % 2 ? 'wrack2' : 'wrack', wk = len * SLOTS[slot][4] * 0.5;
        const ca = Math.cos(a), sa = Math.sin(a), cA = [0.62 + 0.2 * R(), 0.6 + 0.18 * R(), 0.55 + 0.15 * R()], cB = [0.85 + 0.15 * R(), 0.82 + 0.15 * R(), 0.75 + 0.15 * R()], rows = [];
        for (let i = 0; i <= segs; i++) {
          const t = i / segs, off = Math.sin(t * 6.283 * 1.3 + ph) * amp * t, x = ca * len * t - sa * off, z = sa * len * t + ca * off, ww = Math.max(w, wk) * (1 - 0.25 * t);
          const y = 0.012 + 0.02 * Math.max(0, Math.sin(t * 9 + ph)) + (t > 0.85 && R() < 0.3 ? 0.04 : 0);   // it lies on the sand, a little lumpy, an end curled up
          rows.push([[x - sa * ww, y, z + ca * ww], [x + sa * ww, y, z - ca * ww]]);
        }
        cardRows(rows, slot, cA, cB);
      }
    }
    // THE SEA FLOOR (owner 2026-11-21: "ocean floor can have some scenery like branches, algae, small rocks — very sparse"): photographed
    // cards (Gemini, dev/seacards.py) — a SEAGRASS tuft (three crossed cards), a KELP frond (two, taller, leaning), DRIFTWOOD lying on the bed
    else if (kind === 'seagrass' || kind === 'kelp') {
      const slot = kind, n = kind === 'kelp' ? 2 : 3, lean = kind === 'kelp' ? 0.22 : 0.1;
      for (let c = 0; c < n; c++) {
        const a = c / n * 3.1416 + R() * 0.4, ca = Math.cos(a), sa = Math.sin(a), w = SLOTS[slot][4] * 0.5, la = R() * 6.283, rows = [];
        for (let i = 0; i <= 5; i++) { const t = i / 5, bend = lean * t * t, ox = Math.cos(la) * bend, oz = Math.sin(la) * bend, ww = w * (0.85 + 0.15 * t);
          rows.push([[ox - ca * ww, t, oz - sa * ww], [ox + ca * ww, t, oz + sa * ww]]); }
        cardRows(rows, slot, [0.8, 0.82, 0.8], [1, 1, 1]);
      }
    }
    else if (kind === 'drift') {
      const slot = R() < 0.5 ? 'drift' : 'drift2', w = SLOTS[slot][4] * 0.5, rows = [];
      for (let i = 0; i <= 6; i++) { const t = i / 6, y = 0.02 + 0.03 * Math.sin(t * 3.1416) + 0.02 * R(); rows.push([[-w, y, t - 0.5], [w, y, t - 0.5]]); }
      cardRows(rows, slot, [0.8, 0.8, 0.78], [1, 1, 1]);
    }
    else if (kind === 'pebble') {                                    // a flattened stone: 8 faces round a low top
      const n = 7, base = pos.length / 3, c = 0.32 + 0.12 * R(); pos.push(0, 0.32, 0); col.push(c, c * 0.97, c * 0.92);
      for (let i = 0; i < n; i++) { const a = i / n * 6.283, r = 0.45 + 0.12 * R(); pos.push(Math.cos(a) * r, 0.05, Math.sin(a) * r); col.push(c * 0.8, c * 0.78, c * 0.74); }
      for (let i = 0; i < n; i++) idx.push(base, base + 1 + ((i + 1) % n), base + 1 + i);   // (counter-clockwise seen from above: facing up)
    }
    else if (kind === 'leaf' || kind === 'litter') { const base = pos.length / 3; const pts = [[0, 0.02, -0.5], [0.22, 0.05, -0.25], [0.3, 0.02, 0.05], [0.18, 0.04, 0.35], [0, 0.0, 0.5], [-0.18, 0.04, 0.35], [-0.3, 0.02, 0.05], [-0.22, 0.05, -0.25]]; pos.push(0, 0.07, 0); col.push(1, 1, 1); for (const p of pts) { pos.push(...p); col.push(0.9, 0.9, 0.9); } for (let i = 1; i <= 8; i++) idx.push(base, base + i, base + (i % 8) + 1); }
    else if (kind === 'clover') for (let k = 0; k < 3 + 2 * V; k++) {       // a sprig: a short stem, three round leaflets
      const a0 = k * 1.7 + R(), sx = Math.cos(a0) * 0.35 * R(), sz = Math.sin(a0) * 0.35 * R(), h = 0.25 + 0.2 * R(), CL = [0.11, 0.26, 0.05], CL2 = [0.2, 0.42, 0.1];
      stem(h, 0.012, [0.14, 0.3, 0.07], [0.2, 0.4, 0.1], 0.02);
      for (let i = pos.length - 30; i < pos.length; i += 3) { pos[i] += sx; pos[i + 2] += sz; }      // (the stem under its sprig)
      topCard(sx, h + 0.01, sz, 0.2, R() < 0.5 ? 'clover' : 'clover2', a0, 0.12); void CL; void CL2;
    }
    // a blade (or frond axis) that arches: from (ox, 0, oz) along azimuth a, tilting from th0 to th1
    // (radians from vertical) over its length L; width w at the root narrowing to a tip. Returns its rows.
    const arch = (ox, oz, a, L, th0, th1, w, rowsN, taper) => {
      const ca = Math.cos(a), sa = Math.sin(a), rows = [];
      let x = ox, y = 0, z = oz;
      for (let i = 0; i <= rowsN; i++) {
        const t = i / rowsN, th = th0 + (th1 - th0) * t * t, ww = w * (1 - (taper == null ? 0.85 : taper) * t) + 0.0006;
        rows.push([[x - sa * ww, y, z + ca * ww], [x + sa * ww, y, z - ca * ww]]);
        const ds = L / rowsN; x += Math.sin(th) * ca * ds; z += Math.sin(th) * sa * ds; y += Math.cos(th) * ds;
      }
      return rows;
    };
    const mix3 = (a, b, t) => a.map((v, j) => v + (b[j] - v) * t);
    if (kind === 'tussock') {                                          // unmown grass: a clump of long arching blades (photo blade strips)
      const n = Math.round((30 + 8 * V + Math.floor(R() * 8)) * 2.5), Lk = [0.7, 0.95, 1.2][V % 3], spread = [0.55, 0.8, 1.05][V % 3];   // compact · arching · fountain
      for (let k = 0; k < n; k++) {
        const a = R() * 6.283, r0 = 0.09 * Math.sqrt(R()), inner = Math.sqrt(R()), L = (0.45 + 0.55 * R()) * Lk * (1.1 - 0.3 * inner), th0 = 0.1 + spread * 0.75 * inner, th1 = Math.min(2.3, th0 + 0.6 + spread * (0.9 + 0.9 * R()) * inner), dry = R() < 0.22;   // (outer blades arch over: a mound)
        cardRows(arch(Math.cos(a) * r0, Math.sin(a) * r0, a, L, th0, th1, 0.0044, 5, 0.9), dry ? 'bladedry' : 'blade', [0.5, 0.55, 0.45], dry ? [1.05, 1, 0.9] : [1, 1.05, 0.95]);
      }
    }
    else if (kind === 'sedge') {                                     // WETLAND grass (owner 2026-11-11: more variety): a clump of long, nearly
      // upright blades — 0 sedge with brown seed spikes · 1 broad reed-grass, arching at the tips · 2 rushes: thin dark round stems
      const n = ([22, 18, 26][V % 3] + Math.floor(R() * 6)) * 2;
      for (let k = 0; k < n; k++) {
        const a = R() * 6.283, r0 = 0.07 * Math.sqrt(R()), L = (0.6 + 0.5 * R()) * (V % 3 === 1 ? 1.15 : 1), th0 = 0.04 + 0.12 * R(), th1 = th0 + (V % 3 === 1 ? 0.7 : 0.25) * (0.5 + R());
        const w = V % 3 === 2 ? 0.0018 : V % 3 === 1 ? 0.0086 : 0.0043;
        cardRows(arch(Math.cos(a) * r0, Math.sin(a) * r0, a, L, th0, th1, w, 5, V % 3 === 2 ? 0.5 : 0.85), R() < 0.12 ? 'bladedry' : 'blade',
          V % 3 === 2 ? [0.35, 0.42, 0.3] : [0.5, 0.56, 0.45], V % 3 === 2 ? [0.62, 0.7, 0.5] : [1, 1.04, 0.92]);
      }
      if (V % 3 !== 1) for (let k = 0; k < 3 + Math.floor(R() * 3); k++) {   // brown spikes on straw stems (sedge), brown tufts on the rushes' sides
        const a = R() * 6.283, h = 0.75 + 0.35 * R(), rows = arch(0.02 * Math.cos(a), 0.02 * Math.sin(a), a, h, 0.03, 0.12 + 0.1 * R(), 0.005, 4, 0.3);
        cardRows(rows, 'bladedry', [0.6, 0.62, 0.5], [0.9, 0.85, 0.7]);
        const top = rows[rows.length - 1], mx = (top[0][0] + top[1][0]) / 2, my = (top[0][1] + top[1][1]) / 2, mz = (top[0][2] + top[1][2]) / 2;
        const S = 'plume2', w2 = 0.05 * SLOTS[S][4];
        cardRows([[[mx - w2, my - 0.1, mz], [mx + w2, my - 0.1, mz]], [[mx - w2, my, mz], [mx + w2, my, mz]]], S, [0.42, 0.3, 0.18], [0.55, 0.4, 0.24]);
      }
    }
    else if (kind === 'shrub') {                                     // a low SHRUB (owner 2026-11-11: shrubs): arching woody stems carrying
      // clusters of photographed leaves, a rounded mound — 0 small-leaved (herb leaf) · 1 nettle-like · 2 round-leaved
      const LEAF = ['herbleaf', 'nettle', 'roundleaf'][V % 3], stems = 10 + Math.floor(R() * 5);
      for (let k = 0; k < stems; k++) {
        const a = k / stems * 6.283 + R() * 0.5, L = 0.55 + 0.45 * R(), th0 = 0.15 + 0.25 * R(), th1 = th0 + 0.5 + 0.4 * R();
        const rows = arch(0.03 * Math.cos(a), 0.03 * Math.sin(a), a, L, th0, th1, 0.008, 5, 0.6);
        cardRows(rows, 'bladedry', [0.3, 0.24, 0.16], [0.45, 0.38, 0.25]);
        // leaf clusters along the outer half of the stem: two crossed cards each, turned at random, smaller towards the tip
        for (let j = 1; j < rows.length; j++) {
          const r = rows[j], cx = (r[0][0] + r[1][0]) / 2, cy = (r[0][1] + r[1][1]) / 2, cz = (r[0][2] + r[1][2]) / 2;
          // (a bush, not sticks: big enough and three cards a cluster — the first try read as bare stems with a few leaves)
          const sz = (0.26 + 0.1 * R()) * (1.15 - 0.1 * j) * (V % 3 === 0 ? 0.85 : 1), w = sz * SLOTS[LEAF][4] / 2;
          for (let q = 0; q < 3; q++) {
            const t = R() * 6.283 + q * 2.094, ct = Math.cos(t), st = Math.sin(t), lift = 0.3 + 0.4 * R();
            cardRows([[[cx - ct * w, cy - sz * 0.15, cz - st * w], [cx + ct * w, cy - sz * 0.15, cz + st * w]],
              [[cx - ct * w + st * sz * 0.5, cy + sz * lift * 0.5, cz - st * w - ct * sz * 0.5], [cx + ct * w + st * sz * 0.5, cy + sz * lift * 0.5, cz + st * w - ct * sz * 0.5]],
              [[cx - ct * w * 0.3 + st * sz, cy + sz * lift, cz - st * w * 0.3 - ct * sz], [cx + ct * w * 0.3 + st * sz, cy + sz * lift, cz + st * w * 0.3 - ct * sz]]], LEAF, [0.55, 0.6, 0.5], [1, 1.05, 0.95]);
          }
        }
      }
    }
    else if (kind === 'seedgrass' && V === 3) {                       // BEACH GRASS (owner 2026-11-13, sea oats on a dune): a dense clump of long
      // arching blades, green at the root drying to straw, and tall stems whose heads hang in loose, flat, drooping spikelet clusters
      for (let k = 0; k < 70; k++) {
        const a = R() * 6.283, r0 = 0.12 * Math.sqrt(R()), inner = Math.sqrt(R()), L = (0.5 + 0.5 * R()) * (1.1 - 0.35 * inner), th0 = 0.08 + 0.5 * inner, th1 = Math.min(2.2, th0 + 0.7 + 0.9 * R() * inner), dry = R() < 0.45;
        cardRows(arch(Math.cos(a) * r0, Math.sin(a) * r0, a, L, th0, th1, 0.0032, 5, 0.92), dry ? 'bladedry' : 'blade', dry ? [0.62, 0.6, 0.42] : [0.45, 0.52, 0.36], dry ? [1.08, 0.98, 0.8] : [0.95, 0.98, 0.78]);
      }
      const mid = (r) => [(r[0][0] + r[1][0]) / 2, (r[0][1] + r[1][1]) / 2, (r[0][2] + r[1][2]) / 2];
      for (let k = 0; k < 6 + Math.floor(R() * 5); k++) {
        const a = R() * 6.283, h = 1.25 + 0.45 * R(), lean = 0.06 + 0.2 * R();
        const rows = arch(0.04 * Math.cos(a), 0.04 * Math.sin(a), a, h, lean * 0.3, lean, 0.0018, 6, 0.35);
        cardRows(rows, 'bladedry', [0.55, 0.58, 0.4], [0.95, 0.85, 0.6]);
        // the panicle: along the top third, short pedicels each carrying a flat spikelet card that hangs down and out
        for (let j = 0; j < 9; j++) {
          const t = 0.62 + 0.38 * j / 8, i = Math.min(rows.length - 1, Math.round(t * (rows.length - 1))), c = mid(rows[i]);
          const b = R() * 6.283, out = 0.03 + 0.04 * R(), len = 0.07 + 0.03 * R(), w = len * SLOTS.plume2[4] / 2;
          const x0 = c[0] + Math.cos(b) * out, z0 = c[2] + Math.sin(b) * out, y0 = c[1] - 0.01, cb = Math.cos(b + 1.571), sb = Math.sin(b + 1.571);
          cardRows([[[x0 - cb * w, y0, z0 - sb * w], [x0 + cb * w, y0, z0 + sb * w]],
            [[x0 + Math.cos(b) * len * 0.35 - cb * w, y0 - len, z0 + Math.sin(b) * len * 0.35 - sb * w], [x0 + Math.cos(b) * len * 0.35 + cb * w, y0 - len, z0 + Math.sin(b) * len * 0.35 + sb * w]]],
            'plume2', [0.72, 0.6, 0.36], [0.85, 0.72, 0.45]);
        }
      }
    }
    else if (kind === 'seedgrass') {                                   // gone to seed: basal blades, straw stems, plumes nodding on their tips
      for (let k = 0; k < (8 + 2 * V) * 2; k++) { const a = R() * 6.283; cardRows(arch(0, 0, a, 0.3 + 0.2 * R(), 0.2 + 0.3 * R(), 1.1 + 0.6 * R(), 0.004, 4), R() < 0.3 ? 'bladedry' : 'blade', [0.55, 0.6, 0.5], [1, 1, 0.95]); }
      const stems = 3 + V + Math.floor(R() * 3), PLM = V === 1 ? 'plume2' : 'plume';      // loose panicles · dense foxtails · tall loose
      for (let k = 0; k < stems; k++) {
        const a = R() * 6.283, h = (0.65 + 0.35 * R()) * (V === 2 ? 1.2 : 1), lean = 0.05 + 0.25 * R();
        const rows = arch(0.02 * Math.cos(a), 0.02 * Math.sin(a), a, h, lean * 0.4, lean, 0.0016, 5, 0.3);
        cardRows(rows, 'bladedry', [0.7, 0.75, 0.6], [1, 0.95, 0.85]);
        const mid = (r) => [(r[0][0] + r[1][0]) / 2, (r[0][1] + r[1][1]) / 2, (r[0][2] + r[1][2]) / 2];
        const tip = mid(rows[rows.length - 1]), pre = mid(rows[rows.length - 2]);
        let d = [tip[0] - pre[0], tip[1] - pre[1], tip[2] - pre[2]]; const dl = Math.hypot(d[0], d[1], d[2]) || 1; d = d.map((v) => v / dl);
        const PL = (0.16 + 0.1 * R()) * (V === 1 ? 0.75 : 1), w = PL * SLOTS[PLM][4] / 2, nod = 0.1 + 0.2 * R(), ca = Math.cos(a), sa = Math.sin(a);
        for (const c of [a + 1.5708, a]) {                                          // two crossed cards, so the plume reads from every side
          let sx = Math.cos(c), sz = Math.sin(c); const dot = sx * d[0] + sz * d[2]; sx -= dot * d[0]; sz -= dot * d[2]; const sy = -dot * d[1], sl = Math.hypot(sx, sy, sz) || 1;
          const side = [sx / sl * w, sy / sl * w, sz / sl * w], pr = [];
          for (let i = 0; i <= 3; i++) { const t = i / 3, along = PL * (t - 0.12);                      // (starts a little below the tip: it grows from the stem)
            const p = [tip[0] + d[0] * along + ca * nod * PL * t * t, tip[1] + d[1] * along - nod * 0.5 * PL * t * t, tip[2] + d[2] * along + sa * nod * PL * t * t];
            pr.push([[p[0] - side[0], p[1] - side[1], p[2] - side[2]], [p[0] + side[0], p[1] + side[1], p[2] + side[2]]]); }
          cardRows(pr, PLM, [0.85, 0.82, 0.75], [1, 1, 0.96]);
        }
      }
    }
    else if (kind === 'fern') for (let k = 0; k < 6; k++) {            // bracken-like: arching fronds with paired leaflets
      const a = k / 6 * 6.283 + R() * 0.6, L = 0.75 + 0.35 * R(), th0 = 0.35 + 0.3 * R(), th1 = th0 + 0.7 + 0.5 * R(), N = 9;
      const rows = arch(0, 0, a, L, th0, th1, L * SLOTS.fern[4] / 2, N, 0), c0 = [0.05, 0.12, 0.03], c1 = [0.14, 0.3, 0.06];
      cardRows(rows, 'fern'); continue;                              // (a photographed frond; the drawn leaflets below are the old look)
      const ca = Math.cos(a), sa = Math.sin(a);
      for (let i = 1; i < N; i++) {
        const t = i / N, mid = [(rows[i][0][0] + rows[i][1][0]) / 2, (rows[i][0][1] + rows[i][1][1]) / 2, (rows[i][0][2] + rows[i][1][2]) / 2];
        const len = 0.2 * Math.sin(Math.PI * Math.min(1, t * 1.1 + 0.08)) * (1 - 0.3 * t), wid = len * 0.18;
        for (const side of [-1, 1]) {
          const px = -sa * side, pz = ca * side, base = pos.length / 3, droop = -0.25 * len;
          pos.push(mid[0], mid[1], mid[2]); col.push(...c0);
          pos.push(mid[0] + px * len * 0.5 + ca * wid, mid[1] + droop * 0.4, mid[2] + pz * len * 0.5 + sa * wid); col.push(...mix3(c0, c1, 0.6));
          pos.push(mid[0] + px * len, mid[1] + droop, mid[2] + pz * len); col.push(...c1);
          pos.push(mid[0] + px * len * 0.5 - ca * wid, mid[1] + droop * 0.4, mid[2] + pz * len * 0.5 - sa * wid); col.push(...mix3(c0, c1, 0.6));
          idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
        }
      }
    }
    else if (kind === 'herb') for (let k = 0; k < 12; k++) {           // low ground cover: small round leaves on short stems
      const a = R() * 6.283, r = 0.45 * Math.sqrt(R()), x = Math.cos(a) * r, z = Math.sin(a) * r, y = 0.08 + 0.25 * R(), lr = 0.07 + 0.06 * R();
      const tilt = 0.25 + 0.3 * R(), c0 = [0.05, 0.13, 0.03], c1 = mix3([0.12, 0.27, 0.05], [0.2, 0.34, 0.08], R());
      stem(y, 0.006, [0.08, 0.16, 0.04], [0.12, 0.24, 0.06], 0.02);
      // shift the last stem to (x, z): cheaper than a transform - move its 10 vertices
      for (let i = pos.length - 30; i < pos.length; i += 3) { pos[i] += x; pos[i + 2] += z; }
      topCard(x, y, z, lr * 1.3, 'herbleaf', a, tilt * 0.3); void c0; void c1;
    }
    else if (kind === 'thatch') for (let k = 0; k < 18 + 10 * V; k++) {   // dead grass: a loose mat of straw blades, some lifted, some lying (photo blade, dyed)
      const a = R() * 6.283, b = R() * 6.283, r0 = 0.35 * Math.sqrt(R()), L = 0.35 + 0.45 * R(), th0 = 0.9 + 0.5 * R(), th1 = 1.42 + 0.14 * R();   // (scattered starts, crossing directions)
      cardRows(arch(Math.cos(b) * r0, Math.sin(b) * r0, a, L, th0, th1, 0.011, 4, 0.6), 'bladedry', [0.7, 0.68, 0.58], [1.05, 1, 0.9]); void STRAW;
    }
    // (heads × 1.2: they were × 1.6 to read beside the old 6 mm stems — a daisy 80 mm across; real oxeye daisies are 40–60 mm)
    if (kind === 'fhead') for (let i = 0; i < pos.length; i += 3) { pos[i] = 0.08 + (pos[i] - 0.08) * 1.2; pos[i + 1] = 1.03 + (pos[i + 1] - 1.03) * 1.2; pos[i + 2] *= 1.2; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    if (!uvs.length) { const W = SLOTS.white, wu = (W[0] + W[2]) / 2, wv = (W[1] + W[3]) / 2; for (let i = 0; i < pos.length / 3; i++) { const q = UVAT[i]; uvs.push(q ? q[0] : wu, q ? q[1] : wv); } }
    if (uvs.length === pos.length / 3 * 2) g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setIndex(idx); g.computeVertexNormals();
    m.set(key, g);
    return g;
  }
  // PHOTOGRAPHED kinds (their own meshes: never merged into the vertex-colour one): fallen leaves = our leaf-set photos
  // (textures/foliage, ambientCG CC0 — the autumn maple and the oak sets), twigs = the oak bark photo (textures/bark)
  const TEXMAT = new WeakMap(), TEXTURED = { litterq: true, stick: true, rock: true, lilypad: true, coral: true, coralb: true };
  // shape variants per kind (geo 'kind#v'); the upright plants (stretched + leaning per instance); the green ones (tinted)
  const VARS = { rosette: 3, dandelion: 3, clover: 2, fhead: 17, tussock: 3, seedgrass: 4, thatch: 2, sedge: 3, shrub: 3 };
  const UPRIGHT = new Set(['rosette', 'dandelion', 'dhead', 'clock', 'clover', 'fstem', 'fhead', 'herb', 'fern', 'tussock', 'seedgrass', 'sedge', 'shrub']);
  const GREEN = new Set(['rosette', 'dandelion', 'clover', 'fstem', 'herb', 'fern', 'tussock']);
  const TALL = new Set(['tussock', 'seedgrass', 'fern']);
  // REAL-SIZED things (owner 2026-11-19): not plants that grow with the grass — stones, sticks, leaf litter, wrack, water lilies keep their own
  // size and count per m² whatever the terrain scale (they were tuned at the old scale 0.75; the grass scale only thins / thickens the turf)
  const REAL = new Set(['rock', 'pebble', 'stick', 'litterq', 'seaweed', 'lilypad', 'lilyflower', 'seagrass', 'kelp', 'drift', 'coral', 'coralb']), REAL_S = 0.75;
  // COLLISION (cheap): the grass grows shorter within this share of a plant's size round it (GrassField.clearAround)
  const CLEAR = { rosette: 0.6, dandelion: 0.55, tussock: 0.45, seedgrass: 0.35, fern: 0.45, herb: 0.35 };                // (more spread in height and width: no two clumps alike)
  function texMaterial(THREE, kind, set) {
    let m = TEXMAT.get(THREE); if (!m) { m = new Map(); TEXMAT.set(THREE, m); }
    const k = kind + '|' + (set || ''); if (m.has(k)) return m.get(k);
    if (kind === 'rock') { const mt = rockMaterial(THREE); m.set(k, mt); return mt; }
    // CORAL (2026-11-23, owner: "too many sea plants on the reef"): its own plain material — the grass material wrapped the whole leaf
    // sheet over every coral (its UVs span 0 … 1): clumps of leaves. Vertex colour (the ridges) × the instance's colour, matte
    if (kind === 'coral' || kind === 'coralb') { const mt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }); m.set(k, mt); return mt; }
    const tx = typeof document === 'undefined' ? new THREE.Texture() : new THREE.TextureLoader().load(kind === 'stick' ? 'textures/bark/Bark012/color.jpg' : kind === 'lilypad' ? 'textures/foliage/lilypad.jpg' : 'textures/foliage/' + set + '.png', () => { if (root.Scene) root.Scene.requestRender(); });   // (no document: tests)
    if ('colorSpace' in tx) tx.colorSpace = THREE.SRGBColorSpace;
    if (kind === 'stick') { tx.wrapS = tx.wrapT = THREE.RepeatWrapping; }
    const mt = new THREE.MeshStandardMaterial({ map: tx, vertexColors: true, side: THREE.DoubleSide, roughness: kind === 'stick' ? 0.95 : kind === 'lilypad' ? 0.6 : 0.8, metalness: 0, alphaTest: kind === 'litterq' ? 0.45 : 0 });
    // BUOYANCY (owner 2026-11-19: "water lilies rotate unrealistically instead of swaying along the water surface — a simple normal surface
    // buoyancy solver"): a pad is a rigid raft on the surface — it RIDES the waves: its centre bobs with the surface height there and the
    // whole pad tilts with the surface's slope (h + ∇h · r, a plane through the centre), the surface = three wave trains running down the
    // wind (render/wind.js: its direction and force) and a faint cross chop, a few mm on a pond. Its stalk tethers it: only a slow, small
    // turn (≤ 2°), no spinning. Was: a turn of up to 7° back and forth about the stalk at a second's pace (2026-11-13)
    if (kind === 'lilypad' && root.Wind) {
      const WU = root.Wind.uniform(THREE), TU = root.Water && root.Water.timeU ? root.Water.timeU(THREE) : { value: 0 };
      mt.onBeforeCompile = (sh) => {
        sh.uniforms.uWind = WU; sh.uniforms.uTime = TU;
        sh.vertexShader = `uniform vec4 uWind;
uniform float uTime;
// the surface round a pad (three world metres, y up): x = height, yz = d/dx, d/dz — wave trains down the wind (k = 2π / length)
vec3 lyTrain(vec2 p, vec2 d, float len, float amp, float spd, float ph) { float k = 6.2832 / len, a = k * dot(p, d) - uTime * spd * k + ph; return vec3(amp * sin(a), amp * k * cos(a) * d); }
vec3 lySurf(vec2 p, float f) {
  vec2 d = length(uWind.xy) > 1e-3 ? normalize(uWind.xy) : vec2(1.0, 0.0), d2 = vec2(d.x * 0.82 - d.y * 0.57, d.x * 0.57 + d.y * 0.82), d3 = vec2(-d.y, d.x);
  float A = 0.0008 + 0.0012 * f;                                 // (a few mm: the water under a raft is calm — render/water.js; was 2.5 + 6 mm, through the surface)
  return lyTrain(p, d, 1.7, A, 0.9 + 0.5 * f, 0.0) + lyTrain(p, d2, 0.95, A * 0.6, 0.7 + 0.4 * f, 1.3) + lyTrain(p, d3, 0.55, A * 0.3, 0.5, 2.1);
}
` + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  #ifdef USE_INSTANCING
  vec2 lyC = instanceMatrix[3].xz; vec2 lyX = normalize(instanceMatrix[0].xz + 1e-6), lyZ = normalize(instanceMatrix[2].xz + 1e-6); float lyS = max(1e-4, length(instanceMatrix[0].xyz));
  #else
  vec2 lyC = vec2(0.0); vec2 lyX = vec2(1.0, 0.0), lyZ = vec2(0.0, 1.0); float lyS = 1.0;
  #endif
  float lyK = min(2.0, uWind.z), lyPh = dot(lyC, vec2(3.1, 1.7));
  vec3 lyW = lySurf(lyC, lyK);
  // tethered: a slow, small turn about the stalk
  float lyA = sin(uTime * 0.13 + lyPh) * 0.035 * (0.3 + lyK), lyCs = cos(lyA), lySn = sin(lyA);
  transformed.xz = mat2(lyCs, -lySn, lySn, lyCs) * transformed.xz;
  // the raft on the surface: its height + the slope along its own axes (pad units: world ÷ its size)
  transformed.y += lyW.x / lyS + dot(lyW.yz, lyX) * transformed.x + dot(lyW.yz, lyZ) * transformed.z;`);
      };
      mt.customProgramCacheKey = () => 'ex3d-lilypad-float';
    }
    m.set(k, mt); return mt;
  }
  // the field stones: a rock photo (textures/ground/rock_color + rock_nr: ambientCG CC0, dev/mkgroundatlas.py) projected three
  // ways in the stone's own space (no UVs on a displaced sphere; it sticks to the stone), its roughness from nr's blue
  function rockMaterial(THREE) {
    const L = new THREE.TextureLoader(), req = () => { if (root.Scene) root.Scene.requestRender(); }, NL = '\n';
    // (no document — node's tests, the details worker: render/greenjobs.js — plain textures; the page's material is its own)
    const ld = (u) => (typeof document === 'undefined' ? new THREE.Texture() : L.load(u, req));
    const c = ld('textures/ground/rock_color.jpg?v=1'), n = ld('textures/ground/rock_nr.jpg?v=1');
    if ('colorSpace' in c) c.colorSpace = THREE.SRGBColorSpace;
    for (const t of [c, n]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
    const mt = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
    mt.userData.traceMap = c;                                                        // (render/pt/fromapp.js: the tracer's map)
    mt.onBeforeCompile = (sh) => {
      sh.uniforms.rkC = { value: c }; sh.uniforms.rkN = { value: n };
      sh.vertexShader = 'varying vec3 vRkP; varying vec3 vRkN;' + NL + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>' + NL + '  vRkP = position * 0.9; vRkN = normal;');
      sh.fragmentShader = 'uniform sampler2D rkC; uniform sampler2D rkN; varying vec3 vRkP; varying vec3 vRkN;' + NL + sh.fragmentShader
        .replace('#include <color_fragment>', '#include <color_fragment>' + NL + `  vec3 rkW = pow(abs(normalize(vRkN)), vec3(4.0)); rkW /= rkW.x + rkW.y + rkW.z;
  vec3 rkT = texture2D(rkC, vRkP.zy).rgb * rkW.x + texture2D(rkC, vRkP.xz).rgb * rkW.y + texture2D(rkC, vRkP.xy).rgb * rkW.z;
  float rkR = texture2D(rkN, vRkP.zy).b * rkW.x + texture2D(rkN, vRkP.xz).b * rkW.y + texture2D(rkN, vRkP.xy).b * rkW.z;
  diffuseColor.rgb *= rkT;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>' + NL + '  roughnessFactor = rkR;');
    };
    mt.customProgramCacheKey = () => 'ex3d-rock';
    return mt;
  }
  const MAT = new WeakMap();
  function material(THREE) {
    if (MAT.has(THREE)) return MAT.get(THREE);
    const tx = typeof document === 'undefined' ? new THREE.Texture() : new THREE.TextureLoader().load('textures/grass/weeds.webp?v=3', () => { if (root.Scene) root.Scene.requestRender(); });   // (no loader in node: tests)
    if ('colorSpace' in tx) tx.colorSpace = THREE.SRGBColorSpace;
    tx.anisotropy = 4;
    const mt = new THREE.MeshStandardMaterial({ map: tx, alphaTest: 0.5, vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, metalness: 0 });
    // WIND (the fast view, WebGL, Quality 'grass.wind' — the grass's own switch and render/wind.js's uniform): a plant sways and leans
    // by its height above its root SQUARED, so rosettes and clover stay put and tussocks, seed heads, flowers and ferns move.
    // Merged chunks carry each plant's root ('root', world metres); instanced ones their instance matrix.
    mt.userData.time = WIND_T;
    if (THREE.WebGLRenderer && !THREE.WebGPURenderer) {
      mt.onBeforeCompile = (sh) => {
        if (!Q('grass.wind', false)) return;
        sh.uniforms.uTime = WIND_T; sh.uniforms.uWind = root.Wind ? root.Wind.uniform(THREE) : { value: new THREE.Vector4(1, 0, 1, 1) };
        sh.vertexShader = 'uniform float uTime;\nuniform vec4 uWind;\n#ifndef USE_INSTANCING\nattribute vec3 root;\n#endif\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  {
  #ifdef USE_INSTANCING
    vec3 wr = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz; float hh = (instanceMatrix * vec4(position, 1.0)).y - wr.y;
  #else
    vec3 wr = root; float hh = position.y - root.y;
  #endif
    float k = clamp(hh / 0.45, 0.0, 1.8); k *= k;
    float ph = wr.x * 0.35 + wr.z * 0.27, wp = uTime * uWind.w;
    float sway = (sin(wp * 1.3 + ph) * 0.65 + sin(wp * 2.7 + ph * 2.1) * 0.25) * uWind.z;
    float lean = uWind.z * (0.55 + 0.45 * sin(wp * 0.5 + ph * 0.4));
    vec3 d = vec3(uWind.x * lean * 0.05 + sway * 0.035, 0.0, uWind.y * lean * 0.05 + sway * 0.02) * k;
  #ifdef USE_INSTANCING
    d = transpose(mat3(instanceMatrix)) * d / max(1e-4, dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz));   // (world metres → the instance's own units)
  #endif
    transformed += d; transformed.y -= 0.25 * length(d.xz) * sign(hh);
  }`);
      };
      mt.customProgramCacheKey = () => 'ex3d-greenery' + (Q('grass.wind', false) ? '-wind' : '');
    }
    MAT.set(THREE, mt); return mt;
  }
  const WIND_T = { value: 0 };                                      // (seconds: render/grass.js's tick sets it with the blades' own clock)
  const atlas = (THREE) => material(THREE).map;

  const LEAF_COLS = ['#b5532a', '#c9772f', '#d9a441', '#8a5a2e', '#a3452a', '#c9a35a', '#6f5a36'];
  // outside autumn a lawn keeps a few old, dry leaves: dull browns and straw, not reds
  const DRY_COLS = ['#7a6446', '#8c7651', '#6b5a3e', '#9a8a62', '#5e5236', '#7d7048'];
  // The details of one chunk: [InstancedMesh…] (placed in world metres like the grass)
  // (o.noClear: the details worker — render/greenjobs.js — hands the clearings back, out.clear, for the page's own map and atlas)
  const TOPS = new Map();
  function geoTop(gk) { if (TOPS.has(gk)) return TOPS.get(gk); let v = 1; try { const T = root.THREE, g = T ? geo(T, gk) : null; if (g) { if (!g.boundingBox) g.computeBoundingBox(); v = Math.max(0.01, g.boundingBox.max.y); } } catch (e) { v = 1; } TOPS.set(gk, v); return v; }
  function chunk(THREE, lw, ch, level, frac, o) {
    if (lw.e && lw.e.scatter === false) return [];                       // the None look: nothing scattered (its painted ground's either)
    const k0 = Q('grass.details', 1) * (lw.detailsK || 1) / ((lw.gs || 1) * (lw.gs || 1)) * (frac || 1) * (level === 0 ? 1 : level === 1 ? 0.5 : 0.2);
    if (k0 <= 0) return [];
    const C = lw.C, A = (C / 1000) * (C / 1000), R = rng((ch.ix * 83492791) ^ (ch.iy * 297121507) ^ 0x2545f491);
    const out = [], m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), eul = new THREE.Euler(), s = new THREE.Vector3(), p = new THREE.Vector3(), col = new THREE.Color();
    const inside = lw.inside;
    // candidates of one kind: n tries over the chunk, weight(x, y) = keep probability
    // the TURF's details (weeds, flowers, leaves, clover …) grow as much as the grass does there: none on dug soil or gravel
    // (an earthwork, model/earthwork.js; a painted ground) — the ground's own details (litter, sticks, rocks, pebbles) are its own
    const TA = root.GrassField && root.GrassField.turfAt, GROUNDLY = new Set(['litterq', 'stick', 'rock', 'pebble', 'seaweed']);
    // the green plants' own colour: a hue drift each, straw where it is dry (and more in autumn) — a multiplier on the vertex greens
    const tint = (t, c) => { const h = (t.r5 - 0.5) * 0.24, d = Math.min(0.85, dryAt(lw, t.x, t.y) * 0.6 + (fall ? 0.4 : 0)) * (0.4 + 0.6 * t.r7);
      c.r *= 1 + h; c.g *= 1 + (t.r6 - 0.5) * 0.12; c.b *= 1 - h;
      if (d > 0) { c.r += (c.r * 2.4 - c.r) * d; c.g += (c.g * 1.25 - c.g) * d; c.b += (c.b * 1.8 - c.b) * d; }
      return c; };
    const clear = [];                                                   // the plants the grass gives way to (end of chunk: clearAround)
    // DRY CHUNKS (2026-11-20: ~20 000 water lookups a chunk — lw.on asks the painted water, the relief and the water's level for every
    // candidate): sampled 9 × 9 once; with no wet sample the land test alone (the outline and its holes) decides
    let onChunk = lw.on;
    if (lw.on && lw.onLand) { let wet = false; for (let j = 0; j <= 8 && !wet; j++) for (let i = 0; i <= 8 && !wet; i++) { const x = ch.ix * C + (i / 8) * C, y = ch.iy * C + (j / 8) * C; if (lw.onLand(x, y) && !lw.on(x, y)) wet = true; } if (!wet) onChunk = lw.onLand; }
    let ONGRASS = false, ONWATER = false, NOTURF = false, ONBED = false, BEDD = null;   // (BEDD: the water's depth over the bed at (x, y), m — the sea floor's things stay under it)   // (NOTURF: painted scenery — over any ground, not × the turf's yield)                         // (ONWATER: water lilies — on the painted water's surface)                                              // (litter photos on the turf: lifted onto the blades like 'leaf')
    const place = (kinds, n, weight, size, color, set, pick) => {
      if (weight && weight.none) return;                              // (its ground is nowhere in this chunk: no candidates tried)
      const list = [], turf = TA && !GROUNDLY.has(kinds[0]), real = REAL.has(kinds[0]), gsK = real ? REAL_S : (lw.gs || 1);
      if (real) n = Math.round(n * Math.pow((lw.gs || 1) / REAL_S, 2));      // (k0 carries 1 / gs²: back to the count it had at 0.75)
      for (let i = 0; i < n; i++) {
        const x = ch.ix * C + R() * C, y = ch.iy * C + R() * C, keep = R(), r1 = R(), r2 = R(), r3 = R(), r4 = R(), r5 = R(), r6 = R(), r7 = R();
        // (ONBED: the sea floor's own things — seagrass, kelp, coral, the reef's rocks — under the water: inside the terrain is enough, no turf
        //  yield. 2026-11-23: they asked "land with grass here?" like the weeds do, so no bed detail ever grew — the reef stayed bare)
        if (!(ONBED ? inside(lw.e.pts, x, y) : ONWATER ? (lw.onLand ? lw.onLand(x, y) : inside(lw.e.pts, x, y)) : onChunk ? onChunk(x, y) : inside(lw.e.pts, x, y)) || keep > weight(x, y) * (turf && !ONWATER && !NOTURF && !ONBED ? TA(lw, x, y) : 1)) continue;
        list.push({ x, y, r1, r2, r3, r4, r5, r6, r7 });
      }
      if (!list.length) return;
      if (kinds[0] === 'lilypad') {                                  // (pads never lie on one another: owner 2026-11-12)
        const kept = [];
        for (const t of list) { const r = size(t) * 0.5 * gsK; if (kept.every((q) => Math.hypot(q.x - t.x, q.y - t.y) > (q.r + r) * 0.92)) kept.push({ x: t.x, y: t.y, r, t }); }
        list.length = 0; for (const q of kept) list.push(q.t);
      }
      if (CLEAR[kinds[0]]) for (const t of list) clear.push({ x: t.x, y: t.y, r: size(t) * CLEAR[kinds[0]] });
      const nv = Math.max(1, ...kinds.map((k) => VARS[k] || 1));
      for (const t of list) t.v = pick ? pick(t) : Math.floor(t.r4 * nv);
      for (let vi = 0; vi < nv; vi++) {
      const sub = nv > 1 ? list.filter((t) => t.v === vi) : list; if (!sub.length) continue;
      for (const kind of kinds) {
        const gk = VARS[kind] ? kind + '#' + (vi % VARS[kind]) : kind, up = UPRIGHT.has(kind);
        const mesh = new THREE.InstancedMesh(geo(THREE, gk), TEXTURED[kind] ? texMaterial(THREE, kind, set) : material(THREE), sub.length);
        if (TEXTURED[kind]) mesh.userData.textured = true;
        sub.forEach((t, j) => {
          const sz = size(t) * MMm * gsK;                                 // (the global terrain scale: render/grass.js GS — real-sized things: REAL_S)
          const tilt = kind === 'leaf' ? 0.9 : kind === 'litter' || kind === 'litterq' ? 0.3 : up ? 0.22 : 0;
          eul.set((t.r2 - 0.5) * tilt, t.r1 * 6.283, (t.r3 - 0.5) * tilt, 'YXZ'); q.setFromEuler(eul);
          // a fallen leaf lies ON the grass: at 55-95 % of the local tuft height (the clump pattern), tilted
          // as it caught on the blades - under them it vanished into the turf
          const lift = kind === 'leaf' || (kind === 'litterq' && ONGRASS) ? (+lw.H || 70) * Q('grass.height', 1) * clumpAt(lw, t.x, t.y) * (0.35 + 0.5 * t.r2) : 0;
          const relief = root.GrassField && root.GrassField.heightAt ? root.GrassField.heightAt(lw, t.x, t.y) : 0;   // on the terrain's relief
          const tall = TALL.has(kind), wx = tall ? 0.75 + 0.55 * t.r5 : 0.85 + 0.3 * t.r5, hy = tall ? 0.7 + 0.7 * t.r6 : 0.8 + 0.4 * t.r6, wz = tall ? 0.75 + 0.55 * t.r7 : 0.85 + 0.3 * t.r7;
          if (up) s.set(sz * wx, sz * hy, sz * wz); else if (kind === 'thatch') s.set(sz * wx, sz, sz * wz); else s.set(sz, sz, sz);
          // UNDER THE WATER, ALWAYS (owner 2026-11-23: "make sure the reef doesn't surpass the water level" — 1 m rocks and 1.5 m corals grew in
          // 10 – 15 cm of water and stood out of it): a sea-floor thing is scaled down until its top is 6 cm under the local surface, or left out
          // (round 3, "it still rises above the sea surface": 6 cm under the STILL water bared them in every swell trough — the room is now the
          //  depth less 'sea.bedClear' m, 0.35: about half the swell a sea of the cove's wind has)
          if (ONBED && BEDD) { const dd = BEDD(t.x, t.y), top = geoTop(gk) * s.y; if (dd != null && top > 0) { const room = dd - Math.max(0.06, +Q('sea.bedClear', 0.35)); if (top > room) s.multiplyScalar(room > top * 0.25 ? room / top : 0); } }
          p.set(t.x * MMm, (ONWATER ? lw.top + (lw.waterAt ? lw.waterAt(t.x, t.y) : (lw.waterZ || 0)) + 8 + (kind === 'lilyflower' ? 2 : 0) : lw.top + bumpAt(lw, t.x, t.y) + lift + relief) * MMm, -t.y * MMm);
          mesh.setMatrixAt(j, m4.compose(p, q, s));
          const c0 = color ? color(t, kind, col) : col.setRGB(0.85 + 0.3 * t.r3, 0.85 + 0.3 * t.r3, 0.85 + 0.3 * t.r3);
          mesh.setColorAt(j, GREEN.has(kind) ? tint(t, c0) : c0);
        });
        mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(ch.cx * MMm, lw.top * MMm, -ch.cy * MMm), C * 0.75 * MMm + 0.5);
        mesh.castShadow = kind === 'rock'; mesh.receiveShadow = true; mesh.userData = Object.assign({ grass: true, id: lw.e.id, gk, mk: TEXTURED[kind] ? kind + '|' + (set || '') : '' }, mesh.userData.textured ? { textured: true } : {}, ONBED ? { bed: true } : {});   // (bed: the sea floor's — the water's refraction draws it)
        out.push(mesh);
      }
      }
    };
    // PAINTED LOOKS (render/grassfield.js lookAt): a detail kind's amount at (x, y) = the look painted there, else the terrain's own;
    // the scatter is sized for the most anywhere (amt) and each candidate kept by its share (per) — a wild corner in a manicured lawn
    const LK = Object.keys(LOOKS), LA = root.GrassField && root.GrassField.lookAt, painted = !!(LA && lw.gf && lw.gf.pa && root.GrassField.fielded && root.GrassField.fielded(lw.e));   // (P3: looks drawn by the field's areas)
    const used = new Set(); if (painted) for (let i = 3; i < lw.gf.pa.length; i += 4) if ((lw.gf.pa[i] >> 4) && (lw.gf.pa[i] & 15) !== (root.GrassField.WATER_G || 10)) used.add(lw.gf.pa[i] >> 4);   // (water's high bits: its type)
    // (13 … 15: a project's own families, render/terrainlib.js lookOf)
    const LV = (li) => LOOKS[LK[li - 1]] || (root.TerrainLib && root.TerrainLib.lookOf(li)) || {};
    const amtAt = (key, x, y) => { const li = painted ? LA(lw, x, y) : 0; return li ? (+LV(li)[key] || 0) : (+lw[key] || 0); };
    const amt = (key) => { let a = +lw[key] || 0; for (const li of used) a = Math.max(a, +LV(li)[key] || 0); return a; };
    const per = (key, w) => (used.size ? (x, y) => w(x, y) * amtAt(key, x, y) / Math.max(1e-6, amt(key)) : w);
    const flowerCol = new THREE.Color(lw.flowerColor || '#8a6fd1'), white = new THREE.Color('#f4f1ea'), yellow = new THREE.Color('#f2cf3a'), pink = new THREE.Color('#e8bfd0');
    const blue = new THREE.Color('#4f6fd8'), purple = new THREE.Color('#9a4a9e'), mauve = new THREE.Color('#c77fb5');
    const foxPink = new THREE.Color('#e8b0cc'), lavender = new THREE.Color('#d0c6f2'), skyBlue = new THREE.Color('#b8c8f2'), sage = new THREE.Color('#a99fe0');   // (the border species)
    // fallen leaves: a thin scatter + heaps under the crowns (1.3 × the crown radius)
    // (through a grid of the lawn's trees — it walked EVERY tree per candidate: the valley's 265 000 trees, ~240 ms a chunk, 2026-11-27)
    const TG = treeGrid(lw.trees);
    const underTrees = (x, y) => { if (!TG) return 0; let w = 0; const i0 = Math.floor((x - TG.R) / TG.c), i1 = Math.floor((x + TG.R) / TG.c), j0 = Math.floor((y - TG.R) / TG.c), j1 = Math.floor((y + TG.R) / TG.c);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const B = TG.map.get(i * 73856093 ^ j * 19349663); if (B) for (const t of B) { const d = Math.hypot(x - t.x, y - t.y) / (t.r * 1.3); if (d < 1.6) w += Math.exp(-d * d * 1.5); } }
      return Math.min(1, w); };
    // fallen leaves: heaped under the crowns, only a trace in the open; autumn's colours when the trees are in autumn
    const fall = !!lw.autumn, cols = fall ? LEAF_COLS : DRY_COLS;
    // the PAINTED ground (render/grassfield.js GROUNDS, a.A): twigs, leaf litter and pebbles where it was painted — the turf's own
    // details stay as they were. groundAt is per paint texel (200 mm), so a patch's edge is soft only through the brush's dithering
    // (2026-11-20, the beach cottage: ~630 000 litter / pebble candidates tried and refused per 10 chunks, on sand that has neither ground —
    //  the grounds present in the chunk, sampled 9 × 9 (finer than a paint texel), say which kinds can grow here at all)
    const GA = root.GrassField && root.GrassField.groundAt, present = new Set();
    if (GA) for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) present.add(GA(lw, ch.ix * C + (i / 8) * C, ch.iy * C + (j / 8) * C));
    const on = (set) => { const f = (x, y) => (set.indexOf(GA(lw, x, y)) >= 0 ? 1 : 0); if (!set.some((g) => present.has(g))) f.none = true; return f; };
    if (GA && lw.gf && lw.gf.pa && ((root.GrassField.fielded && root.GrassField.fielded(lw.e)) || (root.Earthworks && root.Earthworks.on(lw.e).length))) {   // (an earthwork's soil: its pebbles)
      const LITTER = ['#7a4a22', '#94592a', '#a8763a', '#5e3e22', '#8a6a3a', '#6b4a2c'];
      // fallen leaves as PHOTOS (textures/foliage leaf sets, lying flat): the autumn maple's reds and browns, the oak's greens gone dull
      const dull = (t, kind, c) => c.setRGB(0.62 + 0.3 * t.r3, 0.5 + 0.25 * t.r3, 0.36 + 0.2 * t.r3);
      place(['litterq'], Math.round(A * 70 * k0), on([3]), (t) => 160 + 140 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.3 * t.r3, 0.72 + 0.3 * t.r3, 0.62 + 0.3 * t.r3), 'LeafSet027');
      place(['litterq'], Math.round(A * 30 * k0), on([3, 4]), (t) => 150 + 130 * t.r2, dull, 'LeafSet016');
      place(['litterq'], Math.round(A * 40 * k0), on([4]), (t) => 130 + 110 * t.r2, (t, kind, c) => c.setRGB(0.42 + 0.2 * t.r3, 0.36 + 0.16 * t.r3, 0.28 + 0.14 * t.r3), 'LeafSet027');
      if (level < 2) {
        place(['stick'], Math.round(A * 14 * k0), on([2, 4]), (t) => 160 + 260 * t.r2, (t, kind, c) => c.setRGB(0.3 + 0.16 * t.r3, 0.26 + 0.14 * t.r3, 0.21 + 0.11 * t.r3));   // dry, weathered wood: darker than the photo
        // rocks: a rocky ground's stones, a few on the forest floor, gravel and dirt (they cast shadows)
        place(['rock'], Math.round(A * 9 * k0), on([9]), (t) => 160 + 520 * t.r2 * t.r2, (t, kind, c) => c.setRGB(0.85 + 0.35 * t.r3, 0.82 + 0.32 * t.r3, 0.78 + 0.3 * t.r3));
        // (owner 2026-11-19: gravel's 12–42 cm "rocks" were boulders on a path — the forest floor and dirt keep a few, smaller; gravel none)
        place(['rock'], Math.round(A * 1.0 * k0), on([4, 1]), (t) => 90 + 200 * t.r2 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.3 * t.r3, 0.78 + 0.3 * t.r3, 0.74 + 0.28 * t.r3));
        place(['pebble'], Math.round(A * 120 * k0), on([9]), (t) => 25 + 60 * t.r2 * t.r2, (t, kind, c) => c.setRGB(0.65 + 0.5 * t.r3, 0.62 + 0.45 * t.r3, 0.58 + 0.4 * t.r3));
        // gravel: its fine grit is the ground photo (render/terrainground.js); in 3D only the stones big enough to read — 3.5–8 cm, a
        // fifth of the old count (the old 1.4–4 cm ones were under a pixel a few metres off: geometry nobody saw)
        place(['pebble'], Math.round(A * 32 * k0), on([5]), (t) => 35 + 45 * t.r2 * t.r2, (t, kind, c) => c.setRGB(0.7 + 0.6 * t.r3, 0.7 + 0.55 * t.r3, 0.7 + 0.5 * t.r3));
        place(['pebble'], Math.round(A * 10 * k0), on([1, 2]), (t) => 15 + 30 * t.r2, (t, kind, c) => c.setRGB(0.55 + 0.3 * t.r3, 0.5 + 0.28 * t.r3, 0.45 + 0.25 * t.r3));
        place(['pebble'], Math.round(A * 25 * k0), on([12]), (t) => 12 + 25 * t.r2, (t, kind, c) => c.setRGB(0.75 + 0.4 * t.r3, 0.72 + 0.35 * t.r3, 0.66 + 0.3 * t.r3));   // (shells, small stones in the wrack)
      }
      ONBED = true;
      BEDD = (x, y) => { const WL = root.GrassField && root.GrassField.waterLevelAt, H0 = root.GrassField && root.GrassField.heightOf; if (!WL) return null; const l = WL(lw.e, x, y); return l == null ? null : (l - (H0 ? H0(lw.e, x, y) : 0)) / 1000; };
      // THE SEA FLOOR: water deeper than 25 cm (the bed under a painted sea / lake) — very sparse: a few tufts and fronds, a branch, stones
      const WLA = root.GrassField.waterLevelAt, HO = root.GrassField.heightOf, WGc = root.GrassField.WATER_G != null ? root.GrassField.WATER_G : 10;
      const SLA = root.GrassField.seaLifeAt, life = (x, y) => (SLA ? SLA(lw, x, y) : 1);   // (painted sea-floor life: 0 … 1 × — the brush's Scenery › Sea-floor life)
      const SBon = +lw.e.seabed > 0;                    // (a seabed: the terrain's own ground under its water counts too — a sea over sand)
      const bed = (lo, hi) => { const f = (x, y) => { if (!WLA || (GA(lw, x, y) !== WGc && !SBon)) return 0; const l = WLA(lw.e, x, y); if (l == null) return 0; const d = (l - (HO ? HO(lw.e, x, y) : 0)) / 1000; return d > lo && d < hi ? life(x, y) : 0; }; if (!present.has(WGc) && !SBon) f.none = true; return f; };
      // (the terrain's SEABED 0 … 3, owner 2026-11-22: a living sea floor — more of all of them; 0 = the sparse bed it always had)
      const SB = 1 + 2.5 * Math.max(0, Math.min(3, +lw.e.seabed || 0));
      if (level < 2) {
        // (owner 2026-11-23: "sea grass 90 % sparser, only seen in strategic areas — archviz rarely needs that much underwater detail"):
        // seagrass and kelp grow in a few MEADOWS (a slow noise's top quarter, 7 m features), ~10 % of the old count in all
        const meadow = (f, cut) => { if (f.none) return f; const g = (x, y) => (fbm(x / 7000, y / 7000, 41) > cut ? f(x, y) : 0); return g; };
        place(['seagrass'], Math.round(A * 0.9 * k0 * SB * 0.4), meadow(bed(0.25, 6), 0.6), (t) => 300 + 450 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.25 * t.r3, 0.85 + 0.2 * t.r3, 0.8 + 0.2 * t.r3));
        place(['kelp'], Math.round(A * 0.25 * k0 * SB * 0.4), meadow(bed(0.6, 12), 0.62), (t) => 600 + 700 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.25 * t.r3, 0.78 + 0.22 * t.r3, 0.72 + 0.2 * t.r3));
        place(['drift'], Math.round(A * 0.05 * k0) * Math.sqrt(SB), bed(0.15, 8), (t) => 450 + 600 * t.r2, (t, kind, c) => c.setRGB(0.75 + 0.25 * t.r3, 0.75 + 0.25 * t.r3, 0.75 + 0.22 * t.r3));
        place(['rock'], Math.round(A * 0.18 * k0) * SB, bed(0.2, 12), (t) => 120 + 340 * t.r2 * t.r2, (t, kind, c) => c.setRGB(0.62 + 0.25 * t.r3, 0.62 + 0.22 * t.r3, 0.58 + 0.2 * t.r3));
        // A REEF: ROCKY ground under 0.15 … 3 m of water (painted 'rocky' on the sea's bed) grows CORAL — boulders and brain corals in
        // pinks, ochres, lilac and pale greens, branching staghorn among them, the reef's rocks between (the terrain's seabed × 1 … 4.5)
        // (… and, with a living seabed, any SHOAL off the beach: the sea's own bed under ≤ 0.9 m of water more than 6 m from dry land — a reef
        //  flat; the beach's own shallows stay sand. The water stays the painted water's: a reef is never painted out of the sea)
        const RP = SBon && root.GrassField.reliefOf ? root.GrassField.reliefOf(lw.e) : null, SA = root.GrassField.shoreAt;
        const SHM = lw.e.reef ? Math.max(0.9, (+lw.e.reef.depth || 450) * 1.7 / 1000 + 0.1) : 0.9;
        const reef = (lo, hi) => { const f = (x, y) => { if (!WLA) return 0; const g = GA(lw, x, y); if (g !== 9 && !(SBon && g === WGc)) return 0; const l = WLA(lw.e, x, y); if (l == null) return 0; const d = (l - (HO ? HO(lw.e, x, y) : 0)) / 1000;
          // (the shoal's depth: 0.9 m, or the terrain's reef's — its crest is `depth` … 1.6 × under the water since round 3: corals grow on it)
          if (g === WGc) { if (!(d < SHM) || !RP || !SA) return 0; const q = SA(RP, x, y, lw.e); if (!q || q.d < 6000) return 0; }
          return d > lo && d < hi ? life(x, y) : 0; }; if (!present.has(9) && !(SBon && present.has(WGc))) f.none = true; return f; };
        const CORAL = [[0.85, 0.48, 0.52], [0.86, 0.66, 0.4], [0.62, 0.52, 0.74], [0.6, 0.72, 0.55], [0.9, 0.78, 0.6], [0.78, 0.38, 0.3]];
        const coralCol = (t, kind, c) => { const q = CORAL[Math.floor(t.r3 * CORAL.length) % CORAL.length], k = 0.8 + 0.35 * t.r2; return c.setRGB(q[0] * k, q[1] * k, q[2] * k); };
        // (owner 2026-11-23: corals cut by 70 %, rocks instead — a reef reads as rock with coral heads, not a meadow)
        // (round 3, "less full of scenery": ~60 % fewer again, and in CLUMPS — a 5 m noise's top 40 % only: coral heads with bare rock and
        //  sand between, not a carpet)
        const clumps = (f) => { if (f.none) return f; return (x, y) => (fbm(x / 5000, y / 5000, 57) > 0.52 ? f(x, y) : 0); };
        place(['coral'], Math.round(A * 0.35 * k0 * SB), clumps(reef(0.15, 3)), (t) => 450 + 1100 * t.r2 * t.r2, coralCol);
        place(['coralb'], Math.round(A * 0.25 * k0 * SB), clumps(reef(0.25, 3)), (t) => 500 + 700 * t.r2, coralCol);
        place(['rock'], Math.round(A * 1.6 * k0 * SB), clumps(reef(0.1, 3)), (t) => 220 + 780 * t.r2 * t.r2, (t, kind, c) => c.setRGB(0.55 + 0.2 * t.r3, 0.52 + 0.2 * t.r3, 0.45 + 0.18 * t.r3));
        place(['pebble'], Math.round(A * 2.5 * k0) * SB, bed(0.1, 12), (t) => 25 + 60 * t.r2 * t.r2, (t, kind, c) => c.setRGB(0.6 + 0.4 * t.r3, 0.58 + 0.35 * t.r3, 0.52 + 0.3 * t.r3));
      }
      ONBED = false; BEDD = null;
      // SEAWEED on its ground (12): a wrack line of tangled strands, dense — a few kept at the far level so the line still reads
      place(['seaweed'], Math.round(A * (level < 2 ? 70 : 12) * k0), on([12]), (t) => 280 + 420 * t.r2, (t, kind, c) => c.setRGB(0.75 + 0.5 * t.r3, 0.72 + 0.45 * t.r3, 0.7 + 0.4 * t.r3));
    }
    // FALLEN LEAVES on the grass (realism pass 2026-11-12: they were plain flat octagons in one tan — paper cut-outs): PHOTOGRAPHED leaves,
    // the painted litter's leaf sets (autumn maple / a dull summer drop), each card a few leaves, resting among the blades
    if (lw.leaves > 0) { ONGRASS = true; place(['litterq'], Math.round(A * (fall ? 36 : 10) * lw.leaves * k0), (x, y) => 0.025 + 0.975 * underTrees(x, y), (t) => 110 + 70 * t.r2,
      fall ? (t, kind, c) => c.setRGB(0.85 + 0.3 * t.r3, 0.8 + 0.3 * t.r3, 0.75 + 0.3 * t.r3) : (t, kind, c) => c.setRGB(0.5 + 0.25 * t.r3, 0.4 + 0.2 * t.r3, 0.3 + 0.15 * t.r3), 'LeafSet027'); ONGRASS = false; void cols; }
    if (level < 2) {
      // thatch where it is dry
      if (amt('dry') > 0) place(['thatch'], Math.round(A * 10 * k0), per('dry', (x, y) => dryAt(lw, x, y)), (t) => 120 + 120 * t.r2, null);
      if (amt('clover') > 0) place(['clover'], Math.round(A * amt('clover') * k0 * 3), per('clover', (x, y) => cloverAt(lw, x, y)), (t) => 120 + 90 * t.r2, (t, kind, c) => c.setRGB(0.85 + 0.3 * t.r3, 0.9 + 0.2 * t.r3, 0.85 + 0.2 * t.r3));
      if (amt('weeds') > 0) place(['rosette'], Math.round(A * amt('weeds') * k0 * 2.5), per('weeds', (x, y) => weedAt(lw, x, y)), (t) => 110 + 130 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.35 * t.r3, 0.85 + 0.3 * t.r3, 0.8 + 0.2 * t.r3));
      if (amt('dandelions') > 0) place(['dandelion', fall ? 'clock' : 'dhead'], Math.round(A * amt('dandelions') * k0 * 2.5), per('dandelions', (x, y) => weedAt(lw, x, y, 50)), (t) => 90 + 60 * t.r2, null);
      // low broadleaf ground cover between the grass, and ferns near the trees
      if (amt('herbs') > 0) place(['herb'], Math.round(A * amt('herbs') * k0 * 5), per('herbs', (x, y) => herbAt(lw, x, y)), (t) => 170 + 110 * t.r2, (t, kind, c) => c.setRGB(0.75 + 0.4 * t.r3, 0.8 + 0.35 * t.r3, 0.75 + 0.3 * t.r3));
      // wetland grass in damp drifts, low shrubs in open groups (more of them by the trees)
      if (amt('sedges') > 0) place(['sedge'], Math.round(A * amt('sedges') * k0 * 1.2), per('sedges', (x, y) => sedgeAt(lw, x, y)), (t) => 500 + 400 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.3 * t.r3, 0.85 + 0.3 * t.r3, 0.8 + 0.2 * t.r3));
      if (amt('shrubs') > 0) place(['shrub'], Math.round(A * amt('shrubs') * k0 * 0.35), per('shrubs', (x, y) => Math.max(shrubAt(lw, x, y), 0.6 * underTrees(x, y))), (t) => 450 + 450 * t.r2, (t, kind, c) => c.setRGB(0.75 + 0.35 * t.r3, 0.8 + 0.3 * t.r3, 0.7 + 0.25 * t.r3));
      if (amt('ferns') > 0) place(['fern'], Math.round(A * amt('ferns') * k0 * 1.2), per('ferns', (x, y) => 0.12 + 0.88 * underTrees(x, y)), (t) => 480 + 380 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.35 * t.r3, 0.85 + 0.3 * t.r3, 0.8 + 0.25 * t.r3));
    }
    // unmown clumps and grasses gone to seed: tall, so they carry further (a fifth of them at level 2)
    if (amt('tussocks') > 0) place(['tussock'], Math.round(A * amt('tussocks') * k0 * 1.6), per('tussocks', (x, y) => tussockAt(lw, x, y)), (t) => 380 + 380 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.35 * t.r3, 0.85 + 0.3 * t.r3, 0.8 + 0.25 * t.r3));
    if (amt('seedheads') > 0) place(['seedgrass'], Math.round(A * amt('seedheads') * k0 * 0.9), per('seedheads', (x, y) => seedAt(lw, x, y)), (t) => 650 + 450 * t.r2, (t, kind, c) => c.setRGB(0.85 + 0.25 * t.r3, 0.85 + 0.25 * t.r3, 0.85 + 0.2 * t.r3));
    // wildflowers in patches (their heads also far away: the colour carries)
    const flSize = (t) => (180 + 220 * t.r2) * (t.v === 4 && lw.flowerMix ? 1.6 : t.v === 5 ? 0.6 : t.v === 7 ? 1.5 : t.v === 8 ? 2.2 : t.v === 9 ? 1.1 : t.v === 10 ? 3.4 : t.v === 11 ? 3.8 : t.v === 12 ? 2.4 : t.v === 13 ? 2.6 : t.v === 14 ? 4.6 : t.v === 15 ? 1.5 : t.v === 16 ? 8.2 : 1);
    const flCol = (t, kind, c) => (kind !== 'fhead' ? c.setRGB(1, 1, 1) : t.v === 1 || t.v === 3 || t.v === 4 || t.v === 5 ? c.copy(white) : t.v === 6 ? c.copy(yellow) : t.v === 7 ? c.copy(blue).multiplyScalar(0.85 + 0.3 * t.r2)
        : t.v === 10 ? c.copy(t.r3 < 0.3 ? white : foxPink).multiplyScalar(0.9 + 0.15 * t.r2) : t.v === 11 ? c.copy(t.r3 < 0.18 ? white : t.r3 < 0.55 ? lavender : skyBlue).multiplyScalar(0.9 + 0.15 * t.r2)
        : t.v === 12 ? c.copy(sage).multiplyScalar(0.85 + 0.25 * t.r2) : t.v === 13 ? c.setRGB(1, 0.97, 0.72) : t.v >= 14 ? c.setRGB(0.95 + 0.1 * t.r2, 0.95 + 0.1 * t.r2, 0.95 + 0.1 * t.r2)
        : t.v === 8 ? c.copy(purple).multiplyScalar(0.8 + 0.3 * t.r2) : t.v === 9 ? c.copy(t.r3 < 0.5 ? pink : mauve).multiplyScalar(0.9 + 0.2 * t.r2) : t.v === 2 ? c.copy(t.r3 < 0.3 ? pink : white).multiplyScalar(0.9 + 0.1 * t.r2)
        : c.copy(t.r3 < 0.12 ? white : t.r3 < 0.2 ? yellow : flowerCol).multiplyScalar(0.85 + 0.3 * t.r2));
    if (amt('flowers') > 0) place(level < 2 ? ['fstem', 'fhead'] : ['fhead'], Math.round(A * amt('flowers') * k0 * 4), per('flowers', (x, y) => { const sp = Math.max(0, Math.min(1, +lw.flowerSpread || 0)); return sp + (1 - sp) * patchAt(lw, x, y); }), flSize,
      flCol, null, (t) => flowerAt(lw, t.x, t.y, t.r4));
      // (dandelion clocks: some plants gone to seed)
    // THE BEACH (owner 2026-11-22, the realism pass: "the scattered weeds on the beach"): the terrain's `beach` 0 … 3 — on SAND and the wrack
    // line (grounds 6, 12: no turf grows there, so the lawn's own weeds never reached it): low weeds in clumps, tufts of beach grass, twigs and
    // shells, all thicker under the trees (where fronds and seeds fall) and thinning toward the water. Level 0–1: all; level 2: the tufts only.
    const BCH = Math.max(0, Math.min(3, +lw.e.beach || 0));
    if (BCH > 0) {
      const sandF = on([6, 12]), mk = (f) => { const g = (x, y) => f(x, y); g.none = sandF.none; return g; };
      const near = (x, y, k) => k + (1 - k) * underTrees(x, y);
      NOTURF = true;
      place(['tussock'], Math.round(A * 0.18 * BCH * k0 * (level < 2 ? 1 : 0.25)), mk((x, y) => sandF(x, y) * weedAt(lw, x, y, 71) * near(x, y, 0.35)), (t) => 260 + 300 * t.r2,
        (t, kind, c) => c.setRGB(0.95 + 0.2 * t.r3, 0.9 + 0.15 * t.r3, 0.62 + 0.15 * t.r3));                    // beach grass, half dry
      if (level < 2) {
        place(['rosette'], Math.round(A * 0.6 * BCH * k0), mk((x, y) => sandF(x, y) * weedAt(lw, x, y, 83) * near(x, y, 0.4)), (t) => 90 + 130 * t.r2,
          (t, kind, c) => c.setRGB(0.72 + 0.3 * t.r3, 0.8 + 0.25 * t.r3, 0.62 + 0.2 * t.r3));                    // sand-loving weeds, greyish green
        place(['stick'], Math.round(A * 2.2 * BCH * k0), mk((x, y) => sandF(x, y) * near(x, y, 0.15)), (t) => 140 + 380 * t.r2 * t.r2,
          (t, kind, c) => c.setRGB(0.55 + 0.25 * t.r3, 0.5 + 0.22 * t.r3, 0.42 + 0.2 * t.r3));                   // twigs and frond stalks, sun-bleached
        place(['pebble'], Math.round(A * 6 * BCH * k0), mk((x, y) => sandF(x, y) * (0.3 + 0.7 * (1 - near(x, y, 0)))), (t) => 14 + 26 * t.r2,
          (t, kind, c) => c.setRGB(0.95 + 0.3 * t.r3, 0.9 + 0.28 * t.r3, 0.82 + 0.25 * t.r3));                   // shells and coral bits, toward the water
      }
      NOTURF = false;
    }
    // WATER LILIES painted on the terrain's water (modeler/terrainpaint.js 'Water lilies'; render/grassfield.js lilyAt): pads 24–44 cm with the
    // pad photo, a flower on about one in seven — floating at the water's surface (model/lilies.js does the same for a water element)
    const LIL = root.GrassField && root.GrassField.lilyAt, SCA = root.GrassField && root.GrassField.sceneryAt;
    // PAINTED FLOWERS (the Scenery layer): over any ground, the species painted (or the terrain's mix), at their own sizes and colours
    if (SCA && root.GrassField.hasScenery(lw)) {
      NOTURF = true;
      place(level < 2 ? ['fstem', 'fhead'] : ['fhead'], Math.round(A * 70 * k0), (x, y) => { const q = SCA(lw, x, y); return q ? q.fl : 0; }, flSize, flCol, null, (t) => { const q = SCA(lw, t.x, t.y); return q && q.sp >= 0 ? waterside(q.sp, t) : flowerAt(lw, t.x, t.y, t.r4); });
      // painted FALLEN LEAVES (S.a): the litter photos, lying on whatever is there
      place(['litterq'], Math.round(A * 140 * k0), (x, y) => { const q = SCA(lw, x, y); return q ? q.lv : 0; }, (t) => 130 + 120 * t.r2, (t, kind, c) => c.setRGB(0.8 + 0.3 * t.r3, 0.72 + 0.3 * t.r3, 0.62 + 0.3 * t.r3), 'LeafSet027');
      NOTURF = false;
    }
    if (LIL && lw.gf && lw.gf.pa && ((root.GrassField.hasScenery && root.GrassField.hasScenery(lw)))) {   // (live paint too: the brush sandbox)
      ONWATER = true;
      // (colour: most pads their photo's green, some younger and yellower, some old ones bronze-red)
      place(['lilypad'], Math.round(A * 40 * k0), (x, y) => LIL(lw, x, y), (t) => 240 + 200 * t.r2, (t, kind, c) => (t.r6 < 0.18 ? c.setRGB(1.12 + 0.1 * t.r3, 0.82, 0.72) : t.r6 < 0.36 ? c.setRGB(1.05, 1.1 + 0.1 * t.r3, 0.7) : c.setRGB(0.82 + 0.3 * t.r3, 0.88 + 0.25 * t.r3, 0.82 + 0.2 * t.r3)), 'lilypad');
      if (level < 2) place(['lilyflower'], Math.round(A * 3 * k0), (x, y) => LIL(lw, x, y), (t) => 120 + 60 * t.r2, (t, kind, c) => (t.r3 < 0.55 ? c.setRGB(0.97, 0.95, 0.9) : c.setRGB(0.93, 0.62, 0.74)));
      ONWATER = false;
    }
    if (level < 2 && lw.dandelions > 0) place(['dandelion', 'clock'], Math.round(A * lw.dandelions * k0 * 0.5), () => 1, (t) => 90 + 60 * t.r2, null);
    if (clear.length && !(o && o.noClear) && root.GrassField && root.GrassField.clearAround) root.GrassField.clearAround(THREE, lw, clear);
    const plain = out.filter((m) => !m.userData.textured), photo = out.filter((m) => m.userData.textured);       // (photographed kinds keep their own material)
    // HEAVY kinds stay instanced (2026-11-20, the beach cottage: merging a chunk's ferns — high-poly, baked vertex by vertex — took ~340 ms,
    // a hitch the moment the chunk came into view): only what is light is merged into the chunk's one mesh; a kind over
    // Quality 'grass.mergeVerts' (30 000) vertices in this chunk draws as its own InstancedMesh (one draw, nothing baked)
    const cap = Q('grass.mergeVerts', 30000), light = plain.filter((m) => m.geometry.attributes.position.count * m.count <= cap), heavy = plain.filter((m) => m.geometry.attributes.position.count * m.count > cap);
    // MERGING IS OFF BY DEFAULT (2026-11-20, the beach cottage: the merged details were 658 MB — ~86 000 baked vertices, 4.8 MB a chunk, 56
    // bytes a vertex where an instance is 76 bytes for the whole plant — and the page hit the browser's 4 GB and died). The draws they saved
    // are saved by the super-chunks now (render/grassblocks.js: a kind's instances across 4 × 4 chunks, one draw). Quality
    // 'grass.mergeDetails' on = the old one mesh a chunk.
    const res = (Q('grass.mergeDetails', false) && light.length > 1 ? [merge(THREE, light, lw)] : light).concat(heavy, photo);
    res.clear = clear; return res;
  }
  // All of a chunk's details as ONE mesh (one draw call instead of one per kind): every instance baked
  // in world metres, its colour into the vertex colours; 'root' keeps each instance's origin for the
  // grass overlay (it samples the frame there). Same material, same pixels.
  function merge(THREE, list, lw) {
    let nv = 0, ni = 0;
    for (const m of list) { nv += m.geometry.attributes.position.count * m.count; ni += m.geometry.index.count * m.count; }
    const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), Co = new Float32Array(nv * 3), Ro = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
    const m4 = new THREE.Matrix4(), n3 = new THREE.Matrix3(), c = new THREE.Color();
    let ov = 0, oi = 0;
    for (const m of list) {
      const g = m.geometry, gu = g.attributes.uv ? g.attributes.uv.array : null, gp = g.attributes.position.array, gn = g.attributes.normal.array, gc = g.attributes.color.array, gi = g.index.array, n = g.attributes.position.count;
      for (let k = 0; k < m.count; k++) {
        m.getMatrixAt(k, m4); n3.getNormalMatrix(m4); m.getColorAt(k, c);
        const e = m4.elements, q = n3.elements, rx = e[12], ry = e[13], rz = e[14];
        for (let i = 0; i < n; i++) {
          const o = (ov + i) * 3, px = gp[i * 3], py = gp[i * 3 + 1], pz = gp[i * 3 + 2], nx = gn[i * 3], ny = gn[i * 3 + 1], nz = gn[i * 3 + 2];
          P[o] = e[0] * px + e[4] * py + e[8] * pz + rx; P[o + 1] = e[1] * px + e[5] * py + e[9] * pz + ry; P[o + 2] = e[2] * px + e[6] * py + e[10] * pz + rz;   // (instances are affine: no w divide)
          const ax = q[0] * nx + q[3] * ny + q[6] * nz, ay = q[1] * nx + q[4] * ny + q[7] * nz, az = q[2] * nx + q[5] * ny + q[8] * nz, il = 1 / (Math.sqrt(ax * ax + ay * ay + az * az) || 1);
          N[o] = ax * il; N[o + 1] = ay * il; N[o + 2] = az * il;
          Co[o] = gc[i * 3] * c.r; Co[o + 1] = gc[i * 3 + 1] * c.g; Co[o + 2] = gc[i * 3 + 2] * c.b;
          Ro[o] = rx; Ro[o + 1] = ry; Ro[o + 2] = rz;
          if (gu) { U[(ov + i) * 2] = gu[i * 2]; U[(ov + i) * 2 + 1] = gu[i * 2 + 1]; }
        }
        for (let i = 0; i < gi.length; i++) I[oi + i] = gi[i] + ov;
        ov += n; oi += gi.length;
      }
      m.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.BufferAttribute(Co, 3)); g.setAttribute('root', new THREE.BufferAttribute(Ro, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
    g.setIndex(new THREE.BufferAttribute(I, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material(THREE));
    mesh.castShadow = false; mesh.receiveShadow = true; mesh.userData = { grass: true, id: lw.e.id, merged: true };      // its geometry is its own: freed with the chunk
    return mesh;
  }

  // The lawn's plan: dry blotches and flower dots (mm → the proxy's px via k; plan y down)
  function planDots(el, k, pts) {
    const out = [], lw = Object.assign({ seed: el.seed || 1 }, el);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const step = Math.max((x1 - x0) / 40, (y1 - y0) / 40, 900);
    for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
      const d = dryAt(lw, x, y), f = (+el.flowers || 0) > 0 ? patchAt(lw, x, y) : 0;
      if (d > 0.3) out.push({ x, y, r: step * 0.55 * d, fill: '#d9c98f', o: 0.55 * d });
      else if (f > 0.4) out.push({ x, y, r: step * 0.12, fill: el.flowerColor || '#8a6fd1', o: 0.8 });
    }
    return out;
  }

  root.GREENERY = { material, texMaterial, LOOKS, FLOWERS, mixOf, noise, fbm, dryAt, patchAt, bumpAt, clumpAt, cloverAt, tussockAt, sedgeAt, shrubAt, seedAt, herbAt, hueAt, weedAt, flowerAt, VARS, SLOTS, atlas, WIND_T, chunk, planDots, geo };
})(typeof window !== 'undefined' ? window : globalThis);
