/* ─── model/carve.js — subtract polylines from a surface: a polygon minus holes → simple pieces. window.CARVE
 *
 *   "Subtract" for slabs and lawns: the house, a pool or a terrace is cut out of the grass so the grass SURROUNDS it.
 *   An element keeps `holes: [[{x,y}…], …]` (mm, closed outlines); every renderer still gets hole-free prisms, so nothing downstream
 *   (meshes, bakes, path tracer, IFC, sections) needs to know: pieces(outer, holes) cuts the region into trapezoids by vertical
 *   strips (breakpoints at every vertex and every crossing of two outlines; a trapezoid is kept when its centre is in the outer
 *   outline and in no hole). A hole that pokes out of the outer outline just cuts what it overlaps.
 *   pieces(outer, holes, { merge }) · contains(outer, holes, x, y) · area(outer, holes) · outlineOf(el) (a polygon to subtract:
 *   slab / lawn / zone / roof / scatter / a drawn polygon or box) · clean(holes) · bbox(P)
 * ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────── */
(function (root) {
  'use strict';
  const EPS = 1e-6;
  const pt = (p) => ({ x: +p.x, y: +p.y });
  const areaOf = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a.x * b.y - b.x * a.y; } return s / 2; };
  const bbox = (P) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); } return { x0, y0, x1, y1 }; };
  const inPoly = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  const hit = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;

  // closed outlines with ≥ 3 distinct points; the shape the element stores
  function clean(holes) {
    const out = [];
    for (const h of holes || []) {
      if (!Array.isArray(h)) continue;
      const P = [];
      for (const q of h) { if (!q || !isFinite(+q.x) || !isFinite(+q.y)) continue; const p = pt(q); const l = P[P.length - 1]; if (!l || Math.hypot(l.x - p.x, l.y - p.y) > 1e-3) P.push(p); }
      if (P.length > 1 && Math.hypot(P[0].x - P[P.length - 1].x, P[0].y - P[P.length - 1].y) < 1e-3) P.pop();
      if (P.length >= 3 && Math.abs(areaOf(P)) > 1) out.push(P);
    }
    return out;
  }
  const contains = (outer, holes, x, y) => {
    if (!inPoly(outer, x, y)) return false;
    for (const h of holes || []) if (inPoly(h, x, y)) return false;
    return true;
  };

  function pieces(outerIn, holesIn) {
    const outer = outerIn.map(pt), holes = clean(holesIn);
    const ob = bbox(outer), hs = holes.filter((h) => hit(bbox(h), ob));
    if (!hs.length) return [outer];                              // nothing to cut: the outline as it is
    const rings = [outer].concat(hs), edges = [];
    for (const R of rings) for (let i = 0; i < R.length; i++) { const a = R[i], b = R[(i + 1) % R.length]; if (Math.abs(a.x - b.x) > EPS) edges.push(a.x < b.x ? { a, b } : { a: b, b: a }); }
    const xs = [];
    for (const R of rings) for (const p of R) xs.push(p.x);
    if (edges.length <= 400) {                                   // where two outlines cross, a strip must break (the order of the edges changes)
      for (let i = 0; i < edges.length; i++) for (let j = i + 1; j < edges.length; j++) {
        const p = edges[i].a, r = { x: edges[i].b.x - p.x, y: edges[i].b.y - p.y }, q = edges[j].a, s = { x: edges[j].b.x - q.x, y: edges[j].b.y - q.y };
        const d = r.x * s.y - r.y * s.x; if (Math.abs(d) < EPS) continue;
        const t = ((q.x - p.x) * s.y - (q.y - p.y) * s.x) / d, u = ((q.x - p.x) * r.y - (q.y - p.y) * r.x) / d;
        if (t > EPS && t < 1 - EPS && u > EPS && u < 1 - EPS) xs.push(p.x + t * r.x);
      }
    }
    xs.sort((a, b) => a - b);
    const X = []; for (const x of xs) if (!X.length || x - X[X.length - 1] > 1e-3) X.push(x);
    const yAt = (e, x) => e.a.y + (e.b.y - e.a.y) * (x - e.a.x) / (e.b.x - e.a.x);
    const out = [];
    for (let k = 0; k + 1 < X.length; k++) {
      const xa = X[k], xb = X[k + 1], xm = (xa + xb) / 2;
      const act = edges.filter((e) => e.a.x <= xa + 1e-3 && e.b.x >= xb - 1e-3).map((e) => ({ ym: yAt(e, xm), ya: yAt(e, xa), yb: yAt(e, xb) })).sort((p, q) => p.ym - q.ym);
      for (let i = 0; i + 1 < act.length; i++) {
        const lo = act[i], hi = act[i + 1];
        if (hi.ym - lo.ym < 1e-3) continue;
        if (!contains(outer, hs, xm, (lo.ym + hi.ym) / 2)) continue;
        const P = [{ x: xa, y: lo.ya }, { x: xb, y: lo.yb }];
        if (hi.yb - lo.yb > 1e-3) P.push({ x: xb, y: hi.yb });
        if (hi.ya - lo.ya > 1e-3) P.push({ x: xa, y: hi.ya });
        if (P.length >= 3 && Math.abs(areaOf(P)) > 1) out.push(P);
      }
    }
    return out;
  }
  const area = (outer, holes) => { let a = Math.abs(areaOf(outer)); for (const h of clean(holes)) a -= Math.min(Math.abs(areaOf(h)), a); return a; };

  // the outline an element offers to be subtracted (mm points) — or null
  // a stair's footprint: its run a → b, `wide` across, `margin` mm more on every side
  function stairRect(e, margin) {
    const a = e.pts[0], b = e.pts[1], L = Math.hypot(b.x - a.x, b.y - a.y); if (!(L > 1)) return null;
    const ex = (b.x - a.x) / L, ey = (b.y - a.y) / L, w = (+e.wide || 1200) / 2 + (margin || 0), m0 = margin || 0;
    const s = { x: a.x - ex * m0, y: a.y - ey * m0 }, t = { x: b.x + ex * m0, y: b.y + ey * m0 };
    return [{ x: s.x - ey * w, y: s.y + ex * w }, { x: t.x - ey * w, y: t.y + ex * w }, { x: t.x + ey * w, y: t.y - ex * w }, { x: s.x + ey * w, y: s.y - ex * w }];
  }
  function outlineOf(e, margin) {
    if (!e) return null;
    let P = null;
    if (e.type === 'stair' && Array.isArray(e.pts) && e.pts.length >= 2) P = stairRect(e, margin);
    if (['slab', 'lawn', 'zone', 'roof', 'scatter', 'water'].includes(e.type) && Array.isArray(e.pts || e.poly)) P = e.pts || e.poly;
    else if (['dfill', 'dbox', 'morph', 'polygon'].includes(e.type) && Array.isArray(e.pts)) P = e.pts;
    else if (e.type === 'dline' && Array.isArray(e.pts) && e.pts.length >= 3) P = e.pts;     // a drawn polyline, closed or not
    else if (e.type === 'box' && e.x != null && e.w != null) P = [{ x: e.x, y: e.y }, { x: e.x + e.w, y: e.y }, { x: e.x + e.w, y: e.y + (e.d != null ? e.d : e.h) }, { x: e.x, y: e.y + (e.d != null ? e.d : e.h) }];
    const C = P && clean([P]);
    return C && C.length ? C[0] : null;
  }

  // the surfaces that can have holes (slab, mesh, zone, fill): slab, lawn (the grass), scatter (the plants keep out of them), zone (a room's void)
  const HOLE_TYPES = ['slab', 'lawn', 'scatter', 'zone'];
  // water (model/water.js) cuts itself out of the slabs, lawns and plantings of its story: a pool in a terrace, a pond in the grass, no tree in the water
  function autoHolesOf(model, e) {
    if (!model || !e || !HOLE_TYPES.includes(e.type) || e.type === 'zone' || !Array.isArray(e.pts)) return [];
    const eb = bbox(e.pts), out = [];
    for (const w of model.elements || []) {
      if (w.type !== 'water' || w.carve === false || w.storyId !== e.storyId || !Array.isArray(w.pts)) continue;
      const R = clean([w.pts])[0]; if (R && hit(bbox(R), eb)) out.push(R);
    }
    // the building in a terrain (buildingHoles above)
    if (e.type === 'lawn') for (const R of buildingHoles(model, e)) { const C = clean([R])[0]; if (C && hit(bbox(C), eb)) out.push(C); }
    // A5: placements whose type carries CUTTERS (a downlight's housing) open the slabs they pass through (model/assembly.js)
    // SHAFTS (model/shaft.js): a shaft opens the slabs of the stories above its own, up to its top
    if (e.type === 'slab' && root.SHAFT) for (const R of root.SHAFT.holesFor(model, e)) { const C = clean([R])[0]; if (C && hit(bbox(C), eb)) out.push(C); }
    if (e.type === 'slab' && root.ASSEMBLY && root.ASSEMBLY.cutterHoles) for (const R of root.ASSEMBLY.cutterHoles(model, e)) { const C = clean([R])[0]; if (C && hit(bbox(C), eb)) out.push(C); }
    return out;
  }
  // ── a TERRAIN CUT BY THE BUILDING (owner 2026-10-29): what goes into the ground opens it — a column or a wall below grade: the
  // ground meets its sides; a slab or stair sunk up to 1.5 m (a terrace at −50 cm): the ground opens down to it; a footing buried
  // whole stays buried. Its footprint becomes a hole of the terrain: the turf is cut there with crisp sides (its strata on them:
  // model/strata.js), no grass, no ground, no details inside. e.cutBy 'off' = none. The building's solids only (never the terrain's).
  const CUTTERS = new Set(['wall', 'slab', 'column', 'beam', 'stair']), SUNK = new Set(['slab', 'stair']), EXPOSE = 1500;
  const BUILT = new WeakMap();
  function builtSolids(model) {
    const els = (model.elements || []).filter((x) => CUTTERS.has(x.type)), sig = JSON.stringify([els, model.stories]);
    const c = BUILT.get(model); if (c && c.sig === sig) return c.sols;
    let sols = [];
    if (els.length && root.MODEL && root.MODEL.solids) try { sols = root.MODEL.solids(Object.assign({}, model, { elements: els })).filter((s) => CUTTERS.has(s.type) && Array.isArray(s.poly) && s.poly.length >= 3); } catch (err) { sols = []; }
    BUILT.set(model, { sig, sols }); return sols;
  }
  function buildingHoles(model, e) {
    if (!model || e.cutBy === 'off') return [];
    const st = (model.stories || []).find((s) => s.id === e.storyId), top = ((st && st.elevation) || 0) + (+e.z || 0), eb = bbox(e.pts), out = [];
    const GF = root.GrassField;
    for (const s of builtSolids(model)) {
      const b = bbox(s.poly); if (!hit(b, eb)) continue;
      const g = top + (GF && GF.heightOf ? GF.heightOf(e, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2) : 0);      // the ground there (its relief)
      if (s.z0 >= g - 10) continue;                                                      // on the ground or above it
      if (s.z1 >= g - 10 || (SUNK.has(s.type) && g - s.z1 <= EXPOSE)) out.push(s.poly);
    }
    return out;
  }
  const holesOf = (model, e) => clean(e && e.holes).concat(autoHolesOf(model, e));

  // ── the commands (Ctrl+F › Subtract…): on the selected PLAN elements — proxies, sheet px, y down ──────────────────────────────────
  const LIKE = ['slab', 'lawn', 'zone', 'roof', 'scatter', 'dfill', 'dbox', 'dline', 'morph'];
  const turned = (e) => (e.rotation && root.EL ? e.pts.map((q) => root.EL.rotPt(q, root.EL.center(e), e.rotation * Math.PI / 180)) : e.pts);
  const toast = (m) => { if (root.App && root.App.toast) root.App.toast(m); };
  // select the lawn / slab FIRST, then what to cut out of it (a slab, zone, roof, a drawn polygon or box): the grass surrounds the house
  function subtractSelection() {
    const S = root.Store, A = root.App; if (!S || !A) return false;
    const sel = S.selectedElements(), target = sel.find((e) => HOLE_TYPES.includes(e.type) && e.model);
    const others = sel.filter((e) => e !== target && LIKE.includes(e.type) && Array.isArray(e.pts) && e.pts.length >= 3);
    if (!target || !others.length) { toast('Select the lawn, slab, planting or zone first, then the outline(s) to cut out of it (a slab, zone, roof, drawn polygon or box), and run Subtract again.'); return false; }
    S.snapshot();
    target.holes = (target.holes || []).concat(others.map((o) => turned(o).map((q) => ({ x: q.x, y: q.y }))));
    A.afterChange();
    toast('Cut ' + others.length + (others.length === 1 ? ' outline' : ' outlines') + ' out of the ' + target.type + '.');
    return true;
  }
  function clearSelection() {
    const S = root.Store, A = root.App; if (!S || !A) return false;
    const hit = S.selectedElements().filter((e) => HOLE_TYPES.includes(e.type) && e.holes && e.holes.length);
    if (!hit.length) { toast('Select a terrain, slab, planting or zone that has cut-outs.'); return false; }
    S.snapshot(); for (const e of hit) e.holes = []; A.afterChange(); toast('Cut-outs removed.');
    return true;
  }

  // a plan type's handles / move / scale including the holes (the type's own outline code is called first)
  function withHoles(PLAN) {
    const o = Object.assign({}, PLAN), each = (el, f) => { for (const h of el.holes || []) for (const q of h) f(q); };
    o.handles = (el) => PLAN.handles(el).concat(...(el.holes || []).map((h, k) => h.map((p, i) => ({ id: 'h' + k + '_' + i, x: p.x, y: p.y, type: 'hole', hole: k, index: i }))));
    o.applyHandle = (el, h, p) => { if (h.type === 'hole') { if (el.holes && el.holes[h.hole]) el.holes[h.hole][h.index] = { x: p.x, y: p.y }; } else PLAN.applyHandle(el, h, p); };
    o.move = (el, dx, dy) => { PLAN.move(el, dx, dy); each(el, (q) => { q.x += dx; q.y += dy; }); };
    o.scale = (el, sx, sy, ox, oy) => { PLAN.scale(el, sx, sy, ox, oy); each(el, (q) => { q.x = ox + (q.x - ox) * sx; q.y = oy + (q.y - oy) * sy; }); };
    return o;
  }

  root.CARVE = { buildingHoles, pieces, contains, area, outlineOf, clean, bbox, inPoly, holesOf, autoHolesOf, withHoles, HOLE_TYPES, subtractSelection, clearSelection };
})(typeof window !== 'undefined' ? window : globalThis);
