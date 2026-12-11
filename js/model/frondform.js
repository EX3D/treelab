/* ─── model/frondform.js — the high-resolution plants that are a STEM and a CROWN OF GREAT LEAVES (feather palms, the banana): stem, arching leaf axes, where every leaflet / blade strip goes — in the grower's skeleton format, for model/treehires.js. window.FrondForm
 *
 *   Why (owner 2026-12-06, three reference clips read frame by frame — docs/ROADMAP-trees-hires.md §6e): a feather palm (a pale ringed
 *   trunk a little out of plumb, ~20 arching fronds, the youngest upright in the middle, the oldest hanging and yellowing below) and
 *   banana plants at three ages (a pseudostem, great paddle leaves — the young ones upright and whole, the older arched and torn along
 *   their veins, the dead ones brown, hanging down the stem). Neither is a tree: ONE growing point, no branches, a crown that is a spiral
 *   of a few huge leaves (docs/ROADMAP-palms.md §1; the app's light palms: model/palm/*). Here the same plant at level 0, as the
 *   high-resolution tree builds it: the stem and every leaf AXIS (petiole + rachis / midrib) are wood — skeleton nodes, real tapering
 *   tubes the wind bends — and the blade is the tree's own leaf geometry set along that axis in two ranks (model/treehires.js: its short
 *   shoots on young wood, `spur.ranks: 2`): a palm's leaflets, a banana blade's strips between two tears. A strip's size along the axis
 *   draws the leaf's outline; where two strips differ a little the blade is torn, as a banana leaf tears.
 *
 *   grow(species, seed, H, over) → T { nodes, H, years, natH, p, spots: [] (no branchlets), debug: { shade } (open light), form, frond }
 *     nodes   the grower's { i, x, y, z, r, parent, main, lat, order, born, d, q } — order 0 the stem, order 1 a leaf axis — and on an
 *             axis: ls (the leaflet / strip size there × the species' blade; 0 = bare: the petiole), fn (the leaf's upper side), la (how far
 *             the blade's halves hang, degrees — negative: held up in a V), tint (linear rgb: yellowing, dry), dead
 *     H       the height at MATURITY (the top of the crown). `over.age` (years): the same plant younger — a palm is first a rosette with
 *             no trunk; a banana is small, with few leaves and no dead ones
 *   PARAMS / paramsOf(species) / habit(species): what a person tunes — the lab's panel reads them like TreeGrown's (a fan palm: its blade's own group). The same seed the same plant (cached).
 *   FAN PALMS (owner 2026-12-07; the leaf as the app's light palms draw it — model/palm/fan.js): the leaf's axis is its sheath and its
 *     long bare stalk; where the stalk ends (the hastula) the node carries `fan` — the blade: { R reach, span °, segs, split (the share
 *     of a segment that is free), fold (° the outer segments stand up), tip (the free ends' droop), pleat, f (the blade's own way), u (its
 *     upper side), cs (the nodes of the costa — the stalk running on INTO the blade, a costapalmate leaf's — segments leave along it),
 *     t (the leaf's age in the crown 0 … 1), rn (its own random), dead, spear }. model/treehires.js builds the pleated segments from it.
 *     skirt: the dead leaves stay on, hanging down the trunk under the crown (a petticoat).
 *   Every leaf-axis node also says ag (its leaf's age in the crown 0 … 1), rn (the leaf's own random) and sa (how far along the blade):
 *     the builder varies the leaf colours by them (vertex colours).
 *   CLUSTERING PALMS (owner 2026-12-07): `cluster` { stems [fewest, most], spread (m: the clump's radius), h [the shortest stem × the
 *     tallest, 1], suckers } — several stems from one rootstock: the oldest in the middle and tallest, the younger round it, shorter and
 *     leaning out for their light, suckers (leaves, no stem yet) at its foot. Every stem is a ROOT of its own (parent −1): the first is
 *     the trunk, the others sway about their own foot (model/treehires.js wind). T.stems / T.suckers; T.fronds / T.dry count them all.
 *     A fan's `end` (the share of a segment's width left at its free end: a lady palm's blunt fingers) and `ribs` (the pleats a segment
 *     shows: it lies across that many segments of the photo) ride on the node's `fan`.
 *   Lab only so far (dev/treegen-lab/hires.html): no app panel, no MCP op yet. Open: flowers.
 */
(function (root) {
  'use strict';
  const D = Math.PI / 180, GOLD = 137.508 * D, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const nrm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };
  const crs = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  const PG = () => root.PlantGrow || require('./plantgrow.js');
  const lin = (h) => { const v = parseInt(h.slice(1), 16), f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return [f(v >> 16), f((v >> 8) & 255), f(v & 255)]; };
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  // ── species (m, degrees). stem: r (radius), swell (× more at the foot), taper (× at the top), lean (the top's offset × H); crown: the top
  //    length of stem the leaves leave from (m). fronds: how many alive; len; petiole (the bare share); rise [the youngest, the oldest]
  //    above level; arch (rad the axis bends over its length, the oldest most); rachis [r at the foot, at the tip]; twist (± roll);
  //    hang [youngest, oldest] the blade's halves below the leaf's plane; outline: 'feather' | 'paddle'; dead: dry leaves hanging;
  //    trunkFrom: the share of its life a palm spends as a rosette before the trunk rises; green / old / dry: leaf colours;
  //    base [half width, half thickness, length up the stem]: the leaf's sheath, clasping the stem — the crown's top is made of these;
  //    sheath / stalk: its colour, the stalk's; turn: over how many metres the leaf turns out of the stem's line; spear: the newest
  //    leaf, still shut ('fold' a palm's spike, 'roll' a banana's); ring [spacing, depth]: the scars fallen leaves leave round the stem; shaft: the sheaths stay green to the oldest leaf and stand off the stem × this at their middle (a crownshaft);
  //    boots (m of stem a base) + bootW: the old leaves' bases left on the trunk, cut (a date palm's); bears: its fruit, once grown — 'dates' (hanging bunches of strands),
  //    'nuts' (under the crown), 'hands' (a banana's bunch on its bent stalk, the bud at its end); `fruit: 0` of grow's `over` leaves it out
  const SP = {
    datepalm: { name: 'Date palm', H: 9, years: 40, stem: { r: 0.19, swell: 0.3, taper: 0.92, lean: 0.07 }, crown: 0.95, fronds: 48, len: 3.6, petiole: 0.2, rise: [86, -40], arch: 0.85, rachis: [0.028, 0.005], twist: 10,
      base: [0.2, 0.04, 0.26], sheath: '#8a7a58', stalk: '#8c9a44', turn: 0.32, spear: 'fold', hang: [-30, 14], outline: 'plume', dead: 3, trunkFrom: 0.2, boots: 0.0095, bootW: 0.085, bears: 'dates', green: '#5f8f34', old: '#9a9a40', dry: '#8a6e3c' },
    coconut: { name: 'Coconut palm', H: 12, years: 40, stem: { r: 0.15, swell: 0.7, taper: 0.85, lean: 0.2 }, crown: 0.6, fronds: 24, len: 4.6, petiole: 0.15, rise: [84, -55], arch: 1.3, rachis: [0.032, 0.005], twist: 14,
      base: [0.17, 0.035, 0.3], sheath: '#9a8850', stalk: '#94a044', turn: 0.34, spear: 'fold', ring: [0.11, 0.035], hang: [-10, 68], outline: 'feather', dead: 2, trunkFrom: 0.2, bears: 'nuts', green: '#5a8a30', old: '#a09a3c', dry: '#8f7340' },
    // (a royal palm: a smooth pale column, hardly out of plumb; the leaves' long sheaths clasp the stem's top one inside the other — the
    //  green crownshaft; plumose leaves, the oldest hanging beside it; a dead leaf drops whole: none hang)
    royal: { name: 'Royal palm', H: 18, years: 50, stem: { r: 0.23, swell: 0.45, taper: 0.8, lean: 0.015, bud: 0.5 }, crown: 0.5, fronds: 17, len: 4.4, petiole: 0.07, rise: [86, -34], arch: 1.15, rachis: [0.034, 0.005], twist: 18,
      base: [0.5, 0.008, 1.7], shaft: 1.6, sheath: '#86b458', stalk: '#7fa24a', turn: 0.3, spear: 'fold', ring: [0.22, 0.012], hang: [-14, 40], outline: 'feather', dead: 0, trunkFrom: 0.18, green: '#4f8a2e', old: '#9a9a3c', dry: '#8f7340' },
    banana: { name: 'Banana', H: 4.2, years: 2, stem: { r: 0.13, swell: 0.15, taper: 0.55, lean: 0.03 }, crown: 0.45, fronds: 8, len: 2.5, petiole: 0.13, rise: [86, -6], arch: 0.95, rachis: [0.024, 0.004], twist: 28,
      base: [0.27, 0.012, 0.9], sheath: '#b0b862', stalk: '#a4b858', turn: 0.3, spear: 'roll', hang: [-20, 32], outline: 'paddle', dead: 3, trunkFrom: 0, bears: 'hands', green: '#63a332', old: '#9aa83c', dry: '#8a6a3a' },
    // (two that stay low: a clump of paddles on long stalks, no stem to speak of — stemMin × H; a rosette of stiff feathers on a stout rough stem)
    strelitzia: { name: 'Bird of paradise', H: 1.8, years: 6, stem: { r: 0.05, swell: 0.2, taper: 0.8, lean: 0 }, crown: 0.12, fronds: 18, len: 1.85, petiole: 0.56, rise: [88, 56], arch: 0.3, rachis: [0.013, 0.003], twist: 14,
      base: [0.06, 0.01, 0.16], sheath: '#7f9a5c', stalk: '#6f9050', turn: 0.12, hang: [-26, 6], outline: 'paddle', tear: 0.25, dead: 1, trunkFrom: 0, stemMin: 0.03, green: '#557f46', old: '#8a8f48', dry: '#8a6a3a' },
    sago: { name: 'Sago palm', H: 1.5, years: 30, stem: { r: 0.13, swell: 0.15, taper: 0.95, lean: 0.02 }, crown: 0.16, fronds: 44, len: 1.05, petiole: 0.08, rise: [86, -18], arch: 0.55, rachis: [0.009, 0.002], twist: 6,
      base: [0.035, 0.012, 0.06], sheath: '#6a5a3c', stalk: '#6a7a34', turn: 0.08, hang: [-38, -24], outline: 'feather', dead: 0, trunkFrom: 0.35, boots: 0.012, bootW: 0.04, bootCol: '#5e5040', green: '#2c5a24', old: '#7a7a34', dry: '#806030' },
  };
  // FAN PALMS: `fan` { span °, segs, split, fold °, tip, pleat, nod (° the blade hangs below its stalk's line, the oldest most), costa (× the
  //   blade's reach the stalk runs on into it), curl (the costa bends down — a recurved leaf) }; len = stalk + blade, petiole = the stalk's
  //   share; skirt (m of trunk the dead leaves cover); bootFrom (× the trunk's height the cut bases start at)
  Object.assign(SP, {
    mexicanfan: { name: 'Mexican fan palm', H: 14, years: 45, stem: { r: 0.15, swell: 0.9, taper: 0.82, lean: 0.05 }, crown: 0.8, fronds: 30, len: 2.1, petiole: 0.52, rise: [84, -38], arch: 0.45, rachis: [0.03, 0.011], twist: 8,
      base: [0.13, 0.03, 0.3], sheath: '#9a6a40', stalk: '#8a9a40', turn: 0.26, spear: 'fold', ring: [0.07, 0.02], hang: [0, 0], dead: 26, skirt: 2.6, trunkFrom: 0.15,
      fan: { span: 270, segs: 48, split: 0.5, fold: 16, tip: 0.3, pleat: 0.34, nod: 22 }, green: '#527f30', old: '#909a3c', dry: '#a08458' },
    californiafan: { name: 'California fan palm', H: 12, years: 50, stem: { r: 0.32, swell: 0.25, taper: 0.92, lean: 0.02 }, crown: 1.0, fronds: 28, len: 3.0, petiole: 0.5, rise: [82, -42], arch: 0.5, rachis: [0.04, 0.014], twist: 8,
      base: [0.2, 0.04, 0.36], sheath: '#9a7248', stalk: '#93a04c', turn: 0.34, spear: 'fold', ring: [0.09, 0.015], hang: [0, 0], dead: 38, skirt: 4.5, trunkFrom: 0.15,
      fan: { span: 270, segs: 48, split: 0.5, fold: 14, tip: 0.4, pleat: 0.34, nod: 26 }, green: '#6a8f48', old: '#a0a050', dry: '#a88c5c' },
    windmill: { name: 'Windmill palm', H: 6, years: 30, stem: { r: 0.105, swell: 0.05, taper: 1.12, lean: 0.03 }, crown: 0.5, fronds: 26, len: 1.32, petiole: 0.56, rise: [82, -48], arch: 0.4, rachis: [0.012, 0.006], twist: 10,
      base: [0.07, 0.02, 0.18], sheath: '#4a3828', stalk: '#5f7a38', turn: 0.14, spear: 'fold', hang: [0, 0], dead: 5, trunkFrom: 0.15, boots: 0.02, bootW: 0.03, bootCol: '#56432f',
      fan: { span: 310, segs: 44, split: 0.68, fold: 8, tip: 0.22, pleat: 0.3, nod: 30 }, green: '#3f6e2c', old: '#8a8f3c', dry: '#96784a' },
    bismarckia: { name: 'Bismarckia (silver palm)', H: 9, years: 40, stem: { r: 0.21, swell: 0.25, taper: 0.95, lean: 0.02 }, crown: 0.8, fronds: 22, len: 3.1, petiole: 0.52, rise: [80, -22], arch: 0.3, rachis: [0.04, 0.012], twist: 6,
      base: [0.2, 0.045, 0.35], sheath: '#b8b4a4', stalk: '#b9c2b4', turn: 0.34, spear: 'fold', hang: [0, 0], dead: 3, trunkFrom: 0.2, boots: 0.03, bootW: 0.13, bootFrom: 0.55, bootCol: '#9a9080',
      fan: { span: 250, segs: 39, split: 0.3, fold: 26, tip: 0.08, costa: 0.35, curl: 0.12, pleat: 0.42, nod: 14 }, green: '#9fb0a6', old: '#b0b08a', dry: '#a89270' },
    cabbagepalm: { name: 'Cabbage palm', H: 10, years: 40, stem: { r: 0.17, swell: 0.1, taper: 0.95, lean: 0.04 }, crown: 0.7, fronds: 28, len: 2.6, petiole: 0.5, rise: [84, -40], arch: 0.5, rachis: [0.028, 0.008], twist: 10,
      base: [0.15, 0.035, 0.3], sheath: '#8a7a54', stalk: '#7c9444', turn: 0.3, spear: 'fold', hang: [0, 0], dead: 4, trunkFrom: 0.2, boots: 0.02, bootW: 0.1, bootFrom: 0.35, bootCol: '#8a7658',
      fan: { span: 240, segs: 44, split: 0.55, fold: 30, tip: 0.3, costa: 0.6, curl: 0.3, pleat: 0.4, nod: 16 }, green: '#4e7a3a', old: '#929a48', dry: '#a08a58' },
    chinesefan: { name: 'Chinese fan palm', H: 8, years: 40, stem: { r: 0.13, swell: 0.5, taper: 0.9, lean: 0.04 }, crown: 0.6, fronds: 34, len: 2.3, petiole: 0.5, rise: [82, -42], arch: 0.55, rachis: [0.024, 0.008], twist: 10,
      base: [0.12, 0.03, 0.26], sheath: '#8a6a44', stalk: '#7a9a3c', turn: 0.26, spear: 'fold', ring: [0.06, 0.015], hang: [0, 0], dead: 3, trunkFrom: 0.2,
      fan: { span: 260, segs: 48, split: 0.55, fold: 12, tip: 0.75, costa: 0.15, curl: 0.1, pleat: 0.3, nod: 24 }, green: '#477a30', old: '#8f9a3c', dry: '#9c8250' },
  });
  // CLUSTERING fan palms: `cluster` (see the header). A Mediterranean fan palm: a few stout fibrous stems curving out, stiff grey-green
  //   fans split deep; a lady palm: a thicket of thin canes in dark fibre, the leaves along their upper half — a few broad, ribbed,
  //   blunt fingers each, glossy; an Everglades palm: many slender stems of every height, light fans, silvery below
  Object.assign(SP, {
    mediterraneanfan: { name: 'Mediterranean fan palm', H: 3.6, years: 30, stem: { r: 0.1, swell: 0.1, taper: 0.95, lean: 0.2 }, crown: 0.45, fronds: 24, len: 1.25, petiole: 0.55, rise: [84, -40], arch: 0.35, rachis: [0.011, 0.005], twist: 10,
      base: [0.06, 0.018, 0.14], sheath: '#5a4634', stalk: '#6f8a48', turn: 0.12, spear: 'fold', hang: [0, 0], dead: 3, trunkFrom: 0.15, boots: 0.02, bootW: 0.035, bootCol: '#5c4a38',
      cluster: { stems: [3, 6], spread: 0.95, h: [0.4, 1], suckers: 3 },
      fan: { span: 280, segs: 22, split: 0.72, fold: 10, tip: 0.05, pleat: 0.4, nod: 20 }, green: '#5c7d4a', old: '#8f9450', dry: '#9a7e52' },
    ladypalm: { name: 'Lady palm', H: 2.6, years: 15, stem: { r: 0.013, swell: 0.1, taper: 0.9, lean: 0.07, bud: 0.35 }, crown: 1.15, fronds: 11, len: 0.72, petiole: 0.46, rise: [72, -8], arch: 0.3, rachis: [0.004, 0.0022], twist: 12,
      base: [0.016, 0.004, 0.07], sheath: '#3e3024', stalk: '#4f7a34', turn: 0.05, spear: 'fold', hang: [0, 0], dead: 1, trunkFrom: 0.1,
      cluster: { stems: [11, 17], spread: 0.5, h: [0.45, 1], suckers: 4 },
      fan: { span: 190, segs: 8, split: 0.93, fold: 6, tip: 0.32, pleat: 0.16, nod: 34, end: 0.5, ribs: 3 }, green: '#2f6a2a', old: '#7f8a3a', dry: '#8f7448' },
    paurotis: { name: 'Everglades palm', H: 6, years: 35, stem: { r: 0.05, swell: 0.3, taper: 0.9, lean: 0.15 }, crown: 0.5, fronds: 18, len: 1.5, petiole: 0.55, rise: [84, -42], arch: 0.4, rachis: [0.011, 0.005], twist: 10,
      base: [0.05, 0.014, 0.14], sheath: '#6a5238', stalk: '#93a03c', turn: 0.12, spear: 'fold', hang: [0, 0], dead: 4, trunkFrom: 0.15, boots: 0.022, bootW: 0.028, bootCol: '#6a543c',
      cluster: { stems: [5, 9], spread: 1.3, h: [0.3, 1], suckers: 2 },
      fan: { span: 285, segs: 32, split: 0.6, fold: 10, tip: 0.2, pleat: 0.32, nod: 22 }, green: '#5a8438', old: '#929a40', dry: '#9c8250' },
  });
  // MORE of the app's palms and rosette plants (owner 2026-12-07: every species a live scene may hold — model/palm/presets.js — has its
  //   high-resolution plant): each the nearest one above with its own measures (`like`). New for them — stem.profile [[share of the stem,
  //   × radius] …] (a bottle palm's belly, a ponytail's swollen foot); ranks: 3 (a triangle palm's leaves stand in three rows);
  //   outline 'sword' (a strap leaf: whole, pointed); pinna { len × the leaf, droop }: TWICE feathered — every pinna its own hanging
  //   axis, the leaflets wedges along it (a fishtail palm); branch { levels, n [fewest, most], angle °, len × H, lenK, rK }: the stem
  //   FORKS and every end bears its own rosette (a yucca, a cabbage tree, a dragon tree's umbrella) — young, it is one head
  const like = (b, o) => { const B = SP[b], r = Object.assign({}, B, o); for (const k of ['stem', 'fan', 'cluster', 'branch', 'culm']) if (B[k] && o[k]) r[k] = Object.assign({}, B[k], o[k]); return r; };
  const more = (rows) => { for (const id in rows) SP[id] = like(rows[id][0], rows[id][1]); };
  more({
    canarydate: ['datepalm', { name: 'Canary Island date palm', H: 12, years: 50, stem: { r: 0.36, swell: 0.15, lean: 0.01 }, crown: 1.3, fronds: 84, len: 4.8, petiole: 0.12, rise: [86, -50], arch: 0.95, rachis: [0.034, 0.005], base: [0.3, 0.05, 0.32], boots: 0.012, bootW: 0.15, dead: 4, green: '#3f7a2c' }],
    sylvester: ['datepalm', { name: 'Sylvester date palm', H: 10, years: 40, stem: { r: 0.2, swell: 0.2, lean: 0.02 }, crown: 1, fronds: 66, len: 2.8, arch: 0.75, rise: [86, -46], green: '#6f8f6a', old: '#9a9a5a' }],
    pygmydate: ['datepalm', { name: 'Pygmy date palm', H: 2.6, years: 20, stem: { r: 0.055, swell: 0.3, lean: 0.1 }, crown: 0.35, fronds: 40, len: 1.2, petiole: 0.14, rise: [84, -38], arch: 1.3, rachis: [0.008, 0.002], base: [0.05, 0.012, 0.09], turn: 0.1, hang: [-8, 30], boots: 0.012, bootW: 0.03, bears: null, dead: 2, green: '#3d7a2c', cluster: { stems: [1, 3], spread: 0.3, h: [0.6, 1], suckers: 0 } }],
    triangle: ['datepalm', { name: 'Triangle palm', H: 6, years: 25, stem: { r: 0.17, swell: 0.1, lean: 0.01 }, crown: 0.8, fronds: 16, ranks: 3, len: 2.7, petiole: 0.25, rise: [78, -15], arch: 0.9, base: [0.22, 0.04, 0.45], boots: 0, ring: [0.05, 0.01], sheath: '#8f8a7a', hang: [-36, -10], dead: 1, bears: null, outline: 'feather', green: '#7f9a86', old: '#a0a070' }],
    pindo: ['datepalm', { name: 'Pindo palm', H: 5, years: 30, stem: { r: 0.2, swell: 0.15, lean: 0.04 }, crown: 0.7, fronds: 32, len: 2.4, petiole: 0.14, rise: [78, -58], arch: 1.9, base: [0.12, 0.03, 0.2], boots: 0.016, bootW: 0.07, hang: [-34, -12], dead: 2, bears: null, outline: 'feather', green: '#7f9a80', old: '#9a9a60' }],
    queen: ['coconut', { name: 'Queen palm', H: 13, years: 40, stem: { r: 0.18, swell: 0.25, taper: 0.85, lean: 0.03 }, fronds: 16, len: 4.2, arch: 1.5, hang: [10, 70], ring: [0.16, 0.012], dead: 3, bears: null, green: '#4a8230', sheath: '#8a8458' }],
    kentia: ['coconut', { name: 'Kentia palm', H: 2.8, years: 15, stem: { r: 0.035, swell: 0.2, taper: 0.8, lean: 0.05 }, crown: 0.35, fronds: 6, len: 1.9, petiole: 0.28, rise: [80, 10], arch: 1.1, rachis: [0.009, 0.002], base: [0.03, 0.006, 0.3], sheath: '#5f8a44', stalk: '#5a8a3c', turn: 0.12, ring: [0.06, 0.01], hang: [20, 62], dead: 0, trunkFrom: 0.25, bears: null, green: '#2f6a2a', cluster: { stems: [3, 5], spread: 0.12, h: [0.5, 1], suckers: 0 } }],
    parlor: ['kentia', { name: 'Parlor palm', H: 1.5, years: 8, stem: { r: 0.008, lean: 0.06 }, crown: 0.3, fronds: 6, len: 0.62, petiole: 0.22, rise: [72, 0], arch: 0.9, rachis: [0.004, 0.0015], base: [0.012, 0.003, 0.08], turn: 0.05, ring: [0.04, 0.012], hang: [0, 20], green: '#3f7f30', cluster: { stems: [3, 7], spread: 0.1, h: [0.5, 1], suckers: 2 } }],
    bamboopalm: ['kentia', { name: 'Bamboo palm', H: 3, years: 10, stem: { r: 0.012, lean: 0.05 }, crown: 0.9, fronds: 7, len: 0.85, petiole: 0.16, rise: [70, 5], arch: 0.9, rachis: [0.005, 0.0018], base: [0.016, 0.004, 0.14], turn: 0.06, ring: [0.09, 0.02], hang: [-10, 20], green: '#3a7a2c', cluster: { stems: [8, 14], spread: 0.4, h: [0.45, 1], suckers: 3 } }],
    fishtail: ['coconut', { name: 'Fishtail palm', H: 9, years: 25, stem: { r: 0.11, swell: 0.3, taper: 0.85, lean: 0.02 }, crown: 1.6, fronds: 11, len: 3.2, petiole: 0.14, rise: [76, -25], arch: 0.8, rachis: [0.03, 0.006], base: [0.14, 0.02, 0.5], sheath: '#6a6048', ring: [0.18, 0.015], hang: [10, 40], dead: 1, bears: null, green: '#3f7a2c', pinna: { len: 0.26, droop: 1.5 } }],
    areca: ['royal', { name: 'Areca palm', H: 6, years: 15, stem: { r: 0.04, swell: 0.1, taper: 0.85, lean: 0.12, bud: 0.4 }, crown: 0.3, fronds: 8, len: 2.0, petiole: 0.18, rise: [78, -5], arch: 1.4, rachis: [0.012, 0.003], base: [0.07, 0.006, 0.5], shaft: 0.6, sheath: '#c4c070', stalk: '#c8b84a', turn: 0.14, ring: [0.1, 0.02], hang: [-28, 10], green: '#6a9a34', cluster: { stems: [6, 12], spread: 0.55, h: [0.35, 1], suckers: 3 } }],
    bottle: ['royal', { name: 'Bottle palm', H: 4, years: 25, stem: { r: 0.3, swell: 0, taper: 1, lean: 0.005, bud: 0.4, profile: [[0, 0.85], [0.12, 1], [0.4, 1], [0.7, 0.6], [1, 0.42]] }, crown: 0.3, fronds: 6, len: 2.6, petiole: 0.1, rise: [70, -15], arch: 1.3, twist: 35, base: [0.24, 0.008, 0.75], shaft: 0.5, ring: [0.05, 0.02], hang: [-34, 0], green: '#3f7a2c' }],
    spindle: ['royal', { name: 'Spindle palm', H: 6, years: 30, stem: { r: 0.3, swell: 0, taper: 1, lean: 0.005, bud: 0.4, profile: [[0, 0.62], [0.2, 0.72], [0.55, 1], [0.8, 0.82], [1, 0.55]] }, crown: 0.3, fronds: 8, len: 2.8, petiole: 0.1, rise: [70, -12], arch: 1.2, twist: 30, base: [0.26, 0.008, 0.9], shaft: 0.5, ring: [0.06, 0.02], hang: [-34, 0], green: '#3f7a2c' }],
    christmas: ['royal', { name: 'Christmas palm', H: 6, years: 20, stem: { r: 0.1, swell: 0.5, taper: 0.75, lean: 0.02 }, crown: 0.3, fronds: 11, len: 1.7, petiole: 0.12, rise: [75, -12], arch: 1.5, twist: 40, rachis: [0.014, 0.003], base: [0.13, 0.006, 0.6], shaft: 0.7, turn: 0.16, ring: [0.07, 0.015], hang: [-30, 5], green: '#3f8030' }],
    foxtail: ['royal', { name: 'Foxtail palm', H: 10, years: 30, stem: { r: 0.14, swell: 0.35, taper: 0.85, lean: 0.01, profile: [[0, 1.05], [0.2, 0.95], [0.6, 1.1], [1, 0.9]] }, fronds: 10, len: 2.8, petiole: 0.09, rise: [75, -35], arch: 1.2, base: [0.2, 0.008, 0.9], shaft: 0.5, ring: [0.12, 0.012], hang: [0, 0], green: '#3f8a30' }],
    king: ['royal', { name: 'King palm', H: 15, years: 40, stem: { r: 0.15, swell: 0.6, taper: 0.8 }, fronds: 12, len: 3.6, petiole: 0.07, rise: [75, -30], arch: 1.0, twist: 50, base: [0.22, 0.008, 1.2], shaft: 0.6, ring: [0.14, 0.012], hang: [-12, 30], green: '#3a8030' }],
    sawpalmetto: ['mediterraneanfan', { name: 'Saw palmetto', H: 1.6, years: 20, stem: { r: 0.06, lean: 0.25 }, crown: 0.3, fronds: 12, len: 1.15, boots: 0, dead: 2, green: '#6a8a58', cluster: { stems: [4, 8], spread: 0.9, h: [0.5, 1], suckers: 3 }, fan: { span: 240, segs: 22, split: 0.7, fold: 14, tip: 0.08, pleat: 0.4, nod: 16 } }],
    // (the rosette plants: sword leaves round each growing point; the stem forks where it has flowered)
    yucca: ['strelitzia', { name: 'Yucca', H: 4.5, years: 20, stem: { r: 0.07, swell: 1.2, taper: 0.8, lean: 0.05, bud: 0.2 }, crown: 0.35, fronds: 48, len: 0.75, petiole: 0.02, rise: [86, -45], arch: 0.25, rachis: [0.006, 0.002], twist: 6, base: [0, 0, 0], sheath: '#8a8a5a', stalk: '#4a7a3a', turn: 0.04, spear: null, hang: [-12, -4], outline: 'sword', tear: 0, dead: 8, trunkFrom: 0.12, ring: [0.035, 0.02], green: '#3f7034', old: '#8a8a40', dry: '#9a8458', branch: { levels: 1, n: [2, 3], angle: 18, len: 0.38, rK: 0.8 } }],
    cordyline: ['yucca', { name: 'Cabbage tree', H: 6, years: 25, stem: { r: 0.09, swell: 0.6 }, fronds: 60, len: 0.8, rise: [86, -35], arch: 0.9, hang: [-10, -2], dead: 6, green: '#4a7a38', branch: { levels: 2, n: [2, 3], angle: 30, len: 0.16, lenK: 0.85, rK: 0.72 } }],
    dragontree: ['yucca', { name: 'Dragon tree', H: 7, years: 80, stem: { r: 0.3, swell: 0.35, taper: 0.85, lean: 0.01 }, fronds: 46, len: 0.6, rise: [80, -25], arch: 0.3, dead: 0, ring: [0.05, 0.012], sheath: '#9a9488', green: '#6a8a78', old: '#8f9468', branch: { levels: 4, n: [2, 3], angle: 30, len: 0.19, lenK: 0.84, rK: 0.7 } }],
    ponytail: ['yucca', { name: 'Ponytail palm', H: 4, years: 40, stem: { r: 0.09, swell: 0, taper: 1, lean: 0.04, profile: [[0, 3.4], [0.1, 3.0], [0.25, 1.35], [0.45, 1], [1, 0.85]] }, crown: 0.25, fronds: 150, len: 1.3, rise: [75, -50], arch: 2.6, twist: 30, rachis: [0.002, 0.001], hang: [0, 0], dead: 0, ring: null, green: '#4a8236', branch: { levels: 1, n: [1, 3], angle: 22, len: 0.1, rK: 0.8 } }],
  });
  // ── THE GRASSES (owner 2026-12-07: "individual models should be photorealistic — realistic grass types, tufts, variations"; docs/ROADMAP-
  //    trees-hires.md §6m). A grass plant is a TUFT: tillers — stemless shoots of a few blades, two-ranked, filling the tuft's foot, the outer
  //    ones leaning out (`splay`) — and, when it flowers, CULMS: thin jointed stems (`culm` r, joint spacing, knot, leaves along it × leafK
  //    between `low` and 1 − `bare` of its height, nod, top: its share of the plant's height) each with its HEAD (`head`, see stem()).
  //    cluster: stems = the culms, suckers = the tillers, spread = the tuft's radius, dry = the share of straw blades. tiller: a tiller's
  //    own stem (m); floor: how near the ground a blade lies; vary: ± a blade's length. `flower: 0` (grow's `over`): no culms — mown.
  //    The lawn kinds are mown by default. Lengths in metres at the species' own height H; a blade's width is TreeHires' `blade`.
  more({
    tussock: ['yucca', { name: 'Tussock grass', grass: 1, H: 0.65, years: 3, stem: { r: 0.0022, swell: 0, taper: 0.9, lean: 0.22, bud: 0 }, crown: 0.02, tiller: 0.02, floor: 0.004, fronds: 4, ranks: 2, len: 0.5, vary: 0.3, petiole: 0.04, rise: [80, 50], arch: 1.4, rachis: [0.0005, 0.00015], twist: 40,
      base: [0, 0, 0], turn: 0.01, spear: null, hang: [-28, -14], outline: 'blade', tear: 0, dead: 0, trunkFrom: 0, ring: null, branch: null, stemMin: 0.2, splay: 0.9, sheath: '#b4ac74', stalk: '#7a9a48', green: '#4f8a34', old: '#8a9a44', dry: '#c2b27c',
      cluster: { stems: [5, 9], spread: 0.09, h: [0.7, 1], suckers: 46, dry: 0.12 }, culm: { r: 0.0011, leaves: 2, leafK: 0.5, joint: 0.14, knot: 0.15, bare: 0.4, low: 0.15, nod: 0.06, color: '#8a9a50' },
      head: { kind: 'panicle', len: 0.16, levels: 8, per: 2, spread: 35, branch: 0.35, droop: 0.15, nod: 0.5, spikelet: [0.008, 0.0011], color: '#b8a86a', deep: '#8a7a4a' } }],
    // (the lawn grasses, as a mown sward's tuft)
    ryegrass: ['tussock', { name: 'Perennial ryegrass', H: 0.09, years: 1, flower: 0, stem: { r: 0.0006 }, tiller: 0.004, floor: 0.002, fronds: 3, len: 0.085, vary: 0.35, rise: [84, 58], arch: 0.8, rachis: [0.0003, 0.0001], twist: 30, hang: [-32, -20], splay: 0.7, green: '#3f7f2a', old: '#6f8a34', dry: '#b8a870', sheath: '#8a9a5a', cluster: { stems: [2, 4], spread: 0.024, suckers: 24, dry: 0.06 } }],
    bluegrass: ['ryegrass', { name: 'Meadow bluegrass', H: 0.08, len: 0.08, rise: [82, 52], arch: 1.0, hang: [-22, -10], outline: 'boat', twist: 18, green: '#3d7a4a', old: '#6a8a4a', cluster: { spread: 0.026, suckers: 22 } }],
    fescue: ['ryegrass', { name: 'Fine fescue', H: 0.11, len: 0.11, rise: [85, 58], arch: 1.1, splay: 0.5, hang: [-62, -52], outline: 'awl', rachis: [0.00022, 0.00008], twist: 12, green: '#4a8238', cluster: { spread: 0.02, suckers: 30, dry: 0.14 } }],
    bermuda: ['ryegrass', { name: 'Bermuda grass', H: 0.045, tiller: 0.006, fronds: 5, len: 0.036, vary: 0.25, rise: [58, 12], arch: 0.35, hang: [-16, -6], twist: 10, splay: 1.5, green: '#5a8a4a', old: '#8a9a5a', cluster: { spread: 0.045, suckers: 18, dry: 0.08 } }],
    // (meadow grasses, in flower)
    meadowgrass: ['tussock', { name: 'Meadow grass', H: 0.95, stem: { lean: 0.2 }, len: 0.5, rise: [80, 44], arch: 1.6, green: '#4a8a30', cluster: { stems: [6, 10], spread: 0.08, suckers: 40 }, culm: { r: 0.0013, leaves: 3, leafK: 0.5, joint: 0.18, bare: 0.3, nod: 0.08 },
      head: { kind: 'panicle', len: 0.14, levels: 7, per: 2, spread: 38, branch: 0.5, shape: 0.6, droop: 0.1, nod: 0.3, spikelet: [0.012, 0.0022], dense: 1, color: '#a8a868', deep: '#8a8a50' } }],
    timothy: ['tussock', { name: 'Timothy', H: 1.0, stem: { lean: 0.14 }, len: 0.34, rise: [78, 40], arch: 1.2, green: '#5a8f3a', cluster: { stems: [8, 14], spread: 0.06, suckers: 34 }, culm: { r: 0.0012, leaves: 3, leafK: 0.6, joint: 0.2, bare: 0.3, nod: 0.03, color: '#8aa050' },
      head: { kind: 'spike', len: 0.09, r: 0.0042, shape: 0.25, segs: 28, awns: 260, awnLen: 0.0042, color: '#9aa862', deep: '#b4b070' } }],
    wildoat: ['tussock', { name: 'Wild oat', H: 1.1, stem: { lean: 0.16 }, len: 0.4, fronds: 3, rise: [76, 30], arch: 1.3, green: '#6a9a40', old: '#b0a850', dry: '#d0bc80', cluster: { stems: [5, 8], spread: 0.05, suckers: 20, dry: 0.2 }, culm: { r: 0.0016, leaves: 3, leafK: 0.7, joint: 0.22, bare: 0.25, nod: 0.1, color: '#b0a860' },
      head: { kind: 'panicle', len: 0.28, levels: 6, per: 3, spread: 62, branch: 0.5, droop: 0.6, nod: 0.6, spikelet: [0.022, 0.0022], hang: 1, color: '#d8c88a', deep: '#c0aa6a' } }],
    // (ornamental grasses)
    bluefescue: ['tussock', { name: 'Blue fescue', H: 0.32, stem: { lean: 0.3 }, len: 0.2, fronds: 4, rise: [86, 40], arch: 0.9, hang: [-62, -52], outline: 'awl', rachis: [0.00025, 0.0001], twist: 10, splay: 0.95, green: '#7f9aa0', old: '#9aa890', dry: '#c0b890', sheath: '#a8a888',
      cluster: { stems: [10, 18], spread: 0.07, h: [0.75, 1], suckers: 110, dry: 0.06 }, culm: { r: 0.0007, leaves: 1, leafK: 0.5, joint: 0.1, bare: 0.5, nod: 0.05, color: '#c0b480' }, head: { kind: 'panicle', len: 0.07, levels: 7, per: 2, spread: 14, branch: 0.3, spikelet: [0.006, 0.0009], dense: 1, color: '#c8b880', deep: '#a89a68' } }],
    fountaingrass: ['tussock', { name: 'Fountain grass', H: 0.9, stem: { lean: 0.42 }, len: 0.72, rise: [84, 44], arch: 2.1, splay: 1.0, green: '#5a8a3a', cluster: { stems: [14, 22], spread: 0.1, h: [0.72, 1], suckers: 60 }, culm: { r: 0.0012, leaves: 2, leafK: 0.5, joint: 0.2, bare: 0.3, nod: 0.3, color: '#9aa060' },
      head: { kind: 'spike', len: 0.15, r: 0.0035, shape: 0.5, segs: 16, awns: 170, awnLen: 0.022, nod: 1.0, color: '#c8a898', deep: '#a8808a' } }],
    feathergrass: ['tussock', { name: 'Feather reed grass', H: 1.6, stem: { lean: 0.035 }, len: 0.6, rise: [86, 58], arch: 0.9, splay: 0.5, green: '#4f8a38', cluster: { stems: [26, 38], spread: 0.09, h: [0.85, 1], suckers: 40 }, culm: { r: 0.0014, leaves: 3, leafK: 0.5, joint: 0.3, bare: 0.4, nod: 0.01, color: '#b8a468' },
      head: { kind: 'panicle', len: 0.26, levels: 14, per: 3, spread: 14, branch: 0.25, droop: 0, nod: 0.05, spikelet: [0.006, 0.0008], dense: 1, fluff: 0.9, color: '#c2a878', deep: '#a88a5a' } }],
    pampas: ['tussock', { name: 'Pampas grass', H: 2.8, years: 6, stem: { r: 0.004, lean: 0.12 }, tiller: 0.06, fronds: 5, len: 1.7, rise: [84, 38], arch: 2.5, rachis: [0.0009, 0.0002], splay: 1.2, green: '#5a8a50', old: '#8a9a58', dry: '#c8b888',
      cluster: { stems: [8, 14], spread: 0.35, h: [0.8, 1], suckers: 110, dry: 0.15 }, culm: { r: 0.006, leaves: 0, joint: 0.4, knot: 0.06, bare: 0.3, nod: 0.03, taper: 0.5, color: '#c8c090' },
      head: { kind: 'panicle', len: 0.62, levels: 24, per: 6, spread: 30, branch: 0.36, shape: 0.6, droop: 0.4, nod: 0.25, hairs: 2, hairLen: 0.09, fluff: 1.5, color: '#efe6cc', deep: '#d8cca8', stalk: '#d0c8a0' } }],
    miscanthus: ['tussock', { name: 'Silver grass', H: 2.0, years: 5, stem: { r: 0.003, lean: 0.2 }, tiller: 0.04, len: 1.0, rise: [82, 40], arch: 1.8, rachis: [0.0008, 0.0002], splay: 0.8, green: '#4f8a40',
      cluster: { stems: [14, 22], spread: 0.2, h: [0.78, 1], suckers: 46 }, culm: { r: 0.003, leaves: 6, leafK: 0.75, joint: 0.3, bare: 0.22, low: 0.2, nod: 0.06, rise: [60, 30], color: '#8a9a54' },
      head: { kind: 'panicle', len: 0.24, levels: 5, per: 3, spread: 22, branch: 0.9, shape: 0.3, droop: 0.25, nod: 0.3, hairs: 3, hairLen: 0.04, fluff: 1.3, color: '#dccdc4', deep: '#b89a9a', stalk: '#b8a890' } }],
    beachgrass: ['tussock', { name: 'Beach grass', H: 1.0, stem: { lean: 0.25 }, len: 0.75, rise: [84, 40], arch: 1.5, hang: [-58, -48], outline: 'awl', rachis: [0.0005, 0.00015], splay: 1.0, green: '#8a9a6a', old: '#a8a878', dry: '#d0c090', sheath: '#c8c098',
      cluster: { stems: [5, 9], spread: 0.12, h: [0.75, 1], suckers: 50, dry: 0.2 }, culm: { r: 0.0016, leaves: 2, leafK: 0.5, joint: 0.25, bare: 0.3, nod: 0.12, color: '#c0b480' },
      head: { kind: 'panicle', len: 0.3, levels: 9, per: 2, spread: 30, branch: 0.3, droop: 0.7, nod: 0.7, spikelet: [0.02, 0.003], hang: 1, color: '#d8c088', deep: '#c0a468' } }],
    // (the water's edge)
    reed: ['tussock', { name: 'Common reed', H: 2.8, years: 4, stem: { r: 0.004, lean: 0.07 }, tiller: 0.05, fronds: 3, len: 0.45, rise: [70, 40], arch: 0.9, rachis: [0.0009, 0.0002], hang: [-12, -4], twist: 20, splay: 0.4, green: '#5a8f3c', old: '#9a9a4a', dry: '#c8b47c',
      cluster: { stems: [18, 28], spread: 0.4, h: [0.7, 1], suckers: 5, dry: 0.3 }, culm: { r: 0.005, leaves: 9, leafK: 1, joint: 0.22, knot: 0.08, bare: 0.12, low: 0.25, nod: 0.04, taper: 0.4, rise: [55, 22], color: '#9aa45a' },
      head: { kind: 'panicle', len: 0.36, levels: 14, per: 3, spread: 30, branch: 0.45, shape: 0.8, droop: 0.5, nod: 0.9, hairs: 2, hairLen: 0.04, fluff: 0.5, color: '#8a6a70', deep: '#6a4a58', stalk: '#8a7a5a' } }],
    cattail: ['tussock', { name: 'Cattail', H: 2.1, years: 3, stem: { r: 0.008, lean: 0.06 }, tiller: 0.1, fronds: 6, len: 1.9, vary: 0.12, petiole: 0.08, rise: [88, 80], arch: 0.3, rachis: [0.0016, 0.0003], hang: [-8, -3], twist: 70, splay: 0.25, green: '#4f8a44', old: '#8a9a4a', dry: '#c0aa70', sheath: '#a8b070',
      cluster: { stems: [3, 5], spread: 0.16, h: [0.85, 1], suckers: 9, dry: 0.03 }, culm: { r: 0.0055, leaves: 0, joint: 0, bare: 0.2, nod: 0.01, taper: 0.7, top: 0.86, color: '#6a9a44' },
      head: { kind: 'spike', len: 0.2, r: 0.013, shape: 0.1, tip: [0.11, 0.004], color: '#5a3a22', deep: '#5a3a22', stalk: '#a89a60' } }],
    rush: ['tussock', { name: 'Soft rush', H: 0.75, stem: { r: 0.0014, lean: 0.36 }, green: '#3f7a3a', cluster: { stems: [45, 70], spread: 0.07, h: [0.45, 1], suckers: 0, dry: 0 }, culm: { r: 0.0015, leaves: 0, joint: 0, bare: 0.2, nod: 0.12, taper: 0.2, color: '#3f7a3a' },
      head: { kind: 'panicle', at: 0.78, len: 0.035, levels: 4, per: 3, spread: 50, branch: 0.6, spikelet: [0.004, 0.0009], dense: 1, color: '#7a5a34', deep: '#5a4226', stalk: '#6a6a34' } }],
    sedge: ['tussock', { name: 'Tussock sedge', H: 0.7, stem: { lean: 0.3 }, len: 0.72, rise: [82, 44], arch: 1.7, hang: [-40, -30], splay: 0.8, green: '#5f9a34', old: '#9aa040', dry: '#c0a868', cluster: { stems: [5, 9], spread: 0.1, h: [0.7, 1], suckers: 42, dry: 0.16 }, culm: { r: 0.0014, leaves: 2, leafK: 0.5, joint: 0, bare: 0.3, nod: 0.3, color: '#6a9a3c' },
      head: { kind: 'panicle', len: 0.3, levels: 5, per: 1, spread: 25, branch: 0.25, shape: 0.3, droop: 0.9, nod: 1.2, spikelet: [0.05, 0.0028], hang: 1, color: '#6a5a2c', deep: '#8a7a3a' } }],
    papyrus: ['tussock', { name: 'Papyrus', H: 2.3, years: 4, stem: { r: 0.009, lean: 0.25 }, green: '#4a8a3a', cluster: { stems: [10, 16], spread: 0.22, h: [0.5, 1], suckers: 0, dry: 0 }, culm: { r: 0.009, leaves: 0, joint: 0, bare: 0.2, nod: 0.1, taper: 0.55, color: '#4a8a3a' },
      head: { kind: 'rays', n: 110, len: 0.3, droop: 0.5, color: '#5a9a3c', deep: '#9a8a4a' } }],
  });
  const GRASSES = Object.keys(SP).filter((k) => SP[k].grass);
  const covers = (sp) => !!SP[sp];
  // the blade's outline along its axis (0 … 1 past the petiole): a feather narrows to both ends; a paddle is full almost at once, round at the tip
  const OUT = {
    feather: (s) => 0.42 + 0.58 * Math.sin(Math.PI * (0.1 + 0.8 * s)),
    // (a date palm's: the lowest leaflets are spines, short and stiff; then the full leaflets)
    plume: (s) => (s < 0.07 ? 0.14 + s : 0.5 + 0.5 * Math.sin(Math.PI * (0.14 + 0.74 * s))),
    sword: (s) => (0.5 + 0.5 * Math.min(1, s / 0.1)) * (0.08 + 0.92 * (1 - Math.pow(s, 2.2))),
    // (a grass's: full a tenth out, then a long fine point · a bluegrass's: its sides parallel to a blunt boat tip · a bristle: thin, a long point)
    blade: (s) => (0.6 + 0.4 * Math.min(1, s / 0.1)) * Math.max(0.03, 1 - Math.pow(s, 1.8)),
    boat: (s) => Math.max(0.05, Math.pow(Math.min(1, (1 - s) / 0.1), 0.6)),
    awl: (s) => Math.max(0.04, Math.min(1, (1 - s) / 0.35)),
    paddle: (s) => Math.min(1, Math.pow(s / 0.16, 0.6)) * (s > 0.78 ? 0.3 + 0.7 * Math.sqrt(Math.max(0, 1 - Math.pow((s - 0.78) / 0.22, 2))) : 1),
  };

  const SK = new Map();
  function grow(sp, seed, H, over) {
    const S = Object.assign({}, SP[sp], over || {}), key = sp + '|' + seed + '|' + (H || 0).toFixed(2) + '|' + (over ? JSON.stringify(over) : ''); let T = SK.get(key); if (T) return T;
    if (S.fan && over) { S.fan = Object.assign({}, S.fan); for (const k in FANK) if (over[k] != null) S.fan[FANK[k]] = +over[k]; }
    const t0 = Date.now(), Hm = H || S.H, Y = S.years, age = S.age ? clamp(+S.age, Y * 0.06, Y * 3) : Y, k = clamp(age / Y, 0.06, 1);
    // (age: a palm's leaves are full size long before its trunk rises; a banana — a herb — is simply smaller, all of it)
    const palm = S.trunkFrom > 0, sizeK = palm ? clamp(0.45 + 0.55 * k / Math.max(0.05, S.trunkFrom), 0.45, 1) : 0.3 + 0.7 * k, stemK = palm ? clamp((k - S.trunkFrom) / (1 - S.trunkFrom), 0, 1) : k;
    const nF = Math.max(3, Math.round(S.fronds * (0.5 + 0.5 * k))), nD = k > 0.45 ? Math.round(S.dead * (S.deadK == null ? 1 : S.deadK)) : 0, L0 = S.len * sizeK * Hm / SP[sp].H, green = lin(S.green), old = lin(S.old), dry = lin(S.dry);
    const f = Hm / SP[sp].H, nF0 = nF, nD0 = nD;
    // ONE stem and its crown, into N. q: { bx, by (its foot), la (the way it leans; null: any), lean (× its lean), rk (× its girth), nF, nD (its
    //   leaves, its dry ones), si (which stem) }; lk: × the leaves' length — a stemless plant's leaves alone make its height
    const stem = (N, R, stemH, lk, q) => {
      const n0 = N.length, CU = q.culm ? S.culm : null, la = q.la == null ? R() * 6.283 : q.la, sr = (CU ? CU.r : S.stem.r * (palm ? 1 : 0.35 + 0.65 * k)) * f * q.rk, nF = q.nF, nD = q.nD;
      // (a GRASS — `grass`: a tiller is a stemless shoot of blades, a CULM `q.culm` a thin jointed stem with its leaves along it and its head on top;
      //  floor: how near the ground a blade may lie; ox, oy: the way the whole shoot leans out of its tuft)
      const ZF = S.floor == null ? 0.03 : S.floor, RS = CU && CU.rise ? CU.rise : S.rise, RK = CU ? 2 : S.ranks, OX = q.ox || 0, OY = q.oy || 0, swt = S.grass ? lin(CU ? CU.color || S.stalk || S.green : S.sheath || S.green) : undefined;
      let fans = 0;
      const push = (n) => { n.i = N.length; n.main = -1; n.lat = []; N.push(n); if (n.parent >= 0) { const p = N[n.parent]; if (n.order === p.order && p.main < 0) p.main = n.i; else p.lat.push(n.i); } return n; };
      const ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
      // the stem: a little out of plumb (it leans more the higher it goes), stout at the foot; in the crown — its top `cz`, where the leaves
      // leave — it narrows to the bud (the one growing point): what is seen there is the leaves' bases, not the stem
      const cz = CU ? stemH * 0.06 : Math.min(stemH * 0.6, S.crown * sizeK * f), zb = stemH - cz;
      // (a BRANCH of a forked stem: from its parent's top — bz, `parent` — tilted `tilt` ° out of plumb the way `la`; head 0: it bears no crown)
      const tl = Math.tan((q.tilt || 0) * D), bz = q.bz || 0, isBr = q.parent != null;
      const prof = (u) => { const P = S.stem.profile; if (!P || isBr) return 1; let i = 1; while (i < P.length - 1 && P[i][0] < u) i++; const a = P[i - 1], b = P[i]; return lerp(a[1], b[1], ss((u - a[0]) / Math.max(1e-6, b[0] - a[0]))); };
      const ax = (z) => {
        const u = clamp(z / Math.max(stemH, 1e-6), 0, 1), off = S.stem.lean * q.lean * Hm * Math.pow(u, 1.7) * stemK + (CU ? (CU.nod || 0) * stemH * u * u * u : 0), bud = q.head === 0 || CU ? 1 : z > zb ? 1 - (S.stem.bud == null ? 0.68 : S.stem.bud) * Math.pow((z - zb) / Math.max(cz, 1e-6), 1.6) : 1;
        const o2 = off + tl * z;
        return { x: q.bx + Math.cos(la) * o2, y: q.by + Math.sin(la) * o2, z: bz + z - (CU ? (CU.nod || 0) * stemH * 0.5 * u * u * u * u : 0), r: sr * (isBr ? lerp(1, 0.86, u) : CU ? lerp(1, CU.taper == null ? 0.45 : CU.taper, u) : (1 + S.stem.swell * Math.exp(-z / (0.35 + 0.05 * Hm))) * lerp(1, S.stem.taper, u) * prof(u)) * bud };
      };
      // (ring: every fallen leaf left a scar round the stem — a ridge a ring, the stem's nodes two a ring)
      const zs = [], RD = CU ? (CU.knot == null ? 0.1 : CU.knot) : S.ring ? S.ring[1] : 0, rg = CU ? (CU.joint || 0) * f / 2 : S.ring && stemK > 0 ? S.ring[0] * f / 2 : 0, step = rg || clamp(stemH / 14, CU ? 0.03 : 0.12, 0.3);   // (a culm's joints: a ridge each)
      for (let z = 0; z < zb - step * 0.5; z += step) zs.push(z);
      if (!zs.length) zs.push(0);
      for (let i = zs[0] === 0 && zb < 1e-6 ? 1 : 0; i <= 6; i++) zs.push(zb + cz * i / 6);
      if (isBr && zs[0] === 0 && zs.length > 1) zs.shift();   // (a branch starts where its parent ends: no second node there)
      zs.forEach((z, i) => {
        const c = ax(z), p = i ? N[n0 + i - 1] : null, ring = rg && z < zb ? (i % 2 ? 1 + RD : 1 - RD * 0.4) : 1;
        const p0 = p || (isBr ? N[q.parent] : null);
        push({ x: c.x, y: c.y, z: c.z, r: c.r * ring, parent: i ? n0 + i - 1 : isBr ? q.parent : -1, order: 0, born: 0, q: 1, d: p0 ? nrm(c.x - p0.x, c.y - p0.y, c.z - p0.z) : { x: 0, y: 0, z: 1 }, wt: swt });
      });
      const ns = zs.length - 1, top = N[n0 + ns], lean = top.d;
      const at = (z) => { z = clamp(z, 0, stemH); const c = ax(z); let b = 0; for (let i = 1; i <= ns; i++) if (Math.abs(zs[i] - z) < Math.abs(zs[b] - z)) b = i; c.n = N[n0 + b]; return c; };
      // the crown: a spiral of leaves, the youngest (j = 0) upright at the tip; the dry ones below, hanging. A leaf = ONE organ from the stem
      // out: its BASE clasps the stem (a sheath: wide, thin, bent round it — `sw` half width, `st` half thickness, `wrap` 1 / the radius
      // it bends round), runs up it to where the leaf lets go, and there — still as wide as the base — turns out over `turn` metres into
      // the stalk and narrows fast to the midrib (keeled below, flat above). So the crown's top is made of the leaves' own bases,
      // overlapping in their spiral, the oldest outermost and lowest — as a palm's is (docs/ROADMAP-trees-hires.md §6f)
      const sheath = lin(S.sheath || '#8a7a5c'), stalk = lin(S.stalk || S.green), B0 = S.base || [0, 0, 0], up = { x: 0, y: 0, z: 1 };
      let az = R() * 6.283, zTop = top.z, fanN = null;
      for (let j = 0; j < nF + nD; j++) {
        const dead = j >= nF, t = dead ? 1 : nF > 1 ? j / (nF - 1) : 0, spear = !dead && j === 0 && k > 0.3 ? S.spear : null;   // (the newest leaf: still shut — a spear, a banana's rolled one)
        const L = L0 * (lk || 1) * (dead ? 0.8 : spear ? 0.62 : 0.5 + 0.5 * Math.min(1, 0.25 + t * 3.2)) * (0.9 + 0.2 * R()) * (S.vary ? 1 + S.vary * (R() - 0.5) * 2 : 1) * (CU ? CU.leafK || 0.6 : 1); az += RK ? 6.283 / RK + 0.03 + (R() - 0.5) * (S.grass ? 0.9 : 0.1) : GOLD + (R() - 0.5) * 0.3;
        // (a fan leaf: the axis is its stalk — and the costa, where the stalk runs on into the blade; the blade hangs from the stalk's end)
        const FN = S.fan, Rb = FN ? L * (1 - S.petiole) : 0, Lx = FN ? L * S.petiole + (FN.costa || 0) * Rb : L, rn = (() => { const v = Math.sin((j + 1 + q.si * 37) * 12.9898 + (seed | 0) * 78.233) * 43758.5453; return v - Math.floor(v); })();
        const ox = Math.cos(az), oy = Math.sin(az), inw = { x: -ox, y: -oy, z: 0 }, zi = CU ? Math.max(ZF, stemH * lerp(1 - (CU.bare == null ? 0.35 : CU.bare), CU.low == null ? 0.12 : CU.low, t)) : Math.max(ZF, stemH - (dead ? 1.12 * cz + (S.skirt ? (j - nF + 0.5) / nD * Math.min(S.skirt * f, zb * 0.8) : 0) : Math.pow(t, 1.3) * cz)), c0 = at(zi), gk = (dead ? 0.6 : 0.5 + 0.5 * Math.min(1, t * 3)) * f * sizeK;   // (a dry leaf's base has shrunk)
        const BW = B0[0] * gk, BT = B0[1] * gk, BL = Math.min(zi - 0.01, B0[2] * gk), off = (0.006 + 0.03 * t) * f, R0 = c0.r + off, hasB = BW > 0.01 && !spear, turn = (S.turn || 0.3) * f * sizeK;
        let pitch = (dead ? (S.skirt ? -74 - 10 * R() : S.grass ? 16 - 30 * R() : -52 - 22 * R()) : spear ? 88 : lerp(RS[0], RS[1], Math.pow(t, 1.25)) + (R() - 0.5) * 12) * D; const n = Math.max(6, Math.round(Lx / clamp(Lx / 24, 0.06, 0.16))), sg = Lx / n, hs = FN ? Math.max(2, Math.min(n, Math.round(n * L * S.petiole / Lx))) : -1;
        const bend = S.arch * (dead ? 1.6 : spear ? 0.05 : 0.3 + 0.7 * t) * (0.85 + 0.3 * R()) / n, roll = (R() - 0.5) * 2 * S.twist * D * (dead ? 2 : spear ? 0 : 0.4 + 0.6 * t), sway = (R() - 0.5) * 0.5 * (spear ? 0.1 : 1), ph = R() * 6.283;
        const hang = dead ? 78 : spear ? -84 : lerp(S.hang[0], S.hang[1], Math.pow(t, 0.8)) + (R() - 0.5) * 10, tint = dead ? mix(dry, [dry[0] * 0.6, dry[1] * 0.6, dry[2] * 0.6], R()) : t > 0.82 ? mix(green, old, (t - 0.82) / 0.18 * (0.5 + 0.5 * R())) : null;
        const wcol = dead ? tint : mix(sheath, dry, clamp((t - 0.55) / 0.45, 0, 1) * (S.shaft ? 0.1 : 0.7)), scol = tint || stalk;   // (the base's colour: the older the browner; the stalk's past it)
        let p = c0.n;
        if (hasB && BL > 0.03) for (const [fz, kw, kt] of [[1, 0.7, 0.45], [0.5, 1, 0.8]]) {
          const c = at(zi - BL * fz), rr = c.r + off * (S.shaft ? (fz === 1 ? 0.1 : 1 + S.shaft) : 1); if (fz === 1) p = c.n;   // (a crownshaft: its foot flush on the stem, its middle standing off — the column swells above its foot)
          p = push({ x: c.x + ox * rr, y: c.y + oy * rr, z: c.z, r: Math.sqrt(BW * kw * BT * kt), parent: p.i, order: 1, born: Y - 1, q: 1, d: up, ls: 0, fn: inw, la: 0, lb: 0, sw: BW * kw, st: BT * kt, wrap: 1 / rr, wt: wcol, dead: dead ? 1 : 0 });
        }
        let x = c0.x + ox * (hasB ? R0 : c0.r * 0.7), y = c0.y + oy * (hasB ? R0 : c0.r * 0.7), z = c0.z, tA = 0, tB = 0;
        if (hasB) p = push({ x, y, z, r: Math.sqrt(BW * 0.9 * BT), parent: p.i, order: 1, born: Y - 1, q: 1, d: up, ls: 0, fn: inw, la: 0, lb: 0, sw: BW * 0.9, st: BT, wrap: 1 / R0, wt: wcol, dead: dead ? 1 : 0 });
        for (let s2 = 1; s2 <= n; s2++) {
          const s = s2 / n, dist = s * Lx, a2 = az + sway * s * s + 0.06 * Math.sin(ph + s * 5); pitch = Math.max(-86 * D, pitch - bend * (0.35 + 1.3 * s) - (FN && s2 > hs ? (FN.curl || 0) * 4 / (n - hs) : 0));
          const pe = hasB ? lerp(90 * D, pitch, ss(dist / turn)) : pitch;   // (it leaves the stem along it, then turns out)
          const d = nrm(Math.cos(pe) * Math.cos(a2) + lean.x * 0.3 * (1 - s) + OX, Math.cos(pe) * Math.sin(a2) + lean.y * 0.3 * (1 - s) + OY, Math.sin(pe)), side = nrm(-Math.sin(a2), Math.cos(a2), 0);
          x += d.x * sg; y += d.y * sg; z += d.z * sg; if (z < ZF) z = ZF;
          let fn = crs(side, d); fn = nrm(-fn.x, -fn.y, -fn.z); if (fn.z < 0 && !dead && pe > -60 * D) fn = nrm(-fn.x, -fn.y, -fn.z);
          const rl = roll * s, q = crs(d, fn); fn = nrm(fn.x * Math.cos(rl) + q.x * Math.sin(rl), fn.y * Math.cos(rl) + q.y * Math.sin(rl), fn.z * Math.cos(rl) + q.z * Math.sin(rl));
          const sb = (s - S.petiole) / (1 - S.petiole), ls = FN || S.pinna || spear === 'roll' || sb <= 0 ? 0 : OUT[S.outline](sb) * sizeK * (dead ? 0.45 + 0.4 * R() : spear ? 0.5 : S.outline === 'paddle' ? (R() < 0.07 * (0.3 + t) * (S.tear == null ? 1 : S.tear) ? 0.72 + 0.2 * R() : 0.96 + 0.08 * R()) : S.outline === 'sword' ? 1 : 0.92 + 0.16 * R());
          // (a paddle tears along its veins: from a tear on, that side's piece hangs its own way — the older the leaf, the more)
          if (S.outline === 'paddle' && !dead && !spear && sb > 0) { const tk = S.tear == null ? 1 : S.tear; if (R() < (0.08 + 0.3 * t) * tk) tA = (R() - 0.3) * 44 * (0.25 + t); if (R() < (0.08 + 0.3 * t) * tk) tB = (R() - 0.3) * 44 * (0.25 + t); }
          const rr = lerp(S.rachis[0], S.rachis[1], Math.pow(s, 0.8)) * (0.6 + 0.4 * sizeK) * (dead ? 0.7 : 1) * f * (spear === 'roll' ? 1.5 : 1), e1 = hasB ? Math.exp(-dist / (turn * 0.45)) : 0, e2 = hasB ? Math.exp(-dist / (turn * 1.3)) : 0;
          const sw = spear === 'roll' ? rr : rr * 1.2 + Math.max(0, BW * 0.9 - rr * 1.2) * e1, st = spear === 'roll' ? rr : rr * 0.8 + Math.max(0, BT - rr * 0.8) * e2, wrap = hasB && dist < turn ? (1 - dist / turn) / R0 : 0;   // (it narrows before it opens: no wings)
          p = push({ x, y, z, r: Math.sqrt(sw * st), parent: p.i, order: 1, born: Y - 1, q: 1, d, ls, fn, la: hang + tA + (dead ? (R() - 0.5) * 30 : 0), lb: hang + tB + (dead ? (R() - 0.5) * 30 : 0), tint, wt: dead ? tint : mix(wcol, scol, ss(dist / (turn * 2))), sw, st, wrap, dead: dead ? 1 : 0, ag: t, rn, sa: clamp(sb, 0, 1) });
          if (z > zTop) zTop = z;
          if (S.pinna && sb > 0 && !spear) {   // twice feathered: a pinna to one side, then the other — its own axis, hanging; the leaflets (wedges) go along it
            const sgn = s2 % 2 ? 1 : -1, PL = S.pinna.len * L * OUT.feather(sb) * (dead ? 0.6 : 1) * (0.85 + 0.3 * R()), m = 4; let pp = p, px = x, py = y, pz = z, pit2 = 0.25;
            for (let e = 1; e <= m; e++) {
              pit2 -= S.pinna.droop / m * (0.6 + 0.8 * e / m);
              const dd = nrm((side.x * sgn * 0.85 + d.x * 0.5) * Math.cos(pit2), (side.y * sgn * 0.85 + d.y * 0.5) * Math.cos(pit2), Math.sin(pit2));
              px += dd.x * PL / m; py += dd.y * PL / m; pz = Math.max(0.03, pz + dd.z * PL / m);
              let f3 = crs(dd, crs(up, dd)); f3 = nrm(f3.x, f3.y, f3.z); if (f3.z < 0) f3 = nrm(-f3.x, -f3.y, -f3.z);
              pp = push({ x: px, y: py, z: pz, r: rr * 0.45 * (1 - 0.5 * e / m), parent: pp.i, order: 2, born: Y - 1, q: 1, d: dd, ls: sizeK * (dead ? 0.6 : 0.9 + 0.2 * R()), fn: f3, la: hang, lb: hang, tint, wt: scol, dead: dead ? 1 : 0, ag: t, rn, sa: clamp(sb, 0, 1) });
            }
          }
          if (s2 === hs) {   // the hastula: the blade — it nods below the stalk's line by its weight; a young leaf is not yet fully open, a dry one hangs shut
            const nod = (FN.nod || 0) * D * (spear ? 0 : dead ? 0.3 : 0.4 + 0.6 * t), cn = Math.cos(nod), sn = Math.sin(nod), open = Math.min(1, t * 5);
            const f2 = nrm(d.x * cn - fn.x * sn, d.y * cn - fn.y * sn, d.z * cn - fn.z * sn), u2 = nrm(fn.x * cn + d.x * sn, fn.y * cn + d.y * sn, fn.z * cn + d.z * sn);
            fanN = p; fans++;
            p.fan = { R: Rb * (dead ? 0.85 : 1), span: FN.span * (dead ? 0.5 + 0.12 * rn : spear ? 0.07 : 0.55 + 0.45 * open), segs: FN.segs, split: FN.split, fold: dead ? 38 + 20 * rn : spear ? 0 : FN.fold * (1 + 1.2 * (1 - open)),
              tip: FN.tip * (dead ? 2.4 : spear ? 0 : 0.5 + 0.9 * t), pleat: FN.pleat * (spear ? 1.5 : dead ? 1.3 : 1), costa: (FN.costa || 0) * Rb, f: f2, u: u2, cs: [], t, rn, dead: dead ? 1 : 0, spear: spear ? 1 : 0, tint, r0: Math.max(sw, st), end: FN.end, ribs: FN.ribs };
            const top2 = z + Rb * Math.max(0.1, f2.z) * 0.95; if (top2 > zTop) zTop = top2;
          } else if (FN && s2 > hs) fanN.fan.cs.push(p.i);
        }
      }
      // (what else is on the stem — wood, coloured by `wt` / `tint`)
      const line = (from, pts, order, tint) => { let p = from, o = from; for (const q of pts) { const d = nrm(q.x - o.x, q.y - o.y, q.z - o.z); p = push({ x: q.x, y: q.y, z: q.z, r: q.r, parent: p.i, order, born: Y - 1, q: 1, d, ls: 0, tint }); o = q; } return p; };
      if (S.boots && zb > 0.25) {   // the old leaves' bases, cut: the same sheaths, a hand long, in the same spiral down the trunk — worn short towards the foot
        const bark = lin(S.bootCol || '#b0a488'); let a = R() * 6.283;
        for (let z = Math.max(0.1 * f, (S.bootFrom || 0) * zb); z < zb + cz * 0.12; z += S.boots * f * (1.6 - 0.6 * z / stemH)) {
          a += GOLD; const c = at(z), u2 = z / stemH, len = (0.09 + 0.15 * u2) * (0.8 + 0.4 * R()) * f, ox = Math.cos(a), oy = Math.sin(a), bw = S.bootW * f * (0.8 + 0.4 * R()), bt = bw * 0.36, k2 = 0.7 + 0.3 * R(), col = [bark[0] * k2, bark[1] * k2, bark[2] * k2];
          const side = { x: -oy, y: ox, z: 0 }; let p = c.n, o = null;
          [[0.97, -0.03 * f, 1, 0.6, 1 / c.r], [1 + 0.32 * len / c.r, len * 0.45, 0.92, 1, 0.6 / c.r], [1 + 0.64 * len / c.r, len * 0.82, 0.72, 0.85, 0]].forEach(([kr, dz, kw, kt, wr], i) => {
            const q = { x: c.x + ox * c.r * kr, y: c.y + oy * c.r * kr, z: Math.max(0.01, c.z + dz) }, d = o ? nrm(q.x - o.x, q.y - o.y, q.z - o.z) : nrm(ox * 0.5, oy * 0.5, 1); let fn = crs(side, d); fn = nrm(-fn.x, -fn.y, -fn.z);
            p = push({ x: q.x, y: q.y, z: q.z, r: Math.sqrt(bw * kw * bt * kt), parent: p.i, order: 1, born: 0, q: 1, d, ls: 0, fn, la: 0, lb: 0, sw: bw * kw, st: bt * kt, wrap: wr, wt: col, cut: i === 2 ? 1 : 0, boot: 1 }); o = q;
          });
        }
      }
      if (S.bears && S.fruit !== 0 && k >= 0.8 && stemH > 0.3) {
        const zc = Math.max(0.1, stemH - cz * 0.75);
        if (S.bears === 'nuts') {
          const g0 = lin('#86a03c'), g1 = lin('#a8904c'), nn = 5 + Math.floor(R() * 6);
          for (let i = 0; i < nn; i++) {
            const a = R() * 6.283, c = at(zc + (R() - 0.5) * 0.25 * f), ox = Math.cos(a), oy = Math.sin(a), sz = (0.85 + 0.3 * R()) * f, dn = nrm(ox * 0.45, oy * 0.45, -1), x0 = c.x + ox * (c.r + 0.16 * f), y0 = c.y + oy * (c.r + 0.16 * f), z0 = c.z - 0.03;
            const P = (d2, r) => ({ x: x0 + dn.x * d2 * sz, y: y0 + dn.y * d2 * sz, z: z0 + dn.z * d2 * sz, r: r * sz });
            line(c.n, [{ x: c.x + ox * c.r * 0.9, y: c.y + oy * c.r * 0.9, z: c.z, r: 0.016 * sz }, P(0, 0.018), P(0.05, 0.085), P(0.13, 0.118), P(0.22, 0.11), P(0.29, 0.05)], 1, mix(g0, g1, R()));
          }
        } else if (S.bears === 'dates') {
          const stk = lin('#c49632'), ripe = lin('#a85e1e'), nb = 4 + Math.floor(R() * 4);
          for (let i = 0; i < nb; i++) {
            const a = R() * 6.283, c = at(zc + R() * 0.2 * f), ox = Math.cos(a), oy = Math.sin(a), L = (1.1 + 0.5 * R()) * f, pts = []; let pit = (40 + 20 * R()) * D, x = c.x + ox * c.r * 0.9, y = c.y + oy * c.r * 0.9, z = c.z;
            for (let j = 1; j <= 8; j++) { pit -= (0.12 + 0.2 * j / 8); x += Math.cos(pit) * ox * L / 8; y += Math.cos(pit) * oy * L / 8; z += Math.sin(pit) * L / 8; pts.push({ x, y, z, r: lerp(0.02, 0.011, j / 8) * f }); }
            const p = line(c.n, pts, 1, stk), col = mix(stk, ripe, 0.4 + 0.6 * R());
            for (let j = 4; j <= 7; j++) for (let s2 = 0; s2 < 12; s2++) {   // (the strands the dates hang on, a brush at the stalk's end)
              const o = N[p.i - (7 - j)], b = R() * 6.283, sl = (0.35 + 0.4 * R()) * f, sp2 = 0.12 + 0.1 * R();
              line(o, [{ x: o.x + Math.cos(b) * sp2 * sl * 0.5, y: o.y + Math.sin(b) * sp2 * sl * 0.5, z: o.z - sl * 0.3, r: 0.008 * f }, { x: o.x + Math.cos(b) * sp2 * sl, y: o.y + Math.sin(b) * sp2 * sl, z: o.z - sl * 0.66, r: 0.0085 * f }, { x: o.x + Math.cos(b) * sp2 * sl * 1.1, y: o.y + Math.sin(b) * sp2 * sl * 1.1, z: o.z - sl, r: 0.007 * f }], 2, col);
            }
          }
        } else if (S.bears === 'hands' && k >= 0.9) {
          const a = R() * 6.283, ox = Math.cos(a), oy = Math.sin(a), gs = lin('#7d9c3a'), g0 = lin('#8cb03a'), g1 = lin('#d6c244'), bud = lin('#5c2848'), pts = [], n0 = 12, L = 1.05 * f, c = at(zb + cz * 0.5); let pit = 62 * D, x = c.x + ox * c.r, y = c.y + oy * c.r, z = c.z;
          for (let j = 1; j <= n0; j++) { pit = Math.max(-84 * D, pit - 0.5 * (j < 7 ? 1 : 0.25)); x += Math.cos(pit) * ox * L / n0; y += Math.cos(pit) * oy * L / n0; z += Math.sin(pit) * L / n0; pts.push({ x, y, z, r: lerp(0.026, 0.017, j / n0) * f }); }
          const e = line(c.n, pts, 1, gs), i0 = e.i - n0 + 1;
          for (let j = 5; j <= 10; j++) {   // the hands: fingers in a ring, out and up against their weight
            const o = N[i0 + j], nf = 7 + Math.floor(R() * 3), b0 = R() * 6.283, col = mix(g0, g1, clamp((10 - j) / 6 * 0.5 + (R() - 0.5) * 0.2, 0, 1));
            for (let q = 0; q < nf; q++) {
              const b = b0 + q / nf * 6.283, cx = Math.cos(b), cy = Math.sin(b), fl = (0.13 + 0.04 * R()) * f, h = (R() - 0.5) * 0.03 * f;
              line(o, [{ x: o.x + cx * 0.03 * f, y: o.y + cy * 0.03 * f, z: o.z + h, r: 0.011 * f }, { x: o.x + cx * (0.03 * f + fl * 0.45), y: o.y + cy * (0.03 * f + fl * 0.45), z: o.z + h + fl * 0.12, r: 0.019 * f }, { x: o.x + cx * (0.03 * f + fl * 0.72), y: o.y + cy * (0.03 * f + fl * 0.72), z: o.z + h + fl * 0.45, r: 0.019 * f }, { x: o.x + cx * (0.03 * f + fl * 0.8), y: o.y + cy * (0.03 * f + fl * 0.8), z: o.z + h + fl * 0.85, r: 0.013 * f }], 2, col);
            }
          }
          line(e, [{ x: e.x, y: e.y, z: e.z - 0.05 * f, r: 0.03 * f }, { x: e.x, y: e.y, z: e.z - 0.11 * f, r: 0.048 * f }, { x: e.x, y: e.y, z: e.z - 0.18 * f, r: 0.04 * f }, { x: e.x, y: e.y, z: e.z - 0.25 * f, r: 0.012 * f }], 1, bud);
        }
      }
      // a grass's HEAD on its culm (S.head — docs/ROADMAP-trees-hires.md §6m), wood coloured by its node: 'spike' — a dense cylinder (timothy, a
      // cattail's; `awns`: a bottlebrush; `tip` [length, radius]: the thin spike above a cattail's); 'panicle' — an axis, branches in whorls
      // (the longest lowest), a spikelet on each (`hang`: nodding; `dense`: one more half way; `hairs`: a plume's silk); 'rays' — a papyrus's
      // mop. `at`: it leaves the stem's side that share of the way up (a rush's). All sizes metres at the species' own height.
      const HD = CU && S.head && S.flower !== 0 ? S.head : null;
      if (HD) {
        const hc = lin(HD.color), hd = lin(HD.deep || HD.color), sc = lin(HD.stalk || CU.color || S.green), g = f * q.rk * (0.8 + 0.4 * R()), HL = HD.len * g, o = HD.at ? at(stemH * HD.at).n : top;
        const a = HD.at ? nrm(Math.cos(la) * 0.8, Math.sin(la) * 0.8, 0.6) : nrm(lean.x, lean.y, lean.z), u0 = nrm(-a.y + 1e-4, a.x, 0), w0 = crs(a, u0);
        const rad = (th) => ({ x: u0.x * Math.cos(th) + w0.x * Math.sin(th), y: u0.y * Math.cos(th) + w0.y * Math.sin(th), z: u0.z * Math.cos(th) + w0.z * Math.sin(th) });
        const P = (b, dr, len, r) => { const pt = { x: b.x + dr.x * len, y: b.y + dr.y * len, z: Math.max(ZF, b.z + dr.z * len), r }; if (pt.z > zTop) zTop = pt.z; return pt; };
        if (HD.kind === 'spike') {
          const n = HD.segs || 6, pts = []; let dir = a, b = o;
          for (let i = 1; i <= n; i++) { const s2 = i / n; dir = nrm(dir.x, dir.y, dir.z - (HD.nod || 0) / n); b = P(b, dir, HL / n, Math.max(0.0003, HD.r * g * Math.pow(Math.sin(Math.PI * (0.03 + 0.94 * s2)), HD.shape || 0.5))); pts.push(b); }
          pts.push(P(b, dir, HD.r * g * 0.7, 0.0003));
          const i0 = N.length, e = line(o, pts, 1, hc); let ph = R() * 6.283;
          for (let j = 0; j < (HD.awns || 0); j++) {
            ph += GOLD; const c = N[i0 + Math.min(n - 1, Math.floor(R() * n))], rd = rad(ph), dr = nrm(rd.x + a.x * 0.6, rd.y + a.y * 0.6, rd.z + a.z * 0.6), al = (HD.awnLen || 0.01) * g * (0.7 + 0.6 * R());
            line(c, [P({ x: c.x + rd.x * c.r * 0.6, y: c.y + rd.y * c.r * 0.6, z: c.z + rd.z * c.r * 0.6 }, dr, al, 0.00025)], 2, R() < 0.6 ? hc : hd);
          }
          if (HD.tip) line(e, [P(e, dir, HD.tip[0] * g * 0.5, HD.tip[1] * g), P(e, dir, HD.tip[0] * g, HD.tip[1] * g * 0.4)], 1, sc);
        } else if (HD.kind === 'panicle') {
          const lv = HD.levels, per = HD.per || 1, spr = (HD.spread == null ? 45 : HD.spread) * D, sl = (HD.spikelet ? HD.spikelet[0] : 0) * g, sr2 = (HD.spikelet ? HD.spikelet[1] : 0) * g, hr = HD.hairs || 0, dp = HD.droop || 0;
          let dir = a, b = o, pa = o, ph = R() * 6.283;
          for (let i = 1; i <= lv; i++) {
            const s2 = i / lv; dir = nrm(dir.x, dir.y, dir.z - (HD.nod || 0) / lv * (0.4 + 1.2 * s2)); const pt = P(b, dir, HL / lv, Math.max(0.00025, CU.r * g * 0.5 * (1 - 0.8 * s2))); pa = line(pa, [pt], 1, sc); b = pt;
            const bl = (HD.branch || 0.3) * HL * Math.pow(1 - 0.85 * (i - 1) / lv, HD.shape || 1);
            for (let c = 0; c < per; c++) {
              ph += per > 1 ? 6.283 / per + 0.4 : GOLD; const rd = rad(ph + (R() - 0.5) * 0.5), L2 = bl * (0.7 + 0.6 * R());
              let d2 = nrm(dir.x * Math.cos(spr) + rd.x * Math.sin(spr), dir.y * Math.cos(spr) + rd.y * Math.sin(spr), dir.z * Math.cos(spr) + rd.z * Math.sin(spr)), bb = pt, bp = pa; const ne = HD.fluff ? 3 : 2, fk2 = HD.fluff ? 0.6 + 0.8 * R() : 0;   // (a plume's branch: a feather — three parts, pointed)
              for (let e = 1; e <= ne; e++) {
                d2 = nrm(d2.x, d2.y, d2.z - dp * e / ne); const q2 = P(bb, d2, L2 / ne, 0.00022 * (1 + g)); bp = line(bp, [q2], 2, sc); bb = q2;
                // (`fluff`: a plume's silk as a soft blade along the branch — its half width × the species' blade's, the head's colour)
                if (HD.fluff) { const c2 = crs(d2, rd); Object.assign(bp, { ls: HD.fluff * fk2 * [0.85, 1, 0.06][e - 1], fn: nrm(c2.x + (R() - 0.5), c2.y + (R() - 0.5), c2.z + (R() - 0.5)), la: 24 * (R() - 0.5), lb: 24 * (R() - 0.5), tint: R() < 0.5 ? hc : hd, ag: 0, rn: R(), sa: 0.5, dead: 0, silk: 1 }); }
                for (let h = 0; h < hr; h++) { const hn = nrm(d2.x + (R() - 0.5) * 1.2, d2.y + (R() - 0.5) * 1.2, d2.z + (R() - 0.5) * 0.8 - dp * 0.6), hl = (HD.hairLen || 0.05) * g * (0.6 + 0.8 * R()), m = P(bb, hn, hl * 0.5, 0.0002); line(bp, [m, P(m, nrm(hn.x, hn.y, hn.z - 0.5), hl * 0.5, 0.00015)], 2, R() < 0.5 ? hc : hd); }
                if (sl > 0 && (e === ne || HD.dense)) { const dn = HD.hang ? nrm(d2.x * 0.3, d2.y * 0.3, -1) : d2, k2 = 0.8 + 0.4 * R(), m = P(bb, dn, sl * 0.45 * k2, sr2 * k2); line(bp, [m, P(m, dn, sl * 0.55 * k2, sr2 * 0.12)], 2, R() < 0.5 ? hc : hd); }
              }
            }
          }
        } else if (HD.kind === 'rays') {
          let ph = R() * 6.283;
          for (let j = 0; j < HD.n; j++) {
            ph += GOLD; const rd = rad(ph), el = (-15 + 95 * Math.pow(R(), 1.4)) * D, L2 = HL * (0.65 + 0.5 * R()); let dr = nrm(rd.x * Math.cos(el) + a.x * Math.sin(el), rd.y * Math.cos(el) + a.y * Math.sin(el), rd.z * Math.cos(el) + a.z * Math.sin(el)), b = o, pa = o;
            for (let e = 1; e <= 3; e++) { dr = nrm(dr.x, dr.y, dr.z - (HD.droop || 0) * e / 3); const pt = P(b, dr, L2 / 3, 0.0004 * g * (1.3 - 0.3 * e)); pa = line(pa, [pt], 2, e === 3 && HD.deep ? hd : hc); b = pt; }
          }
        }
      }
      return { zTop, fans, top };
    };
    const build = (stemH, lk) => {
      const N = [], R = PG().rng((seed | 0) * 7919 + sp.length * 31 + 5), CL = S.cluster;
      const BR = S.branch, lvN = BR && !CL ? (k >= 1 ? BR.levels : Math.floor(BR.levels * clamp((k - 0.25) / 0.75, 0, 1) + 1e-6)) : 0;
      if (lvN > 0) {   // a FORKED stem: the trunk bears no crown; each fork's branches lean out a little more (an umbrella); every last one a head
        const out = { N, zTop: 0, fans: 0, stems: 1, suckers: 0, fronds: 0, dry: 0, heads: 0 }, la0 = R() * 6.283; let si = 0;
        const fork = (top, lv, la, tilt, rk, len) => {
          const n = Math.max(1, Math.round(lerp(BR.n[0], BR.n[1], R())));
          for (let i = 0; i < n; i++) {
            const a = (lv === 1 ? la + i / n * 6.283 : la + (i - (n - 1) / 2) * (BR.fan || 1.3)) + (R() - 0.5) * 0.5, tl = Math.min(64, tilt * 0.55 + BR.angle * (0.8 + 0.4 * R())), last = lv >= lvN, L = len * (0.8 + 0.4 * R());
            const r = stem(N, R, Math.max(0.1 * f, L * Math.cos(tl * D)), lk, { bx: top.x, by: top.y, bz: top.z, parent: top.i, la: a, tilt: tl, lean: 0, rk, nF: last ? nF0 : 0, nD: last ? nD0 : 0, si: ++si, head: last ? 1 : 0 });
            if (last) { out.zTop = Math.max(out.zTop, r.zTop); out.fronds += nF0; out.dry += nD0; out.heads++; } else fork(r.top, lv + 1, a, tl, rk * (BR.rK || 0.75), len * (BR.lenK || 1));
          }
        };
        const r0 = stem(N, R, stemH, lk, { bx: 0, by: 0, la: la0, lean: 1, rk: 1, nF: 0, nD: 0, si: 0, head: 0 });
        fork(r0.top, 1, la0, 0, BR.rK || 0.75, BR.len * Hm * (0.5 + 0.5 * k));
        return out;
      }
      if (!CL) { const r = stem(N, R, stemH, lk, { bx: 0, by: 0, la: null, lean: 1, rk: 1, nF: nF0, nD: nD0, si: 0 }); return { N, zTop: r.zTop, fans: r.fans, stems: 1, suckers: 0, fronds: nF0, dry: nD0 }; }
      // a CLUSTERING palm: the oldest stem in the middle, the tallest; the younger round it (the golden angle apart, the later the farther
      // out and the shorter), leaning out for their light, with fewer leaves; suckers at the clump's foot: leaves, no stem yet
      // (a GRASS's tuft: its stems are the flowering CULMS — none when it is mown, `flower: 0`, or too young — its suckers the TILLERS, filling
      //  the tuft's foot, the outer ones leaning out; every tiller its own blades, the dry ones lying under them)
      const GR = !!S.grass, flw = GR && S.culm && S.flower !== 0 && k >= 0.45, spr0 = CL.spread * f * (0.4 + 0.6 * k);
      const ns = GR ? (flw ? Math.round(lerp(CL.stems[0], CL.stems[1], R()) * clamp(0.2 + 0.8 * k, 0.2, 1)) : 0) : Math.max(1, Math.round(lerp(CL.stems[0], CL.stems[1], R()) * clamp(0.2 + 0.8 * k, 0.2, 1))), nk = GR ? (CL.suckers ? Math.max(1, Math.round(CL.suckers * (0.75 + 0.5 * R()) * clamp(0.25 + 0.75 * k, 0.25, 1))) : 0) : k > 0.3 ? Math.round((CL.suckers || 0) * (0.5 + R())) : 0, out = { N, zTop: 0, fans: 0, stems: ns, suckers: nk, fronds: 0, dry: 0, culmTop: 0, leafTop: 0 };
      let a = R() * 6.283;
      for (let s = 0; s < ns + nk; s++) {
        const suck = s >= ns, u = ns > 1 ? s / (ns - 1) : 0, Rs = s ? PG().rng((seed | 0) * 7919 + sp.length * 31 + 5 + s * 977) : R;
        const hk = suck ? 0 : s ? Math.min(0.97, lerp(1, CL.h[0], Math.pow(u, 0.7)) * (0.82 + 0.3 * Rs())) : 1, rad = (suck ? (GR ? Math.sqrt(Rs()) : 0.55 + 0.6 * Rs()) : s ? Math.sqrt(s / ns) * (0.75 + 0.5 * Rs()) : 0.1) * spr0;
        a += GOLD + (Rs() - 0.5) * 0.5;
        const fk = suck ? 0.35 : 0.55 + 0.45 * hk, sx = GR ? (S.splay || 0) * rad / Math.max(1e-6, spr0) : 0;
        const nFs = GR ? (suck ? Math.max(2, Math.round(nF0 * (0.7 + 0.6 * Rs()))) : S.culm.leaves) : Math.max(3, Math.round(nF0 * fk)), nDs = GR ? (suck ? Math.round((CL.dry || 0) * nF0 * 2 * Rs()) : 0) : suck ? 0 : Math.round(nD0 * fk);
        const r = stem(N, Rs, suck ? (S.tiller || 0.04) * f : Math.max(0.1 * f, stemH * hk), lk * (suck ? (GR ? 0.75 + 0.5 * Rs() : 0.5 + 0.2 * Rs()) : 0.82 + 0.18 * hk),
          { bx: Math.cos(a) * rad, by: Math.sin(a) * rad, la: a + (Rs() - 0.5) * 0.9, lean: suck ? 0 : s ? 0.6 + 0.6 * hk : 0.35, rk: GR ? (suck ? 1 : 0.8 + 0.2 * hk) : suck ? 0.55 : 0.78 + 0.22 * hk, nF: nFs, nD: nDs, si: s, culm: GR && !suck, ox: Math.cos(a) * sx, oy: Math.sin(a) * sx });
        out.zTop = Math.max(out.zTop, r.zTop); out.fans += r.fans; out.fronds += nFs; out.dry += nDs; if (suck) out.leafTop = Math.max(out.leafTop, r.zTop); else out.culmTop = Math.max(out.culmTop, r.zTop);
      }
      return out;
    };
    // (the stem as high as lands the crown's top on the height asked for — at this age)
    const TK = S.trunk > 0 ? clamp(+S.trunk, 0.05, 20) : 1;   // (`trunk` of grow's `over`: the stem alone × this — the crown stays: an extra tall coconut palm, a stump of one; not a size the species grows to)
    const Ht = Hm * (palm ? clamp(0.3 + 0.7 * stemK + 0.25 * (1 - stemK) * k / Math.max(0.05, S.trunkFrom), 0.12, 1) : 0.3 + 0.7 * k), rise = build(0.4).zTop - 0.4, sMin = palm ? 0.25 : (S.stemMin == null ? 0.35 : S.stemMin) * Ht, lk = rise > Ht - sMin ? clamp((Ht - sMin) / rise, 0.3, 1) : 1, stemH = Math.max(sMin, Ht - rise * lk) * TK; let B = build(stemH, lk);
    { const got = B.zTop - stemH, want = Ht - stemH / TK; if (lk < 1 && got > 0 && Math.abs(got - want) > 0.02 * Ht) B = build(stemH, clamp(lk * want / got, 0.3, 1)); }   // (once more, now that the stem is known)
    // (a grass: its culms' heads reach the height asked for — `culm.top` × it: a cattail's stand below its leaves — and, where there are none
    //  or they stand lower, its blades do)
    if (S.grass) {
      const tc = S.culm && S.culm.top ? S.culm.top : 1; let sh = Ht * tc * 0.8, l2 = 1; B = build(sh, l2);
      for (let i = 0; i < 4; i++) {
        const ec = B.stems ? Ht * tc - B.culmTop : 0, lead = !B.stems || tc < 1 || B.leafTop > Ht * 1.02, el = lead && B.leafTop > 0 ? Ht / B.leafTop : 1;
        if (Math.abs(ec) < 0.01 * Ht && Math.abs(el - 1) < 0.01) break;
        sh = Math.max(0.05 * Ht, sh + ec); l2 *= el; B = build(sh, l2);
      }
      B.stemH = sh;
    }
    const N = B.N;
    let ends = 0; for (const n of N) if (n.main < 0 && !n.lat.length) ends++;
    T = { nodes: N, H: Hm, years: Y, natH: B.zTop, age, spots: [], LOD: null, form: true, frond: true, ends, fronds: B.fronds, dry: B.dry, stems: B.stems, suckers: B.suckers, heads: B.heads || 0, fans: B.fans, fan: !!S.fan, bears: S.bears && S.fruit !== 0 && k >= (S.bears === 'hands' ? 0.9 : 0.8) ? S.bears : null, stemH: +(B.stemH == null ? stemH : B.stemH).toFixed(2), grass: !!S.grass, culms: S.grass ? B.stems : 0, tillers: S.grass ? B.suckers : 0, ms: Date.now() - t0,
      p: { species: sp, kind: 'tree', H: Hm, years: Y, seed, seg: 0.02, twig: 0.012 / Hm, cut: 4, pipe: 2.2, leafMin: 0.1, leafYears: 3, flare: S.flare || 0, lobes: 0, look: 2 }, debug: { shade: { cell: 1, at: () => 0 } } };
    SK.set(key, T); if (SK.size > 48) SK.delete(SK.keys().next().value);
    return T;
  }

  // ── what a person tunes (the lab's panel; `over` of grow / TreeHires.build { grow }): [key, label, min, max, step, what it does]
  const PARAMS = {
    'Age': [
      ['trunk', 'Trunk (×)', 0.2, 4, 0.05, 'The stem alone longer or shorter than the species grows it — the crown stays as it is: an extra tall coconut palm. Type any value.'],
      ['age', 'Age (years)', 0.2, 80, 0.1, 'The same plant younger or older: a palm is a rosette before its trunk rises; a banana is small, with few leaves.'],
      ['deadK', 'Dry leaves (×)', 0, 3, 0.25, 'The dead leaves left hanging under the crown: 0 = a tidied plant.'],
      ['fruit', 'Fruit', 0, 1, 1, 'Dates, coconuts, a banana bunch with its bud — once the plant is grown; 0 = none.'],
    ],
    'Crown': [
      ['fronds', 'Leaves', 3, 60, 1, 'Living leaves in the crown.'],
      ['len', 'Leaf length (m)', 0.5, 7, 0.1, 'The whole leaf, petiole and blade.'],
      ['arch', 'Arch', 0, 2.5, 0.05, 'How far a leaf bends over along its length; the oldest most.'],
      ['twist', 'Twist (°)', 0, 60, 1, 'A leaf rolls about its own axis by up to this.'],
      ['tear', 'Tears (×)', 0, 3, 0.05, 'A paddle leaf torn along its veins by the wind (a banana, a bird of paradise): 0 = whole blades.'],
      ['crown', 'Crown length (m)', 0.1, 2, 0.05, 'The top of the stem the leaves leave from.'],
    ],
  };
  // (a fan palm's blade: its own group in place of the paddle's tears)
  const FANP = [
    ['span', 'Span (°)', 120, 340, 5, 'How far round the blade opens — a windmill palm\'s is almost a full circle.'],
    ['split', 'Split', 0.1, 0.85, 0.05, 'The share of a segment that is free of its neighbours: deep splits = a ragged, airy fan.'],
    ['tipDroop', 'Hanging ends', 0, 1.2, 0.05, 'How far the free ends hang by their weight (the oldest leaves most): a Chinese fan palm\'s fountain.'],
    ['fold', 'Fold (°)', 0, 45, 1, 'The outer segments stand up by this: a cupped blade.'],
  ], FANK = { span: 'span', split: 'split', tipDroop: 'tip', fold: 'fold' };
  const paramsOf = (sp) => (SP[sp].fan ? { 'Age': PARAMS['Age'], 'Crown': PARAMS['Crown'].filter((q) => q[0] !== 'tear'), 'Fan blade': FANP } : PARAMS);
  const habit = (sp) => { const S = SP[sp], o = {}, PR = paramsOf(sp); for (const g in PR) for (const [k] of PR[g]) o[k] = k === 'age' ? S.years : k === 'deadK' || k === 'fruit' || k === 'trunk' ? 1 : k === 'tear' ? (S.tear == null ? 1 : S.tear) : FANK[k] && S.fan ? S.fan[FANK[k]] : S[k]; return o; };

  const api = { SPECIES: SP, GRASSES, PARAMS, paramsOf, habit, covers, grow, OUT, V: 1 };
  root.FrondForm = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
