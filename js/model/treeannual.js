/* ─── model/treeannual.js — the tree system's ANNUAL grower: a plant grown year by year (model/plantgrow.js) handed to model/tree.js in its own form — bark, leaf sprig cards, the crown's tips. window.TreeAnnual
 *
 *   model/tree.js grow(e, lod) asks grow(e, lod, ctx) first when Quality 'trees.engine' is 'annual' (else the photo-sprig grower model/treeez.js, else the own grower).
 *   It returns what TreeEZ returns — { bark { verts (mm, z up), faces }, leafA / leafB: leaf QUADS (TL, BL, BR, TR, the stem at the bottom:
 *   render/treelod.js draws the species' sprig photo on the whole quad — leafUV 'quad', ezLeaf = its leaf type), tips } — so everything after
 *   is the tree system's as it was: the season (leaf density, a bare winter, the autumn mix, the season's leaf materials), the shared shapes
 *   and levels, the wind (render/treelod.js windPatch reads the geometry), shadows, impostors, the path tracer, the plan's crown.
 *   The skeleton is grown ONCE per (species, seed, height, fullness) and shared by the levels: a lighter level keeps the same branches with
 *   fewer, bigger cards and fewer bark sides, and drops the thinnest twigs. The weeping willow (model/treeweep.js) and the palms
 *   (model/palm/) keep their own growers.
 */
(function (root) {
  'use strict';
  const V = 19;                                                            // (bump: every cached tree shape grows again)
  const Q = (k, d) => { const v = root.Quality ? root.Quality.get(k) : undefined; return v == null ? d : v; };
  // app species → [grower preset, the sprig photo (textures/trees/<type>_color.png)]
  //   + the leaf cards of a full summer tree (the season, density, level and device scale it) and a card's edge × the height (a sprig, as the
  //   photographed sprigs are drawn by the other growers: many small cards read as a crown, a few big ones as pads). The leaf AREA per crown
  //   footprint is held near the other growers' — the live view darkens a card by the leaf area above it (canopy AO), so a denser crown reads black
  const MAP = { maple: ['maple', 'oak', 7500, 0.045], oak: ['oak', 'oak', 8000, 0.047], ash: ['ash', 'ash', 6500, 0.045], birch: ['birch', 'ash', 4800, 0.038], beech: ['beech', 'oak', 8000, 0.042],
    poplar: ['poplar', 'ash', 6000, 0.036], pine: ['pine', 'pine', 4500, 0.032], scotspine: ['scotspine', 'pine', 4500, 0.03], spruce: ['spruce', 'pine', 5500, 0.028],
    fir: ['fir', 'pine', 4200, 0.026], larch: ['larch', 'pine', 4200, 0.028], shrub: ['shrub', 'oak', 1600, 0.07] };
  //   (birch / poplar / shrub: the green ash / oak sprigs — the aspen photo is an AUTUMN sprig, yellow all summer; the season's tint yellows them in autumn)
  const on = () => Q('trees.engine', 'ez') === 'annual' && !!root.PlantGrow;
  // the needle trees grow here too (cones that droop, a Scots pine's high crown — tracer + live checks 2026-12-06);
  // Quality 'trees.annualConifers' false hands them back to the photo-sprig grower
  const CONIFER = { pine: 1, scotspine: 1, spruce: 1, fir: 1, larch: 1 };
  const covers = (sp) => on() && !!MAP[sp] && (!CONIFER[sp] || Q('trees.annualConifers', true) !== false);
  // per level: bark sides by radius (thick … thin), the thinnest twig drawn (× the twig radius), the card size × (the cards' count is ctx.dens)
  const LV = [{ sides: [10, 6, 4, 3], drop: 1.6, smooth: 2 }, { sides: [6, 4, 3, 3], drop: 3.5, smooth: 2 }, { sides: [5, 4, 3, 3], drop: 7, smooth: 1 }];   // (the finest twigs hide under the leaf cards)
  const norm = (x, y, z) => { const L = Math.hypot(x, y, z) || 1; return { x: x / L, y: y / L, z: z / L }; };
  const crs = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const perp = (d) => { const c = Math.abs(d.z) < 0.9 ? crs(d, { x: 0, y: 0, z: 1 }) : crs(d, { x: 1, y: 0, z: 0 }); return norm(c.x, c.y, c.z); };

  // grown skeletons, shared by the three levels of one tree (a few dozen: a wood of one species reuses its seeds)
  const SK = new Map();
  function skeleton(preset, seed, H, full) {
    const k = preset + '|' + seed + '|' + H.toFixed(2) + '|' + full;
    let T = SK.get(k);
    if (!T) { T = root.PlantGrow.grow({ species: preset, seed, H }); SK.set(k, T); if (SK.size > 48) SK.delete(SK.keys().next().value); }
    return T;
  }

  // axes: each followed through its thickest child; a side branch starts at its parent's node (the tube meets the limb it grows from)
  function chains(T, minR) {
    const N = T.nodes, out = [];
    const thick = (n) => { let b = -1, r = -1; for (const c of [n.main, ...n.lat]) if (c >= 0 && N[c].r > r) { r = N[c].r; b = c; } return b; };
    const start = (i, from) => {
      if (N[i].r < minR) return;
      const pts = from >= 0 ? [from] : []; let k = i;
      while (k >= 0) { pts.push(k); const n = N[k], t = thick(n); for (const c of [n.main, ...n.lat]) if (c >= 0 && c !== t) start(c, k); k = t; }
      if (pts.length > 1) out.push(pts);
    };
    for (let i = 0; i < N.length; i++) if (N[i].parent < 0) start(i, -1);
    return out;
  }

  // the bark: one tube per axis, its line smoothed (a metamer's kink reads as wood, not as a polyline), parallel-transported rings, the root flare
  //   L { sides [by radius, thick … thin], drop (× the twig radius: thinner axes left out), smooth, rs? (the radii that pick sides, m — default by H),
  //       minR? (m, instead of drop), info? { tile m } → out.info { r, born, uv } per vertex + a seam column per ring (the high-res tree: model/treehires.js) }
  function bark(T, L) {
    const N = T.nodes, P = T.p, H = T.H, tw = P.twig * H, verts = [], faces = [], FL = [0, 0.12, 0.3, 0.55];
    const RS = L.rs || [0.02 * H, 0.006 * H, 0.002 * H], info = L.info ? { r: [], born: [], uv: [], node: [] } : null, tile = info ? L.info.tile || 0.5 : 0;
    for (const c of chains(T, L.minR != null ? L.minR : tw * L.drop)) {
      let pts = c.map((i) => ({ x: N[i].x, y: N[i].y, z: N[i].z, r: N[i].r, b: N[i].born }));
      if (pts.length > 2 && N[c[0]].parent >= 0) pts[0].r = Math.min(pts[0].r, pts[1].r);   // (a side branch starts as thick as itself, inside its parent)
      for (let s = 0; s < L.smooth; s++) { const q = pts.map((p) => Object.assign({}, p)); for (let j = 1; j < pts.length - 1; j++) for (const a of ['x', 'y', 'z']) q[j][a] = pts[j][a] * 0.5 + (pts[j - 1][a] + pts[j + 1][a]) * 0.25; pts = q; }
      const root0 = N[c[0]].parent < 0;
      if (root0) { const a = pts[0], b = pts[1]; pts = FL.map((f) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f - (f ? 0 : 0.02 * H * 0.05), r: a.r, b: a.b })).concat(pts.slice(1)); }
      const r0 = pts[Math.min(1, pts.length - 1)].r, si = RS.findIndex((t) => r0 >= t), s = L.sides[si < 0 ? RS.length : si];
      const cols = info ? s + 1 : s, ur = info ? Math.max(1, Math.round(2 * Math.PI * r0 / tile)) : 0;
      const base = verts.length, ph = (P.seed % 7) * 0.9; let u = null, len = 0;
      for (let k = 0; k < pts.length; k++) {
        const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], t = norm(b.x - a.x, b.y - a.y, b.z - a.z);
        u = u ? norm(u.x - t.x * dot(u, t), u.y - t.y * dot(u, t), u.z - t.z * dot(u, t)) : perp(t);
        const w = crs(t, u), q = pts[k], last = k === pts.length - 1 && !root0;
        if (k) len += Math.hypot(q.x - pts[k - 1].x, q.y - pts[k - 1].y, q.z - pts[k - 1].z);
        for (let j = 0; j < cols; j++) {
          const th = j / s * 2 * Math.PI; let r = last ? q.r * 0.35 : q.r;            // (a tip closes to a point)
          if (root0) { const f = Math.exp(-Math.max(0, q.z) / (0.025 * H)); r *= 1 + P.flare * f * (1 + 0.45 * Math.cos(P.lobes * th + ph)); }
          verts.push({ x: (q.x + (u.x * Math.cos(th) + w.x * Math.sin(th)) * r) * 1000, y: (q.y + (u.y * Math.cos(th) + w.y * Math.sin(th)) * r) * 1000, z: (q.z + (u.z * Math.cos(th) + w.z * Math.sin(th)) * r) * 1000 });
          if (info) { info.r.push(r); info.born.push(q.b); info.uv.push(j / s * ur, len / tile); info.node.push(root0 ? c[Math.max(0, k - FL.length + 1)] : c[k]); }   // (node: the ring's node — a root chain's flare rings are its foot's)
        }
        if (k) for (let j = 0; j < s; j++) { const a0 = base + (k - 1) * cols + j, a1 = base + (k - 1) * cols + (info ? j + 1 : (j + 1) % s), b0 = a0 + cols, b1 = a1 + cols; faces.push([a0, a1, b1], [a0, b1, b0]); }
      }
    }
    return info ? { verts, faces, info } : { verts, faces };
  }

  // the leaves: sprig quads at the grower's leaf spots (lit shoot ends, young wood; a conifer's sprays lie along its shoots)
  function leaves(T, ctx, size, out, N0, E) {
    const P = T.p, H = T.H, RL = ctx.RL, cl = P.seg * H;
    const S = size * E * H;
    let sum = 0; for (const sp of T.spots) sum += sp.k;
    // a conifer's whorl spacing (the leader's yearly step): its sprays hang through that height, so the tiers join instead of stacking as discs
    const wz = T.nodes.filter((q) => q.order === 0 && q.lat && q.lat.length).map((q) => q.z).sort((a, b) => a - b), gaps = [];
    for (let i = 1; i < wz.length; i++) if (wz[i] - wz[i - 1] > 0.05) gaps.push(wz[i] - wz[i - 1]);
    gaps.sort((a, b) => a - b); const wg = gaps.length ? Math.min(1.2, gaps[gaps.length >> 1]) : 0.4;
    const cnt = Math.max(0, ctx.dens) * N0 / Math.max(1, sum);                  // (the budget shared by the spots, by their light)
    for (const sp of T.spots) {
      const n = sp.n; let k = sp.k * cnt * (sp.frame ? 1 : 0.75);   // (broadleaf: fewer, larger sprigs — light comes through the crown as in the photo-sprig trees) k = Math.floor(k) + (RL() < k - Math.floor(k) ? 1 : 0);
      for (let i = 0; i < k; i++) {
        let bl, br, tr, tl;
        const s = S * (0.75 + 0.5 * RL()) * (sp.frame ? 1 : 1.12);
        if (sp.frame) {                                                       // a needle sprig: lining the last metres of its limb, tilted every way
          // (flat sprays lying level vanish edge-on from the side: a sprig photo needs to face the eye a little from anywhere)
          const d = n.d, bk = Math.pow(RL(), 0.7) * cl * 6, g = norm(RL() - 0.5, RL() - 0.5, (RL() - 0.5) * 0.6), rad = cl * 1.7 * Math.cbrt(RL());   // (a long sleeve down the limb: the whorls' tufts join into one cone, not stacked pads)
          const st = { x: n.x - d.x * bk + g.x * rad, y: n.y - d.y * bk + g.y * rad, z: n.z - d.z * bk + g.z * rad - Math.pow(RL(), 1.5) * wg * 0.8 };   // (hanging branchlets fill down towards the next whorl)
          const a = norm(d.x * 0.7 + (RL() - 0.5) * 0.9, d.y * 0.7 + (RL() - 0.5) * 0.9, d.z * 0.4 - 0.45 + (RL() - 0.5) * 0.8);   // (sprigs hang a little)
          const w = (() => { const c = crs(a, norm(RL() - 0.5, RL() - 0.5, RL() - 0.5)); return norm(c.x, c.y, c.z); })();
          bl = { x: st.x - w.x * s * 0.5, y: st.y - w.y * s * 0.5, z: st.z - w.z * s * 0.5 }; br = { x: st.x + w.x * s * 0.5, y: st.y + w.y * s * 0.5, z: st.z + w.z * s * 0.5 };
          tr = { x: br.x + a.x * s, y: br.y + a.y * s, z: br.z + a.z * s }; tl = { x: bl.x + a.x * s, y: bl.y + a.y * s, z: bl.z + a.z * s };
        } else {
          // the stem on the shoot (a little back along it), the sprig reaching out: the shoot's way, outward, a little up, a random turn
          // (one metamer of the grower stands for a whole branchlet: its sprigs fill a twig cloud round the shoot, a little outward and back
          //  along it — neighbouring clouds merge into one canopy instead of pads)
          const d = n.d, rr = Math.hypot(n.x, n.y) || 1, ox = n.x / rr, oy = n.y / rr, back = RL() * cl * 1.5;
          const g = norm(RL() - 0.5, RL() - 0.5, (RL() - 0.5) * 0.8), rad = cl * 3.2 * Math.cbrt(RL());
          const st = { x: n.x - d.x * back + g.x * rad + ox * cl * 0.9, y: n.y - d.y * back + g.y * rad + oy * cl * 0.9, z: n.z - d.z * back + g.z * rad };
          const a = norm(d.x * 0.7 + n.x / rr * 0.45 + (RL() - 0.5) * 1.1, d.y * 0.7 + n.y / rr * 0.45 + (RL() - 0.5) * 1.1, d.z * 0.7 + 0.25 + (RL() - 0.5) * 0.9);
          const w = norm(...(() => { const c = crs(a, norm(RL() - 0.5, RL() - 0.5, RL() * 0.5 + 0.6)); return [c.x, c.y, c.z]; })());
          bl = { x: st.x - w.x * s * 0.5, y: st.y - w.y * s * 0.5, z: st.z - w.z * s * 0.5 }; br = { x: st.x + w.x * s * 0.5, y: st.y + w.y * s * 0.5, z: st.z + w.z * s * 0.5 };
          tr = { x: br.x + a.x * s, y: br.y + a.y * s, z: br.z + a.z * s }; tl = { x: bl.x + a.x * s, y: bl.y + a.y * s, z: bl.z + a.z * s };
        }
        const q = [tl, bl, br, tr].map((p) => ({ x: p.x * 1000, y: p.y * 1000, z: p.z * 1000 }));
        (RL() < ctx.autumnMix ? out.leafA : out.leafB).push({ verts: q, faces: [[0, 1, 2, 3], [3, 2, 1, 0]] });
        out.tips.push({ x: (q[0].x + q[2].x) / 2, y: (q[0].y + q[2].y) / 2, z: (q[0].z + q[2].z) / 2 });
      }
    }
  }

  // A needle tree's limbs slope down under their load and their branchlets hang (the tiers overlap like shingles — flat limbs read as stacked
  // discs). The grower's sag bends a limb while it grows, which shades and narrows the crown; this bends the GROWN plant instead: every
  // point (bark and needles alike, so nothing parts) drops by s × its distance from the stem, a little more further out; never below half
  // its height (the lowest limbs stay off the ground).
  const DROOP = { spruce: 0.42, fir: 0.22, larch: 0.32, pine: 0.18 };
  function droop(out, s, H) {
    const c = new Map();
    const f = (p) => { if (c.has(p)) return; const r = Math.hypot(p.x, p.y) / 1000, z = p.z - 1000 * s * (r + 0.04 * r * r); p.z = Math.max(p.z * 0.5, z); c.set(p, 1); };
    for (const v of out.bark.verts) f(v);
    for (const L of [out.leafA, out.leafB]) for (const q of L) for (const v of q.verts) f(v);
    for (const t of out.tips) f(t);
  }

  // ctx (from TREES.grow): { speciesId, S, seed, dens (leaves × season × density × level × quality), LP (the level: its card size), autumnMix, RL (the leaves' stream), H (mm), full }
  function grow(e, lod, ctx) {
    if (!covers(ctx.speciesId)) return null;
    const M = MAP[ctx.speciesId], H = Math.max(0.5, (ctx.H || ctx.S.H || 12000) / 1000), full = +(ctx.full || 1).toFixed(2);
    const T = skeleton(M[0], ctx.seed, H, full), L0 = LV[lod || 0] || LV[2], L = ctx.dens > 0 ? L0 : Object.assign({}, L0, { drop: L0.drop * 0.4 });   // (a bare winter tree shows its fine twigs)
    const out = { bark: bark(T, L), leafA: [], leafB: [], tips: [], ezLeaf: M[1] };
    leaves(T, ctx, ctx.LP.size, out, M[2], M[3]);
    if (!out.tips.length) for (let i = 0; i < out.bark.verts.length; i += 23) out.tips.push(out.bark.verts[i]);   // (a bare tree: its crown from the twigs)
    if (DROOP[ctx.speciesId]) droop(out, DROOP[ctx.speciesId], H);
    return out;
  }
  // Quality 'trees.engine' changed: every tree grows again
  if (root.Quality && root.Quality.on) root.Quality.on((p) => { if (p && ('trees.engine' in p || 'trees.annualConifers' in p) && root.TREES && root.TREES.reset) root.TREES.reset(); });
  root.TreeAnnual = { grow, on, covers, MAP, CONIFER, V, skeleton, chains, bark, droop, DROOP, clear: () => SK.clear() };   // (clear: the grown skeletons, after a preset changed)
  if (typeof module !== 'undefined' && module.exports) module.exports = root.TreeAnnual;
})(typeof window !== 'undefined' ? window : globalThis);
