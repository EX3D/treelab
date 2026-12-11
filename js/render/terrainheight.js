/* ─── render/terrainheight.js — the terrain's RELIEF: its displaced solid, its surface for the ground, its terrain lines (contours). window.TerrainHeight
 *
 *   (P2–P5: the heights are the terrain's POLYLINES' — model/terrainfield.js height; before, the painter's e.paint.h grid) — read
 *   through render/grassfield.js (heightOf: bilinear; the same grid the grass, the cards and the tracer's twin stand on).
 *     geometry(THREE, solid)  a terrain band solid (model/lawn.js: solid.terrain = { id, v }) as an INDEXED mesh — Z-UP MM like MatLib's
 *                             prisms: the piece cut on a world grid of CELLS in the mowing stripes' frame (cellMesh: no slivers), then
 *                             REFINED edge by edge (red-green: an edge that splits does so for both its triangles, so neighbours never
 *                             crack and the outline stays exact) — ADAPTIVELY: down to ~2 height cells only where the relief bends
 *                             (adaptive / roughOf), big triangles on flat ground and planar slopes; the top on the relief, normals from
 *                             the height's gradient, skirts along the outline (on the turf's own rim vertices: railOf) down to a flat
 *                             bottom (min − thickness; its plain triangulation). planOf: the edge length + cells under the device's
 *                             triangle BUDGET for the whole terrain (Quality 'terrain.maxTris', else 1.2 M × 'terrain.trisK') —
 *                             a bigger terrain gets uniformly longer edges, never by distance (2026-11-26: a 500 m meadow was 12.8 GB)
 *     surface(THREE, lw, lift) the same refined surface of the whole outline (minus its holes) in world metres, lift mm over it — the
 *                             painted ground (render/terrainground.js) lies on it
 *     contours(e, step)       terrain lines: marching squares on the grid, every `step` mm (0 = a round step for the relief's range);
 *                             [{ x1, y1, x2, y2, z, major }] mm (major: every 5th). Plan (model/lawn.js) and 3D (render/grass.js) draw them.
 */
(function (root) {
  'use strict';
  const MM = 0.001;
  // the triangle cap's share by device (2026-11-20, the beach cottage: its terrain was ~200 MB of mesh on a phone as on a workstation)
  const TRIS_K = () => Math.max(0.1, Math.min(1, +((root.Quality && root.Quality.get('terrain.trisK')) || 1)));
  const GF = () => root.GrassField;
  const elOf = (id) => { const m = root.Store && root.Store.state && root.Store.state.model; return m && (m.elements || []).find((e) => e.id === id); };
  const gridOf = (e) => (GF() && e && GF().reliefOf ? GF().reliefOf(e) : null);     // (with the earthworks: model/earthwork.js)
  // (P2, POLYLINES ONLY: a relief is the terrain's FIELD — g.hf / g.hin, render/grassfield.js reliefOf; a raster H only in old brush grids)
  const hasH = (g) => !!(g && (g.H || g.hf || g.hin));
  const hasRelief = (e) => hasH(gridOf(e));
  // the lawn's BUMPS (render/greenery.js bumpAt: the gentle undulation the blades, weeds and the tracer's twin stand on) — the turf
  // follows them too, or the grass floats up to `bumps` mm over a flat turf (owner 2026-10-30). null = none
  // (C5: never on a ROAD's deck — model/terrainfield.js onDeck: asphalt, kerbs and markings lie on a true plane, not on the turf's bumps)
  const bumpOf = (e) => {
    const B = e && +e.bumps > 0 && root.GREENERY && root.GREENERY.bumpAt ? ((lw) => (x, y) => root.GREENERY.bumpAt(lw, x, y))({ bumps: +e.bumps, seed: +e.seed || 1 }) : null; if (!B) return null;
    const g = gridOf(e), T = root.TERRAINFIELD; if (!g || !g.hin || !g.hin.corridors || !g.hin.corridors.length || !T) return B;
    const F = g.__F || (g.__F = T.build(g.hin)); return F.onDeck ? (x, y) => (F.onDeck(x, y) ? 0 : B(x, y)) : B;
  };
  // SUBDIVISION (the terrain's 'subdiv' 0…4, owner 2026-10-30): every edge limit ÷ 2 a step — a finer, smoother turf (and more triangles)
  const subOf = (e) => Math.pow(2, Math.max(0, Math.min(4, Math.round(+(e && e.subdiv) || 0))));
  // (mm: the bumps' finest wave is 2.6 m — edges of 0.65 m still give it 4 a wave. Was 0.4 m: on the beach cottage's 120 m terrain, ~790 k
  //  triangles a piece, two pieces, ~250 MB of mesh for 35 mm of undulation — the owner's tab ran out of memory, 2026-11-23)
  const BUMP_L = 650;

  // a polygon (+ holes) triangulated, then refined (red-green: conforming) — L a length (no edge longer) or an edge test
  // split(p, q) → true: the decision is the edge's alone, so both triangles on it agree and nothing cracks
  // cells (optional, no holes): start from cellMesh(poly, cells) instead of the plain triangulation
  // must (optional): an edge test that goes on past the cap — the shores' waterline (T7 P3), up to `extra` more triangles: the cap stops the
  // relief's refinement in its round, the waterline still gets its own (2026-11-27: the valley's hills took the whole budget first, and the
  // banks stayed toothed wherever the cap cut the rounds short)
  function refine(THREE, poly, holes, L, cap, cells, must, extra) {
    const P = poly.map((p) => ({ x: p.x, y: p.y })), H = (holes || []).filter((h) => h && h.length >= 3).map((h) => h.map((p) => ({ x: p.x, y: p.y })));
    let tris, pts;
    if (cells && !H.length) ({ pts, tris } = cellMesh(THREE, P, cells));
    else { tris = THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p.x, p.y)), H.map((h) => h.map((p) => new THREE.Vector2(p.x, p.y)))); pts = P.concat(...H); }
    const mid = new Map();
    const midOf = (a, b) => { const k = a < b ? a + ',' + b : b + ',' + a; let m = mid.get(k); if (m == null) { m = pts.length; pts.push({ x: (pts[a].x + pts[b].x) / 2, y: (pts[a].y + pts[b].y) / 2 }); mid.set(k, m); } return m; };
    const split = typeof L === 'function' ? L : null;
    // (a triangle none of whose edges split is SETTLED: an edge's verdict is its own — its ends never move, the neighbour across it gets the
    //  same — so it is not asked again until the test changes (past the cap: the `must` edges). Every triangle asked again every round, the
    //  waterline test ran ~10 M times, field heights each: a valley's road edit froze 30 s, 2026-12-06)
    const len = split ? (a, b) => (split(pts[a], pts[b]) ? 2 : 0) : (a, b) => Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y);
    if (split) L = 1;                                                    // (len says 2 to split, 0 to keep)
    const lenM = must ? (a, b) => (must(pts[a], pts[b]) ? 2 : 0) : null;
    let settled = [];
    let only = false;                                                    // (past the cap: the `must` edges alone)
    for (let round = 0; round < 22; round++) {
      let any = false; const next = [], f = only ? lenM : len, LL = only ? 1 : L;
      for (const [a, b, c] of tris) {
        const sab = f(a, b) > LL, sbc = f(b, c) > LL, sca = f(c, a) > LL, n = (sab ? 1 : 0) + (sbc ? 1 : 0) + (sca ? 1 : 0);
        if (!n) { settled.push([a, b, c]); continue; }
        any = true;
        if (n === 3) { const ab = midOf(a, b), bc = midOf(b, c), ca = midOf(c, a); next.push([a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]); continue; }
        // one or two long edges: split those (the same decision as the neighbour across each: no cracks)
        const E = [[a, b, c, sab], [b, c, a, sbc], [c, a, b, sca]];
        if (n === 1) { const [p, q, r] = E.find((x) => x[3]); const m = midOf(p, q); next.push([p, m, r], [m, q, r]); continue; }
        const [p, q, r] = E.find((x) => !x[3]), mqr = midOf(q, r), mrp = midOf(r, p);      // the short edge p-q stays
        next.push([p, q, mqr], [p, mqr, mrp], [mrp, mqr, r]);
      }
      tris = next; const total = tris.length + settled.length;
      const toOnly = () => { only = true; tris = settled.concat(tris); settled = []; };      // (the test changes: every triangle asked again)
      if (!only && round >= 13 && !lenM) break;
      if (!any) { if (only || !lenM || round >= 21) break; toOnly(); continue; }
      if (!only && total > cap) { if (!lenM) break; toOnly(); continue; }
      if (only && total > cap + (extra || 0)) break;
    }
    return { pts, tris: settled.length ? settled.concat(tris) : tris };
  }
  const stepOf = (g) => Math.max(400, g.cell * 2);

  // ── CELLS (2026-11-26, a 500 m meadow crashed the tab: 12.8 GB of turf) ────────────────────────────────────────────────
  // Refined from its plain triangulation, a long mowing band (1.1 m × 160 m: two slivers) split in THREE at every halving of its
  // length — 3^k triangles where 2^k do: a 160 m lawn was 146 bands, 15 M vertices, ~1 GB; 500 m ran out of memory in ClusterLOD.
  // Now a piece is first cut on a grid in the mowing stripes' frame (rows = the bands' width ÷ n, so the bands' edges are cell
  // edges), each cell a fan of two triangles, the corners welded: every edge ≤ the cell's diagonal, no slivers. The grid is the
  // same for every piece of a terrain (world-aligned), so the pieces' shared edges get the same vertices (no cracks).
  const clip = (P, f) => { const out = []; for (let i = 0, n = P.length; i < n; i++) { const a = P[i], b = P[(i + 1) % n], fa = f(a), fb = f(b); if (fa >= 0) out.push(a); if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); } } return out; };
  const areaOf = (P) => { let a = 0; for (let i = 0, n = P.length; i < n; i++) { const p = P[i], q = P[(i + 1) % n]; a += p.x * q.y - q.x * p.y; } return a / 2; };
  const convex = (Q) => { let sg = 0; for (let i = 0, n = Q.length; i < n; i++) { const a = Q[i], b = Q[(i + 1) % n], c = Q[(i + 2) % n], z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (Math.abs(z) < 1e-6) { if ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) < 0) return false; continue; } /* (a turn back on itself: the zero-width bridge a concave outline leaves in a cell — earcut, not a fan) */ const s = z > 0 ? 1 : -1; if (sg && s !== sg) return false; sg = s; } return true; };
  // cells = { a (rad: the stripes' angle), su (mm along them), sv (mm across) } → { pts, tris } (the plain triangulation's winding)
  function cellMesh(THREE, P, F) {
    const c = Math.cos(F.a), s = Math.sin(F.a), U = (p) => p.x * c + p.y * s, V = (p) => -p.x * s + p.y * c;
    // the winding the plain triangulation gives (every renderer's faces point up with it)
    const t0 = THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p.x, p.y)), [])[0];
    const want = t0 ? Math.sign(areaOf([P[t0[0]], P[t0[1]], P[t0[2]]])) || 1 : 1;
    let u0 = Infinity, u1 = -Infinity; for (const p of P) { const u = U(p); if (u < u0) u0 = u; if (u > u1) u1 = u; }
    const pts = [], tris = [], key = new Map(); let ot = null;
    const id = (p) => { const k = Math.round(p.x * 100) + ',' + Math.round(p.y * 100); let i = key.get(k); if (i === undefined) { i = pts.length; pts.push({ x: p.x, y: p.y }); key.set(k, i); } return i; };
    const tri = (a, b, cc) => { if (a === b || b === cc || a === cc) return; const sa = (pts[b].x - pts[a].x) * (pts[cc].y - pts[a].y) - (pts[b].y - pts[a].y) * (pts[cc].x - pts[a].x); if (Math.abs(sa) < 1e-3) return; tris.push(Math.sign(sa) === want ? [a, b, cc] : [a, cc, b]); };
    for (let i = Math.floor(u0 / F.su); i * F.su < u1; i++) {
      let St = clip(P, (p) => U(p) - i * F.su); if (St.length >= 3) St = clip(St, (p) => (i + 1) * F.su - U(p)); if (St.length < 3) continue;
      let w0 = Infinity, w1 = -Infinity; for (const p of St) { const v = V(p); if (v < w0) w0 = v; if (v > w1) w1 = v; }
      for (let j = Math.floor(w0 / F.sv); j * F.sv < w1; j++) {
        let C = clip(St, (p) => V(p) - j * F.sv); if (C.length >= 3) C = clip(C, (p) => (j + 1) * F.sv - V(p)); if (C.length < 3) continue;
        const ix = []; for (const p of C) { const k = id(p); if (ix[ix.length - 1] !== k) ix.push(k); } if (ix.length > 1 && ix[0] === ix[ix.length - 1]) ix.pop();
        if (ix.length < 3) continue;
        const Q = ix.map((k) => pts[k]); if (Math.abs(areaOf(Q)) < 1) continue;
        if (convex(Q)) for (let k = 1; k + 1 < ix.length; k++) tri(ix[0], ix[k], ix[k + 1]);
        else {
          const T = THREE.ShapeUtils.triangulateShape(Q.map((p) => new THREE.Vector2(p.x, p.y)), []);
          let At = 0; for (const t of T) At += Math.abs(areaOf([Q[t[0]], Q[t[1]], Q[t[2]]]));
          if (Math.abs(At - Math.abs(areaOf(Q))) < 1) { for (const t of T) tri(ix[t[0]], ix[t[1]], ix[t[2]]); continue; }
          // (a concave outline crossing the cell twice: the clip leaves a zero-width bridge earcut can fill wrongly — then the cell is
          //  the outline's own triangles, each clipped to the cell: convex pieces, a fan each)
          if (!ot) ot = THREE.ShapeUtils.triangulateShape(P.map((p) => new THREE.Vector2(p.x, p.y)), []).map((t) => [P[t[0]], P[t[1]], P[t[2]]]);
          for (const t3 of ot) {
            let K = clip(t3, (p) => U(p) - i * F.su); if (K.length >= 3) K = clip(K, (p) => (i + 1) * F.su - U(p)); if (K.length >= 3) K = clip(K, (p) => V(p) - j * F.sv); if (K.length >= 3) K = clip(K, (p) => (j + 1) * F.sv - V(p));
            if (K.length < 3 || Math.abs(areaOf(K)) < 1) continue;
            const kx = []; for (const p of K) { const q = id(p); if (kx[kx.length - 1] !== q) kx.push(q); } if (kx.length > 1 && kx[0] === kx[kx.length - 1]) kx.pop();
            for (let q = 1; q + 1 < kx.length; q++) tri(kx[0], kx[q], kx[q + 1]);
          }
        }
      }
    }
    return { pts, tris };
  }
  // the rim of an outline edge A→B in steps that meet the turf's own vertices there (the cell grid's lines) + every dstep mm (relief)
  function railOf(A, B, F, dstep) {
    const L = Math.hypot(B.x - A.x, B.y - A.y), T = [], c = Math.cos(F.a), s = Math.sin(F.a);
    const lines = (a0, a1, S) => { if (!(Math.abs(a1 - a0) > 1e-9)) return; const lo = Math.min(a0, a1), hi = Math.max(a0, a1); for (let i = Math.ceil(lo / S); i * S <= hi; i++) T.push((i * S - a0) / (a1 - a0)); };
    lines(A.x * c + A.y * s, B.x * c + B.y * s, F.su); lines(-A.x * s + A.y * c, -B.x * s + B.y * c, F.sv);
    if (dstep > 0) { const n = Math.ceil(L / dstep); for (let k = 1; k < n; k++) T.push(k / n); }
    T.sort((p, q) => p - q);
    const out = [0]; for (const t of T) if (t > 0 && t < 1 && (t - out[out.length - 1]) * L > 0.5 && (1 - t) * L > 0.5) out.push(t);
    out.push(1); return out;
  }
  // ── ONE PLAN of a terrain's mesh: its edge length, its cell grid, under the device's triangle BUDGET ───────────────────────
  // geometry() and surface() both read it (the painted ground's vertices ARE the turf's). The budget (Quality 'terrain.maxTris', else
  // 1.2 M × 'terrain.trisK': laptop 720 k, phone 420 k) is SHARED by every lawn that is a mesh (owner 2026-11-26: one budget for all
  // terrains, not one each): past it, every one gets uniformly longer edges by the same factor — the same everywhere, never by distance
  // (render/clusterlod.js then draws each cluster by its on-screen error). A 500 m meadow alone on a laptop: ~1.2 m edges (the bumps'
  // finest wave is 2.6 m); a 2 km one ~5 m (its 15 mm bumps flatten — the blades still have them).
  const BUDGET = () => Math.max(2e4, +((root.Quality && root.Quality.get('terrain.maxTris')) || 0) || 1.2e6 * TRIS_K());
  // a lawn's own plan before the budget: its longest edge, its cells, its triangles (est) at that edge
  function baseOf(e, poly) {
    const g = gridOf(e), bump = bumpOf(e), anch = !!(GF() && GF().anchorSig && GF().anchorSig(e)), k = subOf(e) * TRIS_K(), flat = !hasH(g);
    const Lb = bump ? BUMP_L / k : (anch ? 1500 : LMAX) / k;               // the longest edge (the relief asks for finer where it bends)
    const SF = e && root.LAWN && root.LAWN.stripeFrame ? root.LAWN.stripeFrame(e) : null, a = SF ? SF.a : 0, w = SF ? SF.w : 0;
    const A = Math.abs(areaOf(e && Array.isArray(e.pts) && e.pts.length >= 3 ? e.pts : poly));
    const cellsFor = (L) => { const su = L / Math.SQRT2; return { a, su, sv: w ? w / Math.ceil(w / su - 1e-9) : su }; };   // (diagonal = L)
    const F0 = cellsFor(Lb);
    return { g, bump, anch, k, flat, Lb, A, cellsFor, est: 2 * A / (F0.su * F0.sv), S: !!(root.Strata && root.Strata.valid && root.Strata.valid(e)) };
  }
  // is this lawn a mesh (geometry() builds it) — bumps, relief, strata or anchors; else MatLib's flat prism, no budget
  const meshed = (b) => !b.flat || b.bump || b.anch || b.S;
  // THE SHARE: every meshed lawn of the model, their triangles at their own edges (T) against the budget (B). Cached by a signature of
  // what moves them (outline, bumps, subdivision, stripes, relief version, earthworks, strata, the device) — geometry() asks per piece
  let SHARE = { sig: null, T: 0, ids: new Set() };
  function shareOf() {
    const m = root.Store && root.Store.state && root.Store.state.model, L = ((m && m.elements) || []).filter((x) => x && x.type === 'lawn' && Array.isArray(x.pts) && x.pts.length >= 3);
    const B = BUDGET(), EW = root.Earthworks && root.Earthworks.on;
    const sig = L.map((x) => [x.id, Math.round(Math.abs(areaOf(x.pts)) / 1e4), x.pts.length, x.bumps, x.subdiv, x.stripes, x.stripeW, x.stripeAngle, x.lattice, x.pts.some((p) => +p.z) ? 1 : 0,
      GF() && GF().version ? GF().version(x.id) : 0, EW ? EW(x, m).length : 0, x.strata ? JSON.stringify(x.strata).length : 0].join(':')).join('|') + '|' + TRIS_K() + '|' + B;
    if (SHARE.sig !== sig) {
      let T = 0; const ids = new Set();
      for (const x of L) { const b = baseOf(x, x.pts); if (!meshed(b)) continue; T += b.est; ids.add(x.id); }
      SHARE = { sig, T, ids, B, f: T > B ? Math.sqrt(T / B) : 1 };
    }
    return SHARE;
  }
  // the shared factor (rounded) — model/lawn.js puts it in a terrain's rebuild key: another lawn growing past the budget rebuilds them all
  function shareSig() { const s = shareOf(); return s.f > 1 ? s.f.toFixed(2) : ''; }
  function planOf(e, poly) {
    const b = baseOf(e, poly), { g, bump, anch, k, flat, Lb, A, cellsFor } = b, B = BUDGET();
    // this lawn's part of the budget: its share of all the meshed lawns' triangles (itself counted even if the model does not hold it)
    const sh = shareOf(), T = sh.ids.has(e && e.id) ? sh.T : sh.T + b.est, Be = T > B ? B * b.est / Math.max(1, T) : B;
    let f = 1, F = cellsFor(Lb);
    for (let it = 0; it < 4; it++) { const est = 2 * A / (F.su * F.sv); if (est <= Be) break; f *= Math.sqrt(est / Be) * 1.01; F = cellsFor(Lb * f); }
    const Ls = bump || flat ? null : { min: (g.H ? stepOf(g) : 1000) / k * f, max: Lb * f };
    const L = Ls ? adaptive(g, Ls.min, Ls.max) : Lb * f;
    return { L, Ls, cells: F, est: 2 * A / (F.su * F.sv), f, budget: B, share: Be, d: flat ? (bump ? 200 : 400) : g.H ? g.cell : 400, flat, bump, anch, g };   // (cells: the turf's starting triangulation until P2b draws it through render/quadlod.js)
  }

  // ── ADAPTIVE: light where the ground is flat or a plane, fine where it bends (owner 2026-10-29) ─────────────────────────
  // a cell is ROUGH where the relief bends (its Laplacian over 2 cells > 12 mm: a hill, a crease, an earthwork's edge, a sculpted
  // bump); a summed table of them answers "anything rough near this edge?" at once. An edge splits while longer than ~2 cells AND
  // rough near it, or while longer than 8 m (the turf's normals, the light): a flat lawn of 600 m² is a few hundred triangles,
  // not 150 000 — a planar ramp too; a dig's rim and toe are refined to the cell.
  const ROUGH = new WeakMap();
  function roughOf(g) {
    let r = ROUGH.get(g); if (r) return r;
    const nx = g.nx, ny = g.ny, H = g.H, S = new Int32Array((nx + 1) * (ny + 1)), tol = 12;
    for (let j = 0; j < ny; j++) {
      let row = 0;
      for (let i = 0; i < nx; i++) {
        const o = j * nx + i, c = H[o];
        const l = H[j * nx + Math.max(0, i - 1)], rr = H[j * nx + Math.min(nx - 1, i + 1)], d = H[Math.max(0, j - 1) * nx + i], u = H[Math.min(ny - 1, j + 1) * nx + i];
        // (the grid's border: no neighbour on one side — not a bend; a plane is flat to the edge)
        row += i > 0 && j > 0 && i < nx - 1 && j < ny - 1 && Math.abs(l + rr + d + u - 4 * c) > tol ? 1 : 0;
        S[(j + 1) * (nx + 1) + i + 1] = S[j * (nx + 1) + i + 1] + row;
      }
    }
    r = { S, nx, ny }; ROUGH.set(g, r); return r;
  }
  // the edge test for a grid: (p, q) mm
  function adaptive(g, Lmin, Lmax) {
    // the FIELD (P2): an edge splits while longer than Lmax, or while the ground at its middle is off its ends' mean by > 25 mm (a bend)
    if (!g.H && (g.hf || g.hin) && GF()) { const h = (x, y) => GF().gridHeight(g, x, y);
      return (p, q) => { const L = Math.hypot(p.x - q.x, p.y - q.y); if (L > Lmax) return true; if (L <= Lmin) return false; return Math.abs(h((p.x + q.x) / 2, (p.y + q.y) / 2) - (h(p.x, p.y) + h(q.x, q.y)) / 2) > 25; }; }
    const R = roughOf(g), W = R.nx + 1, c = g.cell;
    const cnt = (x0, y0, x1, y1) => {
      const i0 = Math.max(0, Math.min(R.nx, Math.floor((x0 - g.x0) / c))), i1 = Math.max(0, Math.min(R.nx, Math.ceil((x1 - g.x0) / c)));
      const j0 = Math.max(0, Math.min(R.ny, Math.floor((y0 - g.y0) / c))), j1 = Math.max(0, Math.min(R.ny, Math.ceil((y1 - g.y0) / c)));
      return R.S[j1 * W + i1] - R.S[j0 * W + i1] - R.S[j1 * W + i0] + R.S[j0 * W + i0];
    };
    return (p, q) => {
      const L = Math.hypot(p.x - q.x, p.y - q.y); if (L > Lmax) return true; if (L <= Lmin) return false;
      const m = L * 0.6 + c;                                          // (the triangles on both sides of it)
      return cnt(Math.min(p.x, q.x) - m, Math.min(p.y, q.y) - m, Math.max(p.x, q.x) + m, Math.max(p.y, q.y) + m) > 0;
    };
  }
  const LMAX = 8000;
  // the shores' tiles by their block of the composite (bx0, by0: its corner, bs: a block's side; each tile n × n texels of cell from its
  // first texel's centre x0, y0 — one texel past its block, so its far edge is the next block's first): at(x, y) → the height (bilinear) or
  // null (no tile); near(x, y, r) → a tile within r (the mesh refines there)
  function shoreIndex(S) {
    const B = new Map(), c = S.cell, key = (i, j) => (i + 32768) * 65536 + (j + 32768);
    for (const t of S.tiles) B.set(key(t.bi, t.bj), t);
    const look = (x, y) => B.get(key(Math.floor((x - S.bx0) / S.bs), Math.floor((y - S.by0) / S.bs))) || null;
    return {
      at(x, y) {
        const t = look(x, y); if (!t) return null;
        const n = t.n, fx = Math.max(0, Math.min(n - 1.0001, (x - t.x0) / c)), fy = Math.max(0, Math.min(n - 1.0001, (y - t.y0) / c)), i0 = Math.floor(fx), j0 = Math.floor(fy), u = fx - i0, v = fy - j0, Hh = t.H;
        return (Hh[j0 * n + i0] * (1 - u) + Hh[j0 * n + i0 + 1] * u) * (1 - v) + (Hh[(j0 + 1) * n + i0] * (1 - u) + Hh[(j0 + 1) * n + i0 + 1] * u) * v;
      },
      near(x, y, r) { const h = r / 2; return !!(look(x, y) || look(x - h, y) || look(x + h, y) || look(x, y - h) || look(x, y + h)); },
      // on the WATERLINE band (the tile's M: within 2 m of where the water meets the land)
      band(x, y) { const t = look(x, y); if (!t || !t.M) return false; const i = Math.max(0, Math.min(t.n - 1, Math.round((x - t.x0) / c))), j = Math.max(0, Math.min(t.n - 1, Math.round((y - t.y0) / c))); return t.M[j * t.n + i] === 1; },
    };
  }
  // ── ONE TERRAIN PIECE: what it needs, as plain data (jobOf — the page: the model, the share of the budget, the rims) and the mesh made
  // from that alone (build — pure: on the page, or in render/terrainworker.js off the frame: render/terrainjobs.js; 2026-11-26, the beach
  // cottage: its 19 pieces were ~270 – 440 ms of the page's thread while the scene loaded, refinement ~60 % of it)
  const gridData = (g) => (g && g.H ? { x0: g.x0, y0: g.y0, cell: g.cell, nx: g.nx, ny: g.ny, H: g.H } : g && g.hin ? { x0: g.x0, y0: g.y0, cell: g.cell, nx: g.nx, ny: g.ny, H: null, hin: g.hin, fver: g.fver } : null);   // (the field: its inputs — the worker builds it)
  // (C2) where a ROAD meets the terrain's rim, the rim gets points every 400 mm (out to its batters' reach): the turf's edge and the side
  // wall follow its deck, ditches and batters exactly there (the road's strata on the side: build) — elsewhere the outline as it was
  function roadRim(poly, g) {
    const CS = g && g.hin && g.hin.corridors; if (!CS || !CS.length || poly.length < 3) return poly;
    const R = CS.map((C) => { const w = Math.max((C.L || []).reduce((a, b) => a + b.w, 0), (C.R || []).reduce((a, b) => a + b.w, 0)) + Math.max(0, C.reach != null ? +C.reach : 30000) * 0.5 + 2000;   // (the deck + half the batters' reach: where they end, mostly)
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of C.pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      return { P: C.pts, w, bb: { x0: x0 - w, y0: y0 - w, x1: x1 + w, y1: y1 + w } }; });
    const near = (x, y) => R.some((r) => { if (x < r.bb.x0 || x > r.bb.x1 || y < r.bb.y0 || y > r.bb.y1) return false;
      for (let i = 0; i + 1 < r.P.length; i++) { const a = r.P[i], b = r.P[i + 1], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))); if (Math.hypot(a.x + dx * t - x, a.y + dy * t - y) < r.w) return true; } return false; });
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const A = poly[i], B = poly[(i + 1) % poly.length], L = Math.hypot(B.x - A.x, B.y - A.y); out.push(A);
      const n = Math.floor(L / 400); if (n < 2) continue;
      for (let k = 1; k < n; k++) { const t = k / n, x = A.x + (B.x - A.x) * t, y = A.y + (B.y - A.y) * t; if (near(x, y)) out.push({ x, y }); }
    }
    return out;
  }
  function jobOf(solid) {
    // (a terrain cut by holes on its relief: its first piece draws it WHOLE, holes and all; the others are drawn by it — model/lawn.js)
    if (solid.terrainWhole === 2) return { empty: true, id: solid.terrain && solid.terrain.id };
    const e = elOf(solid.terrain && solid.terrain.id), g = gridOf(e), S = solid.strata && solid.strata.length ? solid.strata : null;
    const bump = bumpOf(e), anch = !!(GF() && GF().anchorSig && GF().anchorSig(e));
    if (!hasH(g) && !S && !bump && !anch) return null;
    // the ORIGINAL ground (the painted relief, before the earthworks): the strata are measured down from it (model/strata.js)
    const raw = null;                                                   // (P2: the strata from the field's own ground — no painted original)
    // (the device's share scales the refinement itself — on a phone its edges ~3× longer; the budget the whole terrain's size: planOf)
    const R = planOf(e, solid.poly);
    // the rims where the terrain really ends: its outline and its holes' (side walls only there)
    const rims = [e && e.pts ? e.pts.map((q) => ({ x: q.x, y: q.y })) : []].concat(((root.CARVE && e && root.Store ? root.CARVE.holesOf(root.Store.state.model, e) : []) || []).map((h) => h.map((q) => ({ x: q.x, y: q.y }))));
    // WHOLE: the outline (counter-clockwise) and the holes, instead of this piece
    const whole = solid.terrainWhole === 1 && rims[0].length >= 3 && rims.length > 1;
    const ccwP = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p.x * q.y - q.x * p.y; } return a < 0 ? P.slice().reverse() : P; };
    const SRf = null;                                                   // (P2: the shores' raster tiles are gone — the field has the banks)
    return { id: e ? e.id : null, anch, bump: bump ? { bumps: +e.bumps, seed: +e.seed || 1 } : null, g: gridData(g), raw: gridData(raw), shore: SRf ? { cell: SRf.cell, bx0: SRf.bx0, by0: SRf.by0, bs: SRf.bs, tiles: SRf.tiles.map((t) => ({ bi: t.bi, bj: t.bj, x0: t.x0, y0: t.y0, n: t.n, H: t.H, M: t.M })) } : null,
      holes: whole ? rims.slice(1).filter((h) => h.length >= 3) : null,
      solid: { poly: roadRim((whole ? ccwP(rims[0]) : solid.poly).map((q) => ({ x: q.x, y: q.y })), g), z0: solid.z0, z1: solid.z1, zMin: solid.zMin, strata: S ? S.map((x) => ({ to: x.to, ground: x.ground, road: x.road || undefined })) : null },
      plan: { L: R.Ls ? null : R.L, Ls: R.Ls, cells: R.cells, f: R.f, budget: R.budget, share: R.share, d: R.d, flat: !!R.flat }, rims };
  }
  // ── P2b, THE TERRAIN THROUGH THE SURFACE LOD (owner 2026-11-28: "a universally optimizable, view dependent and subdividable terrain
  // … only show what's being seen"): in the live view a terrain whose relief is its FIELD (render/grassfield.js reliefOf: hf) is built
  // COARSE — its outline refined to edges of `terrain.baseEdge` mm (24 m; no cell grid, no roughness), its sides + bottom as before on
  // those base vertices — and render/surflod.js refines the top where it is big on screen, every new point on the field (z = the
  // height, the normal from its slope, uv = its plan position as the turf's). The base's border stays at level 0 (G.border0): the sides
  // stand on its vertices, so nothing cracks. The finals (tracer, SSGI) keep the whole turf. Quality 'terrain.surfLod' false: as before.
  const live = (THREE) => String(THREE.REVISION) === '159';
  function slodFor(solid) {
    if (root.Quality && root.Quality.get('terrain.surfLod') === false) return false;
    const e = elOf(solid && solid.terrain && solid.terrain.id), g = gridOf(e);
    return !!(root.QUADLOD && e && g && !g.H && g.hf);
  }
  // (the base's job: the piece's plan, its edges ≤ the base edge — the job render/terrainjobs.js sends a worker, 2026-12-06: with the
  //  waterline refined (MUSTW) a valley's base took 8 s on the page — every edit of a road)
  function surfJob(solid) {
    const J = jobOf(solid); if (!J || J.empty) return J;
    const e = elOf(J.id), g = gridOf(e); if (!g || !g.hf) return null;
    const LB = Math.max(4000, +((root.Quality && root.Quality.get('terrain.baseEdge')) || 24000));
    J.plan = Object.assign({}, J.plan, { L: LB, Ls: null, cells: null, budget: Math.max(J.plan.budget || 0, 4e5) });
    return J;
  }
  // the base mesh's top (material 0) as QUADLOD's base → { G (QUADLOD.prep), tail + tailGroups (the sides' index), nTop }; G0: the prep
  // made in the worker (render/terrainjobs.js: its typed arrays, no P) — only the points are attached here (the prep of a valley's
  // base was ~0.35 s on the page after every road edit, 2026-12-06)
  function slodBase(geo, G0) {
    const head = geo.groups.find((q) => q.materialIndex === 0); if (!head) return null;
    const I = geo.index.array, nTop = head.count / 3, own = !(G0 && G0.n === nTop), tris = own ? new Array(nTop) : null; let np = 0;
    for (let t = 0; t < nTop; t++) { const a = I[head.start + t * 3], b = I[head.start + t * 3 + 1], c = I[head.start + t * 3 + 2]; if (tris) tris[t] = [a, b, c]; np = Math.max(np, a + 1, b + 1, c + 1); }
    const PA = geo.attributes.position.array, P = new Array(np), Z = own ? new Float64Array(np) : null;
    for (let i = 0; i < np; i++) { P[i] = { x: PA[i * 3], y: PA[i * 3 + 1] }; if (Z) Z[i] = PA[i * 3 + 2]; }
    const tailParts = [], tailGroups = []; let tl = 0;
    for (const q of geo.groups) { if (q === head) continue; tailParts.push(I.subarray(q.start, q.start + q.count)); tailGroups.push({ start: tl, count: q.count, materialIndex: q.materialIndex }); tl += q.count; }
    const tail = new Uint32Array(tl); { let o = 0; for (const a of tailParts) { tail.set(a, o); o += a.length; } }
    const G = own ? root.QUADLOD.prep({ P, tris, Z }) : Object.assign(G0, { P });
    return { G, tail, tailGroups, nTop };
  }
  // the worker's half of slodBase: the prep without its points (they are rebuilt from the positions on the page) → { G, tr: transferables }
  function basePrep(geo) {
    const B = slodBase(geo, null); if (!B) return null; const G = Object.assign({}, B.G); delete G.P;
    const tr = [G.T.buffer, G.NB.buffer, G.CX.buffer, G.CY.buffer, G.R.buffer]; if (G.CZ) tr.push(G.CZ.buffer); for (const c of G.CL) tr.push(c.tris.buffer);
    return { G, tr };
  }
  // pre: { J, geo, G? } — the base built in a worker (render/terrainjobs.js take) for this solid's job; G its QUADLOD.prep, made there too
  function surfTerrain(THREE, solid, pre) {
    const J = pre ? pre.J : surfJob(solid); if (!J || J.empty) return J && J.empty ? build(THREE, J) : null;
    const e = elOf(J.id), g = gridOf(e); if (!g || !g.hf) return null;
    const geo = pre ? pre.geo : build(THREE, J); if (!geo || !geo.index) return geo;
    const B = slodBase(geo, pre && pre.G); if (!B) return geo;
    const { G, tail, tailGroups, nTop } = B; G.border0 = true;
    // the height as build() takes it: the field + the lawn's bumps + its anchors
    const bumpAt = J.bump && root.GREENERY && root.GREENERY.bumpAt ? root.GREENERY.bumpAt : null, anch = !!J.anch && !!e, z1 = J.solid.z1;
    const hAt = (x, y) => GF().gridHeight(g, x, y) + (bumpAt ? bumpAt(J.bump, x, y) : 0) + (anch ? GF().anchorAt(e, x, y) || 0 : 0), d = 300;
    const SL = { G, nv: geo.attributes.position.count, q: 'terrain', head: 0, tail, tailGroups, names: [['position', 3], ['normal', 3], ['uv', 2]] };
    SL.piece = (t, L) => {
      const p = root.QUADLOD.piece(G, t, L, null), n = p.nv, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      for (let v = 0; v < n; v++) {
        const x = p.X[v], y = p.Y[v], h = hAt(x, y), dx = (hAt(x + d, y) - hAt(x - d, y)) / (2 * d), dy = (hAt(x, y + d) - hAt(x, y - d)) / (2 * d), l = Math.hypot(dx, dy, 1);
        pos[v * 3] = x; pos[v * 3 + 1] = y; pos[v * 3 + 2] = z1 + h; nor[v * 3] = -dx / l; nor[v * 3 + 1] = -dy / l; nor[v * 3 + 2] = 1 / l; uv[v * 2] = x * MM; uv[v * 2 + 1] = y * MM;
      }
      return { n, attrs: { position: pos, normal: nor, uv }, piece: p };
    };
    geo.userData.slod = SL; if (root.SurfLOD && root.SurfLOD.made) root.SurfLOD.made(); geo.userData.terrainPlan = Object.assign({}, geo.userData.terrainPlan, { surfLod: true, base: nTop });
    // (the refined top lies inside the base's box up to the relief's bends: a margin keeps it from being culled at the edge)
    if (geo.boundingSphere) geo.boundingSphere.radius *= 1.05;
    return geo;
  }
  // the band solid on the relief (Z-up mm), or null (no heights yet: MatLib draws the flat prism)
  function geometry(THREE, solid) {
    if (!THREE.ShapeUtils) return null;
    if (live(THREE) && slodFor(solid)) { const sg = surfTerrain(THREE, solid); if (sg) return sg; }
    const J = jobOf(solid);
    return J ? build(THREE, J) : null;
  }
  function build(THREE, J) {
    if (J.empty) { const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(0), 3)); geo.userData.terrainPlan = { empty: true }; return geo; }
    const solid = J.solid, S = solid.strata, g = J.g, raw = J.raw, R = J.plan, HO = J.holes && J.holes.length ? J.holes : null;
    // (C2) the soils, and the ROADS' layers after them (model/lawn.js solids): with roads, the sides are drawn from the field's COLUMN
    const SO = S ? S.filter((x) => !x.road) : null, RDF = S && S.some((x) => x.road) && g && g.hin && root.TERRAINFIELD ? (g.__F || (g.__F = root.TERRAINFIELD.build(g.hin))) : null;
    const grpOf = (L) => (L.soil != null ? L.soil + 1 : 1 + S.findIndex((x) => x.road && x.ground === L.ground));
    const bumpAt = J.bump && root.GREENERY && root.GREENERY.bumpAt ? root.GREENERY.bumpAt : null, bump = bumpAt ? (x, y) => bumpAt(J.bump, x, y) : null;
    const e = J.anch ? elOf(J.id) : null, anch = !!(J.anch && e);             // (anchors: on the page only — render/terrainjobs.js usable)
    // T7 P3: the SHORES' relief (js/terrainlayers.js shoreRelief: 1 m tiles where water meets land) — heights from them there, the mesh
    // refined to ~1.5 m near them; elsewhere the composite as before
    const SH = J.shore && J.shore.tiles && J.shore.tiles.length ? shoreIndex(J.shore) : null;
    const hBase = (x, y) => { if (SH) { const v = SH.at(x, y); if (v !== null) return v; } return flat ? 0 : GF().gridHeight(g, x, y); };
    const flat = !hasH(g), hAt = (x, y) => hBase(x, y) + (bump ? bump(x, y) : 0) + (anch ? GF().anchorAt(e, x, y) : 0), z1 = solid.z1, thick = Math.max(1, solid.z1 - solid.z0);
    const h0At = (x, y) => (raw && raw.H ? GF().gridHeight(raw, x, y) : hasH(g) ? GF().gridHeight(g, x, y) : 0);   // (the strata: from the field's ground)
    const L0 = R.Ls ? adaptive(g, R.Ls.min, R.Ls.max) : R.L, LS = SH ? Math.max(700, 1500 / Math.max(1, (R.f || 1))) : 0;
    // (on the WATERLINE band only, and by ERROR, not by area: an edge splits only while the fine relief at its middle is off its ends' mean by > 30 mm — the
    //  bank's slope gets the triangles, the flat bed and meadow round it stay coarse; by area alone a 2 km river froze the page 6 s)
    const L = SH ? (p, q) => { const l = Math.hypot(p.x - q.x, p.y - q.y); if (typeof L0 === 'function' ? L0(p, q) : l > L0) return true;
      if (!(l > LS)) return false; const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2; if (!SH.band(mx, my) && !SH.band(p.x, p.y) && !SH.band(q.x, q.y)) return false;
      const hm = SH.at(mx, my); if (hm === null) return false;
      const hp = SH.at(p.x, p.y), hq = SH.at(q.x, q.y); return hp !== null && hq !== null ? Math.abs(hm - (hp + hq) / 2) > 30 : true; } : L0;
    const MUST = SH ? (p, q) => { const l = Math.hypot(p.x - q.x, p.y - q.y); if (!(l > LS)) return false; const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2; if (!SH.band(mx, my) && !SH.band(p.x, p.y) && !SH.band(q.x, q.y)) return false;
      const hm = SH.at(mx, my), hp = SH.at(p.x, p.y), hq = SH.at(q.x, q.y); return hm !== null && hp !== null && hq !== null && Math.abs(hm - (hp + hq) / 2) > 30; } : null;
    // the WATERLINE from the polyline field (the shores' raster tiles above are gone since P2): an edge near a water's edge splits down to
    // ~LS while the ground at its middle is off its ends' mean by > 30 mm — past the cap, as the tiles' did. Without it a small budget
    // (minimal / phone: 'terrain.trisK') drew 30 m triangles across a delta: the land under the rivers' level, their surfaces standing
    // over it as walls and the sea over the banks (owner 2026-12-06 "buggy water geometry")
    const FW = !SH && g && g.hin && root.TERRAINFIELD ? (g.__F || (g.__F = root.TERRAINFIELD.build(g.hin))) : null, SN = FW && FW.shoreNear && FW.plan && FW.plan.water ? FW.shoreNear : null;
    const LW = Math.max(700, 1500 / Math.max(1, R.f || 1));
    const hP = (p) => (p.hb !== undefined ? p.hb : (p.hb = hBase(p.x, p.y)));    // (a vertex's ground, once: its edges all ask it)
    const MUSTW = SN ? (p, q) => { const l = Math.hypot(p.x - q.x, p.y - q.y); if (!(l > LW)) return false; const mx = (p.x + q.x) / 2, my = (p.y + q.y) / 2;
      if (!SN(mx, my, l * 0.75 + 1000)) return false; return Math.abs(hBase(mx, my) - (hP(p) + hP(q)) / 2) > 30; } : null;
    const { pts, tris } = refine(THREE, solid.poly, HO, L, R.budget, HO ? null : R.cells, MUST || MUSTW, 300000);
    const d = R.d, np = pts.length, Z = new Float64Array(np), N = new Float32Array(np * 3);
    const dAt = (x, y) => (SH && SH.at(x, y) !== null ? J.shore.cell : R.d);
    let zMin = Infinity;
    for (let i = 0; i < np; i++) {
      const p = pts[i], z = z1 + hAt(p.x, p.y), dd = dAt(p.x, p.y); Z[i] = z; if (z < zMin) zMin = z;
      const dx = (hAt(p.x + dd, p.y) - hAt(p.x - dd, p.y)) / (2 * dd), dy = (hAt(p.x, p.y + dd) - hAt(p.x, p.y - dd)) / (2 * dd), l = Math.hypot(dx, dy, 1);
      N[i * 3] = -dx / l; N[i * 3 + 1] = -dy / l; N[i * 3 + 2] = 1 / l;
    }
    // ONE FLAT BOTTOM for the whole terrain (owner 2026-11-19: "terrain should always cap to a flat bottom" — each piece took its own lowest
    // point, so the strips stepped): the terrain's lowest point less its thickness (model/lawn.js solid.zMin), as deep as strata reach
    const zAll = solid.zMin != null ? solid.zMin : zMin - thick;
    const zb = S ? Math.min(zMin - 50, solid.z0, zAll) : Math.min(zAll, zMin - 50);
    // INDEXED (2026-11-26: three vertices a triangle was ~3× the memory): the top = the refined points; then the bottom, the sides.
    // A material group per index range: 0 = the turf (the top), 1 + k = stratum k (the sides, the bottom = the deepest)
    const XP = [], XN = [], XU = [], IX = [[]], ix = (k) => { while (IX.length <= k) IX.push([]); return IX[k]; };
    let nv = np;
    const vx = (x, y, z, n, u, w) => { XP.push(x, y, z); XN.push(n[0], n[1], n[2]); XU.push(u, w); return nv++; };
    // the bottom: the piece's PLAIN triangulation — flat, it needs none of the top's refinement (it was half the mesh)
    // (no strata: the sides and the bottom are group 1 — the soil, not the turf: owner 2026-11-13 "inconsistent texturing when grass has no strata")
    { const P0 = solid.poly, bi = P0.map((p) => vx(p.x, p.y, zb, [0, 0, -1], p.x * MM, p.y * MM)), I = ix(SO ? SO.length : 1);
      const hb = HO ? HO.map((h) => h.map((p) => vx(p.x, p.y, zb, [0, 0, -1], p.x * MM, p.y * MM))) : [], all = bi.concat(...hb);
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(P0.map((p) => new THREE.Vector2(p.x, p.y)), HO ? HO.map((h) => h.map((p) => new THREE.Vector2(p.x, p.y))) : [])) I.push(all[a], all[c], all[b]); }
    const quad = (k, nn, x0, y0, x1, y1, a0, a1, b1, b0, u0, u1) => { const I = ix(k), i0 = vx(x0, y0, a0, nn, u0, a0 * MM), i1 = vx(x1, y1, a1, nn, u1, a1 * MM), i2 = vx(x1, y1, b1, nn, u1, b1 * MM), i3 = vx(x0, y0, b0, nn, u0, b0 * MM); I.push(i0, i1, i2, i0, i2, i3); };
    // the skirts: each outline edge in steps (the turf's own rim vertices: railOf), from the bottom up to the relief
    // SIDE WALLS only where the terrain really ends — its outline, a hole's rim — never along a cut between its own pieces (2026-11-19: the
    // buried walls between pieces showed through the water's section and z-fought each other)
    const RIMS = J.rims;
    // (P2: no cell grid — the rim's steps are the top's OWN border vertices on that edge, so the side meets the turf exactly)
    let BV = null;
    const railTop = (A, B) => {
      if (!BV) { const cnt = new Map(), K = (a, b) => (a < b ? a * 4194304 + b : b * 4194304 + a); for (const t of tris) for (let e = 0; e < 3; e++) { const k = K(t[e], t[(e + 1) % 3]); cnt.set(k, (cnt.get(k) || 0) + 1); }
        const S0 = new Set(); for (const [k, c] of cnt) if (c === 1) { S0.add(Math.floor(k / 4194304)); S0.add(k % 4194304); } BV = [...S0].map((i) => pts[i]); }
      const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy, T = [0, 1];
      for (const p of BV) { const t = ((p.x - A.x) * dx + (p.y - A.y) * dy) / l2; if (t <= 0 || t >= 1) continue; if (Math.hypot(A.x + dx * t - p.x, A.y + dy * t - p.y) < 1) T.push(t); }
      T.sort((a, b) => a - b); const out = [0]; for (const t of T) if (t > out[out.length - 1] + 1e-6) out.push(t); if (out[out.length - 1] < 1) out.push(1); return out;
    };
    const onRim = (A, B) => { const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
      for (const Rr of RIMS) for (let i = 0; i < Rr.length; i++) { const P = Rr[i], Q = Rr[(i + 1) % Rr.length], dx = Q.x - P.x, dy = Q.y - P.y, l2 = dx * dx + dy * dy; if (!l2) continue;
        const t = ((mx - P.x) * dx + (my - P.y) * dy) / l2; if (t < -1e-3 || t > 1 + 1e-3) continue; if (Math.hypot(P.x + dx * t - mx, P.y + dy * t - my) < 2) return true; }
      return !RIMS[0].length; };
    // (the outline, counter-clockwise: its walls face out — and, drawn whole, each hole's rim: its walls face into the hole)
    const ringA = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q2 = P[(i + 1) % P.length]; a += p.x * q2.y - q2.x * p.y; } return a; };
    for (const [ring, out] of [[solid.poly, true]].concat(HO ? HO.map((h) => [h, false]) : [])) {
    const poly = ring, n = poly.length, flip = out ? 1 : (ringA(ring) > 0 ? -1 : 1);
    for (let q = 0; q < n; q++) {
      const A = poly[q], B = poly[(q + 1) % n], L = Math.hypot(B.x - A.x, B.y - A.y); if (L < 1e-6 || !onRim(A, B)) continue;
      const nn = [flip * (B.y - A.y) / L, -flip * (B.x - A.x) / L, 0], ts = R.cells ? railOf(A, B, R.cells, R.flat ? 0 : d) : railTop(A, B);
      for (let s = 0; s + 1 < ts.length; s++) {
        const t0 = ts[s], t1 = ts[s + 1], x0 = A.x + (B.x - A.x) * t0, y0 = A.y + (B.y - A.y) * t0, x1 = A.x + (B.x - A.x) * t1, y1 = A.y + (B.y - A.y) * t1;
        const h0 = z1 + hAt(x0, y0), h1 = z1 + hAt(x1, y1), u0 = L * t0 * MM, u1 = L * t1 * MM;
        if (!S) { quad(1, nn, x0, y0, x1, y1, zb, zb, h1, h0, u0, u1); continue; }
        if (RDF) {                                                       // (C2: the road's strata — the column at both ends, layer by layer)
          const c0 = RDF.column(x0, y0, SO), c1 = RDF.column(x1, y1, SO), d0 = h0 - z1 - c0.h, d1 = h1 - z1 - c1.h;   // (d: the turf's own bumps / anchors over the field)
          const m1 = new Map(c1.layers.map((L) => [L.key, L])), keys = new Set(c0.layers.map((L) => L.key).concat(c1.layers.map((L) => L.key)));
          const m0 = new Map(c0.layers.map((L) => [L.key, L]));
          // (a layer at one end only: it closes to nothing at the other — at its surface (road layers), its build-up's bottom (the fill))
          const miss = (c, key) => { const z = key[0] === 'R' ? c.h : c.zp; return { top: z, bot: z }; };
          for (const key of keys) {
            const A = m0.get(key) || miss(c0, key), B = m1.get(key) || miss(c1, key), L = m0.get(key) || m1.get(key), k = grpOf(L); if (k < 1) continue;
            const a0 = Math.max(zb, z1 + A.bot + d0), a1 = Math.max(zb, z1 + B.bot + d1), b0 = Math.max(a0, z1 + A.top + d0), b1 = Math.max(a1, z1 + B.top + d1);
            if (b0 - a0 < 0.5 && b1 - a1 < 0.5) continue;
            quad(k, nn, x0, y0, x1, y1, a0, a1, b1, b0, u0, u1);
          }
          continue;
        }
        // STRATA: the side from the bottom up to the ground, cut where each layer ends (its depth under the ORIGINAL ground)
        const o0 = z1 + h0At(x0, y0), o1 = z1 + h0At(x1, y1);
        for (let k = 0; k < SO.length; k++) {
          const top0 = k ? o0 - (+SO[k - 1].to || 0) : Infinity, top1 = k ? o1 - (+SO[k - 1].to || 0) : Infinity;
          const bot0 = k < SO.length - 1 && SO[k].to != null ? o0 - SO[k].to : -Infinity, bot1 = k < SO.length - 1 && SO[k].to != null ? o1 - SO[k].to : -Infinity;
          const a0 = Math.max(zb, Math.min(h0, bot0)), a1 = Math.max(zb, Math.min(h1, bot1)), b0 = Math.min(h0, top0), b1 = Math.min(h1, top1);
          if (b0 <= a0 && b1 <= a1) continue;
          quad(k + 1, nn, x0, y0, x1, y1, a0, a1, Math.max(a1, b1), Math.max(a0, b0), u0, u1);
        }
      }
    }
    }
    const V = nv, pos = new Float32Array(V * 3), nor = new Float32Array(V * 3), uv = new Float32Array(V * 2);
    for (let i = 0; i < np; i++) { const p = pts[i]; pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = Z[i]; uv[i * 2] = p.x * MM; uv[i * 2 + 1] = p.y * MM; }
    nor.set(N, 0); pos.set(XP, np * 3); nor.set(XN, np * 3); uv.set(XU, np * 2);
    let total = tris.length * 3; for (let k = 1; k < IX.length; k++) total += IX[k].length;
    const index = V > 65535 ? new Uint32Array(total) : new Uint16Array(total), geo = new THREE.BufferGeometry();
    let o = 0; for (const [a, b, c] of tris) { index[o++] = a; index[o++] = b; index[o++] = c; }
    if (o) geo.addGroup(0, o, 0);
    for (let k = 1; k < IX.length; k++) { if (!IX[k].length) continue; geo.addGroup(o, IX[k].length, k); index.set(IX[k], o); o += IX[k].length; }
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const U = new THREE.BufferAttribute(uv, 2); geo.setAttribute('uv', U); geo.setAttribute('uv1', U); geo.setAttribute('uv2', U);
    geo.computeBoundingBox(); geo.computeBoundingSphere();
    geo.userData.terrainPlan = { f: +R.f.toFixed(3), cell: R.cells ? Math.round(R.cells.su) : 0, tris: tris.length, budget: Math.round(R.budget), share: Math.round(R.share) };
    return geo;
  }

  // the whole outline's surface in world metres (three.js y-up), lift mm over the relief — the painted ground lies on it
  function surface(THREE, lw, lift) {
    const g = gridOf(lw.e), bump = bumpOf(lw.e), anch = !!(GF() && GF().anchorSig && GF().anchorSig(lw.e)); if (!THREE.ShapeUtils) return null;
    // (2026-11-26: the SAME plan as geometry() — edge length, cell grid, budget; it used to leave out the device's share 'terrain.trisK',
    //  so on a laptop or phone the ground's vertices were not the turf's after all)
    const R = planOf(lw.e, lw.e.pts), L = R.L;
    // (owner 2026-11-19: the turf's facets poked through the ground on steep relief — z-fighting) THE SAME PIECES AS THE TURF: the turf top is
    // built per piece (model/lawn.js: mowing bands × the cut-outs' strips, each refined on its own); refined over the whole outline the
    // ground's vertices never met the turf's and the two surfaces crossed by centimetres where it is steep. Now each piece is refined
    // exactly as geometry() does it, so the ground's vertices ARE the turf's, lifted `lift` mm
    const LA = root.LAWN, CV = root.CARVE, H = lw.holes || [];
    const pieces = LA && LA.piecesOf ? LA.piecesOf(lw.e, H) : LA && LA.bands ? [].concat(...LA.bands(lw.e).map((b) => (H.length && CV ? CV.pieces(b.poly, H) : [b.poly]))) : null;
    const parts = pieces && pieces.length ? pieces.map((poly) => refine(THREE, poly, null, L, R.budget, R.cells)) : [refine(THREE, lw.e.pts, lw.holes, L, R.budget)];
    let nT = 0; for (const q of parts) nT += q.tris.length;
    const pos = new Float32Array(nT * 9); let o = 0;
    for (const { pts, tris } of parts) for (const t of tris) for (const i of t) { const p = pts[i], h = (hasH(g) ? GF().gridHeight(g, p.x, p.y) : 0) + (bump ? bump(p.x, p.y) : 0) + (anch ? GF().anchorAt(lw.e, p.x, p.y) : 0); pos[o++] = p.x * MM; pos[o++] = (lw.top + h + (lift || 0)) * MM; pos[o++] = -p.y * MM; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.computeVertexNormals(); geo.computeBoundingSphere();
    return geo;
  }

  const CONT = new WeakMap();
  // terrain lines: marching squares on the grid's texel centres, inside the outline; step 0 = a round step for the relief
  function contours(e, step) {
    const g0 = gridOf(e); if (!hasH(g0)) return [];
    // (P2: the field sampled for the lines only — at most 384 a side, remembered per field; nothing is stored)
    const g = g0.H ? g0 : (CONT.get(g0) || (() => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const q of e.pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); }
      const cell = Math.max(500, Math.max(x1 - x0, y1 - y0) / 384), nx = Math.max(2, Math.ceil((x1 - x0) / cell)), ny = Math.max(2, Math.ceil((y1 - y0) / cell)), H = new Float32Array(nx * ny);
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) H[j * nx + i] = GF().gridHeight(g0, x0 + (i + 0.5) * cell, y0 + (j + 0.5) * cell);
      const s = { x0, y0, cell, nx, ny, H }; CONT.set(g0, s); return s; })());
    const H = g.H, nx = g.nx, ny = g.ny;
    let lo = Infinity, hi = -Infinity; for (let i = 0; i < H.length; i++) { lo = Math.min(lo, H[i]); hi = Math.max(hi, H[i]); }
    if (!(hi - lo > 1)) return [];
    if (!(step > 0)) { const want = (hi - lo) / 8; step = [50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000].find((s) => s >= want) || 10000; }
    const inside = (x, y) => (root.CARVE ? root.CARVE.inPoly(e.pts, x, y) : true);
    const X = (i) => g.x0 + (i + 0.5) * g.cell, Y = (j) => g.y0 + (j + 0.5) * g.cell, out = [];
    for (let k = Math.ceil(lo / step); k * step <= hi; k++) {
      const z = k * step;
      if (Math.abs(z) < 0.5) continue;                                 // the terrain's own top is its outline, not a line
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = H[j * nx + i], b = H[j * nx + i + 1], c = H[(j + 1) * nx + i + 1], d = H[(j + 1) * nx + i];
        const m = (a > z ? 1 : 0) | (b > z ? 2 : 0) | (c > z ? 4 : 0) | (d > z ? 8 : 0); if (!m || m === 15) continue;
        if (!inside(X(i) + g.cell / 2, Y(j) + g.cell / 2)) continue;
        const ip = (h0, h1) => (z - h0) / (h1 - h0);
        const E = [[X(i) + ip(a, b) * g.cell, Y(j)], [X(i + 1), Y(j) + ip(b, c) * g.cell], [X(i) + ip(d, c) * g.cell, Y(j + 1)], [X(i), Y(j) + ip(a, d) * g.cell]];
        const cut = { 1: [0, 3], 2: [0, 1], 3: [1, 3], 4: [1, 2], 5: [0, 1, 2, 3], 6: [0, 2], 7: [2, 3], 8: [2, 3], 9: [0, 2], 10: [0, 3, 1, 2], 11: [1, 2], 12: [1, 3], 13: [0, 1], 14: [0, 3] }[m];
        for (let q = 0; q < cut.length; q += 2) { const p = E[cut[q]], r = E[cut[q + 1]]; out.push({ x1: p[0], y1: p[1], x2: r[0], y2: r[1], z, major: k % 5 === 0 }); }
      }
    }
    out.step = step;
    return out;
  }
  // 3D terrain lines for a lawn's group (world metres, a little over the relief), or null
  function lines3d(THREE, lw) {
    const e = lw.e; if (!e.terrainLines || e.terrainLines === 'off' || e.terrainLines === 'plan') return null;   // (off by default — owner 2026-11-19)
    const segs = contours(e, +e.lineStep || 0); if (!segs.length) return null;
    const pos = new Float32Array(segs.length * 6); let o = 0;
    for (const s of segs) { pos[o++] = s.x1 * MM; pos[o++] = (lw.top + s.z + 15) * MM; pos[o++] = -s.y1 * MM; pos[o++] = s.x2 * MM; pos[o++] = (lw.top + s.z + 15) * MM; pos[o++] = -s.y2 * MM; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.computeBoundingSphere();
    const ln = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x2d3b22, transparent: true, opacity: 0.55, depthWrite: false }));
    ln.userData = { grass: true, terrainLines: true, id: e.id }; ln.matrixAutoUpdate = false; ln.raycast = () => {};
    return ln;
  }
  root.TerrainHeight = { adaptive, roughOf, geometry, jobOf, build, surface, contours, lines3d, refine, cellMesh, planOf, shareSig, hasRelief , slodFor, surfJob, surfTerrain, basePrep };
})(typeof window !== 'undefined' ? window : globalThis);
