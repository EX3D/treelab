/* ─── model/treegrown.js — the high-resolution broadleaves GROWN, not drawn: the annual grower (model/plantgrow.js) run at hero resolution — a seedling, then light competition, energy routing with shedding, load and sag, year by year — handed to model/treehires.js. window.TreeGrown
 *
 *   Why (owner 2026-12-06: "trees look artificial" + a thread on growing trees by simulation, read with care — docs/ROADMAP-trees-hires.md §6d):
 *   the crown forms (model/broadform.js) DRAW a tree into an outline: every limb alike, the silhouette an egg, no history in the wood. A
 *   real crown is what is left of sixty years of small decisions: a tip reaches for the open light, the tree feeds the limbs that earn it
 *   and drops the shaded ones (the hollow middle, the bays in the outline), heavy boughs thicken, sag and turn their tips up again. That
 *   engine is in the app already — PlantGrow, the same published models the thread names (shadow propagation + bud fate: Palubicki et al.
 *   2009; perception of free space: Runions et al. 2007; resource routing: Borchert & Honda 1984; pipe model: Shinozaki 1964; sag: McMahon
 *   1973) — but tuned for a light runtime tree: ~90 metamers a year, 16 mm "twigs" that stand for tufts, 300–600 ends. Here the SAME
 *   engine grows the hero tree: a year's budget ~5× (vmax), ends of 3–5 mm that each carry one small branchlet, the species' habit re-set
 *   for that resolution (HERO: what the coarse presets hid — plates from plagiotropy, a pole of a leader in a decurrent oak).
 *
 *   grow(species, seed, H, over) → T — PlantGrow's own record { nodes, H, years, natH, p, debug: { shade }, … } with
 *     H        the height ASKED for: grown twice (the second time at the nominal height that lands the top on H), then a ≤ 2 % scale
 *     nodes    the dark leafless twigs shed; main / lat / order re-read (an axis runs on through the child that bears the most ends: the
 *              trunk is the dominant path, a limb what leaves it); smoothed where the wood is thick; short side twigs on the young lit wood
 *     spots    one per lit fine END: { n, k } — k the branchlet's budget, dark … lit (HERO.k), the whole tree's inside HERO.kSum; a crown
 *              FILLS its light — what a square metre of crown carries is the species' (HERO.kArea): a thinned crown bears fuller
 *              branchlets (kFill, to × 2.5), a crowded young one drops its darkest ends; past the triangle budget a modelled leaf stands
 *              for more by area (leafStand, to × 2 — model/treehires.js blade)
 *     withes, witheLen (m) — a weeping tree's hanging shoots (nodes with withe: true)
 *     age, lifted, crownArea (m², the ground under the lit ends), kSum, kFill, leafStand — what the keys below did
 *     p        + cut (the shared cut × the end's radius), leafMin; form: true, grown: true (no droop pass: the sag is in the wood)
 *     debug.shade { cell, at(x, y, z) } in the tree's final measure, weighed like the coarse grower's (what the leaves read)
 *   The same seed the same tree (cached). `over`: any PlantGrow / HERO key — what a person tunes is listed in PARAMS (owner 2026-12-06: "expose
 *   the age parameters, pruning parameters … different seeds but tweak the tree species"), the lab's panel is made from it:
 *     age      the SAME individual stopped at another year (H stays its height at maturity: younger = smaller, never a scaled copy)
 *     pruning  by the tree — stand (neighbours' shade low down), shed / shedYears (self-pruning) — and by hand: lift (every limb that
 *              leaves the trunk below that height cut at the stem), dead (the bare twigs shed)
 *     habit    leader dominance, forking, angles, light seeking, sag, weep, vigour …; foliage: twigs, kMul, kArea, kSum
 *   habit(species) → the species' own value of every PARAMS key. TreeHires.build / plan take the same object as `grow`.
 *   Lab only so far: no app panel and no MCP op yet (the hi-res tree is not in the app — docs/ROADMAP-trees-hires.md §6d).
 */
(function (root) {
  'use strict';
  const PG = () => root.PlantGrow || (require('./plantpresets.js'), require('./plantgrow.js'));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const rng = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const nrm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };

  // (shadeK: a metamer's shade — at five times the wood each one stands for a fifth of the leaves; left at the coarse tree's 0.3 the
  //  crown is dark inside, half the ends starve and the foliage is a thin see-through skin. stand: the neighbours' shade low down, doubled
  //  to weigh what it did: it clears the bole)
  // PlantGrow keys (model/plantgrow.js DEF) over the species' preset, at hero resolution; + tip: an end's radius (m, at the species' own
  // height); k [dark, lit]: a branchlet's budget; kSum: the most a whole tree's branchlets add up to (the triangle budget); dead: a leafless shoot thinner than this × tip is shed (2.5); smooth: the thick wood's straightening (1); fine: the twigs' (0.3); twigs / young / pair: short side twigs on the last `young` years' lit wood
  const HERO = {
    // a spreading open-grown oak: no leader to speak of, great boughs that sag and turn up again
    // kArea: the foliage a square metre of crown carries (Σk over the ground under the lit ends, the species' own tree at maturity)
    oak: { vmax: 480, shadeK: 0.15, latK: 0.8, twigs: 2, young: 8, tip: 0.004, plagio: 0, wLight: 0.9, gnarl: 0.14, up: 0.18, stand: 0.9, trunkL: 0.6, trunkL1: 0.38, lambda1: 0.46, fork: 0.07, sag: 3.2, sagMax: 0.16, pipe: 2.0, k: [0.2, 0.7], kSum: 2100, kArea: 7.5 },
    // a maple: a short bole, a vase of rising limbs, twigs in pairs
    maple: { vmax: 400, shadeK: 0.15, twigs: 1.5, young: 8, pair: 1, tip: 0.004, plagio: 0.02, wLight: 0.8, gnarl: 0.1, up: 0.4, ang: 45, stand: 0.9, trunkL: 0.6, trunkL1: 0.42, fork: 0.12, cap: 1.3, latSeg: 0.8, sag: 2, pipe: 2.2, k: [0.35, 1.1], kSum: 2800, kArea: 18 },
    // an open-grown beech: steep limbs into a broad dome (the coarse preset's flat plates on a pole were its plagiotropy at 5× the budget)
    beech: { vmax: 450, shadeK: 0.15, latK: 0.7, twigs: 2, young: 8, tip: 0.004, plagio: 0.03, disti: false, excurrent: 0, wLight: 0.6, gnarl: 0.1, up: 0.5, ang: 40, stand: 1, trunkL: 0.62, trunkL1: 0.48, fork: 0.08, cap: 1.3, latSeg: 0.7, sag: 2.2, pipe: 2.0, k: [0.35, 1.1], kSum: 3250, kArea: 14 },
    // a birch: a slender stem to the top, light rising limbs whose ends hang
    birch: { vmax: 450, shadeK: 0.15, twigs: 1, young: 8, tip: 0.003, plagio: 0, excurrent: 0.35, coneK: 4, wLight: 0.6, gnarl: 0.14, up: 0.45, ang: 32, weep: 0.35, weepFrom: 2, stand: 1.6, trunkL1: 0.44, fork: 0.03, cap: 1.3, latSeg: 0.7, sag: 1.2, pipe: 2.2, k: [0.08, 0.24], kSum: 440, kArea: 7 },
    // an ash: the leader lost to forks, stout rising limbs, coarse twigs in pairs, an open crown
    ash: { vmax: 450, shadeK: 0.15, twigs: 0.4, young: 5, leafMin: 0.22, pair: 1, tip: 0.0045, plagio: 0, excurrent: 0.55, coneK: 4, wLight: 0.6, gnarl: 0.1, up: 0.4, ang: 36, stand: 1.2, trunkL1: 0.5, fork: 0.08, cap: 1.3, latSeg: 0.8, sag: 0.4, pipe: 2.1, k: [0.5, 1.6], kSum: 1500, kArea: 13 },
    // a narrow poplar: limbs that rise beside the stem
    // a WEEPING willow (owner's reference 2026-12-06: a short stout trunk that divides low, a few great limbs that rise and arch, curtains of
    // withes nearly to the grass): the grower makes the trunk, limbs and boughs — a weak leader, forking, heavy sag — and `withe` hangs the
    // curtains: { max (m, the longest), clear [lo, hi] (m above the ground they stop, ragged), seg (m a node), sum (m, the whole tree's) }
    willow: { vmax: 320, shadeK: 0.12, twigs: 0.5, young: 4, tip: 0.004, plagio: 0, wLight: 0.7, gnarl: 0.16, up: 0.8, ang: 32, weep: 0, stand: 0.5, trunkL: 0.3, trunkL1: 0.22, lambda: 0.52, lambda1: 0.47, fork: 0.22, cap: 1.3, latSeg: 0.8, sag: 1.2, sagMax: 0.2, pipe: 2.0, k: [0.08, 0.2], kSum: 800, withe: { max: 8, clear: [0.4, 3.8], patch: 2.4, seg: 0.18, sum: 8000 } },   // (a short bole that parts into great rising limbs: the leader gives way early)
    poplar: { vmax: 700, shadeK: 0.1, twigs: 3, young: 12, tip: 0.0035, excurrent: 0.15, stand: 0.4, wLight: 0.4, up: 0.8, ang: 20, alpha: 5, latK: 1.2, pipe: 2.2, k: [0.35, 1.1], kSum: 1200, kArea: 16 },
    // a jacaranda: a clean bole that parts into a few great rising limbs, an open spreading crown of coarse twigs (its leaves are large)
    // (the coarse preset's sag and reach, at five times the wood, laid the limbs on the ground: less of both, more upward pull)
    jacaranda: { vmax: 420, shadeK: 0.13, twigs: 0.9, young: 6, leafMin: 0.2, pair: 1, tip: 0.0045, wLight: 0.8, gnarl: 0.14, up: 0.6, stand: 0.9, trunkL: 0.62, trunkL1: 0.42, reachPath: 0.7, cap: 1.3, latSeg: 0.8, sag: 0.8, sagMax: 0.1, pipe: 2.1, k: [0.4, 1.2], kSum: 1700, kArea: 9 },
    // a small tree of the shore: a short leaning bole, crooked wide limbs, a low dense dome
    coastal: { vmax: 320, shadeK: 0.15, twigs: 1.5, young: 6, tip: 0.004, wLight: 0.9, stand: 0.5, trunkL: 0.55, trunkL1: 0.36, fork: 0.12, reachPath: 0.5, latSeg: 0.8, sag: 1.2, k: [0.5, 1.5], kSum: 1400, kArea: 14 },
    // (a shrub stays with its crown form, model/broadform.js: fourteen years of this grower are bare canes under a flat top — open)
  };
  const covers = (sp) => !!HERO[sp];
  const SK = new Map(), NOM = new Map();

  // a thin shoot that bears no end that counts (`live`) is shed, and whatever `cut` names (a pruning): nodes compacted, parents before
  // children as before → how many went
  function shed(T, live, dead, cut) {
    const N0 = T.nodes, lit = new Int32Array(N0.length), keep = new Uint8Array(N0.length), map = new Int32Array(N0.length).fill(-1), out = [];
    for (let i = N0.length - 1; i >= 0; i--) { const n = N0[i]; if (n.main < 0 && !n.lat.length && live(n)) lit[i]++; if (n.parent >= 0) lit[n.parent] += lit[i]; }
    for (let i = 0; i < N0.length; i++) { const n = N0[i]; keep[i] = n.parent < 0 || (keep[n.parent] && !(cut && cut(n)) && (lit[i] > 0 || n.r > dead)) ? 1 : 0; if (keep[i]) { map[i] = out.length; out.push(n); } }
    for (const n of out) { n.i = map[n.i]; n.parent = n.parent >= 0 ? map[n.parent] : -1; n.main = n.main >= 0 ? map[n.main] : -1; n.lat = n.lat.map((c) => map[c]).filter((c) => c >= 0); }
    T.nodes = out; return N0.length - out.length;
  }
  // the axes re-read: an axis runs on through the child that bears the most ends (then the thickest); the rest are side limbs, an order higher
  function axes(N, kids, tips) {
    for (const n of N) {
      const K = kids[n.i]; if (n.parent < 0) n.order = 0;
      if (!K.length) { n.main = -1; n.lat = []; continue; }
      let m = K[0]; for (const c of K) if (tips[c] > tips[m] || (tips[c] === tips[m] && N[c].r > N[m].r)) m = c;
      n.main = m; n.lat = K.filter((c) => c !== m); for (const c of K) N[c].order = n.order + (c === m ? 0 : 1);
    }
  }

  function grow(sp, seed, H, over) {
    const E = Object.assign({}, HERO[sp], over || {});
    const key = sp + '|' + seed + '|' + (H || 0).toFixed(2) + '|' + (over ? JSON.stringify(over) : ''); let T = SK.get(key); if (T) return T;
    const t0 = Date.now(), P = Object.assign({ species: sp, seed }, E); if (H) P.H = H;
    for (const k of ['tip', 'k', 'kSum', 'kMul', 'smooth', 'fine', 'twigs', 'young', 'pair', 'dead', 'age', 'lift', 'kArea', 'withe']) delete P[k];
    // (an end's radius: PlantGrow's `twig` is × H — scaled a little with the tree, like the crown forms')
    const pre = (root.PlantPresets || require('./plantpresets.js')).resolve(sp), H0 = pre.H || 15, Ht = H || H0, tipR = E.tip * clamp(Ht / H0, 0.6, 1.6); P.twig = tipR / Ht;
    // (H = the height at MATURITY — the species' life, 60 years: a habit decides how far under or over the grower's nominal H a crown ends,
    //  so the tree is grown once to see, once more at the nominal height that lands its top on H; the last few per cent are a plain scale.
    //  `age`: the same nominal height stopped at another year — the same individual younger (smaller) or older, never a scaled copy)
    const life = pre.years || 60, age = E.age ? clamp(Math.round(E.age), 3, 200) : life, nk = sp + '|' + seed + '|' + Ht.toFixed(2) + '|' + JSON.stringify(Object.assign({}, over || {}, { age: undefined, lift: undefined, kMul: undefined, kSum: undefined, kArea: undefined, twigs: undefined, young: undefined }));
    let nom = NOM.get(nk); T = null; if (!H) P.H = Ht;
    if (!nom) {
      T = PG().grow(P); if (T.natH > 0 && Math.abs(T.natH / Ht - 1) > 0.02) { P.H = Ht * Ht / T.natH; P.twig = tipR / P.H; T = PG().grow(P); }
      nom = { H: T.H, f: T.natH > 0 ? Ht / T.natH : 1 }; NOM.set(nk, nom); if (NOM.size > 96) NOM.delete(NOM.keys().next().value); if (age !== life) T = null;
    }
    if (!T) { P.H = nom.H; P.twig = tipR / P.H; if (age !== life) P.years = age; T = PG().grow(P); }
    const f = nom.f, grewH = T.H;
    for (const n of T.nodes) { n.x *= f; n.y *= f; n.z *= f; n.r *= f; }
    T.grewH = grewH; T.H = Ht; T.natH *= f; T.age = age; T.p = Object.assign({}, T.p, { seg: T.p.seg * grewH * f / Ht, twig: T.p.twig * grewH * f / Ht });
    // (the shade field the leaves read — model/treehires.js: sun and shade leaves, the turning — in the tree's final measure, and weighed
    //  like the coarse grower's: a metamer here casts shadeK / 0.3 of one there)
    { const S0 = T.debug.shade, kS = (T.p.shadeK || 0.3) / 0.3; T.debug = Object.assign({}, T.debug, { shade: { cell: S0.cell * f, at: (x, y, z) => S0.at(x / f, y / f, z / f) * kS, grid: S0 } }); }
    // ── the dark twigs are gone: a thin shoot that bears no lit end has no leaves, dies and falls within a few years (the hollow middle of
    //    a real crown) — the grower sheds whole starved branches; at this resolution the last dead ends go too. Thick dead wood stays.
    T.pruned = shed(T, (n) => n.q >= T.p.leafMin, (E.dead == null ? 2.5 : E.dead) * tipR);
    // ── the axes re-read: a grown crown loses its leader to forks, so the grower's own trunk (order 0) may end a metre up. An axis runs on
    //    through the child that bears the most (the thickest wood); the rest are its side limbs, an order higher — the trunk is the dominant
    //    path from the ground to the crown, a limb what leaves it (the wind's pivots, the plan symbol's pads and axes read these)
    let N, kids, tips; const read = () => { N = T.nodes; kids = N.map((n) => (n.main >= 0 ? [n.main] : []).concat(n.lat)); tips = new Int32Array(N.length); for (let i = N.length - 1; i >= 0; i--) { if (!kids[i].length) tips[i] = 1; if (N[i].parent >= 0) tips[N[i].parent] += tips[i]; } axes(N, kids, tips); };
    read();
    // ── pruned by hand: the crown LIFTED — every limb that leaves the trunk below `lift` m is cut at the stem (a street or park tree)
    if (E.lift > 0) { const z = Math.min(E.lift, T.natH * 0.7), N0 = N, cutN = shed(T, () => true, 0, (n) => n.parent >= 0 && n.order === 1 && N0[n.parent].order === 0 && N0[n.parent].z < z); T.lifted = cutN; read(); }
    // ── wood straightens as it thickens: a node that bears more than a few ends moves towards the line from its parent to the child that
    //    bears the most; the twigs a little too (a metamer's jitter is a step function at this resolution)
    const sm = E.smooth == null ? 1 : E.smooth, fine = E.fine == null ? 0.3 : E.fine;
    for (let pass = 0; pass < 4 && (sm > 0 || fine > 0); pass++) {
      const Q = new Float32Array(N.length * 3);
      for (const n of N) {
        Q[n.i * 3] = n.x; Q[n.i * 3 + 1] = n.y; Q[n.i * 3 + 2] = n.z; if (n.parent < 0 || !kids[n.i].length) continue;
        let c = N[kids[n.i][0]]; for (const k of kids[n.i]) if (tips[k] > tips[c.i]) c = N[k]; const a = N[n.parent], w = 0.5 * Math.max(fine * (pass < 2 ? 1 : 0), sm * clamp((tips[n.i] - 2) / 10, 0, 1));
        Q[n.i * 3] += w * ((a.x + c.x) / 2 - n.x); Q[n.i * 3 + 1] += w * ((a.y + c.y) / 2 - n.y); Q[n.i * 3 + 2] += w * ((a.z + c.z) / 2 - n.z);
      }
      for (const n of N) { n.x = Q[n.i * 3]; n.y = Q[n.i * 3 + 1]; n.z = Q[n.i * 3 + 2]; }
    }
    for (const n of N) if (n.parent >= 0) { const a = N[n.parent]; n.d = nrm(n.x - a.x, n.y - a.y, n.z - a.z); }
    // ── the last years' lit wood bears short side twigs (the grower's metamer is ~25 cm: a real shoot that long carries several short
    //    shoots) — each an end of its own, a branchlet's foot: `twigs` = how many a young metamer bears (2.5: two or three; `pair`: each a pair)
    if (E.twigs) {
      const R = rng((seed | 0) * 9973 + sp.length * 131), n0 = N.length, seg = T.p.seg * T.H, young = E.young || 2; let phi = R() * 6.283;
      for (let i = 1; i < n0; i++) {
        const n = N[i]; if (n.parent < 0 || !kids[i].length || T.years - n.born > young || n.q < T.p.leafMin) continue;
        const cnt = Math.floor(E.twigs) + (R() < E.twigs - Math.floor(E.twigs) ? 1 : 0); if (!cnt) continue;
        const t = n.d, u0 = Math.abs(t.z) > 0.9 ? nrm(1, 0, 0) : nrm(-t.y, t.x, 0), v0 = { x: t.y * u0.z - t.z * u0.y, y: t.z * u0.x - t.x * u0.z, z: t.x * u0.y - t.y * u0.x };
        for (let c2 = 0; c2 < cnt; c2++) {
          phi += E.pair ? 1.5708 : 2.3999;
          for (let s2 = 0; s2 < (E.pair ? 2 : 1); s2++) {
            // (the first leans along the shoot, the others stand off it more, shorter or longer: the ends fill the space round the wood)
            const a = phi + s2 * 3.1416, c = Math.cos(a), sn = Math.sin(a), f = c2 ? 0.15 + 0.5 * R() : 0.62, g = Math.sqrt(1 - f * f), L = seg * (0.3 + (c2 ? 0.55 : 0.35) * R());
            const e = nrm(t.x * f + (u0.x * c + v0.x * sn) * g, t.y * f + (u0.y * c + v0.y * sn) * g, t.z * f + (u0.z * c + v0.z * sn) * g + 0.12);
            const m = { x: n.x + e.x * L, y: n.y + e.y * L, z: n.z + e.z * L, d: e, parent: i, main: -1, lat: [], order: n.order + 1, r: Math.min(n.r, tipR), born: T.years - 1, q: n.q, v: 0, i: N.length, term: true };
            N.push(m); n.lat.push(m.i); kids[i].push(m.i); kids.push([]);
          }
        }
      }
    }
    // ── a WEEPING tree's withes (HERO.withe): every lit end turns over within a hand's length and hangs — a chain of young wood nearly to
    //    the ground, ragged, never longer than `max`; the leaves along it are the high-resolution tree's (its short shoots on young wood).
    //    The whole tree's inside `sum` metres (the triangle budget): past it the darkest ends keep a plain branchlet.
    if (E.withe) {
      const W = E.withe, R = rng((seed | 0) * 7717 + 31), E0 = [], sg = W.seg || 0.12, sum = (W.sum || Infinity) * (E.kMul || 1); let tot = 0, cntW = 0;
      // (the curtain's hem is not a line: how near the ground the withes come, and how long they grow, changes from patch to patch of
      //  the crown — smooth noise over the ground, `patch` metres a cell — and a little from withe to withe; one in eight strays lower)
      const hs = (i, j, o) => { const v = Math.sin(i * 127.1 + j * 311.7 + (seed | 0) * 17.3 + o) * 43758.5453; return v - Math.floor(v); }, G = W.patch || 2.4;
      const vn = (x, y, o) => { const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), a = hs(xi, yi, o), b = hs(xi + 1, yi, o), c = hs(xi, yi + 1, o), d = hs(xi + 1, yi + 1, o); return a + (b - a) * sx + (c + (d - c) * sx - a - (b - a) * sx) * sy; };
      for (const n of N) if (!kids[n.i].length && n.parent >= 0 && n.q >= T.p.leafMin) E0.push(n);
      E0.sort((a, b) => b.q - a.q || a.i - b.i);
      for (const n of E0) {
        const hem = Math.pow(0.78 * Math.max(0, Math.min(1, (vn(n.x / G, n.y / G, 0) - 0.5) * 1.9 + 0.5)) + 0.22 * R(), 1.25) * (R() < 0.125 ? 0.35 : 1), grow = 0.3 + 0.7 * (0.6 * vn(n.x / G / 1.3 + 9.1, n.y / G / 1.3 + 4.7, 5) + 0.4 * R());
        const L = Math.min(W.max * grow, n.z - (W.clear[0] + (W.clear[1] - W.clear[0]) * hem)), bow = R() * 6.283, wob = 0.03 + 0.05 * R(); if (L < 0.4) continue; if (tot + L > sum) break;
        let p = n, d = n.d; const cnt = Math.max(3, Math.round(L / sg)); tot += L; cntW++;
        for (let s2 = 1; s2 <= cnt; s2++) {
          const k = s2 <= 4 ? 0.45 : 0.85; d = nrm(d.x * (1 - k) + Math.cos(bow + s2 * 0.9) * wob, d.y * (1 - k) + Math.sin(bow + s2 * 0.9) * wob, d.z * (1 - k) - k);
          const m = { x: p.x + d.x * sg, y: p.y + d.y * sg, z: p.z + d.z * sg, d, parent: p.i, main: -1, lat: [], order: n.order, r: Math.min(p.r, tipR * (0.5 - 0.25 * s2 / cnt)), born: T.years - 1, q: n.q, v: 0, i: N.length, term: s2 === cnt, withe: true };
          N.push(m); p.main = m.i; kids[p.i].push(m.i); kids.push([]); p = m;
        }
      }
      T.withes = cntW; T.witheLen = +tot.toFixed(1);
    }
    // ── one branchlet a lit fine end
    const leafMin = T.p.leafMin, spots = [], k = (E.k || [0.3, 1]).map((v) => v * (E.kMul || 1));
    let ends = 0; for (const n of N) if (!kids[n.i].length && n.parent >= 0) { ends++; if (n.q >= leafMin) spots.push({ n, k: k[0] + (k[1] - k[0]) * clamp(n.q, 0, 1) }); }
    // (a grown tree is an individual: one seed bears twice another's ends — the foliage budget is the tree's, kSum: past it the darkest
    //  ends stay bare, as a tree feeds the leaves that pay)
    let ks = 0, cap = E.kSum || Infinity, want = 0; for (const s of spots) ks += s.k;
    // (… and a crown FILLS its light: what a square metre of crown carries is the species' own, kArea — measured on its tree at maturity. A
    //  crown thinned by age, neighbours or the saw bears fuller branchlets on the ends it has left (to × 2.5); a young one, all ends and
    //  little crown, feeds fewer. The crown's area: the ground its lit ends stand over, on a coarse grid)
    if (E.kArea > 0 && spots.length) {
      const c = Math.max(0.4, Ht / 40), G = new Set(); for (const s of spots) { const i = Math.round(s.n.x / c), j = Math.round(s.n.y / c); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) G.add((i + a) * 8192 + j + b); }
      want = E.kArea * (E.kMul || 1) * G.size * c * c; const to = Math.min(cap, want * 0.9); T.crownArea = G.size * c * c; cap = Math.min(cap, want * 1.1);
      if (ks < to) { const g = Math.min(2.5, to / ks); for (const s of spots) s.k *= g; ks *= g; T.kFill = g; }
    }
    if (ks > cap) { spots.sort((a, b) => b.n.q - a.n.q || a.n.i - b.n.i); while (spots.length && ks > cap) ks -= spots.pop().k; spots.sort((a, b) => a.n.i - b.n.i); }
    // (… and what stays bare is shed like the dark twigs: no leafless brush in the crown)
    if (ends > spots.length) { const on = new Set(spots.map((s) => s.n)); T.pruned += shed(T, (n) => on.has(n), (E.dead == null ? 2.5 : E.dead) * tipR); const N2 = T.nodes, k2 = N2.map((n) => (n.main >= 0 ? [n.main] : []).concat(n.lat)), t2 = new Int32Array(N2.length); for (let i = N2.length - 1; i >= 0; i--) { if (!k2[i].length) t2[i] = 1; if (N2[i].parent >= 0) t2[N2[i].parent] += t2[i]; } axes(N2, k2, t2); ends = 0; for (const n of N2) if (n.main < 0 && !n.lat.length && n.parent >= 0) ends++; }
    // (a crown larger than the triangle budget feeds: each modelled leaf then stands for more by area, to × 2 — model/treehires.js blade)
    T.leafStand = want > 0 && ks > 0 ? clamp(want * 0.9 / ks, 1, 2) : 1;
    T.kSum = ks; T.spots = spots; T.LOD = null; T.form = true; T.grown = true; T.ends = ends;
    T.p = Object.assign({}, T.p, { cut: 4, look: T.p.look || 2 });
    T.ms = Date.now() - t0;
    SK.set(key, T); if (SK.size > 48) SK.delete(SK.keys().next().value);
    return T;
  }

  // ── what a person tunes (the lab's Habit panel; `over` of grow / TreeHires.build { grow }): [key, label, min, max, step, what it does]
  const PARAMS = {
    'Age + pruning': [
      ['age', 'Age (years)', 5, 150, 1, 'The same tree stopped at this year: younger = smaller, the same individual. H is its height at maturity.'],
      ['stand', 'Neighbours', 0, 3, 0.05, 'Open-grown (0) … forest-grown: the neighbours\' shade low down — the lower limbs starve and the bole clears.'],
      ['shed', 'Self-pruning', 0.02, 0.5, 0.01, 'A branch dies when its light per metamer stays under this: higher = a hollower, more open crown.'],
      ['shedYears', 'Years in the dark', 1, 8, 1, 'How long a starved branch hangs on before it is shed.'],
      ['lift', 'Crown lifted to (m)', 0, 10, 0.25, 'Pruned by hand: every limb that leaves the trunk below this height is cut at the stem.'],
      ['dead', 'Bare twigs shed (× tip)', 0, 8, 0.5, 'A leafless shoot thinner than this × the twig tip is dropped; 0 keeps the dead brush.'],
    ],
    'Habit': [
      ['trunkL1', 'Leader, old', 0.15, 0.75, 0.01, 'The trunk\'s share against its side limbs in the old tree: high = one stem to the top, low = it dissolves into boughs.'],
      ['trunkL', 'Leader, young', 0.25, 0.9, 0.01, 'The same in the young tree.'],
      ['lambda1', 'Branch leaders', 0.3, 0.7, 0.01, 'Within a limb: its own tip against its side shoots.'],
      ['fork', 'Forking', 0, 0.4, 0.01, 'How often a tip ends and two buds below take over.'],
      ['ang', 'Branch angle (°)', 15, 80, 1, 'The angle a side bud leaves its axis at.'],
      ['up', 'Upward pull', 0, 1, 0.02, 'How strongly limbs turn up.'],
      ['wLight', 'Light seeking', 0, 1.5, 0.05, 'How strongly a tip turns to the brightest direction round it.'],
      ['excurrent', 'Cone (0 = none)', 0, 1.5, 0.05, 'Limbs stay inside a cone under the leader: its half-width per metre below the top.'],
      ['gnarl', 'Gnarl', 0, 0.4, 0.01, 'Random wander of every shoot.'],
      ['sag', 'Sag', 0, 5, 0.1, 'How much the wood bends under its load, year after year.'],
      ['weep', 'Weep', 0, 0.8, 0.02, 'The fine shoots hang.'],
      ['alpha', 'Vigour', 1, 8, 0.1, 'Growth per unit of light.'],
      ['vmax', 'A year\'s growth', 100, 1000, 10, 'The most metamers a year (water, nutrients).'],
      ['shadeK', 'Shade', 0.05, 0.4, 0.01, 'How dark it is under the tree\'s own wood: higher = thinner inside.'],
      ['pipe', 'Wood taper', 1.8, 2.6, 0.02, 'The pipe exponent: lower = thicker limbs and trunk.'],
    ],
    'Foliage': [
      ['twigs', 'Short twigs', 0, 4, 0.1, 'Short side shoots a young lit metamer bears: each a branchlet.'],
      ['young', 'On wood up to (years)', 1, 15, 1, 'How old the wood may be that still bears them.'],
      ['kMul', 'Leaves a branchlet (×)', 0.3, 2.5, 0.05, 'Every branchlet\'s leaf budget.'],
      ['kArea', 'Crown fill', 2, 30, 0.5, 'The foliage a square metre of crown carries: a thinned crown grows fuller branchlets up to it, a crowded one drops its darkest ends.'],
      ['kSum', 'Foliage budget', 200, 8000, 50, 'The whole tree\'s: past it the darkest ends stay bare (the triangle budget).'],
    ],
  };
  // a species' own value of every PARAMS key (the grower's default, its preset, HERO): what the panel shows before a change
  const habit = (sp) => {
    const pre = (root.PlantPresets || require('./plantpresets.js')).resolve(sp), E = Object.assign({}, PG().DEF, pre, HERO[sp]), o = {};
    for (const g in PARAMS) for (const [k] of PARAMS[g]) o[k] = k === 'age' ? pre.years || 60 : k === 'lift' ? 0 : k === 'kMul' ? 1 : k === 'dead' ? 2.5 : E[k] == null ? 0 : E[k];
    return o;
  };

  const api = { HERO, PARAMS, habit, covers, grow, V: 1 };
  root.TreeGrown = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
