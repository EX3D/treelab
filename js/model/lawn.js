/* ─── model/lawn.js — the lawn system: a grass surface with mowing stripes and blades. window.LAWN
 *
 *   { type:'lawn', storyId, pts:[…] (mm, its outline), z (the grass top above the story floor),
 *     thick (the turf, mm), stripes (bool), stripeW (a mower's pass, mm), stripeAngle (deg, the
 *     direction it was mowed), grass: 'none' | 'short' | 'wild' | 'meadow' (blades in the live views),
 *     bladeH (mm), tufts (per m²), materialId, stripeMaterialId }
 *   Solids (every renderer, bakes): the turf cut into bands across the mowing direction — alternate
 *   bands in the two greens (clipped to the outline, so any shape works) — prisms, no meshes.
 *   Blades: render/grass.js (GRASS) — chunked, culled, thinned with distance, per device (Quality);
 *   the fast view and SSGI draw them, the path tracer shows the striped turf.
 *   Plan: the outline, the stripes as thin lines, a grass hatch of short ticks.
 */
(function (root) {
  'use strict';
  const M = () => root.MODEL;
  const PXMM = () => (root.SCHEMA && root.SCHEMA.PX_PER_MM) || 150 / 25.4;
  // look: the greenery maker's preset (render/greenery.js LOOKS) — dry … flowerColor are its values, each editable
  const KEYS = ['gscale', 'scatter', 'cutBy', 'strata', 'depth', 'z', 'thick', 'stripes', 'stripeW', 'stripeAngle', 'grass', 'bladeH', 'tufts', 'materialId', 'stripeMaterialId',
    'look', 'dry', 'dryScale', 'leaves', 'weeds', 'dandelions', 'flowers', 'flowerColor', 'flowerMix', 'flowerSpread', 'seed', 'bumps', 'clump', 'clover', 'tussocks', 'seedheads', 'ferns', 'herbs', 'sedges', 'shrubs', 'hue', 'mixOff',
    'terrainLines', 'lineStep', 'renderMode', 'rDensity', 'rDistance', 'rHeight', 'rDetails', 'rFinalDensity', 'rFinalDistance', 'waterLevel', 'waterLook', 'seabed', 'beach', 'shoreSmooth', 'reef', 'subdiv', 'lattice', 'latticeZ', 'latticeStep', 'latticeH', 'pathDepth', 'base', 'seaDepth', 'seaShelf',
    'paint', 'paintUser', 'frame', 'paintFine'];   // (+ paintFine: the fine level, T7) (+ paintUser, frame: its brush layer + its own frame — js/terrainlayers.js; a plan round trip dropped them, 2026-11-26)   // (paint: its painted grids — 2026-11-13: missing here, a PLAN board's proxy round trip dropped them: the water, ground, scenery and relief vanished)          // its own Rendering (render/grassprefs.js)
  const DEFAULTS = { gscale: 1, z: 0, thick: 50, stripes: true, stripeW: 1100, stripeAngle: 0, grass: 'short', bladeH: 70, tufts: 60, materialId: 'mat-cesped', stripeMaterialId: 'mat-cesped-2',
    look: 'manicured', dry: 0.06, dryScale: 6000, leaves: 0.08, weeds: 0.02, dandelions: 0.01, flowers: 0, flowerColor: '#8a6fd1', flowerSpread: 0, waterLevel: -150, waterLook: 'pond', seed: 1, bumps: 15, clump: 0.15, clover: 0.1, tussocks: 0, seedheads: 0, ferns: 0, herbs: 0, hue: 0.15 };
  const val = (e, k) => (e[k] != null ? e[k] : DEFAULTS[k]);
  const MATS = [
    { id: 'mat-cesped', name: 'Lawn', priority: 90, surface: '#5a8738', roughness: 0.95, metalness: 0, opacity: 1, cutFill: { pattern: 'none', spacing: 0, angle: 0, pen: 1 } },
    { id: 'mat-cesped-2', name: 'Lawn, mown light', priority: 90, surface: '#679242', roughness: 0.95, metalness: 0, opacity: 1, cutFill: { pattern: 'none', spacing: 0, angle: 0, pen: 1 } },
    // (the side of a painted water where the terrain's outline crops it: the water seen in section — owner 2026-11-13)
    { id: 'mat-water-face', name: 'Water, in section', priority: 80, surface: '#2d6c74', roughness: 0.08, metalness: 0, opacity: 0.78, cutFill: { pattern: 'none', spacing: 0, angle: 0, pen: 1 } },
  ];
  if (root.FAMILIES && root.FAMILIES.BUILTIN_MATERIALS) for (const m of MATS) if (!root.FAMILIES.BUILTIN_MATERIALS.some((x) => x.id === m.id)) root.FAMILIES.BUILTIN_MATERIALS.push(m);

  const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a.x * b.y - b.x * a.y; } return s / 2; };
  const ccw = (P) => (area(P) < 0 ? P.slice().reverse() : P.slice());
  // Sutherland–Hodgman: the part of P where f(p) ≥ 0 (f linear)
  function clipHalf(P, f) {
    const out = [];
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length], fa = f(a), fb = f(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) { const t = fa / (fa - fb); out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }); }
    }
    return out;
  }
  // the mowing stripes' FRAME: { a (rad), w (mm) } or null (no stripes) — the bands below and the turf's cell grid
  // (render/terrainheight.js: its cells line up with the bands). At most ~400 bands: a lawn wider than that has wider stripes
  // (2026-11-26, a 500 m meadow: 455 bands of 1.1 m, the loop stopped at 400 — the last 60 m had no turf, no grass)
  function stripeFrame(e) {
    if (!e || !val(e, 'stripes') || !Array.isArray(e.pts) || e.pts.length < 3) return null;
    const a = (+val(e, 'stripeAngle') || 0) * Math.PI / 180, nx = -Math.sin(a), ny = Math.cos(a);
    let v0 = Infinity, v1 = -Infinity; for (const p of e.pts) { const v = p.x * nx + p.y * ny; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    return { a, w: Math.max(200, +val(e, 'stripeW') || 0, (v1 - v0) / 396) };
  }
  // the bands across the mowing direction: [{ poly, odd }]
  function bands(e) {
    const P = ccw(e.pts.map((p) => ({ x: p.x, y: p.y })));
    const F = stripeFrame(e);
    if (!F) return [{ poly: P, odd: false }];
    const a = F.a, nx = -Math.sin(a), ny = Math.cos(a), w = F.w;
    const vs = P.map((p) => p.x * nx + p.y * ny), v0 = Math.min(...vs), v1 = Math.max(...vs), out = [];
    const i0 = Math.floor(v0 / w), i1 = Math.ceil(v1 / w);
    for (let i = i0; i < i1 && out.length < 400; i++) {
      const lo = i * w, hi = lo + w;
      let Q = clipHalf(P, (p) => p.x * nx + p.y * ny - lo);
      if (Q.length >= 3) Q = clipHalf(Q, (p) => hi - (p.x * nx + p.y * ny));
      if (Q.length >= 3 && Math.abs(area(Q)) > 1e3) out.push({ poly: Q, odd: ((i % 2) + 2) % 2 === 1 });
    }
    return out;
  }
  // the lawn's holes: what was subtracted by hand (e.holes) + a pool / pond lying on it (model/carve.js holesOf)
  const holesOf = (e, model) => (root.CARVE ? root.CARVE.holesOf(model || (root.Store && root.Store.state && root.Store.state.model), e) : []);
  // a piece of the mowing pattern minus the holes → hole-free pieces
  const carved = (poly, holes) => (holes.length && root.CARVE ? root.CARVE.pieces(poly, holes) : [poly]);
  // the holes in the renderers' signature: the live grass is rebuilt when a pool moves
  const hs = (H) => H.map((h) => h.map((p) => Math.round(p.x) + ',' + Math.round(p.y)).join(';')).join('|');
  function solids(e, story, model) {
    if (!Array.isArray(e.pts) || e.pts.length < 3) return [];
    const top = ((story && story.elevation) || 0) + (+val(e, 'z') || 0), t = Math.max(1, +val(e, 'thick'));
    const g = [val(e, 'grass'), val(e, 'bladeH'), val(e, 'tufts'), val(e, 'dry'), val(e, 'dryScale'), val(e, 'leaves'), val(e, 'weeds'), val(e, 'dandelions'), val(e, 'flowers'), val(e, 'flowerColor'), val(e, 'flowerMix'), val(e, 'flowerSpread'), val(e, 'seed'), val(e, 'bumps'), val(e, 'clump'), val(e, 'clover'), val(e, 'tussocks'), val(e, 'seedheads'), val(e, 'ferns'), val(e, 'herbs'), val(e, 'sedges'), val(e, 'shrubs'), val(e, 'hue')].join('/');   // live-view settings: in the renderers' signature
    const H = holesOf(e, model), out = [];
    // the relief (render/terrainheight.js): a terrain with sculpted heights is drawn on them — its version keys the rebuild
    // … or when EARTHWORKS act on it (model/earthwork.js): their signature in the key, the turf follows them
    const ew = root.Earthworks ? root.Earthworks.on(e, model) : [];
    // … or when it has STRATA (model/strata.js): its sides in layers, its body as deep as they are drawn
    const SX = root.Strata && root.Strata.valid(e), sd = SX ? root.Strata.depthOf(e) : 0;
    // … or BUMPS (render/terrainheight.js bumpOf): the turf undulates with the blades instead of lying flat under them
    const AN = root.GrassField && root.GrassField.anchorSig ? root.GrassField.anchorSig(e) : '';     // (the outline's anchor heights: render/grassfield.js anchorAt)
    const WO = root.GrassField && root.GrassField.worn && root.GrassField.worn(e);                  // (worn paths sink the turf: render/grassfield.js worn)
    const BU = (+e.bumps > 0 ? '|b' + (+e.bumps) + ':' + (+e.seed || 1) : '') + (+e.subdiv > 0 ? '|s' + Math.round(+e.subdiv) : '') + (AN ? '|a' + AN : '') + (WO ? '|w' + root.GrassField.pathDepth(e) : '');   // (the sea's shelf: render/grassfield.js deepen)   // (subdiv: render/terrainheight.js)
    // (+ the terrains' SHARED triangle budget — render/terrainheight.js shareSig: another lawn growing past it coarsens this one too)
    const TS = root.TerrainHeight && root.TerrainHeight.shareSig ? root.TerrainHeight.shareSig() : '';
    // (P2 — the relief is the terrain's FIELD: its height lines, its water's beds + banks, islands, earthworks; its version keys the rebuild)
    const FV = fieldVer(e, model);
    const terrain = FV || ew.length || SX || BU ? { id: e.id, v: (root.GrassField ? root.GrassField.version(e.id) : 0) + (FV ? '|f' + FV : '') + (ew.length ? '|' + root.Earthworks.sig(ew) : '') + BU + (TS ? '|t' + TS : '') } : undefined;
    // (C2: a terrain with ROADS — its sides show their layers + fill over the soils: their materials after the soils, `road: true`)
    const RD = FV && root.CORRIDOR ? ((fieldOf(e, null, model) || {}).hin || {}).corridors || [] : [];
    const RG = RD.length ? [...new Set([].concat(...RD.map((C) => [].concat(...C.L.concat(C.R).map((b) => (b.layers || []).map((L) => L.ground))))).concat(['fill']))] : [];
    const strata = SX || RG.length ? (SX || [{ ground: 'dirt' }]).map((l) => ({ to: l.to == null ? null : +l.to, ground: l.ground })).concat(RG.map((g) => ({ ground: g, road: true }))) : undefined;
    const sdR = RG.length ? Math.max(sd, 2000) : sd;
    // (ONE TOP for a terrain with relief — owner 2026-11-19: "the terrain is cut into slices: waste geometry and z-fighting on the cut face":
    //  the mowing stripes — on by default — cut a 40 m sand terrain into 36 bands, each with its own walls. Stripes are a flat lawn's look;
    //  a relief's turf is one piece (only the holes still cut it: model/carve.js — the prisms of every other renderer need hole-free pieces)
    const RELIEF = !!(FV || ew.length || SX || AN || WO);           // (real relief — not a lawn's gentle default bumps: those keep their stripes)
    const BANDS = RELIEF ? [{ poly: ccw(e.pts.map((p) => ({ x: p.x, y: p.y }))), odd: false }] : bands(e);
    // ONE RELIEF MESH THROUGH ITS HOLES (2026-11-26, owner: "fix the terrain strips from carved water" — a river cut a 4 km valley into
    // ~1 900 hole-free strips, a mesh and a draw each, ~4 800 draws): the pieces stay (the prisms of the tracer, sections, IFC, bakes need
    // them), but on the relief the FIRST piece draws the whole terrain with its holes and the others nothing (render/terrainheight.js) —
    // in the live views not even an empty mesh (liveSkip: 3 400 empty meshes walked every frame were 20 ms of JS)
    const WHOLE = RELIEF && H.length > 0;
    for (const b of BANDS) for (const poly of carved(b.poly, H)) {
      const i = out.length;
      out.push({ id: e.id + (i ? '#' + i : ''), ownerId: e.id, type: 'lawn', storyId: e.storyId, materialId: b.odd ? val(e, 'stripeMaterialId') : val(e, 'materialId'),
        poly, z0: top - Math.max(t, sdR), z1: top, grass: i ? undefined : g + '/' + hs(H), terrain, terrainWhole: WHOLE ? (i ? 2 : 1) : undefined, liveSkip: WHOLE && i ? true : undefined, strata, depth: sdR || undefined, zMin: terrain && root.GrassField && root.GrassField.lowest ? top - t + root.GrassField.lowest(e) : undefined });   // (zMin: its dug relief's lowest point)
    }
    // (C5) its ROADS' dressing — kerbs + edging, lane markings: meshes on the deck (model/roaddress.js)
    if (RD.length && root.ROADDRESS) out.push(...root.ROADDRESS.solids(e, RD, top, model));
    if (RD.length && root.ROADDECK) { const F = fieldOf(e, null, model); out.push(...root.ROADDECK.solids(e, F.hin, top, model, F)); }   // (C6–C8: the deck, junctions, structures)
    // painted WATER (render/grassfield.js ground 'water'; the brush lowers the bed under it): a water surface at the terrain's water
    // level ONLY WHERE IT IS PAINTED (owner 2026-10-29: "adding water should not fill the hole") — a low-res mesh of its own: the
    // painted cells at 400 mm, merged into rectangles, each half a cell larger (its edge tucks under the shore's turf). A dig or a
    // hollow below the water level elsewhere stays dry. Every renderer draws it as water (render/water.js live; glass 1.333 traced)
    const W = root.WATER;
    // (not while its texels are BAKED again after the field changed — render/grassfield.js texBake: the old texels' water bodies match none of
    //  the new quad water's members, so they stayed as extra sheets over the ground after a road edit, until something rebuilt, 2026-12-06)
    if (W && root.GrassField && root.GrassField.hasWater && root.GrassField.hasWater(e) && !(root.GrassField.texBusy && root.GrassField.texBusy(e.id))) {   // (hasWater first: it starts the bake)
      // each painted water TYPE its own surface (render/grassfield.js: a water texel's high bits; 0 = the terrain's waterLook)
      // (each POND its own surface at its own level — owner 2026-11-12: water bodies by (type, level), render/grassfield.js levelOfTexel)
      const GF = root.GrassField;
      // (owner 2026-11-13: "water is water — the gradient from one water's properties to the next should be linear, like the rasters of
      //  the terrain's textures"): ONE surface per body (level), drawn with its main type's material; every type's colour, absorption,
      //  wave height and surf ride along (mixTypes) and render/water.js blends them per vertex from the paint around it
      const WB = waterBodies(e), MT = mainTypes(e), LV = [...new Set(WB.map((b) => b[1]))], SLP = slopedTops(e);
      const lookOf = (t) => (GF.waterKey ? GF.waterKey({ waterLook: val(e, 'waterLook') }, t) : val(e, 'waterLook'));
      for (const l of LV) {
        const lvl = top + l, types = WB.filter((b) => b[1] === l).map((b) => b[0]), main = MT.has(l) ? MT.get(l) : types[0], key = lookOf(main);
        const optOf = (t) => { const k = lookOf(t); return W.optics(Object.assign({}, W.DEFAULTS, W.lookOf ? W.lookOf(W.LOOKS[k] ? k : 'pond', model) : (W.LOOKS[k] || W.LOOKS.pond || {}), { pts: e.pts, look: k }), 600, lvl); };   // (+ the project's settings: model.waterLooks)
        const opt = optOf(main);
        const mix = types.length > 1 ? types.map((t) => { const o = optOf(t); return { t, color: o.color, absorb: o.absorb, h: o.h, surf: o.surf || 0 }; }) : undefined;
        const wp = waterPolys(e, null, l);
        wp.forEach((poly, k) => out.push({ id: e.id + '#water' + (l !== (+val(e, 'waterLevel') || 0) ? 'l' + l + '.' : '') + (k || ''), ownerId: e.id, type: 'water', storyId: e.storyId, materialId: 'mat-water', poly, holes: poly.holes && poly.holes.length ? poly.holes : undefined, z0: lvl - 20, z1: lvl, water: opt, bedTop: top, mixTypes: mix, slope: SLP.has(l) ? { top, drop: Math.round(SLP.get(l)) } : undefined, flow: SLP.has(l) ? riverFlow(model, e) : undefined, rv: (GF.version ? GF.version(e.id) : 0) + (GF.seaDepth ? ':' + GF.seaDepth(e) + ':' + GF.seaShelf(e) : '') }));   // (rv: the relief's version — owner: "make sure the wave breaking recalculates when I make new shore")
        // THE FACE where the terrain's outline crops the water (owner 2026-11-13 "water should show a face when cropped by the terrain"):
        // ONE RIBBON per cut edge (owner 2026-11-19: the strips — 250, then 120 mm prisms with flat bottoms — read as stairs, and outlined
        // each): its top at the level, its bottom FOLLOWING the bed (the relief sampled every ≤ 150 mm a little inside), split only where
        // the bed rises out of the water. solid.ribbon = [[x, y, bed]…] (render/water.js faceGeometry); the poly is its thin footprint
        // (plan, bounds, every renderer without the ribbon: a prism down to its deepest point)
        let fk = 0;
        for (const poly of wp) for (const [a, b] of cutEdges(e, poly)) {
          const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / 150)), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, ox = uy, oy = -ux;
          const sgn = inside(e.pts, (a.x + b.x) / 2 - ox * 50, (a.y + b.y) / 2 - oy * 50) ? 1 : -1;            // (outward: away from the terrain)
          const p = (s, d) => ({ x: a.x + ux * s + sgn * ox * d, y: a.y + uy * s + sgn * oy * d });
          let run = [];
          const flush = () => {
            if (run.length >= 2 && fk < 400) {
              const s0 = run[0].s, s1 = run[run.length - 1].s, z0 = Math.min(...run.map((q) => q.z));
              out.push({ id: e.id + '#wface' + l + '.' + (fk++), ownerId: e.id, type: 'waterface', face: true, storyId: e.storyId, materialId: faceMat(key, opt), water: opt, cut: [a.x, a.y, b.x, b.y], wpoly: poly,
                poly: [p(s0, 0.5), p(s1, 0.5), p(s1, 2), p(s0, 2)], z0, z1: lvl, ribbon: run.map((q) => { const c = p(q.s, 1); return [Math.round(c.x * 10) / 10, Math.round(c.y * 10) / 10, Math.round(q.z)]; }) });
            }
            run = [];
          };
          for (let q = 0; q <= n; q++) {
            const s = q * L / n, x = a.x + ux * s, y = a.y + uy * s, bed = top + GF.heightOf(e, x - sgn * ox * 120, y - sgn * oy * 120);
            if (bed > lvl - 25) { flush(); continue; }
            run.push({ s, z: bed });
          }
          flush();
        }
      }
    }
    // V1 (docs/ROADMAP-terrain-vector.md): the WATER SHAPES' surfaces from their own vectors (model/watershape.js waterGeometry) — a lake /
    // pond / sea its outline at its level (with its faces where the terrain's outline crops it), a river a RIBBON along its line (its
    // level, flow and width there: render/water.js solid.slope.line), cut where it runs into a lake / sea. Not traced from wet pixels.
    const WSH = root.WATERSHAPE, Wm = root.WATER;
    if (WSH && WSH.waterGeometry && Wm && model) {
      const kids = (model.elements || []).filter((x) => x.type === 'watershape' && x.parentId === e.id && Array.isArray(x.pts) && x.pts.length >= 2);
      // (a closed body CROPPED by the terrain's outline: a sea drawn past the edge ends on it — its faces stand on those edges, cutEdges)
      const closedG = kids.filter((x) => WSH.closedOf(x)).map((x) => [x, WSH.waterGeometry(model, x)]).filter((q) => q[1])
        .map(([x, G]) => { const P = clipTo(e.pts, G.poly); return P && P.length >= 3 ? [x, Object.assign({}, G, { poly: P })] : null; }).filter(Boolean);
      const optFor = (kind, poly, lvl) => Wm.optics(Object.assign({}, Wm.DEFAULTS, Wm.lookOf ? Wm.lookOf(Wm.LOOKS[kind] ? kind : 'pond', model) : (Wm.LOOKS[kind] || Wm.LOOKS.pond || {}), { pts: poly, look: kind }), 600, lvl);
      const rv = (root.GrassField && root.GrassField.version ? root.GrassField.version(e.id) : 0);
      // (BAKED: the ground's texels done — render/grassfield.js texBake. Water built before it had no shore texture and a fetch of 0: a sea
      //  drawn as a sheltered pond, no surf solver, no foam, no wind sea — 2026-12-06. Its end moves the view's key: these are made again)
      const bk = root.GrassField && root.GrassField.texBusy && root.GrassField.texBusy(e.id) ? 0 : 1;
      const lookOfOpt = (o) => (o ? { color: o.color, absorb: o.absorb, h: o.h, len: o.len, surf: o.surf || 0 } : null);
      const bodyOpt = new Map(), bodySol = {}, members = [];          // (members: model/watersys.js — the bodies + ribbons that merge)                                                        // (each body's look: the rivers' ends blend into it)
      for (const [x, G] of closedG) {
        const kind = x.kind || 'lake', opt = optFor(kind, G.poly, G.level); bodyOpt.set(x.id, opt);
        members.push({ id: x.id, kind: 'body', poly: G.poly, level: G.level, look: lookOfOpt(opt), opt });
        out.push(bodySol[x.id] = members[members.length - 1].sol = { id: e.id + '#ws' + x.id, ownerId: e.id, shapeId: x.id, type: 'water', storyId: e.storyId, materialId: 'mat-water', poly: G.poly, z0: G.level - 20, z1: G.level, water: opt, bedTop: top, rv, baked: bk });
        let fk = 0;                                                                      // (its faces where the terrain's outline crops it)
        for (const [a, b] of cutEdges(e, G.poly)) {
          const L = Math.hypot(b.x - a.x, b.y - a.y), n = Math.max(1, Math.ceil(L / 150)), ux = (b.x - a.x) / L, uy = (b.y - a.y) / L, ox = uy, oy = -ux;
          const sgn = inside(e.pts, (a.x + b.x) / 2 - ox * 50, (a.y + b.y) / 2 - oy * 50) ? 1 : -1;
          const pp = (sv, d) => ({ x: a.x + ux * sv + sgn * ox * d, y: a.y + uy * sv + sgn * oy * d });
          let run = [];
          const flush = () => { if (run.length >= 2 && fk < 400) { const s0 = run[0].s, s1 = run[run.length - 1].s, z0 = Math.min(...run.map((q) => q.z));
            out.push({ id: e.id + '#wsface' + x.id + '.' + (fk++), ownerId: e.id, type: 'waterface', face: true, storyId: e.storyId, materialId: faceMat(kind, opt), water: opt, cut: [a.x, a.y, b.x, b.y], wpoly: G.poly,
              poly: [pp(s0, 0.5), pp(s1, 0.5), pp(s1, 2), pp(s0, 2)], z0, z1: G.level, ribbon: run.map((q) => { const cc = pp(q.s, 1); return [Math.round(cc.x * 10) / 10, Math.round(cc.y * 10) / 10, Math.round(q.z)]; }) }); } run = []; };
          for (let q = 0; q <= n; q++) { const sv = q * L / n, px = a.x + ux * sv, py = a.y + uy * sv, bed = top + root.GrassField.heightOf(e, px - sgn * ox * 120, py - sgn * oy * 120); if (bed > G.level - 25) { flush(); continue; } run.push({ s: sv, z: bed }); }
          flush();
        }
      }
      for (const x of kids.filter((k) => !WSH.closedOf(k))) {
        const G0 = WSH.waterGeometry(model, x); if (!G0) continue;
        (G0.parts || [G0]).forEach((G, k) => {
          const zs = G.line.map((q) => q.z), z1 = Math.max(...zs), drop = z1 - Math.min(...zs), opt = optFor('river', G.poly, z1);
          const flow = G.line.map((q, i) => { const a = G.line[Math.max(0, i - 2)], b = G.line[Math.min(G.line.length - 1, i + 2)], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, sl = Math.max(0, (a.z - b.z) / L); return [q.x, q.y, q.dx, q.dy, +(Math.min(2.2, 0.3 + 60 * sl) * Math.max(0, 1 - (q.wa || 0) - (q.wb || 0))).toFixed(2)]; });   // (its flow ripples fade out where it blends into its lake: no line of ripples at the mouth)
          // (where it meets its lake the lake's surface calms to rest within ~4 m of the mouth (solid.opens) and the river's over its last
          //  ~10 m (render/water.js): the two meshes' waves differ — moving apart along the shared edge they opened a dark crack)
          for (const q of G.mouths || []) { const S = bodySol[q.body]; if (S) (S.opens || (S.opens = [])).push(q.path); }
          const opens = (G.mouths || []).filter((q) => bodySol[q.body]).map((q) => q.path), openZ = (G.mouths || []).filter((q) => bodySol[q.body]).map((q) => bodySol[q.body].z1);
          const lookMix = (G.from && bodyOpt.has(G.from)) || (G.into && bodyOpt.has(G.into)) ? { a: lookOfOpt(bodyOpt.get(G.from)), b: lookOfOpt(bodyOpt.get(G.into)) } : undefined;
          members.push({ id: x.id + (k ? '#' + k : ''), shape: x.id, kind: 'ribbon', poly: G.poly, line: G.line, mouths: G.mouths || [], flow, look: lookOfOpt(opt), lookA: lookMix && lookMix.a, lookB: lookMix && lookMix.b, opt });
          out.push(members[members.length - 1].sol = { id: e.id + '#ws' + x.id + (k ? '.' + k : ''), ownerId: e.id, shapeId: x.id, type: 'water', storyId: e.storyId, materialId: 'mat-water', poly: G.poly, z0: z1 - drop - 20, z1, water: opt, bedTop: top, rv, baked: bk,
            slope: { top, drop: Math.round(drop), line: G.line }, flow,
            opens: opens.length ? opens : undefined, openZ: opens.length ? openZ : undefined,
            lookMix });
        });
      }
      // ONE SURFACE per WATER SYSTEM (owner 2026-11-27, "merge them"): a lake / sea and the rivers into, out of and off it share their mouths'
      // edges exactly — model/watersys.js joins their outlines (the shared edges cancel) and render/water.js draws it as one mesh, each
      // vertex its member's level, look and flow (solid.system). Groups whose outlines do not close into one (a broken mouth) stay apart.
      // U1 (docs/ROADMAP-terrain-vector.md, owner 2026-11-28): the water as a QUAD MESH — model/quadnet.js: rivers as quad strips from their
      // lines, lakes / seas as graded quad grids fitted to their shores, every river spliced into the water it meets (its end row shared),
      // loops / forks / crossings as junctions — one welded mesh per connected set (solid.mesh: render/water.js starts from it; each vertex
      // still takes its member's level, look and flow from solid.system). Quality 'water.quadmesh' false = the outline path below.
      const QNET = root.QUADNET, QOn = !(root.Quality && root.Quality.get('water.quadmesh') === false);
      if (QNET && QNET.meshes && QOn && members.length) {
        const comps = quadWater(e, model, kids, closedG, WSH);
        if (comps) {
          for (const m of members) { const i = out.indexOf(m.sol); if (i >= 0) out.splice(i, 1); }
          comps.forEach((C, k) => {
            const mem = members.filter((m) => (m.kind === 'body' ? C.bodyIds.has(m.id) : C.riverIds.has(m.shape)));
            if (!mem.length) return;
            const main = mem.filter((m) => m.kind === 'body').sort((a, b) => Math.abs(polyArea(b.poly)) - Math.abs(polyArea(a.poly)))[0] || mem[0];
            let zmin = Infinity, zmax = -Infinity;
            for (const m of mem) { if (m.kind === 'body') { zmin = Math.min(zmin, m.level); zmax = Math.max(zmax, m.level); } else for (const q of m.line) { zmin = Math.min(zmin, q.z); zmax = Math.max(zmax, q.z); } }
            out.push({ id: e.id + '#wq' + (main.shape || main.id) + (k ? '.' + k : ''), ownerId: e.id, shapeId: main.shape || main.id, type: 'water', storyId: e.storyId, materialId: 'mat-water',
              poly: C.outer, holes: C.holes.length ? C.holes : undefined, z0: zmin - 20, z1: zmax, water: main.opt, bedTop: top, rv, baked: bk, slope: { top, drop: Math.round(zmax - zmin) },
              mesh: { P: C.P, tris: C.tris, edges: C.edges, own: C.own, src: C.src },
              system: { members: mem.map((m) => ({ id: m.id, shape: m.shape, kind: m.kind, poly: m.poly, level: m.level, line: m.line, mouths: m.mouths, flow: m.flow, look: m.look, lookA: m.lookA, lookB: m.lookB })) } });
          });
          return out;
        }
      }
      const WSY = root.WATERSYS;
      if (WSY && members.length > 1) {
        const B = WSY.build(members);
        for (const sy of B.systems) {
          for (const m of sy.members) { const i = out.indexOf(m.sol); if (i >= 0) out.splice(i, 1); }
          let zmin = Infinity, zmax = -Infinity;
          for (const m of sy.members) { if (m.kind === 'body') { zmin = Math.min(zmin, m.level); zmax = Math.max(zmax, m.level); } else for (const q of m.line) { zmin = Math.min(zmin, q.z); zmax = Math.max(zmax, q.z); } }
          const system = { members: sy.members.map((m) => ({ id: m.id, shape: m.shape, kind: m.kind, poly: m.poly, level: m.level, line: m.line, mouths: m.mouths, flow: m.flow, look: m.look, lookA: m.lookA, lookB: m.lookB })) };
          sy.pieces.forEach((pc, k) => out.push({ id: e.id + '#wsys' + sy.main.id + (k ? '.' + k : ''), ownerId: e.id, shapeId: sy.main.shape || sy.main.id, type: 'water', storyId: e.storyId, materialId: 'mat-water',
            poly: pc.outer, holes: pc.holes.length ? pc.holes : undefined, z0: zmin - 20, z1: zmax, water: sy.main.opt, bedTop: top, rv, baked: bk, slope: { top, drop: Math.round(zmax - zmin) }, system }));   // (pieces: touching at a point)
        }
      }
    }
    return out;
  }

  // ── U1: the terrain's water shapes → QUADNET → welded meshes per connected set, cached while the shapes are the same ──
  const polyArea = (P) => { let a = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; a += p.x * q.y - q.x * p.y; } return a / 2; };
  const QW = new Map();                                                                  // terrain id → { sig, comps }
  function quadWater(e, model, kids, closedG, WSH) {
    const Qs = (k, d) => { const v = root.Quality && root.Quality.get(k); return v == null ? d : v; }, h = +Qs('water.quadSize', 2000);
    const TS = root.TSHAPE, isles = TS ? TS.shapesOf(model, e).filter((x) => TS.kindOf(x) === 'island') : [];    // (P1: islands = land in the water — holes in its mesh)
    const sig = JSON.stringify([h, kids.map((x) => [x.id, x.kind, x.pts, x.nd, x.rw, x.level, x.meander, x.meanderLen, x.meanderSeed]), e.pts, isles.map((x) => x.pts)]);
    const c = QW.get(e.id); if (c && c.sig === sig) return c.comps;
    // the rivers: their path as it is drawn (meanders included), each sample its width there
    const rivers = [];
    for (const x of kids.filter((k) => !WSH.closedOf(k))) {
      const S = WSH.samples(x, 2500); if (S.length < 2) continue;
      const rw = +(x.rw != null ? x.rw : WSH.DEFAULTS.rw), W = x.pts.map((_, i) => WSH.nodeVal(x, i, 'w', rw)), B = WSH.bendsOf(x, S), n = W.length;
      rivers.push({ id: x.id, pts: S.map((q) => ({ x: q.x, y: q.y })), nd: S.map((q, i) => ({ w: (W[q.seg] + (W[Math.min(n - 1, q.seg + 1)] - W[q.seg]) * q.t) * (B.MEA ? B.WM[i] : 1) })), rw });
    }
    const bodies = closedG.map(([x, G]) => ({ ring: G.poly, kind: x.kind || 'lake', id: x.id }));
    let comps = null;
    try {
      const islands = isles.map((x) => TS.samples(x, 1500).map((q) => ({ x: q.x, y: q.y }))).filter((R) => R.length >= 3);
      const N = root.QUADNET.compose({ bodies, rivers, islands }, { h, coarse: +Qs('water.quadCoarse', 5) }), M = root.QUADNET.meshes(N);
      // (each SOURCE of the mesh — N.bodies then N.strips, as QUADNET.meshes numbers them in `own`: an input body its shape; a JUNCTION
      //  body (a river crossing itself, a fork) the river whose strip it joins — 2026-11-29: they were skipped, every strip after a
      //  junction took the wrong member: a meandering river's bed fell to the lake's)
      const stripRiver = (Q) => { const s0 = N.strips.find((st) => st.Q === Q); return (s0 && s0.R && s0.R.id) || null; };
      const src = N.bodies.map((B, b) => (b < bodies.length ? bodies[b].id : (B.atts || []).map((at) => stripRiver(at.Q)).find(Boolean) || null)).concat(N.strips.map((st) => (st.R && st.R.id) || null));
      comps = M.map((C) => ({ P: C.P, tris: C.tris, edges: C.edges, own: C.own, src, outer: C.outer, holes: C.holes, bodyIds: new Set(C.bodies.map((b) => (b < bodies.length ? bodies[b].id : null)).filter(Boolean)), riverIds: new Set(C.strips.map((s) => N.strips[s].R && N.strips[s].R.id).filter(Boolean)) }))
        .filter((C) => C.outer.length >= 3);
    } catch (err) { if (root.console) console.warn('[water] quad mesh failed, the outline path instead', err); comps = null; }
    QW.set(e.id, { sig, comps });
    return comps;
  }

  // the painted water of a terrain as rectangles (mm): its cells merged 2 × 2 (400 mm), runs along each row, equal runs of
  // consecutive rows joined — a few dozen pieces for a pond, not a texel each
  // the water types painted on a terrain (the high bits of its water texels): [0, 3, …]
  function waterTypes(e) {
    const GF = root.GrassField, g = GF && GF.reliefOf ? GF.reliefOf(e) : null; if (!g || !g.A) return [];
    const T = new Set(); for (let o = 3; o < g.A.length; o += 4) if ((g.A[o] & 15) === GF.WATER_G) T.add(g.A[o] >> 4);
    return [...T].sort((a, b) => a - b);
  }
  // a texel's body TOP (one surface per body; a river's sloped body: its highest level — render/grassfield.js bodyTop)
  const TOP = (GF) => (GF.bodyTop || GF.bodyLevel || ((g, o, e) => +e.waterLevel || -150));
  // the tops of the SLOPED bodies (a river): their surfaces follow the texels' levels (render/water.js solid.slope) — and how far they drop
  function slopedTops(e) {
    const GF = root.GrassField, g = GF && GF.reliefOf ? GF.reliefOf(e) : null, out = new Map(); if (!g || !g.A || !GF.bodySloped) return out;
    for (let o = 0; o < g.A.length; o += 4) if ((g.A[o + 3] & 15) === GF.WATER_G && GF.bodySloped(g, o, e)) { const t = GF.bodyTop(g, o, e), l = GF.bodyLevel(g, o, e); out.set(t, Math.max(out.get(t) || 0, t - l)); }
    return out;
  }
  // the FLOW of a terrain's rivers (model/watershape.js shapes, its children): samples every 4 m along each line — [x, y, dx, dy (the way
  // the water runs, unit), speed m/s (from the slope there: ~0.3 on the flat … 2.2 steep)] — render/water.js carries the ripples with it
  function riverFlow(model, e) {
    const WS = root.WATERSHAPE; if (!WS || !WS.worldPath || !model) return undefined;
    const out = [];
    for (const s of (model.elements || [])) {
      if (s.type !== 'watershape' || s.parentId !== e.id || WS.closedOf(s)) continue;
      const P = WS.worldPath(model, s, 4000);
      for (let i = 0; i < P.length; i++) { const a = P[Math.max(0, i - 2)], b = P[Math.min(P.length - 1, i + 2)], L = Math.hypot(b.x - a.x, b.y - a.y) || 1, sl = Math.max(0, (a.z - b.z) / L);
        out.push([Math.round(P[i].x), Math.round(P[i].y), +P[i].dx.toFixed(3), +P[i].dy.toFixed(3), +Math.min(2.2, 0.3 + 60 * sl).toFixed(2)]); }
    }
    return out.length ? out : undefined;
  }
  // the water BODIES: [type, level] pairs (a level mm over the top: a texel's own, else the terrain's waterLevel)
  function waterBodies(e) {
    const GF = root.GrassField, g = GF && GF.reliefOf ? GF.reliefOf(e) : null; if (!g || !g.A) return [];
    // (texels baked from the FIELD — P3, polylines only: its water is the water SHAPES', drawn from their own vectors below (V1 / U1).
    //  The mark that kept them apart (B alpha = SHAPE_W) was never written by the field's bake: the sea and every river drawn TWICE, the
    //  painted copy's waves crossing the shapes' — the sea's "double surface", 2026-12-06)
    if (g.fieldWater) return [];
    const K = new Map(); for (let o = 3; o < g.A.length; o += 4) if ((g.A[o] & 15) === GF.WATER_G) { const l = TOP(GF)(g, o - 3, e), t = g.A[o] >> 4; K.set(t + '|' + l, [t, l]); }
    return [...K.values()];
  }
  // t: only the cells of that water type (undefined: all) · l: only that level
  // per body level: the MAIN water type (most texels) — the others are drawn over it, fading out across a band (render/water.js exWTr)
  function mainTypes(e) {
    const GF = root.GrassField, g = GF && GF.reliefOf ? GF.reliefOf(e) : null, out = new Map(); if (!g || !g.A) return out;
    const C = new Map();
    for (let o = 3; o < g.A.length; o += 4) if ((g.A[o] & 15) === GF.WATER_G) { const l = TOP(GF)(g, o - 3, e), k = l + '|' + (g.A[o] >> 4); C.set(k, (C.get(k) || 0) + 1); }
    const best = new Map(); for (const [k, n] of C) { const [l, t] = k.split('|').map(Number); if (!best.has(l) || n > best.get(l)[1]) best.set(l, [t, n]); }
    for (const [l, [t]] of best) out.set(l, t);
    return out;
  }
  const BAND = 16;                                                     // the overlap (paint cells: 8 × 200 mm = 1.6 m) — twice the fade (render/water.js: 4 cells), so the main type's edge stays hidden
  // ext: a type's surface reaches BAND cells over the neighbouring water of other types too (the overlap the blend needs)
  function waterPolys(e, t, l, ext) {
    const GF = root.GrassField, g = GF && GF.reliefOf ? GF.reliefOf(e) : null; if (!g || !g.A) return [];
    const WG = GF.WATER_G, B = 2, nx = Math.ceil(g.nx / B), ny = Math.ceil(g.ny / B), c = g.cell * B, wet = new Uint8Array(nx * ny);
    const SW = root.WATERSHAPE ? root.WATERSHAPE.SHAPE_W : -1, mine = (k) => !(g.fieldWater || (g.B && g.B[k * 4 + 3] === SW));      // (V1: a shape's water is drawn from its own vectors)
    for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) { const a = g.A[(j * g.nx + i) * 4 + 3]; if ((a & 15) === WG && mine(j * g.nx + i) && (t == null || a >> 4 === t) && (l == null || TOP(GF)(g, (j * g.nx + i) * 4, e) === l) && !(g.H && GF.bodyLevel && g.H[j * g.nx + i] > GF.bodyLevel(g, (j * g.nx + i) * 4, e) + 10)) wet[Math.floor(j / B) * nx + Math.floor(i / B)] = 1; }
    if (ext && t != null) {                                            // (the band over the other types' water of the same body)
      const own = new Uint8Array(g.nx * g.ny); for (let k = 0; k < own.length; k++) { const a = g.A[k * 4 + 3]; own[k] = (a & 15) === WG && a >> 4 === t ? 1 : 0; }
      for (let j = 0; j < g.ny; j++) for (let i = 0; i < g.nx; i++) {
        const k = j * g.nx + i, a = g.A[k * 4 + 3]; if (own[k] || (a & 15) !== WG || (l != null && TOP(GF)(g, k * 4, e) !== l)) continue;
        let near = false; for (let dj = -BAND; dj <= BAND && !near; dj++) for (let di = -BAND; di <= BAND; di++) { const x = i + di, y = j + dj; if (x >= 0 && y >= 0 && x < g.nx && y < g.ny && own[y * g.nx + x]) { near = true; break; } }
        if (near) wet[Math.floor(j / B) * nx + Math.floor(i / B)] = 1;
      }
    }
    const OUT = Array.isArray(e.pts) && e.pts.length >= 3 ? ccw(e.pts.map((q) => ({ x: +q.x, y: +q.y }))) : null;
    // A SEA's surface reaches 1.6 m up its beach (owner 2026-11-19: the swash runs up the sand — render/watersim.js): the wet cells grown
    // by 4 over dry ground inside the outline; the water's shader cuts it wherever there is no water (render/water.js, EXW_SHORE)
    const SEAT = root.WATER ? Object.keys(root.WATER.LOOKS).indexOf('sea') + 1 : 0;
    if (!ext && SEAT && (t == null || t === SEAT)) {
      let sea = false; for (let k = 3; k < g.A.length && !sea; k += 4) if ((g.A[k] & 15) === WG && g.A[k] >> 4 === SEAT) sea = true;
      if (sea) for (let pass = 0; pass < 4; pass++) { const src = wet.slice(); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { if (src[j * nx + i]) continue;
        if ((i > 0 && src[j * nx + i - 1]) || (i < nx - 1 && src[j * nx + i + 1]) || (j > 0 && src[(j - 1) * nx + i]) || (j < ny - 1 && src[(j + 1) * nx + i])) { const x = g.x0 + (i + 0.5) * c, y = g.y0 + (j + 0.5) * c; if (!OUT || inside(OUT, x, y)) wet[j * nx + i] = 1; } } }
    }
    // ONE POLYGON A BODY (owner 2026-11-19: "a simple water polygon outline simplified from the drawn shape instead of many polygons — stair
    // steps"): the wet cells' outline traced (marching squares, a little past the wet cells: tucked under the bank), smoothed, simplified,
    // clipped to the terrain's outline; islands come back as its holes (poly.holes). Was: rectangles row by row (seams, double edges, steps)
    if (!ext) return traceWet(wet, nx, ny, g.x0, g.y0, c, OUT);
    const out = [], open = new Map();                                        // run "i0,i1" → its rectangle growing down the rows
    // (each rectangle half a cell larger ONLY on a side that faces the bank — 2026-11-12: grown on every side they overlapped their
    //  neighbours, and see-through water drawn twice showed as dark blocks)
    const dryRow = (j, i0, i1) => { if (j < 0 || j >= ny) return true; for (let i = i0; i <= i1; i++) if (wet[j * nx + i]) return false; return true; };
    const dryCol = (i, j0, j1) => { if (i < 0 || i >= nx) return true; for (let j = j0; j <= j1; j++) if (wet[j * nx + i]) return false; return true; };
    const close = (r) => { const m = c / 2, x0 = g.x0 + r.i0 * c - (dryCol(r.i0 - 1, r.j0, r.j1) ? m : 0), x1 = g.x0 + (r.i1 + 1) * c + (dryCol(r.i1 + 1, r.j0, r.j1) ? m : 0),
        y0 = g.y0 + r.j0 * c - (dryRow(r.j0 - 1, r.i0, r.i1) ? m : 0), y1 = g.y0 + (r.j1 + 1) * c + (dryRow(r.j1 + 1, r.i0, r.i1) ? m : 0);
      // (bound to the TERRAIN's outline — owner 2026-11-13: the paint grid covers its bounding box, a rectangle stuck out of a slanted or
      //  concave edge): the outline clipped by the rectangle's four sides (a convex window: Sutherland–Hodgman)
      let Q = OUT || [{ x: -1e12, y: -1e12 }, { x: 1e12, y: -1e12 }, { x: 1e12, y: 1e12 }, { x: -1e12, y: 1e12 }]; for (const f of [(q) => q.x - x0, (q) => x1 - q.x, (q) => q.y - y0, (q) => y1 - q.y]) { if (Q.length < 3) break; Q = clipHalf(Q, f); }
      if (Q.length >= 3 && Math.abs(area(Q)) > 1e3) out.push(Q); };
    for (let j = 0; j <= ny; j++) {
      const runs = new Set();
      if (j < ny) for (let i = 0; i < nx; i++) { if (!wet[j * nx + i]) continue; let k = i; while (k + 1 < nx && wet[j * nx + k + 1]) k++; runs.add(i + ',' + k); i = k; }
      for (const [key, r] of open) if (!runs.has(key)) { close(r); open.delete(key); }
      for (const key of runs) { const r = open.get(key); if (r) r.j1 = j; else { const [i0, i1] = key.split(',').map(Number); open.set(key, { i0, i1, j0: j, j1: j }); } }
    }
    return out;
  }
  // the outline of the wet cells (cell centres at x0 + (i + ½)c): marching squares at the iso 0.2 — the edge runs 0.3 of a cell past the
  // wet cells (under the bank's turf) — loops joined, Chaikin-smoothed twice, simplified (Douglas–Peucker, c/6), clipped to the terrain's
  // outline OUT (convex: exactly, Sutherland–Hodgman; concave: points outside pulled onto it). → [poly (ccw) with poly.holes = [ring (cw)…]]
  function traceWet(wet, nx, ny, x0, y0, c, OUT) {
    // (CORNERS, 2026-11-19 — owner: "a missing cap on the water volume" at a terrain corner): past the grid's edge the wet cells CARRY ON
    // for K cells (the edge's own value), so where the water reaches the grid the outline runs ~1.3 m outside it and the clip below cuts
    // it exactly at the terrain's outline — before, the smoothing rounded a corner inward past the trace's 12 cm margin: a gap
    const ISO = 0.2, K = 3, v = (i, j) => (i < -K || j < -K || i >= nx + K || j >= ny + K ? 0 : wet[Math.max(0, Math.min(ny - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))]);
    const px = (i) => x0 + (i + 0.5) * c, py = (j) => y0 + (j + 0.5) * c;
    // the crossing on each grid edge (between sample centres): 'h' i,j → (i,j)-(i+1,j) · 'v' i,j → (i,j)-(i,j+1)
    const ptH = (i, j) => { const a = v(i, j), t = a ? 1 - ISO : ISO; return { x: px(i) + t * c, y: py(j) }; };
    const ptV = (i, j) => { const a = v(i, j), t = a ? 1 - ISO : ISO; return { x: px(i), y: py(j) + t * c }; };
    const segs = [], at = new Map(), add = (k, s) => { const l = at.get(k); if (l) l.push(s); else at.set(k, [s]); };
    for (let j = -K - 1; j < ny + K; j++) for (let i = -K - 1; i < nx + K; i++) {
      const a = v(i, j), b = v(i + 1, j), d = v(i, j + 1), e = v(i + 1, j + 1), code = a | (b << 1) | (e << 2) | (d << 3);
      if (!code || code === 15) continue;
      const S = 'h' + i + ',' + j, N = 'h' + i + ',' + (j + 1), W = 'v' + i + ',' + j, E = 'v' + (i + 1) + ',' + j;
      const P = { [S]: () => ptH(i, j), [N]: () => ptH(i, j + 1), [W]: () => ptV(i, j), [E]: () => ptV(i + 1, j) };
      const pairs = { 1: [[S, W]], 2: [[S, E]], 3: [[W, E]], 4: [[E, N]], 6: [[S, N]], 7: [[W, N]], 8: [[W, N]], 9: [[S, N]], 11: [[E, N]], 12: [[W, E]], 13: [[S, E]], 14: [[S, W]],
        5: [[S, E], [W, N]], 10: [[S, W], [E, N]] }[code];                // (saddles: the wet corners kept apart)
      for (const [p, q] of pairs) { const s = { p, q, P: P[p](), Q: P[q](), used: false }; segs.push(s); add(p, s); add(q, s); }
    }
    const loops = [];
    for (const s0 of segs) {
      if (s0.used) continue;
      const L = [s0.P]; let s = s0, end = s0.q; s.used = true; L.push(s.Q);
      for (let guard = 0; guard < segs.length; guard++) {
        const nx2 = (at.get(end) || []).find((t) => !t.used); if (!nx2) break;
        nx2.used = true; if (nx2.p === end) { L.push(nx2.Q); end = nx2.q; } else { L.push(nx2.P); end = nx2.p; }
        s = nx2;
      }
      if (L.length > 3) { L.pop(); loops.push(L); }
    }
    const ar = (R) => area(R);
    const chaikin = (R) => { const o = []; for (let k = 0; k < R.length; k++) { const a = R[k], b = R[(k + 1) % R.length]; o.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 }); } return o; };
    const dp = (R, tol) => {                                               // Douglas–Peucker on a closed ring (split at its farthest pair)
      if (R.length < 8) return R;
      let fi = 0, fd = -1; for (let k = 1; k < R.length; k++) { const d = Math.hypot(R[k].x - R[0].x, R[k].y - R[0].y); if (d > fd) { fd = d; fi = k; } }
      const run = (A) => { const keep = new Uint8Array(A.length); keep[0] = keep[A.length - 1] = 1; const st = [[0, A.length - 1]];
        while (st.length) { const [i0, i1] = st.pop(), a = A[i0], b = A[i1], dx = b.x - a.x, dy = b.y - a.y, L2 = Math.hypot(dx, dy) || 1; let m = -1, md = tol;
          for (let k = i0 + 1; k < i1; k++) { const d = Math.abs((A[k].x - a.x) * dy - (A[k].y - a.y) * dx) / L2; if (d > md) { md = d; m = k; } }
          if (m > 0) { keep[m] = 1; st.push([i0, m], [m, i1]); } }
        return A.filter((q, k) => keep[k]); };
      const h1 = run(R.slice(0, fi + 1)), h2 = run(R.slice(fi).concat([R[0]]));
      return h1.slice(0, -1).concat(h2.slice(0, -1));
    };
    const convex = OUT && OUT.every((a, k) => { const b = OUT[(k + 1) % OUT.length], q = OUT[(k + 2) % OUT.length]; return (b.x - a.x) * (q.y - b.y) - (b.y - a.y) * (q.x - b.x) >= -1e-6; });
    const pull = (p) => { if (!OUT || inside(OUT, p.x, p.y)) return p; let best = p, bd = Infinity;
      for (let k = 0; k < OUT.length; k++) { const a = OUT[k], b = OUT[(k + 1) % OUT.length], dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)), q = { x: a.x + dx * t, y: a.y + dy * t }, d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = q; } }
      return best; };
    const clip = (R) => { if (!OUT) return R; if (convex) { let Q = R; for (let k = 0; k < OUT.length && Q.length >= 3; k++) { const a = OUT[k], b = OUT[(k + 1) % OUT.length]; Q = clipHalf(Q, (p) => (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)); } return Q; } return R.map(pull); };
    const rings = loops.map((L) => dp(chaikin(chaikin(L)), c / 6)).filter((R) => R.length >= 3 && Math.abs(ar(R)) > 1e4);
    // nesting: a ring inside an odd number of others is a hole (an island) of the innermost ring holding it
    const depth = rings.map((R, k) => rings.reduce((n, Q, q) => n + (q !== k && inside(Q, R[0].x, R[0].y) ? 1 : 0), 0));
    const outs = [];
    rings.forEach((R, k) => { if (depth[k] % 2 === 0) { const P = clip(ccw(R)); if (P.length >= 3 && Math.abs(area(P)) > 1e4) { P.holes = []; P.src = R; outs.push(P); } } });
    rings.forEach((R, k) => {
      if (depth[k] % 2 === 0) return;
      const host = outs.filter((P) => inside(P.src, R[0].x, R[0].y)).sort((a, b) => Math.abs(area(a.src)) - Math.abs(area(b.src)))[0];
      if (host && (!OUT || R.every((p) => inside(OUT, p.x, p.y)))) host.holes.push(ccw(R).reverse());
    });
    for (const P of outs) delete P.src;
    return outs;
  }
  // the face's material per water type: OPAQUE, the water's colour deepened (one sees into metres of water there, not through it)
  function faceMat(key, opt) {
    const id = 'mat-water-face-' + key, L = root.FAMILIES && root.FAMILIES.BUILTIN_MATERIALS;
    if (L && !L.some((m) => m.id === id)) {
      const c = String(opt && opt.color || '#2d6c74').replace('#', ''), k = (i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.9).toString(16).padStart(2, '0');
      L.push({ id, name: 'Water in section (' + key + ')', priority: 80, surface: '#' + k(0) + k(2) + k(4), roughness: 0.06, metalness: 0, opacity: 1, cutFill: { pattern: 'none', spacing: 0, angle: 0, pen: 1 } });
    }
    return L ? id : 'mat-water-face';
  }
  // the edges of a water piece that lie ON the terrain's outline (the clip put them there): [[a, b], …]
  // a polygon cropped by a CONVEX outline (Sutherland–Hodgman; the outline either way round) — a concave terrain: the polygon as it is
  // (its faces then only where it already ends on the outline). Points on the outline land exactly on it (cutEdges finds them).
  function clipTo(C, poly) {
    const n = (C || []).length; if (n < 3) return poly;
    let ar = 0; for (let i = 0; i < n; i++) { const a = C[i], b = C[(i + 1) % n]; ar += a.x * b.y - b.x * a.y; }
    const sg = ar < 0 ? -1 : 1, cr = (a, b, q) => sg * ((b.x - a.x) * (q.y - a.y) - (b.y - a.y) * (q.x - a.x));
    for (let i = 0; i < n; i++) if (cr(C[i], C[(i + 1) % n], C[(i + 2) % n]) < -1e-6) return poly;          // (concave)
    let out = poly.map((q) => ({ x: q.x, y: q.y }));
    for (let i = 0; i < n && out.length; i++) {
      const A = C[i], B = C[(i + 1) % n], inp = out; out = [];
      for (let k = 0; k < inp.length; k++) {
        const P = inp[k], Q = inp[(k + 1) % inp.length], dp = cr(A, B, P), dq = cr(A, B, Q);
        if (dp >= 0) out.push(P);
        if ((dp >= 0) !== (dq >= 0)) { const t = dp / (dp - dq); out.push({ x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t }); }
      }
    }
    // (snap the cut points onto the outline's edge exactly: the crossing's rounding left them a hair off)
    return out.map((q) => { for (let i = 0; i < n; i++) { const A = C[i], B = C[(i + 1) % n], dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy || 1, t = ((q.x - A.x) * dx + (q.y - A.y) * dy) / L2;
      if (t >= 0 && t <= 1) { const x = A.x + dx * t, y = A.y + dy * t; if (Math.hypot(x - q.x, y - q.y) < 2) return { x, y }; } } return q; });
  }
  function cutEdges(e, poly) {
    const P = e.pts || [], out = [];
    const onSeg = (q, A, B) => { const dx = B.x - A.x, dy = B.y - A.y, L2 = dx * dx + dy * dy; if (!L2) return false; const t = ((q.x - A.x) * dx + (q.y - A.y) * dy) / L2; if (t < -1e-4 || t > 1 + 1e-4) return false; return Math.hypot(A.x + dx * t - q.x, A.y + dy * t - q.y) < 2; };
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length]; if (Math.hypot(b.x - a.x, b.y - a.y) < 20) continue;
      for (let k = 0; k < P.length; k++) { const A = P[k], B = P[(k + 1) % P.length]; if (onSeg(a, A, B) && onSeg(b, A, B)) { out.push([a, b]); break; } }
    }
    return out;
  }
  const inside = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[i], b = P[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
  // is (x, y) on the grass? inside the outline and in none of the holes (blades, plants and flowers keep out of a pool)
  const onGrass = (e, x, y, model) => (root.CARVE ? root.CARVE.contains(e.pts, holesOf(e, model), x, y) : inside(e.pts, x, y));

  // ── plan (proxy px, y down) ────────────────────────────────────────────────
  function planPrims(el) {
    if (!Array.isArray(el.pts) || el.pts.length < 3) return [];
    const MM = M(), k = (el.pv && el.pv.k) || 1, px = PXMM(), ink = (MM && MM.INK) || '#1b1f27', thin = ((MM && MM.PEN_THIN_MM) || 0.18) * px;
    const HP = (el.holes || []).concat(el.autoHoles || []);          // sheet px, y down: the outlines cut out of the grass
    const out = [Object.assign({ op: 'path', pts: el.pts, closed: true, smooth: false, fill: '#cfe1b9', fillOpacity: 0.55, stroke: ink, strokeWidth: thin, strokeOpacity: 1, dash: [], cap: 'butt', join: 'miter' }, HP.length ? { parts: [el.pts].concat(HP) } : {})];
    const mmHoles = HP.map((h) => h.map((p) => ({ x: p.x / k, y: -p.y / k }))), inHole = (x, y) => mmHoles.some((h) => inside(h, x, y));
    // the painter's FALSE COLOUR (modeler/terrainplan.js): the paint as colours instead of the stripes, dots and ticks
    const fc = root.TerrainPaint && root.TerrainPaint.debug > 0 && root.TerrainPlan;
    if (fc) {
      const me = root.Store && root.Store.state && root.Store.state.model && (root.Store.state.model.elements || []).find((x) => x.id === el.id);
      const im = me && root.TerrainPlan.image(me, root.TerrainPaint.debug);
      const ox = (el.pv && el.pv.ox) || 0, oy = (el.pv && el.pv.oy) || 0;            // (the proxy's points carry the view's origin)
      if (im) out.push({ op: 'image', src: im.src, x: ox + im.x0 * k, y: oy - (im.y0 + im.h) * k, w: im.w * k, h: im.h * k, opacity: 0.92 });
    }
    // stripes: the band edges, in mm then back to px (plan y is down: the angle turns the other way)
    if (!fc && val(el, 'stripes')) {
      const mm = Object.assign({}, el, { pts: el.pts.map((p) => ({ x: p.x / k, y: -p.y / k })) });
      for (const b of bands(mm)) if (b.odd) for (const poly of carved(b.poly, mmHoles)) out.push({ op: 'path', pts: poly.map((p) => ({ x: p.x * k, y: -p.y * k })), closed: true, smooth: false, fill: '#b6d19a', fillOpacity: 0.5, stroke: 'none', strokeWidth: 0, strokeOpacity: 0, dash: [], cap: 'butt', join: 'miter' });
    }
    // terrain lines (render/terrainheight.js contours): every 5th heavier; the model element holds the heights (proxies share its id)
    if (root.TerrainHeight && el.terrainLines && el.terrainLines !== 'off' && el.terrainLines !== '3d') {   // (off by default — owner 2026-11-19)
      const me = root.Store && root.Store.state && root.Store.state.model && (root.Store.state.model.elements || []).find((x) => x.id === el.id);
      const ox = (el.pv && el.pv.ox) || 0, oy = (el.pv && el.pv.oy) || 0;            // (model mm → the proxy's sheet px: with the view's origin)
      for (const s of me ? root.TerrainHeight.contours(me, +me.lineStep || 0) : [])
        out.push({ op: 'path', pts: [{ x: ox + s.x1 * k, y: oy - s.y1 * k }, { x: ox + s.x2 * k, y: oy - s.y2 * k }], closed: false, smooth: false, fill: 'none', stroke: '#4a5a3a', strokeWidth: thin * (s.major ? 1.6 : 0.8), strokeOpacity: s.major ? 0.9 : 0.6, dash: [], cap: 'round', join: 'round' });
    }
    // the greenery maker in plan: dry blotches, flower patches (render/greenery.js)
    if (!fc && root.GREENERY) {
      const mmPts = el.pts.map((p) => ({ x: p.x / k, y: -p.y / k }));
      for (const d of root.GREENERY.planDots(Object.assign({}, DEFAULTS, el), k, mmPts)) {
        if (!inside(mmPts, d.x, d.y) || inHole(d.x, d.y)) continue;
        out.push({ op: 'ellipse', cx: d.x * k, cy: -d.y * k, rx: d.r * k, ry: d.r * k * 0.8, fill: d.fill, fillOpacity: d.o, stroke: 'none', strokeWidth: 0, strokeOpacity: 0, dash: [] });
      }
    }
    // WATER (2026-11-24, owner: "the site plan should show water elements"): the painted water bodies — the same outlines the 3D water
    // takes (waterPolys; the sea at its own line, without the swash grown up the beach) — blue, with their shoreline; no grass in them
    const wetPx = [];
    if (!fc) {
      const me = root.Store && root.Store.state && root.Store.state.model && (root.Store.state.model.elements || []).find((x) => x.id === el.id);
      const ox = (el.pv && el.pv.ox) || 0, oy = (el.pv && el.pv.oy) || 0;
      let polys = []; try { polys = me ? waterPolys(me, null, null, true) : []; } catch (err) { polys = []; }
      // ONE simple limit (2026-11-24, owner: "the sea should be simpler — no need to simulate waves, a simple limit will do"): every ring
      // the paint gives (the sea's outline, the bars and pools inside it) as ONE even-odd shape — a bar is land again — specks under
      // 4 m² left out, the grid's staircase cut round (three rounds of corner cutting); one shoreline pen
      const rings = [];
      // (waterPolys gives the wet cells as RECTANGLES — strips of the paint grid: smoothed one by one they stacked into lenses along the
      //  shore. Their UNION first: the strips onto one grid, its outline traced — render/modelview.js chainLoops — then simplified)
      const CL = root.ModelView && root.ModelView.chainLoops;
      if (CL && polys.length > 1) {
        let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity; for (const P0 of polys) for (const q of P0) { if (q.x < bx0) bx0 = q.x; if (q.x > bx1) bx1 = q.x; if (q.y < by0) by0 = q.y; if (q.y > by1) by1 = q.y; }
        const cs = Math.max(250, Math.min(2000, Math.max(bx1 - bx0, by1 - by0) / 400)), gx = Math.ceil((bx1 - bx0) / cs) + 2, gy = Math.ceil((by1 - by0) / cs) + 2, Gd = new Uint8Array(gx * gy);
        for (const P0 of polys) { const xs = P0.map((q) => q.x), ys = P0.map((q) => q.y); const i0 = Math.max(0, Math.round((Math.min(...xs) - bx0) / cs) + 1), i1 = Math.min(gx - 1, Math.round((Math.max(...xs) - bx0) / cs) + 1), j0 = Math.max(0, Math.round((Math.min(...ys) - by0) / cs) + 1), j1 = Math.min(gy - 1, Math.round((Math.max(...ys) - by0) / cs) + 1); for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) Gd[j * gx + i] = 1; }
        const sg = []; for (let j = 0; j < gy; j++) for (let i = 0; i < gx; i++) { if (!Gd[j * gx + i]) continue; if (!i || !Gd[j * gx + i - 1]) sg.push(i, j + 1, i, j); if (i === gx - 1 || !Gd[j * gx + i + 1]) sg.push(i + 1, j, i + 1, j + 1); if (!j || !Gd[(j - 1) * gx + i]) sg.push(i, j, i + 1, j); if (j === gy - 1 || !Gd[(j + 1) * gx + i]) sg.push(i + 1, j + 1, i, j + 1); }
        const SIM = root.TreeProfile && root.TreeProfile._simplify ? root.TreeProfile._simplify : (L) => L;
        polys = CL(Float32Array.from(sg)).map((L) => SIM(L, 0.6).map((q) => ({ x: bx0 + (q.x - 1) * cs, y: by0 + (q.y - 1) * cs })));
      }
      for (const poly of polys) {
        if (!poly || poly.length < 3) continue;
        let a2 = 0; for (let i = 0; i < poly.length; i++) { const p0 = poly[i], p1 = poly[(i + 1) % poly.length]; a2 += p0.x * p1.y - p1.x * p0.y; }
        if (Math.abs(a2) / 2 < 4e6) continue;
        let P = poly.map((q) => ({ x: ox + q.x * k, y: oy - q.y * k }));
        for (let it = 0; it < 3 && P.length < 6000; it++) { const Q = []; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; Q.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 }); } P = Q; }
        rings.push(P); wetPx.push(P);
      }
      if (rings.length) out.push({ op: 'path', pts: rings[0], parts: rings, closed: true, smooth: false, fill: '#cfe6f0', fillOpacity: 1, stroke: '#3f7f9f', strokeWidth: thin * 1.3, strokeOpacity: 1, dash: [], cap: 'round', join: 'round' });
    }
    // a light hatch of grass ticks (a few hundred at most) — none for the None look (nothing grows on it)
    if (fc || el.scatter === false) return out;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of el.pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    const step = Math.max((x1 - x0) / 22, (y1 - y0) / 22, 1500 * k), R = root.TREES ? root.TREES.rng(el.pts.length * 97) : Math.random;
    for (let y = y0 + step / 2; y < y1; y += step) for (let x = x0 + step / 2; x < x1; x += step) {
      const cx = x + (R() - 0.5) * step * 0.6, cy = y + (R() - 0.5) * step * 0.6, h = step * 0.12;
      if (!inside(el.pts, cx, cy) || HP.some((H) => inside(H, cx, cy)) || wetPx.some((W) => inside(W, cx, cy))) continue;
      out.push({ op: 'path', pts: [{ x: cx - h * 0.5, y: cy }, { x: cx - h * 0.2, y: cy - h }, { x: cx, y: cy }, { x: cx + h * 0.3, y: cy - h * 0.9 }, { x: cx + h * 0.55, y: cy }], closed: false, smooth: false, fill: 'none', stroke: '#4f7a36', strokeWidth: thin * 0.8, strokeOpacity: 0.8, dash: [], cap: 'round', join: 'round' });
    }
    return out;
  }
  const PLAN = {
    label: 'Terrain',                                  // the smart terrain (type id 'lawn' stays: saved data)
    primitives: planPrims,
    bounds(el) { const xs = el.pts.map((p) => p.x), ys = el.pts.map((p) => p.y); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; },
    handles(el) { return el.pts.map((p, i) => ({ id: 'v' + i, x: p.x, y: p.y, type: 'vertex', index: i })).concat(...(el.holes || []).map((h, kk) => h.map((p, i) => ({ id: 'h' + kk + '_' + i, x: p.x, y: p.y, type: 'hole', hole: kk, index: i })))); },
    applyHandle(el, h, p) { if (h.type === 'vertex') el.pts[h.index] = { x: p.x, y: p.y }; else if (h.type === 'hole' && el.holes && el.holes[h.hole]) el.holes[h.hole][h.index] = { x: p.x, y: p.y }; },
    hit(el, p, tol) { return (inside(el.pts, p.x, p.y) && !(el.holes || []).some((h) => inside(h, p.x, p.y))) || [el.pts].concat(el.holes || []).some((R) => R.some((q) => Math.hypot(q.x - p.x, q.y - p.y) <= tol)); },
    move(el, dx, dy) { for (const q of el.pts) { q.x += dx; q.y += dy; } for (const h of el.holes || []) for (const q of h) { q.x += dx; q.y += dy; } },
    scale(el, sx, sy, ox, oy) { for (const q of el.pts) { q.x = ox + (q.x - ox) * sx; q.y = oy + (q.y - oy) * sy; } for (const h of el.holes || []) for (const q of h) { q.x = ox + (q.x - ox) * sx; q.y = oy + (q.y - oy) * sy; } },
  };
  function create(tool, pts, board) {
    const MM = M(); if (tool !== 'lawn' || !MM || pts.length < 3) return null;
    return Object.assign({ id: MM.uid('ln'), type: 'lawn', model: true, pv: MM.viewOf(board), style: {}, closed: true, pts: pts.map((q) => ({ x: q.x, y: q.y })) }, JSON.parse(JSON.stringify(MM.DEFAULTS.lawn || DEFAULTS)));
  }
  const preview = () => null;
  function register() {
    const MM = M(); if (!MM || !MM.extend) return false;
    MM.extend('lawn', {
      order: -1, defaults: JSON.parse(JSON.stringify(DEFAULTS)), plan: PLAN,
      toProxy: (el, v, base, toPx) => { const o = Object.assign(base, { type: 'lawn', closed: true, pts: el.pts.map((q) => (+q.z ? Object.assign(toPx(v, q), { z: +q.z }) : toPx(v, q))) }); for (const kk of KEYS) o[kk] = el[kk] !== undefined ? el[kk] : DEFAULTS[kk]; return o; },   // (pts z: an anchor height, mm both sides)
      fromProxy: (p, pts) => { const o = { pts: pts.map((q, i) => (p.pts && p.pts[i] && +p.pts[i].z ? Object.assign({}, q, { z: +p.pts[i].z }) : q)) }; for (const kk of KEYS) o[kk] = p[kk] !== undefined ? p[kk] : DEFAULTS[kk]; return o; },
      solids,
    });
    root.PlanTools = root.PlanTools || {};
    root.PlanTools.lawn = { label: 'Terrain', create, preview };
    return true;
  }
  // the turf's pieces as solids() makes them (render/terrainheight.js surface: the same, vertex for vertex)
  const reliefOf = (e) => !!(fieldVer(e) || (root.Earthworks && root.Earthworks.on(e).length) || (root.Strata && root.Strata.valid(e)) || (root.GrassField && root.GrassField.anchorSig && root.GrassField.anchorSig(e)) || (root.GrassField && root.GrassField.worn && root.GrassField.worn(e)));
  const piecesOf = (e, H) => [].concat(...(reliefOf(e) ? [{ poly: ccw(e.pts.map((p) => ({ x: p.x, y: p.y }))) }] : bands(e)).map((b) => carved(b.poly, H || [])));
  // ── THE TERRAIN AS ONE FIELD (U2 + P2, docs/ROADMAP-terrain-vector.md › POLYLINES ONLY, owner 2026-11-28) ──
  // Everything about the ground is a function of the terrain's polylines (model/terrainfield.js): what is here (ground, density, water)
  // and its HEIGHT (height lines, the water's beds + banks, islands, earthworks). Nothing is painted per texel any more.
  //   heightInputs(e, model)  the height lines (model/terrainshape.js heightLine) + earthworks (model/earthwork.js), plain data
  //   dryHeightOf(e, model)   the height WITHOUT the water: what a water shape stands on (its levels "from the ground": model/watershape.js
  //                           groundOf) — the water's beds come after its levels, so the two never wait on each other
  //   fieldInputs(e, model)   everything, PLAIN DATA (workers rebuild the same field from it: render/grassfield.js gridHeight, hin)
  //   fieldOf(e, story, model) the field, cached while its inputs are the same objects
  const DRY = new WeakMap(), FIELDS = new WeakMap();
  const storyEl = (model, id) => { const st = ((model && model.stories) || []).find((q) => q.id === id); return st ? +st.elevation || 0 : 0; };
  // (C10) the terrain's WATER for its roads (model/roadnet.js bridges): its shapes' surfaces → (x, y) → level (mm, the terrain's own
  //  heights) or null; key = the shapes' inputs. Lakes / ponds / seas by their outline, a river by its ribbon (its level: the nearest point)
  function waterOf(e, model) {
    const WSH = root.WATERSHAPE; if (!WSH || !WSH.waterGeometry) return null;
    const top = storyEl(model, e.storyId) + (+e.z || 0), B = [], key = [];
    for (const x of (model && model.elements) || []) {
      if (x.type !== 'watershape' || x.parentId !== e.id || !Array.isArray(x.pts) || x.pts.length < 2) continue;
      key.push(x.pts, x.level, x.depth, x.rw, x.meander); const G = WSH.waterGeometry(model, x); if (!G) continue;
      for (const q of G.parts || [G]) { const P = (q.poly || []).map((p) => (Array.isArray(p) ? { x: p[0], y: p[1] } : p)); if (P.length < 3) continue;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
        B.push({ P, x0, y0, x1, y1, lv: q.closed || G.closed ? G.level - top : null, line: q.line || null }); }
    }
    if (!B.length) return null;
    const inP = (P, x, y) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const p = P[i], q = P[j]; if ((p.y > y) !== (q.y > y) && x < (q.x - p.x) * (y - p.y) / (q.y - p.y) + p.x) c = !c; } return c; };
    const at = (x, y) => { let best = null;
      for (const b of B) { if (x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1 || !inP(b.P, x, y)) continue;
        let lv = b.lv; if (lv == null && b.line) { let d = Infinity; for (const p of b.line) { const dd = (p.x - x) * (p.x - x) + (p.y - y) * (p.y - y); if (dd < d) { d = dd; lv = p.z - top; } } }
        if (lv != null && (best == null || lv > best)) best = lv; }
      return best; };
    return { at, key };
  }
  const WKEY = new WeakMap(), ZSC = new WeakMap();   // (ZSC: a road's node z's on the bare ground — every field-inputs ask sampled them anew, 2026-12-06)
  function heightInputs(e, model, noRoads) {
    const TS = root.TSHAPE, heights = [], earthworks = [], keys = []; let corridors = [], junctions = [];
    if (TS) for (const x of TS.shapesOf(model, e)) if (TS.kindOf(x) === 'height') { const h = TS.heightLine(x); if (h) { heights.push(h); keys.push(x.pts, x.height, x.falloff, x.closed, x.curve, x.add); } }
    const EW = root.Earthworks;
    if (EW && EW.on) for (const w of EW.on(e, model) || []) {
      if (!Array.isArray(w.pts) || w.pts.length < 3) continue;
      const top = storyEl(model, e.storyId) + (+e.z || 0), lv = storyEl(model, w.storyId) + (w.level != null ? +w.level : -1000) - top;
      earthworks.push({ id: w.id, ring: w.pts.map((q) => ({ x: q.x, y: q.y })), mode: w.mode || 'cut', level: lv, slope: w.slope != null ? +w.slope : 1 }); keys.push(w.pts, w.mode, w.level, w.slope);
    }
    // (C1) the CORRIDORS last: a node without its own z sits on the ground the other inputs make (a field without the roads, built only
    //  when a node asks); the compiled object is the key — the same object while its inputs and that ground are the same
    if (TS && root.CORRIDOR && root.TERRAINFIELD && !noRoads) { let F0 = null; const ground = () => F0 || (F0 = root.TERRAINFIELD.build({ outline: e.pts, heights, earthworks })), list = [], gk = [e.pts].concat(keys);   // (gk: the bare ground's inputs — model/roadnet.js keeps a road's spans while they are the same)
      for (const x of TS.shapesOf(model, e)) { if (TS.kindOf(x) !== 'corridor') continue;
        let zs = null;
        if (x.pts.some((p) => p.z == null)) { const pk = x.pts.map((p) => p.x + ',' + p.y + ',' + (p.z == null ? '' : p.z)).join(';'), zc = ZSC.get(x);
          if (zc && zc.pk === pk && sameKeys(zc.keys, keys)) zs = zc.zs;
          else { zs = x.pts.map((p) => (p.z != null ? null : Math.round(ground().height(p.x, p.y, true)))); ZSC.set(x, { pk, keys: keys.slice(), zs }); } }
        const C = root.CORRIDOR.compile(x, zs); if (C) { C.zs = zs; list.push({ e: x, C }); } }
      // (C7 / C8: the NETWORK — junctions tie the minors' profiles, structures open gaps, the field's order: model/roadnet.js)
      if (root.ROADNET && list.length) {
        const WT = waterOf(e, model); let wk = null; if (WT) { const prev = WKEY.get(e); wk = prev && prev.key.length === WT.key.length && prev.key.every((v, i) => v === WT.key[i]) ? prev : { key: WT.key }; WKEY.set(e, wk); keys.push(wk); }
        const N = root.ROADNET.resolve(list, { water: WT ? WT.at : null, waterKey: wk, ground: (x, y) => ground().height(x, y, true), groundKey: gk, compile: (x, net) => root.CORRIDOR.compile(x, (list.find((q) => q.e === x) || {}).C.zs || null, net) });
        for (const o of N.list) { o.C.zs = (list.find((q) => q.e === o.e) || {}).C.zs || null; o.C.nin = o.net || null; corridors.push(o.C); keys.push(o.C); }
        junctions = N.junctions; keys.push(N);
      } else for (const q of list) { corridors.push(q.C); keys.push(q.C); }
    }
    return { heights, earthworks, corridors, junctions, keys };
  }
  const sameKeys = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);
  function dryHeightOf(e, model) {
    const TF = root.TERRAINFIELD; if (!TF || !e) return null;
    const hi = heightInputs(e, model, true), c = DRY.get(e);                // (C10: the bare ground — no roads: a river's levels never wait on a road, nor a road's bridges on its own embankment)
    if (c && c.pts === e.pts && sameKeys(c.keys, hi.keys)) return c.f;
    const F = TF.build({ outline: e.pts, heights: hi.heights, earthworks: hi.earthworks }), f = F.height;
    DRY.set(e, { pts: e.pts, keys: hi.keys, f }); return f;
  }
  // a shape's field element KEPT while the shape is the same (its points array + every own value, by identity): the same object each
  // time — the terrain worker keeps what it was sent (render/terrainjobs.js: only new elements are copied), the field build keeps a
  // stroke's segment index (model/terrainfield.js SIC, by its points). A road edit made all ~2 000 of a valley's strokes anew, 2026-12-06
  const SHF = new WeakMap(), WFF = new WeakMap();
  function keptOf(M, x, make) {
    const ks = Object.keys(x), c = M.get(x);
    if (c && c.n === ks.length && ks.every((k) => c.v[k] === x[k])) return c.f;
    const f = make(x), v = {}; for (const k of ks) v[k] = x[k]; M.set(x, { n: ks.length, v, f }); return f;
  }
  const shapeField = (TS, x) => keptOf(SHF, x, (q) => TS.fieldOf(q));
  function fieldInputs(e, model) {
    const TS = root.TSHAPE, WSH = root.WATERSHAPE, hi = heightInputs(e, model), keys = hi.keys.slice();
    const elements = [];
    if (TS) for (const x of TS.shapesOf(model, e)) {
      if (TS.kindOf(x) === 'corridor') { if (root.CORRIDOR) { const C = hi.corridors.find((c) => c.id === x.id); elements.push(...root.CORRIDOR.fieldLines(x, C ? C.zs : null, C ? C.nin : null)); if (root.ROADDRESS) { elements.push(...root.ROADDRESS.wearLines(x, C ? C.zs : null, C ? C.nin : null)); keys.push('wear', x.wear || 0); } } continue; }   // (C1: its bands' ground; C5: its wear over them)
      const f = shapeField(TS, x); if (f) { elements.push(f); keys.push(x.pts, x.kind, x.ground, x.width, x.density, x.look, x.closed, x.edge, x.strength, x.scatter, x.paint); } }
    // (C7 / C9: a junction's body and a roundabout's ring are road too — asphalt, no grass through them; the island keeps the ground)
    for (const J of hi.junctions || []) {
      const circ = (O, r) => { const n = Math.max(24, Math.ceil(2 * Math.PI * r / 1500)); return Array.from({ length: n }, (_, i) => ({ x: O[0] + r * Math.cos(i / n * 2 * Math.PI), y: O[1] + r * Math.sin(i / n * 2 * Math.PI) })); };
      if (J.kind === 'roundabout') { const kb = hi.junctions.some((a) => a.circle && a.rb === J.id && a.kerbs && a.kerbs.length);
        elements.push({ kind: 'area', ring: circ(J.O, J.Ro + (kb ? (root.ROADNET ? root.ROADNET.KERB_BACK : 800) : 300)), holes: [circ(J.O, J.Ri - 150)], ground: 'asphalt', id: J.owner }); }
      else if (Array.isArray(J.fring) && J.fring.length >= 3) elements.push({ kind: 'area', ring: J.fring.map((p) => ({ x: p[0], y: p[1] })), ground: 'asphalt', id: J.minor });
    }
    // (P3: a WOOD's floor — a scatter that is the terrain's child, model/woodfloor.js — is a ground area of the field: forest floor, leaves,
    //  moss … under its outline, its fringe ragged (the field's soft edge + dither; P5)
    if (root.WOODFLOOR) for (const w of root.WOODFLOOR.woodsOf(model, e)) { elements.push(keptOf(WFF, w, (w) => ({ kind: 'area', ring: w.pts.map((q) => ({ x: q.x, y: q.y })), holes: (w.holes || []).map((h) => h.map((q) => ({ x: q.x, y: q.y }))), ground: root.WOODFLOOR.floorOf(w), edge: root.WOODFLOOR.edgeOf ? root.WOODFLOOR.edgeOf(w) : 0, id: w.id }))); keys.push(w.pts, w.holes, w.floor); }   // (a wood's floor kept as the same object while the wood is the same: keptOf)
    // (P3: an EARTHWORK's surface — its soil, model/earthwork.js — is a ground area of the field: dug soil, gravel, sand, mud; 'grass' keeps the ground)
    if (root.Earthworks && root.Earthworks.on) for (const w of root.Earthworks.on(e, model) || []) { const so = w.soil || 'dirt';
      if (so !== 'grass' && Array.isArray(w.pts) && w.pts.length >= 3) { elements.push({ kind: 'area', ring: w.pts.map((q) => ({ x: q.x, y: q.y })), ground: so, density: 0.1, id: w.id }); keys.push(w.pts, so); } }
    const QOn = !(root.Quality && root.Quality.get('water.quadmesh') === false);
    if (WSH && WSH.waterGeometry && root.QUADNET && QOn) {
      const kids = (model.elements || []).filter((x) => x.type === 'watershape' && x.parentId === e.id && Array.isArray(x.pts) && x.pts.length >= 2);
      const closedG = kids.filter((x) => WSH.closedOf(x)).map((x) => [x, WSH.waterGeometry(model, x)]).filter((q) => q[1])
        .map(([x, G]) => { const P = clipTo(e.pts, G.poly); return P && P.length >= 3 ? [x, Object.assign({}, G, { poly: P })] : null; }).filter(Boolean);
      const comps = kids.length ? quadWater(e, model, kids, closedG, WSH) : null;
      if (comps) {
        const D = WSH.DEFAULTS, info = new Map(), dep = (x) => (x.depth != null ? +x.depth : D.depth), bank = (x) => (x.bank != null ? +x.bank : D.bank);
        // (P3: its look = its kind — model/water.js LOOKS — and its banks' ground: model/watershape.js ground 5 gravel · 6 sand · 8 mud · 0 none)
        const GK = { 5: 'gravel', 6: 'sand', 8: 'mud' }, gnd = (x) => GK[x.ground != null ? +x.ground : D.ground] || null, look = (x) => x.kind || D.kind, bch = (x) => WSH.beachOf ? WSH.beachOf(x) : 0;
        for (const [x, G] of closedG) info.set(x.id, { id: x.id, kind: 'body', look: look(x), ground: gnd(x), level: G.level, depth: dep(x), shelf: x.shelf != null ? +x.shelf : null, beach: bch(x), bank: bank(x), bankCurve: x.bankCurve || D.bankCurve });
        for (const x of kids) { if (WSH.closedOf(x)) continue; const G0 = WSH.waterGeometry(model, x); if (!G0) continue;
          const line = [].concat(...(G0.parts || [G0]).map((g) => g.line || [])).map((q) => ({ x: q.x, y: q.y, z: q.z }));
          info.set(x.id, { id: x.id, kind: 'ribbon', look: look(x), ground: gnd(x), line, depth: dep(x), beach: bch(x), bank: bank(x), bankCurve: x.bankCurve || D.bankCurve }); }
        for (const C of comps) { elements.push({ kind: 'water', mesh: { P: C.P, tris: C.tris, own: C.own, outer: C.outer, holes: C.holes }, members: C.src.map((id) => info.get(id) || null) }); keys.push(C.P); }
        for (const x of kids) keys.push(x.kind, x.ground, x.bank, x.depth, x.shelf, x.beachSlope, x.bankCurve);   // (its look, banks: the field's ground — P3)
      }
    }
    // (the base: its ground — e.ground, else a ground `base` (op lawn base / Properties) — and its turf colour: a stroke's colour × is of it)
    const mat = ((model && model.materials) || []).find((q) => q.id === (e.materialId || 'mat-cesped')), turf = (mat && mat.surface) || '#5a8738';
    const bg = e.ground || (e.base && !String(e.base).startsWith('water:') ? String(e.base) : 'grass'); const rules = e.groundRules === 'off' ? 'off' : 'natural'; keys.push(bg, turf, rules);   // (rules: the ground by slope — model/terrainfield.js natural)
    return { outline: e.pts, base: { ground: bg, density: 1, turf, rules }, heights: hi.heights, earthworks: hi.earthworks, corridors: hi.corridors, junctions: hi.junctions, elements, keys };
  }
  function fieldOf(e, story, model) {
    const TF = root.TERRAINFIELD; if (!TF || !e) return null;
    model = model || (root.Store && root.Store.state && root.Store.state.model);
    // (the same model REVISION — MODEL.touch, every App.afterChange — the same model and outline: the same field, its inputs not even
    //  gathered: they walk every element, ~110 ms a frame on the 4 km valley, asked each frame by view3d's water clock (GrassField
    //  hasWater → reliefOf, whose own cache lasts a task) — a 3.7 fps orbit, 2026-12-06)
    const rev = root.MODEL && root.MODEL.rev != null ? root.MODEL.rev : null, c = FIELDS.get(e), els = model && model.elements;
    if (c && rev != null && c.rev === rev && c.m === model && c.els === els && c.n === (els ? els.length : 0) && c.pts === e.pts) return c.F;
    const I = fieldInputs(e, model);
    if (c && c.pts === e.pts && sameKeys(c.keys, I.keys)) { Object.assign(c, { rev, m: model, els, n: els ? els.length : 0 }); return c.F; }
    const hin = { outline: I.outline, base: I.base, heights: I.heights, earthworks: I.earthworks, corridors: I.corridors, junctions: I.junctions || [], elements: I.elements }, F = TF.build(hin);
    F.hin = hin; FIELDS.set(e, { pts: e.pts, keys: I.keys, F, rev, m: model, els, n: els ? els.length : 0 }); return F;
  }
  // the field's version when it shapes the ground (height lines, water, earthworks), else 0 — the terrain solid's rebuild key
  function fieldVer(e, model) {
    const F = fieldOf(e, null, model); if (!F || !F.hin) return 0;
    const shaped = F.hin.heights.length || F.hin.earthworks.length || (F.hin.corridors && F.hin.corridors.length) || F.hin.elements.some((x) => x.kind === 'water' || x.island);
    return shaped ? (F.ver || (F.ver = ++FIELD_VER)) : 0;
  }
  let FIELD_VER = 0;
  // the lowest the ground goes (mm over the terrain's top, ≤ 0): the height lines' lowest nodes, the water's beds, the cuts
  function lowestOf(e, model) {
    const F = fieldOf(e, null, model); if (!F || !F.hin) return 0;
    let lo = 0;
    for (const L of F.hin.heights) for (let i = 0; i < L.pts.length; i++) lo = Math.min(lo, L.z && L.z[i] != null ? +L.z[i] : +L.height || 0);
    for (const E of F.hin.earthworks) if (E.mode !== 'fill') lo = Math.min(lo, +E.level || 0);
    for (const C of F.hin.corridors || []) { let dz = 0; for (const S of [C.L, C.R]) { let z = 0; for (const b of S || []) { z += (+b.rise || 0) + (+b.slope || 0) / 100 * (+b.w || 0); dz = Math.min(dz, z); } } for (const q of C.pts) lo = Math.min(lo, q.z + dz); }   // (a road's deck: its lowest band edge — a ditch's bottom)
    for (const el of F.hin.elements) if (el.kind === 'water') for (const m of el.members || []) { if (!m) continue; const z = m.line ? Math.min(...m.line.map((q) => q.z)) : +m.level || 0; lo = Math.min(lo, z - (+m.depth || 0)); }
    return lo;
  }
  root.LAWN = { DEFAULTS, KEYS, bands, stripeFrame, piecesOf, solids, PLAN, clipHalf, onGrass, waterPolys, fieldOf, fieldInputs, dryHeightOf, waterOf, lowestOf };
  register();
  const G = () => root.GREENERY;
  if (root.SYSFIELDS) root.SYSFIELDS.register('lawn', [
    { key: 'gscale', label: 'Scale', step: 0.05, min: 0.25, max: 2, def: 1, title: 'Size of the grass and scattered plants (× the global Terrain scale); smaller = denser' },
    { key: 'grass', label: 'Grass', options: [['short', 'Mown lawn'], ['wild', 'Wild (uneven, mixed)'], ['meadow', 'Meadow (long)'], ['none', 'Surface only']] },
    { key: 'bumps', label: 'Bumps', unit: 'mm', step: 10, min: 0, max: 400, title: 'The ground undulates under the blades (live views)' },
    { key: 'clump', label: 'Clumps', step: 0.05, min: 0, max: 1, title: 'Tall and short patches of grass' },
    { key: 'clover', label: 'Clover per m²', step: 0.1, min: 0, max: 5, title: 'In patches' },
    { key: 'herbs', label: 'Ground cover', step: 0.1, min: 0, max: 5, title: 'Low broadleaf plants between the grass, in patches' },
    { key: 'tussocks', label: 'Unmown clumps', step: 0.05, min: 0, max: 3, title: 'Long arching grass in patches' },
    { key: 'seedheads', label: 'Seed heads', step: 0.05, min: 0, max: 3, title: 'Tall grasses gone to seed, pale plumes, in drifts' },
    { key: 'ferns', label: 'Ferns', step: 0.05, min: 0, max: 3, title: 'Mostly near and under the trees' },
    { key: 'sedges', label: 'Wetland grass', step: 0.05, min: 0, max: 3, title: 'Sedges, reed-grass and rushes in damp drifts' },
    { key: 'shrubs', label: 'Shrubs', step: 0.02, min: 0, max: 1, title: 'Low leafy bushes in open groups, more of them by the trees' },
    { key: 'hue', label: 'Colour drift', step: 0.05, min: 0, max: 1, title: 'Patches of yellow-green and deep green' },
    { key: 'dry', label: 'Dry patches', step: 0.05, min: 0, max: 1, title: '0 = green everywhere, 1 = mostly dry' },
    { key: 'dryScale', label: 'Patch size', unit: 'mm', step: 500, min: 1000, when: (e) => +e.dry > 0 },
    { key: 'leaves', label: 'Fallen leaves', step: 0.05, min: 0, max: 2, title: 'Heaped under the trees' },
    { key: 'weeds', label: 'Weeds per m²', step: 0.05, min: 0, max: 5 },
    { key: 'dandelions', label: 'Dandelions per m²', step: 0.05, min: 0, max: 5 },
    { key: 'flowers', label: 'Wildflowers', step: 0.1, min: 0, max: 5, title: 'In patches' },
    { key: 'flowerColor', label: 'Flower colour', options: [['#8a6fd1', 'Violet'], ['#5a78d6', 'Blue'], ['#e8e4d8', 'White'], ['#f2cf3a', 'Yellow'], ['#d9546a', 'Pink'], ['#e0582a', 'Poppy']], when: (e) => +e.flowers > 0 },
    { key: 'seed', label: 'Seed', step: 1, title: 'Another number, another lawn of the same look' },
    { key: 'stripes', label: 'Mowing stripes', check: true, def: true },
    { key: 'stripeW', label: 'Stripe width', unit: 'mm', min: 200, when: (e) => e.stripes !== false },
    { key: 'stripeAngle', label: 'Mowed towards', unit: '°', step: 15, when: (e) => e.stripes !== false },
    { key: 'bladeH', label: 'Blade height', unit: 'mm', min: 10, when: (e) => e.grass !== 'none' },
    { key: 'tufts', label: 'Tufts per m²', step: 10, min: 0, when: (e) => e.grass !== 'none' },
    { key: 'z', label: 'Top at', unit: 'mm' },
    // its painted water (Paint › Water): the look and the level of the surface
    // (owner 2026-11-19) the SEA's depth: its bed shelves down from the shore to this (render/grassfield.js deepen)
    { key: 'seaDepth', label: 'Sea depth', unit: 'mm', step: 1000, min: 0, max: 200000, def: 10000, title: 'How deep the painted sea gets away from its shore (0 = as painted). Deeper = darker, bluer water; waves break only where it shoals', when: (e) => !!(root.GrassField && root.GrassField.hasWater && root.GrassField.hasWater(e)) },
    { key: 'seaShelf', label: 'Sea shelf width', unit: 'mm', step: 5000, min: 1000, def: 25000, title: 'Over how far from the shore the sea bed goes down to its full depth', when: (e) => !!(root.GrassField && root.GrassField.hasWater && root.GrassField.hasWater(e)) },
    { key: 'shoreSmooth', label: 'Smooth coast', check: true, title: 'Fill the hollows of the beach where the waves run up, so the swash always drains back to the sea (no stranded puddles)', when: (e) => !!(root.GrassField && root.GrassField.hasWater && root.GrassField.hasWater(e)) },
    { key: 'beach', label: 'Beach debris', step: 0.1, min: 0, max: 3, nullable: true, placeholder: '0 (clean)', title: 'On the painted sand and wrack line: weeds in clumps, tufts of beach grass, twigs and shells, thicker under the trees (0 = a clean beach)' },
    { key: 'seabed', label: 'Living seabed', step: 0.1, min: 0, max: 3, nullable: true, placeholder: '0 (bare)', title: 'Algae and seagrass meadows on the painted water\u2019s bed, and more rocks, seagrass, kelp and pebbles on it (0 = a bare, sparse bed)', when: (e) => !!(root.GrassField && root.GrassField.hasWater && root.GrassField.hasWater(e)) },
    { key: 'waterLook', label: 'Water', options: [['sea', 'Sea'], ['lake', 'Lake'], ['pond', 'Pond'], ['river', 'River'], ['pool', 'Pool'], ['still', 'Mirror (still)']], when: (e) => !!(root.GrassField && root.GrassField.hasWater && root.GrassField.hasWater(e)) },
    { key: 'waterLevel', label: 'Water level', unit: 'mm', step: 50, title: 'The painted water\'s surface, over the terrain\'s top', when: (e) => !!(root.GrassField && root.GrassField.hasWater && root.GrassField.hasWater(e)) },
    { key: 'groundRules', label: 'Ground by slope', options: [['natural', 'Natural (rock, bare scars)'], ['off', 'Off']], title: 'Where nothing is drawn, steep ground shows rock outcrops and the steeper grass bare-earth scars (model/terrainfield.js natural)' },
    { key: 'cutBy', label: 'Cut by the building', options: [['auto', 'Automatic'], ['off', 'Off']], title: 'Columns and walls going into the ground open it; a slab sunk up to 1.5 m opens it down to the slab' },
    { key: 'materialId', label: 'Green', material: true },
    { key: 'stripeMaterialId', label: 'Light stripe', material: true, when: (e) => e.stripes !== false },
    // terrain lines: where they show, every how many mm (0 = a round step for the relief)
    { key: 'terrainLines', label: 'Terrain lines', options: [['off', 'Off'], ['both', 'Plan and 3D'], ['plan', 'Plan only'], ['3d', '3D only']], title: 'Contours of the relief (its height lines, water, earthworks)', when: (e) => !!(root.GrassField && root.GrassField.fielded && root.GrassField.fielded(e)) },
    // (owner 2026-11-19: the base ground — one click makes the whole terrain sand, gravel, a sea …; painted strokes over it stay)
    { key: 'base', label: 'Base ground', options: [['grass', 'Grass'], ['sand', 'Sand'], ['gravel', 'Gravel'], ['dirt', 'Dirt'], ['forest', 'Forest floor'], ['moss', 'Moss'], ['rocky', 'Rocky ground'], ['mud', 'Mud'], ['asphalt', 'Asphalt'], ['water:sea', 'Sea'], ['water:lake', 'Lake'], ['water:pond', 'Pond']],
      title: 'What the whole terrain is, before any paint: changing it repaints only what is still the old base', rebuild: false,
      apply: (el, v) => { const from = el.base || 'grass'; if (root.TerrainPaint && root.TerrainPaint.fillBase && v !== from) setTimeout(() => root.TerrainPaint.fillBase(el.id, v, from), 0); } },
    { key: 'wetBand', label: 'Wet bank', unit: 'mm', step: 100, min: 0, max: 4000, nullable: true, placeholder: '1000', title: 'How far from painted water the ground reads wet (darker, glossy) — it fades out over this width; 0 = none' },
    { key: 'pathDepth', label: 'Worn paths sink', unit: 'mm', step: 10, min: 0, max: 300, title: 'Painted dirt, gravel, mud and asphalt lie this much lower than the turf, with soft shoulders (0 = level)' },
    // (owner 2026-11-19: a lattice by DISTANCE — its points every so many metres on a world grid; a grown terrain gets more of them, the moved ones never change)
    { key: 'latticeStep', label: 'Lattice every', options: [[0, 'Off'], [1000, '1 m'], [2000, '2 m'], [5000, '5 m'], [10000, '10 m'], [20000, '20 m']], title: 'Control points every so many metres over the terrain: select it and drag them up / down in 3D — the ground passes through them smoothly. Grow the terrain and new points appear; the ones you moved stay' },
    { key: 'lattice', label: 'Lattice (box)', options: [[0, 'Off'], [3, '3 × 3'], [4, '4 × 4'], [5, '5 × 5']], when: (e) => +e.lattice >= 2, title: 'Control points over the terrain (like an FFD plane): select the terrain and drag them up / down in 3D — the ground follows smoothly' },
    { key: 'latticeZ', label: 'Lattice heights', unit: 'mm', list: true, placeholder: 'all 0', title: 'Row by row from the lower-left corner (n × n numbers); or drag the points in 3D', when: (e) => +e.lattice >= 2 },
    { key: 'subdiv', label: 'Subdivision', step: 1, min: 0, max: 4, title: 'A finer, smoother terrain: each step halves its triangles\' size (×4 triangles a step — heavier) and smooths the sculpted relief (grass follows)', when: (e) => !!(root.GrassField && root.GrassField.fielded && root.GrassField.fielded(e)) || !!(root.Earthworks && root.Earthworks.on(e).length) || +e.bumps > 0 || (e.pts || []).some((p) => +p.z) || +e.lattice >= 2 || +e.latticeStep >= 100 },
    { key: 'lineStep', label: 'Line every', unit: 'mm', step: 50, min: 0, title: '0 = a round step for the relief', when: (e) => (!!(root.GrassField && root.GrassField.fielded && root.GrassField.fielded(e)) || !!(root.Earthworks && root.Earthworks.on(e).length)) && e.terrainLines !== 'off' },
    // how THIS lawn renders: Automatic = the view's grass preset (Live › Grass, Render › Grass); Custom = × on top of it
    { key: 'renderMode', label: 'Rendering', options: [['auto', 'Automatic'], ['custom', 'Custom']], title: 'Automatic: the view decides (Live › Grass, Render › Grass). Custom: this lawn draws more or less of it', when: (e) => e.grass !== 'none' },
    { key: 'rDensity', label: 'View: density ×', step: 0.1, min: 0.1, max: 4, def: 1, when: (e) => e.renderMode === 'custom' },
    { key: 'rDistance', label: 'View: distance ×', step: 0.1, min: 0.25, max: 4, def: 1, title: 'How far its blades reach, and its rings of detail', when: () => false },
    { key: 'rHeight', label: 'Blade height ×', step: 0.1, min: 0.3, max: 3, def: 1, when: (e) => e.renderMode === 'custom' },
    { key: 'rDetails', label: 'Weeds, flowers, leaves ×', step: 0.1, min: 0, max: 3, def: 1, when: (e) => e.renderMode === 'custom' },
    { key: 'rFinalDensity', label: 'Finals: density ×', step: 0.1, min: 0.1, max: 4, def: 1, title: 'SSGI and path-traced images', when: (e) => e.renderMode === 'custom' },
    { key: 'rFinalDistance', label: 'Finals: distance ×', step: 0.1, min: 0.25, max: 4, def: 1, when: () => false },
  ], {
    info(el, story, k) { const P = el.pts.map((p) => ({ x: p.x / k, y: p.y / k })), H = (el.holes || []).concat(el.autoHoles || []).map((h) => h.map((p) => ({ x: p.x / k, y: p.y / k })));
      const net = root.CARVE ? root.CARVE.area(P, H) : Math.abs(area(P)); return (net / 1e6).toFixed(0) + ' m² · ' + bands(Object.assign({}, el, { pts: P })).length + ' bands' + (H.length ? ' · ' + H.length + ' cut out' : ''); },
    // the greenery maker: a look sets all its values at once (then each one can be moved)
    custom(el, host, ctx) {
      if (!G()) return;
      const h = ctx.h, wrap = h('div', { class: 'btnrow' });
      const LK = Object.entries(G().LOOKS); LK.sort((a, b) => (a[0] === 'none' ? -1 : b[0] === 'none' ? 1 : 0));   // None first
      for (const [key, L] of LK) {
        const b = h('button', { class: 'mini' + (el.look === key ? ' on' : ''), text: L.label });
        b.addEventListener('click', () => { ctx.begin(); for (const [kk, v] of Object.entries(L)) if (kk !== 'label') el[kk] = v; el.look = key; delete el.mixOff; ctx.done(true); if (ctx.rebuild) ctx.rebuild(); });
        wrap.appendChild(b);
      }
      // (chapters, 2026-11-19: the looks head the Grass chapter; painting, strata and the water types each their own — sysfields.js)
      const S = ctx.section || (() => host), gr = S('Grass'); gr.insertBefore(ctx.row('Look', wrap), gr.firstChild);
      if (root.TerrainPaint && el.grass !== 'none') root.TerrainPaint.panel(el, S('Paint'), ctx);   // paint its grass (modeler/terrainpaint.js)
      if (root.Strata) root.Strata.panel(el, S('Strata'), ctx);                                   // its soil layers (model/strata.js)
      if (root.WATER && root.WATER.typesPanel) root.WATER.typesPanel(S('Water'), ctx);              // the project's water types (sea, lake …): always there
    },
    groupOrder: ['Ground', 'Water', 'Grass', 'Mix', 'Paint', 'Relief', 'Strata', 'Rendering'], openGroups: ['Ground', 'Water'], alwaysGroups: ['Water', 'Grass', 'Paint', 'Strata'],
    hint: 'A look sets every value below it; move any of them after. Mix: switch each plant of this grass on or off and set how much. Blades, clumps, seed heads, ferns, weeds, flowers and leaves show in the live views and in path-traced renders (Quality › grass).',
  });
  // the Properties' CHAPTERS (model/sysfields.js; owner 2026-11-19): each field's chapter by its key — the rest are the grass's
  { const GRP = { base: 'Ground', z: 'Ground', pathDepth: 'Ground', cutBy: 'Ground', materialId: 'Ground', stripeMaterialId: 'Ground',
      seaDepth: 'Water', seaShelf: 'Water', waterLook: 'Water', waterLevel: 'Water',
      terrainLines: 'Relief', lineStep: 'Relief', latticeStep: 'Relief', lattice: 'Relief', latticeZ: 'Relief', subdiv: 'Relief', bumps: 'Relief',
      renderMode: 'Rendering', rDensity: 'Rendering', rDistance: 'Rendering', rHeight: 'Rendering', rDetails: 'Rendering', rFinalDensity: 'Rendering', rFinalDistance: 'Rendering' };
    // every field shows its DEFAULT when it was never set (owner 2026-11-19: "make all terrain values have defaults")
    const DEF2 = { seaDepth: 10000, seaShelf: 25000, pathDepth: 40, latticeStep: 0, terrainLines: 'off', base: 'grass', subdiv: 0, lineStep: 0, lattice: 0, renderMode: 'auto', cutBy: 'auto', stripes: true };
    // THE MIX (owner 2026-12-11, model/plantmix.js): the grass's scattered plants are one chapter — a switch a plant (off keeps its amount: `mixOff`)
    const MIXK = root.PlantMix ? root.PlantMix.LAWN_KEYS : []; for (const k of MIXK) GRP[k] = 'Mix';
    const R = root.SYSFIELDS && root.SYSFIELDS.REG && root.SYSFIELDS.REG.lawn; if (R) for (const f of R.fields) { f.group = GRP[f.key] || 'Grass'; if (MIXK.includes(f.key)) f.toggle = 'mixOff'; if (f.def == null) { const d = DEFAULTS[f.key] != null ? DEFAULTS[f.key] : DEF2[f.key]; if (d != null) f.def = d; } } }
})(typeof window !== 'undefined' ? window : globalThis);
