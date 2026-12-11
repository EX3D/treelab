/* ─── model/treelevels.js — what the high-resolution tree (model/treehires.js) becomes beyond level 0: its SEASONS, its CLUMPS below the shared cut and their impostor CARDS (level 2). window.TreeLevels
 *
 *   docs/ROADMAP-trees-hires.md §2b + H4. Pure (no three.js): plain data in, typed arrays out, deterministic; render/treehires3d.js bakes and draws.
 *   season(built, s) · SEASON    the season as material parameters (vertex colours + the kept leaves)
 *   clumps(built)                the subtrees below the shared cut (TreeHires.cutR): every leaf / fascicle in one
 *   cards(built, { protos })     level 2: three crossed cards a clump, ~24 prototypes baked from level 0 (see below)
 *   count(T, S, H)               the clump count from the skeleton alone (TreeHires.plan)
 *   occlusion(built)             each leaf's / fascicle's sun visibility through its own clump (baked into the cards)
 *   crown(built)                 the WHOLE crown as a field: the open sky at a point and the way out of the foliage there (level 3's light)
 *   policy(species)              which level from which size on screen — judged by eye, species by species
 */
(function (root) {
  'use strict';
  const TH = () => root.TreeHires || require('./treehires.js');
  const UPV = [0, 0, 1], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

  // ── SEASONS as material parameters: s = 0 spring (young leaves light) · 1 summer · 1–2 colouring (each leaf at its turn: the sunlit crown
  //    first, its colour from the species' autumn ramp) · 2–3 falling (in the fall order, browning) · 3 winter (bare; evergreens as summer).
  //    season(built, s) → { s, col (the leaf / needle vertex colours = the season's colour × the leaf's own variation, ≤ 1 — the materials
  //    stay the same, only the vertex colours and the kept index change), idx (the kept leaves), stalk (their petioles), kept, of }
  const SEASON = { spring: 0.35, summer: 1, autumn: 1.85, late: 2.45, winter: 3 };
  // EVERGREENS have their seasons too (owner 2026-12-07: "plants respond to seasons") — no leaf falls, the colour moves: in spring the
  // year's NEW leaves stand lighter among the old (`flush`: their share — a conifer's candles, a laurel's shoots, a palm's few spear
  // leaves); from late autumn the whole plant turns towards its WINTER colour by `cold` (a spruce darkens, a box ball bronzes, a palm
  // yellows a little, a banana — a herb — is browned by the frost and hangs on). The species' own row, else the palms' (_).
  const NEEDLE = { spring: '#6f9a45', flush: 0.16, winter: '#27362a', cold: 0.4 };
  const EVER = { _: { spring: '#9cc85a', flush: 0.08, winter: '#9a8f4a', cold: 0.22 },
    pine: NEEDLE, scotspine: NEEDLE, spruce: NEEDLE, fir: NEEDLE,
    laurel: { spring: '#7fae45', flush: 0.22, winter: '#35502c', cold: 0.25 }, boxwood: { spring: '#8fbc4c', flush: 0.35, winter: '#8a7434', cold: 0.45 },
    banana: { spring: '#b4dc5a', flush: 0.3, winter: '#7a6238', cold: 0.9 }, strelitzia: { spring: '#9cc85a', flush: 0.15, winter: '#8a7a44', cold: 0.3 },
    sago: { spring: '#a8d060', flush: 0.25, winter: '#7a7a3a', cold: 0.2 },
    bamboo: { spring: '#a4cc58', flush: 0.3, winter: '#b0a458', cold: 0.4 }, coastal: { spring: '#96bc50', flush: 0.3, winter: '#55683a', cold: 0.2 } };
  function season(b, s) {
    const { SPECIES, MATS, TEMPLATES, lin } = TH();
    s = typeof s === 'string' ? SEASON[s] : +s; if (!(s >= 0)) s = 1;
    const sp = b.species, M = MATS[sp], SE = M.season, needles = SPECIES[sp].kind === 'needle', L = needles ? b.needle : b.leaf;
    const hexL = lin, order = needles ? b.needle.turn : b.leaf.turn, ever = !SE || !order, E = ever ? (EVER[sp] || EVER[LIKE[sp]] || EVER._) : null, KP = b.leafKeep || null;
    const IDX = L.all || L.idx, SIDX = b.stalk.all || b.stalk.idx;                 // (every leaf's, in order — build { leaves } thins the drawn ones: leafKeep)
    const nv = needles ? TEMPLATES[SPECIES[sp].template].pts.length * b.needle.per : b.leaf.nv, nt = needles ? TEMPLATES[SPECIES[sp].template].tris.length * b.needle.per : b.leaf.nt, st = needles ? 0 : b.leaf.stalkTris;
    const n = !IDX.length ? 0 : needles ? (order ? order.length / 2 : Math.floor(L.pos.length / 3 / Math.max(1, nv))) : (order ? order.length : Math.floor(L.pos.length / 3 / Math.max(1, nv)));
    // (a tree in BLOOM — model/treehires.js leaf.bloom: its panicles are the 'leaves' from nL on; the season opens them (SE.bloom [from, to]),
    //  and its leaves come late: few while it flowers)
    const BLM = !needles && b.leaf.bloom && SE && SE.bloom ? b.leaf.bloom : null, nL = !needles && b.leaf.bloom ? b.leaf.bloom.from : n, open = BLM ? Math.max(0, Math.min(1, (s - SE.bloom[0]) / 0.12, (SE.bloom[1] - s) / 0.3)) : 0, leafOut = BLM && s < 1 ? Math.max(0.12, Math.min(1, (s - 0.15) / 0.75)) : 1;
    let keptF = 0;
    if (!n || (ever && s === 1)) return { s, col: L.col, idx: L.idx, stalk: b.stalk.idx, kept: b.stats.leaves, of: n || b.stats.leaves };
    const base = hexL((needles ? M.needle : M.leafFront).color), col = new Float32Array(L.pos.length), keep = new Uint8Array(n), c = [0, 0, 0];
    let kept = 0;
    if (ever) {
      const spring = hexL(E.spring), winter = hexL(E.winter), w0 = s > 1.5 ? E.cold * Math.min(1, (s - 1.5) / 1.5) : 0;
      for (let i = 0; i < n; i++) {
        keep[i] = !KP || KP[i] ? 1 : 0; if (!keep[i]) continue; kept++;
        const h = ((i * 2654435761) >>> 0) / 4294967296, h2 = (Math.imul(i + 7, 0x85EBCA6B) >>> 0) / 4294967296;
        const p = s < 1 && h < E.flush ? Math.pow(1 - s, 0.7) : 0, w = Math.min(1, w0 * (0.6 + 0.8 * h2));
        // (towards the season's colour FROM the leaf's own — not × a ratio: a leaf already dry is far from the green, and a ratio made it red)
        for (let v = i * nv; v < (i + 1) * nv; v++) {
          const r0 = L.col[v * 3], g0 = L.col[v * 3 + 1], b0 = L.col[v * 3 + 2], kv = Math.min(2, (r0 + g0 + b0) / (base[0] + base[1] + base[2])), own = [r0, g0, b0];   // (as light as the leaf itself is beside the species' green)
          for (let k = 0; k < 3; k++) { const a = own[k] + (spring[k] * kv - own[k]) * p; col[v * 3 + k] = Math.min(1, a + (winter[k] * kv - a) * w); }
        }
      }
    } else {
      const spring = hexL(SE.spring), brown = hexL(SE.brown), ramp = SE.autumn.map(hexL);
      for (let i = nL; i < n; i++) { if (!(open > 0 && ((i * 2654435761) >>> 0) / 4294967296 < open)) continue; keep[i] = 1; keptF++; for (let v = i * nv * 3; v < (i + 1) * nv * 3; v++) col[v] = L.col[v]; }
      for (let i = 0; i < nL; i++) {
        const turn = needles ? b.needle.turn[2 * i] : b.leaf.turn[i], fall = needles ? b.needle.turn[2 * i + 1] : b.leaf.fall[i], h = ((i * 2654435761) >>> 0) / 4294967296;
        keep[i] = (!KP || KP[i]) && (s < 2 || fall > s - 2) && (leafOut >= 1 || (Math.imul(i + 3, 0xC2B2AE35) >>> 0) / 4294967296 < leafOut) ? 1 : 0; if (!keep[i]) continue; kept++;
        const A = ramp[Math.floor(h * ramp.length)];
        if (s < 1) { const p = Math.pow(Math.min(1, s + 0.25 * (1 - turn)), 1.5); for (let k = 0; k < 3; k++) c[k] = spring[k] + (base[k] - spring[k]) * p; }
        else { const p = s >= 2 ? 1 : Math.max(0, Math.min(1, ((s - 1) - 0.75 * turn) / 0.25)), br = s > 2 ? Math.min(1, (s - 2) * 0.6) : 0;
          for (let k = 0; k < 3; k++) { const a = base[k] + (A[k] - base[k]) * p; c[k] = a + (brown[k] - a) * br; } }
        for (let v = i * nv; v < (i + 1) * nv; v++) for (let k = 0; k < 3; k++) col[v * 3 + k] = Math.min(1, L.col[v * 3 + k] * c[k] / base[k]);
      }
    }
    const idx = new Uint32Array((kept + keptF) * nt * 3), sidx = new Uint32Array((kept + keptF) * st * 3); let o = 0, so = 0;
    for (let i = 0; i < n; i++) if (keep[i]) {
      idx.set(IDX.subarray(i * nt * 3, (i + 1) * nt * 3), o); o += nt * 3;
      if (st) { sidx.set(SIDX.subarray(i * st * 3, (i + 1) * st * 3), so); so += st * 3; }
    }
    const all = ever && kept === nL && !KP;   // (an untouched evergreen: counted as the tree counts its leaves — a pine's by the needle, not the bundle)
    return { s, col, idx, stalk: needles ? b.stalk.idx : sidx, kept: all ? b.stats.leaves : kept, of: all ? b.stats.leaves : nL, evergreen: ever, bloom: keptF, flowers: BLM ? keptF * BLM.flowers / BLM.n : 0 };
  }


  //    clumps(built) → { rCut, shared (node ids kept as grown), roots (a clump's first node; its parent = the shared node it hangs from),
  //    nodeClump (per node: its clump, −1 = shared wood), leafClump / fasClump (per leaf / fascicle), list [{ root, at, dir, leaves, box }] }
  function clumps(b) {
    const { SPECIES, cutR } = TH();
    const S = SPECIES[b.species], T = b.T, N = b.nodes, rCut = cutR(S, T, b.H), nodeClump = new Int32Array(N.length).fill(-1), list = [], shared = [];
    for (let i = 0; i < N.length; i++) {
      const n = N[i], sh = n.sk && n.r >= rCut;
      if (sh) { shared.push(i); continue; }
      if (n.parent >= 0 && nodeClump[n.parent] >= 0) { nodeClump[i] = nodeClump[n.parent]; continue; }
      const p = n.parent >= 0 ? N[n.parent] : n; nodeClump[i] = list.length;
      list.push({ root: i, at: [p.x, p.y, p.z], dir: [n.x - p.x, n.y - p.y, n.z - p.z].map((v, k, a) => v / (Math.hypot(...a) || 1)), leaves: 0, box: [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity] });
    }
    const grow = (c, x, y, z) => { const B = list[c].box; B[0] = Math.min(B[0], x); B[1] = Math.min(B[1], y); B[2] = Math.min(B[2], z); B[3] = Math.max(B[3], x); B[4] = Math.max(B[4], y); B[5] = Math.max(B[5], z); };
    for (let i = 0; i < N.length; i++) if (nodeClump[i] >= 0) grow(nodeClump[i], N[i].x, N[i].y, N[i].z);
    const W = b.wind, per = (wood, base) => { const out = new Int32Array(wood.length); for (let i = 0; i < wood.length; i++) { let c = nodeClump[wood[i]]; if (c < 0) c = nearest(wood[i]); out[i] = c; list[c].leaves++; if (base) grow(c, base[i * 3], base[i * 3 + 1], base[i * 3 + 2]); } return out; };
    // (a leaf on SHARED wood — a short shoot on a limb above the cut — joins the clump nearest along that limb: the first one hanging below it)
    const memo = new Map(), nearest = (i) => { if (memo.has(i)) return memo.get(i); let best = 0, d = Infinity; const n = N[i]; for (let c = 0; c < list.length; c++) { const a = list[c].at, e = Math.hypot(a[0] - n.x, a[1] - n.y, a[2] - n.z); if (e < d) { d = e; best = c; } } memo.set(i, best); return best; };
    const leafClump = per(W.leafWood, b.leaf.base), fasClump = per(W.fasWood, null);
    return { rCut, shared: new Int32Array(shared), nodeClump, leafClump, fasClump, list };
  }

  // ── CARDS (H4): each leafy clump drawn at level 2 as three crossed cards through its box centre — SIDE (normal s), TOP (normal u), END
  //    (normal a) in its own frame (a: from where it hangs towards its leaves' centre, u: up square to a, s = a × u) — carrying pictures BAKED
  //    from level 0 (render/treehires3d.js bakeCards: colour + coverage, normal). Clumps that look alike share one baked PROTOTYPE: k-means
  //    on leaf count, size and shape and how steep it hangs; the member nearest each centre is the one baked. A clump = its prototype's
  //    cards turned into its frame, stretched to its own extents (0.6–1.7 × the prototype's a side), placed at its own box centre; scale = the ∛ of that.
  //    cards(built, { protos: 24 }) → { C (clumps), K, G (atlas grid: G × G tiles), protos [{ clump, o, a, u, s, centre, ext, planes [{ n,
  //      right, up, w, h }] }], proto (per clump: its prototype, −1 bare), scale, geo { pos, uv, wid, nrm, idx }, cards, tris }
  const PL = [[2, 0, 1, 1], [1, 0, 2, -1], [0, 2, 1, 1]];   // per plane: normal axis, right axis, up axis, sign of up (axes 0 a · 1 u · 2 s); the END's right is −s
  function cards(b, o) {
    o = o || {};
    const C = clumps(b), { SPECIES, TEMPLATES } = TH(), S = SPECIES[b.species], broad = S.kind === 'broad';
    const L = broad ? b.leaf : b.needle, own = broad ? C.leafClump : C.fasClump, nvPer = broad ? b.leaf.nv : TEMPLATES[S.template].pts.length * S.per;
    const n = C.list.length, cen = new Float64Array(n * 3), cnt = new Int32Array(n), P = L.pos;
    for (let i = 0; i < own.length; i++) { const c = own[i]; for (let v = i * nvPer; v < (i + 1) * nvPer; v++) { cen[c * 3] += P[v * 3]; cen[c * 3 + 1] += P[v * 3 + 1]; cen[c * 3 + 2] += P[v * 3 + 2]; } cnt[c] += nvPer; }
    // (the needle trees droop after the nodes: their attach points droop the same way — model/treeannual.js droop)
    const dk = (root.TreeAnnual || require('./treeannual.js')).DROOP; const dd = b.droop != null ? b.droop : dk && dk[b.species];
    const drop = (p) => { if (!dd) return p; const r = Math.hypot(p[0], p[1]); return [p[0], p[1], Math.max(p[2] * 0.5, p[2] - dd * (r + 0.04 * r * r))]; };
    const F = [];
    for (let c = 0; c < n; c++) {
      if (!cnt[c]) { F.push(null); continue; }
      const o0 = drop(C.list[c].at), m = [cen[c * 3] / cnt[c], cen[c * 3 + 1] / cnt[c], cen[c * 3 + 2] / cnt[c]];
      let a = nrm(sub(m, o0)); if (!(Math.hypot(...sub(m, o0)) > 1e-4)) a = nrm(C.list[c].dir);
      let u = sub(UPV, a.map((x) => x * a[2])); if (Math.hypot(...u) < 0.2) { const out = [o0[0], o0[1], 0]; u = sub(out, a.map((x) => x * dot(out, a))); if (Math.hypot(...u) < 1e-6) u = [1, 0, 0]; }
      u = nrm(u); const s = crs(a, u);
      F.push({ o: o0, a, u, s, lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
    }
    const ext = (c, x, y, z) => { const f = F[c]; if (!f) return; const d = [x - f.o[0], y - f.o[1], z - f.o[2]], q = [dot(d, f.a), dot(d, f.u), dot(d, f.s)]; for (let k = 0; k < 3; k++) { if (q[k] < f.lo[k]) f.lo[k] = q[k]; if (q[k] > f.hi[k]) f.hi[k] = q[k]; } };
    for (let i = 0; i < own.length; i++) for (let v = i * nvPer; v < (i + 1) * nvPer; v++) ext(own[i], P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
    if (broad) { const snv = b.stalk.pos.length / 3 / Math.max(1, own.length); for (let i = 0; i < own.length; i++) for (let v = Math.round(i * snv); v < Math.round((i + 1) * snv); v++) ext(own[i], b.stalk.pos[v * 3], b.stalk.pos[v * 3 + 1], b.stalk.pos[v * 3 + 2]); }
    const leafy = []; for (let c = 0; c < n; c++) if (F[c]) { const f = F[c]; f.e = [0, 1, 2].map((k) => Math.max(0.02, (f.hi[k] - f.lo[k]) * 1.04)); f.c = [0, 1, 2].map((k) => (f.hi[k] + f.lo[k]) / 2); leafy.push(c); }
    // prototypes: k-means (k-means++ seeding from the tree's own seed — deterministic) on standardised features
    const feat = leafy.map((c) => { const f = F[c]; return [Math.log1p(cnt[c] / nvPer), Math.log(f.e[0]), Math.log(f.e[1]), Math.log(f.e[2]), f.a[2] * 2]; });
    const D0 = feat[0] ? feat[0].length : 0, mu = new Array(D0).fill(0), sd = new Array(D0).fill(0);
    for (const x of feat) for (let k = 0; k < D0; k++) mu[k] += x[k] / feat.length;
    for (const x of feat) for (let k = 0; k < D0; k++) sd[k] += (x[k] - mu[k]) ** 2 / feat.length;
    const Z = feat.map((x) => x.map((v, k) => (v - mu[k]) / (Math.sqrt(sd[k]) || 1))), d2 = (x, y) => { let s = 0; for (let k = 0; k < D0; k++) s += (x[k] - y[k]) ** 2; return s; };
    const K = Math.max(1, Math.min(o.protos || 24, Z.length)), R = (root.PlantGrow || require('./plantgrow.js')).rng((b.seed || 1) * 313 + 5), cent = [Z[Math.floor(R() * Z.length)].slice()];
    while (cent.length < K) { const w = Z.map((x) => Math.min(...cent.map((c) => d2(x, c)))), tot = w.reduce((a2, b2) => a2 + b2, 0); let r = R() * tot, i = 0; while (i < Z.length - 1 && (r -= w[i]) > 0) i++; cent.push(Z[i].slice()); }
    let lab = new Int32Array(Z.length);
    for (let it = 0; it < 12; it++) {
      for (let i = 0; i < Z.length; i++) { let best = 0, bd = Infinity; for (let k = 0; k < K; k++) { const e = d2(Z[i], cent[k]); if (e < bd) { bd = e; best = k; } } lab[i] = best; }
      for (let k = 0; k < K; k++) { const m = new Array(D0).fill(0); let c = 0; for (let i = 0; i < Z.length; i++) if (lab[i] === k) { c++; for (let j = 0; j < D0; j++) m[j] += Z[i][j]; } if (c) cent[k] = m.map((v) => v / c); }
    }
    const med = new Int32Array(K).fill(-1), md = new Float64Array(K).fill(Infinity);
    for (let i = 0; i < Z.length; i++) { const e = d2(Z[i], cent[lab[i]]); if (e < md[lab[i]]) { md[lab[i]] = e; med[lab[i]] = leafy[i]; } }
    // (an empty cluster: no prototype — renumber the used ones)
    const used = [...new Set(lab)].sort((x, y) => x - y), remap = new Map(used.map((k, i) => [k, i]));
    const protos = used.map((k) => { const c = med[k], f = F[c], ax = [f.a, f.u, f.s], centre = [0, 1, 2].map((j) => f.o[j] + ax[0][j] * f.c[0] + ax[1][j] * f.c[1] + ax[2][j] * f.c[2]);
      return { clump: c, o: f.o, a: f.a, u: f.u, s: f.s, centre, ext: f.e, planes: PL.map(([na, ra, ua, sg]) => ({ n: ax[na], right: na === 0 ? ax[2].map((x) => -x) : ax[ra], up: ax[ua].map((x) => x * sg), w: f.e[ra], h: f.e[ua] })) }; });
    const proto = new Int32Array(n).fill(-1), scale = new Float32Array(n);
    leafy.forEach((c, i) => { proto[c] = remap.get(lab[i]); });
    // the card geometry: per leafy clump 3 quads (its prototype's, turned + scaled into the clump's frame, at its own box centre)
    const nL = leafy.length, G = Math.ceil(Math.sqrt(protos.length * 3)), pos = new Float32Array(nL * 36), uv = new Float32Array(nL * 24), wid = new Float32Array(nL * 36), nr = new Float32Array(nL * 36), idx = new Uint32Array(nL * 18);
    const W = b.wind || {}, QU = [[0, 0], [1, 0], [1, 1], [0, 1]];
    leafy.forEach((c, i) => {
      const f = F[c], p = protos[proto[c]], k = Math.max(0.6, Math.min(1.7, Math.cbrt((f.e[0] * f.e[1] * f.e[2]) / (p.ext[0] * p.ext[1] * p.ext[2])))), ek = [0, 1, 2].map((j) => Math.max(0.6, Math.min(1.7, f.e[j] / p.ext[j])) * p.ext[j]); scale[c] = k;
      const ax = [f.a, f.u, f.s], centre = [0, 1, 2].map((j) => f.o[j] + ax[0][j] * f.c[0] + ax[1][j] * f.c[1] + ax[2][j] * f.c[2]);
      const lm = W.nodeLimb ? W.nodeLimb[C.list[c].root] : 0, tw = W.nodeTwig ? W.nodeTwig[C.list[c].root] : 0;
      PL.forEach(([na, ra, ua, sg], pl) => {
        const right = na === 0 ? ax[2].map((x) => -x) : ax[ra], up = ax[ua].map((x) => x * sg), wv = ek[ra], hv = ek[ua], t = proto[c] * 3 + pl, tx = t % G, ty = Math.floor(t / G), v0 = (i * 3 + pl) * 4;
        QU.forEach(([qu, qv], q) => {
          const v = v0 + q; for (let j = 0; j < 3; j++) { pos[v * 3 + j] = centre[j] + right[j] * (qu - 0.5) * wv + up[j] * (qv - 0.5) * hv; nr[v * 3 + j] = ax[na][j]; }
          uv[v * 2] = (tx + qu) / G; uv[v * 2 + 1] = (ty + qv) / G; wid[v * 3] = lm; wid[v * 3 + 1] = tw; wid[v * 3 + 2] = 0;
        });
        idx.set([v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3], (i * 3 + pl) * 6);
      });
    });
    return { C, K: protos.length, G, protos, proto, scale, frames: F, leafy: new Int32Array(leafy), geo: { pos, uv, wid, nrm: nr, idx }, cards: nL * 3, tris: nL * 6 };
  }

  // the clump count from the SKELETON alone (plan(): no build) — a skeleton node below the cut hanging from shared wood starts one, and so
  // does every branchlet grown from a shared node
  function count(T, S, H) {
    const rc = TH().cutR(S, T, H), N = T.nodes, sh = (i) => N[i].r >= rc; let c = 0;
    for (let i = 0; i < N.length; i++) { const p = N[i].parent; if (!sh(i) && (p < 0 || sh(p))) c++; }
    // (what hangs from the shared wood: a broadleaf's branchlets at the grower's leaf spots, a needle tree's sprays — model/conifershoots.js sites)
    const at = S.sites ? S.sites.map((s) => s.node) : S.kind === 'needle' ? (root.ConiferShoots || require('./conifershoots.js')).sites(T, S.preset, 1).map((s) => s.node) : T.spots.map((sp) => sp.n.i);
    for (const i of at) if (sh(i)) c++;
    return { clumps: c, rCut: rc };
  }

  // ── OCCLUSION (H4): how much of the sun's sky a leaf / fascicle sees through its OWN clump — the shade the clump's outer leaves cast on
  //    its inner ones, which a flat card cannot (the shade BETWEEN clumps stays the live shadow map's: the top cards cast it). Per clump a
  //    small grid of leaf-area density (one-sided area ÷ cell volume; ≤ 14 cells a side), marched from each element along 13 directions of
  //    the sun's sky (zenith + 6 azimuths at 35° and 60°): visibility = mean exp(−G · Σ density · step), G = 0.5 (leaves at random
  //    angles), the element's own cell skipped. Physical: no tuning knob. render/treecards3d.js bakes it into the normal atlas' alpha and
  //    the cards scale their sun light by it.
  //    occlusion(built, { C? }) → { occ (Float32Array, one an element: leaf or fascicle), mean, min, ms }
  const OCC_DIRS = (() => { const d = [[0, 0, 1]]; for (const el of [35, 60]) for (let k = 0; k < 6; k++) { const a = (k + (el === 60 ? 0.5 : 0)) * Math.PI / 3, e = el * Math.PI / 180; d.push([Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)]); } return d; })();
  function occlusion(b, o) {
    o = o || {}; const t0 = Date.now();
    const C = o.C || clumps(b), { SPECIES, TEMPLATES } = TH(), S = SPECIES[b.species], broad = S.kind === 'broad';
    const L = broad ? b.leaf : b.needle, own = broad ? C.leafClump : C.fasClump, nv = broad ? b.leaf.nv : TEMPLATES[S.template].pts.length * S.per;
    const ne = own.length, P = L.pos, cx = new Float32Array(ne * 3), occ = new Float32Array(ne).fill(1);
    if (!ne) return { occ, mean: 1, min: 1, ms: 0 };
    for (let i = 0; i < ne; i++) { let x = 0, y = 0, z = 0; for (let v = i * nv; v < (i + 1) * nv; v++) { x += P[v * 3]; y += P[v * 3 + 1]; z += P[v * 3 + 2]; } cx[i * 3] = x / nv; cx[i * 3 + 1] = y / nv; cx[i * 3 + 2] = z / nv; }
    const area = (b.stats.leafArea || 0) / ne, G = 0.5, nc = C.list.length;
    // the elements by clump (counting sort)
    const start = new Int32Array(nc + 1); for (let i = 0; i < ne; i++) start[own[i] + 1]++; for (let c = 0; c < nc; c++) start[c + 1] += start[c];
    const order = new Int32Array(ne), fill = start.slice(0, nc); for (let i = 0; i < ne; i++) order[fill[own[i]]++] = i;
    let sum = 0, mn = 1;
    for (let c = 0; c < nc; c++) {
      const a0 = start[c], a1 = start[c + 1]; if (a1 - a0 < 2) continue;
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (let j = a0; j < a1; j++) { const i = order[j]; for (let k = 0; k < 3; k++) { const v = cx[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; } }
      const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), cell = Math.max(0.03, ext / 12), D = [0, 1, 2].map((k) => Math.min(16, Math.floor((hi[k] - lo[k]) / cell) + 1));
      const grid = new Float32Array(D[0] * D[1] * D[2]), rho = area / (cell * cell * cell), at = (x, y, z) => { const ix = Math.floor((x - lo[0]) / cell), iy = Math.floor((y - lo[1]) / cell), iz = Math.floor((z - lo[2]) / cell); return ix < 0 || iy < 0 || iz < 0 || ix >= D[0] || iy >= D[1] || iz >= D[2] ? -1 : (iz * D[1] + iy) * D[0] + ix; };
      for (let j = a0; j < a1; j++) { const i = order[j], g = at(cx[i * 3], cx[i * 3 + 1], cx[i * 3 + 2]); if (g >= 0) grid[g] += rho; }
      const step = cell * 0.7;
      for (let j = a0; j < a1; j++) {
        const i = order[j], x0 = cx[i * 3], y0 = cx[i * 3 + 1], z0 = cx[i * 3 + 2], g0 = at(x0, y0, z0); let vis = 0;
        for (const d of OCC_DIRS) {
          let tau = 0; for (let t = step; ; t += step) { const g = at(x0 + d[0] * t, y0 + d[1] * t, z0 + d[2] * t); if (g < 0) break; if (g !== g0) tau += grid[g] * step; }
          vis += Math.exp(-G * tau);
        }
        const v = Math.max(0.12, vis / OCC_DIRS.length); occ[i] = v; sum += v; if (v < mn) mn = v;
      }
    }
    return { occ, mean: +(sum / ne).toFixed(3), min: +mn.toFixed(3), ms: Date.now() - t0 };
  }

  // ── THE CROWN AS A FIELD (level 3 — render/treecards3d.js far): one impostor has no shadows of its own, so what the crown does to its own
  //    light is baked into what is photographed. A grid of leaf-area density over the whole tree (≤ 56 cells a side); at a point:
  //      sky   the share of the sun's sky seen from there through the foliage (OCC_DIRS, as occlusion: exp(−G · Σ density · step)) — the
  //            crown's inside and underside are darker, its outer leaves open
  //      out   the BENT normal: the mean open direction over the whole sphere (26 ways) — the way out of the foliage. Lit by it, a crown
  //            shades as the volume it is: bright towards the sun, dark away from it — what its own shadow does on the real tree
  //    crown(built) → { at(x, y, z) → [sky, ox, oy, oz] (worked out once a cell), cell, dims, ms() }
  const SPH = (() => { const d = []; for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) if (x || y || z) d.push(nrm([x, y, z])); return d; })();
  function crown(b) {
    // (b.crownOf { pos [x, y, z …] (points of the foliage), area (m²) }: a crown that was not grown here — a MODEL species, render/treemodel.js)
    const C = b.crownOf || null, { SPECIES, TEMPLATES } = TH(), S = C ? null : SPECIES[b.species], broad = !!C || S.kind === 'broad', L = C || (broad ? b.leaf : b.needle), P = L.pos;
    const nv = C ? 1 : broad ? b.leaf.nv : TEMPLATES[S.template].pts.length * S.per, ne = Math.floor(P.length / 3 / Math.max(1, nv)), lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) { const v = P[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    if (!ne) return { at: () => [1, 0, 0, 1], cell: 1, dims: [0, 0, 0], ms: () => 0 };
    const ext = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), cell = Math.max(0.04, ext / 54), D = [0, 1, 2].map((k) => Math.floor((hi[k] - lo[k]) / cell) + 3);
    for (let k = 0; k < 3; k++) lo[k] -= cell;
    const grid = new Float32Array(D[0] * D[1] * D[2]), rho = (C ? C.area : b.stats.leafArea || 0) / ne / (cell * cell * cell), G = 0.5, step = cell * 0.8;
    const id = (x, y, z) => { const ix = Math.floor((x - lo[0]) / cell), iy = Math.floor((y - lo[1]) / cell), iz = Math.floor((z - lo[2]) / cell); return ix < 0 || iy < 0 || iz < 0 || ix >= D[0] || iy >= D[1] || iz >= D[2] ? -1 : (iz * D[1] + iy) * D[0] + ix; };
    for (let i = 0; i < ne; i++) { let x = 0, y = 0, z = 0; for (let v = i * nv; v < (i + 1) * nv; v++) { x += P[v * 3]; y += P[v * 3 + 1]; z += P[v * 3 + 2]; } const g = id(x / nv, y / nv, z / nv); if (g >= 0) grid[g] += rho; }
    const memo = new Map(); let ms = 0;
    const tau = (x0, y0, z0, g0, d) => { let t = 0; for (let s = step; ; s += step) { const g = id(x0 + d[0] * s, y0 + d[1] * s, z0 + d[2] * s); if (g < 0) break; if (g !== g0) t += grid[g] * step; } return t; };
    const at = (x, y, z) => {
      const g0 = id(x, y, z); if (g0 < 0) return [1, 0, 0, 1];
      let r = memo.get(g0); if (r) return r; const t0 = Date.now();
      // (from the cell's middle: every point of a cell the same answer)
      const ix = g0 % D[0], iy = Math.floor(g0 / D[0]) % D[1], iz = Math.floor(g0 / (D[0] * D[1])), cx = lo[0] + (ix + 0.5) * cell, cy = lo[1] + (iy + 0.5) * cell, cz = lo[2] + (iz + 0.5) * cell;
      let sky = 0; for (const d of OCC_DIRS) sky += Math.exp(-G * tau(cx, cy, cz, g0, d)); sky /= OCC_DIRS.length;
      const o = [0, 0, 0]; for (const d of SPH) { const v = Math.exp(-G * tau(cx, cy, cz, g0, d)); o[0] += d[0] * v; o[1] += d[1] * v; o[2] += d[2] * v; }
      const l = Math.hypot(o[0], o[1], o[2]); r = l > 0.05 ? [sky, o[0] / l, o[1] / l, o[2] / l] : [sky, 0, 0, 1];
      memo.set(g0, r); ms += Date.now() - t0; return r;
    };
    return { at, cell, dims: D, ms: () => ms };
  }

  // ── THE LEVEL POLICY, by the tree's size ON SCREEN (owner 2026-11-12: never by distance) — a share of the view's height:
  //    cards   level 2 (the clump cards) below it; 0 = this species has no card level: it stays the tree until it is the impostor
  //    far     level 3 (ONE impostor) below it
  //    vol     how far the impostor's light follows the crown as a volume (crown().out) instead of each leaf's own face: a broadleaf's
  //            small leaves at every angle → mostly the volume; a palm's great leaves are surfaces → mostly their own
  //    JUDGED BY EYE, species by species (owner 2026-12-07; the lab's HiresLab.levels sheets — every level 1:1 at 400 · 200 · 100 · 50 px beside
  //    level 0, docs/ROADMAP-trees-hires.md §6h). What the sheets showed:
  //    · small leaves on fine twigs and every needle tree: three crossed cards a clump read as the tree from 200 px down — kept
  //    · a WEEPING crown is a veil: its hanging shoots' leaves are thinner than a card's texel, a cut made bright ribbons of them → `veil`
  //      (coverage as a soft ramp) on a finer atlas; birch and poplar a little. NOT the needle trees: a veil let the sky through a far spruce
  //    · LARGE leaves and FRONDS (laurel, strelitzia, banana, every palm, the sago): a leaf is larger than its clump's card is deep — crossed
  //      cards show flat sheets and black undersides. Their level 0 is light (20–450 k triangles): `cards: 0` — the plant itself until the impostor
  //    · the impostor holds from ~100 px down for every species (its photographs are 96 px); dense round crowns (boxwood) and the palms,
  //      whose silhouette is the whole look, earlier or later by their own row; the lady palm's canes are thinner than a photograph's pixel (a haze where they stand): its impostor only when tiny
  //    cards / far: a share of the view's height (0 = no such level) · vol: the impostor's light as a volume · veil 0…1 · atlas: the cards' atlas
  //    · tone: the measured colour gain × this (a veil seen against its own shade reads darker than its leaves measure)
  //    · a jacaranda's leaf is a fern of leaflets finer than a card's texel: its cards are blotches until the tree is small (cards 0.15);
  //      the shore tree's leathery leaves are the laurel's case — no cards; a bamboo's thin leaves are a veil on the finer atlas
  //    · hue: how far the measured gain may shift a channel from the brightness (0.15). A royal palm: 0.03 — half of what its impostor
  //      shows is a pale grey trunk, and a hue fitted to the whole picture turned it pink
  const POLICY = { _: { cards: 0.25, far: 0.1, vol: 0.7, veil: 0, atlas: 1024, tone: 1, hue: 0.15 },
    maple: {}, oak: {}, ash: {}, beech: {}, birch: { veil: 0.15 }, poplar: { veil: 0.15 },
    willow: { cards: 0.2, veil: 0.5, atlas: 2048, far: 0.08, tone: 0.82 },
    scotspine: { cards: 0.35 }, pine: { cards: 0.35 }, spruce: { cards: 0.35 }, fir: { cards: 0.35 }, larch: { cards: 0.35 },
    shrub: { cards: 0, far: 0.12 }, laurel: { cards: 0, far: 0.12, vol: 0.5 }, boxwood: { cards: 0, far: 0.14, vol: 0.5 },
    strelitzia: { cards: 0, far: 0.07, vol: 0.3 }, banana: { cards: 0, far: 0.07, vol: 0.3 }, sago: { cards: 0, far: 0.07, vol: 0.4, veil: 0.5 },
    datepalm: { cards: 0, far: 0.08, vol: 0.4, veil: 0.5 }, coconut: { cards: 0, far: 0.08, vol: 0.4, veil: 0.5 },
    mexicanfan: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 }, californiafan: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 }, windmill: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 },
    bismarckia: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 }, cabbagepalm: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 }, chinesefan: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 },
    jacaranda: { cards: 0.15, veil: 0.3 }, coastal: { cards: 0, far: 0.12, vol: 0.5 }, royal: { cards: 0, far: 0.08, vol: 0.4, veil: 0.5, hue: 0.03 }, bamboo: { cards: 0.2, far: 0.08, veil: 0.4, atlas: 2048 },
    mediterraneanfan: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 }, ladypalm: { cards: 0, far: 0.04, vol: 0.4, veil: 0.3 }, paurotis: { cards: 0, far: 0.08, vol: 0.4, veil: 0.3 } };
  // (the species ported from the app's earlier sets — model/treehires.js `port`: each takes the levels and the evergreen's year of the one it is like)
  const LIKE = { canarydate: 'datepalm', sylvester: 'datepalm', pygmydate: 'datepalm', triangle: 'datepalm', pindo: 'datepalm', queen: 'coconut', kentia: 'coconut', parlor: 'coconut', bamboopalm: 'coconut', fishtail: 'coconut', areca: 'coconut',
    bottle: 'royal', spindle: 'royal', christmas: 'royal', foxtail: 'royal', king: 'royal', tussock: 'strelitzia', ryegrass: 'strelitzia', bluegrass: 'strelitzia', fescue: 'strelitzia', bermuda: 'strelitzia', meadowgrass: 'strelitzia', timothy: 'strelitzia', wildoat: 'strelitzia', bluefescue: 'strelitzia', fountaingrass: 'strelitzia', feathergrass: 'strelitzia', pampas: 'strelitzia', miscanthus: 'strelitzia', beachgrass: 'strelitzia', reed: 'strelitzia', cattail: 'strelitzia', rush: 'strelitzia', sedge: 'strelitzia', papyrus: 'strelitzia', sawpalmetto: 'mediterraneanfan', yucca: 'strelitzia', cordyline: 'strelitzia', dragontree: 'strelitzia', ponytail: 'strelitzia', hedge: 'boxwood', umbrella: 'jacaranda' };
  for (const k in LIKE) if (!POLICY[k]) POLICY[k] = POLICY[LIKE[k]];
  const policy = (sp) => Object.assign({}, POLICY._, POLICY[sp] || {});

  // ── OUTLINES: the same units as a drawing — the PLAN and ELEVATION symbol of a tree (owner's reference sheet 2026-12-06: a canopy outline
  //    for every foliage pad, the limbs as axes). outline(built, { view: 'plan' | 'elevation', az (the elevation's bearing, rad), by: 'limb' |
  //    'clump' }) → { pads: [{ id, poly [[u, v] …] (the pad's convex outline, counter-clockwise, m), c [u, v], area (m²), n (leaves /
  //    fascicles) }], limbs: [[[u, v] …] …] (the shared wood's axes: the trunk first, then every limb from where it leaves its parent), box }
  //    by 'limb' (default): one pad a first-order limb — what a plan draws; 'clump': one a clump below the cut — the LOD units themselves;
  //    'bough': the foliage masses between the two — every subtree under a wood radius chosen so that about `pads` (48) of them bear the
  //    crown: what a detailed drawing shows (owner 2026-12-06: "more detailed lines").
  //    detail (true | the lobe size, m; default 2.2 % of H): every pad also gets `lines` — its foliage's scalloped edge as closed loops (the
  //    outer ones counter-clockwise, the first the largest; gaps clockwise) — and `cover`, the area inside them (m²); `poly` stays the hull.
  //    wood (true | the least radius, m): `wood`, a Float32Array of the skeleton's segments [u0, v0, u1, v1, r0, r1, depth] × n (r0 → r1: the taper along it), to draw the
  //    trunk and limbs at their true width. Every pad carries `depth`: how near the viewer its foliage is (elevation: metres towards the
  //    eye; plan: its height) — draw far to near and the nearer pads cover the lines behind them.
  // a pad's LINES (outline { detail }): the scalloped edge of its foliage, as a hand draws a canopy — every leaf point a cone `lobe` metres wide
  // on a small grid, the contour at half its height (marching squares, the inside on the left), one corner-cutting pass. Closed loops: the
  // outer ones counter-clockwise (area > 0), gaps in the foliage clockwise (area < 0); specks under a lobe's own size are left out.
  function loops(pts, lobe) {
    const cell = lobe / 2.5, m = lobe + cell * 1.5, k = Math.ceil(lobe / cell); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
    x0 -= m; y0 -= m; const nx = Math.ceil((x1 + m - x0) / cell) + 1, ny = Math.ceil((y1 + m - y0) / cell) + 1, F = new Float32Array(nx * ny);
    for (const p of pts) {
      const gx = (p[0] - x0) / cell, gy = (p[1] - y0) / cell, i1 = Math.min(nx - 1, Math.floor(gx + k)), j1 = Math.min(ny - 1, Math.floor(gy + k));
      for (let j = Math.max(0, Math.ceil(gy - k)); j <= j1; j++) for (let i = Math.max(0, Math.ceil(gx - k)); i <= i1; i++) { const v = 1 - Math.hypot(i - gx, j - gy) * cell / lobe; if (v > F[j * nx + i]) F[j * nx + i] = v; }
    }
    // (an edge's id: 2 × its lower-left node, + 1 for the edge going up from it; a contour segment runs from one edge to the next)
    const nxt = new Map(), at = (id) => { const c = id >> 1, i = c % nx, j = (c - i) / nx, a = F[c], b = F[id & 1 ? c + nx : c + 1], t = Math.min(1, Math.max(0, (0.5 - a) / (b - a || 1e-9))); return id & 1 ? [x0 + i * cell, y0 + (j + t) * cell] : [x0 + (i + t) * cell, y0 + j * cell]; };
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const c = j * nx + i, q = (F[c] >= 0.5 ? 1 : 0) | (F[c + 1] >= 0.5 ? 2 : 0) | (F[c + nx + 1] >= 0.5 ? 4 : 0) | (F[c + nx] >= 0.5 ? 8 : 0); if (!q || q === 15) continue;
      const B = 2 * c, L = B + 1, R = 2 * (c + 1) + 1, T = 2 * (c + nx);
      if (q === 1 || q === 5) nxt.set(B, L); if (q === 2 || q === 10) nxt.set(R, B); if (q === 4 || q === 5) nxt.set(T, R); if (q === 8 || q === 10) nxt.set(L, T);
      if (q === 3) nxt.set(R, L); else if (q === 6) nxt.set(T, B); else if (q === 12) nxt.set(L, R); else if (q === 9) nxt.set(B, T);
      else if (q === 7) nxt.set(T, L); else if (q === 11) nxt.set(R, T); else if (q === 13) nxt.set(B, R); else if (q === 14) nxt.set(L, B);
    }
    const seen = new Set(), out = [], min = lobe * lobe;
    for (const s of nxt.keys()) {
      if (seen.has(s)) continue; const raw = []; for (let e = s; e !== undefined && !seen.has(e); e = nxt.get(e)) { seen.add(e); raw.push(at(e)); }
      if (raw.length < 4) continue; const lp = [], n = raw.length; let a = 0;
      for (let i = 0; i < n; i++) { const p = raw[i], q = raw[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; lp.push([p[0] * 0.75 + q[0] * 0.25, p[1] * 0.75 + q[1] * 0.25], [p[0] * 0.25 + q[0] * 0.75, p[1] * 0.25 + q[1] * 0.75]); }
      a /= 2; if (a > min * 1.2 || a < -min * 0.6) { lp.area = a; out.push(lp); }
    }
    return out.sort((p, q) => q.area - p.area);
  }

  function outline(b, o) {
    o = o || {}; const C = o.C || clumps(b), S = TH().SPECIES[b.species], broad = S.kind === 'broad', L = broad ? b.leaf : b.needle, own = broad ? C.leafClump : C.fasClump;
    const nv = own.length ? L.pos.length / 3 / own.length : 0, az = o.az || 0, ca = Math.cos(az), sa = Math.sin(az), elev = o.view === 'elevation';
    const P = elev ? (x, y, z) => [x * ca + y * sa, z] : (x, y) => [x, y], Dp = elev ? (x, y) => x * sa - y * ca : (x, y, z) => z;
    const N = b.nodes, lobe = o.detail ? (o.detail > 0 && o.detail !== true ? +o.detail : Math.max(0.05, b.H * 0.022)) : 0;
    const dk = (root.TreeAnnual || require('./treeannual.js')).DROOP, dd = b.droop != null ? b.droop : (dk && dk[b.species]) || 0, drz = (n) => { if (!dd) return n.z; const r = Math.hypot(n.x, n.y); return Math.max(n.z * 0.5, n.z - dd * (r + 0.04 * r * r)); };
    // the pads: every leaf's / fascicle's base and tip, by its limb (the wind's limb pivot of its clump's root: one a first-order branch) or clump
    // (a bough: walk up from a clump's root while the wood stays under a radius; that radius by bisection, for about `pads` boughs)
    let bough = null;
    if (o.by === 'bough') {
      const used = new Uint8Array(C.list.length); for (let i = 0; i < own.length; i++) used[own[i]] = 1;
      const top = (c, r) => { let i = C.list[c].root; for (let p = N[i].parent; p >= 0 && N[p].r < r; p = N[p].parent) i = p; return i; };
      const count = (r) => { const S2 = new Set(); for (let c = 0; c < used.length; c++) if (used[c]) S2.add(top(c, r)); return S2.size; };
      let lo = C.rCut, hi = N[0].r * 1.01; const want = o.pads || 48;
      for (let it = 0; it < 14; it++) { const mid = Math.sqrt(lo * hi); if (count(mid) > want) lo = mid; else hi = mid; }
      const memo = new Int32Array(C.list.length).fill(-1); bough = (c) => (memo[c] >= 0 ? memo[c] : (memo[c] = top(c, hi)));
    }
    const key = o.by === 'clump' ? (c) => c : bough || ((c) => b.wind.nodeLimb[C.list[c].root] || -1 - c), G = new Map();
    for (let i = 0; i < own.length; i++) {
      const k = key(own[i]); let g = G.get(k); if (!g) { G.set(k, g = []); g.depth = 0; }
      for (const v of [i * nv, i * nv + 2]) { g.push(P(L.pos[v * 3], L.pos[v * 3 + 1], L.pos[v * 3 + 2])); g.depth += Dp(L.pos[v * 3], L.pos[v * 3 + 1], L.pos[v * 3 + 2]); }
    }
    const cross = (a, c, d) => (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]);
    const hull = (pts) => { pts.sort((a, c) => a[0] - c[0] || a[1] - c[1]); const lo = [], up = [];
      for (const q of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
      for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
      lo.pop(); up.pop(); return lo.concat(up); };
    const pads = [], box = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [id, pts] of G) {
      if (pts.length < 6) continue; const n = pts.length / 2, lines = lobe ? loops(pts, lobe) : null, poly = hull(pts); if (poly.length < 3) continue;   // (hull sorts pts: the lines first)
      let a = 0, cx = 0, cy = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length], w = p[0] * q[1] - q[0] * p[1]; a += w; cx += (p[0] + q[0]) * w; cy += (p[1] + q[1]) * w; }
      if (a <= 1e-9) continue;
      for (const p of poly) { box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); }
      const pd = { id, poly, c: [cx / (3 * a), cy / (3 * a)], area: a / 2, n, depth: pts.depth / pts.length };
      if (lines) { pd.lines = lines; pd.cover = lines.reduce((t, l) => t + l.area, 0); for (const l of lines) for (const p of l) { box[0] = Math.min(box[0], p[0]); box[1] = Math.min(box[1], p[1]); box[2] = Math.max(box[2], p[0]); box[3] = Math.max(box[3], p[1]); } }
      pads.push(pd);
    }
    pads.sort((x, y) => y.area - x.area);
    // the limbs: the shared wood (r ≥ the cut) as axes — an axis runs on through each node's main child; a side limb starts at its parent
    const sh = (i) => i >= 0 && N[i].sk && N[i].r >= C.rCut, limbs = [], pt = (n) => P(n.x, n.y, drz(n));
    for (let i = 0; i < N.length; i++) {
      if (!sh(i)) continue; const p = N[i].parent; if (p >= 0 && sh(p) && N[p].main === i) continue;      // (not a start: its parent's axis runs through it)
      const line = p >= 0 ? [pt(N[p])] : []; for (let k = i; sh(k); k = N[k].main) line.push(pt(N[k]));
      if (line.length > 1) { limbs.push(line); for (const q of line) { box[0] = Math.min(box[0], q[0]); box[1] = Math.min(box[1], q[1]); box[2] = Math.max(box[2], q[0]); box[3] = Math.max(box[3], q[1]); } }
    }
    const out = { view: elev ? 'elevation' : 'plan', by: o.by === 'clump' ? 'clump' : bough ? 'bough' : 'limb', pads, limbs, box };
    if (lobe) out.lobe = lobe;
    if (o.wood) {
      const rMin = o.wood > 0 && o.wood !== true ? +o.wood : 0, W = [];
      for (let i = 0; i < N.length; i++) { const n = N[i]; if (!n.sk || n.parent < 0 || n.r < rMin) continue; const p = N[n.parent], a = pt(p), q = pt(n); W.push(a[0], a[1], q[0], q[1], p.main === i ? p.r : n.r, n.r, Dp(n.x, n.y, n.z)); }
      out.wood = new Float32Array(W);
    }
    return out;
  }

  // THE PLAN DRAWING, COMPACT (2026-12-09 — the app's plan views: render/treehiresapp.js drawing → model/tree.js planPrims): outline()'s plan as
  // flat arrays a worker can hand over — metres, y up, the plant's own frame:
  //   hull [x, y …] (everything's convex outline: the symbol while small) · pads { a [x, y …], off } (a convex pad a bough, the far / low
  //   ones first) · loops { a, off, pad } (the scalloped canopy lines, thinned to ≤ o.points points; pad[j] = pad j's first loop)
  //   cover [1 a limb of wood: a bough lies over it] ·
  //   pads / loops / vis: a = Int16, a point = o + a[i] · q (hull, sil, wood stay metres)
  //   vis1 / vis2 { a, off } = the pads' / the canopy lines' VISIBLE parts (open lines: what the boughs over a bough leave of it)
  //   o.view 'elevation' + o.az: the same from the side (x = along the view, y = up) · wood [x0, y0, x1, y1, r …] (the limbs at true width, the thickest first,
  //   ≤ o.segs) · trunk (its radius, m) · box · H. null: nothing to draw (a plant with no foliage pads).
  function drawing(b, o) {
    o = o || {};
    const D = outline(b, { view: o.view === 'elevation' ? 'elevation' : 'plan', az: o.az || 0, C: o.C, by: 'bough', detail: true, wood: b.H * 0.001 });
    if (!D.pads.length) {                                                // an all-stem plant (a rush, papyrus): its stems' outline is its pad
      const W0 = D.wood || [], q = []; for (let i = 0; i < W0.length; i += 7) { q.push([W0[i], W0[i + 1]], [W0[i + 2], W0[i + 3]]); }
      if (q.length < 3) return null;
      const cr = (a, c, d) => (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]); q.sort((a, c) => a[0] - c[0] || a[1] - c[1]); const lo = [], up = [];
      for (const p of q) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
      for (let i = q.length - 1; i >= 0; i--) { const p = q[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
      lo.pop(); up.pop(); const poly = lo.concat(up); if (poly.length < 3) return null;
      D.stems = true; D.pads = [{ poly, lines: null, depth: 0 }]; D.box = [Math.min(...poly.map((p) => p[0])), Math.min(...poly.map((p) => p[1])), Math.max(...poly.map((p) => p[0])), Math.max(...poly.map((p) => p[1]))];
    }
    D.pads.sort((p, q) => p.depth - q.depth);                            // (a nearer / higher bough covers the ones behind)
    // PACKED (2026-12-10): the lines' points as Int16 steps off the box's middle (q metres a step: a 20 m tree → 0.4 mm) — half the
    // bytes of floats; a point = o + a[i] · q (model/tree.js grownDraw reads them so).
    const PO = [(D.box[0] + D.box[2]) / 2, (D.box[1] + D.box[3]) / 2], PQ = Math.max(D.box[2] - D.box[0], D.box[3] - D.box[1], 1e-6) * 0.55 / 32000;
    const pk = (v) => { const r = Math.round(v / PQ); return r > 32767 ? 32767 : r < -32767 ? -32767 : r; };
    const flat = (lists) => { const off = new Uint32Array(lists.length + 1); let n = 0; lists.forEach((l, i) => { off[i] = n; n += l.length; }); off[lists.length] = n;
      const a = new Int16Array(n * 2); let k = 0; for (const l of lists) for (const p of l) { a[k++] = pk(p[0] - PO[0]); a[k++] = pk(p[1] - PO[1]); } return { a, off }; };
    const thin = (l, t) => { const out = [l[0]]; for (let i = 1; i < l.length; i++) { const q = out[out.length - 1]; if (Math.hypot(l[i][0] - q[0], l[i][1] - q[1]) >= t) out.push(l[i]); } return out.length >= 3 ? out : null; };
    // ROUNDED PADS (2026-12-10): a bough's hull with its corners cut twice — a soft pad, not a faceted polygon
    for (const pd of D.pads) { let p = thin(pd.poly, b.H * 0.012) || pd.poly; for (let it = 0; it < 2; it++) { const q = []; for (let i = 0; i < p.length; i++) { const a = p[i], c = p[(i + 1) % p.length]; q.push([a[0] * 0.75 + c[0] * 0.25, a[1] * 0.75 + c[1] * 0.25], [a[0] * 0.25 + c[0] * 0.75, a[1] * 0.25 + c[1] * 0.75]); } p = q; } pd.round = p; }
    let loops = []; const padOf = []; D.pads.forEach((pd, j) => { for (const l of (pd.lines && pd.lines.length ? pd.lines : [pd.round]) ) { loops.push(l); padOf.push(j); } });
    const cap = o.points || 4000; let tol = b.H * 0.004;
    let owner = padOf;
    for (let it = 0; it < 10; it++) { const t = [], ow = []; loops.forEach((l, i) => { const q = thin(l, tol); if (q) { t.push(q); ow.push(padOf[i]); } }); if (it === 9 || t.reduce((n, l) => n + l.length, 0) <= cap) { loops = t; owner = ow; break; } tol *= 1.5; }
    const pad = new Uint32Array(D.pads.length + 1); { let i = 0; for (let j = 0; j < D.pads.length; j++) { pad[j] = i; while (i < owner.length && owner[i] === j) i++; } pad[D.pads.length] = loops.length; }
    const cross = (a, c, d) => (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]);
    const pts = []; for (const pd of D.pads) for (const p of pd.poly) pts.push(p);
    pts.sort((a, c) => a[0] - c[0] || a[1] - c[1]); const lo = [], up = [];
    for (const q of pts) { while (lo.length > 1 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (up.length > 1 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    lo.pop(); up.pop(); const hull = new Float32Array((lo.length + up.length) * 2); lo.concat(up).forEach((p, i) => { hull[i * 2] = p[0]; hull[i * 2 + 1] = p[1]; });
    // its SILHOUETTE: the farthest foliage a direction (96) around the pads' middle — tighter than the hull (a cone's skirt, a palm's
    // gaps between fronds), the wash under an elevation's lines and the symbol while small
    let mx = 0, my = 0; for (const p of pts) { mx += p[0]; my += p[1]; } mx /= pts.length || 1; my /= pts.length || 1;
    const NS = 96, rad = new Float32Array(NS);
    for (const pd of D.pads) { const P = pd.poly; for (let i = 0; i < P.length; i++) { const a = P[i], c = P[(i + 1) % P.length], n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / (b.H * 0.01)));
      for (let k = 0; k < n; k++) { const x = a[0] + (c[0] - a[0]) * k / n - mx, y = a[1] + (c[1] - a[1]) * k / n - my, r = Math.hypot(x, y), j = ((Math.round(Math.atan2(y, x) / (2 * Math.PI) * NS) % NS) + NS) % NS; if (r > rad[j]) rad[j] = r; } } }
    const sil = new Float32Array(NS * 2);
    for (let j = 0; j < NS; j++) { const r = Math.max(rad[j], 0.6 * Math.max(rad[(j + 1) % NS], rad[(j + NS - 1) % NS])), a = j / NS * 2 * Math.PI; sil[j * 2] = mx + Math.cos(a) * r; sil[j * 2 + 1] = my + Math.sin(a) * r; }
    // THE VISIBLE LINES (2026-12-10): each bough's line less what the boughs over it cover — the drawing without fills (a wash,
    // lines only) shows no hidden line. A line is walked in steps; where it goes under / comes out, the crossing by bisection.
    const boxOf = (P) => { const q = [Infinity, Infinity, -Infinity, -Infinity]; for (const p of P) { if (p[0] < q[0]) q[0] = p[0]; if (p[1] < q[1]) q[1] = p[1]; if (p[0] > q[2]) q[2] = p[0]; if (p[1] > q[3]) q[3] = p[1]; } return q; };
    const inP = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], d = P[j]; if ((a[1] > y) !== (d[1] > y) && x < (d[0] - a[0]) * (y - a[1]) / (d[1] - a[1]) + a[0]) c = !c; } return c; };
    const visible = (lines, occ) => {
      const out = [], step = b.H * 0.02;
      const hid = (x, y, j) => { for (let k = j + 1; k < occ.length; k++) { const o = occ[k]; if (x < o.b[0] || x > o.b[2] || y < o.b[1] || y > o.b[3]) continue; if (inP(o.P, x, y)) return true; } return false; };
      for (const ln of lines) {
        const l = ln.l, j = ln.j, n = l.length; let ph = hid(l[0][0], l[0][1], j), cur = ph ? null : [l[0]];
        for (let i = 0; i < n; i++) {
          const a = l[i], c = l[(i + 1) % n], m = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / step)); let pa = a;
          for (let s = 1; s <= m; s++) {
            const q = s === m ? c : [a[0] + (c[0] - a[0]) * s / m, a[1] + (c[1] - a[1]) * s / m], h = hid(q[0], q[1], j);
            if (h !== ph) {
              let lo = pa, hi = q; for (let it = 0; it < 6; it++) { const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2]; if (hid(mid[0], mid[1], j) === ph) lo = mid; else hi = mid; }
              if (ph) cur = [hi]; else { cur.push(lo); if (cur.length > 1) out.push(cur); cur = null; }
              ph = h;
            }
            if (!h && s === m) cur.push(c);
            pa = q;
          }
        }
        if (cur && cur.length > 1) out.push(cur);
      }
      return out;
    };
    const occ1 = D.pads.map((pd) => ({ P: pd.round, b: boxOf(pd.round) }));
    const occ2 = D.pads.map((pd, j) => { const P = pad[j] < pad[j + 1] ? loops[pad[j]] : pd.round; return { P, b: boxOf(P) }; });
    const vis1 = visible(D.pads.map((pd, j) => ({ l: pd.round, j })), occ1), vis2 = visible(loops.map((l, i) => ({ l, j: owner[i] })), occ2);
    const W = D.wood || [], order = []; for (let i = 0; i < W.length; i += 7) order.push(i);
    order.sort((x, y) => (W[y + 4] + W[y + 5]) - (W[x + 4] + W[x + 5])); const ns = Math.min(order.length, o.segs || 600), wood = new Float32Array(ns * 5);
    for (let k = 0; k < ns; k++) { const i = order[k]; wood.set([W[i], W[i + 1], W[i + 2], W[i + 3], (W[i + 4] + W[i + 5]) / 2], k * 5); }
    // WHICH LIMBS A BOUGH COVERS (2026-12-10): a limb whose middle lies under a bough that is over / nearer than it — the drawing
    // puts those under the boughs (a trunk and the limbs in the open stay on top)
    const cover = new Uint8Array(ns), dm = b.H * 0.02;
    if (!D.stems) for (let k = 0; k < ns; k++) { const i = order[k], x = (W[i] + W[i + 2]) / 2, y = (W[i + 1] + W[i + 3]) / 2, dz = W[i + 6];
      for (let j = 0; j < occ2.length; j++) { const o2 = occ2[j]; if (D.pads[j].depth <= dz - dm || x < o2.b[0] || x > o2.b[2] || y < o2.b[1] || y > o2.b[3]) continue; if (inP(o2.P, x, y)) { cover[k] = 1; break; } } }
    return { H: b.H, view: D.view, box: D.box, q: PQ, o: PO, hull, sil, pads: flat(D.pads.map((pd) => pd.round)), loops: Object.assign(flat(loops), { pad }), vis1: flat(vis1), vis2: flat(vis2), wood, cover, trunk: b.nodes && b.nodes[0] ? b.nodes[0].r : 0 };
  }

  const api = { season, get SEASON() { return SEASON; }, clumps, cards, count, occlusion, crown, policy, POLICY, outline, drawing };
  root.TreeLevels = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
