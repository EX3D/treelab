/* ─── model/treehires.js — the HIGH-RESOLUTION tree (level 0): every leaf its own small mesh, needle fascicles, twigs down to ~1.5 mm, bark with its age — grown on the annual grower's skeleton. window.TreeHires
 *
 *   docs/ROADMAP-trees-hires.md (H0 + H1). The sandbox contract (docs/SANDBOX-CONTRACT.md): plain data in, plain typed arrays out,
 *   deterministic from the seed, plan() = the cost model (counts exact, triangles within a few %), headless (node) and in the page.
 *   Metres, z up, the foot at the origin. No three.js here: render/treehires3d.js turns build() into meshes + the separate materials.
 *
 *   build({ species, seed, H, full })  → { species, H, bark { pos, uv, col, age, idx, young: [start, count] }, leaf { pos, uv, col, idx },
 *                                          stalk { pos, idx } (petioles), needle { pos, idx }, stats { leaves, fascicles, tris {…}, verts,
 *                                          leafArea m² (one side), crownArea m², lai, ms } }
 *   plan({ species, seed, H }, tier?)  → { L0 { leaves, fascicles, tris, verts, MB }, levels [L0 … L3 { tris, MB, what }], tiers { phone · laptop · workstation · ultra:
 *                                          { level, tris, ms } }, minPx } — the yardstick each later milestone is measured against (§1, §2)
 *   SPECIES (per app species: grower preset, leaf / needle template, branchlet rule, sizes) · MATS (the separate materials as data) · TEMPLATES
 *
 *   How level 0 is grown (§3): the grower's skeleton ends at a metamer (~25 cm, the thinnest wood ~1.5 cm): each lit shoot end (T.spots, its
 *   budget k from its light) becomes a BRANCHLET — this year's and the last years' fine shoots, their twigs tapering by the pipe model to
 *   ~1.5 mm, the skeleton's thin ends tapered down to meet them; leaves in their species' arrangement on the young shoots (maple: opposite,
 *   decussate pairs; Scots pine: fascicles of 2 in a spiral, three years of shoots). Counts come from k alone (never from the random stream),
 *   so plan() counts exactly what build() makes.
 */
(function (root) {
  'use strict';
  const PG = () => root.PlantGrow || require('./plantgrow.js');
  const TA = () => { PG(); return root.TreeAnnual || require('./treeannual.js'); };
  const V = 1;                                                              // (bump: every cached high-res tree grows again)
  const norm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };
  const crs = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const add = (a, b, k) => ({ x: a.x + b.x * k, y: a.y + b.y * k, z: a.z + b.z * k });
  const perp = (d) => { const c = Math.abs(d.z) < 0.9 ? crs(d, { x: 0, y: 0, z: 1 }) : crs(d, { x: 1, y: 0, z: 0 }); return norm(c.x, c.y, c.z); };
  const rot = (v, ax, t) => { const c = Math.cos(t), s = Math.sin(t), k = dot(ax, v) * (1 - c), x = crs(ax, v); return { x: v.x * c + x.x * s + ax.x * k, y: v.y * c + x.y * s + ax.y * k, z: v.z * c + x.z * s + ax.z * k }; };
  const UP = { x: 0, y: 0, z: 1 }, GOLD = 137.508 * Math.PI / 180, D = Math.PI / 180;
  const lin = (h) => { const v = parseInt(h.slice(1), 16), f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return [f(v >> 16), f((v >> 8) & 255), f(v & 255)]; };   // (sRGB hex → linear)

  // ── leaf templates: 2D outlines in the leaf's own frame (x along the midrib from the petiole's end, y across, unit = the blade's reach),
  //    triangles fixed per template, uv(x, y) the vein texture's mapping (render/treehires3d.js draws the veins in it); build() bends each copy
  //    (midrib fold, curl, droop by weight) ─────────────────────────────────────────────────────────────────────────────────────────────────
  // palmate, five lobes (maple): the veins radiate from the petiole's end, so a fan from there with one ring at the lobes' middles — 20 tris
  function palmate5() {
    const tips = [[-100, 0.66], [-50, 0.92], [0, 1], [50, 0.92], [100, 0.66]], sin = [[-145, 0.26], [-76, 0.52], [-25, 0.6], [25, 0.6], [76, 0.52], [145, 0.26]];   // (sugar / Norway maple: broad lobes, open sinuses)
    const P = [[0, 0]], at = (a, r) => [Math.cos(a * D) * r, Math.sin(a * D) * r];
    // 0 base · 1–11 the outline from −145° to 145° (sinus, tip, sinus …) · 12–16 the inner points on the tip rays
    for (let i = 0; i < 6; i++) { P.push(at(...sin[i])); if (i < 5) P.push(at(...tips[i])); }
    for (const [a, r] of tips) P.push(at(a, r * 0.5));
    const T = [];
    for (let k = 0; k < 5; k++) { const I = 12 + k, Sl = 1 + 2 * k, Tp = 2 + 2 * k, Sr = 3 + 2 * k; T.push([I, Sl, Tp], [I, Tp, Sr]); }    // round each lobe tip
    for (let k = 0; k < 4; k++) T.push([12 + k, 3 + 2 * k, 13 + k]);                                                                     // between lobes, at the sinus
    for (let k = 0; k < 4; k++) T.push([0, 12 + k, 13 + k]);                                                                             // the fan at the base
    T.push([0, 1, 12], [0, 16, 11]);                                                                                                     // the two basal corners
    return { pts: P, tris: T, kind: 'blade', veins: 'palmate', W: 1, uv: (x, y) => [0.5 + x * 0.48, 0.5 + y * 0.48] };
  }
  // pinnately veined (birch, beech, oak …): a midrib from the petiole's end to the tip, the outline both sides at xs (half width hw(x)), each side
  //   a strip between the midrib and the outline — an ovate blade 14 tris, a lobed oak 18 (+ the petiole's 4)
  function pinnate(xs, hw, mids) {
    const P = [[0, 0]], M = [0]; for (const m of mids) { M.push(P.length); P.push([m, 0]); }
    const tip = P.length; P.push([1, 0]); M.push(tip);
    const T = [], W = Math.max(...xs.map(hw));
    for (const sg of [1, -1]) {
      const O = [0]; for (const x of xs) { O.push(P.length); P.push([x, sg * hw(x)]); } O.push(tip);
      let i = 0, j = 0;
      while (i < M.length - 1 || j < O.length - 1) {
        const mx = i < M.length - 1 ? P[M[i + 1]][0] : Infinity, ox = j < O.length - 1 ? P[O[j + 1]][0] : Infinity;
        const t = mx <= ox ? [M[i], O[j], M[++i]] : [M[i], O[j], O[++j]];
        if (new Set(t).size === 3) T.push(t);
      }
    }
    return { pts: P, tris: T, kind: 'blade', veins: 'pinnate', W, uv: (x, y) => [0.02 + x * 0.96, 0.5 + y / (2.2 * W)] };
  }
  // a profile x^a (1 − x)^b scaled to the half width W at its widest
  const prof = (a, b, W) => { const xm = a / (a + b), fm = Math.pow(xm, a) * Math.pow(1 - xm, b); return (x) => W * Math.pow(x, a) * Math.pow(1 - x, b) / fm; };
  // oak: lobes and sinuses alternating up the blade, widest towards the tip (obovate), the base narrow
  const OAKX = [0.12, 0.3, 0.46, 0.62, 0.76, 0.88], OAKK = [0.6, 1, 0.5, 1, 0.55, 0.9], oakP = prof(1.0, 0.55, 0.36);
  // a needle: half-round, its flat side towards its partner in the fascicle (a two-needle pine's are), widest a third of the way out — 4 tris
  //   (x along, y across the flat side, z the round back — both × the half width)
  function halfround() { return { pts: [[0, 0, 0], [0.35, 1, -0.25], [0.35, 0, 0.7], [0.35, -1, -0.25], [1, 0, 0]], tris: [[0, 2, 1], [0, 3, 2], [4, 1, 2], [4, 2, 3]], kind: 'needle' }; }
  // a flat needle (spruce, fir, larch: short, the round back unseen): a thin diamond, 2 tris — twice the needles in the same budget
  function flat() { return { pts: [[0, 0, 0], [0.35, 1, 0], [1, 0, 0], [0.35, -1, 0]], tris: [[0, 1, 2], [0, 2, 3]], kind: 'needle' }; }
  const TEMPLATES = {
    palmate5: palmate5(),
    // (small leaves, many of them: 10 tris a blade — the budget buys leaf COUNT, the leaf area index — §1: a modelled leaf stands for 2–4)
    birch: pinnate([0.1, 0.3, 0.55, 0.8], prof(0.45, 1.0, 0.36), [0.45]),        // triangular-ovate, broad at the base, a long tip
    beech: pinnate([0.1, 0.3, 0.55, 0.8], prof(0.85, 0.85, 0.3), [0.45]),        // elliptic
    oak: pinnate(OAKX, (x) => oakP(x) * OAKK[OAKX.indexOf(x)], [0.45]),          // 14 tris
    willow: pinnate([0.3, 0.7], prof(0.8, 1.25, 0.11), []),                      // lance: long and narrow, widest below the middle — few tris, the budget buys the curtain's leaf COUNT
    // (the great leaves of model/frondform.js, set in two ranks along the leaf's axis: a palm's leaflet — a long strap, widest a third out;
    //  a banana blade's strip between two tears — as wide at the margin as at the midrib, so neighbours close to one blade)
    oval: pinnate([0.3, 0.7], prof(0.8, 1, 0.27), []),   // (a small plain leaf, four triangles: a box ball's hundred thousand)
    leaflet: pinnate([0.12, 0.35, 0.6, 0.82], prof(0.35, 0.9, 0.042), [0.3, 0.6]),
    strip: Object.assign(pinnate([0.03, 0.3, 0.6, 0.9, 0.985], () => 0.1, [0.3, 0.6, 0.9]), { veins: 'parallel' }),
    sliver: Object.assign(pinnate([0.03, 0.985], () => 0.1, []), { veins: 'parallel' }),   // (a grass blade's half, one segment of it: 4 triangles)
    wedge: pinnate([0.2, 0.55, 0.85, 0.96], (x) => 0.06 + 0.42 * x, []),   // (a fishtail palm's leaflet: a wedge, widest at its bitten end)
    // (a FAN leaf's segment — model/frondform.js `fan`: the topology only (rows along it: an edge each side, the fold between); build's
    //  fanSeg sets every point — joined to its neighbours inside, free and tapering outside, folded along its middle)
    fanseg: Object.assign(pinnate([0.12, 0.3, 0.5, 0.66, 0.8, 0.92], () => 1, [0.12, 0.3, 0.5, 0.66, 0.8, 0.92]), { veins: 'fan' }),
    // (a jacaranda's PINNA — one feather of its twice-feathered leaf: a comb, its teeth the tiny leaflets in fours; a bamboo's leaf: a long lance on a short stalk)
    pinna: pinnate([0.12, 0.42, 0.5, 0.86], (x) => 0.14 * (x === 0.12 || x === 0.5 ? 0.25 : 1) * (1 - 0.3 * x), []),   // (12 triangles: two teeth a side)
    cane: pinnate([0.2, 0.62], prof(0.5, 1.15, 0.075), []),
    halfround: halfround(),
    flat: flat(),
  };
  // (orientation: every blade triangle wound so its normal is +z of the leaf frame — the FRONT; render/treehires3d.js gives the back its own material)
  for (const t of Object.values(TEMPLATES)) if (t.kind === 'blade') t.tris = t.tris.map(([a, b, c]) => { const p = t.pts; const z = (p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0]); return z >= 0 ? [a, b, c] : [a, c, b]; });
  const area2 = (t) => t.tris.reduce((s, [a, b, c]) => { const p = t.pts; return s + Math.abs((p[b][0] - p[a][0]) * (p[c][1] - p[a][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[a][0])) / 2; }, 0);

  // ── species: the grower preset + level 0's rules (m, degrees) ──────────────────────────────────────────────────────────────────────────
  //   broad:  phyllo 'opposite' (decussate pairs) | 'spiral' (one a node, the golden angle) | 'disti' (one a node, two ranks in a flat spray);
  //           latPerK laterals a unit of the spot's budget k (the year's long shoots), leafNodes leaf nodes a shoot (crowd < 1: towards its tip),
  //           latL / axisL the shoots' length (× the grower's metamer), blade reach, petiole length / Ø, petAng the petiole off the shoot,
  //           stand: each modelled leaf stands for that many real ones by area (§1: 2–4; build({ stand: 1 }) = true size, a see-through crown),
  //           incl [shade, sun] the blade's tilt out of level, size [shade, sun] × the blade (shade leaves big and flat, sun leaves small and steep),
  //           spur { years, every m, leaves }: short shoots along the skeleton's young lit wood, twig / young wood Ø, ang the laterals off the axis
  //   needle: whorl laterals a unit of k, axis years, fascicles an axis year / a lateral year, needle length / Ø, needles a fascicle, shoot Ø
  const SPECIES = {
    maple: { preset: 'maple', kind: 'broad', template: 'palmate5', phyllo: 'opposite', latPerK: 1.6, latMax: 12, leafNodes: 3, latL: 0.85, axisL: 0.8, crowd: 1, blade: 0.12, petiole: 0.06, petAng: 58,
      incl: [10, 50], size: [1.2, 0.82], spur: { years: 4, every: 0.09, leaves: 2 }, petioleD: 0.0016, twigD: 0.0015, youngD: 0.008, ang: 48, H: 14 },
    birch: { preset: 'birch', kind: 'broad', template: 'birch', phyllo: 'spiral', latPerK: 8, latMax: 30, leafNodes: 7, latL: 0.9, axisL: 0.9, crowd: 1, blade: 0.06, stand: 3, petiole: 0.022, petAng: 62, ribbons: 1,
      incl: [15, 58], size: [1.15, 0.85], spur: { years: 5, every: 0.05, leaves: 2 }, petioleD: 0.0011, twigD: 0.0012, youngD: 0.006, ang: 40, H: 13 },
    beech: { preset: 'beech', kind: 'broad', template: 'beech', phyllo: 'disti', latPerK: 3, latMax: 16, leafNodes: 7, latL: 0.8, axisL: 0.8, crowd: 1, blade: 0.085, stand: 3, petiole: 0.009, petAng: 75, ribbons: 1,
      incl: [5, 38], size: [1.2, 0.85], spur: { years: 5, every: 0.07, leaves: 2 }, petioleD: 0.0014, twigD: 0.0015, youngD: 0.007, ang: 50, H: 20 },
    oak: { preset: 'oak', kind: 'broad', template: 'oak', phyllo: 'spiral', latPerK: 3, latMax: 14, leafNodes: 7, latL: 0.6, axisL: 0.7, crowd: 0.45, blade: 0.11, stand: 2.5, petiole: 0.008, petAng: 55, ribbons: 1,
      incl: [10, 52], size: [1.15, 0.85], spur: { years: 4, every: 0.1, leaves: 3 }, petioleD: 0.0016, twigD: 0.0018, youngD: 0.008, ang: 56, H: 15 },
    ash: { preset: 'ash', kind: 'broad', template: 'beech', phyllo: 'opposite', leaflets: 9, leafletK: 0.32, latPerK: 0.85, latMax: 6, leafNodes: 3, latL: 0.9, axisL: 0.8, crowd: 0.7, blade: 0.24, stand: 1.5, petiole: 0.06, petAng: 50,
      incl: [5, 35], size: [1.1, 0.9], spur: { years: 3, every: 0.15, leaves: 2 }, petioleD: 0.0022, twigD: 0.0022, youngD: 0.009, ang: 40, H: 18 },
    poplar: { preset: 'poplar', kind: 'broad', template: 'birch', phyllo: 'spiral', latPerK: 5, latMax: 24, leafNodes: 6, latL: 0.8, axisL: 0.8, crowd: 1, blade: 0.075, stand: 2.5, petiole: 0.05, petAng: 60, ribbons: 1, flutter: 0.6,
      incl: [10, 50], size: [1.15, 0.85], spur: { years: 5, every: 0.05, leaves: 3 }, petioleD: 0.0014, twigD: 0.0016, youngD: 0.007, ang: 30, H: 20 },
    // (a weeping willow: the leaves hang along the withes — model/treegrown.js withe — one every few cm, the blade on edge, its tip down)
    willow: { preset: 'willow', kind: 'broad', template: 'willow', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 4, latL: 0.9, axisL: 1, crowd: 1, blade: 0.1, stand: 2.5, petiole: 0.008, petAng: 55, ribbons: 1,
      incl: [50, 82], size: [1.1, 0.9], spur: { years: 2, every: 0.045, leaves: 1 }, petioleD: 0.001, twigD: 0.0012, youngD: 0.004, ang: 30, H: 12 },
    // (stem + a crown of great leaves — model/frondform.js: no branchlets; the blade is this tree's short-shoot leaves in two ranks along each
    //  leaf axis, `spur.ranks: 2`; limp: × the blade's own droop; jit: the size scatter and calm: × every other scatter, small where neighbours
    //  must close to one blade; planes: the leaflets stand in groups, each its own way out of the leaf's plane (a date palm's); even: every part as wide as the first, only its reach follows the leaf's outline — a banana's strips)
    datepalm: { preset: 'datepalm', kind: 'broad', template: 'leaflet', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 0.5, stand: 1.4, petiole: 0.004, petAng: 56, ribbons: 1, planes: [-22, 6, 26], photo: 'leaflet-pinnate',
      incl: [5, 35], size: [1, 1], jit: 0.16, limp: 0.7, spur: { years: 99, every: 0.035, leaves: 2, ranks: 2 }, petioleD: 0.004, twigD: 0.004, youngD: 0.075, ang: 45, H: 9 },
    coconut: { preset: 'coconut', kind: 'broad', template: 'leaflet', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 0.82, stand: 1.3, petiole: 0.004, petAng: 68, ribbons: 1, photo: 'leaflet-pinnate',
      incl: [5, 35], size: [1, 1], jit: 0.14, limp: 3, calm: 0.6, spur: { years: 99, every: 0.05, leaves: 2, ranks: 2 }, petioleD: 0.004, twigD: 0.004, youngD: 0.075, ang: 45, H: 12 },
    // (a royal palm: plumose — the leaflets in several planes; its long green sheaths are the crownshaft, model/frondform.js)
    royal: { preset: 'royal', kind: 'broad', template: 'leaflet', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 0.78, stand: 1.3, petiole: 0.004, petAng: 62, ribbons: 1, planes: [-34, 4, 30], photo: 'leaflet-pinnate', photoCells: 3,
      incl: [5, 35], size: [1, 1], jit: 0.14, limp: 2.4, calm: 0.7, spur: { years: 99, every: 0.045, leaves: 2, ranks: 2 }, petioleD: 0.004, twigD: 0.004, youngD: 0.075, ang: 45, H: 18 },
    banana: { preset: 'banana', kind: 'broad', template: 'strip', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 0.36, stand: 1, petiole: 0.002, petAng: 88, ribbons: 1,
      incl: [5, 35], size: [1, 1], jit: 0.05, limp: 1.6, calm: 0.12, even: 1, spur: { years: 99, every: 0.07, leaves: 2, ranks: 2 }, petioleD: 0.003, twigD: 0.004, youngD: 0.06, ang: 45, H: 4.2 },
    strelitzia: { preset: 'strelitzia', kind: 'broad', template: 'strip', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 0.16, stand: 1, petiole: 0.002, petAng: 88, ribbons: 1,
      incl: [5, 35], size: [1, 1], jit: 0.05, limp: 0.6, calm: 0.1, even: 1, spur: { years: 99, every: 0.04, leaves: 2, ranks: 2 }, petioleD: 0.003, twigD: 0.004, youngD: 0.05, ang: 45, H: 1.8 },
    sago: { preset: 'sago', kind: 'broad', template: 'leaflet', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 0.11, stand: 1, petiole: 0.002, petAng: 64, ribbons: 1, photo: 'leaflet-pinnate', photoCells: 2,
      incl: [5, 35], size: [1, 1], jit: 0.1, limp: 0.4, calm: 0.4, spur: { years: 99, every: 0.014, leaves: 2, ranks: 2 }, petioleD: 0.002, twigD: 0.004, youngD: 0.03, ang: 45, H: 1.5 },
    // (FAN PALMS — model/frondform.js `fan`: a leaf = its stalk (wood) + a pleated blade of segments, `spur.ranks: 'fan'`, built by fanSeg;
    //  photo: the species' leaf photo — PHOTOS; a `leaflet` species: one photographed leaflet a leaflet, photoCells: only the first few)
    mexicanfan: { preset: 'mexicanfan', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade',
      incl: [5, 35], size: [1, 1], flutter: 0.05, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.005, twigD: 0.004, youngD: 0.085, ang: 45, H: 14 },
    californiafan: { preset: 'californiafan', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade',
      incl: [5, 35], size: [1, 1], flutter: 0.05, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.006, twigD: 0.004, youngD: 0.11, ang: 45, H: 12 },
    windmill: { preset: 'windmill', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade',
      incl: [5, 35], size: [1, 1], flutter: 0.05, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.003, twigD: 0.004, youngD: 0.05, ang: 45, H: 6 },
    bismarckia: { preset: 'bismarckia', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-costapalmate-silver', toneK: 0.4,
      incl: [5, 35], size: [1, 1], flutter: 0.05, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.008, twigD: 0.004, youngD: 0.11, ang: 45, H: 9 },
    cabbagepalm: { preset: 'cabbagepalm', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade',
      incl: [5, 35], size: [1, 1], flutter: 0.05, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.005, twigD: 0.004, youngD: 0.085, ang: 45, H: 10 },
    chinesefan: { preset: 'chinesefan', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade',
      incl: [5, 35], size: [1, 1], flutter: 0.05, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.004, twigD: 0.004, youngD: 0.075, ang: 45, H: 8 },
    // (CLUSTERING fan palms — model/frondform.js `cluster`: several stems; a lady palm's leaf: a few broad blunt fingers, each across three pleats of the photo)
    mediterraneanfan: { preset: 'mediterraneanfan', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade', toneK: 0.6,
      incl: [5, 35], size: [1, 1], flutter: 0.04, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.003, twigD: 0.004, youngD: 0.05, ang: 45, H: 3.6 },
    ladypalm: { preset: 'ladypalm', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade',
      incl: [5, 35], size: [1, 1], flutter: 0.07, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.002, twigD: 0.004, youngD: 0.02, ang: 45, H: 2.6 },
    paurotis: { preset: 'paurotis', kind: 'broad', template: 'fanseg', phyllo: 'spiral', latPerK: 1, latMax: 1, leafNodes: 1, latL: 1, axisL: 1, crowd: 1, blade: 1, stand: 1, petiole: 0.001, petAng: 0, ribbons: 1, photo: 'fan-blade',
      incl: [5, 35], size: [1, 1], flutter: 0.05, spur: { years: 99, every: 1, leaves: 1, ranks: 'fan' }, petioleD: 0.003, twigD: 0.004, youngD: 0.04, ang: 45, H: 6 },
    // (two more grown trees — model/treegrown.js: a jacaranda's twice-feathered leaves, each `leaflet` one pinna (leafletAng: how it stands off the
    //  leaf's axis); a small leathery-leaved tree of the shore, its leaves bunched at the shoot ends)
    jacaranda: { preset: 'jacaranda', kind: 'broad', bloom: { share: 0.9, light: 0.2, units: 3, len: 0.3, flower: 0.065, color: '#8f7be0', deep: '#6f58c4' }, template: 'pinna', phyllo: 'opposite', leaflets: 13, leafletK: 0.3, leafletAng: 66, latPerK: 0.8, latMax: 5, leafNodes: 2, latL: 0.9, axisL: 0.8, crowd: 0.7, blade: 0.34, stand: 2.2, petiole: 0.05, petAng: 52,
      incl: [5, 35], size: [1.1, 0.9], spur: { years: 3, every: 0.2, leaves: 1 }, petioleD: 0.0024, twigD: 0.0024, youngD: 0.009, ang: 40, H: 15 },
    coastal: { preset: 'coastal', kind: 'broad', template: 'beech', phyllo: 'spiral', latPerK: 2.4, latMax: 10, leafNodes: 6, latL: 0.7, axisL: 0.7, crowd: 0.4, blade: 0.12, stand: 1.6, petiole: 0.012, petAng: 52, ribbons: 1,
      incl: [15, 55], size: [1.1, 0.9], spur: { years: 3, every: 0.09, leaves: 2 }, petioleD: 0.002, twigD: 0.0022, youngD: 0.008, ang: 50, H: 5 },
    // (a clump of canes — model/caneform.js: the culms are young wood whatever their girth (their colours by vertex: green to gold, the
    //  joints' bands), the foliage this tree's branchlets in two ranks at every leafy twig)
    bamboo: { preset: 'bamboo', kind: 'broad', template: 'cane', phyllo: 'disti', latPerK: 1.6, latMax: 3, leafNodes: 5, latL: 0.9, axisL: 1, crowd: 0.8, blade: 0.13, stand: 2, petiole: 0.005, petAng: 48, ribbons: 1,
      incl: [20, 55], size: [1.1, 0.9], limp: 1.5, spur: { years: 1, every: 0.05, leaves: 1 }, petioleD: 0.0008, twigD: 0.0016, youngD: 0.4, ang: 38, H: 8 },
    // (more shrubs — model/broadform.js: an evergreen laurel, a clipped box ball)
    laurel: { preset: 'laurel', kind: 'broad', template: 'beech', phyllo: 'spiral', latPerK: 3, latMax: 14, leafNodes: 6, latL: 0.9, axisL: 0.9, crowd: 1, blade: 0.115, stand: 1.3, petiole: 0.01, petAng: 50, ribbons: 1,
      incl: [15, 50], size: [1.1, 0.9], spur: { years: 3, every: 0.07, leaves: 2 }, petioleD: 0.002, twigD: 0.002, youngD: 0.006, ang: 45, H: 2.6 },
    boxwood: { preset: 'boxwood', kind: 'broad', template: 'oval', phyllo: 'opposite', latPerK: 2, latMax: 5, leafNodes: 7, latL: 0.9, axisL: 0.9, crowd: 1, blade: 0.02, stand: 2.5, petiole: 0.002, petAng: 50, ribbons: 1,
      incl: [10, 50], size: [1.1, 0.9], spur: { years: 4, every: 0.025, leaves: 2 }, petioleD: 0.0008, twigD: 0.001, youngD: 0.003, ang: 45, H: 1 },
    shrub: { preset: 'shrub', kind: 'broad', template: 'beech', phyllo: 'spiral', latPerK: 6, latMax: 20, leafNodes: 6, latL: 0.9, axisL: 0.9, crowd: 1, blade: 0.045, stand: 1.5, petiole: 0.006, petAng: 55, ribbons: 1,
      incl: [10, 45], size: [1.15, 0.85], spur: { years: 4, every: 0.04, leaves: 2 }, petioleD: 0.001, twigD: 0.0012, youngD: 0.004, ang: 45, H: 1.8 },
    // (the needle trees: their foliage is grown by model/conifershoots.js — each species' yearly shoots, whorls and needle years; here only
    //  what the wood and the budget need. per = needles a fascicle as modelled: a pine's pair, a larch tuft of 3 standing for its ~34)
    pine: { preset: 'pine', kind: 'needle', template: 'flat', per: 2, twigD: 0.0034, youngD: 0.011, H: 16 },
    spruce: { preset: 'spruce', kind: 'needle', template: 'flat', per: 1, twigD: 0.002, youngD: 0.006, H: 24 },
    fir: { preset: 'fir', kind: 'needle', template: 'flat', per: 1, twigD: 0.0022, youngD: 0.007, H: 20 },
    larch: { preset: 'larch', kind: 'needle', template: 'flat', per: 3, tuft: 1, deciduous: 1, twigD: 0.002, youngD: 0.006, H: 20 },
    scotspine: { preset: 'scotspine', kind: 'needle', template: 'flat', per: 2, twigD: 0.0032, youngD: 0.01, H: 15 },   // (the open-grown tree of model/coniferform.js; the grower's stand tree: build({ form: 'grower', H: 21 }))
  };
  // ── the separate materials (§1): sRGB colours, the renderer converts; season = parameters of these (later) ─────────────────────────────
  //   leafFront / leafBack (one sheet, two sides) · transmission (the tint of light through a leaf, × its colour) · stalk (petiole + young twig:
  //   young → old colour by age, years) · bark (the species' photo + normal, tinted; Scots pine orange above) · needle (waxy)
  const MATS = {
    maple: { leafFront: { color: '#4f7a2c', roughness: 0.42, sheen: 0.12, sheenColor: '#c8dcb0', sheenRoughness: 0.35, translucency: 0.32 },
      leafBack: { color: '#86a362', roughness: 0.72, translucency: 0.32 }, transmission: [1.35, 1.45, 0.55],
      stalk: { young: '#7d8a3c', old: '#6e4632', ageYears: 3, roughness: 0.55 }, bark: { photo: 'oak', tint: '#a9a59d', tintUp: '#b3aa98', roughness: 0.92, tile: 0.42 }, season: { spring: '#a8c860', autumn: ['#e0a020', '#d8601a', '#b02a1a'], brown: '#6b4a2a' } },
    birch: { leafFront: { color: '#5f8f34', roughness: 0.45, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.4, translucency: 0.36 },
      leafBack: { color: '#9cb872', roughness: 0.7, translucency: 0.36 }, transmission: [1.3, 1.45, 0.5],
      stalk: { young: '#7a4a30', old: '#5e4a42', ageYears: 3, roughness: 0.5 }, bark: { photo: 'birch', tint: '#f2f0ea', tintUp: '#ffffff', roughness: 0.8, tile: 0.6 }, season: { spring: '#b4d070', autumn: ['#e2c232', '#d8b028', '#c8a030'], brown: '#7a5a30' } },
    beech: { leafFront: { color: '#3f6d25', roughness: 0.3, sheen: 0.08, sheenColor: '#c8d8b0', sheenRoughness: 0.3, translucency: 0.28 },
      leafBack: { color: '#7c9b56', roughness: 0.62, translucency: 0.28 }, transmission: [1.3, 1.4, 0.55],
      stalk: { young: '#6f5a3a', old: '#7a7268', ageYears: 3, roughness: 0.5 }, bark: { photo: 'oak', tint: '#cfccc5', tintUp: '#cfccc5', roughness: 0.7, tile: 0.8, normalScale: 0.25 }, season: { spring: '#b0d468', autumn: ['#c8862a', '#a8602a', '#d0a040'], brown: '#8a5a32' } },
    oak: { leafFront: { color: '#466b28', roughness: 0.45, sheen: 0.1, sheenColor: '#c8d8b0', sheenRoughness: 0.4, translucency: 0.26 },
      leafBack: { color: '#8ea56c', roughness: 0.75, translucency: 0.26 }, transmission: [1.25, 1.35, 0.55],
      stalk: { young: '#6f6a3c', old: '#6b5a48', ageYears: 4, roughness: 0.6 }, bark: { photo: 'oak', tint: '#b5aa9c', tintUp: '#b5aa9c', roughness: 0.92, tile: 0.42 }, season: { spring: '#b8c868', autumn: ['#a88a3a', '#8a6a30', '#9a5a2a'], brown: '#6e5030' } },
    ash: { leafFront: { color: '#4c7a2e', roughness: 0.4, sheen: 0.1, sheenColor: '#c8dcb0', sheenRoughness: 0.35, translucency: 0.3 },
      leafBack: { color: '#8aa868', roughness: 0.7, translucency: 0.3 }, transmission: [1.3, 1.45, 0.55],
      stalk: { young: '#6f7a48', old: '#7d7a70', ageYears: 3, roughness: 0.55 }, bark: { photo: 'oak', tint: '#c2beb4', tintUp: '#c8c4ba', roughness: 0.85, tile: 0.5, normalScale: 0.5 }, season: { spring: '#a8c868', autumn: ['#c8c060', '#b0b048', '#a8a848'], brown: '#7a6a40' } },
    poplar: { leafFront: { color: '#4f8030', roughness: 0.32, sheen: 0.08, sheenColor: '#c8dcb0', sheenRoughness: 0.3, translucency: 0.34 },
      leafBack: { color: '#a3b48a', roughness: 0.66, translucency: 0.34 }, transmission: [1.3, 1.45, 0.5],
      stalk: { young: '#8a8a50', old: '#7a7668', ageYears: 3, roughness: 0.5 }, bark: { photo: 'willow', tint: '#b8b4a8', tintUp: '#d4d0c4', roughness: 0.85, tile: 0.5 }, season: { spring: '#b0cc68', autumn: ['#e8c830', '#d8b020', '#c8a828'], brown: '#7a6030' } },
    willow: { leafFront: { color: '#5b8c30', roughness: 0.36, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.35, translucency: 0.36 },
      leafBack: { color: '#a8bc8c', roughness: 0.7, translucency: 0.36 }, transmission: [1.3, 1.45, 0.5],
      stalk: { young: '#a8a040', old: '#6e5a44', ageYears: 3, roughness: 0.5 }, bark: { photo: 'willow', tint: '#b9b3a6', tintUp: '#c6c0b2', roughness: 0.9, tile: 0.45 }, season: { spring: '#bcd868', autumn: ['#e2c838', '#d8b828', '#c8b040'], brown: '#7a6030' } },
    datepalm: { leafFront: { color: '#5f8f34', roughness: 0.34, sheen: 0.08, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.22 },
      leafBack: { color: '#709e40', roughness: 0.6, translucency: 0.22 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#8c9a44', old: '#8a7448', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-fibre', tint: '#8f8068', tintUp: '#857660', roughness: 1, tile: 0.25 } },   // (the cut bases ARE the trunk's pattern: the photo gives each its fibre)
    coconut: { leafFront: { color: '#5a8a30', roughness: 0.3, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.24 },
      leafBack: { color: '#6b993c', roughness: 0.6, translucency: 0.24 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#94a044', old: '#8f7a4a', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-rings-brown', tint: '#9a938a', tintUp: '#8f887c', roughness: 1, tile: 0.9 } },
    banana: { leafFront: { color: '#63a332', roughness: 0.38, sheen: 0.12, sheenColor: '#d8ecc0', sheenRoughness: 0.25, translucency: 0.4 },
      leafBack: { color: '#78b840', roughness: 0.55, translucency: 0.4 }, transmission: [1.3, 1.5, 0.5],
      stalk: { young: '#a4b858', old: '#8a7040', ageYears: 12, roughness: 0.45 }, bark: { set: 'crownshaft', tint: '#b8bc6e', tintUp: '#a8b85c', roughness: 0.7, tile: 0.8, normalScale: 0.4 } },
    strelitzia: { leafFront: { color: '#557f46', roughness: 0.45, sheen: 0.1, sheenColor: '#d0e0c8', sheenRoughness: 0.4, translucency: 0.25 },
      leafBack: { color: '#6a9450', roughness: 0.6, translucency: 0.25 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#6f9050', old: '#7a6a44', ageYears: 12, roughness: 0.5 }, bark: { set: 'crownshaft', tint: '#8f9a5c', tintUp: '#8f9a5c', roughness: 0.8, tile: 0.5, normalScale: 0.4 } },
    sago: { leafFront: { color: '#2c5a24', roughness: 0.25, sheen: 0.12, sheenColor: '#c8dcb8', sheenRoughness: 0.25, translucency: 0.12 },
      leafBack: { color: '#3d7230', roughness: 0.5, translucency: 0.12 }, transmission: [1.2, 1.35, 0.6],
      stalk: { young: '#6a7a34', old: '#6a5a3c', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-fibre', tint: '#6a5a48', tintUp: '#6a5a48', roughness: 1, tile: 0.15 } },
    // (fan palms: the trunk's photo is the owner's — textures/palm/bark-*; the tint is the trunk's true colour)
    mexicanfan: { leafFront: { color: '#527f30', roughness: 0.4, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.2 },
      leafBack: { color: '#5e8c3a', roughness: 0.6, translucency: 0.2 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#8a9a40', old: '#8a7448', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-rings-grey', tint: '#a09588', tintUp: '#8f7c66', roughness: 1, tile: 1.1 } },
    californiafan: { leafFront: { color: '#6a8f48', roughness: 0.42, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.2 },
      leafBack: { color: '#789c54', roughness: 0.6, translucency: 0.2 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#93a04c', old: '#8a7448', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-rings-grey', tint: '#9a9088', tintUp: '#8c7c68', roughness: 1, tile: 1.4 } },
    windmill: { leafFront: { color: '#3f6e2c', roughness: 0.4, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.2 },
      leafBack: { color: '#487c32', roughness: 0.6, translucency: 0.2 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#5f7a38', old: '#6a5a40', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-fibre', tint: '#5a4a3c', tintUp: '#54453a', roughness: 1, tile: 0.3 } },
    bismarckia: { leafFront: { color: '#9fb0a6', roughness: 0.52, sheen: 0.1, sheenColor: '#e0e8e4', sheenRoughness: 0.3, translucency: 0.08 },
      leafBack: { color: '#aab9ae', roughness: 0.6, translucency: 0.08 }, transmission: [1.05, 1.1, 0.95],
      stalk: { young: '#b9c2b4', old: '#a09a88', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-rings-grey', tint: '#8f8a80', tintUp: '#8a8274', roughness: 1, tile: 1.2 } },
    cabbagepalm: { leafFront: { color: '#4e7a3a', roughness: 0.42, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.2 },
      leafBack: { color: '#5a8844', roughness: 0.6, translucency: 0.2 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#7c9444', old: '#8a7448', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-boots', tint: '#97887a', tintUp: '#8c7c6a', roughness: 1, tile: 1.1 } },
    chinesefan: { leafFront: { color: '#477a30', roughness: 0.42, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.2 },
      leafBack: { color: '#52873a', roughness: 0.6, translucency: 0.2 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#7a9a3c', old: '#8a7448', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-rings-grey', tint: '#8f8272', tintUp: '#867866', roughness: 1, tile: 0.9 } },
    mediterraneanfan: { leafFront: { color: '#5c7d4a', roughness: 0.46, sheen: 0.1, sheenColor: '#d0e0c8', sheenRoughness: 0.3, translucency: 0.14 },
      leafBack: { color: '#6f8e5c', roughness: 0.62, translucency: 0.14 }, transmission: [1.15, 1.3, 0.7],
      stalk: { young: '#6f8a48', old: '#6a5a40', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-fibre', tint: '#6a5846', tintUp: '#5e4e3e', roughness: 1, tile: 0.3 } },
    ladypalm: { leafFront: { color: '#2f6a2a', roughness: 0.28, sheen: 0.14, sheenColor: '#d0e4c0', sheenRoughness: 0.25, translucency: 0.2 },
      leafBack: { color: '#3d7a34', roughness: 0.5, translucency: 0.2 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#4f7a34', old: '#5a4a38', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-fibre', tint: '#4e4034', tintUp: '#463a30', roughness: 1, tile: 0.12 } },
    paurotis: { leafFront: { color: '#5a8438', roughness: 0.4, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.2 },
      leafBack: { color: '#6f9648', roughness: 0.6, translucency: 0.2 }, transmission: [1.2, 1.35, 0.6],
      stalk: { young: '#93a03c', old: '#7a6444', ageYears: 12, roughness: 0.5 }, bark: { set: 'bark-fibre', tint: '#6e5a48', tintUp: '#64523f', roughness: 1, tile: 0.2 } },
    royal: { leafFront: { color: '#4f8a2e', roughness: 0.3, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.3, translucency: 0.24 },
      leafBack: { color: '#629a3a', roughness: 0.6, translucency: 0.24 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#7fa24a', old: '#8a8a52', ageYears: 12, roughness: 0.4 }, bark: { set: 'bark-rings-grey', tint: '#bdb8ae', tintUp: '#b4b0a4', roughness: 0.9, tile: 1.6, normalScale: 0.5 } },
    jacaranda: { leafFront: { color: '#4e8230', roughness: 0.45, sheen: 0.08, sheenColor: '#c8dcb0', sheenRoughness: 0.4, translucency: 0.36 },
      leafBack: { color: '#86a860', roughness: 0.7, translucency: 0.36 }, transmission: [1.3, 1.45, 0.5],
      stalk: { young: '#7d8a44', old: '#6e6252', ageYears: 3, roughness: 0.55 }, bark: { photo: 'oak', tint: '#b0a898', tintUp: '#b8b0a0', roughness: 0.9, tile: 0.5, normalScale: 0.6 }, season: { spring: '#a4cc5c', autumn: ['#d8c040', '#c8a838', '#b89030'], brown: '#7a6234', bloom: [0.1, 0.95] } },   // (bloom [from, to] of the season 0 … 1: in flower through spring, the leaves coming meanwhile)
    coastal: { leafFront: { color: '#3d6e2a', roughness: 0.52, sheen: 0.05, sheenColor: '#d0e4c0', sheenRoughness: 0.25, translucency: 0.16 },
      leafBack: { color: '#6a8c4a', roughness: 0.66, translucency: 0.16 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#6f7a3c', old: '#6a5c4c', ageYears: 3, roughness: 0.55 }, bark: { photo: 'oak', tint: '#a39a8c', tintUp: '#aaa294', roughness: 0.95, tile: 0.3 } },
    bamboo: { leafFront: { color: '#5c8f36', roughness: 0.4, sheen: 0.1, sheenColor: '#d0e0b8', sheenRoughness: 0.35, translucency: 0.32 },
      leafBack: { color: '#8cac68', roughness: 0.66, translucency: 0.32 }, transmission: [1.3, 1.45, 0.5],
      stalk: { young: '#86a048', old: '#9a9450', ageYears: 5, roughness: 0.34 }, bark: { photo: 'willow', tint: '#8a9a50', tintUp: '#8a9a50', roughness: 0.5, tile: 0.5 } },
    laurel: { leafFront: { color: '#2f5f24', roughness: 0.34, sheen: 0.14, sheenColor: '#d0e4c0', sheenRoughness: 0.25, translucency: 0.18 },
      leafBack: { color: '#6f9450', roughness: 0.6, translucency: 0.18 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#5f7a34', old: '#5a4a3c', ageYears: 3, roughness: 0.5 }, bark: { photo: 'oak', tint: '#7a7068', tintUp: '#7a7068', roughness: 0.9, tile: 0.25 } },
    boxwood: { leafFront: { color: '#3f6a26', roughness: 0.3, sheen: 0.12, sheenColor: '#d0e4c0', sheenRoughness: 0.3, translucency: 0.2 },
      leafBack: { color: '#7f9c58', roughness: 0.6, translucency: 0.2 }, transmission: [1.25, 1.4, 0.55],
      stalk: { young: '#6f7a3c', old: '#6a5c48', ageYears: 3, roughness: 0.55 }, bark: { photo: 'oak', tint: '#9a8f7c', tintUp: '#9a8f7c', roughness: 0.9, tile: 0.2 } },
    shrub: { leafFront: { color: '#45702a', roughness: 0.4, sheen: 0.1, sheenColor: '#c8dcb0', sheenRoughness: 0.35, translucency: 0.28 },
      leafBack: { color: '#7f9c5e', roughness: 0.7, translucency: 0.28 }, transmission: [1.3, 1.4, 0.55],
      stalk: { young: '#6f6a3c', old: '#5e5248', ageYears: 3, roughness: 0.55 }, bark: { photo: 'oak', tint: '#8a8078', tintUp: '#8a8078', roughness: 0.9, tile: 0.25 }, season: { spring: '#a8c860', autumn: ['#c03a20', '#d87020', '#a82a20'], brown: '#6a3a28' } },
    pine: { needle: { color: '#3b5a33', roughness: 0.34, coat: 0.25, coatRoughness: 0.3, translucency: 0.12 }, transmission: [1.2, 1.35, 0.6],
      stalk: { young: '#8a8a45', old: '#7a5a40', ageYears: 4, roughness: 0.6 }, bark: { photo: 'pine', tint: '#9c8d80', tintUp: '#a89080', roughness: 0.9, tile: 0.5 } },
    spruce: { needle: { color: '#2f4a2c', roughness: 0.38, coat: 0.2, coatRoughness: 0.35, translucency: 0.1 }, transmission: [1.15, 1.3, 0.6],
      stalk: { young: '#a07a48', old: '#6e5040', ageYears: 4, roughness: 0.6 }, bark: { photo: 'pine', tint: '#8a7468', tintUp: '#8a7468', roughness: 0.9, tile: 0.4 } },
    fir: { needle: { color: '#30502e', roughness: 0.3, coat: 0.3, coatRoughness: 0.25, translucency: 0.1 }, transmission: [1.15, 1.3, 0.6],
      stalk: { young: '#7a7a48', old: '#6a6058', ageYears: 4, roughness: 0.6 }, bark: { photo: 'pine', tint: '#b0aaa4', tintUp: '#b0aaa4', roughness: 0.8, tile: 0.5, normalScale: 0.4 } },
    larch: { needle: { color: '#5d8a3a', roughness: 0.45, coat: 0.05, coatRoughness: 0.5, translucency: 0.25 }, transmission: [1.3, 1.4, 0.5],
      stalk: { young: '#b08a58', old: '#7a5a48', ageYears: 3, roughness: 0.6 }, bark: { photo: 'pine', tint: '#9a7c6c', tintUp: '#9a7c6c', roughness: 0.9, tile: 0.45 }, season: { spring: '#9cd060', autumn: ['#d8a830', '#c89028', '#e0b840'], brown: '#9a6a30' } },
    scotspine: { needle: { color: '#3e5a35', roughness: 0.34, coat: 0.25, coatRoughness: 0.3, translucency: 0.12 }, transmission: [1.2, 1.35, 0.6],
      stalk: { young: '#8a8a45', old: '#8a5a38', ageYears: 4, roughness: 0.6 }, bark: { photo: 'pine', tint: '#9c8d80', tintUp: '#cf8c5e', upFrom: 0.45, orangeR: [0.015, 0.05], roughness: 0.9, tile: 0.5 } },
  };

  // ── EVERY species the app has had (owner 2026-12-07: live scenes hold the earlier trees and plants — model/tree.js, model/palm/presets.js,
  //    model/plantpresets.js): each has its level-0 rules. `port`: a species like one above with its own measures (the skeleton: its own
  //    row of model/frondform.js / model/broadform.js); ALIAS: an old id that IS one of ours (a generic habit: its type species).
  //    tests/test_treeports.js fails when an id of those three tables has neither.
  const lite = (h, k) => '#' + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(h.slice(i, i + 2), 16) * k)).toString(16).padStart(2, '0')).join('');
  const port = (id, base, o, green, bark, mb) => {
    SPECIES[id] = Object.assign({}, SPECIES[base], { preset: id }, o, o && o.spur ? { spur: Object.assign({}, SPECIES[base].spur, o.spur) } : {});
    const B = MATS[mb || base];
    MATS[id] = Object.assign({}, B, green ? { leafFront: Object.assign({}, B.leafFront, { color: green }), leafBack: Object.assign({}, B.leafBack, { color: lite(green, 1.18) }) } : {},
      bark ? { bark: Object.assign({}, B.bark, bark, { tintUp: bark.tintUp || bark.tint || B.bark.tintUp }) } : {});
  };
  port('canarydate', 'datepalm', { blade: 0.5, spur: { every: 0.045 }, H: 12 }, '#3f7a2c', { tint: '#8a7a62' });
  port('sylvester', 'datepalm', { blade: 0.4, H: 10 }, '#6f8f6a', { tint: '#8a7c68' });
  port('pygmydate', 'datepalm', { blade: 0.22, spur: { every: 0.018 }, limp: 2, petioleD: 0.002, youngD: 0.03, planes: null, H: 2.6 }, '#3d7a2c', { tint: '#7a6a54', tile: 0.12 });
  port('triangle', 'datepalm', { blade: 0.55, planes: null, H: 6 }, '#7f9a86', { set: 'bark-rings-grey', tint: '#9a948a', tile: 0.6 });
  port('pindo', 'datepalm', { blade: 0.5, spur: { every: 0.04 }, planes: null, limp: 1, H: 5 }, '#7f9a80', { tint: '#857662' });
  port('queen', 'coconut', { blade: 0.7, planes: [-35, 0, 35], limp: 3.4, H: 13 }, '#4a8230', { set: 'bark-rings-grey', tint: '#a8a49a', tile: 1.2 });
  port('kentia', 'coconut', { blade: 0.5, spur: { every: 0.045 }, limp: 2.5, youngD: 0.03, H: 2.8 }, '#2f6a2a', { tint: '#5f8a44' }, 'banana');
  port('parlor', 'coconut', { blade: 0.17, spur: { every: 0.03 }, limp: 1, youngD: 0.012, petioleD: 0.0015, H: 1.5 }, '#3f7f30', { tint: '#4f7f3a' }, 'banana');
  port('bamboopalm', 'coconut', { blade: 0.2, spur: { every: 0.035 }, limp: 1.2, youngD: 0.015, petioleD: 0.002, H: 3 }, '#3a7a2c', { tint: '#4f7f3a' }, 'banana');
  port('fishtail', 'coconut', { template: 'wedge', photo: null, blade: 0.2, spur: { every: 0.085 }, limp: 1.2, H: 9 }, '#3f7a2c', { set: 'bark-rings-grey', tint: '#8f8a7e', tile: 1 });
  port('areca', 'coconut', { blade: 0.42, spur: { every: 0.04 }, limp: 1.6, youngD: 0.035, H: 6 }, '#6a9a34', { tint: '#a8b060' }, 'banana');
  port('bottle', 'coconut', { blade: 0.6, limp: 1.2, H: 4 }, '#3f7a2c', { tint: '#a8a49c', tile: 0.5 }, 'royal');
  port('spindle', 'coconut', { blade: 0.55, limp: 1.2, H: 6 }, '#3f7a2c', { tint: '#a8a49c', tile: 0.6 }, 'royal');
  port('christmas', 'coconut', { blade: 0.5, spur: { every: 0.04 }, limp: 1.5, youngD: 0.04, H: 6 }, '#3f8030', { tint: '#aaa69c', tile: 0.8 }, 'royal');
  port('foxtail', 'royal', { blade: 0.5, planes: [-70, -30, 10, 50], spur: { every: 0.03 }, H: 10 }, '#3f8a30', { tint: '#b0aca2' });
  port('king', 'coconut', { blade: 0.75, spur: { every: 0.045 }, limp: 2, H: 15 }, '#3a8030', { tint: '#a8a49a' }, 'royal');
  port('sawpalmetto', 'mediterraneanfan', { H: 1.6 }, '#6a8a58', null);
  // (sword leaves: whole — the blade's strips never tear; stiff on a yucca and a dragon tree, hanging on a ponytail)
  port('yucca', 'strelitzia', { blade: 0.035, spur: { every: 0.08 }, limp: 0.2, H: 4.5 }, '#3f7034', { set: 'bark-rings-brown', tint: '#8a7a64', tile: 0.5, roughness: 1, normalScale: 1 });
  port('cordyline', 'strelitzia', { blade: 0.025, spur: { every: 0.08 }, limp: 0.9, H: 6 }, '#4a7a38', { set: 'bark-rings-brown', tint: '#857560', tile: 0.5, roughness: 1, normalScale: 1 });
  port('dragontree', 'strelitzia', { blade: 0.022, spur: { every: 0.07 }, limp: 0.3, H: 7 }, '#6a8a78', { set: 'bark-rings-grey', tint: '#a09a90', tile: 0.6, roughness: 1, normalScale: 1 });
  port('ponytail', 'strelitzia', { blade: 0.009, spur: { every: 0.09 }, limp: 2, H: 4 }, '#4a8236', { set: 'bark-rings-brown', tint: '#9a8c74', tile: 0.4, roughness: 1, normalScale: 1 });
  // (the grower's generic habits: a clipped hedge plant — the box ball's leaves on a taller, blunter body; an umbrella tree — a clear stem,
  //  a flat spreading crown of feathered leaves)
  port('hedge', 'boxwood', { H: 1.6 }, null, null);
  port('umbrella', 'jacaranda', { leaflets: 9, bloom: null, H: 12 }, '#4a7a2e', null);
  // ── THE GRASSES (model/frondform.js `grass` — docs/ROADMAP-trees-hires.md §6m): a blade = its midrib's axis and, each side of it, one
  //    sliver a segment (4 triangles, closing to one folded blade — `blade`: its HALF width, m); culms, joints and heads are the form's
  //    own wood, coloured by node. Level 0 a whole tuft with every blade; the lower levels are the impostor's (model/treelevels.js).
  const GRASS = { template: 'sliver', petiole: 0.0001, petioleD: 0.0003, twigD: 0.0006, youngD: 0.08, limp: 0.3, calm: 0.25, jit: 0.1, incl: [5, 25], spur: { every: 9, min: 1 }, sway: [0.85, 3.2, 2.4] };
  const grass = (id, hw, H, green, o) => { port(id, 'strelitzia', Object.assign({}, GRASS, { blade: hw, H }, o || {}), green, { tint: '#b0a878', tintUp: '#b0a878' }); MATS[id].leafFront = Object.assign({}, MATS[id].leafFront, { roughness: 0.5, sheen: 0.2, translucency: 0.45 }, (o && o.front) || {}); };
  grass('tussock', 0.0032, 0.65, '#4f8a34'); grass('ryegrass', 0.0012, 0.09, '#3f7f2a', { front: { roughness: 0.32 } }); grass('bluegrass', 0.0014, 0.08, '#3d7a4a'); grass('fescue', 0.0005, 0.11, '#4a8238'); grass('bermuda', 0.0011, 0.045, '#5a8a4a');
  grass('meadowgrass', 0.004, 0.95, '#4a8a30'); grass('timothy', 0.0035, 1.0, '#5a8f3a'); grass('wildoat', 0.005, 1.1, '#6a9a40'); grass('bluefescue', 0.0006, 0.32, '#7f9aa0'); grass('fountaingrass', 0.003, 0.9, '#5a8a3a');
  grass('feathergrass', 0.0035, 1.6, '#4f8a38'); grass('pampas', 0.007, 2.8, '#5a8a50'); grass('miscanthus', 0.006, 2.0, '#4f8a40'); grass('beachgrass', 0.0016, 1.0, '#8a9a6a'); grass('reed', 0.012, 2.8, '#5a8f3c');
  grass('cattail', 0.008, 2.1, '#4f8a44', { limp: 0.1 }); grass('rush', 0.001, 0.75, '#3f7a3a'); grass('sedge', 0.004, 0.7, '#5f9a34'); grass('papyrus', 0.002, 2.3, '#4a8a3a');
  const ALIAS = { lady: 'ladypalm', palm: 'coconut', fanpalm: 'mexicanfan', weeping: 'willow', columnar: 'poplar', conifer: 'spruce', broadleaf: 'maple' };
  const resolve = (sp) => (SPECIES[sp] ? sp : ALIAS[sp] || sp);

  // ── the skeleton, thin ends tapered to the branchlets they carry ────────────────────────────────────────────────────────────────────────
  // the skeleton: a needle tree's own architecture (model/coniferform.js — trunk, whorls, limbs by the species' plan), else the annual
  // grower's (o.form: 'grower' = the grower's for a needle tree too)
  const CF = () => root.ConiferForm || require('./coniferform.js');
  const BF = () => root.BroadForm || require('./broadform.js');
  // ── wood with a SECTION of its own (a great leaf from its base out — model/frondform.js: nodes with `sw` half width, `st` half thickness,
  //    `wrap` 1 / the radius the section bends round, towards the leaf's upper side `fn`): the base is a sheath clasping the stem, the stalk
  //    wide and flat above, keeled below, the midrib narrow. An axis = a run of such nodes; the round tube builder leaves them alone.
  const SECK = (sw) => (sw >= 0.1 ? 12 : sw >= 0.03 ? 10 : sw >= 0.012 ? 8 : sw >= 0.002 ? 6 : 3);   // (a grass blade's midrib: three sides — flat above, its keel below)
  const secAxes = (N) => {
    const out = [];
    for (let i = 0; i < N.length; i++) {
      const n = N[i]; if (n.sw == null) continue; const p = N[n.parent]; if (p && p.sw != null && p.main === i) continue;
      const c = [i]; let k = n.main; while (k >= 0 && N[k].sw != null) { c.push(k); k = N[k].main; }
      if (c.length > 1) out.push(c);
    }
    return out;
  };
  const secK = (N, c) => { let w = 0; for (const i of c) w = Math.max(w, N[i].sw); return SECK(w); };
  const secTris = (N) => { let t = 0; for (const c of secAxes(N)) { const K = secK(N, c); t += 2 * K * (c.length - 1) + (N[c[c.length - 1]].cut ? K : 0); } return t; };
  const roundOnly = (N) => N.map((n) => (n.sw != null ? Object.assign({}, n, { main: -1, lat: [] }) : Object.assign({}, n, { main: n.main >= 0 && N[n.main].sw != null ? -1 : n.main, lat: n.lat.filter((c) => N[c].sw == null) })));
  function secTubes(X, bk, tile, youngR) {   // (youngR: a living leaf's base and stalk are young wood — its own colours, no bark photo; a cut old base is bark)
    for (const c of secAxes(X)) {
      const K = secK(X, c), cols = K + 1, base = bk.verts.length, m = c.length; let len = 0;
      for (let k = 0; k < m; k++) {
        const q = X[c[k]], a = X[c[Math.max(0, k - 1)]], b = X[c[Math.min(m - 1, k + 1)]], t = norm(b.x - a.x, b.y - a.y, b.z - a.z);
        let sd = crs(q.fn || perp(t), t); const sl = Math.hypot(sd.x, sd.y, sd.z); sd = sl > 1e-4 ? { x: sd.x / sl, y: sd.y / sl, z: sd.z / sl } : perp(t); const fn = crs(t, sd);
        const kk = k === m - 1 && !q.cut ? 0.35 : 1, sw = q.sw * kk, st = q.st * kk, wr = q.wrap > 0 ? Math.min(q.wrap, 2.9 / Math.max(sw, 1e-4)) : 0, ur = Math.max(1, Math.round(4 * sw / tile));
        if (k) len += Math.hypot(q.x - X[c[k - 1]].x, q.y - X[c[k - 1]].y, q.z - X[c[k - 1]].z);
        for (let j = 0; j < cols; j++) {
          const th = j / K * 2 * Math.PI, s = sw * Math.cos(th), sn = Math.sin(th), tt = st * (sn > 0 ? sn * 0.45 : sn * (1 + 0.5 * sn * sn));   // (flat above, a keel below)
          const lx = wr ? Math.sin(s * wr) / wr : s, ly = (wr ? (1 - Math.cos(s * wr)) / wr : 0) + tt;
          bk.verts.push({ x: (q.x + sd.x * lx + fn.x * ly) * 1000, y: (q.y + sd.y * lx + fn.y * ly) * 1000, z: (q.z + sd.z * lx + fn.z * ly) * 1000 });
          bk.info.r.push(q.boot ? Math.max(sw, st, youngR * 1.2) : Math.min(Math.max(sw, st), youngR * 0.9)); bk.info.born.push(q.born); bk.info.uv.push(j / K * ur, len / tile); bk.info.node.push(c[k]);
        }
        if (k) for (let j = 0; j < K; j++) { const a0 = base + (k - 1) * cols + j, a1 = a0 + 1, b0 = a0 + cols, b1 = a1 + cols; bk.faces.push([a0, a1, b1], [a0, b1, b0]); }
      }
      const e = X[c[m - 1]];
      if (e.cut) {   // (a cut end: closed flat)
        const ci = bk.verts.length, r0 = base + (m - 1) * cols; let x = 0, y = 0, z = 0; for (let j = 0; j < K; j++) { x += bk.verts[r0 + j].x; y += bk.verts[r0 + j].y; z += bk.verts[r0 + j].z; }
        bk.verts.push({ x: x / K, y: y / K, z: z / K }); bk.info.r.push(e.boot ? Math.max(e.sw, e.st, youngR * 1.2) : Math.min(Math.max(e.sw, e.st), youngR * 0.9)); bk.info.born.push(e.born); bk.info.uv.push(0.5, len / tile); bk.info.node.push(c[m - 1]);
        for (let j = 0; j < K; j++) bk.faces.push([ci, r0 + j, r0 + j + 1]);
      }
    }
  }

  // ── THE OWNER'S PALM PHOTOS (textures/palm/, index.json — owner 2026-12-07: "use correct leaf textures"; the app's light palms lay the
  //    same photos: render/palmlod.js). cells [x0, y0, x1, y1] in the image (y down): a leaflet photo = leaflets side by side, base at the
  //    bottom, fresh → dry-tipped left → right; a fan photo = one whole fan, its stalk at the bottom centre — `fan`: its segments as
  //    MEASURED in the photo (rays from the hastula hx, hy — × the image's width, y down: ang = each segment's way, degrees clockwise
  //    from straight up; tip = how far its end is; split = how far out they come free), so every modelled segment lies on ONE
  //    photographed segment, its split on the photo's split and its end on the photo's end. mean: the opaque part's linear colour — the renderer divides by it, so a vertex colour
  //    stays the leaf's TRUE colour and the photo gives its detail (render/treehires3d.js). tests/test_frondform.js checks this table
  //    against index.json.
  const PHOTOS = {
    'leaflet-pinnate': { file: 'leaflet-pinnate.png', mean: [0.1499, 0.2203, 0.0575], cells: [[0.0131, 0.0033, 0.1084, 0.9967], [0.1905, 0.0033, 0.2858, 0.9967], [0.3679, 0.0033, 0.461, 0.9967], [0.5475, 0.0078, 0.6384, 0.9945], [0.7248, 0.0033, 0.8158, 0.9967], [0.8956, 0.0033, 0.9865, 0.9945]] },
    'fan-blade': { file: 'fan-blade.png', mean: [0.1012, 0.1466, 0.0167], cells: [[0.0032, 0.0071, 0.9968, 0.9921]], fan: { hx: 0.497, hy: 0.585, split: 0.289,
      ang: [-162.3, -153.4, -144.6, -135.9, -126.8, -118.4, -110.6, -103.7, -96.0, -89.1, -82.2, -75.1, -68.8, -62.0, -55.5, -49.6, -42.8, -37.2, -31.3, -25.4, -19.7, -14.5, -7.4, -2.9, 0.7, 5.7, 10.7, 17.9, 23.2, 29.6, 34.1, 39.3, 45.8, 53.5, 58.8, 65.7, 72.1, 79.2, 86.3, 94.9, 101.1, 108.5, 116.9, 124.9, 134.5, 142.1, 150.6, 158.8],
      tip: [0.36, 0.395, 0.401, 0.415, 0.434, 0.44, 0.456, 0.463, 0.475, 0.483, 0.495, 0.508, 0.52, 0.526, 0.534, 0.546, 0.547, 0.561, 0.556, 0.566, 0.575, 0.572, 0.579, 0.57, 0.574, 0.576, 0.572, 0.571, 0.567, 0.555, 0.554, 0.545, 0.537, 0.535, 0.522, 0.525, 0.505, 0.504, 0.491, 0.478, 0.472, 0.453, 0.443, 0.433, 0.417, 0.409, 0.392, 0.326] } },
    'fan-costapalmate-silver': { file: 'fan-costapalmate-silver.png', mean: [0.3214, 0.3556, 0.354], cells: [[0.0032, 0.0168, 0.9968, 0.983]], fan: { hx: 0.503, hy: 0.607, split: 0.313,
      ang: [-148.6, -138.1, -127.7, -118.0, -107.8, -98.8, -89.8, -79.7, -72.2, -63.2, -55.2, -47.7, -39.9, -32.2, -24.8, -17.2, -10.2, -5.3, -1.9, -0.1, 4.3, 8.4, 13.5, 20.7, 28.3, 35.9, 43.7, 51.7, 59.7, 68.1, 76.9, 84.7, 93.3, 101.9, 110.6, 121.1, 131.0, 141.2, 151.1],
      tip: [0.397, 0.417, 0.433, 0.444, 0.457, 0.471, 0.486, 0.502, 0.513, 0.526, 0.539, 0.554, 0.563, 0.571, 0.576, 0.58, 0.584, 0.584, 0.578, 0.582, 0.587, 0.583, 0.575, 0.571, 0.564, 0.558, 0.549, 0.539, 0.527, 0.515, 0.502, 0.492, 0.48, 0.467, 0.449, 0.431, 0.419, 0.407, 0.393] } },
    'bark-rings-grey': { dir: 'bark-rings-grey', mean: [0.4414, 0.4316, 0.4291] },
    'bark-rings-brown': { dir: 'bark-rings-brown', mean: [0.2137, 0.1802, 0.1518] },
    'bark-diamond': { dir: 'bark-diamond', mean: [0.3076, 0.1626, 0.0837] },
    'bark-boots': { dir: 'bark-boots', mean: [0.3089, 0.2459, 0.1944] },
    'bark-fibre': { dir: 'bark-fibre', mean: [0.0603, 0.0426, 0.0335] },
    crownshaft: { dir: 'crownshaft', mean: [0.2529, 0.4233, 0.0924] },
  };
  // ── LEAF COLOUR BY VERTEX (owner 2026-12-07: "use colour variation on the leaves — vertex colours are useful"): a great leaf has a TONE
  //    of its own (by its random: fresh, sun-yellowed, olive), the youngest in the crown light, the oldest yellowing; along a leaflet /
  //    segment the base is darker and the tip dries — more towards a leaf's end and on its old leaves; a dry leaf is straw to tan, patchy.
  //    × the photo's own detail in the renderer. (The multipliers: render/palmlod.js — the light palms'.)
  const hsh = (v) => { const x = Math.sin(v * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mix3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const SUN = [1.14, 1.06, 0.68], OLIVE = [0.86, 0.95, 0.74], FRESH = [1.16, 1.12, 0.78], DRYL = lin('#9f8a52'), STRAW = lin('#c2a468');
  function frondTone(LC, ag, rn, dead, tk) {
    if (dead) { const k = 0.8 + 0.34 * rn, c = mix3(LC, STRAW, 0.45 * hsh(rn * 7.7)); return [c[0] * k, c[1] * k, c[2] * k]; }
    let m = [1, 1, 1];
    if (rn < 0.22) m = mix3(m, SUN, 0.5); else if (rn < 0.4) m = mix3(m, SUN, 0.25); else if (rn > 0.8) m = mix3(m, OLIVE, 0.6);
    m = mix3(m, FRESH, Math.max(0, 1 - ag * 6) * 0.7); m = mix3(m, SUN, Math.pow(ag, 3) * 0.6);
    if (tk != null) m = mix3([1, 1, 1], m, tk);
    const kb = 0.86 + 0.26 * hsh(rn * 3.71 + 0.5);   // (and its own brightness: no two leaves one green)
    m = [m[0] * kb, m[1] * kb, m[2] * kb];
    return [LC[0] * m[0], LC[1] * m[1], LC[2] * m[2]];
  }
  const TG = () => root.TreeGrown || require('./treegrown.js');
  const FF = () => root.FrondForm || require('./frondform.js');
  const KF = () => root.CaneForm || require('./caneform.js');
  // (a broadleaf is GROWN — model/treegrown.js: the annual grower at hero resolution; o.form 'crown' = drawn into its crown form,
  //  model/broadform.js; 'grower' = the light grower's own coarse skeleton)
  const skel = (S, seed, H, full, form, over) => (FF().covers(S.preset) ? FF().grow(S.preset, seed, H, over) : KF().covers(S.preset) ? KF().grow(S.preset, seed, H, over) : form === 'grower' ? TA().skeleton(S.preset, seed, H, full || 1) : S.kind === 'needle' && CF().covers(S.preset) ? CF().grow(S.preset, seed, H) : S.kind === 'broad' && form !== 'crown' && TG().covers(S.preset) ? TG().grow(S.preset, seed, H, over) : S.kind === 'broad' && BF().covers(S.preset) ? BF().grow(S.preset, seed, H) : TA().skeleton(S.preset, seed, H, full || 1));
  function skeleton(S, seed, H, full, form, over) {
    const T = skel(S, seed, H, full, form, over);
    const X = T.nodes.map((n) => ({ x: n.x, y: n.y, z: n.z, r: n.r, parent: n.parent, main: n.main, lat: n.lat.slice(), order: n.order, born: n.born, d: n.d, q: n.q, sk: 1, ls: n.ls, fn: n.fn, la: n.la, lb: n.lb, tint: n.tint, dead: n.dead, sw: n.sw, st: n.st, wrap: n.wrap, cut: n.cut, wt: n.wt, boot: n.boot, fan: n.fan, ag: n.ag, rn: n.rn, sa: n.sa, silk: n.silk }));   // (ls / fn / la / tint: a great leaf's axis — model/frondform.js)
    return { T, X };
  }

  // ── a branchlet's plan from its budget k: shoots, nodes, leaves (no random numbers — plan() counts it) ────────────────────────────────────
  function branchletPlan(S, k) {
    // (opposite: the laterals in pairs at the first ⌈nl/2⌉ axis nodes; alternate: one at each of the first nl) + the year's terminal shoot
    const nl = Math.max(1, Math.min(S.latMax, Math.round(k * S.latPerK))), per = S.phyllo === 'opposite' ? 2 : 1, attach = per === 2 ? Math.ceil(nl / 2) : nl;
    return { nl, per, attach, axisNodes: attach + 3, leaves: (nl + 1) * S.leafNodes * per };
  }

  // ── THE SHARED CUT (owner 2026-12-06: "keep both parametric tree solvers — the same trunk geometry up to a point, the last bit as twig and
  //    leaf impostors, the ultra high-res trees being geometry"). The grower's skeleton (model/plantgrow.js via TreeAnnual.skeleton, cached
  //    and shared) is ONE tree record. Wood at or above rCut (species `cut` × the grower's twig radius, default 2 — ~3–4.5 cm) is SHARED:
  //    the same nodes, positions and radii in every level and both solvers. Below it, each subtree is a CLUMP (~1 m, ~50–800 leaves /
  //    fascicles): level 0 draws it as real geometry (this file), the lower levels as twig-and-leaf impostors BAKED from it (H4).
  const cutR = (S, T, H) => (S.cut || T.p.cut || 2) * T.p.twig * H;   // (T.p.cut: a species form's own — its ends are finer than the grower's)
  //    clumps(built) and their impostor cards: model/treelevels.js (TreeLevels — split out 2026-12-06)
  const clumps = (b) => (root.TreeLevels || require('./treelevels.js')).clumps(b);

  // short shoots along the skeleton's young lit wood: per segment (its node's age 1 … spur.years, its light ≥ the grower's leaf minimum) one
  // cluster every spur.every metres — from the skeleton alone, so plan() counts them
  function spurList(T, S) {
    const out = []; if (!S.spur) return out;
    if (S.spur.ranks === 'fan') { for (const n of T.nodes) if (n.fan) out.push({ i: n.i, n: n.fan.segs }); return out; }   // (a fan leaf: its segments, from where its stalk ends)
    for (const n of T.nodes) {
      if (n.parent < 0 || (S.spur.ranks === 2 && !(n.ls > 0))) continue; const age = T.years - n.born; if (age < 1 || age > S.spur.years || n.q < T.p.leafMin) continue;   // (two ranks: only along a leaf's axis, where its blade is)
      const a = T.nodes[n.parent], c = Math.max(S.spur.min | 0, Math.round(Math.hypot(n.x - a.x, n.y - a.y, n.z - a.z) / S.spur.every)); if (c > 0) out.push({ i: n.i, n: c });
    }
    return out;
  }

  // ── build ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  function build(o) {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    const sp = resolve(o.species || 'maple'); if (!SPECIES[sp]) throw new Error('TreeHires: no level-0 rules for ' + sp);
    const S = fit(o, sp);
    const H = o.H || S.H, seed = o.seed || 1, { T, X } = skeleton(S, seed, H, o.full, o.form, o.grow), P = T.p, R = PG().rng(seed * 131 + 7), seg = P.seg * H;
    const tw = P.twig * H, rT = S.twigD / 2;
    // leaves / needles (flat arrays) and the petioles
    const Lp = [], Luv = [], Lc = [], Li = [], Sp = [], Si = [], Np = [], Ni = [];
    let leafArea = 0, nLeaves = 0, nFasc = 0;
    // the SEASON order (own random stream — the geometry's is untouched): turn = when a leaf colours (0 first … 1 last: the sunlit crown first),
    // fall = when it drops; per leaf, or per fascicle of a needle tree that sheds (larch)
    const R2 = PG().rng(seed * 977 + 3), Mturn = [], Mfall = [], Fturn = [], Ncol = S.kind === 'needle' ? [] : null, Fage = [], Ffin = [];
    // (a leaf's colour lives in its VERTEX colours — the species' front colour × its own variation, ≤ 1: the tracer packs them 8-bit; the leaf
    //  material is white and its back a ratio — render/treehires3d.js — so a season only rewrites the vertex colours)
    const Mm = MATS[sp], FC = lin(S.kind === 'broad' ? Mm.leafFront.color : Mm.needle.color);
    const order = (q) => { const t = Math.max(0, Math.min(1, 0.55 * (1 - q) + 0.45 * R2())); return [t, Math.max(0, Math.min(1, 0.65 * t + 0.35 * R2()))]; };
    const tpl = TEMPLATES[S.template], tplA = area2(tpl), tplHW = tpl.pts.reduce((m, q) => Math.max(m, Math.abs(q[1])), 1e-6), stand = o.stand || (S.stand || 1) * (T.leafStand || 1), blade = S.blade * Math.sqrt(stand);   // (stand: a modelled leaf stands for that many by area — §1; a grown crown past its budget: a little more, model/treegrown.js leafStand)
    const PH = S.photo && PHOTOS[S.photo] && !PHOTOS[S.photo].fan ? PHOTOS[S.photo] : null, PF = S.photo && PHOTOS[S.photo] && PHOTOS[S.photo].fan ? PHOTOS[S.photo] : null;
    const node = (p, r, parent, born, d, isMain) => {
      const n = { x: p.x, y: p.y, z: p.z, r, parent, main: -1, lat: [], order: 9, born, d, q: parent >= 0 ? X[parent].q : 1, sk: 0 }, i = X.length; X.push(n);
      if (parent >= 0) { if (isMain && X[parent].main < 0) X[parent].main = i; else X[parent].lat.push(i); }
      return i;
    };
    // one shoot: `n` nodes from node `from` along d (bent a little each step: up in the light, a random wander), lengths L — returns the node ids
    const shoot = (from, d, L, n, born, isMain, upK) => {
      const ids = []; let p = X[from], dir = d, prev = from;
      for (let i = 0; i < n; i++) {
        dir = norm(dir.x + (R() - 0.5) * 0.18, dir.y + (R() - 0.5) * 0.18, dir.z + (R() - 0.5) * 0.12 + upK);
        p = add(p, dir, L / n); prev = node(p, rT, prev, born, dir, i ? true : isMain); ids.push(prev);
      }
      return ids;
    };
    // a leaf's light from the grower's shade grid (the pyramid of shade under every metamer): exp(−0.55 · shade) — smooth from the crown's
    // skin (1) to its inside (~0.2), where the grower's own clamped light (1 − K·(shade − A)) reads 1 almost everywhere a leaf hangs; and the way
    // to the most light (26 cells round it, weighted light⁴ — the grower's perception). Without the grid (an old cached skeleton): full light, up
    const Sh = T.debug && T.debug.shade, look = Sh ? Sh.cell * (P.look || 2) : 0;
    const lightAt = (x, y, z) => (Sh ? Math.exp(-0.55 * Math.max(0, Sh.at(x, y, z))) : 1);
    const lightDir = (p) => {
      if (!Sh) return UP; let ax = 0, ay = 0, az = 0;
      for (const u of PG().D26) { const l = lightAt(p.x + u.x * look, p.y + u.y * look, p.z + u.z * look), w = l * l * l * l; ax += u.x * w; ay += u.y * w; az += u.z * w; }
      return ax * ax + ay * ay + az * az > 1e-12 ? norm(ax, ay, az) : UP;
    };
    // per leaf (for the tests and the wind of H3): the petiole's foot + its way, the shoot's tangent there, the blade's normal, light, size, the
    // phyllotaxy node it belongs to (two leaves share one on an opposite species)
    const Mp = [], Md = [], Mt = [], Mn = [], Mq = [], Ms = [], Mk = [], Mw = [], Fw = [], BLOOM = S.bloom && o.bloom !== 0 ? [] : null; let pnode = 0, onNode = 0;   // (BLOOM: the shoot ends — where a flowering tree's panicles stand)   // (Mw / Fw: the wood node a leaf / fascicle hangs from — the wind's pivots)
    // one leaf: from `base` on the shoot (tangent t) out along `radial` — the petiole leaves the shoot petAng off its tangent; the blade is laid by
    // the LIGHT there (sun leaves smaller and steeper — the blade's normal tilted out of plumb by incl towards the brightest way, shade leaves big
    // and flat), its midrib the petiole's way in that plane, folded, curled, drooping by its weight
    const leaf = (base, t, radial, petL, F) => {   // (F { n, la, k, tint }: a great leaf's blade part — its plane the leaf's own, not the light's)
      const cm = S.calm == null ? 1 : S.calm, pa = (S.petAng + (R() - 0.5) * 14 * cm) * D, pd = norm(t.x * Math.cos(pa) + radial.x * Math.sin(pa), t.y * Math.cos(pa) + radial.y * Math.sin(pa), t.z * Math.cos(pa) + radial.z * Math.sin(pa));
      const p1 = add(base, pd, petL * (0.8 + 0.4 * R()));
      const q = lightAt(p1.x, p1.y, p1.z), ld = lightDir(p1), jit = S.jit == null ? 0.3 : S.jit, size = blade * (S.size[0] + (S.size[1] - S.size[0]) * q) * (1 - jit / 2 + jit * R()) * (F ? F.k : 1), LC = (F && F.tint) || FC;
      // the blade's normal: plumb, tilted by incl towards the brightest way's level part (the crown's outside), a little scatter
      let hz = norm(ld.x, ld.y, 0); if (Math.hypot(ld.x, ld.y) < 0.15) hz = norm(pd.x + 1e-4, pd.y, 0);
      const inc = (S.incl[0] + (S.incl[1] - S.incl[0]) * q + (R() - 0.5) * 24) * D;
      let nb = norm(hz.x * Math.sin(inc) + (R() - 0.5) * 0.25, hz.y * Math.sin(inc) + (R() - 0.5) * 0.25, Math.cos(inc));
      if (F && F.n) { const a2 = ((F.la || 0) + (R() - 0.5) * 14 * cm) * D, c2 = Math.cos(a2), s3 = Math.sin(a2); nb = norm(F.n.x * c2 + radial.x * s3, F.n.y * c2 + radial.y * s3, F.n.z * c2 + radial.z * s3); }   // (the half hangs: its normal turns outward)
      let fx = add(pd, nb, -dot(pd, nb)); fx = Math.hypot(fx.x, fx.y, fx.z) > 0.05 ? norm(fx.x, fx.y, fx.z) : perp(nb);
      if (F && F.g) {   // (a dry leaf's parts hang by their weight, beside the midrib)
        fx = norm(fx.x * (1 - F.g) + (R() - 0.5) * 0.3, fx.y * (1 - F.g) + (R() - 0.5) * 0.3, fx.z * (1 - F.g) - F.g); const n2 = add(radial, fx, -dot(radial, fx)); nb = Math.hypot(n2.x, n2.y, n2.z) > 0.05 ? norm(n2.x, n2.y, n2.z) : perp(fx);
      }
      const vb = cm === 1 ? 0.82 + 0.3 * R() : 0.97 + (R() - 0.5) * 0.3 * cm, vy = 1 + (R() - 0.5) * 0.18;   // (no two leaves one colour: brightness and a little yellow / blue each)
      // (a great leaf's part: the leaf's own tone, and how far this part's tip has dried — its own share of the photo by that)
      const TN = F && F.ag != null, h1 = TN ? hsh(nLeaves * 0.737 + F.rn * 91) : 0, h2 = TN ? hsh(nLeaves * 1.931 + 3.3) : 0, C0 = TN ? frondTone(LC, F.ag, F.rn, F.dead, S.toneK) : LC;
      const dry = !TN || F.dead ? 0 : S.even ? Math.min(0.7, F.ag * F.ag * 0.5 * h1 + (h2 > 0.94 ? 0.45 : 0)) : Math.min(0.8, sstep(0.6, 1, F.sa || 0) * (0.2 + 0.5 * h1) + 0.16 * h2 * h2 + F.ag * F.ag * 0.35 * h1);
      const cell = PH ? PH.cells[Math.min(PH.cells.length - 1, Math.floor(Math.max(0, Math.min(0.999, F && F.dead ? 0.7 + 0.3 * h2 : dry * 1.5 + h2 * 0.3)) * (S.photoCells || PH.cells.length)))] : null;
      // one blade from o along f (its normal n), reach sz, bent: midrib fold, curl, droop by weight, a twist
      const bladeAt = (o, f, n, sz, sy, sl) => {
        sy = sy || sz; sl = (sl || 0) / tplHW; const s2 = crs(n, f), fold = (0.1 + 0.12 * R()) * cm, curl = 0.06 + 0.1 * R() * cm, droop = (0.08 + 0.12 * R() * cm * (1.2 - q)) * (S.limp || 1), tw2 = (R() - 0.5) * 0.25 * cm, b0 = Lp.length / 3;
        for (const [x, y] of tpl.pts) {
          const lz = fold * Math.abs(y) - curl * x * x - droop * x * x + tw2 * x * y, uv = cell ? [(cell[0] + cell[2]) / 2 + y / tplHW * (cell[2] - cell[0]) * 0.49, 1 - (cell[3] - x * (cell[3] - cell[1]))] : tpl.uv(x, y);
          // (within the blade: the base darker, the tip lighter — a great leaf's part more so, and its tip dry)
          const kx = vb * (TN ? (S.even ? 0.9 + 0.1 * x : 0.76 + 0.24 * Math.min(1, x * 1.6)) : 0.95 + 0.09 * x), dv = dry * sstep(0.45, 1, x);
          const w = add(add(add(o, f, x * (1 + sl * y) * sz), s2, y * sy), n, lz * sz);   // (sl: the reach changes across the part — a banana strip's slanted end)
          Lp.push(w.x, w.y, w.z); Luv.push(uv[0], uv[1]); Lc.push(Math.min(1, kx * vy * C0[0] * (1 - dv) + DRYL[0] * dv), Math.min(1, kx * C0[1] * (1 - dv) + DRYL[1] * dv), Math.min(1, kx / vy * C0[2] * (1 - dv) + DRYL[2] * dv));
        }
        for (const [a, b, c] of tpl.tris) Li.push(b0 + a, b0 + b, b0 + c);
        leafArea += tplA * sz * sy;
      };
      let tipEnd = null;
      if (!S.leaflets) bladeAt(p1, fx, nb, size, S.even ? (F && F.w ? F.w / (2 * tplHW) : blade) : 0, S.even && F ? F.sl : 0);
      else {
        // a compound leaf (ash): the rachis on from the petiole in the blade's plane, `leaflets` (odd) — opposite pairs out at ±55° to it, sagging,
        // and one at its end; `size` = the rachis, each leaflet leafletK × it
        const np = (S.leaflets - 1) / 2, ls = size * S.leafletK, sxx = crs(nb, fx); tipEnd = add(p1, fx, size);
        for (let k = 0; k < np; k++) {
          const at = add(p1, fx, size * (k + 0.8) / (np + 0.6));
          for (const sg of [1, -1]) { const a = (S.leafletAng || 55) * D, f2 = norm(fx.x * Math.cos(a) + sxx.x * sg * Math.sin(a), fx.y * Math.cos(a) + sxx.y * sg * Math.sin(a), fx.z * Math.cos(a) + sxx.z * sg * Math.sin(a) - 0.12); bladeAt(at, f2, nb, ls * (0.85 + 0.25 * k / np)); }
        }
        bladeAt(tipEnd, fx, nb, ls * 1.05);
      }
      nLeaves++;
      Mp.push(base.x, base.y, base.z); Md.push(pd.x, pd.y, pd.z); Mt.push(t.x, t.y, t.z); Mn.push(nb.x, nb.y, nb.z); Mq.push(q); Ms.push(size); Mk.push(pnode); Mw.push(onNode); { const [a, b] = order(q); Mturn.push(a); Mfall.push(b); }
      // the petiole: two crossed thin ribbons (round from every side), 4 tris — a short one (beech, oak: < 1 cm) one ribbon across the blade's normal
      const s0 = Sp.length / 3, u = perp(pd), v = crs(pd, u), hw = S.petioleD / 2, rib = S.ribbons === 1 ? [norm(...(() => { const c = crs(pd, nb); return [c.x, c.y, c.z + 1e-6]; })())] : [u, v];
      for (const e of rib) { for (const [p, k] of [[base, 1], [p1, 0.7]]) for (const sg of [-1, 1]) { const w = add(p, e, sg * hw * k); Sp.push(w.x, w.y, w.z); } }
      for (let r = 0; r < rib.length; r++) { const b = s0 + 4 * r; Si.push(b, b + 1, b + 3, b, b + 3, b + 2); }
      if (tipEnd) {   // (the rachis: one ribbon flat in the leaf's plane, 2 tris)
        const b = Sp.length / 3, e = crs(nb, fx);
        for (const [p, k] of [[p1, 0.7], [tipEnd, 0.35]]) for (const sg of [-1, 1]) { const w = add(p, e, sg * hw * k); Sp.push(w.x, w.y, w.z); }
        Si.push(b, b + 1, b + 3, b, b + 3, b + 2);
      }
    };
    // a FAN leaf's segment c of N (node b: where the stalk ends — model/frondform.js `fan`). The segments radiate from the hastula over the
    // leaf's span in its own plane, the outer ones standing up (fold); a costapalmate leaf's leave along the costa, the middle ones from its
    // end. Each is folded along its middle (the fold a valley, the edges it shares with its neighbours ridges — a fan palm's pleats), joined
    // to its neighbours up to the split and free beyond it: narrowing to a point, its end hanging by its weight. It lies on ONE segment of
    // the species' photo (PHOTOS[…].fan), the split at the photo's split. Colours by vertex: the leaf's tone, a yellow hastula, dry ends.
    // One 'leaf' of the tree's leaf buffers (the template's points and triangles; its rib under the fold = the stalk ribbon).
    // `end` (0.07): the share of its width left at the free end — a lady palm's fingers end blunt; `ribs`: such a broad finger shows that
    // many pleats — it lies ACROSS that many segments of the photo, inside the part where they are joined (no cut-out: its own outline).
    const fanSeg = (b, c, N) => {
      const FN = b.fan, half = FN.span * D / 2, dth = 2 * half / N, th = -half + dth * (c + 0.5), k = Math.abs(th) / half, h1 = hsh(nLeaves * 0.731 + FN.rn * 17), h2 = hsh(nLeaves * 1.37 + 5.1), age = FN.t;
      let o = { x: b.x, y: b.y, z: b.z }, tg = FN.f, base = 0;
      if (FN.costa > 0 && FN.cs.length) {
        base = FN.costa * Math.pow(1 - k, 0.8); let left = base, pr = b;
        for (let i = 0; i < FN.cs.length; i++) {
          const q = X[FN.cs[i]], sl = Math.hypot(q.x - pr.x, q.y - pr.y, q.z - pr.z) || 1e-6;
          if (left <= sl || i === FN.cs.length - 1) { const u = Math.min(1, left / sl); o = { x: pr.x + (q.x - pr.x) * u, y: pr.y + (q.y - pr.y) * u, z: pr.z + (q.z - pr.z) * u }; tg = norm(FN.f.x + q.d.x - b.d.x, FN.f.y + q.d.y - b.d.y, FN.f.z + q.d.z - b.d.z); break; }
          left -= sl; pr = q;
        }
      }
      const u0 = add(FN.u, tg, -dot(FN.u, tg)), u = norm(u0.x, u0.y, u0.z), s = crs(u, tg), lift = FN.fold * D * k, cl = Math.cos(lift), sl2 = Math.sin(lift), ct = Math.cos(th), st = Math.sin(th);
      const d0 = { x: tg.x * ct + s.x * st, y: tg.y * ct + s.y * st, z: tg.z * ct + s.z * st }, d = norm(d0.x * cl + u.x * sl2, d0.y * cl + u.y * sl2, d0.z * cl + u.z * sl2), nsg = norm(u.x * cl - d0.x * sl2, u.y * cl - d0.y * sl2, u.z * cl - d0.z * sl2), side = crs(nsg, d);
      const L = Math.max(FN.R * 0.3, FN.R * (0.78 + 0.22 * Math.cos(th)) * (0.95 + 0.1 * h1) - base * 0.85), ts = Math.max(0.1, 1 - FN.split * (0.9 + 0.2 * h2)), r0 = FN.r0 || 0.01, droop = Math.min(1.9, FN.tip * 2.2 * (0.7 + 0.6 * h2)), sag = (FN.dead ? 0.08 : 0.02 + 0.05 * age) * (0.4 + 0.6 * k);
      const LC = FN.tint || FC, C0 = frondTone(LC, age, FN.rn, FN.dead, S.toneK), vb = 0.93 + 0.14 * h1, dryT = FN.dead ? 0.35 * h2 : Math.min(0.85, (0.1 + 0.55 * age * age) * (0.4 + 0.6 * h2) + 0.25 * k * age);
      const EK = FN.end == null ? 0.07 : FN.end;
      const dw0 = { x: d.x * d.z, y: d.y * d.z, z: d.z * d.z - 1 }, dwl = Math.hypot(dw0.x, dw0.y, dw0.z), dnw = dwl > 0.08 ? { x: dw0.x / dwl, y: dw0.y / dwl, z: dw0.z / dwl } : { x: -nsg.x, y: -nsg.y, z: -nsg.z };   // (down, square to the segment)
      const at = (x, ys, dn) => {   // (a point of the segment: x along it, ys −1 · 0 · 1 across, dn metres below its surface)
        const r = L * x, free = x > ts ? (x - ts) / (1 - ts) : 0, w = 0.5 * dth * (r + base * 0.6 + r0) * 1.02 * (1 - (1 - EK) * free), a2 = droop * free / 2, ca = Math.cos(a2), sa = Math.sin(a2);
        // (the free end turns down by its weight — the chord of its arc, its length kept)
        let q = add(add(o, d, L * Math.min(x, ts)), { x: d.x * ca + dnw.x * sa, y: d.y * ca + dnw.y * sa, z: d.z * ca + dnw.z * sa }, L * Math.max(0, x - ts) * (a2 > 1e-4 ? sa / a2 : 1));   // (an arc of one curvature: its chord = the arc × sin(a) / a)
        q = add(q, side, ys * w); q = add(q, nsg, (ys ? 0 : -FN.pleat * w * (1 - 0.6 * free)) - dn); q.z -= sag * L * x * x;
        return { q, free, w };
      };
      const RB = FN.ribs || 0, jc = RB && PF && PF.fan ? Math.max(RB, Math.min(PF.fan.ang.length - 1 - RB, Math.round(PF.fan.ang.length / 2 + (c + 0.5 - N / 2) * RB))) : 0;
      const b0 = Lp.length / 3, P = PF && PF.fan, pn = P ? P.ang.length : 0, jp = P ? (N <= pn ? c + Math.floor((pn - N) / 2) : Math.round(c * (pn - 1) / (N - 1))) : 0;
      const pT = P ? P.tip[jp] : 0, pS = P ? Math.min(P.split, pT * 0.75) : 0, pW = P ? (P.ang[Math.min(pn - 1, jp + 1)] - P.ang[Math.max(0, jp - 1)]) / (Math.min(pn - 1, jp + 1) - Math.max(0, jp - 1)) : 0;
      for (const [x, y] of tpl.pts) {
        const ys = y > 0 ? 1 : y < 0 ? -1 : 0, { q, free } = at(x, ys, 0);
        if (P && RB) {
          const rp = (0.2 + 0.68 * x) * P.split, ph = (P.ang[jc] + ys * 0.5 * RB * (P.ang[pn - 1] - P.ang[0]) / (pn - 1) * (1 - 0.5 * (1 - EK) * free)) * D;
          Luv.push(P.hx + rp * Math.sin(ph), 1 - (P.hy - rp * Math.cos(ph)));
        } else if (P) {
          const rp = x <= ts ? x / ts * pS : pS + free * (pT * 0.985 - pS), ph = (P.ang[jp] + ys * 0.46 * pW * (1 - 0.93 * free)) * D;
          Luv.push(P.hx + rp * Math.sin(ph), 1 - (P.hy - rp * Math.cos(ph)));
        } else Luv.push(0.02 + x * 0.96, 0.5 + ys * 0.45);
        Lp.push(q.x, q.y, q.z);
        const kx = vb * (0.8 + 0.2 * Math.min(1, x * 2.5)) * (ys ? 1 : 0.94), hy = FN.dead ? 0 : Math.max(0, 1 - x * 6) * 0.35, dv = dryT * sstep(0.5, 1, x), cc = mix3(C0, [C0[0] * SUN[0], C0[1] * SUN[1], C0[2] * SUN[2]], hy);
        Lc.push(Math.min(1, kx * cc[0] * (1 - dv) + DRYL[0] * dv), Math.min(1, kx * cc[1] * (1 - dv) + DRYL[1] * dv), Math.min(1, kx * cc[2] * (1 - dv) + DRYL[2] * dv));
      }
      for (const [a, b2, c2] of tpl.tris) Li.push(b0 + a, b0 + b2, b0 + c2);
      leafArea += L * 0.5 * dth * (L * ts + base * 0.6 + r0) * (0.5 * ts + 0.55 * (1 - ts)) * 2;
      nLeaves++;
      Mp.push(o.x, o.y, o.z); Md.push(d.x, d.y, d.z); Mt.push(tg.x, tg.y, tg.z); Mn.push(nsg.x, nsg.y, nsg.z); Mq.push(1); Ms.push(L); Mk.push(pnode); Mw.push(onNode); { const [a, b2] = order(1); Mturn.push(a); Mfall.push(b2); }
      // (its rib, under the fold: one ribbon — the leaf buffers' stalk part)
      const s0 = Sp.length / 3, hw = S.petioleD / 2;
      for (const [x, kw] of [[0.04, 1], [0.62, 0.5]]) { const { q } = at(x, 0, 0.0015); for (const sg of [-1, 1]) { const w = add(q, side, sg * hw * kw); Sp.push(w.x, w.y, w.z); } }
      Si.push(s0, s0 + 1, s0 + 3, s0, s0 + 3, s0 + 2);
    };
    // PHYLLOTAXY — the way round the shoot of node j: opposite = a pair (φ, φ + π), each pair turned 90° (decussate); spiral = one, the golden
    // angle on; disti = one, left / right in the level plane (beech, elm: flat sprays). The laterals grow from the same axils, so one rule for both
    const ways = (j, t, phi0) => {
      if (S.phyllo === 'disti') { let h = norm(-t.y, t.x, 0); if (Math.hypot(t.x, t.y) < 0.2) h = perp(t); const sg = j % 2 ? -1 : 1; return [{ x: h.x * sg, y: h.y * sg, z: h.z * sg }]; }
      const u = perp(t), w = crs(t, u), at = (a) => ({ x: u.x * Math.cos(a) + w.x * Math.sin(a), y: u.y * Math.cos(a) + w.y * Math.sin(a), z: u.z * Math.cos(a) + w.z * Math.sin(a) });
      if (S.phyllo === 'opposite') { const a = phi0 + j * Math.PI / 2; return [at(a), at(a + Math.PI)]; }
      return [at(phi0 + j * GOLD)];
    };
    // a point + tangent at arc length s along the polyline from node `from` through `ids`
    const along = (from, ids) => {
      const nid = [from, ...ids], pts = nid.map((i) => X[i]), cum = [0]; let L = 0;
      for (let i = 1; i < pts.length; i++) { L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z); cum.push(L); }
      return { L, at(s) {
        let k = 1; while (k < cum.length - 1 && cum[k] < s) k++;
        const a = pts[k - 1], b = pts[k], f = Math.max(0, Math.min(1, (s - cum[k - 1]) / Math.max(1e-9, cum[k] - cum[k - 1])));
        return { p: { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }, t: norm(b.x - a.x, b.y - a.y, b.z - a.z), n: nid[k] };
      } };
    };
    // a young shoot's leaves: leafNodes nodes along it (crowd < 1: closer towards the tip — an oak's leaves bunch at its shoot ends), the first
    // a little way out from the shoot's foot, the last just short of the bud
    const leafShoot = (from, ids) => {
      const A = along(from, ids), phi0 = R() * 6.283;
      for (let j = 0; j < S.leafNodes; j++) {
        const u = (j + 0.6) / (S.leafNodes + 0.2), { p, t, n } = A.at(A.L * Math.pow(u, S.crowd)); onNode = n;
        for (const rd of ways(j, t, phi0)) leaf(add(p, rd, rT * 0.8), t, rd, S.petiole);
        pnode++;
      }
      if (BLOOM) BLOOM.push(A.at(A.L));
    };
    // one fascicle of a needle tree (model/conifershoots.js emit): `per` flat needles { p, d, e, len, hw } — from p along d, the width along e.
    // Its colour: the species' × its age and light (this year's flush light, old needles dark; a fin = the brush's shaded inside), ≤ 1
    const fasc = (q, wood, age, light, fin) => {
      const c = CS().tint(sp, age, light, fin), c0 = Math.min(1, FC[0] * c[0]), c1 = Math.min(1, FC[1] * c[1]), c2 = Math.min(1, FC[2] * c[2]);
      for (const n of q) {
        const b0 = Np.length / 3;
        for (const [x, y] of n.pts || tpl.pts) { Np.push(n.p.x + n.d.x * x * n.len + n.e.x * y * n.hw, n.p.y + n.d.y * x * n.len + n.e.y * y * n.hw, n.p.z + n.d.z * x * n.len + n.e.z * y * n.hw); Ncol.push(c0, c1, c2); }
        for (const [i, k, m] of tpl.tris) Ni.push(b0 + i, b0 + k, b0 + m);
        leafArea += n.len * n.hw * (n.pts ? 1.2 : 1);                               // (a flat needle's one-sided area: a kite; a fin: its strip)
      }
      Fw.push(wood); Fage.push(age); Ffin.push(fin);
      if (S.deciduous) { const [a, b] = order(Sh ? lightAt(q[0].p.x, q[0].p.y, q[0].p.z) : 1); Fturn.push(a, b); }
      nFasc++; nLeaves += S.per;
    };
    // THE NEEDLE TREES: a spray of the species' own shoot system at every leaf spot (model/conifershoots.js sites) — the whole tree in the
    // distance step (fins + 1 fascicle in `stand`, held to the budget by fit()), every needle at true size within o.hero { x, y, z, r }
    let sprays = null;
    if (S.kind === 'needle') {
      const hz = heroOf(o); sprays = S.sites;
      for (const st of sprays) {
        const side = st.proto.kind;
        CS().emit(st, { stand: S.stand, fins: S.fins, hero: !!(hz && hz(st)), from: st.node, year: T.years, rT, seed }, { fasc, node: (p, par, born, d, r) => node(p, Math.max(rT, r), par, born, d, !(X[par].sk && side)) });
      }
    }

    if (S.kind === 'broad') for (const spot of T.spots) {
      const i0 = spot.n.i, n0 = X[i0], k = spot.k, B = branchletPlan(S, k), yr = T.years;
      const out = norm(n0.x, n0.y, 0.0001);
      let d0 = norm(n0.d.x + out.x * 0.25, n0.d.y + out.y * 0.25, n0.d.z + 0.1);
      // the axis: last year's wood carrying this year's laterals from its axils (the species' phyllotaxy), then this year's terminal shoot;
      // every young shoot leafed along its length. (A fan ~2 metamers long: neighbouring branchlets overlap into one canopy, not balls.)
      const La = seg * (S.axisL + 0.12 * B.attach / B.per) * (0.85 + 0.3 * R()), ax = shoot(i0, d0, La, B.attach + 3, yr - 1, true, 0.03);
      const phi0 = R() * 6.283; let made = 0;
      for (let j = 0; j < B.attach; j++) {
        const at = ax[j], t = X[at].d;
        for (const rd of ways(j, t, phi0)) {
          if (made >= B.nl) break; made++;
          const ca = Math.cos(S.ang * D), sa = Math.sin(S.ang * D), sd = norm(t.x * ca + rd.x * sa, t.y * ca + rd.y * sa, t.z * ca + rd.z * sa + 0.15);
          leafShoot(at, shoot(at, sd, seg * S.latL * (0.7 + 0.5 * R()), 3, yr, false, 0.05));
        }
      }
      leafShoot(ax[B.attach - 1], ax.slice(B.attach));
    }
    // the pipe model up the branchlets (children after parents: one pass backwards), then the skeleton's thin ends tapered onto them
    const kids = (n) => [n.main, ...n.lat].filter((c) => c >= 0), e = P.pipe || 2, pipe = (n) => { let s = 0; for (const c of kids(n)) s += Math.pow(X[c].r, e); return Math.pow(s, 1 / e); };   // (the grower's own exponent)
    for (let i = X.length - 1; i >= 0; i--) { const n = X[i]; if (!n.sk) n.r = Math.max(n.r, pipe(n) * 1.02); }
    // (the skeleton: every node keeps the grower's radius less the gap between its thinnest twig and the branchlets it now carries, never thinner
    //  than its children's pipe nor thicker than the grower's — the trunk keeps its girth, the ends taper continuously into the branchlets)
    let rb = 0, nb = 0; for (const spot of T.spots) for (const c of kids(X[spot.n.i])) if (!X[c].sk) { rb += X[c].r; nb++; }
    const gap = Math.max(0, tw - (nb ? rb / nb : tw));
    // THE CUT (owner 2026-12-06: both solvers share one trunk): wood at or above rCut keeps the grower's radius EXACTLY — the same skeleton
    // data the app's annual trees draw (model/treeannual.js) — the taper fades in over the last quarter below it (never thicker than grown)
    const rCut = cutR(S, T, H);
    for (let i = T.nodes.length - 1; i >= 0; i--) { const n = X[i]; if (n.r >= rCut) continue; const f = Math.max(0, Math.min(1, (rCut - n.r) / (0.25 * rCut))); n.r = Math.min(n.r, Math.max(pipe(n), n.r - gap * f, rT)); }

    // the short shoots (spurs) along the skeleton's young lit wood: a cluster of leaves from the bark every spur.every metres, round the limb in
    // the golden angle (now the radii are final: the petioles start on the wood's surface)
    let spurCount = 0;
    if (S.kind === 'broad') for (const sp2 of spurList(T, S)) {
      const b = X[sp2.i], a = X[b.parent], t = norm(b.x - a.x, b.y - a.y, b.z - a.z), u = perp(t), w = crs(t, u); let phi = R() * 6.283;
      for (let c = 0; c < sp2.n; c++) {
        if (S.spur.ranks === 'fan') { onNode = sp2.i; fanSeg(b, c, sp2.n); spurCount++; pnode++; continue; }
        onNode = sp2.i; const jf = R(), f = (c + (S.even ? 0.5 : 0.3 + 0.4 * jf)) / sp2.n, p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f }, r = b.sw != null && a.sw != null ? a.sw + (b.sw - a.sw) * f : a.r + (b.r - a.r) * f;
        phi += GOLD;
        if (S.spur.ranks === 2) {   // (a great leaf: one part each side of the axis, in the leaf's own plane)
          const sd = norm(...(() => { const c2 = crs(t, b.fn); return [c2.x, c2.y, c2.z]; })()), k2 = a.ls > 0 ? a.ls + (b.ls - a.ls) * f : b.ls, wd = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) / sp2.n, sl = a.ls > 0 ? Math.max(-0.7, Math.min(0.7, (b.ls - a.ls) / sp2.n / 2 / Math.max(0.05, k2))) : 0;
          for (const sg of [1, -1]) { const rd = { x: sd.x * sg, y: sd.y * sg, z: sd.z * sg }; leaf(add(p, rd, r * 0.85), t, rd, S.petiole, { n: b.fn, la: (sg > 0 || b.lb == null ? b.la : b.lb) + (S.planes && !b.dead && b.la > -60 ? S.planes[(sp2.i + c) % S.planes.length] : 0), k: k2, tint: b.tint, g: b.dead ? 0.8 : 0, w: wd * 1.05, sl: sl * sg, ag: b.ag, rn: b.rn, sa: b.sa, dead: b.dead }); spurCount++; }
          pnode++; continue;
        }
        for (let k = 0; k < S.spur.leaves; k++) {
          const ph = phi + (k - (S.spur.leaves - 1) / 2) * 0.9, rd = { x: u.x * Math.cos(ph) + w.x * Math.sin(ph), y: u.y * Math.cos(ph) + w.y * Math.sin(ph), z: u.z * Math.cos(ph) + w.z * Math.sin(ph) };
          leaf(add(p, rd, r * 0.95), t, rd, S.petiole * 1.2); spurCount++;
        }
        pnode++;
      }
    }
    // NO LEAF INSIDE THE WOOD: the shared limbs keep the grower's full girth (the cut), and a neighbouring branchlet's leaf can land in one —
    // such a leaf (blade + petiole, or a needle) moves out along the limb's radius to just outside its bark. Counts stay what plan() says.
    {
      const cell = 0.3, G = new Map(), K = (x, y, z) => Math.floor(x / cell) + ',' + Math.floor(y / cell) + ',' + Math.floor(z / cell);
      for (let i = 0; i < T.nodes.length; i++) {
        const n = X[i]; if (n.parent < 0 || n.r < 0.004) continue; const a = X[n.parent], r = Math.max(n.r, a.r);
        for (let x = Math.floor((Math.min(a.x, n.x) - r) / cell); x <= Math.floor((Math.max(a.x, n.x) + r) / cell); x++) for (let y = Math.floor((Math.min(a.y, n.y) - r) / cell); y <= Math.floor((Math.max(a.y, n.y) + r) / cell); y++)
          for (let z = Math.floor((Math.min(a.z, n.z) - r) / cell); z <= Math.floor((Math.max(a.z, n.z) + r) / cell); z++) { const k = x + ',' + y + ',' + z; if (!G.has(k)) G.set(k, []); G.get(k).push(i); }
      }
      // the push that takes point (x, y, z) out of the wood, or null
      const out = (x, y, z) => {
        for (const i of G.get(K(x, y, z)) || []) {
          const b = X[i], a = X[b.parent], dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L2 = dx * dx + dy * dy + dz * dz || 1e-12;
          const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy + (z - a.z) * dz) / L2)), r = a.r + (b.r - a.r) * t;
          const ox = x - a.x - dx * t, oy = y - a.y - dy * t, oz = z - a.z - dz * t, d = Math.hypot(ox, oy, oz);
          if (d < r) { const u = d > 1e-6 ? { x: ox / d, y: oy / d, z: oz / d } : perp(norm(dx, dy, dz)), m = r * 1.08 - d; return { x: u.x * m, y: u.y * m, z: u.z * m }; }
        }
        return null;
      };
      const shift = (A, v0, nv, p) => { for (let v = v0; v < v0 + nv; v++) { A[v * 3] += p.x; A[v * 3 + 1] += p.y; A[v * 3 + 2] += p.z; } };
      const cen = (A, v0, nv) => { let x = 0, y = 0, z = 0; for (let v = v0; v < v0 + nv; v++) { x += A[v * 3]; y += A[v * 3 + 1]; z += A[v * 3 + 2]; } return [x / nv, y / nv, z / nv]; };
      const nL = Mw.length, lnv0 = nL ? Lp.length / 3 / nL : 0, snv0 = nL ? Sp.length / 3 / nL : 0;
      for (let i = 0; i < nL; i++) { const p = out(...cen(Lp, i * lnv0, lnv0)); if (!p) continue; shift(Lp, i * lnv0, lnv0, p); shift(Sp, i * snv0, snv0, p); Mp[i * 3] += p.x; Mp[i * 3 + 1] += p.y; Mp[i * 3 + 2] += p.z; }
      for (let v = 0; v < Np.length / 3; v += tpl.pts.length) { const p = out(...cen(Np, v, tpl.pts.length)); if (p) shift(Np, v, tpl.pts.length, p); }
    }
    // the bark + twigs through the annual tree's own tube builder: every axis, sides by radius, per-vertex radius / age / uv
    const M = MATS[sp], stalk = M.stalk, hasSec = X.some((n) => n.sw != null), bk = TA().bark({ nodes: hasSec ? roundOnly(X) : X, p: P, H }, { sides: [16, 10, 7, 5, 3], rs: [0.12, 0.04, 0.012, 0.004], minR: 0, smooth: 1, info: { tile: M.bark.tile } });
    if (hasSec) secTubes(X, bk, M.bark.tile || 0.5, S.youngD / 2);   // (a great leaf's base, stalk and midrib: their own section)
    const nv = bk.verts.length, bpos = new Float32Array(nv * 3), buv = new Float32Array(bk.info.uv), bage = new Float32Array(nv), bcol = new Float32Array(nv * 3);
    const hex = (h) => { const v = parseInt(h.slice(1), 16), f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return [f(v >> 16), f((v >> 8) & 255), f(v & 255)]; };
    const cy = hex(stalk.young), co = hex(stalk.old), tb = hex(M.bark.tint), tu = hex(M.bark.tintUp), upFrom = M.bark.upFrom || 0.6;
    const youngR = S.youngD / 2;
    for (let i = 0; i < nv; i++) {
      const v = bk.verts[i], r = bk.info.r[i], age = Math.max(0, T.years - bk.info.born[i]); bpos[i * 3] = v.x / 1000; bpos[i * 3 + 1] = v.y / 1000; bpos[i * 3 + 2] = v.z / 1000; bage[i] = age;
      const nt = X[bk.info.node[i]] && (X[bk.info.node[i]].wt || X[bk.info.node[i]].tint);   // (a great leaf's axis, a fruit: the colour its node carries)
      if (nt) { bcol[i * 3] = nt[0]; bcol[i * 3 + 1] = nt[1]; bcol[i * 3 + 2] = nt[2]; }
      else if (r < youngR * 1.05) { const f = Math.min(1, age / stalk.ageYears); for (let c = 0; c < 3; c++) bcol[i * 3 + c] = cy[c] + (co[c] - cy[c]) * f; }
      else {   // (the upper stem and the big limbs take the tint up — a Scots pine's orange; thin branches stay grey-brown)
        const oR = M.bark.orangeR, fr = oR ? Math.min(1, Math.max(0, (r - oR[0]) / (oR[1] - oR[0]))) : 1;
        const f = Math.min(1, Math.max(0, (v.z / 1000 / H - upFrom) / 0.2)) * (r < 0.15 ? 1 : 0.6) * fr; for (let c = 0; c < 3; c++) bcol[i * 3 + c] = tb[c] + (tu[c] - tb[c]) * f;
      }
    }
    // faces: young wood (a twig thinner than youngD: the stalk material) first, the bark after — two groups of one index
    const yIdx = [], oIdx = [];
    for (const [a, b, c] of bk.faces) ((bk.info.r[a] + bk.info.r[b] + bk.info.r[c]) / 3 < youngR ? yIdx : oIdx).push(a, b, c);
    const bidx = new Uint32Array(yIdx.length + oIdx.length); bidx.set(yIdx); bidx.set(oIdx, yIdx.length);
    // the droop of the needle trees (model/treeannual.js droop: the grown limbs bend under their load, needles with them)
    // ── WIND (H3): the hierarchy as pivots — LIMB (a first-order branch, turning where it leaves the stem), TWIG (a side branch off a limb,
    //    or a branchlet, from its base), LEAF (about its petiole's foot, turning about the petiole's way). Table piv = (x, y, z, amplitude rad
    //    at a 6 m/s breeze) a pivot — a leaf's next entry its axis — entry 0 = none; per vertex wid = (limb, twig, leaf) ids. The stem bends by height in the shader (no pivot). Thick wood stiff.
    //    Entry 0's first three numbers = the tree's LEAF MODE (species `sway`: [unison 0 … 1, the wave's rate rad/s, its lag along the leaf's
    //    axis rad/m]): 0 — every leaf flutters on its own (a broadleaf's); 1 — a frond's leaflets / a fan's segments / a blade's strips move
    //    as ONE wave running out along the leaf and across the crown with the gust (owner 2026-12-07: "the gust should move the leaflets in unison").
    const LMODE = S.sway || (T.frond ? [0.92, 2.4, 0.75] : [0, 0, 0]);
    const PIV = [LMODE[0], LMODE[1], LMODE[2], -1], pid = (p, a) => { PIV.push(p.x, p.y, p.z, a); return PIV.length / 4 - 1; };
    const trunk = new Uint8Array(X.length), limb = new Int32Array(X.length), twig = new Int32Array(X.length);
    // (the FIRST root's axis is the trunk; a further root is another stem of a clustering plant — model/frondform.js `cluster`: a limb
    //  turning about its own foot, the slimmer the more; what leaves it — its great leaves — swings as a twig)
    for (let i = 0, first = true; i < X.length; i++) if (X[i].parent < 0 && first) { first = false; for (let k = i; k >= 0 && !trunk[k]; k = X[k].main) trunk[k] = 1; }
    for (let i = 0; i < X.length; i++) {
      const n = X[i]; if (trunk[i]) continue;
      if (n.parent < 0) { limb[i] = pid(n, 0.028 * Math.min(1.8, Math.sqrt(0.05 / Math.max(n.r, 0.012)))); continue; }
      const p = X[n.parent];
      if (n.parent > i) throw new Error('TreeHires: a node before its parent');
      if (trunk[n.parent]) { limb[i] = pid(p, 0.045 * Math.sqrt(0.04 / Math.max(n.r, 0.04))); continue; }
      limb[i] = limb[n.parent];
      const tw0 = 0.1 * Math.min(1.4, Math.sqrt(0.008 / Math.max(n.r, 0.004)));
      if (!n.sk && p.sk) twig[i] = pid(p, tw0);                                              // (a branchlet: its own swing from its base)
      else if (n.sk && p.main !== i && !twig[n.parent]) twig[i] = pid(p, tw0);                // (a side branch off a limb)
      else twig[i] = twig[n.parent];
    }
    // ── the BLOOM (S.bloom — docs/ROADMAP-trees-hires.md §6k): a jacaranda flowers at its sunlit shoot ends — a panicle of trumpets, lavender
    //    blue, on wood still half bare. A panicle is ONE 'leaf' of the leaf buffers (a leaf's own points and triangles: each leaflet's are
    //    a flower — a trumpet open along its top, flaring to its mouth, the lower lip longest), set after all the leaves:
    //    leaf.bloom { from (the first panicle's leaf number), n, flowers }. The SEASON draws them (model/treelevels.js season — leaf.idx
    //    holds the leaves alone, leaf.all every 'leaf'); they sway and bake with the leaves. build { bloom: 0 }: none.
    let bloomN = 0; const bloom0 = Mw.length, bloomI0 = Li.length, bloomS0 = Si.length;
    if (BLOOM && S.leaflets) {
      const BL = S.bloom, C1 = lin(BL.color), C2 = lin(BL.deep), UP = { x: 0, y: 0, z: 1 }, nfl = S.leaflets, hwS = S.petioleD / 2;
      for (const e of BLOOM) {
        const q = lightAt(e.p.x, e.p.y, e.p.z); if (q < (BL.light || 0.35) || R() > BL.share) continue;
        for (let un = 0; un < (BL.units || 1); un++) {   // (a panicle: its leading spray and the side ones — each one 'leaf' of flowers)
        const jt = un ? 1.7 : 0.5, a = norm(e.t.x + (R() - 0.5) * jt, e.t.y + (R() - 0.5) * jt, e.t.z + 0.45), PL = BL.len * (0.7 + 0.5 * R()) * (un ? 0.8 : 1), u = perp(a), w = crs(a, u), ph = R() * 6.283, tip = add(e.p, a, PL), mid = add(e.p, a, PL * 0.3), kb = 0.85 + 0.3 * R();
        for (let i = 0; i < nfl; i++) {
          const s = 0.2 + 0.8 * (i + 0.5) / nfl, th = ph + i * GOLD, rd = { x: u.x * Math.cos(th) + w.x * Math.sin(th), y: u.y * Math.cos(th) + w.y * Math.sin(th), z: u.z * Math.cos(th) + w.z * Math.sin(th) };
          const at = add(add(e.p, a, PL * s), rd, 0.012), f = norm(rd.x + a.x * 0.35, rd.y + a.y * 0.35, rd.z + a.z * 0.35 - 0.3), sz = BL.flower * (0.8 + 0.4 * R()) * (1.1 - 0.35 * s);
          let n = add(UP, f, -dot(UP, f)); n = Math.hypot(n.x, n.y, n.z) > 0.05 ? norm(n.x, n.y, n.z) : perp(f); const s2 = crs(n, f), b0 = Lp.length / 3, kc = kb * (0.85 + 0.3 * R());
          for (const [x, y] of tpl.pts) {
            const sg = y > 1e-9 ? 1 : y < -1e-9 ? -1 : 0, rho = sz * (0.06 + 0.34 * Math.pow(x, 1.7)), an = sg * (1.95 + 0.15 * x), uv = tpl.uv(x, y), c = x < 0.45 ? C2 : C1;
            const p = add(add(add(at, f, x * sz), s2, Math.sin(an) * rho), n, -Math.cos(an) * rho);
            Lp.push(p.x, p.y, p.z); Luv.push(uv[0], uv[1]); Lc.push(Math.min(1, c[0] * kc), Math.min(1, c[1] * kc), Math.min(1, c[2] * kc));
          }
          for (const [a2, b2, c2] of tpl.tris) Li.push(b0 + a2, b0 + b2, b0 + c2);
        }
        Mp.push(e.p.x, e.p.y, e.p.z); Md.push(a.x, a.y, a.z); Mt.push(e.t.x, e.t.y, e.t.z); Mn.push(u.x, u.y, u.z); Mq.push(q); Ms.push(PL); Mk.push(pnode++); Mw.push(e.n); Mturn.push(R2()); Mfall.push(R2());
        // (its stalks: the ribbons a leaf has — here the panicle's axis)
        const s0 = Sp.length / 3, rib = S.ribbons === 1 ? [u] : [u, w];
        for (const r of rib) for (const [p, k] of [[e.p, 1], [mid, 0.8]]) for (const sg of [-1, 1]) { const q2 = add(p, r, sg * hwS * k); Sp.push(q2.x, q2.y, q2.z); }
        for (let r = 0; r < rib.length; r++) { const b = s0 + 4 * r; Si.push(b, b + 1, b + 3, b, b + 3, b + 2); }
        { const b = Sp.length / 3; for (const [p, k] of [[mid, 0.8], [tip, 0.3]]) for (const sg of [-1, 1]) { const q2 = add(p, u, sg * hwS * k); Sp.push(q2.x, q2.y, q2.z); } Si.push(b, b + 1, b + 3, b, b + 3, b + 2); }
        bloomN++;
        }
      }
    }
    const flutter = S.flutter || 0.28, Lid = new Int32Array(Mw.length);
    // (a leaf takes TWO entries: its petiole's foot + amplitude, then its turning axis — the petiole's way — + 0: one axis for the whole leaf)
    for (let i = 0; i < Mw.length; i++) { Lid[i] = pid({ x: Mp[i * 3], y: Mp[i * 3 + 1], z: Mp[i * 3 + 2] }, flutter * (0.75 + 0.5 * (((i * 2654435761) >>> 0) / 4294967296))); pid({ x: Md[i * 3], y: Md[i * 3 + 1], z: Md[i * 3 + 2] }, 0); }
    const wid = (n, ids, at) => { n[at] = limb[ids[0]]; n[at + 1] = twig[ids[0]]; n[at + 2] = ids[1]; };
    const wB = new Float32Array(nv * 3), wLf = new Float32Array(Lp.length), wSt = new Float32Array(Sp.length), wNd = new Float32Array(Np.length);
    for (let v = 0; v < nv; v++) wid(wB, [bk.info.node[v], 0], v * 3);
    const lnv = Mw.length ? Lp.length / 3 / Mw.length : 0, snv = Mw.length ? Sp.length / 3 / Mw.length : 0;
    for (let v = 0; v < Lp.length / 3; v++) { const i = Math.floor(v / lnv); wid(wLf, [Mw[i], Lid[i]], v * 3); }
    for (let v = 0; v < Sp.length / 3; v++) { const i = Math.floor(v / snv); wid(wSt, [Mw[i], Lid[i]], v * 3); }
    const fnv = Fw.length ? Np.length / 3 / Fw.length : 0;
    for (let v = 0; v < Np.length / 3; v++) wid(wNd, [Fw[Math.floor(v / fnv)], 0], v * 3);
    const piv = new Float32Array(PIV);

    const dk = T.form ? 0 : (TA().DROOP && TA().DROOP[sp]) || 0;                  // (the conifers' own architecture hangs its limbs itself)
    const leafPos = new Float32Array(Lp), stalkPos = new Float32Array(Sp), needlePos = new Float32Array(Np);
    const isAxis = new Uint8Array(piv.length / 4); for (let i = 0; i < Lid.length; i++) isAxis[Lid[i] + 1] = 1;
    if (dk) for (let i = 4; i < piv.length; i += 4) { if (isAxis[i / 4]) continue; const r = Math.hypot(piv[i], piv[i + 1]), z = piv[i + 2] - dk * (r + 0.04 * r * r); piv[i + 2] = Math.max(piv[i + 2] * 0.5, z); }   // (the pivots droop with the wood)
    if (dk) for (const A of [bpos, leafPos, stalkPos, needlePos]) for (let i = 0; i < A.length; i += 3) { const r = Math.hypot(A[i], A[i + 1]), z = A[i + 2] - dk * (r + 0.04 * r * r); A[i + 2] = Math.max(A[i + 2] * 0.5, z); }

    // crown footprint (0.5 m cells the leaves cover, seen from above) → leaf area index
    const cell = new Set(), lp = Lp.length ? leafPos : needlePos;
    for (let i = 0; i < lp.length; i += 3) cell.add(Math.floor(lp[i] / 0.5) + ',' + Math.floor(lp[i + 1] / 0.5));
    const crownArea = cell.size * 0.25;
    const LiA = new Uint32Array(Li), SiA = new Uint32Array(Si);   // (in bloom: the drawn index is the leaves'; `all` has the panicles after them)
    const tris = { bark: oIdx.length / 3, twig: yIdx.length / 3, leaf: (bloomN ? bloomI0 : Li.length) / 3, stalk: (bloomN ? bloomS0 : Si.length) / 3, needle: Ni.length / 3 };
    tris.total = tris.bark + tris.twig + tris.leaf + tris.stalk + tris.needle;
    const verts = nv + (Lp.length + Sp.length + Np.length) / 3;
    return {
      species: sp, H, seed, T, nodes: X, droop: dk,
      wind: { piv, bark: wB, leaf: wLf, stalk: wSt, needle: wNd, pivots: piv.length / 4, barkNode: new Int32Array(bk.info.node), leafWood: new Int32Array(Mw), fasWood: new Int32Array(Fw), nodeLimb: limb, nodeTwig: twig },
      bark: { pos: bpos, uv: buv, col: bcol, age: bage, r: new Float32Array(bk.info.r), idx: bidx, young: [0, yIdx.length] },
      leaf: { pos: leafPos, uv: new Float32Array(Luv), col: new Float32Array(Lc), stalkTris: 2 * (S.ribbons || 2) + (S.leaflets ? 2 : 0), idx: bloomN ? LiA.slice(0, bloomI0) : LiA, all: bloomN ? LiA : undefined, bloom: bloomN ? { from: bloom0, n: bloomN, flowers: bloomN * S.leaflets, tris: (Li.length - bloomI0) / 3 } : null, nv: tpl.pts.length * (S.leaflets || 1), nt: tpl.tris.length * (S.leaflets || 1),
        base: new Float32Array(Mp), dir: new Float32Array(Md), tan: new Float32Array(Mt), normal: new Float32Array(Mn), light: new Float32Array(Mq), size: new Float32Array(Ms), node: new Int32Array(Mk), turn: new Float32Array(Mturn), fall: new Float32Array(Mfall) }, stalk: { pos: stalkPos, idx: bloomN ? SiA.slice(0, bloomS0) : SiA, all: bloomN ? SiA : undefined }, needle: { pos: needlePos, idx: new Uint32Array(Ni), col: Ncol ? new Float32Array(Ncol) : null, turn: S.deciduous ? new Float32Array(Fturn) : null, per: S.per || 0, age: new Uint8Array(Fage), fin: new Uint8Array(Ffin) },
      sprays,
      stats: { stand: +(S.kind === 'broad' ? stand : S.stand || 1).toFixed(2), fins: !!S.fins, sprays: sprays ? sprays.length : 0, leaves: nLeaves, fascicles: nFasc, branchlets: T.spots.length, tris, verts, leafArea: +leafArea.toFixed(1), crownArea, lai: +(leafArea / Math.max(1, crownArea)).toFixed(2), gap: +(gap * 1000).toFixed(1),
        spurLeaves: spurCount, ms: Math.round((typeof performance !== 'undefined' ? performance : Date).now() - t0) },
    };
  }

  // ── plan(): the cost model — what level 0 is, what the scale-down chain (§2, built in H4) will cost, per Quality tier ──────────────────────
  //   bytes a vertex on the GPU: position 12 + normal 12 + uv 8 + colour 12 (bark only; leaves 0) ; an index 4. Draw rates (million triangles a
  //   millisecond, shadow pass included at ×0.6 of the colour pass) are FIRST GUESSES per tier — the lab (dev/treegen-lab/hires.html) measures
  //   the live view and RATES is to be calibrated from it.
  const RATES = { phone: 0.12, laptop: 0.6, workstation: 2.0, ultra: 3.5 };
  const START = { phone: 1, laptop: 0, workstation: 0, ultra: 0 };          // (phones start at level 1 — §1 budgets)
  // ── THE BUDGET (the needle trees): level 0 held to CAP triangles whatever the grower's skeleton — its density decides WHERE the needles
  //    go, not HOW MANY (grower session 2026-12-06: the spruce preset went 53 → 120 live limbs, level 0 1.4 → 2.4 M). Over the cap, the
  //    needle counts a shoot (fAxis · fLat · fSub) and the spurs scale by k and each needle stands for 1/k more area (stand ÷ k: the
  //    needle area kept). Counted by plan() on the unscaled rules, so plan() and build() still agree. o.cap: a number, or false = none.
  const CAP = 1.4e6;
  const CS = () => root.ConiferShoots || require('./conifershoots.js');
  const sides = (r) => (r >= 0.12 ? 16 : r >= 0.04 ? 10 : r >= 0.012 ? 7 : r >= 0.004 ? 5 : 3);
  // (a broadleaf form's fine ends — T.p.cut — taper onto their branchlets in build: counted as thinned)
  // (a stem with great leaves, a clump of canes: counted as the tube builder makes them, a chain's sides
  //  by its second ring, a root chain's flare three rings more)
  const woodCh = (T) => { const N = roundOnly(T.nodes); let t = secTris(T.nodes); for (const c of TA().chains({ nodes: N }, 0)) t += 2 * sides(N[c[Math.min(1, c.length - 1)]].r) * (c.length - 1 + (N[c[0]].parent < 0 ? 3 : 0)); return t; };
  const woodSk = (T) => { if (T.frond || T.cane) return woodCh(T); let t = 0; const fine = T.p.cut ? 0.0025 : 0; for (const n of T.nodes) if (n.parent >= 0) t += 2 * (n.withe ? 4 : sides(fine ? n.r - fine : Math.max(n.r * 0.5, 0.004))); return t; };   // (a withe: 3 or 5 sides by the limb it hangs from)
  const heroOf = (o) => (o.hero ? (st) => Math.hypot(st.o[0] - o.hero.x, st.o[1] - o.hero.y, st.o[2] - o.hero.z) < o.hero.r : null);
  // a needle tree's rules + its sprays + the stand that fits the budget (o.stand: your own; o.cap: another budget, false = true size)
  function fit(o, sp) {
    const S = SPECIES[sp]; if (S.kind !== 'needle') return S;
    const H = o.H || S.H, T = skel(S, o.seed || 1, H, o.full, o.form, o.grow), st = CS().sites(T, sp, o.seed || 1);
    const cap = typeof o.cap === 'number' ? o.cap : CAP;
    const f = o.stand ? { stand: o.stand, fins: o.stand > CS().FIN_FROM } : o.cap === false ? { stand: 1, fins: false } : CS().standFor(st, S.per, cap - woodSk(T), heroOf(o));
    return Object.assign({}, S, { stand: f.stand, fins: f.fins, sites: st });
  }
  function plan(o, tier) {
    const sp = resolve(o.species || 'maple'), S = fit(o, sp), H = o.H || S.H, T = skel(S, o.seed || 1, H, o.full, o.form, o.grow);
    let leaves = 0, fasc = 0, shoots = 0, segs = 0, twigs = 0;
    if (S.kind === 'needle') { const c = CS().count(S.sites, S.stand, heroOf(o), S.fins); fasc = c.fasc; leaves = fasc * S.per; twigs = c.twigs; shoots = c.twigs; }
    else for (const spot of T.spots) { const B = branchletPlan(S, spot.k); leaves += B.leaves; shoots += 1 + B.nl; segs += B.attach + 3 + B.nl * 3; }
    let spurs = 0; for (const x of spurList(T, S)) spurs += x.n * S.spur.leaves;
    leaves += spurs;
    const tpl = TEMPLATES[S.template], leafT = S.kind === 'broad' ? leaves * (tpl.tris.length * (S.leaflets || 1) + 2 * (S.ribbons || 2) + (S.leaflets ? 2 : 0)) : leaves * tpl.tris.length;
    // the wood: the skeleton's segments by their sides (the same radii rule as build), the branchlets' 3-sided segments; ~1 ring a chain extra
    let woodT = woodSk(T);
    woodT += S.kind === 'needle' ? twigs * (CS().RULES[S.preset].twigT || 8) : segs * 6 + (T.cane ? 0 : shoots * 6);   // (a spray's twig: one 3-sided segment and its end; a cane's wood is counted as built — no ring more)
    const tris = Math.round(leafT + woodT);
    const vLeaf = S.kind === 'broad' ? leaves * (tpl.pts.length * (S.leaflets || 1) + 4 * (S.ribbons || 2) + (S.leaflets ? 4 : 0)) : leaves * tpl.pts.length, vWood = Math.round(woodT * 0.62);
    const MB = (vLeaf * 32 + vWood * 44 + tris * 12) / 1048576;
    // the scale-down chain from level 0 (§2): level 1 merges ~3 leaves into one blade of their area and drops twigs under 4 mm; level 2 = a
    // card a shoot cluster (baked from level 0); level 3 = the impostor (octahedral atlas, 2048² DXT5 ≈ 4 MB + normal / depth)
    // level 2 EXACT from the skeleton (model/treelevels.js count): the shared wood (r ≥ the cut, as grown) + 3 crossed cards (6 tris) a clump
    //   (an upper bound: a bare clump gets none); atlas = colour + normal 1024² RGBA8 with mips (TreeHires3D.bakeCards)
    const CL = LV().count(T, S, H), rc = CL.rCut; let woodS = 0;
    for (const n of T.nodes) if (n.parent >= 0 && n.r >= rc && T.nodes[n.parent].r >= rc) woodS += 2 * sides(Math.max(n.r * 0.5, 0.004));
    const L1 = Math.round(leafT / 3 + woodT * 0.35), L2 = woodS + 6 * CL.clumps, L3 = 2, ATLAS = 2 * 4 * 1024 * 1024 * 4 / 3 / 1048576;
    const levels = [
      { level: 0, what: 'real leaves / needles, twigs to 1.5 mm', tris, MB: +MB.toFixed(1) },
      { level: 1, what: 'leaves merged ×3, twigs < 4 mm dropped', tris: L1, MB: +(MB * L1 / tris).toFixed(1) },
      { level: 2, what: 'shared wood + 3 cards a clump, baked from level 0', tris: L2, clumps: CL.clumps, rCut: +rc.toFixed(4), woodTris: woodS, MB: +(L2 * 0.62 * 44 / 1048576 + ATLAS).toFixed(1) },
      { level: 3, what: 'impostor baked from level 0', tris: L3, MB: 8 },
    ];
    const tiers = {};
    for (const t of Object.keys(RATES)) { const lv = levels[START[t]]; tiers[t] = { level: lv.level, tris: lv.tris, ms: +(lv.tris / (RATES[t] * 1e6) * 1.6).toFixed(2) }; }
    return { species: sp, H, stand: +(S.stand || 1).toFixed(2), L0: { leaves, spurLeaves: spurs, leafTris: Math.round(leafT), fascicles: fasc, shoots, tris, verts: vLeaf + vWood, MB: +MB.toFixed(1) }, levels, tiers, tier: tier ? tiers[tier] : null,
      minPx: 0.25, note: 'level 0 only while the tree covers ≥ 25 % of the view height (screen-space); level 2 exact from the skeleton (H4); levels 1 and 3 estimates' };
  }

  // seasons, clumps below the shared cut and their impostor cards: model/treelevels.js (TreeLevels)
  const LV = () => root.TreeLevels || require('./treelevels.js');
  const season = (b, s) => LV().season(b, s);

  // LEAVES × (build { leaves: 0 … 1 }; 0 = a bare tree, whatever the species or the season): the share of the leaves / fascicles kept, each by
  // its own number (the same tree with 0.5 keeps the same half). The geometry is the tree's own — only the drawn index is thinned (leaf.all /
  // stalk.all / needle.all keep every leaf's, in order: the seasons work from those), leafKeep = which stay.
  function thin(b, k) {
    const S = SPECIES[b.species], needles = S.kind === 'needle', L = needles ? b.needle : b.leaf;
    const nv = needles ? TEMPLATES[S.template].pts.length * b.needle.per : b.leaf.nv, n = needles ? Math.floor(L.pos.length / 3 / Math.max(1, nv)) : (b.leaf.turn ? b.leaf.turn.length : 0);
    if (!n || !L.idx.length) return b;
    const nL = !needles && b.leaf.bloom ? b.leaf.bloom.from : n;   // (a tree in bloom: its panicles follow the leaves — the season's, not thinned here)
    const nt = needles ? TEMPLATES[S.template].tris.length * b.needle.per : b.leaf.nt, st = needles ? 0 : b.leaf.stalkTris, keep = new Uint8Array(n); let kept = 0;
    for (let i = 0; i < nL; i++) if ((Math.imul(i + 1, 0x9E3779B1) >>> 0) / 4294967296 < k) { keep[i] = 1; kept++; }
    const idx = new Uint32Array(kept * nt * 3), sidx = new Uint32Array(kept * st * 3); let o = 0, so = 0;
    for (let i = 0; i < n; i++) if (keep[i]) { idx.set(L.idx.subarray(i * nt * 3, (i + 1) * nt * 3), o); o += nt * 3; if (st) { sidx.set(b.stalk.idx.subarray(i * st * 3, (i + 1) * st * 3), so); so += st * 3; } }
    const tris = Object.assign({}, b.stats.tris), cut = (L.idx.length - idx.length) / 3, cutS = st ? (b.stalk.idx.length - sidx.length) / 3 : 0;
    if (needles) tris.needle -= cut; else { tris.leaf -= cut; tris.stalk -= cutS; } tris.total -= cut + cutS;
    const out = Object.assign({}, b, { leafKeep: keep, leavesK: k, stats: Object.assign({}, b.stats, { tris, leaves: kept, leafArea: (b.stats.leafArea || 0) * kept / nL }) });
    if (needles) out.needle = Object.assign({}, b.needle, { idx, all: b.needle.idx });
    else { out.leaf = Object.assign({}, b.leaf, { idx, all: b.leaf.all || b.leaf.idx }); if (st) out.stalk = Object.assign({}, b.stalk, { idx: sidx, all: b.stalk.all || b.stalk.idx }); }
    return out;
  }
  const build0 = build; build = function (o) { const b = build0(o), k = o && o.leaves != null ? Math.max(0, Math.min(1, +o.leaves)) : 1; return k < 1 ? thin(b, k) : b; };
  const api = { build, season, get SEASON() { return LV().SEASON; }, clumps, cutR, lin, plan, SPECIES, MATS, TEMPLATES, PHOTOS, RATES, branchletPlan, spurList, V, covers: (sp) => !!SPECIES[resolve(sp)], resolve, ALIAS, droops: (sp) => !!(TA().DROOP && TA().DROOP[sp]) && !(SPECIES[sp].kind === 'needle' ? CF().covers(SPECIES[sp].preset) : BF().covers(SPECIES[sp].preset)), skel };
  root.TreeHires = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
