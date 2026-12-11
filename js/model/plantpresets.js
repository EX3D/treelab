/* ─── model/plantpresets.js — the annual grower's plants as DATA: habits (broadleaf, conifer, palm, shrub, hedge, weeping, columnar, umbrella, bamboo) and a preset per species. window.PlantPresets
 *
 *   docs/ROADMAP-treegen.md §10. One engine (plantgrow.js), these are only its parameters. A preset names its habit in `from` and changes what differs.
 *   Lengths × H unless named in metres; angles in degrees; times in years. The meaning of every key: plantgrow.js › DEF.
 *   Botany used (the habit, not any one tree): Hallé–Oldeman architecture (excurrent / decurrent, orthotropic / plagiotropic, sympodial forks),
 *   phyllotaxis (spiral 137.5°, decussate, whorled, distichous), Palubicki 2009 (λ apical control, shade shedding).
 */
(function (root) {
  'use strict';
  const HABITS = {
    // a broad crown that loses its leader with age (decurrent): spiral buds, laterals spreading, the shaded inside shed
    broadleaf: { kind: 'tree', H: 15, years: 60, seg: 1 / 52, lambda: 0.54, lambda1: 0.46, trunkL: 0.72, trunkL1: 0.5, reachPath: 1.15, ang: 46, up0: 0.4, up: 0.18, plagio: 0.12, gnarl: 0.14, flare: 0.6, lobes: 5, sag: 1, leaves: 6, leaf: 0.03, leafYears: 2 },
    // excurrent: one leader with strong apical control, a whorl of plagiotropic limbs a year, flat sprays (distichous), needles kept for years
    conifer: { kind: 'tree', H: 20, years: 60, seg: 1 / 80, phyllo: 'whorl', whorl: 5, inter: 0.18, disti: true, lambda: 0.62, lambda1: 0.58, trunkL: 0.86, trunkL1: 0.8, ang: 72, up0: 0.9, up: 0.02, plagio: 0.65, wLight: 0.3, gnarl: 0.06,
      shed: 0.03, excurrent: 0.3, share: true, leafYears: 6, leafMin: 0.06, leafInner: 0.8, leaves: 11, leaf: 0.05, pipe: 2.5, twig: 0.0009, flare: 0.35, lobes: 3, sag: 1.2, cone: 85, alpha: 2.4, vmax: 100,
      maxShoot: 2, capK: 1, reachPath: 1.15, latK: 0.85, latSeg: 0.6, stand: 0.4 },
    // one apical meristem, never branching: a trunk that leans and straightens by light, a crown of fronds by phyllotaxis, scars of the fallen ones
    palm: { kind: 'palm', H: 14, years: 60, seg: 1 / 50, r0: 0.016, perYear: 12, frondLife: 2.8, frondLen: 0.3, frondSeg: 9, rise: 62, droop: 55, curl: 0.5, leaflets: 7, leaf: 0.05,
      lean: 0.35, up0: 0.07, wLight: 0.4, estab: 6, twig: 0.0012, flare: 0.25, lobes: 0, swell: 0.18, shaft: 0, scar: 0.05, pipe: 2 },
    // many stems from the base, suckers every year, no bole
    shrub: { kind: 'tree', H: 1.8, years: 14, seg: 1 / 22, stems: 5, clump: 0.12, sucker: 0.35, lambda: 0.42, lambda1: 0.4, ang: 42, up0: 0.35, up: 0.22, plagio: 0.1, gnarl: 0.2,
      shed: 0.12, flare: 0, lobes: 0, sag: 1.6, sag0: true, leaves: 6, leaf: 0.06, twig: 0.0035, pipe: 2.3, maxShoot: 3, alpha: 2.2, mature: 8, vmax: 140 },
    // a shrub sheared to a box once a year: cut tips wake the buds below them → a dense skin
    hedge: { from: 'shrub', H: 1.6, years: 12, stems: 6, clump: 0.22, sucker: 0.5, clip: { w: 0.75, d: 0.45, h: 0.92 }, lambda: 0.35, up0: 0.5, up: 0.3, leaves: 7, leaf: 0.05 },
    // pendulous: laterals arch out and their shoots hang (positive gravitropism from order 2)
    weeping: { from: 'broadleaf', H: 12, lambda: 0.48, lambda1: 0.44, ang: 50, up: 0.18, weep: 0.55, weepFrom: 2, sag: 1.8, plagio: 0, leafYears: 1, leaf: 0.024, leaves: 7 },
    // fastigiate: narrow angles, laterals turning up with the leader
    columnar: { from: 'broadleaf', H: 22, seg: 1 / 80, lambda: 0.55, lambda1: 0.52, ang: 18, up0: 0.9, up: 0.55, plagio: 0, gnarl: 0.08, sag: 0.3, leaf: 0.026, leaves: 12, leafYears: 3, leafInner: 0.8, shed: 0.05, excurrent: 0.22, latK: 1.2, vmax: 160 },   // (limbs packed in the column: shade-tolerant, or they all shed)
    // sympodial forks and a capped leader: a flat-topped, spreading crown on a clean bole
    umbrella: { from: 'broadleaf', H: 12, lambda: 0.4, lambda1: 0.36, fork: 0.3, ang: 38, up0: 0.45, up: 0.35, plagio: 0.15, shed: 0.18, gnarl: 0.18, capK: 0.05 },
    // a clump of culms: each culm shoots to its full height in its first year and never thickens; branches at its upper nodes; culms die after some years
    bamboo: { kind: 'bamboo', H: 8, years: 14, seg: 1 / 45, culms: 3, culmLife: 8, clump: 0.12, r0: 0.0055, lambda: 0.5, lambda1: 0.5, ang: 55, up: 0.05, plagio: 0.3, maxShoot: 2, budLife: 3,
      shed: 0.12, sag: 2.2, sag0: true, leafYears: 2, leaves: 5, leaf: 0.045, twig: 0.0012, flare: 0, lobes: 0, alpha: 2, vmax: 200 }
  };
  const SPECIES = {
    // the app's 13 (js/model/tree.js SPECIES), by habit
    maple:     { from: 'broadleaf', stand: 0.45, H: 14, phyllo: 'opposite', vmax: 75, lambda: 0.52, lambda1: 0.47, ang: 42, up: 0.12 },
    oak:       { from: 'broadleaf', stand: 0.45, H: 15, lambda: 0.52, lambda1: 0.42, ang: 56, up: 0.06, plagio: 0.3, gnarl: 0.26, fork: 0.06, flare: 0.8, lobes: 6, pipe: 2.3 },
    ash:       { from: 'broadleaf', stand: 0.7, excurrent: 0.6, H: 18, phyllo: 'opposite', lambda: 0.6, lambda1: 0.52, ang: 34, up: 0.22, plagio: 0.05, leaf: 0.026 },
    birch:     { from: 'broadleaf', H: 13, lambda: 0.62, lambda1: 0.42, stand: 0.8, excurrent: 0.35, ang: 32, up: 0.14, weep: 0.22, weepFrom: 3, sag: 1.6, leaf: 0.022, flare: 0.25, lobes: 4 },
    beech:     { from: 'broadleaf', stand: 0.7, excurrent: 0.6, H: 20, disti: true, lambda: 0.55, lambda1: 0.48, ang: 50, plagio: 0.35, up: 0.06, shed: 0.18, leaf: 0.026 },
    poplar:    { from: 'columnar', ang: 22, latK: 1.5, excurrent: 0.25 },   // (seed-robust 2026-12-06: dev/treegen-lab/robust.js — 10 of 12 seeds were a bare stick)
    willow:    { from: 'weeping' },
    pine:      { from: 'conifer', H: 16, weep: 0, sag: 1, ang: 65, excurrent: 0.24, coneK: 12, stand: 0, latSeg: 1, whorl: 4, plagio: 0.5, up: 0.08, leaf: 0.034, leafYears: 3, leafMin: 0.06, vmax: 90, lambda: 0.62, lambda1: 0.58, inter: 0.18, shed: 0.03, flare: 0.35, lobes: 4 },   // (a cone: the app's pine; the stone-pine umbrella was this until 2026-12-06)
    scotspine: { from: 'umbrella', H: 21, vmax: 80, lambda: 0.62, lambda1: 0.34, excurrent: 0.8, phyllo: 'whorl', whorl: 4, inter: 0.1, ang: 40, fork: 0, leafYears: 3, leafMin: 0.08, leaf: 0.034, twig: 0.0009, flare: 0.35, lobes: 4, shed: 0.22, gnarl: 0.14, stand: 1, standTop: 0.7 },   // (an old Scots pine: the stand shed the lower limbs — a tall bole under an irregular, high crown)
    spruce:    { from: 'conifer', H: 24, weep: 0.18, weepFrom: 2, sag: 1.5, ang: 78, excurrent: 0.22, coneK: 12, stand: 0, latSeg: 1, vmax: 160, shadeK: 0.15 },   // (open-grown: a drooping cone; vmax + less self-shade keep ~120 live limbs, was 53 — dev/treegen-lab/branching.js)
    fir:       { from: 'conifer', H: 20, whorl: 4, inter: 0.22, ang: 68, plagio: 0.68, leafYears: 8, leafMin: 0.02, lambda: 0.77, lambda1: 0.75, trunkL1: 0.86, shadeK: 0.36, stand: 0, sag: 1.14, sagMax: 0.15, latK: 0.85, latSeg: 0.6, excurrent: 0.22, coneK: 12, leaves: 11, leaf: 0.057 },   // (tuned against fir_tree_01 a–c: tune.js)
    larch:     { from: 'conifer', H: 20, excurrent: 0.22, coneK: 12, stand: 0, latSeg: 0.9, whorl: 4, inter: 0.3, ang: 70, plagio: 0.45, weep: 0.2, weepFrom: 2, leafYears: 1, leafMin: 0.1 },
    shrub:     { from: 'shrub' },
    // more, for the references and the habits
    jacaranda: { from: 'umbrella', H: 19, years: 60, seg: 1 / 70, lambda: 0.49, lambda1: 0.41, fork: 0.13, ang: 32, up: 0.3, plagio: 0, shed: 0.16, flare: 0.9, lobes: 5, leaves: 9, leaf: 0.039, sag: 1.7 },   // (tune.js against jacaranda_tree, 3 seeds)
    coastal:   { from: 'broadleaf', H: 5, years: 60, seg: 1 / 34, lambda: 0.38, lambda1: 0.36, fork: 0.09, ang: 61, up: 0.25, plagio: 0.23, gnarl: 0.34, pipe: 2.05, flare: 0.2, lobes: 4, shed: 0.09, cap: 0.98, capK: 0.03, reachPath: 0.6, leaves: 12, leaf: 0.071, sag: 0.5 },   // (tune.js against island_tree_01, 3 seeds)
    coconut:   { from: 'palm' },
    royal:     { from: 'palm', H: 18, r0: 0.018, lean: 0.04, up0: 0.3, wLight: 0.15, perYear: 10, frondLife: 1.8, frondLen: 0.22, rise: 70, droop: 40, shaft: 0.1, swell: 0.32, scar: 0.06 },
    fanpalm:   { from: 'palm', H: 14, r0: 0.02, fan: true, lean: 0.06, up0: 0.25, perYear: 10, frondLife: 2.2, frondLen: 0.16, frondSeg: 5, rise: 55, droop: 40, curl: 0.2, leaflets: 34, leaf: 0.06 },
    // the habits themselves, by name
    broadleaf: { from: 'broadleaf' }, conifer: { from: 'conifer' }, palm: { from: 'palm' }, hedge: { from: 'hedge' }, weeping: { from: 'weeping' },
    columnar: { from: 'columnar' }, umbrella: { from: 'umbrella' }, bamboo: { from: 'bamboo' }
  };
  // a preset's full parameters: its habit chain resolved (a habit may itself come `from` another)
  function resolve(name) {
    const sp = SPECIES[name] || SPECIES.broadleaf, chain = [];
    let h = sp.from; while (h && HABITS[h] && chain.length < 4) { chain.unshift(HABITS[h]); h = HABITS[h].from; }
    const o = Object.assign({}, ...chain, sp); delete o.from; o.habit = sp.from; return o;
  }
  const api = { HABITS, SPECIES, resolve };
  root.PlantPresets = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
