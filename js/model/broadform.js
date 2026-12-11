/* ─── model/broadform.js — the broadleaves' ARCHITECTURE: a stem, then limbs that fork on towards every lit place of the species' crown (an envelope of its own shape, lumpy like real sub-crowns) until it is filled with fine ends — in the annual grower's skeleton format. window.BroadForm
 *
 *   Why (owner 2026-12-06, after the conifers: "yes, broadleaves"): on the light grower's skeleton a maple was a frame of thick limbs with a
 *   tuft of 170 leaves at each of ~200 ends, a birch stood in tiers like a conifer on 38 ends, an oak was a 24 m wide plate on a 15 m tree
 *   (measured: docs/ROADMAP-trees-hires.md §6c). A broadleaf crown is the opposite of a conifer's: no whorls, no plan a year — the limbs
 *   fork wherever there is room and light, and the crown's OUTLINE is the species' (and the site's). So here the outline is the rule and the
 *   limbs find their own way:
 *
 *     envelope   the crown as a lumpy solid of revolution round the stem: width W × H, from `base` × H up, widest at `peak`, a blunt or
 *                pointed top (`pt`), its underside `b0` wide; lumps (the sub-crowns of the great limbs) by the seed
 *     places     `points` places to reach, most in the outer `shell` of the envelope — where a real crown carries its leaves
 *     stem       one trunk to `leader` × H (a birch's and a poplar's runs to the top; an oak's ends in the fork), leaning, swaying — or
 *                `stems` from the ground (a shrub)
 *     limbs      every node that is the nearest wood to some place grows one step towards the mean of them (+ its own way on: `inert`, a
 *                turn up: `up`, a wander: `gnarl`); a place is reached within `dk` steps and then leaves the list; the limbs fork where
 *                the places part (crown filling by attraction points — Runions, Lane & Prusinkiewicz 2007, the published method)
 *     out        … but a place of the skin is reached from BENEATH only (owner 2026-12-06 "fix twigs": taken by the nearest wood from any
 *                side, the twigs crept along the crown's skin from place to place — 60 % of a beech's fine wood ran across the light, in
 *                arcs of 5 m over its top). Now: only wood inside the cone under a place can grow to it (`cone`, `side`); GUIDES through
 *                the crown's body (a jittered grid, `gs`, to `deep`) lead the wood out first, forking, so there is wood under every
 *                place; a guide is never reached from outside (`gcone`: no turning back in); what no wood beneath can serve is left to
 *                the plain rule at the end (T.debug.plain). Then the thick wood is smoothed (`smooth`): kinks grow over. 18–29 % across
 *                the light, runs of 8 such steps: beech 209 → 2 (tests/test_broadform.js "comes OUT to the light")
 *     weep       the thin ends hang (a birch's curtain)
 *     light      q by depth under the envelope's skin, and a shade field for the leaves (T.debug.shade — what the grower's grid is to
 *                model/treehires.js: leaf light, colour and the way a shoot turns)
 *     wood       the pipe model from 4 mm ends (the foot of the branchlet an end carries), the trunk never thinner than its taper
 *
 *   grow(species, seed, H) → T { nodes: [{ i, x, y, z, parent, main, lat, order, r, born, q, d }], H, p, years, spots [{ n, k }], form: true }
 *   — what model/treeannual.js skeleton() returns, so model/treehires.js builds on either (build({ form: 'grower' }) = the old one).
 *   ~2 000 fine ends a tree, each a small branchlet (12–30 leaves) + the short shoots along the last years' wood: one continuous canopy,
 *   not tufts. The app's annual trees still draw the grower's skeleton (the shared cut, §2b — the grower session's call).
 */
(function (root) {
  'use strict';
  const D2R = Math.PI / 180;
  const rng = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const nrm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // (m, degrees, × H where said) age: years; dbh × H; lean ° + wander × H; W: crown width × H; base × H: where the crown begins; peak: where
  // (0 base … 1 top) it is widest; pt: the top's roundness (< 1 blunt dome, > 1 pointed); b0: the underside's width (× the widest);
  // leader × H: the single stem's height; stems: from the ground instead (a shrub); scaf: the great limbs off the stem, leaving it scafAng
  // [top, base] above level and arching up scafUp ° a step, out to the leaf shell; forks: the limbs the stem's top parts into (forkAng above level); seg: a step of wood (m, at the species' H); points: the
  // places to reach; shell: how deep they sit (× the local radius: 0.3 = a skin, 1 = all through); lump: the sub-crowns' relief;
  // (beech and oak carry the most: the broadleaf budget is 2 M triangles since 2026-12-06 — ~3 000 ends; `points` fell by half with the cone rule: a place a twig)
  // di / dk: how far a place is seen / when it is reached (steps); out: the pull outwards from the crown's heart; up: the turn up a step; inert: a limb's own way on; gnarl: its wander;
  // cone (0.45): the cosine of the cone under a skin place its wood must come from; side (3): how much sooner the wood right under it than the wood aside; gs (2.4 steps): the guides' grid,
  // deep (0.7 × the half width): how far in they go, gk (3 steps): when one is reached, gcone (−0.3): never from further out than that; smooth (1): the thick wood's straightening
  // twigs: the share of the last `young` steps of wood that bear a side twig (pair: two, opposite); weep: the fall a step of the thin ends (those bearing ≤ weepTips ends); tip: an end's radius; pipe: the exponent; k [dark, lit]: a
  // branchlet's budget (model/treehires.js branchletPlan); dense: the crown's shade a step of depth
  const FORMS = {
    maple: { H: 14, age: 60, dbh: 0.03, lean: 1, wander: 0.005, W: 0.76, base: 0.22, peak: 0.42, pt: 0.7, b0: 0.5, leader: 0.45, scaf: 7, scafAng: [58, 24], scafUp: 1.2, forks: 3, seg: 0.22, points: 2100, shell: 0.36, lump: 0.16, up: 0.12, inert: 0.4, gnarl: 0.14, twigs: 0.8, pair: 1, young: 2, weep: 0, tip: 0.004, pipe: 1.95, k: [0.3, 1], dense: 1 },
    birch: { H: 13, age: 40, dbh: 0.022, lean: 2, wander: 0.012, W: 0.5, base: 0.3, peak: 0.38, pt: 1.05, b0: 0.45, leader: 0.86, scaf: 11, scafAng: [52, 30], scafUp: 0.6, forks: 0, seg: 0.2, points: 2800, shell: 0.7, lump: 0.2, up: 0.3, inert: 0.5, gnarl: 0.12, twigs: 0.8, young: 3, weep: 0.55, weepTips: 5, tip: 0.003, pipe: 2.1, k: [0.1, 0.3], dense: 0.7 },
    beech: { H: 20, age: 90, dbh: 0.035, lean: 0.6, wander: 0.004, W: 0.64, base: 0.2, peak: 0.46, pt: 0.62, b0: 0.55, leader: 0.55, scaf: 8, scafAng: [62, 28], scafUp: 1.4, forks: 3, seg: 0.26, points: 2950, dk: 1.55, shell: 0.3, lump: 0.12, up: 0.1, inert: 0.5, gnarl: 0.14, twigs: 0.8, young: 3, weep: 0.08, weepTips: 3, tip: 0.0045, pipe: 1.9, k: [0.45, 1.5], dense: 1.2 },
    oak: { H: 15, age: 120, dbh: 0.05, lean: 1.5, wander: 0.008, W: 0.95, base: 0.2, peak: 0.36, pt: 0.55, b0: 0.6, leader: 0.3, scaf: 6, scafAng: [36, 2], scafUp: 0.3, forks: 4, forkAng: 40, seg: 0.24, points: 2350, dk: 1.6, shell: 0.32, lump: 0.22, up: 0.06, inert: 0.3, gnarl: 0.26, twigs: 1, young: 3, weep: 0, tip: 0.005, pipe: 1.85, k: [0.35, 1.3], dense: 1 },
    ash: { H: 18, age: 60, dbh: 0.027, lean: 1, wander: 0.006, W: 0.66, base: 0.34, peak: 0.5, pt: 0.72, b0: 0.45, leader: 0.6, scaf: 6, scafAng: [62, 36], scafUp: 1.4, forks: 2, seg: 0.3, points: 1200, shell: 0.6, lump: 0.2, up: 0.28, inert: 0.45, gnarl: 0.12, twigs: 0.15, pair: 1, young: 1, weep: 0, tip: 0.005, pipe: 2.1, k: [0.8, 2.6], dense: 0.7 },
    poplar: { H: 20, age: 40, dbh: 0.028, lean: 0.8, wander: 0.004, W: 0.4, base: 0.26, peak: 0.42, pt: 1.15, b0: 0.5, leader: 0.9, scaf: 13, scafAng: [74, 56], scafUp: 0.8, forks: 0, seg: 0.24, points: 3000, shell: 0.7, lump: 0.14, up: 0.5, inert: 0.5, gnarl: 0.1, twigs: 1, young: 3, weep: 0, yr: 4, tip: 0.0035, pipe: 2.1, k: [0.2, 0.6], dense: 0.9 },
    // (more shrubs: an evergreen with big leaves, loose and upright; a clipped ball — its leaves a thin skin, the wood all inside)
    laurel: { H: 2.6, age: 15, dbh: 0.012, lean: 0, wander: 0, W: 0.8, base: 0.06, peak: 0.45, pt: 0.75, b0: 0.7, leader: 0.1, stems: 5, seg: 0.12, points: 520, shell: 0.6, lump: 0.18, up: 0.25, inert: 0.4, gnarl: 0.16, twigs: 1, young: 3, weep: 0, tip: 0.002, pipe: 2.2, k: [0.4, 1.2], dense: 1.5 },
    boxwood: { H: 1, age: 15, dbh: 0.02, lean: 0, wander: 0, W: 1, base: 0.04, peak: 0.5, pt: 0.5, b0: 0.72, leader: 0.1, stems: 7, seg: 0.03, points: 2400, dk: 1.2, shell: 0.3, lump: 0.03, up: 0.15, inert: 0.4, gnarl: 0.2, twigs: 1, young: 3, weep: 0, tip: 0.001, pipe: 2.2, k: [0.5, 1.4], dense: 2.2 },
    // (the grower's generic habits — model/plantpresets.js: a hedge plant, clipped: taller than a box ball and blunt; an umbrella tree: a clear
    //  stem, the limbs fork out to a wide flat crown)
    hedge: { H: 1.6, age: 12, dbh: 0.016, lean: 0, wander: 0, W: 0.62, base: 0.03, peak: 0.5, pt: 0.2, b0: 0.95, leader: 0.1, stems: 7, seg: 0.04, points: 2600, dk: 1.2, shell: 0.3, lump: 0.02, up: 0.15, inert: 0.4, gnarl: 0.2, twigs: 1, young: 3, weep: 0, tip: 0.001, pipe: 2.2, k: [0.5, 1.4], dense: 2.2 },
    umbrella: { H: 12, age: 50, dbh: 0.04, lean: 3, wander: 0.012, W: 1.2, base: 0.55, peak: 0.82, pt: 0.3, b0: 0.3, leader: 0.12, scaf: 5, scafAng: [48, 30], scafUp: 0.4, forks: 4, forkAng: 40, seg: 0.24, points: 1800, shell: 0.3, lump: 0.2, up: 0.05, inert: 0.3, gnarl: 0.22, twigs: 0.8, pair: 1, young: 2, weep: 0, tip: 0.0045, pipe: 1.9, k: [0.4, 1.2], dense: 0.8 },
    shrub: { H: 1.8, age: 12, dbh: 0.012, lean: 0, wander: 0, W: 0.88, base: 0.1, peak: 0.5, pt: 0.6, b0: 0.6, leader: 0.12, stems: 6, seg: 0.085, points: 500, shell: 0.8, lump: 0.14, up: 0.15, inert: 0.4, gnarl: 0.2, twigs: 1, young: 3, weep: 0, tip: 0.0015, pipe: 2.2, k: [0.4, 1.2], dense: 1.7},
  };
  const covers = (sp) => !!FORMS[sp];
  const SK = new Map();
  // the crown's radius (× the widest) by height in it (u 0 base … 1 top)
  const prof = (F, u) => (u <= 0 ? F.b0 : u >= 1 ? 0 : u < F.peak ? F.b0 + (1 - F.b0) * Math.pow(Math.sin(Math.PI / 2 * u / F.peak), 0.8) : Math.pow(Math.cos(Math.PI / 2 * (u - F.peak) / (1 - F.peak)), F.pt));

  function grow(sp, seed, H) {
    const F = FORMS[sp]; H = H || F.H; const key = sp + '|' + seed + '|' + H.toFixed(2); let T = SK.get(key); if (T) return T;
    const R = rng((seed | 0) * 6007 + sp.length * 173 + sp.charCodeAt(1)), Y = F.age, t0 = Date.now(), sc = H / F.H, D = F.seg * sc, tip = F.tip * Math.max(0.6, Math.min(1.6, sc));
    const di = (F.di || 4) * D, dk = (F.dk || 2) * D, di2 = di * di, dk2 = dk * dk, zb = F.base * H, Dc = H - zb, Rm = F.W * H / 2, zl = Math.max(zb + D, F.leader * H);
    // ── the stem's line (a lean one way + a slow sway) — the crown stands on it, and over its top
    const az0 = R() * 6.283, ln = Math.tan(F.lean * (0.5 + R()) * D2R), w1 = R() * 6.283, w2 = R() * 6.283, wa = F.wander * H;
    const sx = (z) => { z = Math.min(z, zl); return Math.cos(az0) * ln * z + wa * (Math.sin(z / H * 5.2 + w1) - Math.sin(w1)); };
    const sy = (z) => { z = Math.min(z, zl); return Math.sin(az0) * ln * z + wa * (Math.cos(z / H * 4.4 + w2) - Math.cos(w2)); };
    // ── the envelope: lumpy by the seed (3–5 swells round it, drifting with height)
    const n1 = 3 + Math.floor(R() * 3), n2 = 2 + Math.floor(R() * 3), p1 = R() * 6.283, p2 = R() * 6.283;
    const lump = (th, u) => 1 + F.lump * (0.6 * Math.sin(n1 * th + p1 + 2.2 * u) + 0.4 * Math.sin(n2 * th + p2 - 3.1 * u));
    const TOP = new Float32Array(65); for (let i = 0; i <= 64; i++) { let u = 1; while (u > F.peak && prof(F, u) < i / 64) u -= 1 / 96; TOP[i] = u; }   // (the highest u still that wide)
    // depth under the crown's skin (m; ≤ 0 outside): sideways, or up to the top over that place — whichever way out is shorter
    const depth = (x, y, z) => {
      const u = (z - zb) / Dc; if (u >= 1 || u < -0.08) return 0;
      const dx = x - sx(z), dy = y - sy(z), r = Math.hypot(dx, dy), k = lump(Math.atan2(dy, dx), u), Rc = Rm * prof(F, u) * k, dr = Rc - r; if (dr <= 0) return 0;
      const f = clamp(r / (Rm * k), 0, 1) * 64, i = Math.floor(f), ut = i >= 64 ? TOP[64] : TOP[i] + (TOP[i + 1] - TOP[i]) * (f - i);
      return Math.min(dr, Math.max(0, ut - u) * Dc * 0.85);
    };
    const shade = (x, y, z) => F.dense * depth(x, y, z) / (3 * D);
    // the way out to the light from a point: the skin's normal over it (where the depth falls fastest)
    const wayOut = (x, y, z, th) => { const h = D, gx = depth(x - h, y, z) - depth(x + h, y, z), gy = depth(x, y - h, z) - depth(x, y + h, z), gz = depth(x, y, z - h) - depth(x, y, z + h); return Math.hypot(gx, gy, gz) > 1e-6 ? nrm(gx, gy, gz) : nrm(Math.cos(th), Math.sin(th), 0.3); };
    let side = F.side == null ? 3 : F.side, cone = F.cone == null ? 0.45 : F.cone;
    // ── the places to reach: by height as the crown is wide there, most near its skin
    const P = [], cell = di, G = new Map(), ck = (x, y, z) => Math.floor(x / cell) + ',' + Math.floor(y / cell) + ',' + Math.floor(z / cell);
    for (let n = 0, tries = 0; n < F.points && tries < F.points * 40; tries++) {
      const u = R(), pr = prof(F, u); if (R() > pr * pr + 0.04) continue;
      const th = R() * 6.283, z = zb + u * Dc, r = Rm * pr * lump(th, u) * (1 - F.shell * Math.pow(R(), 1.6)), p = { x: sx(z) + Math.cos(th) * r, y: sy(z) + Math.sin(th) * r, z, near: -1, nd2: Infinity, nw: Infinity, alive: true, m: null };
      p.m = wayOut(p.x, p.y, p.z, th);
      P.push(p); const k = ck(p.x, p.y, p.z); let g = G.get(k); if (!g) G.set(k, g = []); g.push(p); n++;
    }
    const nP = P.length;
    // … and guides under them, through the crown's outer body (to `deep` × its half width under the skin), one a cell of `gs` steps: the wood
    //    forks its way out through these (from any side), so there is wood beneath every place of the skin before the skin is reached —
    //    the sideways travel a crown needs happens further in, as forks
    const gs = (F.gs == null ? 2.4 : F.gs) * D, deepM = (F.deep == null ? 0.7 : F.deep) * Rm, gk = (F.gk || 3) * D, gk2 = gk * gk, RX = Rm * (1 + F.lump) + Math.abs(ln) * H + 2 * wa;
    if (gs > 0) for (let z = zb + gs * R(); z < H; z += gs) for (let x = -RX + gs * R(); x < RX; x += gs) for (let y = -RX + gs * R(); y < RX; y += gs) {
      const gx = x + (R() - 0.5) * gs * 0.8, gy = y + (R() - 0.5) * gs * 0.8, gz = z + (R() - 0.5) * gs * 0.8, dp = depth(gx, gy, gz); if (dp < 1.5 * D || dp > deepM) continue;
      const p = { x: gx, y: gy, z: gz, near: -1, nd2: Infinity, nw: Infinity, alive: true, m: wayOut(gx, gy, gz, Math.atan2(gy - sy(gz), gx - sx(gz))), g: true }; P.push(p); const k = ck(gx, gy, gz); let g = G.get(k); if (!g) G.set(k, g = []); g.push(p);
    }
    const guides = P.length - nP, gcone = F.gcone == null ? -0.3 : F.gcone;
    let live = P.length; const live0 = () => { let n = 0; for (let i = 0; i < nP; i++) if (P[i].alive) n++; return n; };
    // ── wood: a node claims the places it is the nearest to (and reaches those within dk)
    const N = [];
    const add = (x, y, z, parent) => {
      const p = parent >= 0 ? N[parent] : null, i = N.length;
      N.push({ i, x, y, z, parent, main: -1, lat: [], order: 0, r: tip, born: Y, q: 1, d: p ? nrm(x - p.x, y - p.y, z - p.z) : { x: 0, y: 0, z: 1 }, kids: [], tips: 1, h: 0, stem: false });
      if (p) p.kids.push(i);
      const cx = Math.floor(x / cell), cy = Math.floor(y / cell), cz = Math.floor(z / cell);
      for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++) for (let c = cz - 1; c <= cz + 1; c++) {
        const g = G.get(a + ',' + b + ',' + c); if (!g) continue;
        for (const q of g) {
          if (!q.alive) continue; const vx = q.x - x, vy = q.y - y, vz = q.z - z, e = vx * vx + vy * vy + vz * vz; if (e > di2) continue;
          if (e < (q.g ? gk2 : dk2)) { q.alive = false; live--; continue; }
          if (q.g) { if (e < q.nw && vx * q.m.x + vy * q.m.y + vz * q.m.z > gcone * Math.sqrt(e)) { q.nw = q.nd2 = e; q.near = i; } continue; }   // (a guide: from any side but from outside — wood does not turn back in)
          // (a place is reached from BENEATH: only the wood inside the cone under it — `cone`, the cosine of its half angle round the way
          //  out to the light there — can grow to it, and of that the wood right under it sooner than the wood aside (`side`): a twig
          //  comes out to the light, it does not creep along the crown's skin from place to place; the crown is covered by forking)
          const c = (vx * q.m.x + vy * q.m.y + vz * q.m.z) / Math.sqrt(e); if (c < cone) continue;
          const w = e * (1 + side * (1 - c) * (1 - c)); if (w < q.nw) { q.nw = w; q.nd2 = e; q.near = i; }
        }
      }
      return i;
    };
    const stemTo = (from, x1, y1, z1, line) => { let at = from; const a = N[from], n = Math.max(1, Math.round(Math.hypot(x1 - a.x, y1 - a.y, z1 - a.z) / D)); for (let k = 1; k <= n; k++) { const z = a.z + (z1 - a.z) * k / n; at = add(line ? sx(z) : a.x + (x1 - a.x) * k / n, line ? sy(z) : a.y + (y1 - a.y) * k / n, z, at); N[at].stem = true; } return at; };
    const rootN = add(0, 0, 0, -1), zc = zb + Dc * F.peak * 0.8; N[rootN].stem = true;
    if (F.stems) for (let s = 0; s < F.stems; s++) { const a = s / F.stems * 6.283 + R() * 0.6, sp2 = Rm * (0.25 + 0.3 * R()); stemTo(rootN, Math.cos(a) * sp2, Math.sin(a) * sp2, zl * (0.8 + 0.5 * R()), false); }
    else {
      const top = stemTo(rootN, sx(zl), sy(zl), zl, true), stem = []; for (const n of N) if (n.stem && n.z >= zb - 1e-6) stem.push(n.i);
      // the great limbs: out from the stem to the leaf shell (the fine wood fills from there) — the species' angle, arching up, wandering
      const reach = Math.max(di * 0.6, 0.35 * F.shell * Rm);
      const limbOut = (from, az, elev, upK, lvl, d00) => {
        let at = from, q = N[from], e = elev * D2R, a = az, mi = 0; const d0 = d00 || depth(q.x, q.y, q.z + D) || Rm, marks = lvl === 0 ? [0.66, 0.4] : lvl === 1 ? [0.3] : [];
        for (let k = 0; k < 120; k++) {
          e = Math.min(1.45, e + upK * D2R + (R() - 0.5) * F.gnarl * 0.5); a += (R() - 0.5) * F.gnarl * 0.6;
          const x = q.x + Math.cos(a) * Math.cos(e) * D, y = q.y + Math.sin(a) * Math.cos(e) * D, z = q.z + Math.sin(e) * D, dp = depth(x, y, z); if (dp <= 0) break;
          at = add(x, y, z, at); q = N[at]; if (dp < reach) break;
          // (a great limb forks on its way out: twice, and each fork once more)
          if (mi < marks.length && dp < d0 * marks[mi] * (0.85 + 0.3 * R())) { mi++; const sg = R() < 0.5 ? 1 : -1, w = 0.42 + 0.3 * R(); limbOut(at, a + sg * w, e / D2R + (R() - 0.5) * 16, upK, lvl + 1, d0); a -= sg * w * 0.45; }
        }
      };
      let az = R() * 6.283; const ns = F.scaf || 0;
      for (let j = 0; j < ns && stem.length > 1; j++) { const t = clamp((j + 0.5 + (R() - 0.5) * 0.7) / ns, 0, 1); az += 2.4 + (R() - 0.5) * 0.7; limbOut(stem[Math.min(stem.length - 1, Math.floor(t * (stem.length - 1)))], az, F.scafAng[1] + (F.scafAng[0] - F.scafAng[1]) * t + (R() - 0.5) * 12, F.scafUp || 1, 0); }
      for (let j = 0; j < (F.forks || 0); j++) limbOut(top, az + j * 6.283 / F.forks + (R() - 0.5) * 0.8, (F.forkAng || 58) + R() * 14, 0.6, 0);
    }
    // ── the limbs: step by step towards the places each node is nearest to
    let plain = 0; const scaffold = N.length;   // (the stem and the great limbs: the nodes before this one)
    for (let it = 0; it < 300 && live > 0 && N.length < 16000; it++) {
      const acc = new Map();
      for (const p of P) { if (!p.alive || p.near < 0) continue; const n = N[p.near], L = Math.sqrt(p.nd2) || 1; let a = acc.get(p.near); if (!a) acc.set(p.near, a = [0, 0, 0]); a[0] += (p.x - n.x) / L; a[1] += (p.y - n.y) / L; a[2] += (p.z - n.z) / L; }
      let grew = 0;
      for (const [id, a] of acc) {
        const n = N[id]; if (n.kids.length >= 3) continue;
        // (+ outwards from the crown's heart)
        const o = nrm(n.x - sx(zc), n.y - sy(zc), (n.z - zc) * 0.7), ok = F.out == null ? 0.35 : F.out;
        const v = nrm(a[0], a[1], a[2]), g = F.gnarl, dir = nrm(v.x + n.d.x * F.inert + o.x * ok + (R() - 0.5) * g, v.y + n.d.y * F.inert + o.y * ok + (R() - 0.5) * g, v.z + n.d.z * F.inert + o.z * ok + F.up + (R() - 0.5) * g * 0.6);
        if (n.kids.some((c) => N[c].d.x * dir.x + N[c].d.y * dir.y + N[c].d.z * dir.z > 0.93)) continue;   // (that way it has grown already)
        add(n.x + dir.x * D, n.y + dir.y * D, n.z + dir.z * D, id); grew++;
      }
      if (!grew) {
        // (the last places, which no wood beneath can serve, are reached the plain way after all: by the nearest wood, from any side)
        if (cone < -1) break; cone = -2; side = 0;
        for (const p of P) if (p.alive && p.g) { p.alive = false; live--; }   // (the guides have led the wood out: what is left of them is dropped)
        plain = live;
        for (const p of P) { if (!p.alive) continue; p.near = -1; p.nd2 = p.nw = Infinity; for (const n of N) { const e = (p.x - n.x) * (p.x - n.x) + (p.y - n.y) * (p.y - n.y) + (p.z - n.z) * (p.z - n.z); if (e < p.nd2 && e <= di2) { p.nd2 = p.nw = e; p.near = n.i; } } }
      }
    }
    // ── the ends each node bears, its steps to the farthest of them
    const tally = () => { for (let i = N.length - 1; i >= 0; i--) { const n = N[i]; n.h = 0; n.tips = 1; if (n.kids.length) { n.tips = 0; for (const c of n.kids) { n.tips += N[c].tips; n.h = Math.max(n.h, N[c].h + 1); } } } };
    tally();
    // ── wood straightens as it thickens: each node that bears more than a few ends moves towards the line from its parent to the child
    //    that bears the most (the kinks and curls of the young shoot's search are grown over; the fine ends keep theirs)
    for (let pass = 0, sm = F.smooth == null ? 1 : F.smooth; pass < 4 && sm > 0; pass++) {
      const Q = new Float32Array(N.length * 3);
      for (const n of N) {
        Q[n.i * 3] = n.x; Q[n.i * 3 + 1] = n.y; Q[n.i * 3 + 2] = n.z; if (n.parent < 0 || n.stem || !n.kids.length) continue;
        let c = N[n.kids[0]]; for (const k of n.kids) if (N[k].tips > c.tips) c = N[k]; const a = N[n.parent], w = 0.5 * sm * clamp((n.tips - 2) / 10, 0, 1);
        Q[n.i * 3] += w * ((a.x + c.x) / 2 - n.x); Q[n.i * 3 + 1] += w * ((a.y + c.y) / 2 - n.y); Q[n.i * 3 + 2] += w * ((a.z + c.z) / 2 - n.z);
      }
      for (const n of N) { n.x = Q[n.i * 3]; n.y = Q[n.i * 3 + 1]; n.z = Q[n.i * 3 + 2]; }
    }
    for (const n of N) if (n.parent >= 0) { const a = N[n.parent]; n.d = nrm(n.x - a.x, n.y - a.y, n.z - a.z); }
    // ── the last years' wood bears side twigs (each an end of its own: a branchlet's foot) — round the shoot by the golden angle, or in
    //    opposite pairs (maple, ash); this is what makes a canopy of the limbs' ends
    if (F.twigs) {
      const n0 = N.length; let phi = R() * 6.283;
      for (let i = 1; i < n0; i++) {
        const n = N[i]; if (n.stem || n.h < 1 || n.h > (F.young || 2) || R() > F.twigs) continue;
        const t = n.d, u0 = Math.abs(t.z) > 0.9 ? nrm(1, 0, 0) : nrm(-t.y, t.x, 0), v0 = { x: t.y * u0.z - t.z * u0.y, y: t.z * u0.x - t.x * u0.z, z: t.x * u0.y - t.y * u0.x }; phi += F.pair ? 1.5708 : 2.3999;
        for (let s2 = 0; s2 < (F.pair ? 2 : 1); s2++) { const a = phi + s2 * 3.1416, c = Math.cos(a), sn = Math.sin(a), L = D * (0.55 + 0.4 * R()), e = nrm(t.x * 0.62 + (u0.x * c + v0.x * sn) * 0.78, t.y * 0.62 + (u0.y * c + v0.y * sn) * 0.78, t.z * 0.62 + (u0.z * c + v0.z * sn) * 0.78 + 0.12); add(n.x + e.x * L, n.y + e.y * L, n.z + e.z * L, i); }
      }
      tally();
    }
    // ── the thin ends hang: each thin step falls a little more than the one that bears it
    if (F.weep) { const off = new Float32Array(N.length); for (const n of N) { if (n.parent < 0) continue; off[n.i] = off[n.parent] + (n.tips <= (F.weepTips || 4) && !n.stem ? F.weep * D * (0.7 + 0.6 * R()) : 0); } for (const n of N) n.z = Math.max(0.05, n.z - off[n.i]); }
    // ── axes: a node's main child = the one bearing the most, going on the straightest; orders; directions
    for (const n of N) {
      if (n.parent >= 0) { const p = N[n.parent]; n.d = nrm(n.x - p.x, n.y - p.y, n.z - p.z); }
      let best = -1, bs = -1; for (const c of n.kids) { const k = N[c], dc = nrm(k.x - n.x, k.y - n.y, k.z - n.z), s = (k.stem ? 1e6 : 0) + k.tips * (0.55 + 0.45 * Math.max(0, dc.x * n.d.x + dc.y * n.d.y + dc.z * n.d.z)); if (s > bs) { bs = s; best = c; } }
      n.main = best; n.lat = n.kids.filter((c) => c !== best);
    }
    for (const n of N) if (n.parent >= 0) n.order = N[n.parent].order + (N[n.parent].main === n.i ? 0 : 1);
    // ── wood: the pipe model from the ends; the stem never thinner than its taper; age by the steps to the farthest end; light by depth
    const r0 = F.dbh * H / 2, hm = Math.max(9, N[0].h), yr = F.yr || 2;
    for (let i = N.length - 1; i >= 0; i--) {
      const n = N[i]; if (n.kids.length) { let s = 0; for (const c of n.kids) s += Math.pow(N[c].r, F.pipe); n.r = Math.pow(s, 1 / F.pipe); }
      // (a stem that ends in a fork keeps half its girth up to it; one that runs to the top tapers to its leader)
      if (n.stem && !F.stems) n.r = Math.max(n.r, r0 * (1 - (F.leader > 0.75 ? 0.95 * Math.pow(n.z / zl, 1.15) : 0.5 * n.z / zl)) * 1.05);
      // (a step of wood ≈ `yr` (2) years of an old crown's shoots: this year's ends, then 1, 3, 5 … years back)
      n.born = clamp(Math.round(Y - (n.h <= 8 ? Math.max(0, yr * n.h - 1) : 8 * yr - 1 + (Y - 8 * yr + 1) * (n.h - 8) / (hm - 8))), 0, Y);
      n.q = clamp(1.15 * Math.exp(-0.55 * shade(n.x, n.y, n.z)), 0, 1);
    }
    for (const n of N) { if (n.parent >= 0 && n.r > N[n.parent].r) N[n.parent].r = n.r; delete n.kids; delete n.h; delete n.stem; }   // (a stem's floor never under its limbs)
    const leafMin = 0.3, spots = []; for (const n of N) if (n.main < 0 && n.q >= leafMin) spots.push({ n, k: F.k[0] + (F.k[1] - F.k[0]) * n.q });
    for (const n of N) delete n.tips;
    T = { nodes: N, H, years: Y, natH: H, spots, LOD: null, form: true, ms: Date.now() - t0, reached: nP - live0(), places: nP,
      debug: { shade: { cell: D * 1.5, at: shade }, scaffold, plain, guides },
      p: { species: sp, kind: F.stems ? 'shrub' : 'tree', H, years: Y, seed, seg: D / H, twig: tip / H, cut: 4, pipe: F.pipe, leafMin, leafYears: 3, flare: F.stems ? 0 : 0.35, lobes: 4, look: 2 } };
    SK.set(key, T); if (SK.size > 48) SK.delete(SK.keys().next().value);
    return T;
  }

  const api = { FORMS, covers, grow, prof, V: 1 };
  root.BroadForm = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
