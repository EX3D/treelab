/* ─── model/conifershoots.js — the conifers' SHOOT SYSTEMS (the high-resolution tree's foliage, model/treehires.js): a branch end grown the way the species grows — annual shoots, a whorl of side buds at each year's end, needles kept a set number of years — as a few reusable SPRAYS a species, placed on the grower's skeleton. window.ConiferShoots
 *
 *   Why (owner 2026-12-06: "real algorithms for each species … photorealistic, and compatible with 3D representation and LOD,
 *   cluster detail and impostor systems"): the skeleton (model/plantgrow.js) ends in limbs 3–4 cm thick, one node every 0.2–0.4 m. What makes a pine a pine sits
 *   below that: the yearly shoot, the whorl at its tip, how many years the needles stay, which way the twigs turn. That is grown HERE, by rule:
 *
 *     each year a shoot's end bud makes the next shoot (× tk) and a whorl of side shoots (× lk, `ang` off the axis) — as many as the bearing
 *     shoot is long (`whorl`: a strong shoot 3–4, a weak one none: the fine branching thins out by itself); the shoots turn up (pine candles),
 *     hang (spruce combs, larch) or keep their plane (fir plates); needles stay `ret` years, fewer in the shade of the shoots above (a pad's
 *     flat, bare underside); a shoot left without needles and without living children is shed.
 *
 *   Sources for the numbers: LIGNUM (Scots pine, shoot-based: Perttunen et al. 1996 / Sievänen et al. 2008); Norway spruce crown architecture
 *   (branching angles by order, most growth in orders 1–2; comb / brush / plate branching types — Schmidt-Vogt); needle age by species
 *   (P. sylvestris 3–4 years in mid-Europe, P. abies 6–8, Abies 8–10); field guides for needle length / width / density.
 *
 *   A SPRAY is a prototype: sprays(species) = 24 a species (end | side × three vigours × level | steep × two variants), in its own frame
 *   (x along the shoot, z up, metres), grown once and cached. A tree = the grower's wood + ~600–1800 sprays, each a frame + a scale — an
 *   ASSEMBLY of instanced parts: the same list feeds level 0 (expanded to triangles today), the per-clump cards, a cluster-LOD / instanced
 *   renderer and the plan / elevation outlines. Every spray has two detail steps from the same shoots:
 *     hero   every fascicle at its true size and count, every twig                                 (the clumps next to the camera)
 *     tree   each needled shoot = crossed FINS (its brush seen from a distance: the opacity) + 1 fascicle in `stand` at true length
 *            (the silhouette); twigs only where bare                                                (the whole tree, held to the budget)
 *   No random numbers outside the cached prototypes: sites(T) → the sprays of a tree, count(…) → exactly what emit(…) will make.
 */
(function (root) {
  'use strict';
  const D = Math.PI / 180, GOLD = 137.508 * D;
  const rng = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const hash = (a, b) => { let h = (Math.imul(a + 1, 2654435761) ^ Math.imul(b + 7, 40503)) >>> 0; h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13; return h >>> 0; };
  const nrm = (v) => { const L = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / L, v[1] / L, v[2] / L]; };
  const crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const mix = (a, b, ka, kb) => [a[0] * ka + b[0] * kb, a[1] * ka + b[1] * kb, a[2] * ka + b[2] * kb];

  // ── the species (m, degrees). years: a spray's age at a shoot END (a side spray is a year younger); L: the yearly shoot of a strong lit
  //    shoot; vig: × by the spot's light class; tk / lk: the next year's leader / a side shoot against the shoot bearing them; whorl: side
  //    shoots by the bearing shoot's length [[≥ m, n] …]; maxOrder: no side shoots beyond; ang: off the axis; round 1 = the whorl all round
  //    the shoot, 0 = left and right in the spray's plane (out: how far out of it, 0…1); up: the turn a year (+ up, − hanging), upSide: the
  //    same for a side spray (spruce: the limb's end lifts, its side twigs hang); ret: years the needles stay, retK: how full each year is;
  //    bare: the leafless foot of a yearly shoot; fpm: fascicles a metre of shoot; needle length / width, per fascicle; needleAng off the
  //    shoot; ranks 2 = parted flat (fir); fins: planes of the distance brush, fill: × the brush's radius;
  //    shoots: the most yearly shoots a tree's sprays may hold (a finer skeleton → younger sprays: sites() takes years off until they fit);
  //    limb: side sprays hang from the grower's lit wood up to this age (years); wood: a needled shoot this old or older gets its own twig in the tree step; rosette: needles on wood older than a year sit on
  //    short shoots, `tuft` each (larch); shadeK: needles lost under the shoots above; young / old: needle colour × by age (this year → oldest)
  const RULES = {
    scotspine: { shoots: 84000, limb: 7, years: 5, L: 0.115, vig: [0.62, 0.8, 1], tk: 0.96, lk: 0.64, whorl: [[0.088, 3], [0.06, 2], [0.04, 1]], maxOrder: 3, ang: 50, round: 1, up: 0.3, upSide: 0.3, ret: 3, retK: [1, 0.95, 0.6],
      bare: 0.18, fpm: 680, needle: 0.055, needleD: 0.0016, per: 2, needleAng: 46, fins: 2, fill: 0.62, wood: 2, shadeK: 0.5, young: [1.12, 1.1, 0.8], old: [0.82, 0.9, 1.0] },
    pine: { shoots: 46000, limb: 7, years: 6, L: 0.14, vig: [0.6, 0.8, 1], tk: 0.95, lk: 0.6, whorl: [[0.11, 3], [0.075, 2], [0.05, 1]], maxOrder: 3, ang: 55, round: 1, up: 0.34, upSide: 0.34, ret: 4, retK: [1, 1, 0.85, 0.5],
      bare: 0.12, fpm: 480, needle: 0.11, needleD: 0.0017, per: 2, needleAng: 40, fins: 2, fill: 0.55, wood: 2, shadeK: 0.45, young: [1.1, 1.1, 0.85], old: [0.8, 0.86, 0.9] },
    spruce: { shoots: 230000, limb: 12, years: 7, L: 0.095, vig: [0.6, 0.8, 1], tk: 0.97, lk: 0.72, whorl: [[0.062, 2], [0.04, 1]], maxOrder: 3, ang: 52, round: 0, out: 0.3, up: 0.06, upSide: -0.3, ret: 7, retK: [1, 1, 1, 0.9, 0.75, 0.55, 0.35],
      bare: 0, fpm: 1700, needle: 0.017, needleD: 0.0011, per: 1, needleAng: 58, fins: 2, fill: 0.8, wood: 3, shadeK: 0.3, young: [1.2, 1.25, 0.85], old: [0.72, 0.8, 0.85] },
    fir: { shoots: 210000, limb: 12, years: 7, L: 0.085, vig: [0.6, 0.8, 1], tk: 0.97, lk: 0.74, whorl: [[0.058, 2], [0.036, 1]], maxOrder: 3, ang: 62, round: 0, out: 0.04, up: 0.02, upSide: -0.02, ret: 8, retK: [1, 1, 1, 1, 0.9, 0.8, 0.65, 0.5],
      bare: 0, fpm: 1500, needle: 0.024, needleD: 0.0021, per: 1, needleAng: 78, ranks: 2, fins: 1, fill: 0.9, wood: 3, shadeK: 0.22, young: [1.18, 1.22, 0.85], old: [0.7, 0.8, 0.9] },
    larch: { twigT: 6.5, shoots: 90000, limb: 10, years: 6, L: 0.15, vig: [0.6, 0.8, 1], tk: 0.95, lk: 0.6, whorl: [[0.1, 2], [0.06, 1]], maxOrder: 2, ang: 55, round: 1, up: -0.1, upSide: -0.42, ret: 6, retK: [1, 1, 1, 0.9, 0.7, 0.5],
      bare: 0.05, fpm: 320, needle: 0.028, needleD: 0.0008, per: 3, needleAng: 62, rosette: 85, tuft: 34, fins: 2, fill: 0.5, wood: 1, shadeK: 0.4, young: [1.1, 1.12, 0.9], old: [0.95, 1, 1] },
  };
  const covers = (sp) => !!RULES[sp];

  // ── one prototype spray. kind 0 = a shoot END (the limb goes on), 1 = a SIDE twig off the limb; cls 0…2 the vigour (the spot's light);
  //    steep 1 = the bearing shoot points up (up = +x: the whorls stand round it), 0 = level-ish (up = +z); v = the variant
  const PROTO = new Map();
  function proto(sp, kind, cls, steep, v, g, dy) {
    g = g || 1; dy = dy || 0; const key = sp + '|' + kind + cls + steep + v + '|' + g + '|' + dy; let P = PROTO.get(key); if (P) return P;
    const U = RULES[sp], R = rng(hash(key.length * 31 + kind * 5 + cls * 17 + steep * 3 + v * 101, sp.charCodeAt(0) * 131 + sp.charCodeAt(sp.length - 1)));
    const A = Math.max(2, U.years - kind - (cls ? 0 : 1) - dy), upv = steep ? [1, 0, 0] : [0, 0, 1], sh = [], L0 = U.L * g;
    const nWh = (L, order) => { if (order >= U.maxOrder) return 0; for (const [m, n] of U.whorl) if (L >= m) return n; return 0; };
    // (a shoot's way: last year's way turned a little — up or hanging by the species — and a small wander)
    //  — the limb's own end lifts (up), its side shoots turn their own way (upSide: a spruce's hang, a pine's candles stand)
    const bend = (d, k, side) => { const turn = side ? U.upSide : U.up; return nrm([d[0] + upv[0] * turn * k + (R() - 0.5) * 0.14, d[1] + upv[1] * turn * k + (R() - 0.5) * 0.14, d[2] + upv[2] * turn * k + (R() - 0.5) * 0.1]); };
    const grow = (parent, p, d, L, born, order) => {
      const i = sh.length, b = [p[0] + d[0] * L, p[1] + d[1] * L, p[2] + d[2] * L];
      sh.push({ parent, a: p, b, d, L, age: A - 1 - born, order });
      if (born >= A - 1) return;
      const n = nWh(L / g, order), jit = () => 0.86 + 0.28 * R();
      grow(i, b, bend(d, 1, kind || order), L * U.tk * jit(), born + 1, order);
      if (!n) return;
      // the whorl: round the shoot (pine, larch) or left and right in the spray's plane (spruce, fir); the side shoots start `ang` off the axis
      let u = crs(d, upv); u = Math.hypot(u[0], u[1], u[2]) > 0.05 ? nrm(u) : [0, 1, 0]; const w = crs(u, d), ph = R() * 6.283, flip = R() < 0.5 ? 1 : -1;
      for (let j = 0; j < n; j++) {
        let rd;
        if (U.round) { const az = ph + j / n * 6.283 + (R() - 0.5) * 0.5; rd = mix(u, w, Math.cos(az), Math.sin(az)); }
        else { const sg = (j % 2 ? -1 : 1) * flip, o = (R() - 0.5) * 2 * (U.out || 0); rd = nrm(mix(u, w, sg, o)); }
        const a = (U.ang + (R() - 0.5) * 14) * D;
        grow(i, b, bend(mix(d, rd, Math.cos(a), Math.sin(a)), 0.5, 1), L * U.lk * jit(), born + 1, order + 1);
      }
    };
    grow(-1, [0, 0, 0], bend([1, 0, 0], 0.5, kind), L0 * U.vig[cls] * (kind ? U.lk + 0.12 : 1), 0, 0);
    // the light inside the spray: the needled shoots above (a 40° cone, 0.6 m) take it — the pad's underside and inside go bare
    const mid = sh.map((s) => [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2, (s.a[2] + s.b[2]) / 2]);
    for (let i = 0; i < sh.length; i++) {
      let shade = 0;
      for (let j = 0; j < sh.length; j++) {
        if (j === i || sh[j].age >= U.ret) continue; const e = [mid[j][0] - mid[i][0], mid[j][1] - mid[i][1], mid[j][2] - mid[i][2]], h = dot(e, upv); if (h <= 0.01 * g || h > 0.6 * g) continue;
        const r2 = dot(e, e) - h * h; if (r2 < h * h * 0.7) shade += sh[j].L / L0 * (U.retK[sh[j].age] || 0);
      }
      const s = sh[i], light = Math.exp(-U.shadeK * shade), full = U.fpm * s.L * (1 - U.bare) * (s.age < U.ret ? U.retK[s.age] || 0 : 0);
      s.light = light;
      // (larch: this year's long shoot carries single needles; older wood its short shoots — `rosette` a metre — a tuft each)
      const nT = U.rosette && s.age > 0 ? Math.round(U.rosette * s.L * Math.min(1, light / 0.45)) : Math.round(full * Math.min(1, light / 0.55));
      s.nT = nT >= 3 || (U.rosette && nT >= 1) ? nT : 0;
    }
    // shed: a shoot with no needles and no living shoot beyond it (children come after parents: one pass backwards)
    const live = new Uint8Array(sh.length); for (let i = sh.length - 1; i >= 0; i--) { if (sh[i].nT > 0) live[i] = 1; if (live[i] && sh[i].parent >= 0) live[sh[i].parent] = 1; }
    live[0] = 1;
    const map = new Int32Array(sh.length).fill(-1), out = []; for (let i = 0; i < sh.length; i++) if (live[i]) { map[i] = out.length; const s = sh[i]; s.parent = s.parent < 0 ? -1 : map[s.parent]; out.push(s); }
    // the pipe model up the spray (tips = the shoot ends each shoot carries), the box, the sums
    for (const s of out) { s.tips = 0; s.kids = 0; } for (let i = out.length - 1; i >= 0; i--) { const s = out[i]; if (!s.kids) s.tips = 1; if (s.parent >= 0) { out[s.parent].tips += s.tips; out[s.parent].kids++; } }
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; let fol = 0, nT = 0, len = 0;
    for (const s of out) { for (const p of [s.a, s.b]) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); } if (s.nT) { fol++; nT += s.nT; } len += s.L; }
    // (the order the fins go in when a budget cannot carry them all: the lit young shoots keep theirs longest — rank 0 … 1)
    const ord = out.map((s, i) => i).filter((i) => out[i].nT).sort((a, b) => out[b].light - out[a].light || out[a].age - out[b].age || a - b); ord.forEach((i, k) => { out[i].rank = k / ord.length; });
    const pad = U.needle * 0.8; for (let c = 0; c < 3; c++) { lo[c] -= pad; hi[c] += pad; }
    P = { key, sp, kind, cls, steep, v, g, dy, years: A, shoots: out, fol, nT, len, lo, hi }; PROTO.set(key, P); return P;
  }
  const sprays = (sp, g, dy) => { const out = []; for (let k = 0; k < 2; k++) for (let c = 0; c < 3; c++) for (let s = 0; s < 2; s++) for (let v = 0; v < 2; v++) out.push(proto(sp, k, c, s, v, g, dy)); return out; };

  // ── the sprays of a tree: at every live shoot END of the grower (the limb goes on) and on its lit wood up to `limb` years old (a side
  //    twig: left / right by turns — round a steep shoot by the golden angle). The skeleton's metamer sets their scale g (1 … 2 in
  //    quarters: a yearly shoot ~half a metamer — the sprays of neighbouring nodes close into one foliage, whatever the grower's step)
  //    → [{ proto, o, x, y, z (the frame, world), s (scale), node (the skeleton node), light }]
  const growth = (T) => Math.max(1, Math.min(2, Math.round(T.p.seg * T.H / 0.2 * 4) / 4));
  function sites(T, sp, seed) {
    const U = RULES[sp], out = [], sd = (seed || 1) | 0, g = growth(T), lm = T.p.leafMin;
    T.nodes.forEach((n) => {
      if (n.frond || n.parent < 0) return; const end = n.main < 0 && !n.lat.length; if (n.q < lm || (!end && T.years - n.born >= U.limb)) return;
      const h = hash(n.i, sd), d = nrm([n.d.x, n.d.y, n.d.z]);
      let x = d;
      if (!end) {
        const st = Math.abs(d[2]) > 0.75, hz = st ? null : nrm([-d[1], d[0], 0]);
        let rd; if (st || U.round) { const u = nrm(crs(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])), w = crs(d, u), az = n.i * GOLD; rd = mix(u, w, Math.cos(az), Math.sin(az)); if (!st && rd[2] < -0.3) rd = [rd[0], rd[1], -rd[2]]; }
        else rd = mix(hz, [0, 0, 1], (n.i & 1 ? 1 : -1), ((h >>> 9) % 100 / 100 - 0.5) * 0.5);
        const a = (U.ang + 8) * D; x = nrm(mix(d, nrm(rd), Math.cos(a), Math.sin(a)));
      }
      const steep = Math.abs(x[2]) > 0.72 ? 1 : 0;
      // z: up, squared to x (a steep shoot: outwards from the stem instead); y = z × x, mirrored for every other spray
      let z = steep ? nrm([n.x || 0.01, n.y || 0.01, 0]) : [0, 0, 1]; const kz = dot(z, x); z = nrm([z[0] - x[0] * kz, z[1] - x[1] * kz, z[2] - x[2] * kz]);
      if (steep) { const roll = (h >>> 3) % 628 / 100, y0 = crs(z, x); z = nrm(mix(z, y0, Math.cos(roll), Math.sin(roll))); }
      const mir = (h >>> 1) & 1 ? -1 : 1, yv = crs(z, x), y = [yv[0] * mir, yv[1] * mir, yv[2] * mir];
      const cls = n.q >= 0.72 ? 2 : n.q >= 0.42 ? 1 : 0;
      out.push({ kind: end ? 0 : 1, cls, steep, v: h & 1, node: n.i, o: [n.x, n.y, n.z], x, y, z, s: 0.88 + ((h >>> 12) % 1000) / 1000 * 0.26, light: n.q });
    });
    // the sprays' age: the species' own, less a year at a time until the tree's yearly shoots fit (a skeleton that already carries the fine
    // limbs leaves the sprays only the last twigs)
    for (let dy = 0; ; dy++) {
      let n = 0; for (const s of out) { s.proto = proto(sp, s.kind, s.cls, s.steep, s.v, g, dy); n += s.proto.shoots.length; }
      if (n <= U.shoots || dy >= U.years - 2) break;
    }
    return out;
  }

  // ── what a spray costs. tree step: each needled shoot = `fins` crossed planes + round(nT / stand) fascicles; a twig segment for a bare
  //    shoot or a needled one `wood` years old; hero step: every fascicle, every twig. → { fasc (fascicles, fins among them), quills, twigs }
  const finF = (U) => (U.fins ? Math.ceil(U.fins / U.per) : 0);                    // (the fins of a shoot, in fascicles of `per`)
  function cost(P, stand, hero, fins) {
    const U = RULES[P.sp], fk = fins === true ? 1 : +fins || 0; let fasc = 0, twigs = 0;
    for (const s of P.shoots) {
      if (hero) { fasc += s.nT * (U.rosette && s.age > 0 ? Math.ceil(U.tuft / U.per) : 1); twigs++; continue; }
      if (s.nT) fasc += (s.rank < fk ? finF(U) : 0) + Math.round(s.nT / stand);
      if (!s.nT || s.age >= U.wood || s.parent < 0) twigs++;
    }
    return { fasc, quills: fasc * U.per, twigs };
  }
  // the whole tree: Σ over its sprays (a histogram by prototype — count() is called many times by the budget's search)
  function count(S, stand, heroOf, fins) {
    const by = new Map(); let fasc = 0, twigs = 0;
    for (let i = 0; i < S.length; i++) { const hero = heroOf ? heroOf(S[i]) : false, k = S[i].proto.key + (hero ? 'H' : ''); let c = by.get(k); if (!c) by.set(k, c = cost(S[i].proto, stand, hero, fins)); fasc += c.fasc; twigs += c.twigs; }
    return { fasc, twigs, sprays: S.length };
  }
  // the stand that fits `tris` (a flat needle = 2 triangles, a twig segment ≈ 8 with its end): by halving — count() is exact, so is this.
  // FINS only when the needles alone would be too few to read as a brush (stand > FIN_FROM: spruce, fir — a pine's needles carry it alone)
  const FIN_FROM = 4;
  // (a fin's outline: the needled shoot seen side-on — a strip as wide as its needles stand off, narrowing to this year's tip; 4 points, 2 triangles like a needle)
  const FIN = [[0, -0.75, 0], [0, 0.75, 0], [1, 0.42, 0], [1, -0.42, 0]];
  function standFor(S, per, tris, heroOf) {
    const tw = (S.length && RULES[S[0].proto.sp].twigT) || 8;                       // (triangles a twig as built: a larch's short twigs share more ends)
    const solve = (fins) => {
      const T = (st) => { const c = count(S, st, heroOf, fins); return c.fasc * per * 2 + c.twigs * tw; };
      if (T(1) <= tris) return 1; let lo = 1, hi = 4096; if (T(hi) > tris) return hi;
      for (let i = 0; i < 40 && hi / lo > 1.002; i++) { const m = Math.sqrt(lo * hi); if (T(m) > tris) lo = m; else hi = m; }
      return hi;
    };
    const bare = solve(false), sp = S.length ? S[0].proto.sp : '';
    if (bare <= FIN_FROM || !sp || !RULES[sp].fins) return { stand: bare, fins: false };
    const st = solve(true), T = (fk) => { const c = count(S, st, heroOf, fk); return c.fasc * per * 2 + c.twigs * tw; };
    if (T(1) <= tris) return { stand: st, fins: true };
    // (not even the fins fit: the shaded old shoots go without — the share that fits, by halving)
    let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (T(m) > tris) hi = m; else lo = m; }
    return { stand: st, fins: lo };
  }

  // ── a spray → geometry, through the caller's writers (model/treehires.js): h.node(p, parentId, born, d, r) → a wood node's id;
  //    h.fasc(quills, woodId, age, light, fin) with quills = `per` × { p, d, e, len, hw } (a flat needle: from p along d, its width along e)
  function emit(st, o, h) {
    const P = st.proto, U = RULES[P.sp], hero = !!o.hero, stand = hero ? 1 : o.stand, sc = st.s, R = rng(hash(st.node, 977 + (o.seed | 0)));
    const W = (p) => ({ x: st.o[0] + (st.x[0] * p[0] + st.y[0] * p[1] + st.z[0] * p[2]) * sc, y: st.o[1] + (st.x[1] * p[0] + st.y[1] * p[1] + st.z[1] * p[2]) * sc, z: st.o[2] + (st.x[2] * p[0] + st.y[2] * p[1] + st.z[2] * p[2]) * sc });
    const V = (d) => ({ x: st.x[0] * d[0] + st.y[0] * d[1] + st.z[0] * d[2], y: st.x[1] * d[0] + st.y[1] * d[1] + st.z[1] * d[2], z: st.x[2] * d[0] + st.y[2] * d[1] + st.z[2] * d[2] });
    const fk = o.fins === true ? 1 : +o.fins || 0, ids = new Int32Array(P.shoots.length), wide = hero ? 1 : Math.min(4, stand), yr = o.year;   // (a modelled needle stands for `stand`: wider, never longer — the brush keeps its outline)
    const upL = P.steep ? [1, 0, 0] : [0, 0, 1];
    for (let i = 0; i < P.shoots.length; i++) {
      const s = P.shoots[i], par = s.parent < 0 ? o.from : ids[s.parent];
      const twig = hero || !s.nT || s.age >= U.wood || s.parent < 0;
      ids[i] = twig ? h.node(W(s.b), par, yr - s.age, V(s.d), o.rT * Math.sqrt(s.tips)) : par;
      if (!s.nT) continue;
      // the shoot's own frame: t along it, u / w across (u towards the spray's up — a fir's needles part to the sides of it)
      const t = s.d; let u = crs(t, upL); u = Math.hypot(u[0], u[1], u[2]) > 0.05 ? nrm(u) : [0, 1, 0]; const w = crs(u, t);   // u = level across, w = up-ish
      const L = s.L, a0 = Math.min(L * 0.6, Math.max(U.bare * L, s.parent >= 0 ? o.rT * Math.sqrt(P.shoots[s.parent].tips) * 1.25 / sc : 0)), at = (f) => [s.a[0] + t[0] * (a0 + (L - a0) * f), s.a[1] + t[1] * (a0 + (L - a0) * f), s.a[2] + t[2] * (a0 + (L - a0) * f)];
      const ang = U.needleAng * D, nl = U.needle * sc, hw = U.needleD / 2 * sc, ro = o.rT * Math.sqrt(s.tips) * 0.95 / sc;   // (ro: the twig's own radius — a needle stands on its bark, not on its axis)
      if (!hero && U.fins && s.rank < fk) {
        // the brush from a distance: planes through the shoot as wide as the needles stand off it × fill, a little beyond its tip
        const q = [], len = (L - a0 * 0.5 + U.needle * Math.cos(ang) * 0.7) * sc, r = U.needle * Math.sin(ang) * U.fill * sc * Math.max(0.45, Math.min(1, (stand - FIN_FROM) / (3 * FIN_FROM))), p0 = W(at(-0.1)), ph = U.ranks === 2 ? 0 : R() * 3.1416;
        for (let k = 0; k < finF(U) * U.per; k++) { const a = ph + k * Math.PI / (finF(U) * U.per), e = mix(u, w, Math.cos(a), Math.sin(a)); q.push({ p: p0, d: V(t), e: V(e), len, hw: r, pts: FIN }); if (q.length === U.per) { h.fasc(q.splice(0), ids[i], s.age, s.light, 1); } }
      }
      const rose = U.rosette && s.age > 0, n = hero ? s.nT : Math.round(s.nT / stand); let phi = R() * 6.283;
      for (let j = 0; j < n; j++) {
        const f = (j + 0.5) / n, p = at(f); phi += GOLD;
        let rd = mix(u, w, Math.cos(phi), Math.sin(phi));
        if (U.ranks === 2) rd = nrm(mix(u, w, j % 2 ? -1 : 1, 0.15 + 0.3 * R()));                     // (parted: two level ranks, a little raised)
        else if (!U.round && !rose) rd = nrm([rd[0] + upL[0] * 0.45, rd[1] + upL[1] * 0.45, rd[2] + upL[2] * 0.45]);   // (spruce: brushed up off the underside)
        const reps = hero && rose ? Math.ceil(U.tuft / U.per) : 1, po = [p[0] + rd[0] * ro, p[1] + rd[1] * ro, p[2] + rd[2] * ro];
        for (let c = 0; c < reps; c++) {
          const q = [], a = (rose ? 70 : U.needleAng + (R() - 0.5) * 14) * D, fd = nrm(mix(t, rd, Math.cos(a), Math.sin(a))), ax = nrm(crs(fd, t));
          for (let k = 0; k < U.per; k++) {
            // (a pine's pair: a narrow V in one plane; a larch tuft: a cone of needles round the short shoot)
            let nd = fd; if (rose) { const ca = (28 + 22 * R()) * D, az = (k + c * U.per) * GOLD + phi, e1 = nrm(crs(rd, t)), e2 = t; nd = nrm([rd[0] * Math.cos(ca) + (e1[0] * Math.cos(az) + e2[0] * Math.sin(az)) * Math.sin(ca), rd[1] * Math.cos(ca) + (e1[1] * Math.cos(az) + e2[1] * Math.sin(az)) * Math.sin(ca), rd[2] * Math.cos(ca) + (e1[2] * Math.cos(az) + e2[2] * Math.sin(az)) * Math.sin(ca)]); }
            else if (U.per > 1) { const sp2 = ((k + 0.5) / U.per - 0.5) * 0.36 + (R() - 0.5) * 0.06; nd = nrm(mix(fd, ax, Math.cos(sp2), Math.sin(sp2))); }
            let e = crs(nd, rose ? rd : t); e = Math.hypot(e[0], e[1], e[2]) > 0.05 ? nrm(e) : ax;
            q.push({ p: W(po), d: V(nd), e: V(e), len: nl * (0.85 + 0.3 * R()) * (rose ? 0.9 : 1), hw: hw * (rose && !hero ? Math.min(3, Math.sqrt(U.tuft / U.per)) : wide) });
          }
          h.fasc(q, ids[i], s.age, s.light, 0);
        }
      }
    }
  }
  // a needle's colour × by its age (this year's flush light and yellow-green, the oldest dark) and what it is (a fin = the brush's shaded inside)
  function tint(sp, age, light, fin) {
    const U = RULES[sp], f = Math.min(1, age / Math.max(1, U.ret - 1)), k = (fin ? 0.74 : 1) * (0.82 + 0.18 * light);
    return [(U.young[0] + (U.old[0] - U.young[0]) * f) * k, (U.young[1] + (U.old[1] - U.young[1]) * f) * k, (U.young[2] + (U.old[2] - U.young[2]) * f) * k];
  }

  const api = { RULES, covers, proto, sprays, sites, growth, cost, count, standFor, emit, tint, finF, FIN_FROM, V: 1 };
  root.ConiferShoots = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
