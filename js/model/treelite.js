/* ─── model/treelite.js — the LIGHT tree: a high-resolution tree (model/treehires.js) carried with fewer, larger leaves and without its hair-thin twigs — the same tree for a small device, memory and triangles both. window.TreeLite
 *
 * Why (owner 2026-12-11, a phone in the tree lab: "a thousand trees and low draw calls, but the phone struggles with the high-res geometry"):
 * a crown is thousands of separate leaves — it cannot be simplified like a surface, but it can be SAMPLED: keep a share k of the leaves, each
 * grown by 1 / √k about its own base (the leaf area — the crown's cover — stays), and drop the twigs too thin to see. No cards, no atlas: the
 * same opaque geometry, the same materials, wind, seasons and impostor bake. Nothing here knows a distance (screen-space LOD only): the
 * budget is the DEVICE's, chosen once.
 *
 *   TreeLite.lite(b, { keep: 0 … 1, twig: m })  → a build of the same shape (TreeHires3D.group / TreeLevels.season / the impostor bake take it),
 *       its buffers COMPACTED (a kept leaf's vertices only). keep 1 and twig 0 return b itself. A tree in bloom or already thinned
 *       (build { leaves }) keeps its leaves as they are; only the wood is lightened.
 *   TreeLite.build(o, tris)   → TreeHires.build(o) brought to about `tris` triangles: a needle tree by the builder's own budget (o.cap: fewer
 *       fascicles, each standing for more), a broadleaf / palm by lite().
 *   TreeLite.plan(b, tris)    → { keep, twig, tris, MB } — the cost model: what lite() would make, without making it.
 *   TreeLite.TIERS            → triangles a near tree may have, per device tier (first values, to be measured on the devices).
 */
(function (root) {
  'use strict';
  const TH = () => root.TreeHires || require('./treehires.js');
  const TIERS = { phone: 250e3, tablet: 500e3, laptop: 900e3, workstation: 0 };   // (0 = the tree as built)
  const TWIG = 0.004;                                                              // twigs thinner than this (radius, m) go with a light tree

  const sub = (A, per, list, T) => { const out = new (T || A.constructor)(list.length * per); for (let j = 0; j < list.length; j++) out.set(A.subarray(list[j] * per, list[j] * per + per), j * per); return out; };

  // the wood without its triangles thinner than `twig`: vertices compacted, the young / old split of the index kept
  function wood(b, twig) {
    const B = b.bark, r = B.r, I = B.idx; if (!(twig > 0) || !r || !I.length) return null;
    const nV = B.pos.length / 3, map = new Int32Array(nV).fill(-1), keepT = []; let young = 0;
    for (let t = 0; t < I.length; t += 3) if (Math.max(r[I[t]], r[I[t + 1]], r[I[t + 2]]) >= twig) { keepT.push(t); if (t < B.young[1]) young += 3; }
    if (keepT.length * 3 === I.length) return null;
    const vs = []; const idx = new Uint32Array(keepT.length * 3);
    keepT.forEach((t, j) => { for (let c = 0; c < 3; c++) { const v = I[t + c]; if (map[v] < 0) { map[v] = vs.length; vs.push(v); } idx[j * 3 + c] = map[v]; } });
    const bark = Object.assign({}, B, { pos: sub(B.pos, 3, vs), idx, young: [0, young] });
    for (const k of ['uv', 'col', 'age', 'r']) if (B[k]) bark[k] = sub(B[k], B[k].length / nV, vs);
    return { bark, wind: b.wind && b.wind.bark ? sub(b.wind.bark, b.wind.bark.length / nV, vs) : null, cut: (I.length - idx.length) / 3 };
  }

  // which leaves stay: each by its own number (the same tree at 0.3 holds the leaves it holds at 0.2, and more)
  const stays = (i, k) => (Math.imul(i + 1, 0x9E3779B1) >>> 0) / 4294967296 < k;

  function leaves(b, k) {
    const L = b.leaf, n = L.turn ? L.turn.length : 0, nv = L.nv, nt = L.nt;
    if (!(k < 1) || !n || L.bloom || L.all || b.leafKeep || !L.base || L.idx.length !== n * nt * 3 || L.pos.length < n * nv * 3) return null;
    for (let i = 0, q = 0; i < n; i += Math.max(1, Math.floor(n / 64))) for (q = i * nt * 3; q < (i + 1) * nt * 3; q++) if (L.idx[q] < i * nv || L.idx[q] >= (i + 1) * nv) return null;   // (a leaf must own its vertices)
    const list = []; for (let i = 0; i < n; i++) if (stays(i, k)) list.push(i);
    if (!list.length) list.push(0);
    const s = Math.sqrt(n / list.length), m = list.length, pos = new Float32Array(m * nv * 3), idx = new Uint32Array(m * nt * 3), tpl = L.idx.subarray(0, nt * 3), Bq = L.base;
    for (let j = 0; j < m; j++) { const i = list[j], bx = Bq[i * 3], by = Bq[i * 3 + 1], bz = Bq[i * 3 + 2];
      for (let v = 0; v < nv; v++) { const a = (i * nv + v) * 3, o = (j * nv + v) * 3; pos[o] = bx + (L.pos[a] - bx) * s; pos[o + 1] = by + (L.pos[a + 1] - by) * s; pos[o + 2] = bz + (L.pos[a + 2] - bz) * s; }
      for (let q = 0; q < nt * 3; q++) idx[j * nt * 3 + q] = L.idx[i * nt * 3 + q] - i * nv + j * nv; }
    void tpl;
    const leaf = Object.assign({}, L, { pos, idx });
    if (L.uv) leaf.uv = sub(L.uv, nv * 2, list); if (L.col) leaf.col = sub(L.col, L.col.length / n, list);
    for (const key of ['base', 'dir', 'tan', 'normal', 'light', 'size', 'node', 'turn', 'fall']) if (L[key] && L[key].length % n === 0) leaf[key] = sub(L[key], L[key].length / n, list);
    if (leaf.size) for (let j = 0; j < leaf.size.length; j++) leaf.size[j] *= s;
    const out = { leaf, list, s, wind: null, stalk: null, windStalk: null };
    const W = b.wind; if (W && W.leaf) out.wind = sub(W.leaf, W.leaf.length / n, list);
    const S = b.stalk, st = L.stalkTris;                                           // the petioles: a kept leaf keeps its own
    if (S && st && S.idx.length === n * st * 3 && (S.pos.length / 3) % n === 0) { const sv = S.pos.length / 3 / n, si = new Uint32Array(m * st * 3);
      for (let j = 0; j < m; j++) { const i = list[j]; for (let q = 0; q < st * 3; q++) si[j * st * 3 + q] = S.idx[i * st * 3 + q] - i * sv + j * sv; }
      out.stalk = Object.assign({}, S, { pos: sub(S.pos, sv * 3, list), idx: si }); if (W && W.stalk) out.windStalk = sub(W.stalk, W.stalk.length / n, list); }
    else if (S && S.idx.length) out.stalk = Object.assign({}, S, { pos: new Float32Array(0), idx: new Uint32Array(0) });   // (petioles that cannot be matched to leaves: none)
    return out;
  }

  function lite(b, o) {
    o = o || {}; const k = o.keep == null ? 1 : Math.max(0.01, Math.min(1, +o.keep)), twig = o.twig == null ? (k < 1 ? TWIG : 0) : +o.twig;
    const Lf = leaves(b, k), Wd = wood(b, twig); if (!Lf && !Wd) return b;
    const out = Object.assign({}, b), wind = b.wind ? Object.assign({}, b.wind) : null, tris = Object.assign({}, b.stats.tris), stats = Object.assign({}, b.stats, { tris });
    if (Wd) { out.bark = Wd.bark; if (wind && Wd.wind) wind.bark = Wd.wind; const y = Math.min(tris.twig || 0, Wd.cut); tris.twig = (tris.twig || 0) - y; tris.bark = (tris.bark || 0) - (Wd.cut - y); tris.total -= Wd.cut; }
    if (Lf) { out.leaf = Lf.leaf; if (wind && Lf.wind) wind.leaf = Lf.wind; const lt = Lf.leaf.idx.length / 3; tris.total -= (tris.leaf || 0) - lt; tris.leaf = lt; stats.leaves = Lf.list.length;
      if (Lf.stalk) { out.stalk = Lf.stalk; if (wind && Lf.windStalk) wind.stalk = Lf.windStalk; else if (wind && !Lf.stalk.idx.length) wind.stalk = null; const stt = Lf.stalk.idx.length / 3; tris.total -= (tris.stalk || 0) - stt; tris.stalk = stt; }
      if (wind && wind.leafWood && wind.leafWood.length === b.leaf.turn.length) wind.leafWood = sub(wind.leafWood, 1, Lf.list); }
    if (wind) out.wind = wind;
    stats.lite = { keep: Lf ? +(Lf.list.length / b.leaf.turn.length).toFixed(3) : 1, grow: Lf ? +Lf.s.toFixed(2) : 1, twig, from: b.stats.tris.total };
    out.stats = stats; return out;
  }

  // what a budget of `tris` asks of this tree: the twig cut first (it costs least to the eye), then the share of the leaves
  function plan(b, tris) {
    const T = b.stats.tris, full = T.total; if (!(tris > 0) || tris >= full) return { keep: 1, twig: 0, tris: full };
    const Wd = wood(b, TWIG), woodT = (T.bark || 0) + (T.twig || 0) - (Wd ? Wd.cut : 0), leafT = (T.leaf || 0) + (T.stalk || 0);
    const keep = leafT > 0 ? Math.max(0.03, Math.min(1, (tris - woodT - (T.needle || 0)) / leafT)) : 1;
    return { keep: +keep.toFixed(3), twig: TWIG, tris: Math.round(woodT + (T.needle || 0) + leafT * keep) };
  }

  function build(o, tris) {
    const H = TH(), sp = H.resolve(o.species || 'maple'), S = H.SPECIES[sp];
    if (!(tris > 0)) return H.build(o);
    if (S.kind === 'needle') return lite(H.build(Object.assign({}, o, { cap: Math.min(tris, typeof o.cap === 'number' ? o.cap : Infinity) })), { keep: 1, twig: TWIG });
    const b = H.build(o), p = plan(b, tris); return lite(b, p);
  }

  const api = { lite, build, plan, TIERS, TWIG };
  root.TreeLite = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : typeof self !== 'undefined' ? self : globalThis);
