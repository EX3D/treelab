/* ─── model/caneform.js — the high-resolution CANE plants (bamboo): a clump of jointed culms — each its full height in one season, never thicker after — thin branches in fans at the upper joints, leafy twigs along them; in the grower's skeleton format, for model/treehires.js. window.CaneForm
 *
 *   Why (owner 2026-12-07: "port them" — the species the annual grower knows and the high-resolution set did not; docs/ROADMAP-trees-hires.md
 *   §6j): a bamboo is not a tree and not a palm. A clump is ONE plant: its culms rise from the rootstock, a new ring of them every year,
 *   each to its full height and girth in a few weeks (a bare pole first), and then only branch and leaf — a culm never thickens, lives
 *   some years, yellows and dies. So a clump is read by its culms' AGES: the newest the tallest and greenest, at the rim; the old ones
 *   shorter (the clump was younger), golden, in the middle. A culm is a chain of hollow internodes — short at the foot, longest a third
 *   up, short again in the top — with a ridge and a pale waxy band at every joint; it leans out of the clump for its light and its
 *   thin top bows over with the leaves' weight. From the joints above the clear lower part the branches leave, alternately left and
 *   right: one stout, a few thin beside it, rising and then arching down; along them the leafy twigs — the foliage the high-resolution
 *   tree sets (its branchlets, in two ranks).
 *
 *   grow(species, seed, H, over) → T { nodes, H, years, natH, p, spots [{ n, k }], debug: { shade }, form, cane, stems (culms), poles (this
 *     year's bare ones), ends } — the grower's skeleton format (model/plantgrow.js):
 *     nodes   { i, x, y, z, r, parent, main, lat, order, born, d, q } — order 0 a culm (every culm a ROOT of its own, parent −1: the first
 *             is the wind's trunk, the others sway about their own foot — model/treehires.js), 1 a branch, 2 a leafy twig; a culm's
 *             nodes carry `wt` (linear rgb): the internode's green → gold by the culm's age, the wax band under a joint, the joint's line
 *     H       the height at MATURITY (the tallest culm's top). `over.age` (years): the same clump younger — fewer, shorter, thinner culms
 *   PARAMS / habit(species): what a person tunes — the lab's Habit panel reads them like TreeGrown's. The same seed the same clump (cached).
 *   Lab only so far (dev/treegen-lab/hires.html): no app panel, no MCP op yet. Open: culm sheaths on the new poles, running (not clumping) kinds.
 */
(function (root) {
  'use strict';
  const D = Math.PI / 180, GOLD = 137.508 * D, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;
  const nrm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };
  const rng = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const lin = (h) => { const v = parseInt(h.slice(1), 16), f = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }; return [f(v >> 16), f((v >> 8) & 255), f(v & 255)]; };
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const ss = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };

  // ── species (m, degrees, at the species' own H). culms: how many alive in the grown clump; life: years a culm lives; spread: the clump's
  //    radius at the ground; d: the stoutest culm's Ø at its foot; inter [at the foot, the longest]: an internode; lean: ° the rim's culms
  //    lean out; arch: rad the top bows over; bare: the share of a culm clear of branches; brLen: the longest branch; brAng: ° above level
  //    it leaves at; brN: branches a joint (one stout, the rest thin); twigs: leafy twigs a branch; poles: the share of the culms that are
  //    this year's (bare, waxy); k [least, most]: a twig's leaf budget (model/treehires.js branchletPlan); green / gold / wax / joint: a
  //    young culm, an old one, the band under a joint, the joint's line
  const SP = {
    bamboo: { name: 'Bamboo', H: 8, years: 12, culms: 18, life: 7, spread: 0.5, d: 0.046, inter: [0.1, 0.34], lean: 8, arch: 0.6, bare: 0.34, brLen: 0.95, brAng: 46, brN: 3, twigs: 5, poles: 0.08,
      k: [0.45, 1.05], green: '#5a8a34', gold: '#a89c46', wax: '#b6c4a2', joint: '#3e4426' },
  };
  const covers = (sp) => !!SP[sp];

  const SK = new Map();
  function grow(sp, seed, H, over) {
    const S = Object.assign({}, SP[sp], over || {}), key = sp + '|' + seed + '|' + (H || 0).toFixed(2) + '|' + (over ? JSON.stringify(over) : ''); let T = SK.get(key); if (T) return T;
    const t0 = Date.now(), Hm = H || S.H, f = Hm / SP[sp].H, Y = S.years, age = S.age ? clamp(+S.age, 1, Y * 3) : Y, kA = clamp(age / Y, 0.08, 1);
    const nC = Math.max(1, Math.round(clamp(+S.culms, 1, 200) * (0.2 + 0.8 * kA))), green = lin(S.green), gold = lin(S.gold), wax = lin(S.wax), jcol = lin(S.joint);
    const N = [], spots = [], R = rng((seed | 0) * 7919 + sp.length * 31 + 11);
    const push = (n) => { n.i = N.length; n.main = -1; n.lat = []; N.push(n); if (n.parent >= 0) { const p = N[n.parent]; if (n.order === p.order && p.main < 0) p.main = n.i; else p.lat.push(n.i); } return n; };
    let zTop = 0, poles = 0, a0 = R() * 6.283;
    for (let c = 0; c < nC; c++) {
      // a culm's AGE decides it: where it stands (the old in the middle), how tall and stout (the clump was younger), its colour, whether it
      // has branches yet. The first is the tallest of the grown ones — the wind's trunk
      const u0 = nC > 1 ? c / (nC - 1) : 0, pole = c > 0 && kA > 0.5 && R() < S.poles, ca = pole ? 0 : c ? clamp(Math.round(1 + (1 - u0) * (S.life - 1) * (0.5 + 0.7 * R())), 1, S.life) : 2;
      const grown = clamp((age - ca) / (Y * 0.55), 0.22, 1), hk = c ? grown * (0.8 + 0.2 * R()) : grown, az = a0 + c * GOLD + (R() - 0.5) * 0.6, rad = (c ? Math.sqrt((c + 0.3) / nC) * (0.7 + 0.5 * R()) : 0.08) * S.spread * f * (0.35 + 0.65 * kA);
      const L = Hm * hk * 1.03, r0 = S.d / 2 * f * Math.pow(hk, 1.15) * (0.82 + 0.3 * R()), la = az + (R() - 0.5) * 1.1, lean0 = S.lean * D * (c ? 0.35 + 0.9 * Math.sqrt((c + 0.3) / nC) : 0.25) * (0.6 + 0.8 * R());
      const arch = S.arch * (0.7 + 0.6 * R()) * clamp(0.028 * f / r0, 0.7, 1.6), wob = R() * 6.283, drift = (R() - 0.5) * 0.5, bare = pole ? 2 : clamp(S.bare * (0.8 + 0.4 * R()), 0, 0.9), phi = R() * 6.283, born = clamp(Math.round(Y - ca), 0, Y);
      const cc0 = pole ? mix(green, wax, 0.35) : mix(green, gold, clamp((ca - 1) / Math.max(1, S.life - 1), 0, 1) * (0.45 + 0.55 * R())), kb = 0.86 + 0.26 * R(), cc = [cc0[0] * kb, cc0[1] * kb, cc0[2] * kb];
      const wx = mix(cc, wax, pole ? 0.6 : 0.36), jc = mix(cc, jcol, 0.75);
      if (pole) poles++;
      let x = Math.cos(az) * rad, y = Math.sin(az) * rad, z = 0, s = 0, p = null, d = { x: 0, y: 0, z: 1 };
      const rAt = (u) => r0 * (1 - 0.93 * Math.pow(u, 1.3)) + 0.0011 * f;
      const way = (u) => { const th = lean0 + arch * Math.pow(u, 2.4) + 0.5 * arch * Math.pow(u, 8) + 0.012 * Math.sin(wob + u * 9), a = la + drift * u * u; return nrm(Math.sin(th) * Math.cos(a), Math.sin(th) * Math.sin(a), Math.cos(th)); };
      const adv = (ds, k, col) => {   // (on along the culm by ds: a node of its chain, radius × k, its own colour)
        s += ds; const u = clamp(s / L, 0, 1); d = way(u); x += d.x * ds; y += d.y * ds; z += d.z * ds;
        p = push({ x, y, z, r: rAt(u) * k, parent: p.i, order: 0, born, q: 0.05, d, wt: col }); if (z > zTop) zTop = z; return p;
      };
      p = push({ x, y, z, r: rAt(0) * 1.06, parent: -1, order: 0, born, q: 0.05, d, wt: mix(cc, jcol, 0.5) });
      for (let j = 0; s < L - 0.02 * f; j++) {
        const u = s / L, bell = u < 0.3 ? ss(u / 0.3) : 1 - 0.6 * ss((u - 0.3) / 0.7), li = Math.min(L - s, lerp(S.inter[0], S.inter[1], bell) * f * Math.sqrt(hk) * (0.9 + 0.2 * R())), r = rAt(u), e = Math.min(li * 0.12, Math.max(0.004 * f, r * 0.9));
        if (li < 4.2 * e) { adv(li, 1, cc); continue; }   // (the top: joints closer than their own ridge is long)
        // one internode, then its joint: the wax band under it, the ridge, the next internode's foot
        adv(li - 3 * e, 1, cc); adv(e, 1, wx); const J = adv(e, 1.1, jc); adv(e, 1, cc);
        const uj = s / L;
        if (uj < bare || uj > 0.985) continue;
        // the branches of this joint: alternately to the left and the right of the culm (two ranks), one stout and a few thin beside it —
        // they rise, then arch down with their leaves; longest in the middle of the leafy part, short in the top
        const v = (uj - bare) / Math.max(0.05, 1 - bare), bl = v < 0.25 ? lerp(0.7, 1, ss(v / 0.25)) : 1 - 0.78 * Math.pow((v - 0.25) / 0.75, 1.3), nb = Math.max(1, Math.round(S.brN + (R() - 0.5) * 1.6)), ba = phi + (j % 2 ? Math.PI : 0) + (R() - 0.5) * 0.5;
        for (let b = 0; b < nb; b++) {
          const Lb = S.brLen * f * Math.pow(hk, 0.7) * bl * (b ? 0.45 + 0.3 * R() : 0.85 + 0.3 * R()), a2 = ba + (b ? (b % 2 ? 1 : -1) * (0.45 + 0.25 * Math.ceil(b / 2)) + (R() - 0.5) * 0.3 : 0);
          const nS = Math.max(3, Math.round(Lb / (0.085 * f))), sg = Lb / nS, rb = clamp(Lb * 0.0036, 0.0011 * f, Math.min(0.0055 * f, J.r * 0.45)), sag = (1.25 + 0.5 * R()) / nS, wa = (R() - 0.5) * 0.5;
          let pit = (S.brAng + (R() - 0.5) * 16) * D, bx = J.x + Math.cos(a2) * J.r * 0.8, by = J.y + Math.sin(a2) * J.r * 0.8, bz = J.z, q = J;
          const tw = Math.max(1, Math.round(S.twigs * (b ? 0.6 : 1) * clamp(Lb / (0.7 * f), 0.4, 1.3))), every = Math.max(1, Math.floor((nS - 1) / tw));
          for (let m = 1; m <= nS; m++) {
            const t = m / nS, a3 = a2 + wa * t * t; pit -= sag * (0.25 + 1.5 * t); const bd = nrm(Math.cos(pit) * Math.cos(a3), Math.cos(pit) * Math.sin(a3), Math.sin(pit));
            bx += bd.x * sg; by += bd.y * sg; bz = Math.max(0.03, bz + bd.z * sg);
            q = push({ x: bx, y: by, z: bz, r: lerp(rb, 0.0009 * f, Math.pow(t, 0.8)), parent: q.i, order: 1, born: Math.min(Y - 2, born + 1), q: 1, d: bd });
            if (bz > zTop) zTop = bz;
            // a leafy twig: off the branch to one side then the other, a hand long — the high-resolution tree leafs it (a spot)
            if (m > 1 && m < nS && (m - 2) % every === 0) {
              const sd = (m % 2 ? 1 : -1), tl = (0.05 + 0.05 * R()) * f, td = nrm(bd.x * 0.55 - Math.sin(a3) * sd * 0.8, bd.y * 0.55 + Math.cos(a3) * sd * 0.8, bd.z * 0.55 + 0.15 - 0.25 * t);
              const tn = push({ x: bx + td.x * tl, y: by + td.y * tl, z: Math.max(0.03, bz + td.z * tl), r: 0.0009 * f, parent: q.i, order: 2, born: Y - 1, q: 1, d: td });
              spots.push({ n: tn, k: lerp(S.k[0], S.k[1], R()) });
            }
          }
          spots.push({ n: q, k: lerp(S.k[0], S.k[1], 0.4 + 0.6 * R()) });
        }
      }
    }
    // (the tallest culm's top on the height asked for: a plain scale — a clump's measures all go with its height)
    const kz = zTop > 0 ? Hm * clamp((age - 1) / (Y * 0.55), 0.22, 1) / zTop : 1;
    if (Math.abs(kz - 1) > 0.005) { for (const n of N) { n.x *= kz; n.y *= kz; n.z *= kz; n.r *= kz; } zTop *= kz; }
    let ends = 0, rc = 0; for (const n of N) { if (n.main < 0 && !n.lat.length) ends++; if (n.order) rc = Math.max(rc, Math.hypot(n.x, n.y)); }
    // (the light the leaves read: open at the rim and the top — the shade deepens towards the clump's middle and down under its canopy)
    const Rc = Math.max(0.5, rc), shade = { cell: 0.5, at: (x, y, z) => 3.2 * Math.max(0, 1 - Math.hypot(x, y) / Rc) * clamp((0.9 * zTop - z) / (0.5 * zTop), 0, 1) };
    T = { nodes: N, H: Hm, years: Y, natH: zTop, age, spots, LOD: null, form: true, cane: true, stems: nC, culms: nC, poles, ends, ms: Date.now() - t0,
      p: { species: sp, kind: 'tree', H: Hm, years: Y, seed, seg: 0.1 * f / Hm, twig: 0.0012 * f / Hm, cut: 4.5, pipe: 2.2, leafMin: 0.1, leafYears: 2, flare: 0, lobes: 0, look: 2 }, debug: { shade } };
    SK.set(key, T); if (SK.size > 32) SK.delete(SK.keys().next().value);
    return T;
  }

  // ── what a person tunes (the lab's panel; `over` of grow / TreeHires.build { grow }): [key, label, min, max, step, what it does]
  const PARAMS = {
    'Clump': [
      ['age', 'Age (years)', 1, 30, 1, 'The same clump younger: fewer culms, shorter and thinner — each year\'s new ones outgrow the last.'],
      ['culms', 'Culms', 1, 60, 1, 'Living culms in the grown clump. Type any value.'],
      ['life', 'A culm lives (years)', 2, 15, 1, 'Older culms are golden; a short life = an all-green clump.'],
      ['spread', 'Clump radius (m)', 0.1, 3, 0.05, 'How far from the middle the culms stand at the ground.'],
      ['poles', 'New poles (share)', 0, 0.5, 0.01, 'This year\'s culms: full height, bare, waxy — no branches yet.'],
    ],
    'Culm': [
      ['d', 'Thickness (m)', 0.01, 0.2, 0.002, 'The stoutest culm\'s diameter at its foot.'],
      ['lean', 'Lean (°)', 0, 30, 1, 'The culms at the rim lean out of the clump by this.'],
      ['arch', 'Bow', 0, 2, 0.05, 'How far the thin tops bow over with their leaves.'],
      ['bare', 'Clear stem (share)', 0, 0.8, 0.02, 'The lower part of a culm without branches.'],
    ],
    'Branches': [
      ['brLen', 'Length (m)', 0.2, 3, 0.05, 'The longest branch; they shorten towards the top.'],
      ['brAng', 'Angle (°)', 10, 80, 1, 'How steeply a branch leaves its joint; it arches down from there.'],
      ['brN', 'Branches a joint', 1, 6, 1, 'One stout and the rest thin beside it.'],
      ['twigs', 'Leafy twigs a branch', 1, 8, 1, 'Each a small fan of leaves in two ranks.'],
    ],
  };
  const habit = (sp) => { const S = SP[sp], o = {}; for (const g in PARAMS) for (const [k] of PARAMS[g]) o[k] = k === 'age' ? S.years : S[k]; return o; };

  const api = { SPECIES: SP, PARAMS, habit, covers, grow, V: 1 };
  root.CaneForm = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
