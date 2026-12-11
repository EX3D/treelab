/* ─── model/coniferform.js — the conifers' ARCHITECTURE: trunk, whorls of limbs and their side branches grown by the species' own plan (a yearly leader, a whorl of limbs at each year's node, limb length by its depth in the crown, limb angle by height, lower limbs shed), in the annual grower's skeleton format. window.ConiferForm
 *
 *   Why (owner 2026-12-06: "the conifers look pretty bad — iterate"): a conifer is the most regular of trees — one leader, a whorl of limbs a
 *   year, each limb as long as its place in the crown lets it be. The light-competition grower (model/plantgrow.js) does not find that form in
 *   60 simulated years: crowns twice too wide, limbs 2–3× too thick, limbs looping in plan, no pads (measured: docs/ROADMAP-trees-hires.md
 *   §6b). Here the form is the RULE, the variation the seed's:
 *
 *     trunk      height by year on a growth curve (fast when young, slowing); a lean and a slow wander (a Scots pine's S, a spruce's plumb line);
 *                girth from the species' height : diameter ratio, tapering to the leader
 *     whorls     at every year's node `whorl` limbs round the stem (+ `inter` weaker ones between); below `crownBase` shed; an old open pine
 *                keeps only some (`keep` top → base): its 8–12 great limbs
 *     limbs      reach = R × H × shape(depth in the crown); leaving the stem `elev` above level (top → base: a spruce's top limbs rise, its low
 *                ones hang), turning up towards the tip (`tipUp`), swaying (`sinu`); a pine's limb may fork (`fork`)
 *     laterals   side branches from `lat.from` of the limb outwards: left / right in the limb's plane (spruce, fir, larch: plates and combs) or
 *                round it and rising (pines: the pad at the limb's end)
 *     light      q by place — a limb's tip and the crown's top lit, the inside and the base dark: where the needle sprays go
 *                (model/conifershoots.js sites) and how strong they grow
 *     wood       pipe model from 6–9 mm ends (the foot of the needle spray an end carries), the trunk never thinner than its taper
 *
 *   grow(species, seed, H) → T { nodes: [{ i, x, y, z, parent, main, lat, order (0 trunk · 1 limb · 2 lateral), r, born, q, d }], H, p, years,
 *   spots, form: true } — what model/treeannual.js skeleton() returns, so model/treehires.js builds on either (build({ form: 'grower' }) = the
 *   old one). The app's annual trees still draw the grower's skeleton: switching TreeAnnual.skeleton to this for the needle species is one
 *   line there (the shared cut, §2b) — the grower session's call.
 */
(function (root) {
  'use strict';
  const D = Math.PI / 180, GOLD = 137.508 * D;
  const rng = (s) => () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const nrm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  // (m, degrees, × H where said) age: years of growth; dbh: breast-height diameter × H; lean ° + wander (× H: the trunk's slow sway);
  // gap: the least height between two whorls that both keep limbs (the top's yearly whorls stand closer than that: they merge);
  // whorl [min, max] limbs a year; inter: weaker limbs between whorls (most); crownBase × H; keep [top, base]: the share of a whorl's limbs
  // that live; R × H: the crown's greatest radius; shape(u): radius by depth (u 0 top … 1 base); elev [top, base]: a limb's rise above level
  // where it leaves the stem; tipUp: the turn up along it; sinu: its sway in plan (rad); fork: where along a limb a second leader leaves
  // (0 = none); seg: a limb's node spacing; lat { from, to (along the limb), every (nodes), len (× the limb left beyond it), max m, ang,
  // round (n a node, round the limb and rising: pines; 0 = left and right in its plane), turn (z a segment: − hangs), nodes, sub (short twigs a node of the side branch: a pad's depth) };
  // space [°, × H]: no two limbs nearer than that in bearing within that height (an open tree's limbs live where there is room); tip: the radius of a skeleton end — the foot of the needle spray it carries (30–100 real shoot ends), not one twig; pipe: the exponent
  const FORMS = {
    spruce: { H: 24, age: 60, dbh: 0.017, lean: 0.4, wander: 0.002, gap: 0.3, whorl: [4, 6], inter: 2, crownBase: 0.1, keep: [1, 0.9], R: 0.15, shape: (u) => 0.05 + 0.95 * u,
      elev: [42, -24], tipUp: 34, sinu: 0.05, fork: 0, seg: 0.3, lat: { from: 0.22, to: 0.96, every: 1, len: 0.42, max: 1.1, ang: 58, round: 0, turn: -0.16, nodes: 3 }, tip: 0.007, pipe: 2.3 },
    fir: { H: 20, age: 55, dbh: 0.018, lean: 0.3, wander: 0.002, gap: 0.35, whorl: [4, 5], inter: 1, crownBase: 0.12, keep: [1, 0.9], R: 0.16, shape: (u) => 0.1 + 0.9 * Math.pow(u, 0.7),
      elev: [30, -8], tipUp: 10, sinu: 0.04, fork: 0, seg: 0.3, lat: { from: 0.2, to: 0.96, every: 1, len: 0.5, max: 1.2, ang: 66, round: 0, turn: -0.02, nodes: 3 }, tip: 0.007, pipe: 2.3 },
    larch: { H: 20, age: 50, dbh: 0.018, lean: 1, wander: 0.006, gap: 0.35, whorl: [3, 5], inter: 3, crownBase: 0.14, keep: [1, 0.8], R: 0.19, shape: (u) => 0.08 + 0.92 * Math.pow(u, 0.7),
      elev: [36, -18], tipUp: 36, sinu: 0.1, fork: 0, seg: 0.32, lat: { from: 0.2, to: 0.98, every: 1, len: 0.45, max: 1.3, ang: 60, round: 0, turn: -0.3, nodes: 3 }, tip: 0.006, pipe: 2.3 },
    pine: { H: 16, age: 45, dbh: 0.024, lean: 1.5, wander: 0.008, gap: 0.45, whorl: [3, 4], inter: 0, crownBase: 0.22, keep: [1, 0.6], R: 0.2, shape: (u) => Math.min(1, 1.5 * Math.pow(u, 0.65)) * (1 - 0.22 * u),
      elev: [52, 4], tipUp: 26, sinu: 0.1, fork: 0.62, seg: 0.3, lat: { from: 0.5, to: 1, every: 1, len: 0.5, max: 0.8, ang: 52, round: 2, turn: 0.22, nodes: 2 }, tip: 0.009, pipe: 2.25 },
    // (an old open-grown Scots pine — the owner's reference sheet: a leaning, swaying stem clear to a third; 8–12 great limbs, rising then
    //  levelling; each forks and ends in pads; the crown a broad dome)
    scotspine: { H: 15, age: 90, dbh: 0.03, lean: 6, wander: 0.022, gap: 0.6, whorl: [3, 5], inter: 0, crownBase: 0.36, keep: [1, 0.6], keepFall: 1.4, space: [52, 0.13], R: 0.25, shape: (u) => Math.sqrt(Math.max(0, 1 - Math.pow(1 - Math.min(1, u / 0.5), 2))) * (1 - 0.3 * Math.max(0, u - 0.5) / 0.5),
      elev: [44, 8], tipUp: 18, sinu: 0.3, fork: 0.5, seg: 0.3, lat: { from: 0.42, to: 1, every: 1, len: 0.7, max: 1.4, ang: 58, round: 2, turn: 0.2, nodes: 4, sub: 1 }, tip: 0.009, pipe: 2.2 },
  };
  const covers = (sp) => !!FORMS[sp];
  const SK = new Map();

  function grow(sp, seed, H) {
    const F = FORMS[sp]; H = H || F.H; const key = sp + '|' + seed + '|' + H.toFixed(2); let T = SK.get(key); if (T) return T;
    const R = rng((seed | 0) * 7919 + sp.length * 131 + sp.charCodeAt(0)), Y = F.age, N = [], t0 = Date.now();
    const add = (x, y, z, parent, order, born, q, main) => {
      const p = parent >= 0 ? N[parent] : null, d = p ? nrm(x - p.x, y - p.y, z - p.z) : { x: 0, y: 0, z: 1 }, i = N.length;
      N.push({ i, x, y, z, parent, main: -1, lat: [], order, r: F.tip, born: Math.min(Y, Math.max(0, Math.round(born))), q: clamp(q, 0, 1), d });
      if (p) { if (main && p.main < 0) p.main = i; else p.lat.push(i); }
      return i;
    };
    // ── the trunk: height by year (fast young, slowing: 1 − e^(−3t), to H at `age`); a lean one way + two slow waves
    const hAt = (y) => H * (1 - Math.exp(-3 * y / Y)) / (1 - Math.exp(-3)), az0 = R() * 6.283, ln = Math.tan(F.lean * (0.6 + 0.8 * R()) * D), w1 = R() * 6.283, w2 = R() * 6.283, wa = F.wander * H;
    const tx = (z) => Math.cos(az0) * ln * z + wa * (Math.sin(z / H * 5.2 + w1) - Math.sin(w1)) + wa * 0.4 * (Math.sin(z / H * 11 + w2) - Math.sin(w2));
    const ty = (z) => Math.sin(az0) * ln * z + wa * (Math.cos(z / H * 4.4 + w2) - Math.cos(w2)) + wa * 0.4 * (Math.sin(z / H * 9 + w1) - Math.sin(w1));
    const trunkAt = []; let at = add(0, 0, 0, -1, 0, 0, 0, true), zPrev = 0;
    for (let y = 1; y <= Y; y++) {
      const z = hAt(y), n = Math.max(1, Math.round((z - zPrev) / 0.45));
      for (let k = 1; k <= n; k++) { const zz = zPrev + (z - zPrev) * k / n; at = add(tx(zz), ty(zz), zz, at, 0, y, y >= Y - 1 ? 1 : 0.02, true); }
      trunkAt[y] = at; zPrev = z;
    }
    // ── a side branch off a limb: `n` segments, turning (rising or hanging) as it goes
    const lateral = (from, dir, len, q0, born0, n) => {
      let p = N[from], d = dir, id = from; const sub = F.lat.sub || 0;
      for (let k = 1; k <= n; k++) {
        d = nrm(d.x + (R() - 0.5) * 0.16, d.y + (R() - 0.5) * 0.16, d.z + F.lat.turn + (R() - 0.5) * 0.08);
        const born = born0 + (Y - born0) * k / n, q = q0 * 0.7 + 0.3 * k / n + 0.08;
        id = add(p.x + d.x * len / n, p.y + d.y * len / n, p.z + d.z * len / n, id, 2, born, q, k > 1); p = N[id];
        // (a pad's own twigs: short, round the side branch and rising — the foliage cloud's depth)
        if (k < n) for (let j = 0; j < sub; j++) { const a = R() * 6.283, sl = len / n * (0.7 + 0.5 * R()), e = nrm(d.x * 0.6 + Math.cos(a) * 0.8, d.y * 0.6 + Math.sin(a) * 0.8, d.z * 0.6 + 0.25 + 0.3 * R()); add(p.x + e.x * sl, p.y + e.y * sl, p.z + e.z * sl, id, 2, Math.max(born, Y - 4), q * 0.9, false); }
      }
    };
    // ── a limb from node `from`: bearing az, `reach` m level, leaving `e0`° above level; u = its depth in the crown; y0 = the year it began
    const limb = (from, az, reach, e0, u, y0, depth) => {
      e0 = Math.min(e0, Math.atan2(H * 1.02 - N[from].z, reach) / D - F.tipUp * 0.5);       // (no limb over the tree's height: the dome's top)
      const L = reach / Math.max(0.45, Math.cos((e0 + F.tipUp * 0.4) * D)), n = clamp(Math.round(L / F.seg), 2, 24), ph = R() * 6.283, fq = 1.2 + R() * 1.4, forkAt = F.fork && depth < 2 && L > 1.6 ? Math.round(n * (F.fork + (R() - 0.5) * 0.16)) : -1;
      let p = N[from], id = from, side = R() < 0.5 ? 1 : -1, phi = R() * 6.283;
      for (let k = 1; k <= n; k++) {
        const t = k / n, e = (e0 + F.tipUp * t * t - (depth ? 0 : 6 * Math.sin(t * Math.PI))) * D, a = az + F.sinu * Math.sin(ph + t * fq * 3.1416) * (0.4 + t);
        const d = nrm(Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)), q = (0.1 + 1.05 * Math.pow(t, 1.25)) * (1 - 0.38 * u);
        id = add(p.x + d.x * L / n, p.y + d.y * L / n, p.z + d.z * L / n, id, 1, y0 + (Y - y0) * t, q, k > 1); p = N[id];
        if (k === forkAt) limb(id, az + (R() < 0.5 ? 1 : -1) * (32 + 22 * R()) * D, reach * (1 - t) * (0.85 + 0.3 * R()) + 0.4, e0 + 8, u, y0 + (Y - y0) * t, depth + 1);
        const la = F.lat; if (t < la.from || t > la.to || k % la.every || k === n) continue;
        // (the side branch: as long as the limb beyond it lets it be — the plate's outline — never over `max`)
        const len = Math.min(la.max, la.len * (L * (1 - t) + 0.5)) * (0.75 + 0.5 * R()); if (len < 0.18) continue;
        const up = { x: 0, y: 0, z: 1 }, s = nrm(d.y * up.z - d.z * up.y, d.z * up.x - d.x * up.z, d.x * up.y - d.y * up.x), ca = Math.cos(la.ang * D), sa = Math.sin(la.ang * D);
        const sides = la.round ? Array.from({ length: la.round }, () => 0) : [1, -1];
        for (const sg0 of sides) {
          let rd;
          if (la.round) { phi += GOLD; const w = { x: s.y * d.z - s.z * d.y, y: s.z * d.x - s.x * d.z, z: s.x * d.y - s.y * d.x }; rd = nrm(s.x * Math.cos(phi) + w.x * Math.sin(phi), s.y * Math.cos(phi) + w.y * Math.sin(phi), Math.abs(s.z * Math.cos(phi) + w.z * Math.sin(phi)) * 0.8 + 0.15); }
          else { rd = { x: s.x * sg0 * side, y: s.y * sg0 * side, z: s.z * sg0 * side }; if (R() < 0.18) continue; }
          lateral(id, nrm(d.x * ca + rd.x * sa, d.y * ca + rd.y * sa, d.z * ca + rd.z * sa), len * (0.8 + 0.4 * R()), q, y0 + (Y - y0) * t, clamp(Math.round(len / 0.32), 1, la.nodes));
        }
        side = -side;
      }
    };
    // ── the whorls: one a year in the live crown, the limbs round the stem (each whorl turned by the golden angle), + the weaker ones between
    const zBase = F.crownBase * H, Dc = H - zBase, kept = [], far = (a, b) => Math.abs(((a - b) % 6.283 + 9.4248) % 6.283 - 3.1416); let turn = R() * 6.283, zLast = -9;
    for (let y = 1; y < Y; y++) {
      const z = hAt(y); if (z < zBase || H - z < 0.25 || z - zLast < F.gap) continue; zLast = z;
      const u = (H - z) / Dc, reach = F.R * H * F.shape(u), nw = F.whorl[0] + Math.floor(R() * (F.whorl[1] - F.whorl[0] + 1)), keep = F.keep[0] + (F.keep[1] - F.keep[0]) * Math.min(1, u * (F.keepFall || 1.4));
      turn += GOLD;
      for (let j = 0; j < nw; j++) { const a = turn + j / nw * 6.283 + (R() - 0.5) * 0.5, e = F.elev[0] + (F.elev[1] - F.elev[0]) * u + (R() - 0.5) * 10, rr = reach * (0.8 + 0.4 * R()); if (R() > keep || rr < 0.3) continue;
        // (an open pine's great limbs live where there is room: none close under or over another on the same bearing)
        if (F.space) { if (kept.some((k) => Math.abs(k.z - z) < F.space[1] * H && far(a, k.a) < F.space[0] * D)) continue; kept.push({ a, z }); }
        limb(trunkAt[y], a, rr, e, u, y, 0); }
      if (F.inter && y + 1 < Y) for (let j = 0; j < F.inter; j++) { if (R() < 0.45) continue; const mid = N[trunkAt[y + 1]].parent, a = R() * 6.283; if (mid > trunkAt[y]) limb(mid, a, reach * (0.35 + 0.3 * R()), F.elev[0] + (F.elev[1] - F.elev[0]) * u - 6, u, y, 1); }
    }
    // ── the wood: the pipe model from the tips; the trunk never thinner than its taper (a real stem holds more than its live crown's pipes)
    const r0 = F.dbh * H / 2;
    for (let i = N.length - 1; i >= 0; i--) {
      const n = N[i]; let s = 0; for (const c of [n.main, ...n.lat]) if (c >= 0) s += Math.pow(N[c].r, F.pipe);
      n.r = Math.max(F.tip, Math.pow(s, 1 / F.pipe)); if (n.order === 0) n.r = Math.max(n.r, r0 * (0.06 + 0.94 * Math.pow(Math.max(0, 1 - n.z / H), 0.78)) * 1.12);
    }
    const spots = []; for (const n of N) if (n.main < 0 && !n.lat.length && n.q >= 0.2) spots.push({ n, k: 1 });
    T = { nodes: N, H, years: Y, natH: H, spots, LOD: null, debug: {}, form: true, ms: Date.now() - t0,
      p: { species: sp, kind: 'tree', H, years: Y, seed, seg: F.seg / H, twig: F.tip / H, pipe: F.pipe, leafMin: 0.2, leafYears: 3, flare: 0.35, lobes: 4, look: 2 } };
    SK.set(key, T); if (SK.size > 48) SK.delete(SK.keys().next().value);
    return T;
  }

  const api = { FORMS, covers, grow, V: 1 };
  root.ConiferForm = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
